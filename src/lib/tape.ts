import { createServerFn } from "@tanstack/react-start";
import type { Candle } from "./engine";

export const loadLiveCandles = createServerFn({ method: "GET" }).handler(async (): Promise<Candle[]> => {
  const end = Date.now();
  const start = end - 90 * 24 * 3600 * 1000;
  const res = await fetch("https://api.hyperliquid.xyz/info", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      type: "candleSnapshot",
      req: { coin: "SOL", interval: "1h", startTime: start, endTime: end },
    }),
  });
  if (!res.ok) return [];
  const rows: unknown = await res.json();
  if (!Array.isArray(rows)) return [];
  const candles: Candle[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const t = Number(r.t);
    const o = Number(r.o);
    const h = Number(r.h);
    const l = Number(r.l);
    const c = Number(r.c);
    const v = Number(r.v);
    if (![t, o, h, l, c].every(Number.isFinite)) continue;
    candles.push({ t, o, h, l, c, v: Number.isFinite(v) ? v : 0 });
  }
  return candles;
});
