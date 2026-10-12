import type { Candle } from "./engine";
import { clamp, roundPx, type Side, type SizeMode, type Spacing } from "./engine";
import { SOL_HOURLY_SNAPSHOT } from "./sol-hourly-snapshot";

export type DeskState = {
  side: Side;
  leverage: number;
  margin: number;
  mmr: number;
  feeBps: number;
  fundingBpsHour: number;
  stopEnabled: boolean;
  stop: number;
  stopHigh: number;
  levels: number;
  lower: number;
  upper: number;
  spacing: Spacing;
  sizeMode: SizeMode;
  skew: number;
  weights: number[];
  overrides: (number | null)[];
  lookback: number;
  /** Inclusive window, unix ms. Null until the tape arrives. */
  rangeFrom: number | null;
  rangeTo: number | null;
  /** Null follows the last close. */
  mark: number | null;
  rangeDirty: boolean;
  stopDirty: boolean;
};

export const SNAPSHOT = SOL_HOURLY_SNAPSHOT;

function extremes(candles: Candle[]) {
  let hi = -Infinity;
  let lo = Infinity;
  for (const c of candles) {
    if (c.h > hi) hi = c.h;
    if (c.l < lo) lo = c.l;
  }
  if (!Number.isFinite(hi) || !Number.isFinite(lo)) return { hi: 100, lo: 99 };
  return { hi, lo };
}

export function fitBounds(
  state: DeskState,
  candles: Candle[],
): Pick<DeskState, "lower" | "upper" | "stop" | "stopHigh" | "overrides"> {
  const { hi, lo } = extremes(candles);
  const pad = Math.max((hi - lo) * 0.04, hi * 0.002);
  const lower = roundPx(lo - pad);
  const upper = roundPx(Math.max(hi + pad, lower + 0.5));
  const wing = Math.max((upper - lower) * 0.12, upper * 0.004);
  return {
    lower,
    upper,
    stop: state.stopDirty ? state.stop : roundPx(lower - wing),
    stopHigh: state.stopDirty ? state.stopHigh : roundPx(upper + wing),
    overrides: state.overrides.map(() => null),
  };
}

function initial(): DeskState {
  const base: DeskState = {
    side: "neutral",
    leverage: 10,
    margin: 1000,
    mmr: 0.005,
    feeBps: 6,
    fundingBpsHour: 0.12,
    stopEnabled: true,
    stop: 0,
    stopHigh: 0,
    levels: 10,
    lower: 0,
    upper: 0,
    spacing: "arithmetic",
    sizeMode: "even",
    skew: 0,
    weights: [],
    overrides: [],
    lookback: 168,
    rangeFrom: null,
    rangeTo: null,
    mark: null,
    rangeDirty: false,
    stopDirty: false,
  };
  return { ...base, ...fitBounds(base, SNAPSHOT) };
}

export const INITIAL_DESK: DeskState = initial();

export function toInput(state: DeskState) {
  return {
    side: state.side,
    leverage: clamp(Math.round(state.leverage), 1, 1000),
    margin: clamp(state.margin, 1, 5_000_000),
    mmr: clamp(state.mmr, 0.00005, 0.2),
    feeBps: clamp(state.feeBps, 0, 50),
    fundingBpsHour: clamp(state.fundingBpsHour, 0, 5),
    stopEnabled: state.stopEnabled,
    stop: state.stop,
    stopHigh: state.stopHigh,
    levels: clamp(Math.round(state.levels), 2, 48),
    lower: state.lower,
    upper: state.upper,
    spacing: state.spacing,
    sizeMode: state.sizeMode,
    skew: clamp(state.skew, -1, 1),
    weights: state.weights,
    overrides: state.overrides,
  };
}

function num(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

export function sanitize(raw: unknown): DeskState {
  const d = INITIAL_DESK;
  if (!raw || typeof raw !== "object") return d;
  const o = raw as Partial<DeskState>;
  const side: Side = o.side === "long" || o.side === "short" || o.side === "neutral" ? o.side : d.side;
  const spacing: Spacing = o.spacing === "geometric" ? "geometric" : "arithmetic";
  const sizeMode: SizeMode =
    o.sizeMode === "custom" || o.sizeMode === "skew" || o.sizeMode === "even" ? o.sizeMode : "even";
  const weights = Array.isArray(o.weights) ? o.weights.map((w) => num(w, 0)).slice(0, 48) : [];
  const overrides = Array.isArray(o.overrides)
    ? o.overrides.slice(0, 48).map((v) => (typeof v === "number" && Number.isFinite(v) ? v : null))
    : [];
  return {
    side,
    leverage: clamp(Math.round(num(o.leverage, d.leverage)), 1, 1000),
    margin: clamp(num(o.margin, d.margin), 1, 5_000_000),
    mmr: clamp(num(o.mmr, d.mmr), 0.00005, 0.2),
    feeBps: clamp(num(o.feeBps, d.feeBps), 0, 50),
    fundingBpsHour: clamp(num(o.fundingBpsHour, d.fundingBpsHour), 0, 5),
    stopEnabled: typeof o.stopEnabled === "boolean" ? o.stopEnabled : true,
    stop: num(o.stop, d.stop),
    stopHigh: num(o.stopHigh, d.stopHigh),
    levels: clamp(Math.round(num(o.levels, d.levels)), 2, 48),
    lower: num(o.lower, d.lower),
    upper: num(o.upper, d.upper),
    spacing,
    sizeMode,
    skew: clamp(num(o.skew, 0), -1, 1),
    weights,
    overrides,
    lookback: clamp(Math.round(num(o.lookback, d.lookback)), 24, 24 * 90),
    rangeFrom: typeof o.rangeFrom === "number" && Number.isFinite(o.rangeFrom) ? o.rangeFrom : null,
    rangeTo: typeof o.rangeTo === "number" && Number.isFinite(o.rangeTo) ? o.rangeTo : null,
    mark: typeof o.mark === "number" && Number.isFinite(o.mark) ? o.mark : null,
    rangeDirty: Boolean(o.rangeDirty),
    stopDirty: Boolean(o.stopDirty),
  };
}

const KEY = "lattice-desk-v2";

export function loadDesk(): DeskState {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return INITIAL_DESK;
    return sanitize(JSON.parse(raw));
  } catch {
    return INITIAL_DESK;
  }
}

export function saveDesk(state: DeskState) {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch {
    /* ignore quota */
  }
}
