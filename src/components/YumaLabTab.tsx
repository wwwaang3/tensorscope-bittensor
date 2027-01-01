import React, { useEffect, useMemo, useState } from "react";
import {
  YUMA_PRESETS,
  buildLiveStakeYumaConfig,
  buildYumaPreset,
  formatTaoCompact,
  runYumaSimulation,
  type MetagraphSnapshot,
  type YumaPresetKey
} from "../core";

interface Props {
  liveMetagraph: MetagraphSnapshot | null;
  livePresetNonce: number;
  fallbackMetagraphs: Record<string, MetagraphSnapshot>;
  onSelectLiveMetagraph: (mg: MetagraphSnapshot) => void;
}

export default function YumaLabTab({
  liveMetagraph,
  livePresetNonce,
  fallbackMetagraphs,
  onSelectLiveMetagraph
}: Props) {
  const activeLiveMg =
    liveMetagraph || fallbackMetagraphs["64"] || fallbackMetagraphs["1"] || Object.values(fallbackMetagraphs)[0] || null;

  const [preset, setPreset] = useState<YumaPresetKey>(() => (livePresetNonce > 0 && activeLiveMg ? "live" : "cartel"));
  const [kappa, setKappa] = useState<number>(0.5);
  const [cartelStake, setCartelStake] = useState<number>(0.35);
  const [cartelTopK, setCartelTopK] = useState<number>(2);
  const [bondAlpha, setBondAlpha] = useState<number>(0.2);

  useEffect(() => {
    if (livePresetNonce > 0 && activeLiveMg) {
      setPreset("live");
    }
  }, [livePresetNonce, activeLiveMg]);

  const liveBundle = useMemo(() => {
    if (!activeLiveMg) return null;
    return buildLiveStakeYumaConfig(activeLiveMg, { kappa, bondAlpha, cartelTopK });
  }, [activeLiveMg, kappa, bondAlpha, cartelTopK]);

  const sim = useMemo(() => {
    if (preset === "live" && liveBundle) {
      return runYumaSimulation(liveBundle.config);
    }
    const safePreset = preset === "live" ? "cartel" : preset;
    return runYumaSimulation(buildYumaPreset(safePreset, { kappa, cartelStake, bondAlpha }));
  }, [preset, liveBundle, kappa, cartelStake, bondAlpha]);

  const bannerCls = sim.status.toLowerCase() as "immune" | "degraded" | "breach";
  const badgeCls =
    sim.status === "IMMUNE" ? "badge-ok" : sim.status === "DEGRADED" ? "badge-amber" : "badge-red";

  const maxBar = Math.max(
    0.45,
    ...sim.incentives,
    ...sim.rawStakeWeighted,
    ...sim.miners.map((m) => m.trueQuality)
  );

  const availableLiveSnapshots = Object.values(fallbackMetagraphs);

  return (
    <div>
      <div className="preset-grid">
        {YUMA_PRESETS.map((p) => (
          <button
            key={p.key}
            className={`preset-btn ${preset === p.key ? "active" : ""}`}
            onClick={() => setPreset(p.key)}
          >
            <div className="p-title">{p.label}</div>
            <div className="p-desc">{p.desc}</div>
          </button>
        ))}
        <button
          className={`preset-btn ${preset === "live" ? "active" : ""}`}
          disabled={!activeLiveMg}
          onClick={() => activeLiveMg && setPreset("live")}
        >
          <div className="p-title" style={{ color: "var(--accent)" }}>
            {activeLiveMg ? `Live SN${activeLiveMg.netuid} Stake` : "Live Stake (loading)"}
          </div>
          <div className="p-desc">
            {activeLiveMg
              ? `${activeLiveMg.network.toUpperCase()} · ${liveBundle?.validatorCount ?? 0} real vals (Gini ${(liveBundle?.stakeGini ?? 0).toFixed(2)})`
              : "Syncing verified snapshot…"}
          </div>
        </button>
      </div>

      <div className={`banner ${bannerCls}`}>
        <div>
          <div style={{ fontWeight: 700, marginBottom: 2, display: "flex", alignItems: "center", gap: 8 }}>
            <span className={`badge ${badgeCls}`}>{sim.status}</span>
            <span>
              {preset === "live" && activeLiveMg
                ? `Live ${activeLiveMg.network.toUpperCase()} SN${activeLiveMg.netuid} Collusion Audit`
                : "Yuma Consensus 2 Security Audit Verdict"}
            </span>
          </div>
          <div style={{ fontSize: 12, color: "var(--text-primary)" }}>{sim.verdict}</div>
        </div>
        <div style={{ textAlign: "right", flexShrink: 0 }}>
          <div className="mono" style={{ fontSize: 16, fontWeight: 700, color: sim.attackerMinerShare > 0.25 ? "var(--red)" : "var(--accent)" }}>
            {(sim.clippingRatio * 100).toFixed(1)}%
          </div>
          <div className="card-sub">mass clipped</div>
        </div>
      </div>

      <div className="split-main">
        <div>
          <div className="card">
            <div className="card-head">
              <div>
                <div className="card-title">Miner Quality vs Raw Weight vs Yuma Clipped Incentive</div>
                <div className="card-sub">
                  Watch <span className="mono">W̄_ij = min(W_ij, C_j)</span> crush adversarial weight when attacker stake &lt; kappa
                </div>
              </div>
              <div className="pill-row">
                <span className="badge badge-muted">■ True Quality</span>
                <span className="badge badge-amber">■ Raw Unclipped</span>
                <span className="badge badge-ok">■ Yuma Incentive</span>
              </div>
            </div>
            <svg viewBox="0 0 700 220" className="svg-chart" role="img" aria-label="Yuma Consensus miner incentive comparison">
              {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                const y = 175 - t * 145;
                return (
                  <g key={t}>
                    <line x1="50" y1={y} x2="682" y2={y} stroke="#1e2733" strokeDasharray={t === 0 ? "" : "3 3"} />
                    <text x="44" y={y + 3} textAnchor="end" fill="#6c798c" fontSize="10" fontFamily="monospace">
                      {(t * maxBar * 100).toFixed(0)}%
                    </text>
                  </g>
                );
              })}
              {sim.miners.map((m, idx) => {
                const slot = 620 / sim.miners.length;
                const cx = 56 + idx * slot + slot / 2;
                const bw = 18;
                const qh = (m.trueQuality / maxBar) * 145;
                const rh = (sim.rawStakeWeighted[idx] / maxBar) * 145;
                const ih = (sim.incentives[idx] / maxBar) * 145;
                const isAdv = m.tag !== "honest";
                return (
                  <g key={m.id}>
                    <rect x={cx - bw * 1.5 - 2} y={175 - qh} width={bw} height={Math.max(1, qh)} rx={2} fill="#6c798c" />
                    <rect x={cx - bw * 0.5} y={175 - rh} width={bw} height={Math.max(1, rh)} rx={2} fill="#f59e0b" fillOpacity={0.85} />
                    <rect
                      x={cx + bw * 0.5 + 2}
                      y={175 - ih}
                      width={bw}
                      height={Math.max(1, ih)}
                      rx={2}
                      fill={isAdv && sim.incentives[idx] > 0.01 ? "#f43f5e" : "#00e5b0"}
                    />
                    <text
                      x={cx}
                      y={192}
                      textAnchor="middle"
                      fill={isAdv ? "#f43f5e" : "#eef2f6"}
                      fontSize="10.5"
                      fontFamily="monospace"
                      fontWeight={600}
                    >
                      {m.id}
                    </text>
                    <text x={cx} y={206} textAnchor="middle" fill="#6c798c" fontSize="9.5" fontFamily="monospace">
                      C={Math.round(sim.consensusThreshold[idx] * 100)}% · I={(sim.incentives[idx] * 100).toFixed(1)}%
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="card">
            <div className="card-head">
              <div className="card-title">
                Validator Dividends &amp; Trust Table
                {preset === "live" && liveBundle && (
                  <span className="badge badge-ok">
                    {liveBundle.network.toUpperCase()} SN{liveBundle.netuid} · {formatTaoCompact(liveBundle.totalStakeTao)} α
                  </span>
                )}
              </div>
              <span className="badge badge-sky">Bond EMA α = {bondAlpha.toFixed(2)}</span>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Validator</th>
                    <th>Type</th>
                    <th className="num">Stake Share</th>
                    <th className="num">Validator Trust</th>
                    <th className="num">Dividend Share</th>
                    <th className="num">Efficiency (Div/Stake)</th>
                  </tr>
                </thead>
                <tbody>
                  {sim.validators.map((v, i) => {
                    const eff = v.stake > 0 ? sim.dividends[i] / v.stake : 0;
                    return (
                      <tr key={v.id}>
                        <td className="mono" style={{ fontWeight: 600 }}>{v.id}</td>
                        <td>
                          <span className={`badge ${v.isAdversarial ? "badge-red" : "badge-ok"}`}>
                            {v.isAdversarial ? "ADVERSARIAL" : "HONEST"}
                          </span>
                        </td>
                        <td className="num mono">{(v.stake * 100).toFixed(1)}%</td>
                        <td className="num mono">{(sim.validatorTrust[i] * 100).toFixed(1)}%</td>
                        <td className="num mono" style={{ color: "var(--accent)", fontWeight: 700 }}>
                          {(sim.dividends[i] * 100).toFixed(1)}%
                        </td>
                        <td className="num mono" style={{ color: eff < 0.7 ? "var(--red)" : eff > 1.05 ? "var(--accent)" : "var(--text-primary)" }}>
                          {eff.toFixed(2)}×
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        <div>
          <div className="card">
            <div className="card-head">
              <div className="card-title">Consensus Parameters</div>
              <span className="badge badge-muted">Real-time</span>
            </div>

            <div className="slider-row">
              <div className="slider-label">
                <span>Consensus Quantile (κ)</span>
                <span className="mono" style={{ color: "var(--accent)", fontWeight: 700 }}>{kappa.toFixed(2)}</span>
              </div>
              <input
                type="range"
                className="slider"
                min={0.3}
                max={0.75}
                step={0.01}
                value={kappa}
                onChange={(e) => setKappa(Number(e.target.value))}
              />
            </div>

            {preset === "live" && liveBundle ? (
              <div className="slider-row">
                <div className="slider-label">
                  <span>Colluding Top-K Validators</span>
                  <span className="mono" style={{ color: liveBundle.topKStakeShare >= kappa ? "var(--red)" : "var(--amber)", fontWeight: 700 }}>
                    Top {liveBundle.cartelTopK} ({(liveBundle.topKStakeShare * 100).toFixed(1)}%)
                  </span>
                </div>
                <input
                  type="range"
                  className="slider"
                  min={0}
                  max={Math.max(1, liveBundle.maxCartelTopK)}
                  step={1}
                  value={liveBundle.cartelTopK}
                  onChange={(e) => setCartelTopK(Number(e.target.value))}
                />
              </div>
            ) : (
              <div className="slider-row">
                <div className="slider-label">
                  <span>Adversarial Stake Share</span>
                  <span className="mono" style={{ color: cartelStake >= kappa ? "var(--red)" : "var(--amber)", fontWeight: 700 }}>
                    {(cartelStake * 100).toFixed(0)}%
                  </span>
                </div>
                <input
                  type="range"
                  className="slider"
                  min={0.05}
                  max={0.65}
                  step={0.01}
                  value={cartelStake}
                  onChange={(e) => setCartelStake(Number(e.target.value))}
                />
              </div>
            )}

            <div className="slider-row">
              <div className="slider-label">
                <span>Bond EMA Alpha (α)</span>
                <span className="mono" style={{ color: "var(--sky)", fontWeight: 700 }}>{bondAlpha.toFixed(2)}</span>
              </div>
              <input
                type="range"
                className="slider"
                min={0.05}
                max={0.5}
                step={0.01}
                value={bondAlpha}
                onChange={(e) => setBondAlpha(Number(e.target.value))}
              />
            </div>

            {preset === "live" && liveBundle ? (
              <div className="pill-row" style={{ marginBottom: 12 }}>
                {[1, 2, 4].map((k) => (
                  <button
                    key={k}
                    className={`btn ${liveBundle.cartelTopK === k ? "btn-primary" : ""}`}
                    disabled={k > liveBundle.maxCartelTopK}
                    onClick={() => setCartelTopK(k)}
                  >
                    Top-{k}
                  </button>
                ))}
                {availableLiveSnapshots.map((mg) => (
                  <button
                    key={`${mg.network}-${mg.netuid}`}
                    className="btn"
                    onClick={() => onSelectLiveMetagraph(mg)}
                  >
                    Load SN{mg.netuid}
                  </button>
                ))}
              </div>
            ) : (
              <div className="pill-row" style={{ marginBottom: 12 }}>
                <button className="btn" onClick={() => { setPreset("cartel"); setCartelStake(0.35); setKappa(0.5); }}>
                  Test 35% Cartel (Safe)
                </button>
                <button className="btn" onClick={() => { setPreset("cartel"); setCartelStake(0.55); setKappa(0.5); }}>
                  Test 55% Cartel (Breach)
                </button>
              </div>
            )}

            <div className="kv-list">
              {preset === "live" && liveBundle && (
                <>
                  <div className="kv-row">
                    <span className="kv-k">On-Chain Stake Gini / HHI</span>
                    <span className="kv-v">
                      {liveBundle.stakeGini.toFixed(3)} / {liveBundle.stakeHhi.toFixed(3)}
                    </span>
                  </div>
                  <div className="kv-row">
                    <span className="kv-k">Active Permitted Validators</span>
                    <span className="kv-v">{liveBundle.validatorCount}</span>
                  </div>
                </>
              )}
              <div className="kv-row">
                <span className="kv-k">Attacker Miner Capture</span>
                <span className="kv-v" style={{ color: sim.attackerMinerShare > 0.01 ? "var(--red)" : "var(--accent)" }}>
                  {(sim.attackerMinerShare * 100).toFixed(2)}%
                </span>
              </div>
              <div className="kv-row">
                <span className="kv-k">Adversarial Validator Divs</span>
                <span className="kv-v">{(sim.attackerValidatorDivShare * 100).toFixed(2)}%</span>
              </div>
              <div className="kv-row">
                <span className="kv-k">Miner Incentive Gini</span>
                <span className="kv-v">{sim.minerGini.toFixed(3)}</span>
              </div>
              <div className="kv-row">
                <span className="kv-k">Miner Emission HHI</span>
                <span className="kv-v">{sim.minerHhi.toFixed(3)}</span>
              </div>
              <div className="kv-row">
                <span className="kv-k">Weight Mass Clipped</span>
                <span className="kv-v">{(sim.clippingRatio * 100).toFixed(2)}%</span>
              </div>
            </div>
          </div>

          <div className="card">
            <div className="card-head">
              <div className="card-title">Clipped Weight Matrix (W̄)</div>
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Val</th>
                    {sim.miners.map((m, j) => (
                      <th key={m.id} className="num">M{j}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {sim.clippedWeights.map((row, i) => (
                    <tr key={sim.validators[i].id}>
                      <td className="mono" style={{ color: sim.validators[i].isAdversarial ? "var(--red)" : "var(--text-primary)" }}>
                        V{i}
                      </td>
                      {row.map((val, j) => (
                        <td
                          key={j}
                          className="num mono"
                          style={{
                            color: val === 0 ? "var(--text-muted)" : sim.miners[j].tag !== "honest" ? "var(--red)" : "var(--accent)"
                          }}
                        >
                          {(val * 100).toFixed(0)}%
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
