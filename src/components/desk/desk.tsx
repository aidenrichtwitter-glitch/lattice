import { useEffect, useMemo, useRef, useState } from "react";
import { RefreshCw } from "lucide-react";
import {
  clamp,
  draftKey,
  fmtPct,
  fmtPx,
  fmtSol,
  fmtUsd,
  JUP_FEE_BPS,
  levToPos,
  leverageForLiq,
  pickBest,
  planSearch,
  posToLev,
  quote,
  refineSearch,
  roundPx,
  scoreDraft,
  seedsForRefine,
  sliceRange,
  stopForLoss,
  type Ranked,
  type Side,
  type Spacing,
} from "@/lib/engine";
import {
  INITIAL_DESK,
  SNAPSHOT,
  fitBounds,
  loadDesk,
  saveDesk,
  toInput,
  type DeskState,
} from "@/lib/desk-state";
import { loadLiveCandles } from "@/lib/tape";
import { PriceChart } from "./chart";
import { NumField, Segmented, Slider, TextButton, Toggle } from "./fields";
import { Ladder } from "./ladder";
import { RequestWires } from "./wires";

export function Desk() {
  const [candles, setCandles] = useState(SNAPSHOT);
  const [source, setSource] = useState<"snapshot" | "live" | "offline">("snapshot");
  const [reload, setReload] = useState(0);
  const [state, setState] = useState<DeskState>(INITIAL_DESK);
  const [hydrated, setHydrated] = useState(false);
  const [ranked, setRanked] = useState<Ranked[] | null>(null);
  const [searched, setSearched] = useState(0);
  const [search, setSearch] = useState<{ done: number; total: number } | null>(null);
  const [levText, setLevText] = useState<string | null>(null);
  const skipFit = useRef(true);
  const searchGen = useRef(0);

  useEffect(() => {
    setState(loadDesk());
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    saveDesk(state);
  }, [state, hydrated]);

  useEffect(() => {
    let cancel = false;
    loadLiveCandles()
      .then((rows) => {
        if (cancel) return;
        if (rows.length > 24) {
          setCandles(rows);
          setSource("live");
        } else setSource("offline");
      })
      .catch(() => {
        if (!cancel) setSource("offline");
      });
    return () => {
      cancel = true;
    };
  }, [reload]);

  useEffect(() => {
    if (!hydrated || !candles.length) return;
    setState((s) => {
      if (s.rangeFrom != null && s.rangeTo != null) return s;
      const end = candles[candles.length - 1].t;
      const start = Math.max(candles[0].t, end - s.lookback * 3_600_000);
      const next = { ...s, rangeFrom: start, rangeTo: end };
      if (next.rangeDirty) return next;
      return { ...next, ...fitBounds(next, sliceRange(candles, start, end)) };
    });
  }, [hydrated, candles, state.rangeFrom, state.rangeTo]);

  useEffect(() => {
    if (!hydrated) return;
    if (skipFit.current) {
      skipFit.current = false;
      return;
    }
    setState((s) => {
      if (s.rangeDirty || s.rangeFrom == null || s.rangeTo == null) return s;
      return { ...s, ...fitBounds(s, sliceRange(candles, s.rangeFrom, s.rangeTo)) };
    });
  }, [candles, hydrated]);

  const tape = useMemo(() => {
    if (!candles.length) return candles;
    if (state.rangeFrom == null || state.rangeTo == null) return candles.slice(-state.lookback);
    const slice = sliceRange(candles, state.rangeFrom, state.rangeTo);
    return slice.length ? slice : candles.slice(-Math.min(24, candles.length));
  }, [candles, state.rangeFrom, state.rangeTo, state.lookback]);
  const last = tape[tape.length - 1]?.c ?? 0;
  const open = tape[0]?.o ?? last;
  const mark = state.mark ?? last;
  const view = useMemo(() => quote(toInput(state), tape, mark), [state, tape, mark]);
  const rangeChg = open ? last / open - 1 : 0;

  function setLower(p: number) {
    setState((s) => {
      let lower = roundPx(p);
      let upper = s.upper;
      if (!(upper > lower + 0.2)) upper = roundPx(lower + Math.max(0.5, (s.levels - 1) * 0.1));
      return { ...s, lower, upper, rangeDirty: true };
    });
  }
  function setUpper(p: number) {
    setState((s) => {
      let upper = roundPx(p);
      let lower = s.lower;
      if (!(upper > lower + 0.2)) lower = roundPx(upper - Math.max(0.5, (s.levels - 1) * 0.1));
      return { ...s, lower, upper, rangeDirty: true };
    });
  }

  function setSide(side: Side) {
    setState((s) => {
      if (side === s.side) return s;
      let stop = s.stop;
      if (side === "short" && stop < mark) stop = roundPx(mark + (mark - stop));
      if (side === "long" && stop > mark) stop = roundPx(mark - (stop - mark));
      return { ...s, side, stop, stopDirty: true };
    });
  }

  function setMaxLoss(loss: number) {
    const fee = state.feeBps / 10_000;
    setState((s) => {
      const next = { ...s, stopDirty: true };
      if (s.side !== "short" && view.longBook) {
        const stop = stopForLoss(view.longBook, loss, fee, "long");
        if (stop != null) next.stop = roundPx(stop);
      }
      if (s.side === "short" && view.shortBook) {
        const stop = stopForLoss(view.shortBook, loss, fee, "short");
        if (stop != null) next.stop = roundPx(stop);
      }
      if (s.side === "neutral" && view.shortBook) {
        const stopHigh = stopForLoss(view.shortBook, loss, fee, "short");
        if (stopHigh != null) next.stopHigh = roundPx(stopHigh);
      }
      return next;
    });
  }

  function setLiq(dir: "long" | "short", price: number) {
    const book = dir === "long" ? view.longBook : view.shortBook;
    if (!book) return;
    const next = leverageForLiq(dir, book, view.grossNotional, state.margin, state.mmr, price);
    if (next == null) return;
    setState((s) => ({ ...s, leverage: next }));
  }

  function setLevelPrice(index: number, price: number) {
    if (index <= 0) {
      setLower(price);
      return;
    }
    if (index >= state.levels - 1) {
      setUpper(price);
      return;
    }
    setState((s) => {
      const overrides = Array.from({ length: s.levels }, (_, i) => s.overrides[i] ?? null);
      overrides[index] = roundPx(price);
      return { ...s, overrides, rangeDirty: true };
    });
  }

  function setLevelNotional(index: number, usd: number) {
    const notionals = view.levels.map((l) => l.notional);
    notionals[index] = Math.max(0, usd);
    const gross = notionals.reduce((sum, n) => sum + n, 0);
    setState((s) => ({
      ...s,
      sizeMode: "custom",
      weights: notionals,
      margin: clamp(gross / Math.max(1, s.leverage), 1, 5_000_000),
    }));
  }

  const sim = view.sim;
  const tone = sim.pnl > 0.5 ? "up" : sim.pnl < -0.5 ? "down" : "flat";
  const liqWarn =
    (state.side !== "short" && view.liqLongReason && !view.liqLong ? view.liqLongReason : null) ||
    (state.side !== "long" && view.liqShortReason && !view.liqShort ? view.liqShortReason : null);
  const stopPast =
    state.stopEnabled &&
    ((state.side !== "short" && view.liqLong != null && state.stop <= view.liqLong) ||
      (state.side !== "long" &&
        view.liqShort != null &&
        (state.side === "neutral" ? state.stopHigh : state.stop) >= view.liqShort));
  const markOutside = mark <= state.lower || mark >= state.upper;

  const stopForField = state.stop;
  const liqValue = state.side === "short" ? view.liqShort : view.liqLong;
  const buffer =
    state.side === "short"
      ? view.liqShort != null
        ? (view.liqShort - mark) / mark
        : null
      : view.liqLong != null
        ? (mark - view.liqLong) / mark
        : view.liqShort != null
          ? (view.liqShort - mark) / mark
          : null;

  let status = "Still working the grid at the last hour.";
  if (sim.liquidated) status = "Liquidated. The account is zero for the rest of the window.";
  else if (sim.stopped) status = "Stop filled, then the book stayed flat.";
  else if (Math.abs(sim.endQty) > 0.0001) {
    status = `Still ${sim.endQty > 0 ? "long" : "short"} ${fmtSol(Math.abs(sim.endQty))} SOL.`;
  }

  const eff =
    state.side === "short"
      ? view.effShort
      : state.side === "long"
        ? view.effLong
        : view.effLong && view.effShort
          ? Math.max(view.effLong, view.effShort)
          : (view.effLong ?? view.effShort);

  function applyRanked(row: Ranked) {
    setState((s) => ({
      ...s,
      side: row.side,
      leverage: row.leverage,
      levels: row.levels,
      lower: row.lower,
      upper: row.upper,
      stop: row.stop,
      stopHigh: row.stopHigh,
      spacing: row.spacing,
      sizeMode: "even",
      skew: 0,
      weights: [],
      overrides: [],
      stopEnabled: true,
      feeBps: JUP_FEE_BPS,
      rangeDirty: true,
      stopDirty: true,
      mark: roundPx(row.placeMark),
    }));
  }

  function setRange(from: number, to: number) {
    searchGen.current += 1;
    setSearch(null);
    setRanked(null);
    setSearched(0);
    const slice = sliceRange(candles, from, to);
    setState((s) => {
      const next = { ...s, rangeFrom: from, rangeTo: to, mark: null, rangeDirty: false, stopDirty: false };
      if (slice.length < 8) return { ...next, rangeDirty: true };
      return { ...next, ...fitBounds(next, slice) };
    });
  }

  function runFind() {
    if (tape.length < 8) return;
    const id = ++searchGen.current;
    const first = planSearch(tape);
    if (!first.length) return;
    const seen = new Set(first.map(draftKey));
    const base = toInput(state);
    const rows: Ranked[] = [];
    let queue = first;
    let i = 0;
    let phase: "wide" | "refine" = "wide";
    setRanked(null);
    setSearch({ done: 0, total: first.length });

    const step = () => {
      if (searchGen.current !== id) return;
      const end = Math.min(queue.length, i + 16);
      for (; i < end; i++) rows.push(scoreDraft(base, queue[i], tape));
      if (i < queue.length) {
        setSearch({ done: rows.length, total: rows.length + (queue.length - i) });
        setTimeout(step, 0);
        return;
      }
      if (phase === "wide") {
        const extra = refineSearch(seedsForRefine(rows)).filter((d) => !seen.has(draftKey(d)));
        for (const d of extra) seen.add(draftKey(d));
        queue = extra;
        i = 0;
        phase = "refine";
        if (queue.length) {
          setSearch({ done: rows.length, total: rows.length + queue.length });
          setTimeout(step, 0);
          return;
        }
      }
      const picked = pickBest(rows, 5);
      setSearched(rows.length);
      setRanked(picked);
      setSearch(null);
      if (picked[0]) applyRanked(picked[0]);
    };
    setTimeout(step, 0);
  }

  const tapeStart = candles[0]?.t ?? 0;
  const tapeEnd = candles[candles.length - 1]?.t ?? 0;
  const spanHours =
    state.rangeFrom != null && state.rangeTo != null ? Math.abs(state.rangeTo - state.rangeFrom) / 3_600_000 : 0;
  function chipOn(hours: number | "all"): boolean {
    if (state.rangeFrom == null || state.rangeTo == null) return false;
    const nearEnd = Math.abs(state.rangeTo - tapeEnd) < 2 * 3_600_000;
    if (hours === "all") return nearEnd && Math.abs(state.rangeFrom - tapeStart) < 2 * 3_600_000;
    return nearEnd && Math.abs(spanHours - hours) < 2;
  }

  return (
    <main className="safe-top min-h-dvh bg-bg text-fg">
      <div className="mx-auto grid max-w-6xl grid-cols-1 items-start gap-6 px-4 pb-10 lg:grid-cols-3 lg:px-6">
        <section className="min-w-0 lg:col-span-2">
          <header className="flex items-start justify-between gap-3 py-4">
            <div className="min-w-0">
              <p className="text-xs text-muted">Lattice</p>
              <h1 className="text-xl font-medium tracking-tight">Best grid on a window</h1>
              <p className="mt-1 text-sm text-muted">
                {source === "live" ? "Hyperliquid SOL 1h" : source === "offline" ? "Saved tape" : "Opening tape"}
                {" · "}
                {tape.length} hours
              </p>
            </div>
            <div className="text-right">
              <p className="font-mono text-xl tabular-nums">{fmtPx(last)}</p>
              <p className={"font-mono text-sm tabular-nums " + (rangeChg >= 0 ? "text-up" : "text-down")}>
                {fmtPct(rangeChg)} window
              </p>
              {state.mark != null && Math.abs(state.mark - last) > 0.009 ? (
                <p className="text-xs text-faint">Placed at {fmtPx(state.mark)}</p>
              ) : null}
              <button
                type="button"
                onClick={() => setReload((n) => n + 1)}
                className="mt-2 inline-flex h-11 items-center gap-2 rounded-full bg-subtle px-3 text-sm"
              >
                <RefreshCw className="size-4" aria-hidden="true" />
                Refresh
              </button>
            </div>
          </header>

          <div className="rounded-xl bg-elevated p-4">
            <div className="grid grid-cols-2 gap-2">
              <label className="block min-w-0">
                <span className="block text-xs text-muted">From</span>
                <input
                  type="datetime-local"
                  step={3600}
                  aria-label="From"
                  className="mt-1 h-11 w-full min-w-0 rounded-md bg-bg px-2 font-mono text-sm scheme-dark"
                  min={msToLocal(tapeStart)}
                  max={msToLocal(tapeEnd)}
                  value={state.rangeFrom == null ? "" : msToLocal(state.rangeFrom)}
                  onChange={(e) => {
                    const from = localToMs(e.target.value);
                    if (from == null || state.rangeTo == null) return;
                    setRange(from, state.rangeTo);
                  }}
                />
              </label>
              <label className="block min-w-0">
                <span className="block text-xs text-muted">To</span>
                <input
                  type="datetime-local"
                  step={3600}
                  aria-label="To"
                  className="mt-1 h-11 w-full min-w-0 rounded-md bg-bg px-2 font-mono text-sm scheme-dark"
                  min={msToLocal(tapeStart)}
                  max={msToLocal(tapeEnd)}
                  value={state.rangeTo == null ? "" : msToLocal(state.rangeTo)}
                  onChange={(e) => {
                    const to = localToMs(e.target.value);
                    if (to == null || state.rangeFrom == null) return;
                    setRange(state.rangeFrom, to);
                  }}
                />
              </label>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              {(
                [
                  [24, "24h"],
                  [72, "3d"],
                  [168, "7d"],
                  [24 * 30, "30d"],
                  ["all", "All"],
                ] as const
              ).map(([hours, label]) => (
                <TextButton
                  key={label}
                  pressed={chipOn(hours)}
                  onClick={() => {
                    if (hours === "all") setRange(tapeStart, tapeEnd);
                    else setRange(Math.max(tapeStart, tapeEnd - hours * 3_600_000), tapeEnd);
                  }}
                >
                  {label}
                </TextButton>
              ))}
            </div>
            <button
              type="button"
              disabled={search != null || tape.length < 8}
              onClick={runFind}
              className="mt-3 h-11 w-full rounded-md bg-fg text-sm font-medium text-bg disabled:opacity-50"
            >
              {search ? `Searching ${search.done} of ${search.total}` : "Find best"}
            </button>
            {search ? (
              <div className="mt-3 h-1 overflow-hidden rounded-full bg-subtle" aria-hidden="true">
                <div
                  className="h-full bg-fg"
                  style={{
                    width: `${search.total ? Math.min(100, Math.round((100 * search.done) / search.total)) : 0}%`,
                  }}
                />
              </div>
            ) : null}
            {ranked?.[0] ? (
              <p className="mt-3 text-sm">
                <span className={ranked[0].pnl >= 0 ? "text-up" : "text-down"}>
                  {ranked[0].pnl >= 0 ? "+" : "−"}
                  {fmtUsd(Math.abs(ranked[0].pnl))}
                </span>
                {" · "}
                {sideLabel(ranked[0].side)} {ranked[0].leverage}× · {ranked[0].levels} levels ·{" "}
                {fmtPx(ranked[0].lower)}–{fmtPx(ranked[0].upper)}
              </p>
            ) : null}
            <p className="mt-3 text-xs text-faint">
              Hindsight. The grid is placed at the first hour's open, and the band may use the high and low that
              followed. Scored at Jupiter's 6 bps, both sides paying borrow. {fmtWhen(tape[0]?.t ?? 0)} –{" "}
              {fmtWhen(tape[tape.length - 1]?.t ?? 0)}.
            </p>
          </div>

          <div className="mt-4 rounded-xl bg-elevated p-3">
            <PriceChart
              candles={tape}
              mark={mark}
              levels={view.levels}
              stop={state.stopEnabled ? state.stop : null}
              stopHigh={state.stopEnabled && state.side === "neutral" ? state.stopHigh : null}
              liqLong={state.side === "short" ? null : view.liqLong}
              liqShort={state.side === "long" ? null : view.liqShort}
              onLower={setLower}
              onUpper={setUpper}
              onLevel={setLevelPrice}
              onStop={(p) => setState((s) => ({ ...s, stop: roundPx(p), stopDirty: true, stopEnabled: true }))}
              onStopHigh={(p) =>
                setState((s) => ({ ...s, stopHigh: roundPx(p), stopDirty: true, stopEnabled: true }))
              }
              onLiqLong={(p) => setLiq("long", p)}
              onLiqShort={(p) => setLiq("short", p)}
            />
            <p className="px-1 pb-1 text-xs text-faint">Drag a line. Lower, upper, stops, and liquidation all write back.</p>
          </div>

          <div className="mt-4 rounded-xl bg-elevated p-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-xs text-muted">{ranked?.[0] ? "Best on this window" : "Window result"}</p>
                <p
                  className={
                    "font-mono text-lg tabular-nums " +
                    (tone === "up" ? "text-up" : tone === "down" ? "text-down" : "text-fg")
                  }
                >
                  {sim.pnl >= 0 ? "+" : "−"}
                  {fmtUsd(Math.abs(sim.pnl))}
                  <span className="ml-2 text-sm text-muted">{fmtPct(sim.roi)}</span>
                </p>
              </div>
              <Spark data={sim.equity} up={sim.pnl >= 0} />
            </div>
            <dl className="mt-4 grid grid-cols-3 gap-3">
              <Readout label="Drawdown" value={fmtPct(sim.maxDd, 1).replace("+", "")} />
              <Readout label="Fills" value={String(sim.fills)} />
              <Readout label="Fees" value={fmtUsd(sim.fees)} />
              <Readout label="Borrow" value={fmtUsd(sim.funding)} />
              <Readout label="Buffer" value={buffer == null ? "—" : fmtPct(buffer).replace("+", "")} />
              <Readout label="End equity" value={fmtUsd(sim.endEquity)} />
            </dl>
            <p className="mt-3 text-sm text-muted">{status}</p>
            {ranked?.[0] ? (
              <p className="mt-2 text-sm">
                {sideLabel(ranked[0].side)} {ranked[0].leverage}× · {ranked[0].levels} levels ·{" "}
                {ranked[0].spacing === "geometric" ? "even %" : "even $"} · {fmtPx(ranked[0].lower)} –{" "}
                {fmtPx(ranked[0].upper)}
                {searched ? ` · best of ${searched}` : ""}
              </p>
            ) : null}
            {ranked && ranked.length > 1 ? (
              <ul className="mt-3 flex flex-col gap-2">
                {ranked.slice(1).map((row) => (
                  <li key={`${row.side}-${row.leverage}-${row.levels}-${row.spacing}-${row.lower}`}>
                    <button
                      type="button"
                      className="flex h-11 w-full items-center justify-between gap-3 rounded-md bg-bg px-3 text-left text-sm"
                      onClick={() => applyRanked(row)}
                    >
                      <span>
                        {sideLabel(row.side)} {row.leverage}× · {row.levels}
                      </span>
                      <span className={"font-mono tabular-nums " + (row.roi >= 0 ? "text-up" : "text-down")}>
                        {fmtPct(row.roi)}
                        {row.liquidated ? " · liq" : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
          <RequestWires levels={view.levels} side={state.side} margin={state.margin} mark={mark} />
        </section>
        <aside className="min-w-0 lg:col-start-3 lg:row-span-2 lg:row-start-1">
          <div className="flex flex-col gap-5 lg:sticky lg:top-0 lg:max-h-dvh lg:overflow-auto lg:py-4">
            <div>
              <h2 className="mb-2 text-sm font-medium">Exposure</h2>
              <Segmented
                label="Side"
                value={state.side}
                onChange={setSide}
                options={[
                  { value: "long", label: "Long" },
                  { value: "neutral", label: "Neutral" },
                  { value: "short", label: "Short" },
                ]}
              />
              <div className="mt-3 rounded-lg bg-elevated p-3">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="text-xs text-muted">Leverage</span>
                  <span className="flex items-baseline gap-1">
                    <input
                      aria-label="Leverage"
                      inputMode="numeric"
                      className="w-20 bg-transparent text-right font-mono text-lg tabular-nums outline-none"
                      value={levText ?? String(state.leverage)}
                      onFocus={() => setLevText(String(state.leverage))}
                      onChange={(e) => setLevText(e.target.value)}
                      onBlur={() => {
                        const n = Number(levText);
                        if (Number.isFinite(n)) {
                          setState((s) => ({ ...s, leverage: clamp(Math.round(n), 1, 1000) }));
                        }
                        setLevText(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") e.currentTarget.blur();
                      }}
                    />
                    <span className="text-sm text-faint">×</span>
                  </span>
                </div>
                <Slider
                  label="Leverage"
                  min={0}
                  max={1000}
                  step={1}
                  value={levToPos(state.leverage)}
                  onChange={(pos) => setState((s) => ({ ...s, leverage: posToLev(pos) }))}
                />
                <div className="flex justify-between font-mono text-xs text-faint">
                  <span>1×</span>
                  <span>10×</span>
                  <span>100×</span>
                  <span>1000×</span>
                </div>
                <p className="mt-2 text-xs text-faint">
                  {eff != null ? `Full fill on the heavy side is ${eff.toFixed(1)}× on margin.` : "No active side."}
                </p>
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                {[5, 10, 20, 50, 100, 1000].map((lev) => (
                  <TextButton
                    key={lev}
                    pressed={state.leverage === lev}
                    onClick={() => setState((s) => ({ ...s, leverage: lev }))}
                  >
                    {lev + "×"}
                  </TextButton>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <NumField
                label="Margin"
                value={state.margin}
                min={1}
                max={5_000_000}
                suffix="USDC"
                onCommit={(n) => setState((s) => ({ ...s, margin: n }))}
              />
              <NumField
                label="Notional"
                value={view.grossNotional}
                min={1}
                max={5_000_000_000}
                suffix="USDC"
                onCommit={(n) =>
                  setState((s) => ({ ...s, margin: clamp(n / Math.max(1, s.leverage), 1, 5_000_000) }))
                }
              />
              <NumField
                label="Grid size"
                value={view.sizeSol}
                min={0.001}
                max={1_000_000}
                suffix="SOL"
                hint="Sum of level sizes"
                onCommit={(sol) => {
                  const factor = view.sizeSol > 0 ? view.grossNotional / view.sizeSol : mark;
                  const gross = sol * factor;
                  setState((s) => ({
                    ...s,
                    margin: clamp(gross / Math.max(1, s.leverage), 1, 5_000_000),
                  }));
                }}
              />
              <NumField
                label="Mark"
                value={mark}
                min={0.01}
                max={1_000_000}
                hint={state.mark == null ? "Following last close" : "Pinned"}
                onCommit={(n) => setState((s) => ({ ...s, mark: roundPx(n) }))}
              />
            </div>
            <button
              type="button"
              className="h-11 rounded-md bg-subtle text-sm"
              onClick={() => setState((s) => ({ ...s, mark: null }))}
            >
              Use last close
            </button>

            <div>
              <h2 className="mb-2 text-sm font-medium">Grid</h2>
              <Segmented
                label="Spacing"
                value={state.spacing}
                onChange={(spacing: Spacing) => setState((s) => ({ ...s, spacing, overrides: [] }))}
                options={[
                  { value: "arithmetic", label: "Even $" },
                  { value: "geometric", label: "Even %" },
                ]}
              />
              <div className="mt-2 grid grid-cols-2 gap-2">
                <NumField label="Levels" value={state.levels} min={2} max={48} onCommit={(n) => setLevels(setState, n)} />
                <NumField
                  label="Step"
                  value={view.stepIsPercent ? view.step * 100 : view.step}
                  min={view.stepIsPercent ? 0.05 : 0.01}
                  max={view.stepIsPercent ? 25 : mark}
                  suffix={view.stepIsPercent ? "%" : "USDC"}
                  onCommit={(n) => {
                    const step = view.stepIsPercent ? n / 100 : n;
                    setState((s) => {
                      const upper =
                        s.spacing === "geometric"
                          ? s.lower * (1 + step) ** (s.levels - 1)
                          : s.lower + step * (s.levels - 1);
                      return { ...s, upper: roundPx(upper), rangeDirty: true };
                    });
                  }}
                />
                <NumField label="Lower" value={state.lower} min={0.01} max={1_000_000} onCommit={setLower} />
                <NumField label="Upper" value={state.upper} min={0.01} max={1_000_000} onCommit={setUpper} />
              </div>
              <div className="mt-3">
                <div className="flex items-baseline justify-between">
                  <span className="text-xs text-muted">Size skew</span>
                  <span className="font-mono text-xs text-faint">
                    {state.sizeMode === "custom"
                      ? "Custom"
                      : state.skew < -0.05
                        ? "Heavier low"
                        : state.skew > 0.05
                          ? "Heavier high"
                          : "Even"}
                  </span>
                </div>
                <Slider
                  label="Size skew"
                  min={-100}
                  max={100}
                  step={1}
                  value={state.sizeMode === "custom" ? 0 : Math.round(state.skew * 100)}
                  onChange={(pos) => setState((s) => ({ ...s, sizeMode: "skew", skew: clamp(pos / 100, -1, 1) }))}
                />
              </div>
              <div className="mt-2 flex flex-wrap gap-2">
                <TextButton
                  onClick={() => {
                    const fitted = fitBounds({ ...state, stopDirty: false }, tape);
                    setState((s) => ({ ...s, ...fitted, rangeDirty: true, stopDirty: true, mark: null }));
                  }}
                >
                  Fit window
                </TextButton>
                <TextButton onClick={() => setState((s) => ({ ...s, sizeMode: "even", skew: 0, weights: [] }))}>
                  Even sizes
                </TextButton>
              </div>
            </div>

            <div>
              <h2 className="mb-2 text-sm font-medium">Risk</h2>
              <Toggle
                label="Stop loss"
                checked={state.stopEnabled}
                onChange={(stopEnabled) => setState((s) => ({ ...s, stopEnabled }))}
              />
              <div className="mt-2 grid grid-cols-2 gap-2">
                <NumField
                  label={state.side === "neutral" ? "Stop low" : "Stop"}
                  value={stopForField}
                  min={0.01}
                  max={1_000_000}
                  onCommit={(n) => setState((s) => ({ ...s, stop: roundPx(n), stopDirty: true, stopEnabled: true }))}
                />
                {state.side === "neutral" ? (
                  <NumField
                    label="Stop high"
                    value={state.stopHigh}
                    min={0.01}
                    max={1_000_000}
                    onCommit={(n) =>
                      setState((s) => ({ ...s, stopHigh: roundPx(n), stopDirty: true, stopEnabled: true }))
                    }
                  />
                ) : (
                  <NumField
                    label="Stop from entry"
                    value={view.stopPct == null ? null : view.stopPct * 100}
                    min={-90}
                    max={200}
                    suffix="%"
                    onCommit={(pct) => {
                      const book = state.side === "short" ? view.shortBook : view.longBook;
                      const avg = book?.avg ?? mark;
                      const stop = roundPx(avg * (1 + pct / 100));
                      if (stop > 0) {
                        setState((s) => ({ ...s, stop, stopDirty: true, stopEnabled: true }));
                      }
                    }}
                  />
                )}
                <NumField
                  label="Max loss"
                  value={view.maxLoss}
                  min={0}
                  max={5_000_000}
                  suffix="USDC"
                  hint="Full adverse fill, plus fees"
                  onCommit={setMaxLoss}
                />
                <NumField
                  label={state.side === "neutral" ? "Liq low" : "Liquidation"}
                  value={liqValue}
                  min={0.01}
                  max={1_000_000}
                  hint="Solves leverage"
                  onCommit={(n) => setLiq(state.side === "short" ? "short" : "long", n)}
                />
                {state.side === "neutral" ? (
                  <NumField
                    label="Liq high"
                    value={view.liqShort}
                    min={0.01}
                    max={1_000_000}
                    onCommit={(n) => setLiq("short", n)}
                  />
                ) : null}
                <NumField
                  label="Maintenance"
                  value={state.mmr * 100}
                  min={0.005}
                  max={20}
                  suffix="%"
                  onCommit={(n) => setState((s) => ({ ...s, mmr: n / 100 }))}
                />
              </div>
              <div className="mt-2">
                <TextButton
                  onClick={() => setState((s) => ({ ...s, mmr: Math.min(0.005, 0.4 / Math.max(1, s.leverage)) }))}
                >
                  Fit maintenance
                </TextButton>
              </div>
              {liqWarn ? <p className="mt-3 text-sm text-down">{liqWarn}</p> : null}
              {stopPast ? (
                <p className="mt-2 text-sm text-down">Stop sits past liquidation, so the stop never trades.</p>
              ) : null}
              {markOutside ? (
                <p className="mt-2 text-sm text-muted">Mark is outside the grid, so one side is empty.</p>
              ) : null}
            </div>

            <div>
              <h2 className="mb-2 text-sm font-medium">Costs</h2>
              <div className="grid grid-cols-2 gap-2">
                <NumField
                  label="Fee"
                  value={state.feeBps}
                  min={0}
                  max={50}
                  suffix="bps"
                  hint="Find best scores Jupiter's 6"
                  onCommit={(n) => setState((s) => ({ ...s, feeBps: n }))}
                />
                <NumField
                  label="Borrow"
                  value={state.fundingBpsHour}
                  min={0}
                  max={5}
                  suffix="bps/h"
                  hint="Both sides pay. Custody interest, not a transfer."
                  onCommit={(n) => setState((s) => ({ ...s, fundingBpsHour: n }))}
                />
              </div>
            </div>

            <button
              type="button"
              className="h-11 rounded-md text-sm text-muted"
              onClick={() => {
                searchGen.current += 1;
                setSearch(null);
                localStorage.removeItem("lattice-desk-v2");
                setState(INITIAL_DESK);
                setRanked(null);
                setSearched(0);
              }}
            >
              Reset
            </button>
            <p className="text-xs text-faint">
              Hourly path, not an order ticket. A level becomes a market request when the hour trades through it.
              Devnet can execute it immediately. Mainnet is the same request, then a keeper.
            </p>
          </div>
        </aside>
        <div className="min-w-0 lg:col-span-2">
          <Ladder levels={view.levels} onPrice={setLevelPrice} onNotional={setLevelNotional} />
        </div>
      </div>
    </main>
  );
}

function setLevels(setState: (fn: (s: DeskState) => DeskState) => void, n: number) {
  const levels = clamp(Math.round(n), 2, 48);
  setState((s) => ({
    ...s,
    levels,
    weights: resize(s.weights, levels),
    overrides: [],
  }));
}

function resize(weights: number[], n: number): number[] {
  if (weights.length === 0) return [];
  if (weights.length === n) return weights;
  if (weights.length === 1) return Array(n).fill(weights[0] || 1);
  return Array.from({ length: n }, (_, i) => {
    const t = i / (n - 1);
    const x = t * (weights.length - 1);
    const j = Math.min(weights.length - 2, Math.floor(x));
    const f = x - j;
    return weights[j] * (1 - f) + weights[j + 1] * f;
  });
}

function Readout({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="truncate font-mono text-sm tabular-nums">{value}</dd>
    </div>
  );
}

function Spark({ data, up }: { data: number[]; up: boolean }) {
  if (data.length < 2) return null;
  const min = Math.min(...data);
  const max = Math.max(...data);
  const w = 112;
  const h = 36;
  const points = data
    .map((v, i) => {
      const x = (i / (data.length - 1)) * w;
      const y = max === min ? h / 2 : h - ((v - min) / (max - min)) * (h - 4) - 2;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className={"h-9 w-28 shrink-0 " + (up ? "text-up" : "text-down")} aria-hidden="true">
      <polyline fill="none" stroke="currentColor" strokeWidth="1.5" points={points} />
    </svg>
  );
}

function sideLabel(side: Side): string {
  if (side === "long") return "Long";
  if (side === "short") return "Short";
  return "Neutral";
}

function msToLocal(ms: number): string {
  if (!ms) return "";
  const d = new Date(ms);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

function localToMs(value: string): number | null {
  if (!value) return null;
  const t = new Date(value).getTime();
  return Number.isFinite(t) ? t : null;
}

function fmtWhen(ms: number): string {
  if (!ms) return "—";
  return new Date(ms).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}
