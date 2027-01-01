import React, { useMemo, useState } from "react";
import {
  formatTaoCompact,
  quoteAlphaToTao,
  quoteTaoToAlpha,
  shortSS58,
  type ChainSnapshot
} from "../core";

interface Props {
  snapshot: ChainSnapshot;
  selectedNetuid?: number;
  onSelectNetuid?: (netuid: number) => void;
}

type SortKey = "netuid" | "taoInTao" | "spotPriceTao" | "emissionSharePct" | "tempo";

export default function DtaoTab({ snapshot, selectedNetuid: propNetuid, onSelectNetuid }: Props) {
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("taoInTao");
  const [sortDir, setSortDir] = useState<"asc" | "desc">("desc");
  const [localNetuid, setLocalNetuid] = useState<number>(() => {
    if (propNetuid !== undefined && Number.isInteger(propNetuid) && propNetuid >= 0) return propNetuid;
    const sn1 = snapshot.subnets.find((s) => s.netuid === 1);
    return sn1 ? 1 : snapshot.subnets[0]?.netuid ?? 0;
  });
  const selectedNetuid = propNetuid ?? localNetuid;
  const setSelectedNetuid = (uid: number) => {
    setLocalNetuid(uid);
    onSelectNetuid?.(uid);
  };
  const [direction, setDirection] = useState<"buy-alpha" | "sell-alpha">("buy-alpha");
  const [tradeAmount, setTradeAmount] = useState<number>(250);

  const nonRoot = useMemo(
    () => snapshot.subnets.filter((s) => s.netuid !== 0),
    [snapshot.subnets]
  );

  const totalPoolTao = useMemo(
    () => nonRoot.reduce((acc, s) => acc + s.taoInTao, 0),
    [nonRoot]
  );

  const highestPrice = useMemo(() => {
    if (nonRoot.length === 0) return null;
    return [...nonRoot].sort((a, b) => b.spotPriceTao - a.spotPriceTao)[0];
  }, [nonRoot]);

  const topChart = useMemo(
    () =>
      [...nonRoot]
        .sort((a, b) => b.taoInTao - a.taoInTao)
        .slice(0, 12),
    [nonRoot]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = snapshot.subnets.filter((s) => {
      if (!q) return true;
      return (
        String(s.netuid) === q ||
        `sn${s.netuid}`.includes(q) ||
        s.displayName.toLowerCase().includes(q) ||
        s.tokenSymbol.toLowerCase().includes(q) ||
        s.ownerColdkey.toLowerCase().includes(q)
      );
    });
    list.sort((a, b) => {
      const diff = a[sortKey] - b[sortKey];
      return sortDir === "asc" ? diff : -diff;
    });
    return list.slice(0, 60);
  }, [snapshot.subnets, search, sortKey, sortDir]);

  const selected = useMemo(
    () => snapshot.subnets.find((s) => s.netuid === selectedNetuid) || nonRoot[0] || snapshot.subnets[0],
    [snapshot.subnets, nonRoot, selectedNetuid]
  );

  const quote = useMemo(() => {
    if (!selected) return null;
    return direction === "buy-alpha"
      ? quoteTaoToAlpha(selected, tradeAmount)
      : quoteAlphaToTao(selected, tradeAmount);
  }, [selected, direction, tradeAmount]);

  const toggleSort = (k: SortKey) => {
    if (sortKey === k) setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    else {
      setSortKey(k);
      setSortDir(k === "netuid" ? "asc" : "desc");
    }
  };

  const maxTao = Math.max(1, ...topChart.map((s) => s.taoInTao));

  return (
    <div>
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Decoded Subnets</div>
          <div className="kpi-value accent">{snapshot.subnets.length}</div>
          <div className="kpi-sub">
            {snapshot.network.toUpperCase()} · blk #{snapshot.blockNumber.toLocaleString()}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Aggregate dTAO Pool</div>
          <div className="kpi-value">{formatTaoCompact(totalPoolTao)} τ</div>
          <div className="kpi-sub">{nonRoot.length} dynamic alpha pools (excl. SN0)</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Highest Alpha Price</div>
          <div className="kpi-value sky">
            {highestPrice ? `${highestPrice.spotPriceTao.toFixed(4)} τ` : "—"}
          </div>
          <div className="kpi-sub">
            {highestPrice ? `SN${highestPrice.netuid} · ${highestPrice.displayName}` : "—"}
          </div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">SCALE Byte Parity</div>
          <div className="kpi-value accent">
            {snapshot.parity.exact ? "100%" : "DIFF"}
          </div>
          <div className="kpi-sub">
            {snapshot.parity.bytesDecoded.toLocaleString()} / {snapshot.parity.bytesTotal.toLocaleString()} B · {snapshot.parity.trailingBytes} trailing
          </div>
        </div>
      </div>

      <div className="split-main">
        <div>
          <div className="card">
            <div className="card-head">
              <div>
                <div className="card-title">Top 12 Subnets by TAO Liquidity Reserve</div>
                <div className="card-sub">
                  Decoded directly from <span className="mono">SubnetInfoRuntimeApi_get_all_dynamic_info</span> ({snapshot.parity.wrapper})
                </div>
              </div>
              <span className="badge badge-ok">Click bar or row to simulate AMM</span>
            </div>
            <svg viewBox="0 0 720 198" className="svg-chart" role="img" aria-label="Top 12 subnets TAO reserve bar chart">
              <line x1="56" y1="16" x2="706" y2="16" stroke="#1e2733" strokeDasharray="3 3" />
              <line x1="56" y1="84" x2="706" y2="84" stroke="#1e2733" strokeDasharray="3 3" />
              <line x1="56" y1="152" x2="706" y2="152" stroke="#2b3748" />
              <text x="50" y="20" textAnchor="end" fill="#6c798c" fontSize="10" fontFamily="monospace">
                {formatTaoCompact(maxTao)}τ
              </text>
              <text x="50" y="88" textAnchor="end" fill="#6c798c" fontSize="10" fontFamily="monospace">
                {formatTaoCompact(maxTao / 2)}τ
              </text>
              <text x="50" y="155" textAnchor="end" fill="#6c798c" fontSize="10" fontFamily="monospace">
                0τ
              </text>
              {topChart.map((s, idx) => {
                const slot = 640 / Math.max(1, topChart.length);
                const bw = Math.min(34, slot * 0.62);
                const x = 66 + idx * slot + (slot - bw) / 2;
                const h = Math.max(3, (s.taoInTao / maxTao) * 134);
                const y = 152 - h;
                const isSel = selected?.netuid === s.netuid;
                return (
                  <g
                    key={s.netuid}
                    style={{ cursor: "pointer" }}
                    onClick={() => setSelectedNetuid(s.netuid)}
                  >
                    <rect
                      x={x}
                      y={y}
                      width={bw}
                      height={h}
                      rx={3}
                      fill={isSel ? "#00e5b0" : "#38bdf8"}
                      fillOpacity={isSel ? 1 : 0.72}
                    />
                    <text
                      x={x + bw / 2}
                      y={168}
                      textAnchor="middle"
                      fill={isSel ? "#00e5b0" : "#9aa7b8"}
                      fontSize="10"
                      fontFamily="monospace"
                      fontWeight={isSel ? 700 : 500}
                    >
                      SN{s.netuid}
                    </text>
                    <text
                      x={x + bw / 2}
                      y={182}
                      textAnchor="middle"
                      fill="#6c798c"
                      fontSize="9"
                    >
                      {s.displayName.slice(0, 9)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="card">
            <div className="card-head">
              <div className="card-title">Dynamic Subnet Directory ({filtered.length} shown)</div>
              <input
                className="input"
                placeholder="Filter NetUID, name, symbol, owner..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                style={{ minWidth: 230 }}
              />
            </div>
            <div className="table-wrap" style={{ maxHeight: 332 }}>
              <table>
                <thead>
                  <tr>
                    <th onClick={() => toggleSort("netuid")}>UID {sortKey === "netuid" ? (sortDir === "asc" ? "↑" : "↓") : ""}</th>
                    <th>Name / Symbol</th>
                    <th className="num" onClick={() => toggleSort("spotPriceTao")}>Spot (τ) {sortKey === "spotPriceTao" ? (sortDir === "asc" ? "↑" : "↓") : ""}</th>
                    <th className="num">Moving (τ)</th>
                    <th className="num" onClick={() => toggleSort("taoInTao")}>TAO Pool {sortKey === "taoInTao" ? (sortDir === "asc" ? "↑" : "↓") : ""}</th>
                    <th className="num">Alpha Pool</th>
                    <th className="num" onClick={() => toggleSort("emissionSharePct")}>Emit % {sortKey === "emissionSharePct" ? (sortDir === "asc" ? "↑" : "↓") : ""}</th>
                    <th className="num" onClick={() => toggleSort("tempo")}>Tempo</th>
                    <th>Owner SS58</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((s) => (
                    <tr
                      key={s.netuid}
                      className={selected?.netuid === s.netuid ? "selected" : ""}
                      onClick={() => setSelectedNetuid(s.netuid)}
                    >
                      <td className="mono" style={{ color: "var(--accent)", fontWeight: 700 }}>
                        {s.netuid}
                      </td>
                      <td>
                        <span style={{ fontWeight: 600 }}>{s.displayName.slice(0, 18)}</span>{" "}
                        <span className="badge badge-muted">{s.tokenSymbol.slice(0, 6)}</span>
                      </td>
                      <td className="num mono">{s.spotPriceTao.toFixed(5)}</td>
                      <td className="num mono" style={{ color: "var(--text-secondary)" }}>
                        {s.movingPrice.toFixed(5)}
                      </td>
                      <td className="num mono">{formatTaoCompact(s.taoInTao)}</td>
                      <td className="num mono" style={{ color: "var(--text-secondary)" }}>
                        {formatTaoCompact(s.alphaInTao)}
                      </td>
                      <td className="num mono">{s.emissionSharePct.toFixed(2)}%</td>
                      <td className="num mono" style={{ color: "var(--text-muted)" }}>
                        {s.tempo}
                      </td>
                      <td className="mono" style={{ color: "var(--text-secondary)" }}>
                        {shortSS58(s.ownerColdkey, 5, 4)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div>
          <div className="card">
            <div className="card-head">
              <div>
                <div className="card-title">dTAO AMM Slippage Simulator</div>
                <div className="card-sub">
                  Exact BigInt constant-product math (<span className="mono">k = τ · α</span>)
                </div>
              </div>
              {selected && (
                <span className="badge badge-sky">
                  SN{selected.netuid} · {selected.tokenSymbol}
                </span>
              )}
            </div>

            {selected && (
              <>
                <div className="seg-group" style={{ width: "100%", marginBottom: 10 }}>
                  <button
                    className={`seg-btn ${direction === "buy-alpha" ? "active" : ""}`}
                    style={{ flex: 1 }}
                    onClick={() => setDirection("buy-alpha")}
                  >
                    Buy {selected.tokenSymbol} (spend TAO)
                  </button>
                  <button
                    className={`seg-btn ${direction === "sell-alpha" ? "active" : ""}`}
                    style={{ flex: 1 }}
                    onClick={() => setDirection("sell-alpha")}
                  >
                    Sell {selected.tokenSymbol} (to TAO)
                  </button>
                </div>

                <div className="slider-row">
                  <div className="slider-label">
                    <span style={{ color: "var(--text-secondary)" }}>
                      Input ({direction === "buy-alpha" ? "TAO" : selected.tokenSymbol})
                    </span>
                    <span className="mono" style={{ color: "var(--accent)", fontWeight: 700 }}>
                      {tradeAmount.toLocaleString()} {direction === "buy-alpha" ? "τ" : selected.tokenSymbol}
                    </span>
                  </div>
                  <input
                    type="range"
                    className="slider"
                    min={1}
                    max={5000}
                    step={1}
                    value={tradeAmount}
                    onChange={(e) => setTradeAmount(Number(e.target.value))}
                  />
                </div>

                <div className="pill-row" style={{ marginBottom: 12 }}>
                  {[10, 100, 250, 1000, 2500].map((v) => (
                    <button
                      key={v}
                      className={`btn ${tradeAmount === v ? "btn-primary" : ""}`}
                      onClick={() => setTradeAmount(v)}
                    >
                      {v}
                    </button>
                  ))}
                </div>

                {quote && (
                  <div className="kv-list">
                    <div className="kv-row">
                      <span className="kv-k">Subnet</span>
                      <span className="kv-v">
                        SN{selected.netuid} · {selected.displayName.slice(0, 18)}
                      </span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-k">Estimated Output</span>
                      <span className="kv-v" style={{ color: "var(--accent)" }}>
                        {formatTaoCompact(quote.outputAmount)} {direction === "buy-alpha" ? selected.tokenSymbol : "τ"}
                      </span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-k">Spot Before / After</span>
                      <span className="kv-v">
                        {quote.spotPriceBeforeTao.toFixed(5)} → {quote.spotPriceAfterTao.toFixed(5)} τ
                      </span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-k">Effective Price</span>
                      <span className="kv-v">{quote.effectivePriceTao.toFixed(6)} τ/α</span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-k">Price Impact</span>
                      <span
                        className="kv-v"
                        style={{
                          color:
                            quote.priceImpactBps > 500
                              ? "var(--red)"
                              : quote.priceImpactBps > 100
                              ? "var(--amber)"
                              : "var(--accent)"
                        }}
                      >
                        {quote.priceImpactBps.toFixed(2)} bps
                      </span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-k">TAO Reserve Delta</span>
                      <span className="kv-v">
                        {formatTaoCompact(quote.taoReserveBefore)} → {formatTaoCompact(quote.taoReserveAfter)} τ
                      </span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-k">Alpha Reserve Delta</span>
                      <span className="kv-v">
                        {formatTaoCompact(quote.alphaReserveBefore)} → {formatTaoCompact(quote.alphaReserveAfter)}
                      </span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-k">Pool Invariant (k′ ≥ k)</span>
                      <span className={`badge ${quote.invariantPreserved ? "badge-ok" : "badge-red"}`}>
                        {quote.invariantPreserved ? "CONSERVED" : "VIOLATED"}
                      </span>
                    </div>
                  </div>
                )}

                <div style={{ marginTop: 12, paddingTop: 10, borderTop: "1px solid var(--border)" }}>
                  <div className="card-sub" style={{ marginBottom: 6 }}>
                    Decoded Subnet Identity V3
                  </div>
                  <div className="kv-list">
                    <div className="kv-row">
                      <span className="kv-k">Registered Block</span>
                      <span className="kv-v">#{selected.networkRegisteredAt.toLocaleString()}</span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-k">Owner Hotkey</span>
                      <span className="kv-v">{shortSS58(selected.ownerHotkey, 7, 6)}</span>
                    </div>
                    <div className="kv-row">
                      <span className="kv-k">Owner Coldkey</span>
                      <span className="kv-v">{shortSS58(selected.ownerColdkey, 7, 6)}</span>
                    </div>
                    {selected.subnetIdentity?.githubRepo && (
                      <div className="kv-row">
                        <span className="kv-k">GitHub Repo</span>
                        <span className="kv-v" style={{ color: "var(--sky)" }}>
                          {selected.subnetIdentity.githubRepo.replace(/^https?:\/\/(www\.)?github\.com\//, "").slice(0, 24)}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
