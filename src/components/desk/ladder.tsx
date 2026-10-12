import { useState } from "react";
import type { Level } from "@/lib/engine";
import { clamp, fmtPx, fmtSol, fmtUsd } from "@/lib/engine";

export function Ladder({
  levels,
  onPrice,
  onNotional,
}: {
  levels: Level[];
  onPrice: (index: number, price: number) => void;
  onNotional: (index: number, usd: number) => void;
}) {
  const max = Math.max(1, ...levels.map((l) => l.notional));
  return (
    <div className="min-w-0">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-medium text-fg">Levels</h2>
        <p className="text-xs text-faint">Price and amount, each rung</p>
      </div>
      <div className="max-h-80 overflow-auto rounded-xl bg-elevated">
        <div className="grid grid-cols-6 gap-2 px-3 py-2 text-xs text-faint">
          <span />
          <span className="col-span-2">Price</span>
          <span className="col-span-2">Amount</span>
          <span className="text-right">Side</span>
        </div>
        <ul>
          {levels.map((level) => (
            <li
              key={level.index}
              className="grid grid-cols-6 items-center gap-2 border-t border-line px-3"
            >
              <span className="font-mono text-xs text-faint">{level.index + 1}</span>
              <LevelInput
                label={`Level ${level.index + 1} price`}
                value={level.price}
                min={0.01}
                max={1_000_000}
                format={(n) => fmtPx(n)}
                onCommit={(n) => onPrice(level.index, n)}
                className="col-span-2"
              />
              <LevelInput
                label={`Level ${level.index + 1} amount`}
                value={level.notional}
                min={0}
                max={5_000_000}
                format={(n) => fmtUsd(n, n >= 100 ? 0 : 2)}
                onCommit={(n) => onNotional(level.index, n)}
                className="col-span-2"
              />
              <span
                className={
                  "text-right text-xs " +
                  (level.side === "buy" ? "text-up" : level.side === "sell" ? "text-down" : "text-faint")
                }
              >
                {level.side === "buy" ? "Buy" : level.side === "sell" ? "Sell" : "Idle"}
                <span className="mt-0.5 block font-mono text-faint">{fmtSol(level.qty)}</span>
              </span>
              <span className="col-span-6 mb-2 block h-1 overflow-hidden rounded-full bg-subtle" aria-hidden="true">
                <span
                  className="block h-full bg-fg"
                  style={{ width: `${Math.max(2, (level.notional / max) * 100)}%` }}
                />
              </span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function LevelInput({
  label,
  value,
  min,
  max,
  format,
  onCommit,
  className,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  format: (n: number) => string;
  onCommit: (n: number) => void;
  className?: string;
}) {
  const [text, setText] = useState<string | null>(null);
  return (
    <input
      aria-label={label}
      inputMode="decimal"
      className={"h-11 w-full min-w-0 bg-transparent font-mono text-sm tabular-nums outline-none " + (className ?? "")}
      value={text != null ? text : format(value)}
      onFocus={(e) => {
        setText(String(Math.round(value * 100) / 100));
        e.currentTarget.select();
      }}
      onChange={(e) => setText(e.target.value)}
      onBlur={() => {
        if (text == null) return;
        const n = Number(text.replace(/,/g, "").replace(/\$/g, "").trim());
        if (Number.isFinite(n)) {
          const next = clamp(n, min, max);
          if (Math.abs(next - value) > 1e-6) onCommit(next);
        }
        setText(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}
