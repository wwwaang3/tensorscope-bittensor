import { ScaleReader, encodeU16LE } from "./scale.js";
import { encodeSS58 } from "./ss58.js";

export type BittensorNetwork = "finney" | "testnet";

export const RPC_ENDPOINTS: Record<BittensorNetwork, string> = {
  finney: "https://entrypoint-finney.opentensor.ai:443/",
  testnet: "https://test.finney.opentensor.ai:443/"
};

export const ARCHIVE_ENDPOINT = "https://archive.chain.opentensor.ai:443/";
export const RAO_PER_TAO = 1_000_000_000n;
export const U16_MAX = 65535;

export interface SubnetIdentityV3 {
  subnetName: string;
  githubRepo: string;
  subnetContact: string;
  subnetUrl: string;
  discord: string;
  description: string;
  logoUrl: string;
  additional: string;
}

export interface DynamicSubnetInfo {
  netuid: number;
  ownerHotkey: string;
  ownerColdkey: string;
  subnetName: string;
  displayName: string;
  tokenSymbol: string;
  tempo: number;
  lastStep: string;
  blocksSinceLastStep: number;
  emissionRao: string;
  alphaInRao: string;
  alphaOutRao: string;
  taoInRao: string;
  alphaOutEmissionRao: string;
  alphaInEmissionRao: string;
  taoInEmissionRao: string;
  pendingAlphaEmissionRao: string;
  pendingRootEmissionRao: string;
  subnetVolumeRao: string;
  networkRegisteredAt: number;
  subnetIdentity: SubnetIdentityV3 | null;
  movingPriceRaw: string;
  movingPrice: number;
  alphaInTao: number;
  alphaOutTao: number;
  taoInTao: number;
  spotPriceTao: number;
  emissionSharePct: number;
  marketCapTao: number;
}

export interface AxonInfo {
  block: string;
  version: number;
  ipRaw: string;
  ip: string;
  port: number;
  ipType: number;
  protocol: number;
  placeholder1: number;
  placeholder2: number;
  isPublic: boolean;
}

export interface PrometheusInfo {
  block: string;
  version: number;
  ipRaw: string;
  ip: string;
  port: number;
  ipType: number;
}

export interface NeuronLite {
  uid: number;
  netuid: number;
  hotkey: string;
  coldkey: string;
  active: boolean;
  axonInfo: AxonInfo;
  prometheusInfo: PrometheusInfo;
  stakeCount: number;
  totalStakeRao: string;
  totalStakeTao: number;
  rank: number;
  emissionRao: string;
  emissionTao: number;
  incentive: number;
  consensus: number;
  trust: number;
  validatorTrust: number;
  dividends: number;
  lastUpdate: number;
  validatorPermit: boolean;
  pruningScore: number;
}

export interface DecodeParity {
  hexLength: number;
  bytesTotal: number;
  bytesDecoded: number;
  trailingBytes: number;
  exact: boolean;
  wrapper: "Vec<Option<DynamicInfo>>" | "Vec<DynamicInfo>" | "Vec<NeuronInfoLite>";
}

export function raoToTao(rao: bigint | string): number {
  const b = typeof rao === "string" ? BigInt(rao) : rao;
  return Number(b) / 1e9;
}

export function formatIP(ipRaw: bigint, ipType: number): { ip: string; isPublic: boolean } {
  if (ipRaw === 0n) return { ip: "0.0.0.0", isPublic: false };
  if (ipType === 4) {
    const o1 = Number((ipRaw >> 24n) & 0xffn);
    const o2 = Number((ipRaw >> 16n) & 0xffn);
    const o3 = Number((ipRaw >> 8n) & 0xffn);
    const o4 = Number(ipRaw & 0xffn);
    const isPrivate =
      o1 === 0 ||
      o1 === 10 ||
      o1 === 127 ||
      (o1 === 172 && o2 >= 16 && o2 <= 31) ||
      (o1 === 192 && o2 === 168);
    return { ip: `${o1}.${o2}.${o3}.${o4}`, isPublic: !isPrivate };
  }
  if (ipType === 6) {
    const groups: string[] = [];
    for (let i = 7; i >= 0; i--) {
      groups.push(((ipRaw >> BigInt(i * 16)) & 0xffffn).toString(16));
    }
    return { ip: groups.join(":"), isPublic: ipRaw !== 1n };
  }
  return { ip: ipRaw.toString(16), isPublic: false };
}

function readSubnetIdentityV3(r: ScaleReader): SubnetIdentityV3 {
  return {
    subnetName: r.readString(),
    githubRepo: r.readString(),
    subnetContact: r.readString(),
    subnetUrl: r.readString(),
    discord: r.readString(),
    description: r.readString(),
    logoUrl: r.readString(),
    additional: r.readString()
  };
}

function readOneDynamicInfo(r: ScaleReader): DynamicSubnetInfo {
  const netuid = r.readCompactNumber();
  const ownerHotkey = encodeSS58(r.readFixedBytes(32), 42);
  const ownerColdkey = encodeSS58(r.readFixedBytes(32), 42);
  const subnetName = r.readCompactU8VecString();
  const tokenSymbol = r.readCompactU8VecString();
  const tempo = r.readCompactNumber();
  const lastStep = r.readCompact();
  const blocksSinceLastStep = r.readCompactNumber();
  const emission = r.readCompact();
  const alphaIn = r.readCompact();
  const alphaOut = r.readCompact();
  const taoIn = r.readCompact();
  const alphaOutEmission = r.readCompact();
  const alphaInEmission = r.readCompact();
  const taoInEmission = r.readCompact();
  const pendingAlphaEmission = r.readCompact();
  const pendingRootEmission = r.readCompact();
  const subnetVolume = r.readCompact();
  const networkRegisteredAt = r.readCompactNumber();
  const subnetIdentity = r.readOption(readSubnetIdentityV3);
  const moving = r.readI96F32();

  const alphaInTao = raoToTao(alphaIn);
  const alphaOutTao = raoToTao(alphaOut);
  const taoInTao = raoToTao(taoIn);
  const spotPriceTao = netuid === 0 ? 1 : alphaInTao > 0 ? taoInTao / alphaInTao : 0;
  const displayName = subnetIdentity?.subnetName?.trim() || subnetName.trim() || `Subnet ${netuid}`;

  return {
    netuid,
    ownerHotkey,
    ownerColdkey,
    subnetName,
    displayName,
    tokenSymbol: tokenSymbol.trim() || (netuid === 0 ? "τ" : `SN${netuid}`),
    tempo,
    lastStep: lastStep.toString(),
    blocksSinceLastStep,
    emissionRao: emission.toString(),
    alphaInRao: alphaIn.toString(),
    alphaOutRao: alphaOut.toString(),
    taoInRao: taoIn.toString(),
    alphaOutEmissionRao: alphaOutEmission.toString(),
    alphaInEmissionRao: alphaInEmission.toString(),
    taoInEmissionRao: taoInEmission.toString(),
    pendingAlphaEmissionRao: pendingAlphaEmission.toString(),
    pendingRootEmissionRao: pendingRootEmission.toString(),
    subnetVolumeRao: subnetVolume.toString(),
    networkRegisteredAt,
    subnetIdentity,
    movingPriceRaw: moving.raw.toString(),
    movingPrice: moving.value,
    alphaInTao,
    alphaOutTao,
    taoInTao,
    spotPriceTao,
    emissionSharePct: 0,
    marketCapTao: (alphaInTao + alphaOutTao) * spotPriceTao
  };
}

function finalizeEmissionShares(subnets: DynamicSubnetInfo[]): DynamicSubnetInfo[] {
  const priceSum = subnets
    .filter((s) => s.netuid !== 0 && Number.isFinite(s.spotPriceTao) && s.spotPriceTao > 0)
    .reduce((acc, s) => acc + s.spotPriceTao, 0);
  if (priceSum > 0) {
    for (const s of subnets) {
      s.emissionSharePct = s.netuid === 0 ? 0 : (s.spotPriceTao / priceSum) * 100;
    }
  }
  return subnets.sort((a, b) => a.netuid - b.netuid);
}

export function decodeDynamicInfoVec(hex: string): {
  subnets: DynamicSubnetInfo[];
  parity: DecodeParity;
} {
  // Attempt Vec<Option<DynamicInfo>> first (standard opentensor/subtensor return signature),
  // falling back only if the exact wire format is Vec<DynamicInfo> with zero trailing bytes.
  const cleanHex = hex.startsWith("0x") ? hex : `0x${hex}`;
  let firstErr: unknown = null;

  try {
    const r = new ScaleReader(cleanHex);
    const items = r.readVec((rd) => rd.readOption(readOneDynamicInfo));
    r.assertConsumed();
    const subnets = finalizeEmissionShares(
      items.filter((x): x is DynamicSubnetInfo => x !== null)
    );
    return {
      subnets,
      parity: {
        hexLength: cleanHex.length,
        bytesTotal: r.bytes.length,
        bytesDecoded: r.offset,
        trailingBytes: r.remaining,
        exact: r.offset === r.bytes.length,
        wrapper: "Vec<Option<DynamicInfo>>"
      }
    };
  } catch (err) {
    firstErr = err;
  }

  try {
    const r = new ScaleReader(cleanHex);
    const items = r.readVec(readOneDynamicInfo);
    r.assertConsumed();
    return {
      subnets: finalizeEmissionShares(items),
      parity: {
        hexLength: cleanHex.length,
        bytesTotal: r.bytes.length,
        bytesDecoded: r.offset,
        trailingBytes: r.remaining,
        exact: r.offset === r.bytes.length,
        wrapper: "Vec<DynamicInfo>"
      }
    };
  } catch (secondErr) {
    throw new Error(
      `Failed to decode get_all_dynamic_info as Vec<Option<DynamicInfo>> (${String(firstErr)}) or Vec<DynamicInfo> (${String(secondErr)})`
    );
  }
}

export function decodeNeuronsLiteVec(hex: string): {
  neurons: NeuronLite[];
  parity: DecodeParity;
} {
  const cleanHex = hex.startsWith("0x") ? hex : `0x${hex}`;
  const r = new ScaleReader(cleanHex);
  const neurons = r.readVec((rd): NeuronLite => {
    const hotkey = encodeSS58(rd.readFixedBytes(32), 42);
    const coldkey = encodeSS58(rd.readFixedBytes(32), 42);
    const uid = rd.readCompactNumber();
    const netuid = rd.readCompactNumber();
    const active = rd.readBool();

    const axBlock = rd.readU64();
    const axVersion = rd.readU32();
    const axIpRaw = rd.readU128();
    const axPort = rd.readU16();
    const axIpType = rd.readU8();
    const axProto = rd.readU8();
    const axP1 = rd.readU8();
    const axP2 = rd.readU8();
    const axFmt = formatIP(axIpRaw, axIpType);

    const prBlock = rd.readU64();
    const prVersion = rd.readU32();
    const prIpRaw = rd.readU128();
    const prPort = rd.readU16();
    const prIpType = rd.readU8();
    const prFmt = formatIP(prIpRaw, prIpType);

    const stakeVecLen = rd.readCompactNumber();
    let totalStake = 0n;
    for (let i = 0; i < stakeVecLen; i++) {
      rd.readFixedBytes(32); // nominator coldkey
      totalStake += rd.readCompact();
    }

    const rank = rd.readCompactNumber();
    const emission = rd.readCompact();
    const incentive = rd.readCompactNumber();
    const consensus = rd.readCompactNumber();
    const trust = rd.readCompactNumber();
    const validatorTrust = rd.readCompactNumber();
    const dividends = rd.readCompactNumber();
    const lastUpdate = rd.readCompactNumber();
    const validatorPermit = rd.readBool();
    const pruningScore = rd.readCompactNumber();

    return {
      uid,
      netuid,
      hotkey,
      coldkey,
      active,
      axonInfo: {
        block: axBlock.toString(),
        version: axVersion,
        ipRaw: axIpRaw.toString(),
        ip: axFmt.ip,
        port: axPort,
        ipType: axIpType,
        protocol: axProto,
        placeholder1: axP1,
        placeholder2: axP2,
        isPublic: axFmt.isPublic && axPort > 0
      },
      prometheusInfo: {
        block: prBlock.toString(),
        version: prVersion,
        ipRaw: prIpRaw.toString(),
        ip: prFmt.ip,
        port: prPort,
        ipType: prIpType
      },
      stakeCount: stakeVecLen,
      totalStakeRao: totalStake.toString(),
      totalStakeTao: raoToTao(totalStake),
      rank,
      emissionRao: emission.toString(),
      emissionTao: raoToTao(emission),
      incentive: incentive / U16_MAX,
      consensus: consensus / U16_MAX,
      trust: trust / U16_MAX,
      validatorTrust: validatorTrust / U16_MAX,
      dividends: dividends / U16_MAX,
      lastUpdate,
      validatorPermit,
      pruningScore
    };
  });
  r.assertConsumed();
  return {
    neurons,
    parity: {
      hexLength: cleanHex.length,
      bytesTotal: r.bytes.length,
      bytesDecoded: r.offset,
      trailingBytes: r.remaining,
      exact: r.offset === r.bytes.length,
      wrapper: "Vec<NeuronInfoLite>"
    }
  };
}

export async function rpcCall<T = unknown>(
  endpoint: string,
  method: string,
  params: unknown[] = [],
  timeoutMs = 20000,
  retries = 2
): Promise<{ result: T; latencyMs: number }> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const t0 = performance.now();
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: 1, jsonrpc: "2.0", method, params }),
        signal: controller.signal
      });
      if (!res.ok) {
        throw new Error(`RPC HTTP ${res.status} from ${endpoint}`);
      }
      const json = (await res.json()) as { result?: T; error?: { message: string; code: number } };
      if (json.error) {
        throw new Error(`RPC error ${json.error.code}: ${json.error.message}`);
      }
      return { result: json.result as T, latencyMs: Math.round(performance.now() - t0) };
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
      }
    } finally {
      clearTimeout(timer);
    }
  }
  throw lastErr;
}

export interface ChainSnapshot {
  network: BittensorNetwork;
  endpoint: string;
  fetchedAt: string;
  blockNumber: number;
  specVersion: number;
  implName: string;
  latencyMs: number;
  subnets: DynamicSubnetInfo[];
  parity: DecodeParity;
  rawHexPreview: string;
}

export async function fetchAllDynamicInfo(network: BittensorNetwork = "finney"): Promise<ChainSnapshot> {
  const endpoint = RPC_ENDPOINTS[network];
  const [headerRes, verRes, dynRes] = await Promise.all([
    rpcCall<{ number: string }>(endpoint, "chain_getHeader", []),
    rpcCall<{ specVersion: number; implName: string }>(endpoint, "state_getRuntimeVersion", []),
    rpcCall<string>(endpoint, "state_call", ["SubnetInfoRuntimeApi_get_all_dynamic_info", "0x"])
  ]);
  const blockNumber = parseInt(headerRes.result.number, 16);
  const decoded = decodeDynamicInfoVec(dynRes.result);
  return {
    network,
    endpoint,
    fetchedAt: new Date().toISOString(),
    blockNumber,
    specVersion: verRes.result.specVersion,
    implName: verRes.result.implName,
    latencyMs: Math.max(headerRes.latencyMs, verRes.latencyMs, dynRes.latencyMs),
    subnets: decoded.subnets,
    parity: decoded.parity,
    rawHexPreview: dynRes.result.slice(0, 128)
  };
}

export interface MetagraphSnapshot {
  network: BittensorNetwork;
  netuid: number;
  fetchedAt: string;
  latencyMs: number;
  neurons: NeuronLite[];
  parity: DecodeParity;
  rawHexPreview: string;
  metrics: {
    totalNeurons: number;
    activeNeurons: number;
    validatorPermits: number;
    publicAxons: number;
    healthyAxonPct: number;
    emissionGini: number;
    emissionHhi: number;
    totalStakeTao: number;
  };
}

export function computeGini(values: number[]): number {
  const clean = values.filter((v) => v >= 0 && Number.isFinite(v)).sort((a, b) => a - b);
  const n = clean.length;
  if (n === 0) return 0;
  const sum = clean.reduce((a, b) => a + b, 0);
  if (sum === 0) return 0;
  let weighted = 0;
  for (let i = 0; i < n; i++) {
    weighted += (i + 1) * clean[i];
  }
  return (2 * weighted) / (n * sum) - (n + 1) / n;
}

export function computeHHI(values: number[]): number {
  const sum = values.reduce((a, b) => a + Math.max(0, b), 0);
  if (sum === 0) return 0;
  let hhi = 0;
  for (const v of values) {
    const share = Math.max(0, v) / sum;
    hhi += share * share;
  }
  return hhi;
}

export async function fetchNeuronsLite(
  netuid: number,
  network: BittensorNetwork = "finney"
): Promise<MetagraphSnapshot> {
  const endpoint = RPC_ENDPOINTS[network];
  const param = encodeU16LE(netuid);
  const res = await rpcCall<string>(endpoint, "state_call", [
    "NeuronInfoRuntimeApi_get_neurons_lite",
    param
  ]);
  const decoded = decodeNeuronsLiteVec(res.result);
  const ns = decoded.neurons;
  const activeNeurons = ns.filter((n) => n.active).length;
  const validatorPermits = ns.filter((n) => n.validatorPermit).length;
  const publicAxons = ns.filter((n) => n.axonInfo.isPublic).length;
  const minerEmissions = ns.filter((n) => !n.validatorPermit).map((n) => n.incentive);
  const totalStakeTao = ns.reduce((acc, n) => acc + n.totalStakeTao, 0);

  return {
    network,
    netuid,
    fetchedAt: new Date().toISOString(),
    latencyMs: res.latencyMs,
    neurons: ns,
    parity: decoded.parity,
    rawHexPreview: res.result.slice(0, 128),
    metrics: {
      totalNeurons: ns.length,
      activeNeurons,
      validatorPermits,
      publicAxons,
      healthyAxonPct: ns.length > 0 ? (publicAxons / ns.length) * 100 : 0,
      emissionGini: computeGini(minerEmissions),
      emissionHhi: computeHHI(minerEmissions),
      totalStakeTao
    }
  };
}
