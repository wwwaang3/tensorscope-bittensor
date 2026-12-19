import test from "node:test";
import assert from "node:assert/strict";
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
  fetchAllDynamicInfo,
  fetchNeuronsLite,
  quoteTaoToAlpha,
  quoteAlphaToTao,
  buildYumaPreset,
  runYumaSimulation,
  computeGini,
  computeHHI
} from "../dist-core/index.js";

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

test("dTAO AMM handles Root SN0 1:1 safely", () => {
  const root = { ...mockSubnet, netuid: 0, spotPriceTao: 1 };
  const q = quoteTaoToAlpha(root, 123);
  assert.equal(q.outputAmount, 123);
  assert.equal(q.priceImpactBps, 0);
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

test("LIVE Finney Mainnet get_all_dynamic_info decodes with zero trailing bytes", async () => {
  const snap = await fetchAllDynamicInfo("finney");
  assert.equal(snap.parity.exact, true);
  assert.equal(snap.parity.trailingBytes, 0);
  assert.ok(snap.blockNumber > 9_000_000);
  assert.ok(snap.subnets.length >= 60);
  assert.equal(snap.subnets[0].netuid, 0);
  const sumPct = snap.subnets.filter((s) => s.netuid !== 0).reduce((a, s) => a + s.emissionSharePct, 0);
  assert.ok(Math.abs(sumPct - 100) < 0.05);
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
