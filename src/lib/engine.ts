export type Candle = {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number;
};

export type Side = "long" | "short" | "neutral";
export type Spacing = "arithmetic" | "geometric";
export type SizeMode = "even" | "skew" | "custom";

export type DeskInput = {
  side: Side;
  leverage: number;
  margin: number;
  /** Maintenance margin as a fraction of notional (0.005 = 0.50%). */
  mmr: number;
  feeBps: number;
  /** Positive means longs pay shorts, per hour, in bps of notional. */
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
};

export type Level = {
  index: number;
  price: number;
  weight: number;
  notional: number;
  qty: number;
  side: "buy" | "sell" | "flat";
};

export type Book = { qty: number; notional: number; avg: number };

export type SimResult = {
  pnl: number;
  roi: number;
  fees: number;
  funding: number;
  fills: number;
  maxDd: number;
  liquidated: boolean;
  stopped: boolean;
  endEquity: number;
  endQty: number;
  equity: number[];
};

export type Quote = {
  mark: number;
  prices: number[];
  levels: Level[];
  grossNotional: number;
  sizeSol: number;
  step: number;
  stepIsPercent: boolean;
  longBook: Book | null;
  shortBook: Book | null;
  liqLong: number | null;
  liqShort: number | null;
  liqLongReason: string | null;
  liqShortReason: string | null;
  effLong: number | null;
  effShort: number | null;
  maxLoss: number | null;
  stopPct: number | null;
  sim: SimResult;
};

export type Ranked = {
  side: Side;
  leverage: number;
  levels: number;
  lower: number;
  upper: number;
  stop: number;
  stopHigh: number;
  spacing: Spacing;
  /** Open of the first hour. The grid is placed here, not at the close. */
  placeMark: number;
  pnl: number;
  roi: number;
  maxDd: number;
  fills: number;
  liquidated: boolean;
  stopped: boolean;
  score: number;
};

export type SetupDraft = {
  side: Side;
  leverage: number;
  levels: number;
  lower: number;
  upper: number;
  stop: number;
  stopHigh: number;
  spacing: Spacing;
  placeMark: number;
};

const EPS = 1e-8;

export function clamp(n: number, min: number, max: number): number {
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

export function roundPx(n: number): number {
  return Math.round(n * 100) / 100;
}

export function fmtPx(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const a = Math.abs(n);
  if (a >= 100) return n.toFixed(2);
  if (a >= 1) return n.toFixed(3);
  return n.toFixed(4);
}

export function fmtUsd(n: number | null | undefined, digits = 2): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const sign = n < 0 ? "-" : "";
  const a = Math.abs(n);
  return (
    sign +
    a.toLocaleString("en-US", {
      minimumFractionDigits: a >= 1000 ? 0 : digits,
      maximumFractionDigits: a >= 1000 ? 0 : digits,
    })
  );
}

export function fmtSol(n: number | null | undefined): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const a = Math.abs(n);
  const d = a >= 100 ? 2 : a >= 1 ? 3 : 4;
  return n.toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
}

export function fmtPct(n: number | null | undefined, digits = 1): string {
  if (n == null || !Number.isFinite(n)) return "—";
  const sign = n > 0 ? "+" : "";
  return sign + (n * 100).toFixed(digits) + "%";
}

export function levToPos(lev: number): number {
  const L = clamp(lev, 1, 1000);
  return Math.round((Math.log(L) / Math.log(1000)) * 1000);
}

export function posToLev(pos: number): number {
  const L = Math.exp((clamp(pos, 0, 1000) / 1000) * Math.log(1000));
  return clamp(Math.round(L), 1, 1000);
}

function resample(weights: number[], n: number): number[] {
  if (n <= 0) return [];
  if (weights.length === n) return weights.slice();
  if (weights.length === 0) return Array(n).fill(1);
  if (weights.length === 1) return Array(n).fill(weights[0] || 1);
  return Array.from({ length: n }, (_, i) => {
    const t = n === 1 ? 0 : i / (n - 1);
    const x = t * (weights.length - 1);
    const j = Math.min(weights.length - 2, Math.floor(x));
    const f = x - j;
    return weights[j] * (1 - f) + weights[j + 1] * f;
  });
}

export function gridPrices(input: DeskInput): { prices: number[]; lower: number; upper: number } {
  const n = clamp(Math.round(input.levels), 2, 48);
  let lower = input.lower;
  let upper = input.upper;
  if (!(upper > lower) || !Number.isFinite(lower) || !Number.isFinite(upper)) {
    const mid = Number.isFinite(lower) ? lower : Number.isFinite(upper) ? upper : 1;
    lower = mid * 0.97;
    upper = mid * 1.03;
  }
  if (input.spacing === "geometric") {
    lower = Math.max(lower, 0.01);
    if (!(upper > lower)) upper = lower * 1.01;
  }
  const auto = Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    return input.spacing === "geometric"
      ? lower * (upper / lower) ** t
      : lower + (upper - lower) * t;
  });
  const prices = auto.map((p, i) => {
    if (i === 0 || i === n - 1) return p;
    const o = input.overrides[i];
    if (o == null || !Number.isFinite(o)) return p;
    const lo = auto[i - 1] + 0.01;
    const hi = auto[i + 1] - 0.01;
    if (!(hi > lo)) return p;
    return clamp(o, lo, hi);
  });
  return { prices, lower: prices[0], upper: prices[prices.length - 1] };
}

function weightVector(input: DeskInput, n: number): number[] {
  if (input.sizeMode === "custom") {
    const w = resample(input.weights, n).map((x) => Math.max(0, Number.isFinite(x) ? x : 0));
    if (w.every((x) => x <= 0)) return Array(n).fill(1);
    return w;
  }
  if (input.sizeMode === "skew") {
    const skew = clamp(input.skew, -1, 1);
    return Array.from({ length: n }, (_, i) => {
      const t = i / (n - 1);
      return Math.exp(skew * 2.2 * (t - 0.5));
    });
  }
  return Array(n).fill(1);
}

function orderSide(price: number, mark: number, side: Side): "buy" | "sell" | "flat" {
  if (side === "long") return price < mark ? "buy" : "flat";
  if (side === "short") return price > mark ? "sell" : "flat";
  if (price < mark) return "buy";
  if (price > mark) return "sell";
  return "flat";
}

export function buildLevels(input: DeskInput, mark: number): Level[] {
  const { prices } = gridPrices(input);
  const n = prices.length;
  const weights = weightVector(input, n);
  const sum = weights.reduce((s, w) => s + w, 0) || 1;
  const gross = Math.max(0, input.margin) * clamp(input.leverage, 1, 1000);
  return prices.map((price, index) => {
    const weight = weights[index];
    const notional = (gross * weight) / sum;
    const qty = price > 0 ? notional / price : 0;
    return { index, price, weight, notional, qty, side: orderSide(price, mark, input.side) };
  });
}

export function bookOf(levels: Level[], side: "buy" | "sell"): Book | null {
  let qty = 0;
  let notional = 0;
  for (const level of levels) {
    if (level.side !== side || level.qty <= 0) continue;
    qty += level.qty;
    notional += level.notional;
  }
  if (qty <= EPS) return null;
  return { qty, notional, avg: notional / qty };
}

export function liqPrice(
  dir: "long" | "short",
  book: Book | null,
  collateral: number,
  mmr: number,
): { price: number | null; reason: string | null } {
  if (!book || book.qty <= EPS) return { price: null, reason: "No inventory on this side." };
  const mm = clamp(mmr, 0, 0.5);
  if (dir === "long") {
    if (collateral <= book.notional * mm) {
      return {
        price: null,
        reason: "Maintenance eats the whole margin on a full fill. Lower it, or lower leverage.",
      };
    }
    const price = (book.qty * book.avg - collateral) / (book.qty * (1 - mm));
    if (!Number.isFinite(price) || price <= 0 || price >= book.avg) {
      return { price: null, reason: "No liquidation inside this book." };
    }
    return { price, reason: null };
  }
  const price = (collateral + book.avg * book.qty) / (book.qty * (1 + mm));
  if (!Number.isFinite(price) || price <= book.avg) {
    return { price: null, reason: "No liquidation above this short." };
  }
  return { price, reason: null };
}

/** Leverage that puts a full adverse fill's liquidation at `target`. */
export function leverageForLiq(
  dir: "long" | "short",
  book: Book,
  gross: number,
  margin: number,
  mmr: number,
  target: number,
): number | null {
  const f = gross > EPS ? book.notional / gross : 0;
  if (f <= EPS || book.avg <= 0 || margin <= 0) return null;
  const mm = clamp(mmr, 0, 0.5);
  const avg = book.avg;
  let L: number;
  if (dir === "long") {
    const denom = avg - target * (1 - mm);
    if (denom <= EPS || target >= avg || target <= 0) return null;
    L = avg / (f * denom);
  } else {
    const denom = target * (1 + mm) - avg;
    if (denom <= EPS || target <= avg) return null;
    L = avg / (f * denom);
  }
  if (!Number.isFinite(L) || L <= 0) return null;
  return clamp(Math.round(L), 1, 1000);
}

export function lossAtStop(book: Book, stop: number, feeRate: number, dir: "long" | "short"): number {
  const qty = book.qty;
  const avg = book.avg;
  const px = dir === "long" ? (avg - stop) * qty : (stop - avg) * qty;
  const fees = qty * avg * feeRate + qty * Math.max(stop, 0) * feeRate;
  return px + fees;
}

export function stopForLoss(
  book: Book,
  maxLoss: number,
  feeRate: number,
  dir: "long" | "short",
): number | null {
  const qty = book.qty;
  const avg = book.avg;
  const fee = feeRate;
  if (qty <= EPS) return null;
  if (dir === "long") {
    const stop = (qty * avg * (1 + fee) - maxLoss) / (qty * (1 - fee));
    if (!Number.isFinite(stop) || stop <= 0 || stop >= avg) return null;
    return stop;
  }
  // (stop - avg)*qty + qty*avg*fee + qty*stop*fee = maxLoss
  // stop*qty*(1+fee) = maxLoss + qty*avg - qty*avg*fee
  const stop = (maxLoss + qty * avg * (1 - fee)) / (qty * (1 + fee));
  if (!Number.isFinite(stop) || stop <= avg) return null;
  return stop;
}

type Order = { idx: number; price: number; qty: number; side: "buy" | "sell" };

export function simulate(input: DeskInput, candles: Candle[], mark: number, trace = true): SimResult {
  const levels = buildLevels(input, mark);
  const prices = levels.map((l) => l.price);
  let orders: Order[] = levels
    .filter((l) => l.side !== "flat" && l.qty > EPS)
    .map((l) => ({ idx: l.index, price: l.price, qty: l.qty, side: l.side as "buy" | "sell" }));

  const feeRate = Math.max(0, input.feeBps) / 10_000;
  const fundRate = input.fundingBpsHour / 10_000;
  const mmr = clamp(input.mmr, 0, 0.5);
  const margin = Math.max(0, input.margin);

  let qty = 0;
  let avg = 0;
  let wallet = margin;
  let fees = 0;
  let funding = 0;
  let fills = 0;
  let peak = margin;
  let maxDd = 0;
  let liquidated = false;
  let stopped = false;
  const equity: number[] = [];

  function upnl(price: number): number {
    if (Math.abs(qty) <= EPS) return 0;
    return qty * (price - avg);
  }
  function equityAt(price: number): number {
    return wallet + upnl(price);
  }
  function maint(price: number): number {
    return Math.abs(qty) * price * mmr;
  }
  function markDd(price: number) {
    const eq = equityAt(price);
    if (eq > peak) peak = eq;
    if (peak > EPS) maxDd = Math.max(maxDd, (peak - eq) / peak);
  }
  function bust(price: number): boolean {
    if (Math.abs(qty) <= EPS) return false;
    return equityAt(price) <= maint(price) + 1e-6;
  }
  function liveLiq(): number | null {
    if (qty > EPS) {
      if (wallet <= qty * avg * mmr) return avg;
      const p = (qty * avg - wallet) / (qty * (1 - mmr));
      return Number.isFinite(p) && p > 0 ? p : null;
    }
    if (qty < -EPS) {
      const q = Math.abs(qty);
      const p = (wallet + avg * q) / (q * (1 + mmr));
      return Number.isFinite(p) && p > 0 ? p : null;
    }
    return null;
  }
  function liquidate(price: number) {
    liquidated = true;
    if (Math.abs(qty) > EPS) {
      wallet += qty * (price - avg);
      qty = 0;
      avg = 0;
    }
    wallet = 0;
    orders = [];
    markDd(price);
  }
  function flatten(price: number) {
    if (Math.abs(qty) <= EPS) {
      orders = [];
      return;
    }
    const side: "buy" | "sell" = qty > 0 ? "sell" : "buy";
    applyFill(side, Math.abs(qty), price);
    orders = [];
    markDd(price);
  }
  function applyFill(side: "buy" | "sell", fillQty: number, price: number) {
    const signed = side === "buy" ? fillQty : -fillQty;
    const fee = Math.abs(fillQty) * price * feeRate;
    wallet -= fee;
    fees += fee;
    fills += 1;
    if (Math.abs(qty) <= EPS || Math.sign(qty) === Math.sign(signed)) {
      const newQty = qty + signed;
      avg = (Math.abs(qty) * avg + Math.abs(signed) * price) / Math.abs(newQty);
      qty = newQty;
      return;
    }
    const closeQty = Math.min(Math.abs(qty), Math.abs(signed));
    wallet += Math.sign(qty) * closeQty * (price - avg);
    const remain = Math.abs(qty) - closeQty;
    const openQty = Math.abs(signed) - closeQty;
    if (remain > EPS) qty = Math.sign(qty) * remain;
    else if (openQty > EPS) {
      qty = Math.sign(signed) * openQty;
      avg = price;
    } else {
      qty = 0;
      avg = 0;
    }
  }
  function fillOrder(order: Order, price: number) {
    orders = orders.filter((o) => o !== order);
    applyFill(order.side, order.qty, price);
    const dir = order.side === "buy" ? 1 : -1;
    const j = order.idx + dir;
    if (j < 0 || j >= prices.length) return;
    if (orders.some((o) => o.idx === j)) return;
    const spawnSide: "buy" | "sell" = order.side === "buy" ? "sell" : "buy";
    const spawnPx = prices[j];
    if (!(spawnPx > 0) || Math.abs(spawnPx - price) < 0.005) return;
    orders.push({ idx: j, price: spawnPx, qty: order.qty, side: spawnSide });
  }

  function stopBetween(cursor: number, dest: number, down: boolean): number | null {
    if (!input.stopEnabled || liquidated) return null;
    if (down) {
      if (input.side === "short") return null;
      const s = input.stop;
      if (s < cursor && s >= dest) return s;
      return null;
    }
    if (input.side === "long") return null;
    const s = input.side === "neutral" ? input.stopHigh : input.stop;
    if (s > cursor && s <= dest) return s;
    return null;
  }
  function liqBetween(cursor: number, dest: number, down: boolean): number | null {
    const p = liveLiq();
    if (p == null || Math.abs(qty) <= EPS) return null;
    if (down && qty > 0 && p < cursor && p >= dest) return p;
    if (!down && qty < 0 && p > cursor && p <= dest) return p;
    return null;
  }

  function walk(from: number, to: number): "ok" | "liq" | "stop" {
    if (liquidated || stopped) return liquidated ? "liq" : "stop";
    let cursor = from;
    const down = to < from;
    for (let guard = 0; guard < 4000; guard++) {
      if (bust(cursor)) {
        liquidate(cursor);
        return "liq";
      }
      if ((down && cursor <= to + EPS) || (!down && cursor >= to - EPS)) {
        if (bust(to)) {
          liquidate(to);
          return "liq";
        }
        markDd(to);
        return "ok";
      }
      let nextPx: number | null = null;
      for (const o of orders) {
        if (down && o.side === "buy" && o.price < cursor - 1e-9 && o.price >= to - 1e-9) {
          if (nextPx == null || o.price > nextPx) nextPx = o.price;
        }
        if (!down && o.side === "sell" && o.price > cursor + 1e-9 && o.price <= to + 1e-9) {
          if (nextPx == null || o.price < nextPx) nextPx = o.price;
        }
      }
      const stopPx = stopBetween(cursor, to, down);
      const liqPx = liqBetween(cursor, to, down);
      type Ev = { price: number; kind: "order" | "stop" | "liq" };
      const evs: Ev[] = [];
      if (nextPx != null) evs.push({ price: nextPx, kind: "order" });
      if (stopPx != null) evs.push({ price: stopPx, kind: "stop" });
      if (liqPx != null) evs.push({ price: liqPx, kind: "liq" });
      if (!evs.length) {
        cursor = to;
        if (bust(cursor)) {
          liquidate(cursor);
          return "liq";
        }
        markDd(cursor);
        return "ok";
      }
      evs.sort((a, b) => {
        const dp = down ? b.price - a.price : a.price - b.price;
        if (Math.abs(a.price - b.price) > 1e-6) return dp;
        const rank = { liq: 0, stop: 1, order: 2 };
        return rank[a.kind] - rank[b.kind];
      });
      const ev = evs[0];
      if (ev.kind === "liq") {
        liquidate(ev.price);
        return "liq";
      }
      if (ev.kind === "stop") {
        if (Math.abs(qty) > EPS) {
          flatten(ev.price);
          stopped = true;
          return "stop";
        }
        cursor = ev.price;
        continue;
      }
      const batch = orders.filter(
        (o) =>
          Math.abs(o.price - ev.price) < 1e-6 &&
          ((down && o.side === "buy") || (!down && o.side === "sell")),
      );
      cursor = ev.price;
      for (const o of batch) fillOrder(o, ev.price);
      markDd(cursor);
      if (bust(cursor)) {
        liquidate(cursor);
        return "liq";
      }
    }
    return "ok";
  }

  for (const candle of candles) {
    if (liquidated || stopped) {
      if (trace) equity.push(equityAt(candle.c));
      continue;
    }
    const seq = candle.c >= candle.o ? [candle.o, candle.l, candle.h, candle.c] : [candle.o, candle.h, candle.l, candle.c];
    let cursor = seq[0];
    for (let i = 1; i < seq.length; i++) {
      const next = seq[i];
      if (Math.abs(next - cursor) < 1e-12) continue;
      const status = walk(cursor, next);
      cursor = next;
      if (status !== "ok") break;
    }
    if (!liquidated && !stopped && Math.abs(qty) > EPS) {
      // Jupiter borrow: the open side pays custody interest. Not a long/short transfer.
      const pay = Math.abs(qty) * candle.c * Math.abs(fundRate);
      wallet -= pay;
      funding += pay;
      if (bust(candle.c)) liquidate(candle.c);
    }
    markDd(candle.c);
    if (trace) equity.push(Math.max(0, equityAt(candle.c)));
  }

  const endEquity = liquidated ? 0 : Math.max(0, equityAt(candles.length ? candles[candles.length - 1].c : mark));
  const pnl = endEquity - margin;
  return {
    pnl,
    roi: margin > EPS ? pnl / margin : 0,
    fees,
    funding,
    fills,
    maxDd,
    liquidated,
    stopped,
    endEquity,
    endQty: qty,
    equity,
  };
}

export function quote(input: DeskInput, candles: Candle[], mark: number): Quote {
  const { prices, lower, upper } = gridPrices(input);
  const shaped: DeskInput = { ...input, lower, upper, levels: prices.length };
  const levels = buildLevels(shaped, mark);
  const grossNotional = Math.max(0, input.margin) * clamp(input.leverage, 1, 1000);
  const sizeSol = levels.reduce((s, l) => s + l.qty, 0);
  const n = prices.length;
  const stepIsPercent = input.spacing === "geometric";
  const step =
    n < 2
      ? 0
      : stepIsPercent
        ? prices[1] / prices[0] - 1
        : (prices[n - 1] - prices[0]) / (n - 1);
  const longBook = bookOf(levels, "buy");
  const shortBook = bookOf(levels, "sell");
  const longLiq = liqPrice("long", longBook, input.margin, input.mmr);
  const shortLiq = liqPrice("short", shortBook, input.margin, input.mmr);
  const feeRate = Math.max(0, input.feeBps) / 10_000;

  let maxLoss: number | null = null;
  let stopPct: number | null = null;
  if (input.side === "short") {
    if (shortBook) {
      maxLoss = lossAtStop(shortBook, input.stop, feeRate, "short");
      stopPct = (input.stop - shortBook.avg) / shortBook.avg;
    }
  } else if (input.side === "long") {
    if (longBook) {
      maxLoss = lossAtStop(longBook, input.stop, feeRate, "long");
      stopPct = (input.stop - longBook.avg) / longBook.avg;
    }
  } else {
    const a = longBook ? lossAtStop(longBook, input.stop, feeRate, "long") : null;
    const b = shortBook ? lossAtStop(shortBook, input.stopHigh, feeRate, "short") : null;
    const vals = [a, b].filter((x): x is number => x != null);
    maxLoss = vals.length ? Math.max(...vals) : null;
    stopPct = longBook ? (input.stop - longBook.avg) / longBook.avg : null;
  }

  return {
    mark,
    prices,
    levels,
    grossNotional,
    sizeSol,
    step,
    stepIsPercent,
    longBook,
    shortBook,
    liqLong: longLiq.price,
    liqShort: shortLiq.price,
    liqLongReason: longLiq.reason,
    liqShortReason: shortLiq.reason,
    effLong: longBook && input.margin > 0 ? longBook.notional / input.margin : null,
    effShort: shortBook && input.margin > 0 ? shortBook.notional / input.margin : null,
    maxLoss,
    stopPct,
    sim: simulate(shaped, candles, mark),
  };
}

/** Jupiter increase and decrease fee, in bps. Same number on a mock and on mainnet. */
export const JUP_FEE_BPS = 6;

export function draftKey(d: SetupDraft): string {
  return [d.side, d.leverage, d.levels, d.spacing, d.lower, d.upper, d.stop, d.stopHigh].join(":");
}

function insideBand(lower: number, upper: number, mark: number): { lower: number; upper: number } {
  let lo = lower;
  let hi = upper;
  const width = Math.max(hi - lo, Math.max(mark, 1) * 0.01);
  if (!(hi > lo)) {
    lo = mark - width / 2;
    hi = mark + width / 2;
  }
  if (hi < mark) {
    const shift = mark - hi + width * 0.02;
    lo += shift;
    hi += shift;
  } else if (lo > mark) {
    const shift = lo - mark + width * 0.02;
    lo -= shift;
    hi -= shift;
  }
  if (lo < 0.05) {
    hi += 0.05 - lo;
    lo = 0.05;
  }
  if (!(hi > lo)) hi = lo + 0.5;
  return { lower: lo, upper: hi };
}

function withStops(
  side: Side,
  lower: number,
  upper: number,
  mark: number,
): { stop: number; stopHigh: number } {
  const wing = Math.max((upper - lower) * 0.1, mark * 0.004);
  const below = roundPx(Math.max(0.01, lower - wing));
  const above = roundPx(upper + wing);
  if (side === "short") return { stop: above, stopHigh: above };
  return { stop: below, stopHigh: above };
}

function bandsFor(
  side: Side,
  mark: number,
  mid: number,
  width: number,
): { lower: number; upper: number }[] {
  if (side === "long") {
    const upper = mark * 1.003;
    return [
      { lower: upper - width, upper },
      { lower: mid - width / 2, upper: mid + width / 2 },
    ];
  }
  if (side === "short") {
    const lower = mark * 0.997;
    return [
      { lower, upper: lower + width },
      { lower: mid - width / 2, upper: mid + width / 2 },
    ];
  }
  return [
    { lower: mid - width / 2, upper: mid + width / 2 },
    { lower: mark - width / 2, upper: mark + width / 2 },
  ];
}

function pushDraft(out: SetupDraft[], seen: Set<string>, draft: SetupDraft) {
  const lower = roundPx(draft.lower);
  const upper = roundPx(Math.max(draft.upper, lower + 0.5));
  const next = { ...draft, lower, upper };
  const key = draftKey(next);
  if (seen.has(key)) return;
  seen.add(key);
  out.push(next);
}

/**
 * Hindsight grid. Placed at the first hour's open. Bands may use the high and
 * low that came after — this is the best that could have been placed, not a forecast.
 */
export function planSearch(candles: Candle[]): SetupDraft[] {
  if (candles.length < 8) return [];
  const placeMark = candles[0].o > 0 ? candles[0].o : candles[0].c;
  if (!(placeMark > 0)) return [];
  let hi = -Infinity;
  let lo = Infinity;
  for (const c of candles) {
    if (c.h > hi) hi = c.h;
    if (c.l < lo) lo = c.l;
  }
  const span = Math.max(hi - lo, placeMark * 0.012);
  const mid = (hi + lo) / 2;
  const drafts: SetupDraft[] = [];
  const seen = new Set<string>();
  const levs = [5, 10, 20, 40, 80];
  const counts = [6, 12, 20];
  const mults = [0.75, 1.15];
  const sides: Side[] = ["long", "short", "neutral"];
  for (const side of sides) {
    for (const leverage of levs) {
      for (const levels of counts) {
        for (const mult of mults) {
          const width = span * mult;
          for (const band of bandsFor(side, placeMark, mid, width)) {
            const fixed = insideBand(band.lower, band.upper, placeMark);
            const stops = withStops(side, fixed.lower, fixed.upper, placeMark);
            pushDraft(drafts, seen, {
              side,
              leverage,
              levels,
              spacing: "arithmetic",
              lower: fixed.lower,
              upper: fixed.upper,
              stop: stops.stop,
              stopHigh: stops.stopHigh,
              placeMark,
            });
          }
        }
      }
    }
  }
  return drafts;
}

const FINE_LEV = [2, 3, 5, 8, 10, 15, 20, 30, 40, 50, 75, 100];
const FINE_LEVELS = [4, 6, 8, 10, 12, 16, 20, 24, 32];

function around(value: number, axis: number[]): number[] {
  let index = 0;
  let best = Infinity;
  axis.forEach((v, i) => {
    const d = Math.abs(v - value);
    if (d < best) {
      best = d;
      index = i;
    }
  });
  const out: number[] = [];
  for (let k = index - 1; k <= index + 1; k++) {
    if (axis[k] != null) out.push(axis[k]);
  }
  return out;
}

export function refineSearch(seeds: SetupDraft[]): SetupDraft[] {
  const drafts: SetupDraft[] = [];
  const seen = new Set<string>();
  for (const seed of seeds) {
    const center = (seed.lower + seed.upper) / 2;
    const width = Math.max(seed.upper - seed.lower, seed.placeMark * 0.01);
    for (const leverage of around(seed.leverage, FINE_LEV)) {
      for (const levels of around(seed.levels, FINE_LEVELS)) {
        for (const spacing of ["arithmetic", "geometric"] as Spacing[]) {
          for (const factor of [0.82, 1, 1.2]) {
            const w = width * factor;
            const fixed = insideBand(center - w / 2, center + w / 2, seed.placeMark);
            const stops = withStops(seed.side, fixed.lower, fixed.upper, seed.placeMark);
            pushDraft(drafts, seen, {
              side: seed.side,
              leverage,
              levels,
              spacing,
              lower: fixed.lower,
              upper: fixed.upper,
              stop: stops.stop,
              stopHigh: stops.stopHigh,
              placeMark: seed.placeMark,
            });
          }
        }
      }
    }
  }
  return drafts;
}

export function scoreDraft(base: DeskInput, draft: SetupDraft, candles: Candle[]): Ranked {
  const next: DeskInput = {
    ...base,
    side: draft.side,
    leverage: draft.leverage,
    levels: draft.levels,
    lower: draft.lower,
    upper: draft.upper,
    stop: draft.stop,
    stopHigh: draft.stopHigh,
    spacing: draft.spacing,
    sizeMode: "even",
    skew: 0,
    weights: [],
    overrides: [],
    stopEnabled: true,
    feeBps: JUP_FEE_BPS,
  };
  const sim = simulate(next, candles, draft.placeMark, false);
  const penalty = 0.05 * sim.maxDd * Math.max(base.margin, 1);
  const score = sim.liquidated ? -1e12 + sim.pnl : sim.pnl - penalty;
  return {
    ...draft,
    pnl: sim.pnl,
    roi: sim.roi,
    maxDd: sim.maxDd,
    fills: sim.fills,
    liquidated: sim.liquidated,
    stopped: sim.stopped,
    score,
  };
}

export function seedsForRefine(rows: Ranked[]): SetupDraft[] {
  const best = new Map<Side, Ranked>();
  for (const row of rows) {
    const prev = best.get(row.side);
    if (!prev || row.score > prev.score) best.set(row.side, row);
  }
  return [...best.values()];
}

export function pickBest(rows: Ranked[], n = 5): Ranked[] {
  const sorted = rows.slice().sort((a, b) => b.score - a.score || a.maxDd - b.maxDd);
  const picked: Ranked[] = [];
  for (const row of sorted) {
    if (
      picked.some(
        (p) =>
          p.side === row.side &&
          p.leverage === row.leverage &&
          p.levels === row.levels &&
          p.spacing === row.spacing,
      )
    ) {
      continue;
    }
    picked.push(row);
    if (picked.length === n) break;
  }
  return picked;
}

export function sliceRange(candles: Candle[], from: number, to: number): Candle[] {
  const a = Math.min(from, to);
  const b = Math.max(from, to);
  return candles.filter((c) => c.t + 3_600_000 > a && c.t <= b);
}

export function windowOf(candles: Candle[], lookback: number): Candle[] {
  const n = clamp(Math.round(lookback), 12, 240);
  return candles.slice(-n);
}
