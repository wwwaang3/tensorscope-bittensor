import type { DynamicSubnetInfo } from "./subtensor.js";
import { RAO_PER_TAO } from "./subtensor.js";

export interface AmmQuote {
  direction: "buy-alpha" | "sell-alpha";
  netuid: number;
  symbol: string;
  inputTao: number;
  inputRao: string;
  outputAmount: number;
  outputRao: string;
  spotPriceBeforeTao: number;
  spotPriceAfterTao: number;
  effectivePriceTao: number;
  priceImpactBps: number;
  taoReserveBefore: number;
  taoReserveAfter: number;
  alphaReserveBefore: number;
  alphaReserveAfter: number;
  kBefore: string;
  kAfter: string;
  invariantPreserved: boolean;
}

const MAX_TAO_INPUT = 1e18; // well above 21M total supply, blocks float->Infinity BigInt crashes
const NON_NEG_INT_RE = /^\d+$/;

function parseNonNegativeReserve(raw: string, label: string): bigint {
  if (typeof raw !== "string" || !NON_NEG_INT_RE.test(raw)) {
    throw new Error(`Invalid non-negative reserve string for ${label}: ${String(raw)}`);
  }
  return BigInt(raw);
}

function safeRatio(num: bigint, den: bigint): number {
  if (den <= 0n || num < 0n) return 0;
  const n = Number(num);
  const d = Number(den);
  if (Number.isFinite(n) && Number.isFinite(d) && d > 0) {
    return n / d;
  }
  // High-precision fallback for >2^1024 synthetic reserves
  const scale = 1_000_000_000_000n;
  const scaled = (num * scale) / den;
  const res = Number(scaled) / 1e12;
  return Number.isFinite(res) ? res : 0;
}

function sanitizeSpotPrice(val: number): number {
  return Number.isFinite(val) && val >= 0 ? val : 0;
}

export function taoToRao(tao: number): bigint {
  if (!Number.isFinite(tao) || tao <= 0 || tao > MAX_TAO_INPUT) return 0n;
  const scaled = Math.round(tao * 1e9);
  if (!Number.isFinite(scaled) || scaled <= 0) return 0n;
  return BigInt(scaled);
}

export function raoFloat(rao: bigint): number {
  const v = Number(rao) / 1e9;
  return Number.isFinite(v) ? v : 0;
}

/**
 * Constant-product dTAO pool quote: buying Alpha by depositing TAO.
 * dAlpha = alphaIn - ceil(k / (taoIn + dTao))
 * Ceiling division for newAlphaIn ensures k_after >= k_before (strict conservation favoring the pool).
 */
export function quoteTaoToAlpha(subnet: DynamicSubnetInfo, taoAmount: number): AmmQuote {
  const taoIn = parseNonNegativeReserve(subnet.taoInRao, "taoInRao");
  const alphaIn = parseNonNegativeReserve(subnet.alphaInRao, "alphaInRao");
  const dTao = taoToRao(taoAmount);
  const safeInput = dTao === 0n ? 0 : taoAmount;

  if (subnet.netuid === 0 || taoIn === 0n || alphaIn === 0n || dTao === 0n) {
    const isRoot = subnet.netuid === 0;
    const spot = isRoot ? 1 : taoIn > 0n && alphaIn > 0n ? safeRatio(taoIn, alphaIn) : sanitizeSpotPrice(subnet.spotPriceTao);
    const k = (taoIn * alphaIn).toString();
    return {
      direction: "buy-alpha",
      netuid: subnet.netuid,
      symbol: subnet.tokenSymbol,
      inputTao: safeInput,
      inputRao: dTao.toString(),
      outputAmount: isRoot ? raoFloat(dTao) : 0,
      outputRao: isRoot ? dTao.toString() : "0",
      spotPriceBeforeTao: spot,
      spotPriceAfterTao: spot,
      effectivePriceTao: spot,
      priceImpactBps: 0,
      taoReserveBefore: raoFloat(taoIn),
      taoReserveAfter: raoFloat(taoIn),
      alphaReserveBefore: raoFloat(alphaIn),
      alphaReserveAfter: raoFloat(alphaIn),
      kBefore: k,
      kAfter: k,
      invariantPreserved: true
    };
  }

  const kBefore = taoIn * alphaIn;
  const newTaoIn = taoIn + dTao;
  // Ceiling division for newAlphaIn so k_after = newTaoIn * newAlphaIn >= k_before
  const newAlphaIn = (kBefore + newTaoIn - 1n) / newTaoIn;
  const dAlpha = alphaIn - newAlphaIn;
  const kAfter = newTaoIn * newAlphaIn;

  const spotBefore = safeRatio(taoIn, alphaIn);
  const spotAfter = safeRatio(newTaoIn, newAlphaIn);
  const effPrice = dAlpha > 0n ? safeRatio(dTao, dAlpha) : spotBefore;
  const rawImpact = spotBefore > 0 ? ((effPrice - spotBefore) / spotBefore) * 10_000 : 0;
  const impactBps = Number.isFinite(rawImpact) ? Math.max(0, rawImpact) : 0;

  return {
    direction: "buy-alpha",
    netuid: subnet.netuid,
    symbol: subnet.tokenSymbol,
    inputTao: safeInput,
    inputRao: dTao.toString(),
    outputAmount: raoFloat(dAlpha),
    outputRao: dAlpha.toString(),
    spotPriceBeforeTao: spotBefore,
    spotPriceAfterTao: spotAfter,
    effectivePriceTao: effPrice,
    priceImpactBps: impactBps,
    taoReserveBefore: raoFloat(taoIn),
    taoReserveAfter: raoFloat(newTaoIn),
    alphaReserveBefore: raoFloat(alphaIn),
    alphaReserveAfter: raoFloat(newAlphaIn),
    kBefore: kBefore.toString(),
    kAfter: kAfter.toString(),
    invariantPreserved: kAfter >= kBefore && dAlpha >= 0n && newAlphaIn >= 1n
  };
}

/**
 * Constant-product dTAO pool quote: selling Alpha back into the pool for TAO.
 * dTao = taoIn - ceil(k / (alphaIn + dAlpha))
 */
export function quoteAlphaToTao(subnet: DynamicSubnetInfo, alphaAmount: number): AmmQuote {
  const taoIn = parseNonNegativeReserve(subnet.taoInRao, "taoInRao");
  const alphaIn = parseNonNegativeReserve(subnet.alphaInRao, "alphaInRao");
  const dAlpha = taoToRao(alphaAmount);
  const safeInput = dAlpha === 0n ? 0 : alphaAmount;

  if (subnet.netuid === 0 || taoIn === 0n || alphaIn === 0n || dAlpha === 0n) {
    const isRoot = subnet.netuid === 0;
    const spot = isRoot ? 1 : taoIn > 0n && alphaIn > 0n ? safeRatio(taoIn, alphaIn) : sanitizeSpotPrice(subnet.spotPriceTao);
    const k = (taoIn * alphaIn).toString();
    return {
      direction: "sell-alpha",
      netuid: subnet.netuid,
      symbol: subnet.tokenSymbol,
      inputTao: safeInput,
      inputRao: dAlpha.toString(),
      outputAmount: isRoot ? raoFloat(dAlpha) : 0,
      outputRao: isRoot ? dAlpha.toString() : "0",
      spotPriceBeforeTao: spot,
      spotPriceAfterTao: spot,
      effectivePriceTao: spot,
      priceImpactBps: 0,
      taoReserveBefore: raoFloat(taoIn),
      taoReserveAfter: raoFloat(taoIn),
      alphaReserveBefore: raoFloat(alphaIn),
      alphaReserveAfter: raoFloat(alphaIn),
      kBefore: k,
      kAfter: k,
      invariantPreserved: true
    };
  }

  const kBefore = taoIn * alphaIn;
  const newAlphaIn = alphaIn + dAlpha;
  const newTaoIn = (kBefore + newAlphaIn - 1n) / newAlphaIn;
  const dTao = taoIn - newTaoIn;
  const kAfter = newTaoIn * newAlphaIn;

  const spotBefore = safeRatio(taoIn, alphaIn);
  const spotAfter = safeRatio(newTaoIn, newAlphaIn);
  const effPrice = dAlpha > 0n ? safeRatio(dTao, dAlpha) : spotBefore;
  const rawImpact = spotBefore > 0 ? ((spotBefore - effPrice) / spotBefore) * 10_000 : 0;
  const impactBps = Number.isFinite(rawImpact) ? Math.max(0, Math.min(10_000, rawImpact)) : 0;

  return {
    direction: "sell-alpha",
    netuid: subnet.netuid,
    symbol: subnet.tokenSymbol,
    inputTao: safeInput,
    inputRao: dAlpha.toString(),
    outputAmount: raoFloat(dTao),
    outputRao: dTao.toString(),
    spotPriceBeforeTao: spotBefore,
    spotPriceAfterTao: spotAfter,
    effectivePriceTao: effPrice,
    priceImpactBps: impactBps,
    taoReserveBefore: raoFloat(taoIn),
    taoReserveAfter: raoFloat(newTaoIn),
    alphaReserveBefore: raoFloat(alphaIn),
    alphaReserveAfter: raoFloat(newAlphaIn),
    kBefore: kBefore.toString(),
    kAfter: kAfter.toString(),
    invariantPreserved: kAfter >= kBefore && dTao >= 0n && newTaoIn >= 1n
  };
}

export function formatTaoCompact(val: number): string {
  if (!Number.isFinite(val)) return "0";
  if (Math.abs(val) >= 1_000_000) return `${(val / 1_000_000).toFixed(2)}M`;
  if (Math.abs(val) >= 1_000) return `${(val / 1_000).toFixed(2)}K`;
  if (Math.abs(val) >= 1) return val.toFixed(2);
  if (Math.abs(val) >= 0.0001) return val.toFixed(5);
  return val.toFixed(7);
}

export { RAO_PER_TAO };
