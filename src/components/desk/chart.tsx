import { useEffect, useRef, useState } from "react";
import { format } from "date-fns";
import type { Candle, Level } from "@/lib/engine";
import { fmtPx } from "@/lib/engine";

type LineId = "lower" | "upper" | "stop" | "stopHigh" | "liqLong" | "liqShort" | `lvl:${number}`;

type DragLine = { id: LineId; price: number; label: string; dash?: boolean };

const H = 288;

export function PriceChart({
  candles,
  mark,
  levels,
  stop,
  stopHigh,
  liqLong,
  liqShort,
  onLower,
  onUpper,
  onLevel,
  onStop,
  onStopHigh,
  onLiqLong,
  onLiqShort,
}: {
  candles: Candle[];
  mark: number;
  levels: Level[];
  stop: number | null;
  stopHigh: number | null;
  liqLong: number | null;
  liqShort: number | null;
  onLower: (p: number) => void;
  onUpper: (p: number) => void;
  onLevel: (index: number, p: number) => void;
  onStop: (p: number) => void;
  onStopHigh: (p: number) => void;
  onLiqLong: (p: number) => void;
  onLiqShort: (p: number) => void;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<LineId | null>(null);
  const [width, setWidth] = useState(320);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(280, el.clientWidth));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const padL = 8;
  const padR = 76;
  const padT = 16;
  const padB = 28;
  const plotW = Math.max(10, width - padL - padR);
  const plotH = H - padT - padB;

  const lows = candles.map((c) => c.l);
  const highs = candles.map((c) => c.h);
  let min = Math.min(mark, ...lows, ...levels.map((l) => l.price));
  let max = Math.max(mark, ...highs, ...levels.map((l) => l.price));
  const core = max - min || mark * 0.02;
  const consider = [stop, stopHigh, liqLong, liqShort];
  for (const p of consider) {
    if (p == null) continue;
    if (p > min - core * 0.35 && p < max + core * 0.35) {
      min = Math.min(min, p);
      max = Math.max(max, p);
    }
  }
  const span = (max - min) * 0.08 || 1;
  min -= span;
  max += span;
  const yOf = (price: number) => padT + ((max - price) / (max - min)) * plotH;
  const priceOfY = (y: number) => max - ((y - padT) / plotH) * (max - min);

  const lines: DragLine[] = [];
  levels.forEach((level, index) => {
    const id: LineId = index === 0 ? "lower" : index === levels.length - 1 ? "upper" : `lvl:${index}`;
    const label = id === "lower" ? "Lower" : id === "upper" ? "Upper" : "";
    lines.push({ id, price: level.price, label });
  });
  if (stop != null) lines.push({ id: "stop", price: stop, label: "Stop", dash: true });
  if (stopHigh != null) lines.push({ id: "stopHigh", price: stopHigh, label: "Stop", dash: true });
  if (liqLong != null) lines.push({ id: "liqLong", price: liqLong, label: "Liq", dash: true });
  if (liqShort != null && (liqLong == null || Math.abs(liqShort - liqLong) > 0.05)) {
    lines.push({ id: "liqShort", price: liqShort, label: "Liq", dash: true });
  }

  function emit(id: LineId, price: number) {
    const p = Math.max(0.01, price);
    if (id === "lower") onLower(p);
    else if (id === "upper") onUpper(p);
    else if (id === "stop") onStop(p);
    else if (id === "stopHigh") onStopHigh(p);
    else if (id === "liqLong") onLiqLong(p);
    else if (id === "liqShort") onLiqShort(p);
    else if (id.startsWith("lvl:")) onLevel(Number(id.slice(4)), p);
  }

  function yFromEvent(clientY: number) {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect || rect.height <= 0) return null;
    return ((clientY - rect.top) / rect.height) * H;
  }

  function pick(clientY: number): LineId | null {
    const y = yFromEvent(clientY);
    if (y == null) return null;
    let best: { id: LineId; dy: number } | null = null;
    for (const line of lines) {
      const dy = Math.abs(yOf(line.price) - y);
      if (dy > 18) continue;
      if (!best || dy < best.dy) best = { id: line.id, dy };
    }
    return best?.id ?? null;
  }

  const slot = candles.length ? plotW / candles.length : plotW;
  const bodyW = Math.max(1.25, Math.min(8, slot * 0.62));

  const ticks = 4;
  const yTicks = Array.from({ length: ticks }, (_, i) => min + ((max - min) * i) / (ticks - 1));

  const labelRows = [
    ...lines.filter((line) => line.label),
    { id: "mark" as const, price: mark, label: "Mark", dash: false },
  ];
  const placed = [...labelRows]
    .sort((a, b) => b.price - a.price)
    .reduce<{ id: string; price: number; label: string; y: number }[]>((acc, tag) => {
      const raw = yOf(tag.price);
      const floor = acc.length ? acc[acc.length - 1].y + 13 : padT + 10;
      const y = Math.min(H - 18, Math.max(floor, raw));
      acc.push({ id: tag.id, price: tag.price, label: tag.label, y });
      return acc;
    }, []);

  const first = candles[0];
  const mid = candles[Math.floor(candles.length / 2)];
  const last = candles[candles.length - 1];

  return (
    <div ref={wrapRef} className="relative w-full min-w-0">
      <svg
        ref={svgRef}
        viewBox={`0 0 ${width} ${H}`}
        className="h-56 w-full touch-none select-none lg:h-72"
        role="img"
        aria-label="Hourly candles with draggable grid, stop, and liquidation"
        onPointerDown={(e) => {
          const id = pick(e.clientY);
          if (!id) return;
          drag.current = id;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (!drag.current) return;
          const y = yFromEvent(e.clientY);
          if (y == null) return;
          emit(drag.current, priceOfY(y));
        }}
        onPointerUp={() => {
          drag.current = null;
        }}
        onPointerCancel={() => {
          drag.current = null;
        }}
      >
        {yTicks.map((p) => (
          <line
            key={p}
            x1={padL}
            x2={padL + plotW}
            y1={yOf(p)}
            y2={yOf(p)}
            className="stroke-line"
            strokeWidth={1}
          />
        ))}
        {lines
          .filter((line) => !line.dash)
          .map((line) => (
            <line
              key={line.id}
              x1={padL}
              x2={padL + plotW}
              y1={yOf(line.price)}
              y2={yOf(line.price)}
              className="stroke-muted"
              strokeWidth={1}
            />
          ))}
        {candles.map((c, i) => {
          const x = padL + i * slot + slot / 2;
          const up = c.c >= c.o;
          const top = Math.min(yOf(c.o), yOf(c.c));
          const h = Math.max(1, Math.abs(yOf(c.c) - yOf(c.o)));
          return (
            <g key={c.t}>
              <line
                x1={x}
                x2={x}
                y1={yOf(c.h)}
                y2={yOf(c.l)}
                className={up ? "stroke-up" : "stroke-down"}
                strokeWidth={1}
              />
              <rect
                x={x - bodyW / 2}
                y={top}
                width={bodyW}
                height={h}
                className={up ? "fill-up" : "fill-down"}
              />
            </g>
          );
        })}
        <line
          x1={padL}
          x2={padL + plotW}
          y1={yOf(mark)}
          y2={yOf(mark)}
          className="stroke-fg"
          strokeWidth={1}
          strokeDasharray="2 3"
        />
        {lines
          .filter((line) => line.dash && line.price >= min && line.price <= max)
          .map((line) => (
            <line
              key={line.id}
              x1={padL}
              x2={padL + plotW}
              y1={yOf(line.price)}
              y2={yOf(line.price)}
              className="stroke-muted"
              strokeWidth={1}
              strokeDasharray="4 4"
            />
          ))}
        {placed.map((tag) => (
          <text
            key={tag.id}
            x={padL + plotW + 8}
            y={tag.y}
            className={(tag.id === "mark" ? "fill-fg" : "fill-muted") + " font-mono"}
            fontSize={10}
          >
            {tag.label} {fmtPx(tag.price)}
          </text>
        ))}
        {first ? (
          <text x={padL} y={H - 8} className="fill-faint font-mono" fontSize={10}>
            {format(first.t, "d MMM HH:mm")}
          </text>
        ) : null}
        {mid && width > 560 ? (
          <text x={padL + plotW / 2} y={H - 8} textAnchor="middle" className="fill-faint font-mono" fontSize={10}>
            {format(mid.t, "d MMM HH:mm")}
          </text>
        ) : null}
        {last ? (
          <text x={padL + plotW} y={H - 8} textAnchor="end" className="fill-faint font-mono" fontSize={10}>
            {format(last.t, "HH:mm")}
          </text>
        ) : null}
      </svg>
    </div>
  );
}
