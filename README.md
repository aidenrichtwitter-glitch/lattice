# Lattice

Adjustable SOL perpetual leverage-grid desk. Every number on the screen is a control: leverage (1×–1000×), margin and notional, grid bounds, spacing, per-level size, stop, and max loss. Drag a line on the chart and the linked stat updates. The desk walks real SOL hourly candles and reports fills, fees, funding, drawdown, and liquidation.

This is a research simulator. It does not send orders.

## What you can change

- **Leverage** up to 1000×. Drag the liquidation line and leverage solves backward from the book.
- **Size** as margin, notional, or SOL. Editing one rescales the others.
- **Grid** lower/upper bounds, level count, arithmetic or geometric spacing, even / skew / custom weights. Each ladder row has its own price and amount.
- **Stop and max loss.** Edit either one and the other follows, including fees.
- **Side** long, short, or neutral.
- **Fees, funding, maintenance margin, and lookback.**
- **Find best** scans leverage, level count, and range, then applies the top setup.

Live tape comes from the [Hyperliquid info API](https://hyperliquid.gitbook.io/hyperliquid-docs/for-developers/api/info-endpoint) (`SOL` 1h candles). If that request fails, the desk falls back to the bundled snapshot in `src/lib/sol-hourly-snapshot.ts`. Desk state persists in `localStorage` (`lattice-desk-v2`).

## Run it

```bash
npm install
npm run dev
```

Dev server listens on port `8080`. Production check:

```bash
npm run typecheck
npm run build
```

## Layout

| Path | Role |
| --- | --- |
| `src/lib/engine.ts` | Quotes, liquidation math, candle-path simulation, setup ranking |
| `src/lib/desk-state.ts` | Desk state, bounds fitting, local persistence |
| `src/lib/tape.ts` | Server function that loads live hourly candles |
| `src/components/desk/` | Chart, ladder, and the control desk |

## License

[MIT](LICENSE).

## Related tools & docs

- [OpenGrid](https://opengrid.us) — non-custodial automated grid trading; Solana is live via Jupiter.
- [Documentation](https://docs.opengrid.us/)
- [Free Solana Paper Leverage](https://opengrid.us/paper-leverage) — paper leverage on Solana devnet, reverse-engineered from Jupiter Perps.
- [Free Solana Paper Leverage guide](https://docs.opengrid.us/articles/92-free-solana-paper-leverage-jupiter-perps-devnet.html)
- [Perps liquidation calculator](https://docs.opengrid.us/tools/perps-liquidation-calculator.html)
- [Grid and perps formula cheat sheet](https://docs.opengrid.us/tools/grid-and-perps-formula-cheat-sheet.html)

Built by [OpenGrid](https://opengrid.us).


## Related OpenGrid Open-Source Tools

- [solana-paper-trading-mcp](https://github.com/aidenrichtwitter-glitch/solana-paper-trading-mcp) — free Solana paper trading for AI agents over MCP: paper grid bot + Jupiter Perps devnet paper leverage.
- [solana-jupiter-grid-bot](https://github.com/aidenrichtwitter-glitch/solana-jupiter-grid-bot) — paper-by-default Solana Jupiter grid trading bot starter with an offline grid spacing, break-even and fee calculator.
- [jupiter-perps-paper-trading](https://github.com/aidenrichtwitter-glitch/jupiter-perps-paper-trading) — Jupiter Perps devnet paper leverage toolkit with an offline liquidation, margin, borrow and PnL calculator.
