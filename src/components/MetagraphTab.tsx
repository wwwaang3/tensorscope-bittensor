import React, { useMemo, useState } from "react";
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
  initialMetagraphs: Record<string, MetagraphSnapshot>;
}

const QUICK_NETUIDS = [
  { id: 1, label: "SN1 Apex" },
  { id: 8, label: "SN8 Vanta" },
  { id: 19, label: "SN19 Nineteen" },
  { id: 64, label: "SN64 Chutes" }
];

export default function MetagraphTab({ network, initialMetagraphs }: Props) {
  const [netuidInput, setNetuidInput] = useState("1");
  const [current, setCurrent] = useState<MetagraphSnapshot>(
    initialMetagraphs["1"] || Object.values(initialMetagraphs)[0]
  );
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState<"all" | "val" | "miner" | "public">("all");
  const [search, setSearch] = useState("");
  const [selectedUid, setSelectedUid] = useState<number>(() => {
    const init = initialMetagraphs["1"] || Object.values(initialMetagraphs)[0];
    const top = init ? [...init.neurons].sort((a, b) => b.totalStakeTao - a.totalStakeTao)[0] : undefined;
    return top?.uid ?? 0;
  });

  const loadLive = async (uid: number) => {
    if (!Number.isInteger(uid) || uid < 0 || uid > 65535) {
      setError(`Invalid NetUID (expected integer 0..65535): ${String(uid)}`);
      return;
    }
    setNetuidInput(String(uid));
    setLoading(true);
    setError(null);
    try {
      const mg = await fetchNeuronsLite(uid, network);
      setCurrent(mg);
      setSelectedUid(mg.neurons[0]?.uid ?? 0);
    } catch (e) {
      const fallback = initialMetagraphs[String(uid)];
      if (fallback && network === "finney") {
        setCurrent(fallback);
        setError(`Live RPC unreachable (${e instanceof Error ? e.message : String(e)}) — showing verified snapshot.`);
      } else {
        setError(e instanceof Error ? e.message : String(e));
      }
    } finally {
      setLoading(false);
    }
  };

  const filtered = useMemo(() => {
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
  }, [current.neurons, roleFilter, search]);

  const selected: NeuronLite | undefined =
    current.neurons.find((n) => n.uid === selectedUid) || filtered[0];

  const exportJson = () => {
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
            {QUICK_NETUIDS.map((q) => (
              <button
                key={q.id}
                className={`btn ${current.netuid === q.id ? "btn-primary" : ""}`}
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
            <span className="badge badge-ok">
              {current.network.toUpperCase()} SN{current.netuid} · {current.parity.bytesDecoded.toLocaleString()}/{current.parity.bytesTotal.toLocaleString()} B
            </span>
            <button className="btn" onClick={exportJson}>
              Export JSON
            </button>
          </div>
        </div>
        {error && (
          <div style={{ marginTop: 8, color: "var(--amber)", fontSize: 11.5 }}>{error}</div>
        )}
      </div>

      <div className="kpi-grid cols-5">
        <div className="kpi-card">
          <div className="kpi-label">Active / Total UIDs</div>
          <div className="kpi-value accent">
            {current.metrics.activeNeurons} / {current.metrics.totalNeurons}
          </div>
          <div className="kpi-sub">Fetched in {current.latencyMs} ms</div>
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
                SN{current.netuid} · UID {selected.uid}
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
    </div>
  );
}
