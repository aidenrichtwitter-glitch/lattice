import type { Level, Side } from "./engine";

/** USD and oracle prices on Jupiter Perps are integers with 6 decimals. */
export const USD_DP = 1_000_000;
/** Slippage band the bot stamps onto priceSlippage. 50 bps. */
export const SLIPPAGE_BPS = 50;

export type WireSide = "Long" | "Short";

export type OpeningRequest = {
  instruction: "createIncreasePositionMarketRequest";
  side: WireSide;
  levelPrice: number;
  sizeUsdDelta: number;
  /** Token atoms. USDC is 6 decimals. Zero means size-only, collateral already posted. */
  collateralTokenDelta: number;
  collateralMint: "USDC";
  /** Absolute oracle bound, 6 decimals. Not bps. */
  priceSlippage: number;
  /** True: fail if oracle > priceSlippage. False: fail if priceSlippage > oracle. */
  slippageIsCeiling: boolean;
};

function atoms(usd: number): number {
  return Math.max(0, Math.round(usd * USD_DP));
}

function slippage(price: number, ceiling: boolean): number {
  const slip = SLIPPAGE_BPS / 10_000;
  const px = ceiling ? price * (1 + slip) : price * (1 - slip);
  return Math.max(0, Math.round(px * USD_DP));
}

function row(side: WireSide, level: Level, collateralUsd: number): OpeningRequest {
  const ceiling = side === "Long";
  return {
    instruction: "createIncreasePositionMarketRequest",
    side,
    levelPrice: level.price,
    sizeUsdDelta: atoms(level.notional),
    collateralTokenDelta: atoms(collateralUsd),
    collateralMint: "USDC",
    priceSlippage: slippage(level.price, ceiling),
    slippageIsCeiling: ceiling,
  };
}

/**
 * Opening book as Jupiter market requests.
 * Increase collateral is token atoms. The decrease that spawns later uses USD
 * for collateralUsdDelta — those units are not interchangeable.
 * Neutral is two sides. This desk nets them as one inventory, so a flip is
 * decrease-to-flat, then increase the other side. Never a signed size.
 */
export function openingRequests(levels: Level[], side: Side, margin: number): OpeningRequest[] {
  const orders = levels.filter((l) => l.side !== "flat" && l.notional > 0);
  const longs = side === "short" ? [] : orders.filter((l) => l.side === "buy");
  const shorts = side === "long" ? [] : orders.filter((l) => l.side === "sell");
  const longNotional = longs.reduce((s, l) => s + l.notional, 0);
  const shortNotional = shorts.reduce((s, l) => s + l.notional, 0);
  const gross = longNotional + shortNotional;
  const longMargin = side === "neutral" ? (gross > 0 ? (margin * longNotional) / gross : 0) : margin;
  const shortMargin = side === "neutral" ? Math.max(0, margin - longMargin) : margin;
  const out: OpeningRequest[] = [];
  longs.forEach((level, i) => out.push(row("Long", level, i === 0 ? longMargin : 0)));
  shorts.forEach((level, i) => out.push(row("Short", level, i === 0 ? shortMargin : 0)));
  return out;
}

export function fmtAtoms(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}
