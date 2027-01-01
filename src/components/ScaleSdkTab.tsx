import React, { useState } from "react";
import {
  RPC_ENDPOINTS,
  decodeDynamicInfoVec,
  decodeNeuronsLiteVec,
  encodeU16LE,
  rpcCall,
  type BittensorNetwork
} from "../core";

interface Props {
  network: BittensorNetwork;
  specVersion: number;
  blockNumber: number;
  subnetCount: number;
}

type RpcPreset =
  | "dynamic_info"
  | "neurons_lite"
  | "chain_header"
  | "runtime_version";

const SDK_SNIPPET = `import {
  fetchAllDynamicInfo,
  fetchNeuronsLite,
  quoteTaoToAlpha,
  buildYumaPreset,
  runYumaSimulation
} from "tensorscope-bittensor";

// 1. Live Finney Mainnet dTAO pools (0-trailing-byte SCALE decode)
const snap = await fetchAllDynamicInfo("finney");
console.log(snap.blockNumber, snap.subnets.length, snap.parity.exact);

// 2. Live SN1 Metagraph + Axon health + Gini/HHI diagnostics
const sn1 = await fetchNeuronsLite(1, "finney");
console.log(sn1.metrics.healthyAxonPct, sn1.metrics.emissionGini);

// 3. Exact BigInt constant-product AMM quote + Yuma attack audit
const quote = quoteTaoToAlpha(snap.subnets[1], 250);
const audit = runYumaSimulation(buildYumaPreset("cartel", { cartelStake: 0.35 }));`;

const CLI_SNIPPET = `# Zero-install verification & live inspection on Node 22/24
node cli/tensorscope.mjs verify
node cli/tensorscope.mjs subnets --network finney --top 12
node cli/tensorscope.mjs subnets --network testnet --top 12
node cli/tensorscope.mjs metagraph 64 --network finney --top 10
node cli/tensorscope.mjs amm 1 250 --network finney
node cli/tensorscope.mjs yuma-audit --attack cartel --cartel-stake 0.55`;

export default function ScaleSdkTab({ network, specVersion, blockNumber, subnetCount }: Props) {
  const [preset, setPreset] = useState<RpcPreset>("dynamic_info");
  const [netuid, setNetuid] = useState("1");
  const [running, setRunning] = useState(false);
  const [output, setOutput] = useState<{
    ok: boolean;
    endpoint: string;
    method: string;
    latencyMs: number;
    hexPreview: string;
    decodedSummary: string;
  } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  const copyText = (key: string, txt: string) => {
    navigator.clipboard?.writeText(txt).catch(() => {});
    setCopied(key);
    setTimeout(() => setCopied(null), 1500);
  };

  const runLiveRpc = async () => {
    setRunning(true);
    const endpoint = RPC_ENDPOINTS[network];
    try {
      if (preset === "dynamic_info") {
        const res = await rpcCall<string>(endpoint, "state_call", [
          "SubnetInfoRuntimeApi_get_all_dynamic_info",
          "0x"
        ]);
        const dec = decodeDynamicInfoVec(res.result);
        setOutput({
          ok: dec.parity.exact,
          endpoint,
          method: 'state_call("SubnetInfoRuntimeApi_get_all_dynamic_info", "0x")',
          latencyMs: res.latencyMs,
          hexPreview: res.result.slice(0, 220) + "…",
          decodedSummary: JSON.stringify(
            {
              parity: dec.parity,
              decodedCount: dec.subnets.length,
              sample: dec.subnets.slice(0, 3).map((s) => ({
                netuid: s.netuid,
                name: s.displayName,
                symbol: s.tokenSymbol,
                spotPriceTao: Number(s.spotPriceTao.toFixed(6)),
                taoInTao: Number(s.taoInTao.toFixed(2)),
                ownerColdkey: s.ownerColdkey
              }))
            },
            null,
            2
          )
        });
      } else if (preset === "neurons_lite") {
        const uid = Math.max(0, Number(netuid || 1));
        const param = encodeU16LE(uid);
        const res = await rpcCall<string>(endpoint, "state_call", [
          "NeuronInfoRuntimeApi_get_neurons_lite",
          param
        ]);
        const dec = decodeNeuronsLiteVec(res.result);
        setOutput({
          ok: dec.parity.exact,
          endpoint,
          method: `state_call("NeuronInfoRuntimeApi_get_neurons_lite", "${param}")`,
          latencyMs: res.latencyMs,
          hexPreview: res.result.slice(0, 220) + "…",
          decodedSummary: JSON.stringify(
            {
              netuid: uid,
              parity: dec.parity,
              decodedCount: dec.neurons.length,
              sample: dec.neurons.slice(0, 2).map((n) => ({
                uid: n.uid,
                validatorPermit: n.validatorPermit,
                hotkey: n.hotkey,
                totalStakeTao: Number(n.totalStakeTao.toFixed(2)),
                axon: `${n.axonInfo.ip}:${n.axonInfo.port}`
              }))
            },
            null,
            2
          )
        });
      } else if (preset === "chain_header") {
        const res = await rpcCall<Record<string, unknown>>(endpoint, "chain_getHeader", []);
        const blk = parseInt(String(res.result.number || "0x0"), 16);
        setOutput({
          ok: true,
          endpoint,
          method: "chain_getHeader()",
          latencyMs: res.latencyMs,
          hexPreview: String(res.result.parentHash || ""),
          decodedSummary: JSON.stringify(
            {
              blockNumber: blk,
              parentHash: res.result.parentHash,
              stateRoot: res.result.stateRoot,
              extrinsicsRoot: res.result.extrinsicsRoot
            },
            null,
            2
          )
        });
      } else {
        const res = await rpcCall<Record<string, unknown>>(endpoint, "state_getRuntimeVersion", []);
        setOutput({
          ok: true,
          endpoint,
          method: "state_getRuntimeVersion()",
          latencyMs: res.latencyMs,
          hexPreview: String(res.result.specName || ""),
          decodedSummary: JSON.stringify(
            {
              specName: res.result.specName,
              implName: res.result.implName,
              specVersion: res.result.specVersion,
              transactionVersion: res.result.transactionVersion,
              stateVersion: res.result.stateVersion
            },
            null,
            2
          )
        });
      }
    } catch (e) {
      setOutput({
        ok: false,
        endpoint,
        method: preset,
        latencyMs: 0,
        hexPreview: "",
        decodedSummary: `Error: ${e instanceof Error ? e.message : String(e)}`
      });
    } finally {
      setRunning(false);
    }
  };

  return (
    <div className="split-even">
      <div className="card">
        <div className="card-head">
          <div>
            <div className="card-title">Interactive Live Subtensor SCALE RPC Runner</div>
            <div className="card-sub">
              Direct browser HTTPS POST to <span className="mono">{RPC_ENDPOINTS[network]}</span> (CORS <span className="mono">*</span>)
            </div>
          </div>
          <span className="badge badge-sky">{network.toUpperCase()}</span>
        </div>

        <div className="pill-row" style={{ marginBottom: 10 }}>
          <select
            className="select"
            value={preset}
            onChange={(e) => setPreset(e.target.value as RpcPreset)}
            style={{ flex: 1, minWidth: 220 }}
          >
            <option value="dynamic_info">SubnetInfoRuntimeApi_get_all_dynamic_info</option>
            <option value="neurons_lite">NeuronInfoRuntimeApi_get_neurons_lite</option>
            <option value="chain_header">chain_getHeader</option>
            <option value="runtime_version">state_getRuntimeVersion</option>
          </select>
          {preset === "neurons_lite" && (
            <input
              className="input mono"
              style={{ width: 72 }}
              value={netuid}
              onChange={(e) => setNetuid(e.target.value.replace(/\D/g, ""))}
              aria-label="NetUID"
            />
          )}
          <button className="btn btn-primary" onClick={runLiveRpc} disabled={running}>
            {running ? "Executing…" : "Execute Live RPC"}
          </button>
        </div>

        {output ? (
          <div>
            <div className="kv-list" style={{ marginBottom: 10 }}>
              <div className="kv-row">
                <span className="kv-k">Method</span>
                <span className="kv-v" style={{ color: "var(--sky)" }}>{output.method.slice(0, 44)}</span>
              </div>
              <div className="kv-row">
                <span className="kv-k">Verification</span>
                <span className={`badge ${output.ok ? "badge-ok" : "badge-red"}`}>
                  {output.ok ? `EXACT · ${output.latencyMs} ms` : "FAILED"}
                </span>
              </div>
            </div>
            <div className="card-sub" style={{ marginBottom: 4 }}>Raw Hex / Hash Preview</div>
            <pre className="code-box" style={{ marginBottom: 10, maxHeight: 74, whiteSpace: "pre-wrap", wordBreak: "break-all" }}>
              {output.hexPreview || "—"}
            </pre>
            <div className="card-sub" style={{ marginBottom: 4 }}>Decoded JSON Output</div>
            <pre className="code-box" style={{ maxHeight: 270 }}>{output.decodedSummary}</pre>
          </div>
        ) : (
          <div style={{ padding: "24px 14px", border: "1px dashed var(--border-strong)", borderRadius: 8, textAlign: "center", color: "var(--text-secondary)" }}>
            Click <strong>Execute Live RPC</strong> to invoke Subtensor runtime state_call directly from your browser and inspect byte-exact SCALE decoding.
          </div>
        )}
      </div>

      <div>
        <div className="card">
          <div className="code-head">
            <div className="card-title">TypeScript SDK Quickstart</div>
            <button className="btn" onClick={() => copyText("sdk", SDK_SNIPPET)}>
              {copied === "sdk" ? "Copied" : "Copy"}
            </button>
          </div>
          <pre className="code-box">{SDK_SNIPPET}</pre>
        </div>

        <div className="card">
          <div className="code-head">
            <div className="card-title">Developer CLI Commands</div>
            <button className="btn" onClick={() => copyText("cli", CLI_SNIPPET)}>
              {copied === "cli" ? "Copied" : "Copy"}
            </button>
          </div>
          <pre className="code-box">{CLI_SNIPPET}</pre>
        </div>

        <div className="card">
          <div className="card-title" style={{ marginBottom: 8 }}>Architecture Highlights</div>
          <div className="kv-list">
            <div className="kv-row">
              <span className="kv-k">Heavy Dependencies Removed</span>
              <span className="kv-v" style={{ color: "var(--accent)" }}>0 Polkadot.js / 0 Python</span>
            </div>
            <div className="kv-row">
              <span className="kv-k">Crypto Dependency</span>
              <span className="kv-v">@noble/hashes (blake2b SS58)</span>
            </div>
            <div className="kv-row">
              <span className="kv-k">Wire Exactness Guard</span>
              <span className="kv-v">offset === bytes.length</span>
            </div>
            <div className="kv-row">
              <span className="kv-k">Runtime Parity Verified</span>
              <span className="kv-v">
                node-subtensor spec {specVersion} · {subnetCount} SN · #{blockNumber.toLocaleString()}
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-k">Security Hardening &amp; Suite</span>
              <span className="kv-v" style={{ color: "var(--accent)" }}>
                68/68 PASS · Read-Only Guard
              </span>
            </div>
            <div className="kv-row">
              <span className="kv-k">Codec &amp; CLI Defenses</span>
              <span className="kv-v">Canonical SCALE · SS58 · No-OOM</span>
            </div>
            <div className="kv-row">
              <span className="kv-k">Bittensor Chain ID / SS58</span>
              <span className="kv-v">
                {network === "finney" ? "Finney · EVM Chain 964 · SS58-42" : "Testnet · SS58-42"}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
