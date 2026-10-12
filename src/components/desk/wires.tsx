import { fmtPx } from "@/lib/engine";
import type { Level, Side } from "@/lib/engine";
import { fmtAtoms, openingRequests } from "@/lib/jup-wires";

export function RequestWires({
  levels,
  side,
  margin,
  mark,
}: {
  levels: Level[];
  side: Side;
  margin: number;
  mark: number;
}) {
  const rows = openingRequests(levels, side, margin);
  const shown = rows.slice(0, 4);
  const rest = rows.length - shown.length;
  return (
    <div className="mt-4 rounded-xl bg-elevated p-4">
      <h2 className="text-sm font-medium">Same request on devnet and mainnet</h2>
      <p className="mt-1 text-sm text-muted">
        A devnet mock can fill these in the same transaction. Mainnet keepers fill the same
        PositionRequest. Swap the program id. Do not change these fields.
      </p>
      <ul className="mt-3 flex flex-col gap-2 text-sm text-muted">
        <li>sizeUsdDelta is USD × 10^6. Leverage is size ÷ collateral, not an argument.</li>
        <li>
          Increase collateralTokenDelta is token atoms (USDC × 10^6). The decrease that spawns
          after a fill uses collateralUsdDelta in USD × 10^6. Those units are not interchangeable.
        </li>
        <li>
          priceSlippage is an absolute price × 10^6, at 0.50% from the level. Increase long is a
          ceiling. Increase short is a floor. Decrease flips that.
        </li>
        <li>
          Side is Long or Short. Neutral is two positions, because side is in the position PDA.
          This book nets to one inventory: flatten, then increase the other side.
        </li>
      </ul>
      {shown.length ? (
        <ul className="mt-3 flex flex-col gap-2">
          {shown.map((row) => (
            <li key={`${row.side}-${row.levelPrice}-${row.sizeUsdDelta}`} className="rounded-lg bg-bg p-3">
              <p className="text-sm">
                {row.side} increase · {fmtPx(row.levelPrice)}
              </p>
              <p className="mt-1 font-mono text-xs text-muted">
                sizeUsdDelta {fmtAtoms(row.sizeUsdDelta)}
                {" · "}
                collateralTokenDelta {fmtAtoms(row.collateralTokenDelta)} USDC
              </p>
              <p className="mt-1 font-mono text-xs text-faint">
                priceSlippage {fmtAtoms(row.priceSlippage)}
                {row.slippageIsCeiling ? " ceiling" : " floor"}
                {" · "}
                jupiterMinimumOut null
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-3 text-sm text-muted">No opening request at this mark. The grid is entirely on one side of {fmtPx(mark)}.</p>
      )}
      {rest > 0 ? (
        <p className="mt-2 text-xs text-faint">
          {rest} more opening {rest === 1 ? "request" : "requests"}, same shape. Later adds send collateralTokenDelta 0.
        </p>
      ) : null}
    </div>
  );
}
