# τ TensorScope

**Zero Polkadot.js · Zero Python TypeScript SCALE SDK (`@noble/hashes` for SS58 blake2b only), Live Finney/Testnet dTAO AMM & Metagraph/Axon Debugger, Deterministic Yuma Consensus Anti-Gaming Lab, and Developer CLI for Bittensor.**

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
    RPC["Bittensor Subtensor RPC\n(Finney & Testnet HTTPS JSON-RPC)"] -->|"state_call hex"| SCALE["src/core/scale.ts\nPure TS SCALE Reader"]
    SCALE --> SS58["src/core/ss58.ts\nBlake2b SS58 Prefix-42"]
    SCALE --> SUB["src/core/subtensor.ts\nDynamicInfo & NeuronInfoLite\n(offset === bytes.length)"]
    SUB --> AMM["src/core/dtaoAmm.ts\nBigInt Constant-Product AMM"]
    SUB --> YUMA["src/core/yumaSim.ts\nYuma Consensus 2 Anti-Gaming"]
    AMM --> UI["React + Vite Studio\n(docs/ -> GitHub Pages)"]
    YUMA --> UI
    SUB --> CLI["cli/tensorscope.mjs\nNode 22/24 CLI & verify"]
```

---

## Live On-Chain Verification Evidence (2027-01-01)

Verified live read-only (`$0.00` wallet spend) against Bittensor **`node-subtensor` `specVersion: 608`** (`eth_chainId: 964`, `ss58Format: 42`, `tokenDecimals: 9`) with **zero trailing bytes**:

| Check | Network / Endpoint | Block | Runtime Payload | SCALE Parity |
| --- | --- | --- | --- | --- |
| `SubnetInfoRuntimeApi_get_all_dynamic_info` | Finney (`entrypoint-finney.opentensor.ai`) | `#9,850,061` | `148/148` subnets | `62,964 / 62,964 B` (`trailing=0`) |
| `SubnetInfoRuntimeApi_get_all_dynamic_info` | Bittensor Testnet (`test.finney.opentensor.ai`) | `#8,789,539` | `836` subnets | `158,715 / 158,715 B` (`trailing=0`) |
| `NeuronInfoRuntimeApi_get_neurons_lite(1)` | Finney SN1 (Apex) | Live snapshot | `256` UIDs, `10` vals, `1` public axon (`0.4%`), Gini `0.989` | `47,003 / 47,003 B` (`trailing=0`) |
| `NeuronInfoRuntimeApi_get_neurons_lite(64)` | Finney SN64 (Chutes) | Live snapshot | `256` UIDs, `18` vals, `6` public axons (`2.3%`), Gini `0.978` | `47,454 / 47,454 B` (`trailing=0`) |

- **TypeScript Check (`npx tsc --noEmit` & `npm run build:core`):** `0` errors.
- **Automated Test, Fuzz & Adversarial Suite (`npm test`):** `71/71 PASS` (`66` offline via `npm run test:offline` + `5` live RPC probes; CI template `ci/ci.yml` runs offline suite + `npm pack --dry-run` + ESM export smoke test — move to `.github/workflows/ci.yml` with `workflow` OAuth scope). Includes:
  - SCALE compact modes 0–3, `I96F32`/`I128` min/max, `Option`, `Vec<Compact<u8>>`, **500** randomized Compact roundtrips, **200** compound frame fuzz roundtrips, plus adversarial rejections for non-canonical compact encodings, partial/signed/whitespace hex, negative/`NaN` read lengths, DoS length bombs, and out-of-range `Compact<u8>` elements.
  - SS58 prefix-42 & 2-byte prefixes (64–16383) with **100** randomized roundtrips, checksum tampering, reserved high-bit prefix (`0x80+`), non-canonical 2-byte prefix, reserved prefixes `46`/`47`, Base58 alphabet/length DoS, and payload-size rejections.
  - BigInt dTAO AMM `k`-invariant conservation (`k_after >= k_before`), zero/negative/`NaN`/`Infinity`/empty/1-rao dust edge cases, `>2^1024` reserve ratios, `MAX_TAO_INPUT` non-depletion, negative/malformed reserve rejections, buy→sell non-arbitrage roundtrip, **200** randomized synthetic pool fuzz swaps, and a sweep over all **146** live non-root Finney pools.
  - Yuma Consensus 2 cartel/copy/sybil invariants, `W̄_ij <= C_j` clipping sweep across presets × `kappa` × `cartelStake`, **100** randomized topology fuzz trials, `kappa` boundary transition (`0.49`→`0.50`→`0.51`), `bondAlpha` sensitivity, `NaN`/`Infinity`/negative weights/stakes/`prevBonds` sanitization, ragged weight rows, and empty validator/miner sets.
  - Subtensor RPC & CLI hardening: HTTPS/loopback URL enforcement, read-only method blocklist (`author_submit*`, `eth_send*`, `personal_*`, `wallet_*`), malformed JSON-RPC & HTTP `400` non-retry tests on local ephemeral mock servers, IPv4/IPv6 non-routable range validation, prototype-pollution-safe CLI flag parsing, `--key=value` parsing, numeric/boolean validation, and proper exit codes.
  - Live read-only Finney (`entrypoint-finney` & `lite.chain.opentensor.ai` chain `964`), Testnet, SN1 metagraph, and owner key SS58 decoding.
- **CLI Self-Check (`node cli/tensorscope.mjs verify`):** `10/10 PASS` (Finney `#9,850,067`, Testnet `#8,789,545`, `specVersion 608`, `148` Finney / `836` Testnet subnets).
- **Package Consumption (`npm pack --dry-run`):** Exports `dist-core/index.js` + `dist-core/index.d.ts` via `main`/`types`/`exports`/`files` (`16` files, `26.9 kB` tarball).
- **Browser QA (Headless Chrome, isolated temp profile):** Live Finney RPC sync verified, Testnet metagraph isolation verified, live SN64→Yuma bridge verified, URL hash deep links (`#net=...&tab=...&sn=...`), `og:*`/`twitter:*` meta tags, inline SVG favicon, `0` console/page errors, `0` HTTP `>=400` responses, and `0px` horizontal overflow across desktop & mobile.

### Adversarial Self-Audit & Hardening Summary

| Surface | Key Issues Fixed |
| --- | --- |
| `src/core/scale.ts` | Replaced permissive `parseInt` hex parsing with strict regex + size cap; safe-int/overflow-safe `ensure()`; pre-allocation DoS caps on `Vec`/`Compact<u8>`; `u8 <= 255` bounds check; canonical mode 1/2/3 compact enforcement. |
| `src/core/ss58.ts` | Rejected reserved high-bit prefix bytes (`0x80+`), non-canonical 2-byte prefixes (`< 64`), and registry-reserved prefixes `46`/`47`; added Base58 length DoS cap (`<= 64`) and `Uint8Array` type check. |
| `src/core/dtaoAmm.ts` | Validated non-negative decimal reserve strings; prevented `taoToRao` float→`Infinity` `RangeError`; added `safeRatio` for `>2^1024` reserves; sanitized invalid inputs on Root SN0 & zero-input quotes; enforced `newReserve >= 1n` in invariant flag. |
| `src/core/yumaSim.ts` | Sanitized `NaN`/`Infinity`/negative weights, stakes, and `prevBonds`; padded/truncated ragged weight rows; clamped `kappa`/`bondAlpha`/`cartelStake`; added `1e-12` quantile rounding tolerance; reported `DEGRADED` on empty/zero-stake sets. |
| `src/core/subtensor.ts` | Enforced HTTPS/loopback URLs, read-only RPC method blocklist, timeout/retry bounds, JSON-RPC envelope validation, and non-retry on `4xx` (excl. `429`); guarded `Object.hasOwn(RPC_ENDPOINTS, network)` & strict block hex parsing; hardened `formatIP`, `computeGini`, `computeHHI`, and `stakeVecLen` bounds. |
| `cli/tensorscope.mjs` | Switched `flags` to `Object.create(null)` blocking `__proto__`/`constructor`/`prototype`; added allow-listed per-command flags, `--key=value`, strict boolean/integer/range/network/attack validation, non-zero exit codes on invalid inputs/commands, and guarded `verify` lookups. |
| `src/App.tsx`, `index.html` | Added React `ErrorBoundary` around `<main>`, request-sequence guard against rapid network-switch races, fallback error tooltip, deferred `URL.revokeObjectURL` on export, and inline SVG favicon (eliminating `/favicon.ico` `404`). |

> **Scope note:** TensorScope is a purely read-only developer SDK, debugger, CLI, and simulation lab. The lazy-loaded `public/snapshot.json` offline fallback (`docs/snapshot.json`, `1.29 MB`) keeps the initial JS bundle lean (`~93.6 kB` gzipped) and was captured read-only on `2027-01-01` (`$0.00` wallet spend); the web UI automatically re-syncs directly against live Finney/Testnet RPC whenever reachable.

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

# Run full offline, fuzz, adversarial + live Finney/Testnet test suite (71/71)
npm test

# Run offline-only CI suite (no RPC dependency; 66 pass, 5 live skipped)
npm run test:offline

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
  buildLiveStakeYumaConfig,
  runYumaSimulation
} from "tensorscope-bittensor"; // or "./dist-core/index.js" inside repo

const finney = await fetchAllDynamicInfo("finney");
console.log(finney.blockNumber, finney.subnets.length, finney.parity.exact);

const sn64 = await fetchNeuronsLite(64, "finney");
console.log(sn64.metrics.healthyAxonPct, sn64.metrics.emissionGini);

const quote = quoteTaoToAlpha(finney.subnets[1], 250);
const liveAudit = runYumaSimulation(
  buildLiveStakeYumaConfig(sn64, { cartelTopK: 2, kappa: 0.5 }).config
);
```

---

## Short Pitch & Go-To-Market Strategy

- **Target Users:** Bittensor subnet teams, validator operators, dTAO analytics builders, and hackathon teams building TypeScript/browser tooling without running a Python backend.
- **Differentiation:** Unlike heavy full-node SDKs or closed-source explorers, TensorScope runs 100% client-side in **`~93.6 kB` gzipped** (lazy-loading the `148` Finney + `836` Testnet offline snapshot only as fallback) with deterministic byte-exact parity assertions, URL hash deep links, and a **live-metagraph → Yuma Lab bridge** for auditing real on-chain validator stake collusion.
- **Roadmap & Sustainability:**
  1. Publish standalone `@tensorscope/scale-sdk` npm package supporting `SubtensorModule` storage queries and runtime metadata drift alerts.
  2. Add CI GitHub Action monitoring axon uptime, Gini drift, and cartel threshold risks for subscribing subnet owners.
  3. Extend to Bittensor EVM & cross-subnet routing analytics.

---

## License

MIT — Copyright (c) 2026 Rufa Wang (`@wwwaang3`).
