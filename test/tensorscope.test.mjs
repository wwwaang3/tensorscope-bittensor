import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import {
  ScaleReader,
  encodeCompact,
  encodeU16LE,
  hexToBytes,
  bytesToHex,
  encodeSS58,
  decodeSS58,
  shortSS58,
  formatIP,
  decodeDynamicInfoVec,
  fetchAllDynamicInfo,
  fetchNeuronsLite,
  rpcCall,
  quoteTaoToAlpha,
  quoteAlphaToTao,
  buildYumaPreset,
  runYumaSimulation,
  computeGini,
  computeHHI
} from "../dist-core/index.js";

// Deterministic PRNG (Mulberry32) so randomized fuzz suites are 100% reproducible.
function makeRng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng, min, maxInclusive) {
  return min + Math.floor(rng() * (maxInclusive - min + 1));
}

function randBigIntBits(rng, bits) {
  let v = 0n;
  let rem = bits;
  while (rem > 0) {
    const chunk = Math.min(30, rem);
    v = (v << BigInt(chunk)) | BigInt(Math.floor(rng() * 2 ** chunk));
    rem -= chunk;
  }
  return v;
}

function concatBytes(parts) {
  const total = parts.reduce((acc, p) => acc + p.length, 0);
  const out = new Uint8Array(total);
  let off = 0;
  for (const p of parts) {
    out.set(p, off);
    off += p.length;
  }
  return out;
}

function encodeU16Bytes(v) {
  return Uint8Array.of(v & 0xff, (v >>> 8) & 0xff);
}

function encodeU32Bytes(v) {
  return Uint8Array.of(v & 0xff, (v >>> 8) & 0xff, (v >>> 16) & 0xff, (v >>> 24) & 0xff);
}

function encodeU64Bytes(v) {
  const b = new Uint8Array(8);
  let rem = BigInt(v);
  for (let i = 0; i < 8; i++) {
    b[i] = Number(rem & 0xffn);
    rem >>= 8n;
  }
  return b;
}

function encodeU128Bytes(v) {
  const b = new Uint8Array(16);
  let rem = BigInt.asUintN(128, BigInt(v));
  for (let i = 0; i < 16; i++) {
    b[i] = Number(rem & 0xffn);
    rem >>= 8n;
  }
  return b;
}

function encodeCompactU8Vec(str) {
  const utf8 = new TextEncoder().encode(str);
  return concatBytes([encodeCompact(utf8.length), ...Array.from(utf8, (byte) => encodeCompact(byte))]);
}

test("SCALE compact mode 0 (single-byte 0..63)", () => {
  for (const v of [0n, 1n, 42n, 63n]) {
    const enc = encodeCompact(v);
    assert.equal(enc.length, 1);
    const r = new ScaleReader(enc);
    assert.equal(r.readCompact(), v);
    assert.equal(r.remaining, 0);
  }
});

test("SCALE compact mode 1 (two-byte 64..16383)", () => {
  for (const v of [64n, 255n, 1000n, 16383n]) {
    const enc = encodeCompact(v);
    assert.equal(enc.length, 2);
    const r = new ScaleReader(enc);
    assert.equal(r.readCompact(), v);
    assert.equal(r.remaining, 0);
  }
});

test("SCALE compact mode 2 (four-byte 16384..2^30-1)", () => {
  for (const v of [16384n, 1000000n, 1073741823n]) {
    const enc = encodeCompact(v);
    assert.equal(enc.length, 4);
    const r = new ScaleReader(enc);
    assert.equal(r.readCompact(), v);
    assert.equal(r.remaining, 0);
  }
});

test("SCALE compact mode 3 (big-int >= 2^30)", () => {
  for (const v of [1073741824n, 1_000_000_000_000n, 340282366920938463463374607431768211455n]) {
    const enc = encodeCompact(v);
    assert.equal(enc[0] & 0x03, 3);
    const r = new ScaleReader(enc);
    assert.equal(r.readCompact(), v);
    assert.equal(r.remaining, 0);
  }
});

test("SCALE I96F32 positive and negative fixed-point decoding", () => {
  const pos = new Uint8Array(16);
  // 1.5 * 2^32 = 6442450944 = 0x180000000
  const pv = 6442450944n;
  for (let i = 0; i < 16; i++) pos[i] = Number((pv >> BigInt(i * 8)) & 0xffn);
  const r1 = new ScaleReader(pos);
  assert.equal(r1.readI96F32().value, 1.5);

  const neg = new Uint8Array(16).fill(0xff);
  // -1 raw = -2^-32
  const r2 = new ScaleReader(neg);
  assert.equal(r2.readI96F32().raw, -1n);
});

test("SCALE encodeU16LE matches Bittensor netuid encoding", () => {
  assert.equal(encodeU16LE(0), "0x0000");
  assert.equal(encodeU16LE(1), "0x0100");
  assert.equal(encodeU16LE(64), "0x4000");
  assert.equal(encodeU16LE(258), "0x0201");
});

test("SCALE Option and Vec<Compact<u8>> decoding", () => {
  // Option::None
  assert.equal(new ScaleReader("0x00").readOption((r) => r.readU8()), null);
  // Option::Some(9)
  assert.equal(new ScaleReader("0x0109").readOption((r) => r.readU8()), 9);
  // Vec<Compact<u8>> for "hi" (len=2, Compact(104), Compact(105))
  const enc = Uint8Array.of(2 << 2, ...encodeCompact(104), ...encodeCompact(105));
  const r = new ScaleReader(enc);
  assert.equal(r.readCompactU8VecString(), "hi");
  assert.equal(r.remaining, 0);
});

test("SCALE hexToBytes / bytesToHex round-trip and trailing assertion", () => {
  const b = hexToBytes("0x00ff10ab");
  assert.equal(bytesToHex(b), "0x00ff10ab");
  const r = new ScaleReader(b);
  r.readU8();
  assert.throws(() => r.assertConsumed(), /trailing bytes/);
});

test("SS58 prefix-42 encode/decode round-trip and leading-zero key", () => {
  const k1 = new Uint8Array(32).fill(0);
  const a1 = encodeSS58(k1, 42);
  assert.ok(a1.startsWith("5"));
  const d1 = decodeSS58(a1);
  assert.equal(d1.prefix, 42);
  assert.deepEqual(d1.pubkey, k1);

  const k2 = Uint8Array.from({ length: 32 }, (_, i) => (i * 13 + 5) & 0xff);
  const a2 = encodeSS58(k2, 42);
  const d2 = decodeSS58(a2);
  assert.equal(d2.prefix, 42);
  assert.deepEqual(d2.pubkey, k2);
  assert.ok(shortSS58(a2, 6, 5).includes("…"));
});

test("SS58 rejects tampered blake2b checksum", () => {
  const key = new Uint8Array(32).fill(42);
  const valid = encodeSS58(key, 42);
  const last = valid.at(-1);
  const flipped = valid.slice(0, -1) + (last === "1" ? "2" : "1");
  assert.throws(() => decodeSS58(flipped), /checksum/);
});

test("formatIP handles IPv4 public, private, and IPv6", () => {
  assert.deepEqual(formatIP(0n, 4), { ip: "0.0.0.0", isPublic: false });
  assert.deepEqual(formatIP((8n << 24n) | (8n << 16n) | (8n << 8n) | 8n, 4), { ip: "8.8.8.8", isPublic: true });
  assert.deepEqual(formatIP((192n << 24n) | (168n << 16n) | (1n << 8n) | 10n, 4), { ip: "192.168.1.10", isPublic: false });
  assert.equal(formatIP(1n, 6).isPublic, false);
});

test("Gini and HHI bounds", () => {
  assert.equal(computeGini([10, 10, 10, 10]), 0);
  assert.ok(computeGini([0, 0, 0, 100]) > 0.7);
  assert.equal(computeHHI([10, 10, 10, 10]), 0.25);
  assert.equal(computeHHI([100, 0, 0]), 1);
});

const mockSubnet = {
  netuid: 99,
  ownerHotkey: "",
  ownerColdkey: "",
  subnetName: "TestPool",
  displayName: "TestPool",
  tokenSymbol: "TST",
  tempo: 360,
  lastStep: "0",
  blocksSinceLastStep: 10,
  emissionRao: "0",
  alphaInRao: "100000000000000", // 100,000 ALPHA
  alphaOutRao: "50000000000000",
  taoInRao: "10000000000000", // 10,000 TAO (spot = 0.1 TAO/alpha)
  alphaOutEmissionRao: "0",
  alphaInEmissionRao: "0",
  taoInEmissionRao: "0",
  pendingAlphaEmissionRao: "0",
  pendingRootEmissionRao: "0",
  subnetVolumeRao: "0",
  networkRegisteredAt: 1000,
  subnetIdentity: null,
  movingPriceRaw: "0",
  movingPrice: 0.1,
  alphaInTao: 100000,
  alphaOutTao: 50000,
  taoInTao: 10000,
  spotPriceTao: 0.1,
  emissionSharePct: 1,
  marketCapTao: 15000
};

test("dTAO AMM buy quote preserves constant product k >= k0", () => {
  const q = quoteTaoToAlpha(mockSubnet, 500);
  assert.equal(q.invariantPreserved, true);
  assert.ok(BigInt(q.kAfter) >= BigInt(q.kBefore));
  assert.ok(q.outputAmount > 0 && q.outputAmount < 5000);
  assert.ok(q.priceImpactBps > 400 && q.priceImpactBps < 600);
});

test("dTAO AMM buy monotonicity & larger slippage for larger trade", () => {
  const q1 = quoteTaoToAlpha(mockSubnet, 100);
  const q2 = quoteTaoToAlpha(mockSubnet, 1000);
  assert.ok(q2.outputAmount > q1.outputAmount);
  assert.ok(q2.priceImpactBps > q1.priceImpactBps);
});

test("dTAO AMM sell quote preserves constant product k >= k0", () => {
  const q = quoteAlphaToTao(mockSubnet, 5000);
  assert.equal(q.invariantPreserved, true);
  assert.ok(BigInt(q.kAfter) >= BigInt(q.kBefore));
  assert.ok(q.outputAmount > 0 && q.outputAmount < 500);
});

test("dTAO AMM handles Root SN0 1:1 safely (buy and sell)", () => {
  const root = { ...mockSubnet, netuid: 0, spotPriceTao: 1 };
  const qb = quoteTaoToAlpha(root, 123);
  assert.equal(qb.outputAmount, 123);
  assert.equal(qb.priceImpactBps, 0);
  assert.equal(qb.invariantPreserved, true);
  const qs = quoteAlphaToTao(root, 456);
  assert.equal(qs.outputAmount, 456);
  assert.equal(qs.priceImpactBps, 0);
  assert.equal(qs.invariantPreserved, true);
});

test("dTAO AMM edge cases: zero, negative, NaN, Infinity, empty reserves, and 1-rao dust", () => {
  for (const amt of [0, -1, -1000, Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
    const qb = quoteTaoToAlpha(mockSubnet, amt);
    assert.equal(qb.outputAmount, 0);
    assert.equal(qb.outputRao, "0");
    assert.equal(qb.priceImpactBps, 0);
    assert.equal(qb.invariantPreserved, true);
    const qs = quoteAlphaToTao(mockSubnet, amt);
    assert.equal(qs.outputAmount, 0);
    assert.equal(qs.outputRao, "0");
    assert.equal(qs.priceImpactBps, 0);
    assert.equal(qs.invariantPreserved, true);
  }

  const emptyPool = { ...mockSubnet, taoInRao: "0", alphaInRao: "0", taoInTao: 0, alphaInTao: 0, spotPriceTao: 0 };
  assert.equal(quoteTaoToAlpha(emptyPool, 100).outputAmount, 0);
  assert.equal(quoteAlphaToTao(emptyPool, 100).outputAmount, 0);
  assert.equal(quoteTaoToAlpha(emptyPool, 100).invariantPreserved, true);

  // 1 rao dust trade must strictly preserve k_after >= k_before
  const dustBuy = quoteTaoToAlpha(mockSubnet, 1e-9);
  assert.equal(dustBuy.inputRao, "1");
  assert.equal(dustBuy.invariantPreserved, true);
  assert.ok(BigInt(dustBuy.kAfter) >= BigInt(dustBuy.kBefore));
  assert.ok(BigInt(dustBuy.outputRao) >= 0n);

  const dustSell = quoteAlphaToTao(mockSubnet, 1e-9);
  assert.equal(dustSell.inputRao, "1");
  assert.equal(dustSell.invariantPreserved, true);
  assert.ok(BigInt(dustSell.kAfter) >= BigInt(dustSell.kBefore));
  assert.ok(BigInt(dustSell.outputRao) >= 0n);
});

test("dTAO AMM extreme whale swaps keep reserves positive and asymptotically bound impact", () => {
  const whaleBuy = quoteTaoToAlpha(mockSubnet, 1_000_000); // 100x TAO reserve
  assert.equal(whaleBuy.invariantPreserved, true);
  assert.ok(BigInt(whaleBuy.kAfter) >= BigInt(whaleBuy.kBefore));
  assert.ok(whaleBuy.alphaReserveAfter > 0 && whaleBuy.outputAmount < mockSubnet.alphaInTao);
  assert.ok(whaleBuy.priceImpactBps > 9_000 && Number.isFinite(whaleBuy.priceImpactBps));
  assert.ok(whaleBuy.spotPriceAfterTao > whaleBuy.effectivePriceTao);
  assert.ok(whaleBuy.effectivePriceTao > whaleBuy.spotPriceBeforeTao);

  const whaleSell = quoteAlphaToTao(mockSubnet, 10_000_000); // 100x Alpha reserve
  assert.equal(whaleSell.invariantPreserved, true);
  assert.ok(BigInt(whaleSell.kAfter) >= BigInt(whaleSell.kBefore));
  assert.ok(whaleSell.taoReserveAfter > 0 && whaleSell.outputAmount < mockSubnet.taoInTao);
  assert.ok(whaleSell.priceImpactBps > 9_000 && whaleSell.priceImpactBps < 10_000);
  assert.ok(whaleSell.spotPriceAfterTao < whaleSell.effectivePriceTao);
  assert.ok(whaleSell.effectivePriceTao < whaleSell.spotPriceBeforeTao);
});

test("dTAO AMM roundtrip buy-then-sell never creates arbitrage profit", () => {
  for (const amount of [0.1, 10, 250, 2500, 15000]) {
    const leg1 = quoteTaoToAlpha(mockSubnet, amount);
    const afterLeg1Pool = {
      ...mockSubnet,
      taoInRao: (BigInt(mockSubnet.taoInRao) + BigInt(leg1.inputRao)).toString(),
      alphaInRao: (BigInt(mockSubnet.alphaInRao) - BigInt(leg1.outputRao)).toString(),
      taoInTao: leg1.taoReserveAfter,
      alphaInTao: leg1.alphaReserveAfter,
      spotPriceTao: leg1.spotPriceAfterTao
    };
    const leg2 = quoteAlphaToTao(afterLeg1Pool, leg1.outputAmount);
    assert.equal(leg1.invariantPreserved, true);
    assert.equal(leg2.invariantPreserved, true);
    assert.ok(BigInt(leg2.kAfter) >= BigInt(leg1.kAfter));
    assert.ok(BigInt(leg1.kAfter) >= BigInt(leg1.kBefore));
    assert.ok(BigInt(leg2.outputRao) <= BigInt(leg1.inputRao), `roundtrip profit leak at ${amount} TAO`);
  }
});

test("dTAO AMM fuzz: 200 randomized pools preserve k-invariant, bounds, and slippage ordering", () => {
  const rng = makeRng(0x20261231);
  for (let i = 0; i < 200; i++) {
    const taoRao = BigInt(randInt(rng, 100, 2_000_000)) * 1_000_000_000n + BigInt(randInt(rng, 0, 999_999_999));
    const alphaRao = BigInt(randInt(rng, 100, 20_000_000)) * 1_000_000_000n + BigInt(randInt(rng, 0, 999_999_999));
    const pool = {
      ...mockSubnet,
      netuid: randInt(rng, 1, 200),
      taoInRao: taoRao.toString(),
      alphaInRao: alphaRao.toString(),
      taoInTao: Number(taoRao) / 1e9,
      alphaInTao: Number(alphaRao) / 1e9,
      spotPriceTao: Number(taoRao) / Number(alphaRao)
    };
    const small = 0.001 + rng() * 50;
    const large = small * (2 + rng() * 50);

    const qb1 = quoteTaoToAlpha(pool, small);
    const qb2 = quoteTaoToAlpha(pool, large);
    assert.equal(qb1.invariantPreserved, true);
    assert.equal(qb2.invariantPreserved, true);
    assert.ok(BigInt(qb1.kAfter) >= BigInt(qb1.kBefore));
    assert.ok(BigInt(qb2.kAfter) >= BigInt(qb2.kBefore));
    assert.ok(BigInt(qb2.outputRao) >= BigInt(qb1.outputRao));
    assert.ok(BigInt(qb2.outputRao) < alphaRao);
    assert.ok(Number.isFinite(qb1.priceImpactBps) && qb1.priceImpactBps >= 0);
    // Strict slippage monotonicity holds above discrete 1-rao integer floor quantization noise
    if (BigInt(qb1.outputRao) >= 100_000n) {
      assert.ok(qb2.priceImpactBps + 0.5 >= qb1.priceImpactBps);
    }

    const qs1 = quoteAlphaToTao(pool, small);
    const qs2 = quoteAlphaToTao(pool, large);
    assert.equal(qs1.invariantPreserved, true);
    assert.equal(qs2.invariantPreserved, true);
    assert.ok(BigInt(qs1.kAfter) >= BigInt(qs1.kBefore));
    assert.ok(BigInt(qs2.kAfter) >= BigInt(qs2.kBefore));
    assert.ok(BigInt(qs2.outputRao) >= BigInt(qs1.outputRao));
    assert.ok(BigInt(qs2.outputRao) < taoRao);
    assert.ok(Number.isFinite(qs1.priceImpactBps) && qs1.priceImpactBps >= 0);
    if (BigInt(qs1.outputRao) >= 100_000n) {
      assert.ok(qs2.priceImpactBps + 0.5 >= qs1.priceImpactBps);
    }
  }
});

test("dTAO AMM live snapshot sweep across all non-root Finney subnets preserves k-invariant", () => {
  const snap = JSON.parse(fs.readFileSync(new URL("../src/data/liveSnapshot.json", import.meta.url), "utf8"));
  const pools = snap.finney.subnets.filter((s) => s.netuid !== 0 && BigInt(s.taoInRao) > 0n && BigInt(s.alphaInRao) > 0n);
  assert.ok(pools.length >= 140, `Expected >=140 Finney pools in snapshot, got ${pools.length}`);
  for (const s of pools) {
    const qb = quoteTaoToAlpha(s, 100);
    const qs = quoteAlphaToTao(s, 100);
    assert.equal(qb.invariantPreserved, true, `Buy invariant failed on SN${s.netuid}`);
    assert.equal(qs.invariantPreserved, true, `Sell invariant failed on SN${s.netuid}`);
    assert.ok(BigInt(qb.kAfter) >= BigInt(qb.kBefore));
    assert.ok(BigInt(qs.kAfter) >= BigInt(qs.kBefore));
    assert.ok(qb.outputAmount > 0 && qs.outputAmount > 0);
  }
});

test("SCALE fuzz: 500 randomized Compact<u*> roundtrips + boundary vectors + negative rejection", () => {
  const boundaries = [
    0n, 1n, 63n, 64n, 127n, 16383n, 16384n,
    (1n << 30n) - 1n, 1n << 30n,
    (1n << 32n) - 1n, 1n << 32n,
    (1n << 64n) - 1n, 1n << 64n,
    (1n << 128n) - 1n, 1n << 128n,
    (1n << 256n) - 1n
  ];
  for (const v of boundaries) {
    const enc = encodeCompact(v);
    const r = new ScaleReader(enc);
    assert.equal(r.readCompact(), v);
    assert.equal(r.remaining, 0);
  }
  assert.throws(() => encodeCompact(-1n), /negative/);

  const rng = makeRng(0x5ca1e964);
  for (let i = 0; i < 500; i++) {
    const bucket = i % 4;
    const v =
      bucket === 0
        ? BigInt(randInt(rng, 0, 63))
        : bucket === 1
        ? BigInt(randInt(rng, 64, 16383))
        : bucket === 2
        ? BigInt(randInt(rng, 16384, 1073741823))
        : (1n << 30n) + randBigIntBits(rng, randInt(rng, 31, 200));
    const enc = encodeCompact(v);
    assert.equal(enc[0] & 0x03, bucket);
    const r = new ScaleReader(enc);
    assert.equal(r.readCompact(), v);
    assert.equal(r.remaining, 0);
    // Any truncated prefix must throw EOF
    if (enc.length > 1) {
      const cut = new ScaleReader(enc.slice(0, enc.length - 1));
      assert.throws(() => cut.readCompact(), /SCALE EOF/);
    }
  }
});

test("SCALE fuzz: 200 compound frame roundtrips with truncation EOF & trailing-byte checks", () => {
  const rng = makeRng(0x147b177e);
  const alphabet = "αβγδετTensorScope-0123456789";
  for (let i = 0; i < 200; i++) {
    const u8 = randInt(rng, 0, 255);
    const flag = rng() > 0.5;
    const u16 = randInt(rng, 0, 65535);
    const u32 = randInt(rng, 0, 0xffffffff);
    const u64 = randBigIntBits(rng, 64);
    const i128Raw = BigInt.asIntN(128, randBigIntBits(rng, 128));
    const key32 = Uint8Array.from({ length: 32 }, () => randInt(rng, 0, 255));
    const compactVal = randBigIntBits(rng, randInt(rng, 4, 96));
    const strLen = randInt(rng, 0, 12);
    const str = Array.from({ length: strLen }, () => alphabet[randInt(rng, 0, alphabet.length - 1)]).join("");
    const optVal = rng() > 0.4 ? randInt(rng, 0, 65535) : null;

    const frame = concatBytes([
      Uint8Array.of(u8, flag ? 1 : 0),
      encodeU16Bytes(u16),
      encodeU32Bytes(u32),
      encodeU64Bytes(u64),
      encodeU128Bytes(i128Raw),
      key32,
      encodeCompact(compactVal),
      encodeCompactU8Vec(str),
      optVal === null ? Uint8Array.of(0) : concatBytes([Uint8Array.of(1), encodeU16Bytes(optVal)])
    ]);

    const r = new ScaleReader(bytesToHex(frame));
    assert.equal(r.readU8(), u8);
    assert.equal(r.readBool(), flag);
    assert.equal(r.readU16(), u16);
    assert.equal(r.readU32(), u32);
    assert.equal(r.readU64(), u64);
    const i96 = r.readI96F32();
    assert.equal(i96.raw, i128Raw);
    assert.equal(i96.value, Number(i128Raw) / 4294967296);
    assert.deepEqual(r.readFixedBytes(32), key32);
    assert.equal(r.readCompact(), compactVal);
    assert.equal(r.readCompactU8VecString(), str);
    assert.equal(r.readOption((rd) => rd.readU16()), optVal);
    r.assertConsumed();

    // Extra trailing byte must be rejected
    const withTrail = new ScaleReader(concatBytes([frame, Uint8Array.of(0xaa)]));
    withTrail.readU8();
    withTrail.readBool();
    withTrail.readU16();
    withTrail.readU32();
    withTrail.readU64();
    withTrail.readI96F32();
    withTrail.readFixedBytes(32);
    withTrail.readCompact();
    withTrail.readCompactU8VecString();
    withTrail.readOption((rd) => rd.readU16());
    assert.throws(() => withTrail.assertConsumed(), /trailing bytes/);
  }
});

test("SCALE rejects invalid bool, Option tag, hex syntax, and out-of-range u16", () => {
  assert.throws(() => new ScaleReader("0x02").readBool(), /Invalid SCALE bool/);
  assert.throws(() => new ScaleReader("0x02").readOption((r) => r.readU8()), /Invalid SCALE Option/);
  assert.throws(() => hexToBytes("0xabc"), /Invalid hex string length/);
  assert.throws(() => hexToBytes("0xzz"), /Invalid hex byte/);
  assert.throws(() => encodeU16LE(-1), /out of range/);
  assert.throws(() => encodeU16LE(65536), /out of range/);
});

test("SS58 fuzz: 100 randomized roundtrips (1-byte & 2-byte prefixes) + tamper rejection", () => {
  const rng = makeRng(0x55842);
  const prefixes = [42, 0, 1, 63, 64, 100, 137, 964, 16383];
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  for (let i = 0; i < 100; i++) {
    const pubkey = Uint8Array.from({ length: 32 }, () => randInt(rng, 0, 255));
    const prefix = prefixes[i % prefixes.length];
    const encoded = encodeSS58(pubkey, prefix);
    const decoded = decodeSS58(encoded);
    assert.equal(decoded.prefix, prefix);
    assert.deepEqual(decoded.pubkey, pubkey);

    // Flip a character at a random index (ensuring a distinct valid Base58 char)
    const idx = randInt(rng, 2, encoded.length - 1);
    const orig = encoded[idx];
    const repl = alphabet[(alphabet.indexOf(orig) + 7) % alphabet.length];
    const tampered = encoded.slice(0, idx) + repl + encoded.slice(idx + 1);
    assert.throws(() => decodeSS58(tampered));
  }
});

test("Yuma honest baseline distributes normalized incentives and dividends", () => {
  const res = runYumaSimulation(buildYumaPreset("honest"));
  assert.equal(res.status, "IMMUNE");
  assert.ok(Math.abs(res.incentives.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  assert.ok(Math.abs(res.dividends.reduce((a, b) => a + b, 0) - 1) < 1e-9);
  assert.ok(res.incentives[0] > res.incentives[5]);
});

test("Yuma cartel (35% < kappa 0.50) clips attacker emission to 0%", () => {
  const res = runYumaSimulation(buildYumaPreset("cartel", { cartelStake: 0.35, kappa: 0.5 }));
  assert.equal(res.status, "IMMUNE");
  assert.equal(res.attackerMinerShare, 0);
  assert.ok(res.clippingRatio > 0.25);
});

test("Yuma cartel (55% >= kappa 0.50) triggers BREACH warning", () => {
  const res = runYumaSimulation(buildYumaPreset("cartel", { cartelStake: 0.55, kappa: 0.5 }));
  assert.equal(res.status, "BREACH");
  assert.ok(res.attackerMinerShare > 0.25);
});

test("Yuma weight-copying penalizes lagging validator dividends", () => {
  const res = runYumaSimulation(buildYumaPreset("copy", { cartelStake: 0.35, bondAlpha: 0.3 }));
  assert.ok(res.attackerValidatorDivShare < 0.35);
  assert.ok(res.clippingRatio > 0.05);
});

test("Yuma sybil flood (35% < kappa 0.50) neutralizes all 3 clone UIDs", () => {
  const res = runYumaSimulation(buildYumaPreset("sybil", { cartelStake: 0.35, kappa: 0.5 }));
  assert.equal(res.status, "IMMUNE");
  assert.equal(res.attackerMinerShare, 0);
});

test("Yuma sybil flood (55% >= kappa 0.50) triggers BREACH and leaks to clones", () => {
  const res = runYumaSimulation(buildYumaPreset("sybil", { cartelStake: 0.55, kappa: 0.5 }));
  assert.equal(res.status, "BREACH");
  assert.ok(res.attackerMinerShare > 0.25);
});

test("Yuma clipping & diagnostic invariants hold across all presets and parameter sweeps", () => {
  const presets = ["honest", "cartel", "copy", "sybil"];
  for (const preset of presets) {
    for (const kappa of [0.35, 0.5, 0.65]) {
      for (const cartelStake of [0.15, 0.35, 0.55]) {
        const res = runYumaSimulation(buildYumaPreset(preset, { kappa, cartelStake, bondAlpha: 0.25 }));
        const V = res.validators.length;
        const M = res.miners.length;
        const totalStake = res.validators.reduce((a, v) => a + v.stake, 0);
        const normStakes = res.validators.map((v) => v.stake / totalStake);

        // Clipping bounds: W_bar[i][j] <= C_j and validatorTrust[i] === sum_j W_bar[i][j]
        for (let i = 0; i < V; i++) {
          let rowSum = 0;
          for (let j = 0; j < M; j++) {
            const wBar = res.clippedWeights[i][j];
            assert.ok(wBar >= 0 && wBar <= res.consensusThreshold[j] + 1e-12);
            rowSum += wBar;
          }
          assert.ok(Math.abs(res.validatorTrust[i] - rowSum) < 1e-12);
          assert.ok(res.validatorTrust[i] >= 0 && res.validatorTrust[i] <= 1 + 1e-12);
        }

        // Clipped stake-weighted mass <= raw stake-weighted mass per miner
        for (let j = 0; j < M; j++) {
          const clippedCol = normStakes.reduce((acc, s, i) => acc + s * res.clippedWeights[i][j], 0);
          assert.ok(res.rawStakeWeighted[j] + 1e-12 >= clippedCol);
        }

        assert.ok(res.clippingRatio >= 0 && res.clippingRatio <= 1);
        assert.ok(res.minerGini >= 0 && res.minerGini <= 1);
        const incSum = res.incentives.reduce((a, b) => a + b, 0);
        const divSum = res.dividends.reduce((a, b) => a + b, 0);
        if (Math.abs(1 - res.clippingRatio) < 1e-12) {
          // Quorum deadlock: neither honest nor adversarial bloc reaches high kappa
          assert.equal(incSum, 0);
          assert.equal(divSum, 0);
          assert.equal(res.minerHhi, 0);
        } else {
          assert.ok(Math.abs(incSum - 1) < 1e-9);
          assert.ok(Math.abs(divSum - 1) < 1e-9);
          assert.ok(res.minerHhi >= 1 / M - 1e-9 && res.minerHhi <= 1 + 1e-9);
        }
        assert.ok(res.verdict.length > 10);
      }
    }
  }
});

test("Yuma kappa boundary transition and bondAlpha sensitivity on weight copiers", () => {
  const safe49 = runYumaSimulation(buildYumaPreset("cartel", { cartelStake: 0.49, kappa: 0.5 }));
  const breach50 = runYumaSimulation(buildYumaPreset("cartel", { cartelStake: 0.5, kappa: 0.5 }));
  const breach51 = runYumaSimulation(buildYumaPreset("cartel", { cartelStake: 0.51, kappa: 0.5 }));
  assert.equal(safe49.status, "IMMUNE");
  assert.equal(safe49.attackerMinerShare, 0);
  assert.equal(breach50.status, "BREACH");
  assert.ok(breach50.attackerMinerShare > 0.25);
  assert.ok(breach51.attackerMinerShare >= breach50.attackerMinerShare);

  // Higher bondAlpha adapts EMA faster away from stale prior bonds, reducing copier dividends
  const slowEma = runYumaSimulation(buildYumaPreset("copy", { cartelStake: 0.35, bondAlpha: 0.05 }));
  const fastEma = runYumaSimulation(buildYumaPreset("copy", { cartelStake: 0.35, bondAlpha: 0.5 }));
  assert.ok(
    fastEma.attackerValidatorDivShare < slowEma.attackerValidatorDivShare,
    `Expected fast bondAlpha (${fastEma.attackerValidatorDivShare}) < slow (${slowEma.attackerValidatorDivShare})`
  );
});

test("Yuma degenerate zero-stake config produces finite zeroed outputs without NaN", () => {
  const res = runYumaSimulation({
    preset: "honest",
    kappa: 0.5,
    bondAlpha: 0.2,
    cartelStake: 0,
    validators: [
      { id: "V0", stake: 0, isAdversarial: false, weights: [0, 0] },
      { id: "V1", stake: 0, isAdversarial: false, weights: [0, 0] }
    ],
    miners: [
      { id: "M0", trueQuality: 0.5, tag: "honest" },
      { id: "M1", trueQuality: 0.5, tag: "honest" }
    ]
  });
  assert.equal(res.clippingRatio, 0);
  assert.ok(res.incentives.every((x) => Number.isFinite(x) && x === 0));
  assert.ok(res.dividends.every((x) => Number.isFinite(x) && x === 0));
});

test("LIVE Finney Mainnet get_all_dynamic_info decodes with zero trailing bytes", async () => {
  const snap = await fetchAllDynamicInfo("finney");
  assert.equal(snap.parity.exact, true);
  assert.equal(snap.parity.trailingBytes, 0);
  assert.ok(snap.blockNumber > 9_800_000);
  assert.ok(snap.specVersion >= 607);
  assert.ok(snap.subnets.length >= 140);
  assert.equal(snap.subnets[0].netuid, 0);
  const sumPct = snap.subnets.filter((s) => s.netuid !== 0).reduce((a, s) => a + s.emissionSharePct, 0);
  assert.ok(Math.abs(sumPct - 100) < 0.05);
});

test("LIVE Finney lite.chain.opentensor.ai matches chain 964 & decodes with zero trailing bytes", async () => {
  const [chainIdRes, dynRes] = await Promise.all([
    rpcCall("https://lite.chain.opentensor.ai/", "eth_chainId", []),
    rpcCall("https://lite.chain.opentensor.ai/", "state_call", ["SubnetInfoRuntimeApi_get_all_dynamic_info", "0x"])
  ]);
  assert.equal(parseInt(chainIdRes.result, 16), 964);
  const dec = decodeDynamicInfoVec(dynRes.result);
  assert.equal(dec.parity.exact, true);
  assert.equal(dec.parity.trailingBytes, 0);
  assert.ok(dec.subnets.length >= 140);
});

test("LIVE Bittensor Testnet get_all_dynamic_info decodes with zero trailing bytes", async () => {
  const snap = await fetchAllDynamicInfo("testnet");
  assert.equal(snap.parity.exact, true);
  assert.equal(snap.parity.trailingBytes, 0);
  assert.ok(snap.blockNumber > 8_000_000);
  assert.ok(snap.subnets.length >= 50);
});

test("LIVE Finney SN1 get_neurons_lite decodes with zero trailing bytes & valid SS58", async () => {
  const mg = await fetchNeuronsLite(1, "finney");
  assert.equal(mg.parity.exact, true);
  assert.equal(mg.parity.trailingBytes, 0);
  assert.ok(mg.neurons.length >= 10);
  for (const n of mg.neurons.slice(0, 5)) {
    const dec = decodeSS58(n.hotkey);
    assert.equal(dec.prefix, 42);
    assert.equal(dec.pubkey.length, 32);
  }
});

test("LIVE Finney owner key SS58 decodes cleanly", async () => {
  const snap = await fetchAllDynamicInfo("finney");
  const sn1 = snap.subnets.find((s) => s.netuid === 1);
  assert.ok(sn1);
  assert.equal(decodeSS58(sn1.ownerColdkey).prefix, 42);
  assert.equal(decodeSS58(sn1.ownerHotkey).prefix, 42);
});
