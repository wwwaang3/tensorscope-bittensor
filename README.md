# τ TensorScope

**Zero-dependency TypeScript SCALE SDK, Live Finney/Testnet dTAO AMM & Metagraph/Axon Debugger, Deterministic Yuma Consensus Anti-Gaming Lab, and Developer CLI for Bittensor.**

Built for the **2026 Bittensor Global Hackathon** — **Track 2: Bittensor Developer Tools & Infrastructure**.

- **Live Web Console:** https://wwwaang3.github.io/tensorscope-bittensor/
- **Narrated Demo Video (~81s, H.264 1280×720 + AAC, 1.8 MB):** https://wwwaang3.github.io/tensorscope-bittensor/media/tensorscope_demo.mp4
- **Source Repository (MIT):** https://github.com/wwwaang3/tensorscope-bittensor
- **Cost / Execution Model:** **$0.00 real wallet spend** — 100% read-only Finney/Testnet Subtensor JSON-RPC & local unit/fuzz verification (zero transactions, zero private keys).

---

## Why TensorScope? (Problem & Impact)

Building dashboards, subnet monitoring pipelines, or consensus auditors on Bittensor normally requires heavy Python `bittensor`/`torch` environments or multi-megabyte `@polkadot/api` bundles just to decode two runtime APIs.

**TensorScope** removes that friction completely:
- **Zero Polkadot.js & Zero Python:** Pure TypeScript SCALE codec (`Compact<u*>`, `I96F32`, `Option`, `Vec<Compact<u8>>`, `SubnetIdentityV3`, `AxonInfo`, `PrometheusInfo`) paired only with `@noble/hashes` for SS58 prefix-42 blake2b checksums.
- **Byte-Exact Wire Parity:** Every decoder enforces `reader.offset === bytes.length`, rejecting silent truncation or runtime struct drift immediately.
- **Direct Browser & Node Runtime Calls:** Talks straight to CORS-enabled Bittensor HTTPS JSON-RPC (`entrypoint-finney.opentensor.ai` and `test.finney.opentensor.ai`) with automatic retry and verified offline fallback snapshot.
- **Pre-Mainnet Yuma Security Auditing:** Stress-test subnet incentive mechanisms against colluding cartels, lagging weight copiers, and sybil UID floods before deploying to Finney.

---

## Architecture

```mermaid
flowchart LR
    RPC["Bittensor Subtensor RPC\n(Finney & Testnet HTTPS JSON-RPC)"] -->|"state_call hex"| SCALE["src/core/scale.ts\nZero-Dep SCALE Reader"]
    SCALE --> SS58["src/core/ss58.ts\nBlake2b SS58 Prefix-42"]
    SCALE --> SUB["src/core/subtensor.ts\nDynamicInfo & NeuronInfoLite\n(offset === bytes.length)"]
    SUB --> AMM["src/core/dtaoAmm.ts\nBigInt Constant-Product AMM"]
    SUB --> YUMA["src/core/yumaSim.ts\nYuma Consensus 2 Anti-Gaming"]
    AMM --> UI["React + Vite Studio\n(docs/ -> GitHub Pages)"]
    YUMA --> UI
    SUB --> CLI["cli/tensorscope.mjs\nNode 22/24 CLI & verify"]
```

---

## Live On-Chain Verification Evidence (2026-12-31)

Verified live read-only (`$0.00` wallet spend) against Bittensor **`node-subtensor` `specVersion: 607`** (`eth_chainId: 964`, `ss58Format: 42`, `tokenDecimals: 9`) with **zero trailing bytes**:

| Check | Network / Endpoint | Block | Runtime Payload | SCALE Parity |
| --- | --- | --- | --- | --- |
| `SubnetInfoRuntimeApi_get_all_dynamic_info` | Finney (`entrypoint-finney.opentensor.ai`) | `#9,841,546` | `147/147` subnets | `62,858 / 62,858 B` (`trailing=0`) |
| `eth_chainId` + `get_all_dynamic_info` | Finney (`lite.chain.opentensor.ai`) | `#9,841,545` | `chain 964`, `147` subnets | exact (`trailing=0`) |
| `SubnetInfoRuntimeApi_get_all_dynamic_info` | Bittensor Testnet (`test.finney.opentensor.ai`) | `#8,781,025` | `829` subnets | `157,202 / 157,202 B` (`trailing=0`) |
| `NeuronInfoRuntimeApi_get_neurons_lite(1)` | Finney SN1 (Apex) | Live snapshot | `256` UIDs, `10` vals, `1` public axon (`0.4%`), Gini `0.990` | `47,005 / 47,005 B` (`trailing=0`) |
| `NeuronInfoRuntimeApi_get_neurons_lite(64)` | Finney SN64 (Chutes) | Live snapshot | `256` UIDs, `19` vals, `6` public axons (`2.3%`), Gini `0.980` | `47,457 / 47,457 B` (`trailing=0`) |

- **TypeScript Check (`npx tsc --noEmit` & `npm run build:core`):** `0` errors.
- **Automated Test & Fuzz Suite (`npm test`):** `39/39 PASS` (`0` failed) — covers:
  - SCALE compact modes 0–3, `I96F32`, `Option`, `Vec<Compact<u8>>`, plus **500** randomized Compact roundtrips, **200** compound frame fuzz roundtrips with EOF truncation & trailing-byte guards, and malformed input rejections.
  - SS58 prefix-42 & 2-byte prefixes with **100** randomized roundtrips and single-char checksum tampering rejections.
  - BigInt dTAO AMM `k`-invariant conservation (`k_after >= k_before`), zero/negative/`NaN`/`Infinity`/empty/1-rao dust edge cases, 100× whale bounds, buy→sell non-arbitrage roundtrip, **200** randomized synthetic pool fuzz swaps, and a sweep over all **146** live non-root Finney pools.
  - Yuma Consensus 2 cartel/copy/sybil invariants, `W̄_ij <= C_j` clipping sweep across presets × `kappa` × `cartelStake` (including quorum deadlock when `max(honest, cartel) < kappa`), `kappa` boundary transition (`0.49`→`0.50`→`0.51`), `bondAlpha` EMA sensitivity, and zero-stake degeneracy.
  - Live read-only Finney (`entrypoint-finney` & `lite.chain.opentensor.ai` chain `964`), Testnet, SN1 metagraph, and owner key SS58 decoding.
- **CLI Self-Check (`node cli/tensorscope.mjs verify`):** `10/10 PASS` (Finney `#9,841,561`, Testnet `#8,781,039`, `specVersion 607`, `147` Finney / `829` Testnet subnets).
- **Browser QA (Headless Chrome):** Live Finney RPC sync verified (`#9,841,565`, `spec 607`, `147 SN`), `0` console errors, `0` uncaught page errors, `0px` horizontal overflow at desktop (`1280×720`) and mobile (`375×812`).

> **Scope note:** TensorScope is a purely read-only developer SDK, debugger, CLI, and simulation lab. The bundled `src/data/liveSnapshot.json` offline fallback was captured read-only on `2026-12-31T11:29–11:30Z` (`$0.00` wallet spend), and the web UI automatically re-syncs directly against live Finney/Testnet RPC whenever reachable.

---

## Screenshots

| 01 · dTAO Subnets & AMM Simulator | 02 · Metagraph & Axon Debugger |
| --- | --- |
| ![dTAO Explorer](docs/media/01-dtao-explorer.jpg) | ![Metagraph Debugger](docs/media/02-metagraph-debugger.jpg) |

| 03 · Yuma Anti-Gaming Lab | 04 · Live SCALE RPC Runner & SDK/CLI |
| --- | --- |
| ![Yuma Lab](docs/media/03-yuma-lab.jpg) | ![SCALE RPC & SDK](docs/media/04-scale-sdk.jpg) |

---

## Quickstart (SDK & CLI)

```bash
git clone https://github.com/wwwaang3/tensorscope-bittensor.git
cd tensorscope-bittensor
npm install

# Run full offline, fuzz + live Finney/Testnet test suite (39/39)
npm test

# Run structured CLI verification (10/10)
node cli/tensorscope.mjs verify

# Inspect live subnets, metagraphs, AMM quotes, and Yuma attack audits
node cli/tensorscope.mjs subnets --network finney --top 12
node cli/tensorscope.mjs subnets --network testnet --top 12
node cli/tensorscope.mjs metagraph 64 --network finney --top 10
node cli/tensorscope.mjs amm 1 250 --network finney
node cli/tensorscope.mjs yuma-audit --attack cartel --cartel-stake 0.55
```

### TypeScript SDK

```ts
import {
  fetchAllDynamicInfo,
  fetchNeuronsLite,
  quoteTaoToAlpha,
  buildYumaPreset,
  runYumaSimulation
} from "./src/core";

const finney = await fetchAllDynamicInfo("finney");
console.log(finney.blockNumber, finney.subnets.length, finney.parity.exact);

const sn1 = await fetchNeuronsLite(1, "finney");
console.log(sn1.metrics.healthyAxonPct, sn1.metrics.emissionGini);

const quote = quoteTaoToAlpha(finney.subnets[1], 250);
const audit = runYumaSimulation(buildYumaPreset("cartel", { cartelStake: 0.35, kappa: 0.5 }));
```

---

## Short Pitch & Go-To-Market Strategy

- **Target Users:** Bittensor subnet teams, validator operators, dTAO analytics builders, and hackathon teams building TypeScript/browser tooling without running a Python backend.
- **Differentiation:** Unlike heavy full-node SDKs or closed-source explorers, TensorScope runs 100% client-side in <370 kB gzipped (including the bundled offline snapshot of `147` Finney + `829` Testnet subnets) with deterministic byte-exact parity assertions and an interactive adversarial Yuma lab.
- **Roadmap & Sustainability:**
  1. Publish standalone `@tensorscope/scale-sdk` npm package supporting `SubtensorModule` storage queries and runtime metadata drift alerts.
  2. Add CI GitHub Action monitoring axon uptime, Gini drift, and cartel threshold risks for subscribing subnet owners.
  3. Extend to Bittensor EVM & cross-subnet routing analytics.

---

## License

MIT — Copyright (c) 2026 Rufa Wang (`@wwwaang3`).
