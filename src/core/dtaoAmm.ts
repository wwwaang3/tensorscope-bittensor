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

export function taoToRao(tao: number): bigint {
  if (!Number.isFinite(tao) || tao <= 0) return 0n;
  // Use 9 decimal places exact scaling
  return BigInt(Math.round(tao * 1e9));
}

export function raoFloat(rao: bigint): number {
  return Number(rao) / 1e9;
}

/**
 * Constant-product dTAO pool quote: buying Alpha by depositing TAO.
 * dAlpha = alphaIn - floor(k / (taoIn + dTao))
 * Floor division ensures k_after >= k_before (strict conservation).
 */
export function quoteTaoToAlpha(subnet: DynamicSubnetInfo, taoAmount: number): AmmQuote {
  const taoIn = BigInt(subnet.taoInRao);
  const alphaIn = BigInt(subnet.alphaInRao);
  const dTao = taoToRao(taoAmount);

  if (subnet.netuid === 0 || taoIn === 0n || alphaIn === 0n || dTao === 0n) {
    return {
      direction: "buy-alpha",
      netuid: subnet.netuid,
      symbol: subnet.tokenSymbol,
      inputTao: taoAmount,
      inputRao: dTao.toString(),
      outputAmount: subnet.netuid === 0 ? taoAmount : 0,
      outputRao: subnet.netuid === 0 ? dTao.toString() : "0",
      spotPriceBeforeTao: subnet.spotPriceTao,
      spotPriceAfterTao: subnet.spotPriceTao,
      effectivePriceTao: subnet.spotPriceTao,
      priceImpactBps: 0,
      taoReserveBefore: raoFloat(taoIn),
      taoReserveAfter: raoFloat(taoIn + dTao),
      alphaReserveBefore: raoFloat(alphaIn),
      alphaReserveAfter: raoFloat(alphaIn),
      kBefore: (taoIn * alphaIn).toString(),
      kAfter: (taoIn * alphaIn).toString(),
      invariantPreserved: true
    };
  }

  const kBefore = taoIn * alphaIn;
  const newTaoIn = taoIn + dTao;
  // Ceiling division for newAlphaIn so k_after = newTaoIn * newAlphaIn >= k_before
  const newAlphaIn = (kBefore + newTaoIn - 1n) / newTaoIn;
  const dAlpha = alphaIn - newAlphaIn;
  const kAfter = newTaoIn * newAlphaIn;

  const spotBefore = Number(taoIn) / Number(alphaIn);
  const spotAfter = Number(newTaoIn) / Number(newAlphaIn);
  const effPrice = dAlpha > 0n ? Number(dTao) / Number(dAlpha) : spotBefore;
  const impactBps = spotBefore > 0 ? Math.max(0, ((effPrice - spotBefore) / spotBefore) * 10_000) : 0;

  return {
    direction: "buy-alpha",
    netuid: subnet.netuid,
    symbol: subnet.tokenSymbol,
    inputTao: taoAmount,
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
    invariantPreserved: kAfter >= kBefore
  };
}

/**
 * Constant-product dTAO pool quote: selling Alpha back into the pool for TAO.
 * dTao = taoIn - ceil(k / (alphaIn + dAlpha))
 */
export function quoteAlphaToTao(subnet: DynamicSubnetInfo, alphaAmount: number): AmmQuote {
  const taoIn = BigInt(subnet.taoInRao);
  const alphaIn = BigInt(subnet.alphaInRao);
  const dAlpha = taoToRao(alphaAmount);

  if (subnet.netuid === 0 || taoIn === 0n || alphaIn === 0n || dAlpha === 0n) {
    return {
      direction: "sell-alpha",
      netuid: subnet.netuid,
      symbol: subnet.tokenSymbol,
      inputTao: alphaAmount,
      inputRao: dAlpha.toString(),
      outputAmount: subnet.netuid === 0 ? alphaAmount : 0,
      outputRao: subnet.netuid === 0 ? dAlpha.toString() : "0",
      spotPriceBeforeTao: subnet.spotPriceTao,
      spotPriceAfterTao: subnet.spotPriceTao,
      effectivePriceTao: subnet.spotPriceTao,
      priceImpactBps: 0,
      taoReserveBefore: raoFloat(taoIn),
      taoReserveAfter: raoFloat(taoIn),
      alphaReserveBefore: raoFloat(alphaIn),
      alphaReserveAfter: raoFloat(alphaIn + dAlpha),
      kBefore: (taoIn * alphaIn).toString(),
      kAfter: (taoIn * alphaIn).toString(),
      invariantPreserved: true
    };
  }

  const kBefore = taoIn * alphaIn;
  const newAlphaIn = alphaIn + dAlpha;
  const newTaoIn = (kBefore + newAlphaIn - 1n) / newAlphaIn;
  const dTao = taoIn - newTaoIn;
  const kAfter = newTaoIn * newAlphaIn;

  const spotBefore = Number(taoIn) / Number(alphaIn);
  const spotAfter = Number(newTaoIn) / Number(newAlphaIn);
  const effPrice = dAlpha > 0n ? Number(dTao) / Number(dAlpha) : spotBefore;
  const impactBps = spotBefore > 0 ? Math.max(0, ((spotBefore - effPrice) / spotBefore) * 10_000) : 0;

  return {
    direction: "sell-alpha",
    netuid: subnet.netuid,
    symbol: subnet.tokenSymbol,
    inputTao: alphaAmount,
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
    invariantPreserved: kAfter >= kBefore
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
