#!/usr/bin/env node
import {
  fetchAllDynamicInfo,
  fetchNeuronsLite,
  quoteTaoToAlpha,
  quoteAlphaToTao,
  buildYumaPreset,
  runYumaSimulation,
  encodeSS58,
  decodeSS58,
  shortSS58,
  formatTaoCompact,
  ScaleReader,
  encodeCompact
} from "../dist-core/index.js";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const VALID_NETWORKS = new Set(["finney", "testnet"]);
const VALID_ATTACKS = new Set(["honest", "cartel", "copy", "sybil"]);
const ALLOWED_FLAGS = {
  subnets: new Set(["network", "top", "json"]),
  metagraph: new Set(["network", "top", "json"]),
  amm: new Set(["network", "sell", "json"]),
  "yuma-audit": new Set(["attack", "cartel-stake", "kappa", "bond-alpha", "json"]),
  verify: new Set([]),
  help: new Set(["help"])
};

function parseFlags(argv) {
  const positional = [];
  const flags = Object.create(null);
  let afterDoubleDash = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!afterDoubleDash && a === "--") {
      afterDoubleDash = true;
      continue;
    }
    if (!afterDoubleDash && (a === "-h" || a === "--help")) {
      flags.help = true;
      continue;
    }
    if (!afterDoubleDash && a.startsWith("--")) {
      const raw = a.slice(2);
      const eqIdx = raw.indexOf("=");
      let key;
      let val;
      if (eqIdx !== -1) {
        key = raw.slice(0, eqIdx);
        val = raw.slice(eqIdx + 1);
      } else {
        key = raw;
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith("--")) {
          val = next;
          i++;
        } else {
          val = true;
        }
      }
      if (!key || FORBIDDEN_KEYS.has(key)) {
        throw new Error(`Invalid or forbidden CLI flag: --${key}`);
      }
      flags[key] = val;
    } else {
      positional.push(a);
    }
  }
  return { positional, flags };
}

function parseBoolFlag(value, name) {
  if (value === undefined || value === false) return false;
  if (value === true || value === "true") return true;
  if (value === "false") return false;
  throw new Error(`Invalid boolean value for --${name}: ${String(value)}`);
}

function parseNumberFlag(value, name, fallback, min, max, integer = false) {
  if (value === undefined) return fallback;
  if (typeof value === "boolean" || value.trim() === "") {
    throw new Error(`Invalid numeric value for --${name}: ${String(value)}`);
  }
  const n = Number(value);
  if (!Number.isFinite(n) || (integer && !Number.isInteger(n)) || n < min || n > max) {
    throw new Error(
      `Flag --${name} must be a${integer ? "n integer" : " number"} in [${min}, ${max}], got: ${String(value)}`
    );
  }
  return n;
}

function parseNetuid(raw, fallback = 1) {
  if (raw === undefined) return fallback;
  if (String(raw).trim() === "") {
    throw new Error(`Invalid netuid: ${String(raw)}`);
  }
  const netuid = Number(raw);
  if (!Number.isInteger(netuid) || netuid < 0 || netuid > 65535) {
    throw new Error(`Invalid netuid (expected integer 0..65535): ${String(raw)}`);
  }
  return netuid;
}

function printUsage() {
  console.log(`TensorScope CLI — Zero Polkadot.js / Zero Python Bittensor Subtensor SCALE SDK & Debugger
Usage:
  node cli/tensorscope.mjs subnets [--network finney|testnet] [--top 15] [--json]
  node cli/tensorscope.mjs metagraph <netuid> [--network finney|testnet] [--top 15] [--json]
  node cli/tensorscope.mjs amm <netuid> <amount> [--sell] [--network finney|testnet] [--json]
  node cli/tensorscope.mjs yuma-audit [--attack honest|cartel|copy|sybil] [--cartel-stake 0.35] [--kappa 0.5] [--bond-alpha 0.2] [--json]
  node cli/tensorscope.mjs verify`);
}

function pad(str, len, right = false) {
  const s = String(str);
  if (s.length >= len) return s.slice(0, len);
  const gap = " ".repeat(len - s.length);
  return right ? gap + s : s + gap;
}

function validateAllowedFlags(cmd, flags) {
  const allowed = Object.hasOwn(ALLOWED_FLAGS, cmd) ? ALLOWED_FLAGS[cmd] : null;
  if (!allowed) return;
  for (const key of Object.keys(flags)) {
    if (!allowed.has(key)) {
      throw new Error(`Unknown flag --${key} for command '${cmd}'`);
    }
  }
}

async function run() {
  const { positional, flags } = parseFlags(process.argv.slice(2));
  const rawCmd = positional[0];
  if (!rawCmd || rawCmd === "help" || flags.help) {
    printUsage();
    return;
  }
  const cmd = rawCmd;
  if (!Object.hasOwn(ALLOWED_FLAGS, cmd)) {
    printUsage();
    throw new Error(`Unknown command: ${cmd}`);
  }
  validateAllowedFlags(cmd, flags);

  let network = "finney";
  if (flags.network !== undefined) {
    if (typeof flags.network !== "string" || !VALID_NETWORKS.has(flags.network)) {
      throw new Error(`Invalid --network value (expected finney|testnet): ${String(flags.network)}`);
    }
    network = flags.network;
  }
  const top = parseNumberFlag(flags.top, "top", 15, 1, 1000, true);
  const asJson = parseBoolFlag(flags.json, "json");

  if (cmd === "subnets") {
    const snap = await fetchAllDynamicInfo(network);
    const sorted = [...snap.subnets].sort((a, b) => b.taoInTao - a.taoInTao).slice(0, top);
    if (asJson) {
      console.log(JSON.stringify({ ...snap, subnets: sorted }, null, 2));
      return;
    }
    console.log(
      `TensorScope · ${snap.network.toUpperCase()} Block #${snap.blockNumber} · specVersion ${snap.specVersion} · ${snap.subnets.length} subnets (${snap.latencyMs}ms)`
    );
    console.log(
      `SCALE parity: ${snap.parity.wrapper} · ${snap.parity.bytesDecoded}/${snap.parity.bytesTotal} bytes (trailing=${snap.parity.trailingBytes})`
    );
    console.log("-".repeat(98));
    console.log(
      `${pad("UID", 4)} ${pad("NAME", 20)} ${pad("SYM", 6)} ${pad("PRICE(τ)", 11, true)} ${pad("TAO POOL", 12, true)} ${pad("EMIT %", 8, true)} ${pad("TEMPO", 6, true)} ${pad("OWNER SS58", 16)}`
    );
    for (const s of sorted) {
      console.log(
        `${pad(s.netuid, 4)} ${pad(s.displayName, 20)} ${pad(s.tokenSymbol, 6)} ${pad(s.spotPriceTao.toFixed(5), 11, true)} ${pad(formatTaoCompact(s.taoInTao), 12, true)} ${pad(s.emissionSharePct.toFixed(2) + "%", 8, true)} ${pad(s.tempo, 6, true)} ${pad(shortSS58(s.ownerColdkey, 6, 5), 16)}`
      );
    }
    return;
  }

  if (cmd === "metagraph") {
    const netuid = parseNetuid(positional[1], 1);
    const mg = await fetchNeuronsLite(netuid, network);
    const sorted = [...mg.neurons].sort((a, b) => b.totalStakeTao - a.totalStakeTao).slice(0, top);
    if (asJson) {
      console.log(JSON.stringify({ ...mg, neurons: sorted }, null, 2));
      return;
    }
    console.log(
      `TensorScope · ${mg.network.toUpperCase()} SN${netuid} Metagraph · ${mg.metrics.totalNeurons} UIDs · ${mg.metrics.validatorPermits} validators · ${mg.metrics.healthyAxonPct.toFixed(1)}% public axons (${mg.latencyMs}ms)`
    );
    console.log(
      `SCALE parity: ${mg.parity.bytesDecoded}/${mg.parity.bytesTotal} bytes · Gini=${mg.metrics.emissionGini.toFixed(3)} · HHI=${mg.metrics.emissionHhi.toFixed(3)}`
    );
    console.log("-".repeat(102));
    console.log(
      `${pad("UID", 4)} ${pad("ROLE", 6)} ${pad("HOTKEY", 14)} ${pad("STAKE(τ)", 12, true)} ${pad("INCENT", 8, true)} ${pad("DIVS", 8, true)} ${pad("TRUST", 8, true)} ${pad("AXON ENDPOINT", 24)} ${pad("STAT", 6)}`
    );
    for (const n of sorted) {
      const ep = n.axonInfo.port > 0 ? `${n.axonInfo.ip}:${n.axonInfo.port}` : "offline";
      console.log(
        `${pad(n.uid, 4)} ${pad(n.validatorPermit ? "VAL" : "MIN", 6)} ${pad(shortSS58(n.hotkey, 5, 5), 14)} ${pad(formatTaoCompact(n.totalStakeTao), 12, true)} ${pad((n.incentive * 100).toFixed(2) + "%", 8, true)} ${pad((n.dividends * 100).toFixed(2) + "%", 8, true)} ${pad((n.trust * 100).toFixed(2) + "%", 8, true)} ${pad(ep, 24)} ${pad(n.active ? "ACT" : "IDLE", 6)}`
      );
    }
    return;
  }

  if (cmd === "amm") {
    const netuid = parseNetuid(positional[1], 1);
    const rawAmount = positional[2];
    const amount = rawAmount === undefined ? 100 : Number(rawAmount);
    if ((rawAmount !== undefined && String(rawAmount).trim() === "") || !Number.isFinite(amount) || amount <= 0 || amount > 1e18) {
      throw new Error(`Invalid swap amount (expected positive finite number <= 1e18): ${String(rawAmount)}`);
    }
    const sell = parseBoolFlag(flags.sell, "sell");
    const snap = await fetchAllDynamicInfo(network);
    const subnet = snap.subnets.find((s) => s.netuid === netuid);
    if (!subnet) throw new Error(`Subnet SN${netuid} not found on ${network}`);
    const q = sell ? quoteAlphaToTao(subnet, amount) : quoteTaoToAlpha(subnet, amount);
    if (asJson) {
      console.log(JSON.stringify(q, null, 2));
      return;
    }
    console.log(`TensorScope dTAO AMM Quote · ${network.toUpperCase()} SN${netuid} (${subnet.displayName})`);
    console.log(`  Direction:       ${sell ? "SELL ALPHA -> TAO" : "BUY ALPHA <- TAO"}`);
    console.log(`  Input:           ${amount} ${sell ? subnet.tokenSymbol : "TAO"}`);
    console.log(`  Output:          ${q.outputAmount.toFixed(6)} ${sell ? "TAO" : subnet.tokenSymbol}`);
    console.log(`  Spot Before:     ${q.spotPriceBeforeTao.toFixed(6)} TAO/α`);
    console.log(`  Effective Price: ${q.effectivePriceTao.toFixed(6)} TAO/α`);
    console.log(`  Price Impact:    ${q.priceImpactBps.toFixed(2)} bps`);
    console.log(`  k Invariant:     ${q.invariantPreserved ? "PASS (k_after >= k_before)" : "FAIL"}`);
    return;
  }

  if (cmd === "yuma-audit") {
    let attack = "cartel";
    if (flags.attack !== undefined) {
      if (typeof flags.attack !== "string" || !VALID_ATTACKS.has(flags.attack)) {
        throw new Error(
          `Invalid --attack value (expected honest|cartel|copy|sybil): ${String(flags.attack)}`
        );
      }
      attack = flags.attack;
    }
    const cartelStake = parseNumberFlag(flags["cartel-stake"], "cartel-stake", 0.35, 0.05, 0.65);
    const kappa = parseNumberFlag(flags.kappa, "kappa", 0.5, 0.01, 1);
    const bondAlpha = parseNumberFlag(flags["bond-alpha"], "bond-alpha", 0.2, 0, 1);
    const cfg = buildYumaPreset(attack, { cartelStake, kappa, bondAlpha });
    const res = runYumaSimulation(cfg);
    if (asJson) {
      console.log(JSON.stringify(res, null, 2));
      return;
    }
    console.log(`TensorScope Yuma Consensus Audit · preset=${res.preset} · kappa=${res.kappa} · cartelStake=${res.cartelStake}`);
    console.log(`  Status:             ${res.status}`);
    console.log(`  Verdict:            ${res.verdict}`);
    console.log(`  Clipping Ratio:     ${(res.clippingRatio * 100).toFixed(2)}%`);
    console.log(`  Attacker Miner %:   ${(res.attackerMinerShare * 100).toFixed(2)}%`);
    console.log(`  Attacker Div %:     ${(res.attackerValidatorDivShare * 100).toFixed(2)}%`);
    console.log(`  Miner Gini / HHI:   ${res.minerGini.toFixed(3)} / ${res.minerHhi.toFixed(3)}`);
    return;
  }

  if (cmd === "verify") {
    const checks = [];
    const record = (name, ok, detail) => {
      checks.push({ name, ok, detail });
      console.log(`${ok ? "[PASS]" : "[FAIL]"} ${pad(name, 34)} ${detail}`);
    };

    // 1. SCALE compact roundtrip
    const cvals = [0n, 42n, 63n, 64n, 16383n, 16384n, 1073741823n, 1073741824n, 999999999999999999n];
    const cOk = cvals.every((v) => {
      const r = new ScaleReader(encodeCompact(v));
      return r.readCompact() === v && r.remaining === 0;
    });
    record("scale_compact_modes_0_1_2_3", cOk, `${cvals.length} vectors round-tripped`);

    // 2. SS58 prefix-42 roundtrip
    const key = new Uint8Array(32).fill(7);
    const addr = encodeSS58(key, 42);
    const dec = decodeSS58(addr);
    const ssOk = dec.prefix === 42 && dec.pubkey.every((b, i) => b === key[i]);
    record("ss58_prefix42_roundtrip", ssOk, `${shortSS58(addr, 8, 6)}`);

    // 3. Live Finney Mainnet get_all_dynamic_info
    const finney = await fetchAllDynamicInfo("finney");
    record(
      "finney_dynamic_info_exact",
      finney.parity.exact && finney.subnets.length >= 60,
      `blk=#${finney.blockNumber} spec=${finney.specVersion} subnets=${finney.subnets.length} ${finney.parity.bytesDecoded}/${finney.parity.bytesTotal}B (${finney.latencyMs}ms)`
    );

    // 4. Live Testnet get_all_dynamic_info
    const testnet = await fetchAllDynamicInfo("testnet");
    record(
      "testnet_dynamic_info_exact",
      testnet.parity.exact && testnet.subnets.length >= 50,
      `blk=#${testnet.blockNumber} spec=${testnet.specVersion} subnets=${testnet.subnets.length} ${testnet.parity.bytesDecoded}/${testnet.parity.bytesTotal}B (${testnet.latencyMs}ms)`
    );

    // 5. Live Finney SN1 metagraph
    const sn1 = await fetchNeuronsLite(1, "finney");
    record(
      "finney_sn1_neurons_lite_exact",
      sn1.parity.exact && sn1.neurons.length >= 10,
      `uids=${sn1.neurons.length} vals=${sn1.metrics.validatorPermits} axons=${sn1.metrics.healthyAxonPct.toFixed(1)}% ${sn1.parity.bytesDecoded}/${sn1.parity.bytesTotal}B`
    );

    // 6. SS58 validity across real decoded Finney hotkey
    const firstKey = sn1.neurons[0]?.hotkey || "";
    try {
      const parsedReal = decodeSS58(firstKey);
      record(
        "real_finney_ss58_checksum",
        parsedReal.prefix === 42 && parsedReal.pubkey.length === 32,
        shortSS58(firstKey, 8, 6)
      );
    } catch (err) {
      record("real_finney_ss58_checksum", false, String(err.message || err));
    }

    // 7. dTAO AMM conservation
    const snNonRoot = finney.subnets.find((s) => s.netuid === 1 && s.taoInTao > 0);
    if (snNonRoot) {
      const q = quoteTaoToAlpha(snNonRoot, 250);
      record(
        "dtao_amm_k_conservation",
        q.invariantPreserved && q.outputAmount > 0,
        `250τ -> ${q.outputAmount.toFixed(2)}α impact=${q.priceImpactBps.toFixed(1)}bps`
      );
    } else {
      record("dtao_amm_k_conservation", false, "SN1 pool missing or empty");
    }

    // 8. Emission share sum = 100%
    const sumPct = finney.subnets.filter((s) => s.netuid !== 0).reduce((a, s) => a + s.emissionSharePct, 0);
    record("dtao_emission_share_sum_100", Math.abs(sumPct - 100) < 0.01, `sum=${sumPct.toFixed(4)}%`);

    // 9. Yuma cartel neutralized below kappa
    const yImmune = runYumaSimulation(buildYumaPreset("cartel", { cartelStake: 0.35, kappa: 0.5 }));
    record("yuma_cartel_neutralized_35pct", yImmune.status === "IMMUNE" && yImmune.attackerMinerShare === 0, `attacker=${(yImmune.attackerMinerShare * 100).toFixed(1)}%`);

    // 10. Yuma cartel breach warning above kappa
    const yBreach = runYumaSimulation(buildYumaPreset("cartel", { cartelStake: 0.55, kappa: 0.5 }));
    record("yuma_cartel_breach_detected_55pct", yBreach.status === "BREACH" && yBreach.attackerMinerShare > 0.25, `attacker=${(yBreach.attackerMinerShare * 100).toFixed(1)}%`);

    const passed = checks.filter((c) => c.ok).length;
    console.log(`\nSummary: ${passed}/${checks.length} PASS`);
    process.exit(passed === checks.length ? 0 : 1);
  }
}

run().catch((err) => {
  console.error("ERROR:", err.message || err);
  process.exit(1);
});
