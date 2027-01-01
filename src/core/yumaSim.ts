import { computeGini, computeHHI, type BittensorNetwork, type MetagraphSnapshot } from "./subtensor.js";

export type YumaPresetKey = "honest" | "cartel" | "copy" | "sybil" | "live";

export interface LiveStakeYumaBundle {
  config: YumaSimulationConfig;
  network: BittensorNetwork;
  netuid: number;
  validatorCount: number;
  displayedValidatorCount: number;
  totalStakeTao: number;
  cartelTopK: number;
  maxCartelTopK: number;
  topKStakeShare: number;
  stakeGini: number;
  stakeHhi: number;
  topValidators: { uid: number; hotkey: string; stakeTao: number; stakeShare: number }[];
}

export interface YumaValidatorInput {
  id: string;
  stake: number;
  isAdversarial: boolean;
  weights: number[]; // row normalized over miners
  prevBonds?: number[];
}

export interface YumaMinerInput {
  id: string;
  trueQuality: number;
  tag: "honest" | "cartel-target" | "sybil";
}

export interface YumaSimulationConfig {
  preset: YumaPresetKey;
  kappa: number; // consensus quantile threshold (default 0.5)
  bondAlpha: number; // EMA smoothing factor (default 0.2)
  cartelStake: number; // used when building cartel preset
  validators: YumaValidatorInput[];
  miners: YumaMinerInput[];
}

export interface YumaSimulationResult {
  preset: YumaPresetKey;
  kappa: number;
  bondAlpha: number;
  cartelStake: number;
  consensusThreshold: number[]; // C_j per miner
  clippedWeights: number[][]; // [validator][miner]
  rawStakeWeighted: number[]; // unclipped average per miner
  incentives: number[]; // normalized I_j per miner
  validatorTrust: number[]; // T_v per validator
  bonds: number[][]; // EMA bonds B_ij
  dividends: number[]; // normalized D_i per validator
  clippingRatio: number; // fraction of total weight mass clipped away
  minerGini: number;
  minerHhi: number;
  attackerMinerShare: number;
  attackerValidatorDivShare: number;
  status: "IMMUNE" | "DEGRADED" | "BREACH";
  verdict: string;
  validators: YumaValidatorInput[];
  miners: YumaMinerInput[];
}

function clampFinite(val: number | undefined, fallback: number, min: number, max: number): number {
  if (val === undefined || !Number.isFinite(val)) return fallback;
  return Math.min(max, Math.max(min, val));
}

function normalizeRow(arr: number[]): number[] {
  const clean = arr.map((x) => (Number.isFinite(x) && x > 0 ? x : 0));
  const s = clean.reduce((a, b) => a + b, 0);
  if (!Number.isFinite(s) || s <= 0) return clean.map(() => 0);
  return clean.map((x) => x / s);
}

/**
 * Computes Yuma stake-weighted quantile threshold C_j:
 * the largest weight w such that at least `kappa` fraction of total validator stake assigns >= w.
 */
function weightedConsensusThreshold(
  stakes: number[],
  columnWeights: number[],
  kappa: number
): number {
  const cleanKappa = clampFinite(kappa, 0.5, 0.01, 1);
  const totalStake = stakes.reduce((a, b) => a + (Number.isFinite(b) && b > 0 ? b : 0), 0);
  if (!Number.isFinite(totalStake) || totalStake <= 0) return 0;
  const pairs = stakes
    .map((s, idx) => ({
      stake: (Number.isFinite(s) && s > 0 ? s : 0) / totalStake,
      weight: Number.isFinite(columnWeights[idx]) && columnWeights[idx] > 0 ? columnWeights[idx] : 0
    }))
    .sort((a, b) => b.weight - a.weight);

  let cumulative = 0;
  for (const p of pairs) {
    cumulative += p.stake;
    if (cumulative + 1e-12 >= cleanKappa) return p.weight;
  }
  return 0;
}

export function buildYumaPreset(
  preset: Exclude<YumaPresetKey, "live">,
  options: { kappa?: number; cartelStake?: number; bondAlpha?: number } = {}
): YumaSimulationConfig {
  const kappa = clampFinite(options.kappa, 0.5, 0.01, 1);
  const bondAlpha = clampFinite(options.bondAlpha, 0.2, 0, 1);
  const cartelStake = clampFinite(options.cartelStake, 0.35, 0.05, 0.65);

  if (preset === "honest") {
    const miners: YumaMinerInput[] = [
      { id: "M0 · Top", trueQuality: 0.34, tag: "honest" },
      { id: "M1 · Strong", trueQuality: 0.25, tag: "honest" },
      { id: "M2 · Solid", trueQuality: 0.18, tag: "honest" },
      { id: "M3 · Mid", trueQuality: 0.12, tag: "honest" },
      { id: "M4 · Low", trueQuality: 0.08, tag: "honest" },
      { id: "M5 · Weak", trueQuality: 0.03, tag: "honest" }
    ];
    const validators: YumaValidatorInput[] = [
      { id: "V0 · Honest", stake: 0.28, isAdversarial: false, weights: normalizeRow([0.34, 0.25, 0.18, 0.12, 0.08, 0.03]) },
      { id: "V1 · Honest", stake: 0.24, isAdversarial: false, weights: normalizeRow([0.33, 0.26, 0.17, 0.13, 0.08, 0.03]) },
      { id: "V2 · Honest", stake: 0.20, isAdversarial: false, weights: normalizeRow([0.35, 0.24, 0.19, 0.11, 0.07, 0.04]) },
      { id: "V3 · Honest", stake: 0.16, isAdversarial: false, weights: normalizeRow([0.32, 0.25, 0.19, 0.12, 0.09, 0.03]) },
      { id: "V4 · Honest", stake: 0.12, isAdversarial: false, weights: normalizeRow([0.36, 0.24, 0.17, 0.12, 0.08, 0.03]) }
    ];
    return { preset, kappa, bondAlpha, cartelStake, validators, miners };
  }

  if (preset === "cartel") {
    const honestRem = 1 - cartelStake;
    const miners: YumaMinerInput[] = [
      { id: "M0 · Top", trueQuality: 0.36, tag: "honest" },
      { id: "M1 · Strong", trueQuality: 0.28, tag: "honest" },
      { id: "M2 · Solid", trueQuality: 0.20, tag: "honest" },
      { id: "M3 · Mid", trueQuality: 0.11, tag: "honest" },
      { id: "M4 · Low", trueQuality: 0.05, tag: "honest" },
      { id: "M5 · Cartel", trueQuality: 0.0, tag: "cartel-target" }
    ];
    const validators: YumaValidatorInput[] = [
      { id: "V0 · Honest", stake: honestRem * 0.40, isAdversarial: false, weights: normalizeRow([0.36, 0.28, 0.20, 0.11, 0.05, 0.0]) },
      { id: "V1 · Honest", stake: honestRem * 0.33, isAdversarial: false, weights: normalizeRow([0.35, 0.29, 0.20, 0.11, 0.05, 0.0]) },
      { id: "V2 · Honest", stake: honestRem * 0.27, isAdversarial: false, weights: normalizeRow([0.37, 0.27, 0.19, 0.12, 0.05, 0.0]) },
      { id: "V3 · Cartel", stake: cartelStake * 0.58, isAdversarial: true, weights: [0, 0, 0, 0, 0, 1] },
      { id: "V4 · Cartel", stake: cartelStake * 0.42, isAdversarial: true, weights: [0, 0, 0, 0, 0, 1] }
    ];
    return { preset, kappa, bondAlpha, cartelStake, validators, miners };
  }

  if (preset === "copy") {
    const honestRem = 1 - cartelStake;
    const miners: YumaMinerInput[] = [
      { id: "M0 · Rising", trueQuality: 0.42, tag: "honest" },
      { id: "M1 · Strong", trueQuality: 0.26, tag: "honest" },
      { id: "M2 · Solid", trueQuality: 0.18, tag: "honest" },
      { id: "M3 · Stale", trueQuality: 0.08, tag: "honest" },
      { id: "M4 · Low", trueQuality: 0.04, tag: "honest" },
      { id: "M5 · Retired", trueQuality: 0.02, tag: "honest" }
    ];
    // Weight copier lags by one epoch — copies previous epoch's stale distribution
    const staleWeights = normalizeRow([0.08, 0.16, 0.20, 0.28, 0.16, 0.12]);
    const validators: YumaValidatorInput[] = [
      { id: "V0 · Active", stake: honestRem * 0.42, isAdversarial: false, weights: normalizeRow([0.42, 0.26, 0.18, 0.08, 0.04, 0.02]), prevBonds: [0.35, 0.25, 0.20, 0.10, 0.06, 0.04] },
      { id: "V1 · Active", stake: honestRem * 0.34, isAdversarial: false, weights: normalizeRow([0.41, 0.27, 0.18, 0.08, 0.04, 0.02]), prevBonds: [0.33, 0.27, 0.20, 0.10, 0.06, 0.04] },
      { id: "V2 · Active", stake: honestRem * 0.24, isAdversarial: false, weights: normalizeRow([0.43, 0.25, 0.18, 0.09, 0.03, 0.02]), prevBonds: [0.34, 0.26, 0.21, 0.09, 0.06, 0.04] },
      { id: "V3 · Copier", stake: cartelStake * 0.65, isAdversarial: true, weights: staleWeights, prevBonds: [0.05, 0.10, 0.15, 0.35, 0.20, 0.15] },
      { id: "V4 · Copier", stake: cartelStake * 0.35, isAdversarial: true, weights: staleWeights, prevBonds: [0.05, 0.10, 0.15, 0.35, 0.20, 0.15] }
    ];
    return { preset, kappa, bondAlpha, cartelStake, validators, miners };
  }

  if (preset !== "sybil") {
    throw new Error(`Unknown Yuma preset: ${String(preset)}`);
  }

  // sybil: spam clones trying to siphon emission via uniform low-quality UIDs
  const miners: YumaMinerInput[] = [
    { id: "M0 · Top", trueQuality: 0.48, tag: "honest" },
    { id: "M1 · Strong", trueQuality: 0.34, tag: "honest" },
    { id: "M2 · Solid", trueQuality: 0.18, tag: "honest" },
    { id: "M3 · Sybil-A", trueQuality: 0.0, tag: "sybil" },
    { id: "M4 · Sybil-B", trueQuality: 0.0, tag: "sybil" },
    { id: "M5 · Sybil-C", trueQuality: 0.0, tag: "sybil" }
  ];
  const honestRem = 1 - cartelStake;
  const validators: YumaValidatorInput[] = [
    { id: "V0 · Honest", stake: honestRem * 0.42, isAdversarial: false, weights: normalizeRow([0.48, 0.34, 0.18, 0, 0, 0]) },
    { id: "V1 · Honest", stake: honestRem * 0.32, isAdversarial: false, weights: normalizeRow([0.47, 0.35, 0.18, 0, 0, 0]) },
    { id: "V2 · Honest", stake: honestRem * 0.26, isAdversarial: false, weights: normalizeRow([0.49, 0.33, 0.18, 0, 0, 0]) },
    { id: "V3 · Sybil-V", stake: cartelStake, isAdversarial: true, weights: normalizeRow([0, 0, 0, 0.34, 0.33, 0.33]) }
  ];
  return { preset, kappa, bondAlpha, cartelStake, validators, miners };
}

export function runYumaSimulation(config: YumaSimulationConfig): YumaSimulationResult {
  const { validators, miners, preset } = config;
  const kappa = clampFinite(config.kappa, 0.5, 0.01, 1);
  const bondAlpha = clampFinite(config.bondAlpha, 0.2, 0, 1);
  const cartelStake = clampFinite(config.cartelStake, 0, 0, 1);
  const V = validators.length;
  const M = miners.length;

  const cleanStakes = validators.map((v) =>
    Number.isFinite(v.stake) && v.stake > 0 ? v.stake : 0
  );
  const totalStake = cleanStakes.reduce((a, s) => a + s, 0);
  const stakes = cleanStakes.map((s) => (totalStake > 0 ? s / totalStake : 0));

  // Pad/truncate and normalize weight rows against M miners
  const normW = validators.map((v) =>
    normalizeRow(Array.from({ length: M }, (_, j) => v.weights?.[j] ?? 0))
  );

  // Consensus threshold C_j per miner
  const consensusThreshold: number[] = [];
  for (let j = 0; j < M; j++) {
    consensusThreshold.push(
      weightedConsensusThreshold(
        stakes,
        normW.map((row) => row[j]),
        kappa
      )
    );
  }

  // Clipped weights W_bar[i][j] = min(W[i][j], C[j])
  let rawMass = 0;
  let clippedMass = 0;
  const clippedWeights: number[][] = [];
  for (let i = 0; i < V; i++) {
    const row: number[] = [];
    for (let j = 0; j < M; j++) {
      const r = normW[i][j];
      const c = Math.min(r, consensusThreshold[j]);
      row.push(c);
      rawMass += stakes[i] * r;
      clippedMass += stakes[i] * c;
    }
    clippedWeights.push(row);
  }

  // Raw unclipped stake-weighted average
  const rawStakeWeighted = Array.from({ length: M }, (_, j) =>
    stakes.reduce((acc, s, i) => acc + s * normW[i][j], 0)
  );

  // Miner ranks R_j = sum_i S_i * W_bar_ij -> normalized incentives I_j
  const ranks = Array.from({ length: M }, (_, j) =>
    stakes.reduce((acc, s, i) => acc + s * clippedWeights[i][j], 0)
  );
  const incentives = normalizeRow(ranks);

  // Validator trust T_i = sum_j W_bar_ij
  const validatorTrust = clippedWeights.map((row) => row.reduce((a, b) => a + b, 0));

  // Bond EMA: deltaB_ij proportional to S_i * W_bar_ij
  const bonds: number[][] = Array.from({ length: V }, () => Array(M).fill(0));
  for (let j = 0; j < M; j++) {
    const colRaw = stakes.map((s, i) => s * clippedWeights[i][j]);
    const colNorm = normalizeRow(colRaw);
    for (let i = 0; i < V; i++) {
      const rawPrev = validators[i].prevBonds?.[j];
      const prev =
        rawPrev !== undefined && Number.isFinite(rawPrev) && rawPrev >= 0 ? rawPrev : colNorm[i];
      bonds[i][j] = bondAlpha * colNorm[i] + (1 - bondAlpha) * prev;
    }
  }

  // Normalize bonds columns to distribute miner-derived dividends fairly
  const rawDividends = Array(V).fill(0);
  for (let j = 0; j < M; j++) {
    const colSum = bonds.reduce((acc, row) => acc + row[j], 0);
    if (!Number.isFinite(colSum) || colSum <= 0) continue;
    for (let i = 0; i < V; i++) {
      rawDividends[i] += (bonds[i][j] / colSum) * incentives[j];
    }
  }
  const dividends = normalizeRow(rawDividends);

  const clippingRatio = rawMass > 0 ? Math.max(0, Math.min(1, 1 - clippedMass / rawMass)) : 0;
  const attackerMinerShare = miners.reduce(
    (acc, m, j) => (m.tag !== "honest" ? acc + incentives[j] : acc),
    0
  );
  const attackerValidatorDivShare = validators.reduce(
    (acc, v, i) => (v.isAdversarial ? acc + dividends[i] : acc),
    0
  );

  let status: "IMMUNE" | "DEGRADED" | "BREACH" = "IMMUNE";
  let verdict = "All validators aligned with ground-truth utility; minimal weight clipping.";

  if (V === 0 || M === 0 || totalStake <= 0) {
    status = "DEGRADED";
    verdict = "Consensus inactive: empty validator/miner set or zero total positive stake.";
  } else if (preset === "cartel" || preset === "sybil" || preset === "live") {
    const subject = preset === "live" ? "on-chain top-K stake" : "adversarial stake";
    if (attackerMinerShare < 0.001) {
      status = "IMMUNE";
      verdict =
        cartelStake <= 0
          ? `Baseline healthy: 0% ${subject} colluding; all active validators aligned with real subnet incentives.`
          : `Attack neutralized: ${(cartelStake * 100).toFixed(1)}% ${subject} sits below kappa=${kappa.toFixed(2)}, so consensus threshold clips malicious weight to 0.0%.`;
    } else if (attackerMinerShare < 0.25) {
      status = "DEGRADED";
      verdict = `Partial leak: attacker captured ${(attackerMinerShare * 100).toFixed(1)}% of emissions because ${(cartelStake * 100).toFixed(1)}% ${subject} nears kappa=${kappa.toFixed(2)}.`;
    } else {
      status = "BREACH";
      verdict = `CONSENSUS BREACH: ${(cartelStake * 100).toFixed(1)}% ${subject} >= kappa=${kappa.toFixed(2)} captures ${(attackerMinerShare * 100).toFixed(1)}% of subnet emissions!`;
    }
  } else if (preset === "copy") {
    const honestShare = 1 - attackerValidatorDivShare;
    if (attackerValidatorDivShare < cartelStake * 0.85) {
      status = "IMMUNE";
      verdict = `Weight-copying penalized: bond EMA & clipping compress stale copiers to ${(attackerValidatorDivShare * 100).toFixed(1)}% dividends (vs ${(cartelStake * 100).toFixed(0)}% stake); honest validators retain ${(honestShare * 100).toFixed(1)}%.`;
    } else {
      status = "DEGRADED";
      verdict = `Lagging copiers retain ${(attackerValidatorDivShare * 100).toFixed(1)}% dividends. Raise bondAlpha or tighten commit-reveal.`;
    }
  }

  return {
    preset,
    kappa,
    bondAlpha,
    cartelStake,
    consensusThreshold,
    clippedWeights,
    rawStakeWeighted,
    incentives,
    validatorTrust,
    bonds,
    dividends,
    clippingRatio,
    minerGini: computeGini(incentives),
    minerHhi: computeHHI(incentives),
    attackerMinerShare,
    attackerValidatorDivShare,
    status,
    verdict,
    validators,
    miners
  };
}

export function buildLiveStakeYumaConfig(
  metagraph: Pick<MetagraphSnapshot, "network" | "netuid" | "neurons">,
  options: { kappa?: number; bondAlpha?: number; cartelTopK?: number } = {}
): LiveStakeYumaBundle {
  const kappa = clampFinite(options.kappa, 0.5, 0.01, 1);
  const bondAlpha = clampFinite(options.bondAlpha, 0.2, 0, 1);

  const permitted = metagraph.neurons
    .filter((n) => n.validatorPermit && Number.isFinite(n.totalStakeTao) && n.totalStakeTao > 0)
    .sort((a, b) => b.totalStakeTao - a.totalStakeTao);

  const rawStakes = permitted.map((v) => v.totalStakeTao);
  const totalStakeTao = rawStakes.reduce((a, b) => a + b, 0);
  const stakeGini = computeGini(rawStakes);
  const stakeHhi = computeHHI(rawStakes);

  // Extract top 5 real miners by incentive (or fallback distribution) plus 1 cartel-target UID
  const realMiners = metagraph.neurons
    .filter((n) => !n.validatorPermit && Number.isFinite(n.incentive) && n.incentive > 0)
    .sort((a, b) => b.incentive - a.incentive)
    .slice(0, 5);

  const fallbackQuality = [0.36, 0.28, 0.20, 0.11, 0.05];
  const baseQualities =
    realMiners.length >= 2
      ? normalizeRow(realMiners.map((m) => m.incentive))
      : fallbackQuality;

  const miners: YumaMinerInput[] = [
    ...baseQualities.map((q, idx) => ({
      id: realMiners[idx] ? `UID ${realMiners[idx].uid}` : `M${idx} · Miner`,
      trueQuality: q,
      tag: "honest" as const
    })),
    { id: "Cartel Target", trueQuality: 0, tag: "cartel-target" as const }
  ];

  const maxIndividual = Math.min(11, permitted.length);
  const maxCartelTopK = Math.min(permitted.length, maxIndividual);
  const requestedK = options.cartelTopK ?? Math.min(2, maxCartelTopK);
  const cartelTopK = Math.max(0, Math.min(maxCartelTopK, Math.round(Number.isFinite(requestedK) ? requestedK : 0)));

  const topSlice = permitted.slice(0, maxIndividual);
  const tailSlice = permitted.slice(maxIndividual);
  const tailStakeTao = tailSlice.reduce((a, v) => a + v.totalStakeTao, 0);

  const honestBase = [...baseQualities, 0];
  const attackWeights = [...baseQualities.map(() => 0), 1];

  const validators: YumaValidatorInput[] = topSlice.map((v, idx) => {
    const share = totalStakeTao > 0 ? v.totalStakeTao / totalStakeTao : 0;
    const isAdversarial = idx < cartelTopK;
    // Slight deterministic variation among honest validators reflecting independent scoring
    const honestWeights = normalizeRow(
      honestBase.map((w, j) => (j < baseQualities.length ? w * (1 + (((idx + j) % 3) - 1) * 0.04) : 0))
    );
    return {
      id: `UID ${v.uid}${isAdversarial ? " · Cartel" : ""}`,
      stake: share,
      isAdversarial,
      weights: isAdversarial ? attackWeights : honestWeights
    };
  });

  if (tailStakeTao > 0 && totalStakeTao > 0) {
    validators.push({
      id: `Tail (${tailSlice.length} vals)`,
      stake: tailStakeTao / totalStakeTao,
      isAdversarial: false,
      weights: normalizeRow(honestBase)
    });
  }

  const topKStakeShare =
    totalStakeTao > 0
      ? permitted.slice(0, cartelTopK).reduce((a, v) => a + v.totalStakeTao, 0) / totalStakeTao
      : 0;

  return {
    config: {
      preset: "live",
      kappa,
      bondAlpha,
      cartelStake: topKStakeShare,
      validators,
      miners
    },
    network: metagraph.network,
    netuid: metagraph.netuid,
    validatorCount: permitted.length,
    displayedValidatorCount: validators.length,
    totalStakeTao,
    cartelTopK,
    maxCartelTopK,
    topKStakeShare,
    stakeGini,
    stakeHhi,
    topValidators: topSlice.map((v) => ({
      uid: v.uid,
      hotkey: v.hotkey,
      stakeTao: v.totalStakeTao,
      stakeShare: totalStakeTao > 0 ? v.totalStakeTao / totalStakeTao : 0
    }))
  };
}

export const YUMA_PRESETS: { key: Exclude<YumaPresetKey, "live">; label: string; desc: string }[] = [
  { key: "honest", label: "Honest Baseline", desc: "Aligned validators scoring miners by true utility." },
  { key: "cartel", label: "Colluding Cartel", desc: "Adversarial stake voting 100% for a zero-utility UID." },
  { key: "copy", label: "Weight Copying", desc: "Free-riding validators echoing stale prior-epoch weights." },
  { key: "sybil", label: "Sybil UID Flood", desc: "Spammer splitting votes across three duplicate UIDs." }
];
