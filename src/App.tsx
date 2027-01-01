import React, { Component, useCallback, useEffect, useRef, useState } from "react";
import {
  RPC_ENDPOINTS,
  fetchAllDynamicInfo,
  type BittensorNetwork,
  type ChainSnapshot,
  type MetagraphSnapshot
} from "./core";
import DtaoTab from "./components/DtaoTab";
import MetagraphTab from "./components/MetagraphTab";
import YumaLabTab from "./components/YumaLabTab";
import ScaleSdkTab from "./components/ScaleSdkTab";

type TabKey = "dtao" | "metagraph" | "yuma" | "sdk";

const VALID_TABS: ReadonlySet<string> = new Set<TabKey>(["dtao", "metagraph", "yuma", "sdk"]);

interface SnapshotFile {
  capturedAt: string;
  finney: ChainSnapshot;
  testnet: ChainSnapshot;
  metagraphs: Record<string, MetagraphSnapshot>;
}

interface HashState {
  network: BittensorNetwork;
  tab: TabKey;
  netuid: number;
}

function makeEmptySnapshot(network: BittensorNetwork): ChainSnapshot {
  return {
    network,
    endpoint: RPC_ENDPOINTS[network],
    fetchedAt: "",
    blockNumber: 0,
    specVersion: 0,
    implName: "node-subtensor",
    latencyMs: 0,
    subnets: [],
    parity: {
      wrapper: "Vec<Option<DynamicInfo>>",
      hexLength: 0,
      bytesDecoded: 0,
      bytesTotal: 0,
      trailingBytes: 0,
      exact: true
    },
    rawHexPreview: ""
  };
}

function parseHashState(): HashState {
  if (typeof window === "undefined") {
    return { network: "finney", tab: "dtao", netuid: 1 };
  }
  const raw = window.location.hash.replace(/^#/, "");
  const params = new URLSearchParams(raw);
  const netParam = params.get("net");
  const tabParam = params.get("tab");
  const snParam = params.get("sn");

  const network: BittensorNetwork = netParam === "testnet" ? "testnet" : "finney";
  const tab: TabKey = tabParam && VALID_TABS.has(tabParam) ? (tabParam as TabKey) : "dtao";
  const parsedSn = snParam !== null && /^\d+$/.test(snParam) ? Number(snParam) : 1;
  const netuid = Number.isInteger(parsedSn) && parsedSn >= 0 && parsedSn <= 65535 ? parsedSn : 1;
  return { network, tab, netuid };
}

function formatHashState(state: HashState): string {
  const params = new URLSearchParams();
  params.set("net", state.network);
  params.set("tab", state.tab);
  if (state.tab === "dtao" || state.tab === "metagraph") {
    params.set("sn", String(state.netuid));
  }
  return `#${params.toString()}`;
}

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class ErrorBoundary extends Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: "" };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return {
      hasError: true,
      message: error instanceof Error ? error.message : String(error)
    };
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="card" role="alert" style={{ borderColor: "var(--red)" }}>
          <div className="card-head">
            <div className="card-title">Unexpected View Error</div>
            <span className="badge badge-red">RECOVERABLE</span>
          </div>
          <p className="card-sub" style={{ marginBottom: 10 }}>
            {this.state.message || "A rendering error occurred in this panel."}
          </p>
          <button
            className="btn btn-primary"
            onClick={() => this.setState({ hasError: false, message: "" })}
          >
            Reload View
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  const initialHash = useRef<HashState>(parseHashState());
  const [network, setNetwork] = useState<BittensorNetwork>(initialHash.current.network);
  const [tab, setTab] = useState<TabKey>(initialHash.current.tab);
  const [selectedNetuid, setSelectedNetuid] = useState<number>(initialHash.current.netuid);

  const [chains, setChains] = useState<Record<BittensorNetwork, ChainSnapshot>>(() => ({
    finney: makeEmptySnapshot("finney"),
    testnet: makeEmptySnapshot("testnet")
  }));
  const [finneyMetagraphs, setFinneyMetagraphs] = useState<Record<string, MetagraphSnapshot>>({});
  const [metagraphCache, setMetagraphCache] = useState<Record<BittensorNetwork, Record<string, MetagraphSnapshot>>>({
    finney: {},
    testnet: {}
  });
  const [liveAuditMetagraph, setLiveAuditMetagraph] = useState<MetagraphSnapshot | null>(null);
  const [livePresetNonce, setLivePresetNonce] = useState(0);

  const [sourceMode, setSourceMode] = useState<Record<BittensorNetwork, "live" | "snapshot">>({
    finney: "snapshot",
    testnet: "snapshot"
  });
  const [syncError, setSyncError] = useState<Record<BittensorNetwork, string | null>>({
    finney: null,
    testnet: null
  });
  const [syncing, setSyncing] = useState(false);
  const reqIdRef = useRef(0);
  const liveResolvedRef = useRef<Record<BittensorNetwork, boolean>>({
    finney: false,
    testnet: false
  });

  // Sync URL hash whenever navigation state changes
  useEffect(() => {
    const nextHash = formatHashState({ network, tab, netuid: selectedNetuid });
    if (window.location.hash !== nextHash) {
      window.history.replaceState(null, "", nextHash);
    }
  }, [network, tab, selectedNetuid]);

  // Listen to browser hash navigation
  useEffect(() => {
    const onHashChange = () => {
      const parsed = parseHashState();
      setNetwork(parsed.network);
      setTab(parsed.tab);
      setSelectedNetuid(parsed.netuid);
    };
    window.addEventListener("hashchange", onHashChange);
    return () => window.removeEventListener("hashchange", onHashChange);
  }, []);

  // Lazy-load verified offline snapshot.json (keeps initial JS bundle lean)
  useEffect(() => {
    let cancelled = false;
    fetch("./snapshot.json", { cache: "force-cache" })
      .then((res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<SnapshotFile>;
      })
      .then((snap) => {
        if (cancelled) return;
        if (snap.finney && snap.testnet) {
          setChains((prev) => ({
            finney: liveResolvedRef.current.finney ? prev.finney : snap.finney,
            testnet: liveResolvedRef.current.testnet ? prev.testnet : snap.testnet
          }));
        }
        if (snap.metagraphs && typeof snap.metagraphs === "object") {
          setFinneyMetagraphs(snap.metagraphs);
        }
      })
      .catch(() => {
        // Live RPC sync runs in parallel; ignore if snapshot.json is unavailable
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const syncNetwork = useCallback(async (net: BittensorNetwork) => {
    const reqId = ++reqIdRef.current;
    setSyncing(true);
    try {
      const live = await fetchAllDynamicInfo(net);
      liveResolvedRef.current[net] = true;
      setChains((prev) => ({ ...prev, [net]: live }));
      setSourceMode((prev) => ({ ...prev, [net]: "live" }));
      setSyncError((prev) => ({ ...prev, [net]: null }));
    } catch (err) {
      // Retain verified lazy-loaded snapshot if browser network is unavailable
      setSyncError((prev) => ({
        ...prev,
        [net]: err instanceof Error ? err.message : String(err)
      }));
    } finally {
      if (reqId === reqIdRef.current) {
        setSyncing(false);
      }
    }
  }, []);

  useEffect(() => {
    syncNetwork(network);
  }, [network, syncNetwork]);

  const handleMetagraphLoaded = useCallback((mg: MetagraphSnapshot) => {
    setMetagraphCache((prev) => ({
      ...prev,
      [mg.network]: {
        ...prev[mg.network],
        [String(mg.netuid)]: mg
      }
    }));
  }, []);

  const handleAuditInYuma = useCallback((mg: MetagraphSnapshot) => {
    setLiveAuditMetagraph(mg);
    setLivePresetNonce((n) => n + 1);
    setTab("yuma");
  }, []);

  const activeSnap = chains[network];
  const mode = sourceMode[network];
  const activeErr = syncError[network];

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">τ</div>
          <div>
            <div className="brand-title">
              TensorScope
              <span className="brand-tag">TRACK 2 · DEV TOOLS</span>
            </div>
            <div className="brand-sub">
              Zero Polkadot.js · Zero Python — Subtensor SCALE SDK (@noble/hashes), dTAO AMM, Metagraph Debugger &amp; Yuma Lab
            </div>
          </div>
        </div>

        <div className="topbar-controls">
          <div
            className="status-pill"
            data-source-mode={mode}
            title={activeErr ? `Fallback snapshot active (${activeErr})` : undefined}
          >
            <span className={`status-dot ${syncing ? "syncing" : mode === "snapshot" ? "snapshot" : ""}`} />
            <span>
              {syncing
                ? "SYNCING RPC"
                : mode === "live"
                ? "LIVE RPC"
                : "VERIFIED SNAPSHOT"}
            </span>
            <span>·</span>
            <span>#{activeSnap.blockNumber.toLocaleString()}</span>
            <span>·</span>
            <span>spec {activeSnap.specVersion}</span>
            <span>·</span>
            <span>{activeSnap.subnets.length} SN</span>
            <span>·</span>
            <span>{activeSnap.latencyMs}ms</span>
          </div>

          <div className="seg-group" role="group" aria-label="Network selector">
            <button
              className={`seg-btn ${network === "finney" ? "active" : ""}`}
              onClick={() => setNetwork("finney")}
            >
              Finney
            </button>
            <button
              className={`seg-btn ${network === "testnet" ? "active" : ""}`}
              onClick={() => setNetwork("testnet")}
            >
              Testnet
            </button>
          </div>

          <a
            className="btn"
            href="./media/tensorscope_demo.mp4"
            target="_blank"
            rel="noreferrer"
          >
            Demo Video
          </a>

          <button className="btn" onClick={() => syncNetwork(network)} disabled={syncing}>
            {syncing ? "Syncing…" : "Sync Live RPC"}
          </button>
        </div>
      </header>

      <nav className="tabs" role="tablist">
        {(
          [
            ["dtao", "01", "dTAO Subnets & AMM"],
            ["metagraph", "02", "Metagraph & Axon Debugger"],
            ["yuma", "03", "Yuma Anti-Gaming Lab"],
            ["sdk", "04", "SCALE RPC & SDK / CLI"]
          ] as const
        ).map(([key, idx, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            className={`tab-btn ${tab === key ? "active" : ""}`}
            onClick={() => setTab(key)}
          >
            <span className="tab-idx">{idx}</span>
            <span>{label}</span>
          </button>
        ))}
      </nav>

      <main>
        <ErrorBoundary key={`${network}-${tab}`}>
          {tab === "dtao" && (
            <DtaoTab
              snapshot={activeSnap}
              selectedNetuid={selectedNetuid}
              onSelectNetuid={setSelectedNetuid}
            />
          )}
          {tab === "metagraph" && (
            <MetagraphTab
              network={network}
              initialNetuid={selectedNetuid}
              finneySnapshots={finneyMetagraphs}
              cachedMetagraphs={metagraphCache[network]}
              onMetagraphLoaded={handleMetagraphLoaded}
              onSelectNetuid={setSelectedNetuid}
              onAuditInYuma={handleAuditInYuma}
            />
          )}
          {tab === "yuma" && (
            <YumaLabTab
              liveMetagraph={liveAuditMetagraph}
              livePresetNonce={livePresetNonce}
              fallbackMetagraphs={finneyMetagraphs}
              onSelectLiveMetagraph={setLiveAuditMetagraph}
            />
          )}
          {tab === "sdk" && (
            <ScaleSdkTab
              network={network}
              specVersion={activeSnap.specVersion}
              blockNumber={activeSnap.blockNumber}
              subnetCount={activeSnap.subnets.length}
            />
          )}
        </ErrorBoundary>
      </main>

      <footer className="footer">
        <span>
          TensorScope · MIT Open Source · Built for 2026 Bittensor Global Hackathon (Track 2: Developer Tools &amp; Infrastructure)
        </span>
        <span>
          <a href="./media/tensorscope_demo.mp4" target="_blank" rel="noreferrer">
            Demo Video
          </a>{" "}
          ·{" "}
          <a href="https://github.com/wwwaang3/tensorscope-bittensor" target="_blank" rel="noreferrer">
            GitHub Repository
          </a>{" "}
          · Zero Polkadot.js · Pure Browser &amp; Node SCALE Decoding
        </span>
      </footer>
    </div>
  );
}
