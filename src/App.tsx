import React, { Component, useCallback, useEffect, useRef, useState } from "react";
import rawSnapshot from "./data/liveSnapshot.json";
import {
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

interface SnapshotFile {
  capturedAt: string;
  finney: ChainSnapshot;
  testnet: ChainSnapshot;
  metagraphs: Record<string, MetagraphSnapshot>;
}

const SNAP = rawSnapshot as unknown as SnapshotFile;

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
  const [network, setNetwork] = useState<BittensorNetwork>("finney");
  const [tab, setTab] = useState<TabKey>("dtao");
  const [chains, setChains] = useState<Record<BittensorNetwork, ChainSnapshot>>({
    finney: SNAP.finney,
    testnet: SNAP.testnet
  });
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

  const syncNetwork = useCallback(async (net: BittensorNetwork) => {
    const reqId = ++reqIdRef.current;
    setSyncing(true);
    try {
      const live = await fetchAllDynamicInfo(net);
      setChains((prev) => ({ ...prev, [net]: live }));
      setSourceMode((prev) => ({ ...prev, [net]: "live" }));
      setSyncError((prev) => ({ ...prev, [net]: null }));
    } catch (err) {
      // Retain verified on-chain snapshot if browser network is unavailable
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
              Zero-dependency Bittensor Subtensor SCALE SDK, dTAO AMM, Metagraph Debugger &amp; Yuma Lab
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
          {tab === "dtao" && <DtaoTab snapshot={activeSnap} />}
          {tab === "metagraph" && (
            <MetagraphTab network={network} initialMetagraphs={SNAP.metagraphs} />
          )}
          {tab === "yuma" && <YumaLabTab />}
          {tab === "sdk" && <ScaleSdkTab network={network} specVersion={activeSnap.specVersion} blockNumber={activeSnap.blockNumber} subnetCount={activeSnap.subnets.length} />}
        </ErrorBoundary>
      </main>

      <footer className="footer">
        <span>
          TensorScope · MIT Open Source · Built for 2026 Bittensor Global Hackathon (Track 2: Developer Tools &amp; Infrastructure)
        </span>
        <span>
          <a href="https://github.com/wwwaang3/tensorscope-bittensor" target="_blank" rel="noreferrer">
            GitHub Repository
          </a>{" "}
          · Zero Polkadot.js · Pure Browser &amp; Node SCALE Decoding
        </span>
      </footer>
    </div>
  );
}
