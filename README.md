# parallax

Two model vendors, three live data streams, one call. Claude and xAI Grok each read Hyperliquid on chain flow, live news, and price action independently, blind to each other; a synthesis step reconciles the two reads into one long, short, or no trade view per asset with calibrated confidence and an explicit abstain path, then fires a real time alert. Signal research, not financial advice. This engine has no order code and never will.

## A real alert, from a real run

Fired July 1, 2026 against live markets (full artifacts, inputs included, in `evals/run_2026_07_01/`):

```
ETH LONG | confidence 0.52 | vendors single vendor
1. [grok] 24h price +4.24% to mid 1636.7 with last 6 hourly closes ending 1631.5 after rise from 1616.8
2. [grok] live taker imbalance +0.159 notional weighted over 121 trades in 45s window
What would change this call: [grok] mid price trading below 1615.9
```

Same run, the other direction of honesty: forty minutes later the live flow flipped hard negative and the engine said no trade on all three assets, citing the exact numbers that changed its mind. Holding is a first class output here, not silence.

## Quickstart (under 2 minutes)

Needs Node 24 or newer. Zero runtime dependencies.

```
git clone <this repo> parallax
cd parallax
npm test
npm run once
```

`npm test` runs 36 tests over the deterministic core with no network and no model spend. `npm run once` runs one full live cycle: snapshot, both vendor passes, synthesis, alert decision, ledger append. Optional setup the engine will walk you through: `ANTHROPIC_API_KEY` for the Claude pass (otherwise it runs single vendor and says so), `DISCORD_WEBHOOK_URL` for Discord delivery (otherwise alerts land in `data/alerts.log`). Grok runs through a local bridge with no metered billing. `npm run loop` repeats the cycle hourly. `npm run scorecard` replays the ledger.

## The scorecard is the product

Every signal is appended to `data/signals.jsonl` with its full input snapshot, both vendors' raw outputs, the synthesis, the audited confidence math, and the alert decision. Nothing is ever rewritten or deleted. `npm run scorecard` replays the ledger against what price actually did: hit rate and average return by confidence band, by vendor agreement, and by horizon, with the worst calls printed first and an always long control over the exact same windows. If the engine does not beat the control, the scorecard says so. Losses stay on the record. The most common failure of this product category is fake performance claims; this ledger is the answer, and it starts honest by admitting when it is too young to know anything.

## Why cross vendor

A single model grading its own thesis drifts toward confidence, not correctness. Two frontier models from different vendors, given byte identical evidence and no sight of each other, fail differently. Agreement is a stronger signal than either alone; disagreement is surfaced as information (the call abstains and tells you both sides) rather than silently averaged away. Research across the space (see `research/COMPETITIVE_BRIEF.md`) found nobody doing this: existing tools are single model, or race models as separate accounts, or hide the logic entirely.

## What it reads

1. Hyperliquid public on chain flow: open interest, funding, 24h volume, plus a live WebSocket trade sample per cycle with notional weighted taker imbalance and whale prints above a configurable threshold. Read only, no keys, no auth.
2. News: free RSS feeds (CoinDesk, Cointelegraph, WSJ Markets by default), filtered per asset with macro awareness.
3. Price: hourly candles from the same public API, summarized into the brief both vendors see.

Every snapshot carries stream health notes. A degraded stream lowers confidence and is stated in the alert instead of being papered over.

## Honest limitations

* The ledger is young. There are no performance claims here and there will never be invented ones.
* Hyperliquid has no global public liquidation feed; the engine never labels a trade as a liquidation, and every snapshot says so. Liquidation context is a roadmap item (per wallet event subscriptions), not a shipped claim.
* The whale threshold defaults to one million dollars notional; quiet windows legitimately show zero whale prints.
* Grok's pass runs through a logged in local CLI bridge and can take minutes; it is the slow decorrelated pass by design.
* Confidence is capped at 0.95 and singles are capped at 0.70. You will never see 1.00, on purpose.
* This is signal research for one operator. It places no orders, holds no keys, and moves no funds.

## Layout

```
src/data/       hyperliquid.ts, flow.ts, news.ts, snapshot.ts
src/vendors/    prompt.ts (the one shared brief), claude.ts, grok.ts, parse.ts
src/engine/     synthesis.ts, confidence.ts, scorecard.ts
src/alerts/     discord.ts (floor, cooldowns, flips always fire)
src/log/        store.ts (append only JSONL ledger)
test/           36 tests, no network
research/       competitive brief + Hyperliquid API notes
evals/          committed real runs with full inputs
```

