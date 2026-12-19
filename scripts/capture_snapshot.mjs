import fs from "node:fs";
import path from "node:path";
import {
  fetchAllDynamicInfo,
  fetchNeuronsLite
} from "../dist-core/index.js";

const outDir = path.resolve("src/data");
fs.mkdirSync(outDir, { recursive: true });

console.log("Fetching live Finney Mainnet snapshot...");
const finney = await fetchAllDynamicInfo("finney");
console.log(
  `FINNEY OK: block=#${finney.blockNumber}, specVersion=${finney.specVersion}, subnets=${finney.subnets.length}, wrapper=${finney.parity.wrapper}, parity=${finney.parity.bytesDecoded}/${finney.parity.bytesTotal} (trailing=${finney.parity.trailingBytes}), latency=${finney.latencyMs}ms`
);

console.log("Fetching live Bittensor Testnet snapshot...");
const testnet = await fetchAllDynamicInfo("testnet");
console.log(
  `TESTNET OK: block=#${testnet.blockNumber}, specVersion=${testnet.specVersion}, subnets=${testnet.subnets.length}, wrapper=${testnet.parity.wrapper}, parity=${testnet.parity.bytesDecoded}/${testnet.parity.bytesTotal} (trailing=${testnet.parity.trailingBytes}), latency=${testnet.latencyMs}ms`
);

console.log("Fetching live Finney SN1 & SN64 metagraphs...");
const sn1 = await fetchNeuronsLite(1, "finney");
console.log(
  `SN1 OK: neurons=${sn1.neurons.length}, validators=${sn1.metrics.validatorPermits}, publicAxons=${sn1.metrics.publicAxons} (${sn1.metrics.healthyAxonPct.toFixed(1)}%), gini=${sn1.metrics.emissionGini.toFixed(3)}, parity=${sn1.parity.bytesDecoded}/${sn1.parity.bytesTotal} (trailing=${sn1.parity.trailingBytes})`
);

let sn64 = null;
try {
  sn64 = await fetchNeuronsLite(64, "finney");
  console.log(
    `SN64 OK: neurons=${sn64.neurons.length}, validators=${sn64.metrics.validatorPermits}, publicAxons=${sn64.metrics.publicAxons} (${sn64.metrics.healthyAxonPct.toFixed(1)}%), gini=${sn64.metrics.emissionGini.toFixed(3)}, parity=${sn64.parity.bytesDecoded}/${sn64.parity.bytesTotal} (trailing=${sn64.parity.trailingBytes})`
  );
} catch (err) {
  console.warn("SN64 note:", err.message);
}

const sampleSubnets = finney.subnets.slice(0, 6).map((s) => ({
  netuid: s.netuid,
  name: s.displayName,
  symbol: s.tokenSymbol,
  spotPriceTao: Number(s.spotPriceTao.toFixed(6)),
  taoInTao: Number(s.taoInTao.toFixed(2)),
  ownerHotkey: s.ownerHotkey
}));
console.log("Sample Finney subnets:", JSON.stringify(sampleSubnets, null, 2));

const snapshot = {
  capturedAt: new Date().toISOString(),
  finney,
  testnet,
  metagraphs: {
    "1": sn1,
    ...(sn64 ? { "64": sn64 } : {})
  }
};

const outPath = path.join(outDir, "liveSnapshot.json");
fs.writeFileSync(outPath, JSON.stringify(snapshot, null, 2));
console.log(`Saved ${outPath} (${fs.statSync(outPath).size} bytes)`);
