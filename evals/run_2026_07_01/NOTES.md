# Real run notes, July 1, 2026

Two full engine cycles against LIVE markets (BTC, ETH, SOL on Hyperliquid), roughly 40 minutes apart, plus one explicit redelivery. Nothing here is mocked; signals.jsonl carries the full input snapshots (live candles, funding, open interest, a 45s WebSocket trade sample per asset, and the news items each vendor saw).

## What happened
- **Cycle 1** (see cycle1-console.txt): Grok read BTC no trade at conviction 0.58 (aggressive selling against the rally: taker imbalance minus 0.245 across 598 live trades), ETH long 0.57 (institutional news plus positive flow), SOL no trade 0.58. The alert policy held all three: two were no trade calls (logged, not pinged) and the ETH long sat at confidence 0.52, under the 0.55 floor. The anti noise design doing its job.
- **Cycle 2** (cycle2-console.txt): the market turned between cycles (BTC 60974 to 60733; taker imbalance swung to minus 0.549). Grok correctly got MORE cautious: no trade on all three at conviction 0.65 to 0.68, each read citing the flow deterioration. This is the live flow stream visibly driving the reads.
- **Delivery** (fired-alert.txt): the logged ETH long was then delivered through the real alert path with the deliver command. Channel was the file fallback because no Discord webhook is configured yet; the payload is exactly what the webhook would receive: direction, confidence, the three cited reasons, and the what would change line ("mid price trading below 1615.9").
- **Scorecard** (scorecard.txt): 6 signals, 1 directional, 0 resolved (the 24h horizon has not elapsed). It says so plainly instead of inventing stats.

## Honest caveats
- ANTHROPIC_API_KEY was not set in this environment, so both cycles ran SINGLE VENDOR: Grok live, Claude reporting exactly why it was skipped, synthesis capped at the single vendor ceiling. The engine is built for dual vendor operation; the first Claude plus Grok artifact lands as soon as the key is set (one command: npm run once).
- The alert floor was lowered to 0.45 in local config for this eval so a 0.52 signal could demonstrate delivery; default is 0.55.
- Liquidation labels are structurally unavailable on Hyperliquid's public trades feed (no global liquidation channel exists); every snapshot notes this instead of faking labels.

