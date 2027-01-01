import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  fetchNeuronsLite,
  formatTaoCompact,
  shortSS58,
  type BittensorNetwork,
  type MetagraphSnapshot,
  type NeuronLite
} from "../core";

interface Props {
  network: BittensorNetwork;
  initialNetuid: number;
  finneySnapshots: Record<string, MetagraphSnapshot>;
  cachedMetagraphs: Record<string, MetagraphSnapshot>;
  onMetagraphLoaded: (mg: MetagraphSnapshot) => void;
  onSelectNetuid: (netuid: number) => void;
  onAuditInYuma: (mg: MetagraphSnapshot) => void;
}

const FINNEY_QUICK = [
  { id: 1, label: "SN1 Apex" },
  { id: 8, label: "SN8 Vanta" },
  { id: 19, label: "SN19 Nineteen" },
  { id: 64, label: "SN64 Chutes" }
];

const TESTNET_QUICK = [
  { id: 1, label: "SN1" },
  { id: 2, label: "SN2" },
  { id: 3, label: "SN3" },
  { id: 4, label: "SN4" }
];

function getVerifiedForNetwork(
  network: BittensorNetwork,
  netuid: number,
  cached: Record<string, MetagraphSnapshot>,
  finneySnapshots: Record<string, MetagraphSnapshot>
): MetagraphSnapshot | null {
  const key = String(netuid);
  const fromCache = cached[key];
  if (fromCache && fromCache.network === network) return fromCache;
  if (network === "finney") {
    const fromSnap = finneySnapshots[key];
    if (fromSnap && fromSnap.network === "finney") return fromSnap;
  }
  return null;
}

function pickTopUid(mg: MetagraphSnapshot | null): number {
  if (!mg || mg.neurons.length === 0) return 0;
  return [...mg.neurons].sort((a, b) => b.totalStakeTao - a.totalStakeTao)[0]?.uid ?? 0;
}

export default function MetagraphTab({
  network,
  initialNetuid,
  finneySnapshots,
  cachedMetagraphs,
  onMetagraphLoaded,
  onSelectNetuid,
  onAuditInYuma
}: Props) {
  const quickNetuids = network === "finney" ? FINNEY_QUICK : TESTNET_QUICK;
  const [netuidInput, setNetuidInput] = useState(String(initialNetuid));
  const [current, setCurrent] = useState<MetagraphSnapshot | null>(() =>
    getVerifiedForNetwork(network, initialNetuid, cachedMetagraphs, finneySnapshots)
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState<"all" | "val" | "miner" | "public">("all");
  const [search, setSearch] = useState("");
  const [selectedUid, setSelectedUid] = useState<number>(() =>
    pickTopUid(getVerifiedForNetwork(network, initialNetuid, cachedMetagraphs, finneySnapshots))
  );
  const reqIdRef = useRef(0);
  const autoFetchedRef = useRef<string | null>(null);

  const loadLive = useCallback(
    async (uid: number, updateHash = true) => {
      if (!Number.isInteger(uid) || uid < 0 || uid > 65535) {
        setError(`Invalid NetUID (expected integer 0..65535): ${String(uid)}`);
        return;
      }
      const reqId = ++reqIdRef.current;
      setNetuidInput(String(uid));
      if (updateHash) onSelectNetuid(uid);
      setLoading(true);
      setError(null);
      try {
        const mg = await fetchNeuronsLite(uid, network);
        if (reqId !== reqIdRef.current) return;
        setCurrent(mg);
        setSelectedUid(pickTopUid(mg));
        onMetagraphLoaded(mg);
      } catch (e) {
        if (reqId !== reqIdRef.current) return;
        const fallback = getVerifiedForNetwork(network, uid, cachedMetagraphs, finneySnapshots);
        if (fallback) {
          setCurrent(fallback);
          setSelectedUid(pickTopUid(fallback));
          setError(
            `Live ${network.toUpperCase()} RPC unreachable (${e instanceof Error ? e.message : String(e)}) — showing verified ${network.toUpperCase()} snapshot.`
          );
        } else {
          setCurrent(null);
          setError(
            `Unable to fetch ${network.toUpperCase()} SN${uid}: ${e instanceof Error ? e.message : String(e)}`
          );
        }
      } finally {
        if (reqId === reqIdRef.current) {
          setLoading(false);
        }
      }
    },
    [network, cachedMetagraphs, finneySnapshots, onMetagraphLoaded, onSelectNetuid]
  );

  // Hydrate Finney snapshot if lazy-loaded after mount, and always auto-fetch when current network has no snapshot yet
  useEffect(() => {
    const key = `${network}:${initialNetuid}`;
    if (current && current.network === network) return;
    const hit = getVerifiedForNetwork(network, initialNetuid, cachedMetagraphs, finneySnapshots);
    if (hit) {
      setCurrent(hit);
      setSelectedUid(pickTopUid(hit));
      return;
    }
    if (autoFetchedRef.current !== key) {
      autoFetchedRef.current = key;
      loadLive(initialNetuid, false);
    }
  }, [network, initialNetuid, cachedMetagraphs, finneySnapshots, current, loadLive]);

  const filtered = useMemo(() => {
    if (!current) return [];
    const q = search.trim().toLowerCase();
    return current.neurons
      .filter((n) => {
        if (roleFilter === "val" && !n.validatorPermit) return false;
        if (roleFilter === "miner" && n.validatorPermit) return false;
        if (roleFilter === "public" && !n.axonInfo.isPublic) return false;
        if (!q) return true;
        return (
          String(n.uid) === q ||
          n.hotkey.toLowerCase().includes(q) ||
          n.coldkey.toLowerCase().includes(q) ||
          n.axonInfo.ip.includes(q)
        );
      })
      .sort((a, b) => b.totalStakeTao - a.totalStakeTao || b.incentive - a.incentive);
  }, [current, roleFilter, search]);

  const selected: NeuronLite | undefined =
    current?.neurons.find((n) => n.uid === selectedUid) || filtered[0];

  const exportJson = () => {
    if (!current) return;
    const blob = new Blob([JSON.stringify(current, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `tensorscope-${current.network}-sn${current.netuid}-metagraph.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div>
      <div className="card" style={{ marginBottom: 12 }}>
        <div className="card-head" style={{ marginBottom: 0 }}>
          <div className="pill-row" style={{ alignItems: "center" }}>
            {quickNetuids.map((q) => (
              <button
                key={q.id}
                className={`btn ${current?.netuid === q.id && current.network === network ? "btn-primary" : ""}`}
                onClick={() => loadLive(q.id)}
                disabled={loading}
              >
                {q.label}
              </button>
            ))}
            <input
              className="input mono"
              style={{ width: 80 }}
              value={netuidInput}
              onChange={(e) => setNetuidInput(e.target.value.replace(/\D/g, ""))}
              aria-label="Custom NetUID"
            />
            <button
              className="btn"
              disabled={loading || !netuidInput}
              onClick={() => loadLive(Number(netuidInput))}
            >
              {loading ? "Decoding…" : "Fetch Live Metagraph"}
            </button>
          </div>
          <div className="pill-row">
            {current ? (
              <span className={`badge ${current.network === network ? "badge-ok" : "badge-amber"}`}>
                {current.network.toUpperCase()} SN{current.netuid} · {current.parity.bytesDecoded.toLocaleString()}/{current.parity.bytesTotal.toLocaleString()} B
              </span>
            ) : (
              <span className="badge badge-sky">
                {network.toUpperCase()} SN{netuidInput || initialNetuid} · {loading ? "SYNCING…" : "NO SNAPSHOT"}
              </span>
            )}
            <button
              className="btn btn-primary"
              disabled={!current || current.metrics.validatorPermits === 0}
              onClick={() => current && onAuditInYuma(current)}
              title="Load this subnet's real on-chain validator stake vector into the Yuma Anti-Gaming Lab"
            >
              Audit in Yuma Lab →
            </button>
            <button className="btn" disabled={!current} onClick={exportJson}>
              Export JSON
            </button>
          </div>
        </div>
        {error && (
          <div style={{ marginTop: 8, color: "var(--amber)", fontSize: 11.5 }}>{error}</div>
        )}
      </div>

      {!current ? (
        <div className="card" style={{ padding: "28px 18px", textAlign: "center" }}>
          <div className="card-title" style={{ justifyContent: "center", marginBottom: 6 }}>
            {loading
              ? `Fetching live ${network.toUpperCase()} SN${netuidInput || initialNetuid} metagraph…`
              : `No offline ${network.toUpperCase()} metagraph cached for SN${netuidInput || initialNetuid}`}
          </div>
          <div className="card-sub" style={{ marginBottom: 12 }}>
            TensorScope strictly separates Finney and Testnet metagraph state so Finney data is never mislabeled under Testnet.
          </div>
          <button
            className="btn btn-primary"
            disabled={loading}
            onClick={() => loadLive(Number(netuidInput || initialNetuid))}
          >
            {loading ? "Decoding SCALE…" : `Fetch Live ${network.toUpperCase()} SN${netuidInput || initialNetuid}`}
          </button>
        </div>
      ) : (
        <>
          <div className="kpi-grid cols-5">
            <div className="kpi-card">
              <div className="kpi-label">Active / Total UIDs</div>
              <div className="kpi-value accent">
                {current.metrics.activeNeurons} / {current.metrics.totalNeurons}
              </div>
              <div className="kpi-sub">
                {current.network.toUpperCase()} · {current.latencyMs} ms
              </div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Validator Permits</div>
              <div className="kpi-value sky">{current.metrics.validatorPermits}</div>
              <div className="kpi-sub">{current.metrics.totalNeurons - current.metrics.validatorPermits} miner UIDs</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Public Serving Axons</div>
              <div className={`kpi-value ${current.metrics.healthyAxonPct < 20 ? "amber" : "accent"}`}>
                {current.metrics.healthyAxonPct.toFixed(1)}%
              </div>
              <div className="kpi-sub">{current.metrics.publicAxons} routable IPv4/IPv6 ports</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Miner Incentive Gini</div>
              <div className={`kpi-value ${current.metrics.emissionGini > 0.85 ? "amber" : "accent"}`}>
                {current.metrics.emissionGini.toFixed(3)}
              </div>
              <div className="kpi-sub">HHI concentration {current.metrics.emissionHhi.toFixed(3)}</div>
            </div>
            <div className="kpi-card">
              <div className="kpi-label">Total Subnet Stake</div>
              <div className="kpi-value">{formatTaoCompact(current.metrics.totalStakeTao)} α</div>
              <div className="kpi-sub">SCALE trailing = {current.parity.trailingBytes} B</div>
            </div>
          </div>

          <div className="split-main">
            <div className="card">
              <div className="card-head">
                <div className="pill-row">
                  <div className="seg-group">
                    {(
                      [
                        ["all", "All"],
                        ["val", "Validators"],
                        ["miner", "Miners"],
                        ["public", "Public Axon"]
                      ] as const
                    ).map(([k, lbl]) => (
                      <button
                        key={k}
                        className={`seg-btn ${roleFilter === k ? "active" : ""}`}
                        onClick={() => setRoleFilter(k)}
                      >
                        {lbl}
                      </button>
                    ))}
                  </div>
                  <span className="card-sub">{filtered.length} rows</span>
                </div>
                <input
                  className="input"
                  placeholder="Search UID, SS58, Axon IP..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  style={{ minWidth: 200 }}
                />
              </div>
              <div className="table-wrap" style={{ maxHeight: 420 }}>
                <table>
                  <thead>
                    <tr>
                      <th>UID</th>
                      <th>Role</th>
                      <th>Hotkey</th>
                      <th className="num">Stake</th>
                      <th className="num">Incent</th>
                      <th className="num">Divs</th>
                      <th className="num">Trust</th>
                      <th className="num">Cons</th>
                      <th>Axon</th>
                      <th>State</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.slice(0, 80).map((n) => (
                      <tr
                        key={n.uid}
                        className={selected?.uid === n.uid ? "selected" : ""}
                        onClick={() => setSelectedUid(n.uid)}
                      >
                        <td className="mono" style={{ fontWeight: 700, color: "var(--accent)" }}>
                          {n.uid}
                        </td>
                        <td>
                          <span className={`badge ${n.validatorPermit ? "badge-sky" : "badge-muted"}`}>
                            {n.validatorPermit ? "VAL" : "MIN"}
                          </span>
                        </td>
                        <td className="mono">{shortSS58(n.hotkey, 4, 4)}</td>
                        <td className="num mono">{formatTaoCompact(n.totalStakeTao)}</td>
                        <td className="num mono">{(n.incentive * 100).toFixed(1)}%</td>
                        <td className="num mono">{(n.dividends * 100).toFixed(1)}%</td>
                        <td className="num mono">{(n.trust * 100).toFixed(1)}%</td>
                        <td className="num mono">{(n.consensus * 100).toFixed(1)}%</td>
                        <td className="mono" style={{ color: n.axonInfo.isPublic ? "var(--accent)" : "var(--text-muted)" }}>
                          {n.axonInfo.port > 0 ? `${n.axonInfo.ip}:${n.axonInfo.port}` : "offline"}
                        </td>
                        <td>
                          <span className={`badge ${n.active ? "badge-ok" : "badge-amber"}`}>
                            {n.active ? "ACT" : "IDLE"}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="card">
              <div className="card-head">
                <div className="card-title">Neuron Inspector</div>
                {selected && (
                  <span className={`badge ${selected.validatorPermit ? "badge-sky" : "badge-ok"}`}>
                    {current.network.toUpperCase()} SN{current.netuid} · UID {selected.uid}
                  </span>
                )}
              </div>
              {selected ? (
                <div className="kv-list">
                  <div className="kv-row">
                    <span className="kv-k">Hotkey (SS58-42)</span>
                    <span className="kv-v" title={selected.hotkey}>{shortSS58(selected.hotkey, 8, 7)}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-k">Coldkey (SS58-42)</span>
                    <span className="kv-v" title={selected.coldkey}>{shortSS58(selected.coldkey, 8, 7)}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-k">Validator Permit</span>
                    <span className="kv-v">{selected.validatorPermit ? "true" : "false"}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-k">Nominators / Total Stake</span>
                    <span className="kv-v">
                      {selected.stakeCount} · {formatTaoCompact(selected.totalStakeTao)} α
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-k">Emission / Epoch</span>
                    <span className="kv-v" style={{ color: "var(--accent)" }}>
                      {selected.emissionTao.toFixed(6)} α
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-k">Incentive / Dividends</span>
                    <span className="kv-v">
                      {(selected.incentive * 100).toFixed(2)}% / {(selected.dividends * 100).toFixed(2)}%
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-k">Trust / VTrust</span>
                    <span className="kv-v">
                      {(selected.trust * 100).toFixed(2)}% / {(selected.validatorTrust * 100).toFixed(2)}%
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-k">Consensus / Pruning</span>
                    <span className="kv-v">
                      {(selected.consensus * 100).toFixed(2)}% / {selected.pruningScore}
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-k">Last Weight Update</span>
                    <span className="kv-v">#{selected.lastUpdate.toLocaleString()}</span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-k">Axon Endpoint</span>
                    <span className="kv-v" style={{ color: selected.axonInfo.isPublic ? "var(--accent)" : "var(--text-muted)" }}>
                      {selected.axonInfo.port > 0 ? `${selected.axonInfo.ip}:${selected.axonInfo.port}` : "offline"}
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-k">Axon Proto / Version</span>
                    <span className="kv-v">
                      IPv{selected.axonInfo.ipType} · v{selected.axonInfo.version}
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-k">Prometheus Port</span>
                    <span className="kv-v">
                      {selected.prometheusInfo.port > 0 ? `${selected.prometheusInfo.ip}:${selected.prometheusInfo.port}` : "disabled"}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="card-sub">Select a neuron row to inspect decoded fields.</div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
