# HANDOFF - parallax (working title, needs your approval)

Written by Code-Light (Fable 5 builder session), 2026-07-01. Status at handoff: engine complete, 36 tests green, two real cycles run against live markets, ledger seeded, local repo with staged commits. Not published anywhere (house rule: you gate every publish).

## What works, end to end (all verified live)
- **Data layer**: Hyperliquid REST (ctx, candles) + public WebSocket flow sampling (598 BTC trades in one 45s window) + 3 RSS news feeds, fused into one MarketSnapshot per asset with per stream health notes. All real, zero mocks.
- **Two blind vendor passes**: identical brief, byte for byte. Claude via raw Messages API (model = config knob, default claude-opus-4-8). Grok via your free local bridge (`tools/grok.mjs`), `--no-web` so both see the same information set. Malformed output becomes ok:false, never a fabricated read.
- **Synthesis**: agree strengthens (weighted by the weaker conviction), disagree forces abstention and says so, partial follows only a confident lone read, single vendor capped at 0.70. Confidence: base 0.40, hard cap 0.95, every adjustment a named auditable rule logged with the signal.
- **Alerts**: floor + cooldown + flips always fire. Discord webhook when set; real file fallback (data/alerts.log) when not.
- **Ledger + scorecard**: append only JSONL with full input snapshots; scorecard replays outcomes against real candles with an always long control, per band/agreement/horizon splits, losses kept.

## What is unfinished / waiting on you
1. **ANTHROPIC_API_KEY** is not set in the environment, so the two live cycles ran single vendor (Grok real, Claude reporting exactly why it was skipped). Set the key and run `npm run once` for the first full dual vendor artifact:
   `setx ANTHROPIC_API_KEY "sk-ant-..."` then open a new shell.
2. **DISCORD_WEBHOOK_URL** not set; alerts currently land in data/alerts.log (real delivery, file channel). Create a webhook in your private channel and set the env var for Discord delivery.
3. **Name approval**: "parallax" is the working title (two vantage points reveal depth one eye cannot). Approve or rename before any publish.
4. **Publish decision**: local repo only, no remote. Your call, your push.
5. Liquidation stream: there is NO global public liquidation feed on Hyperliquid (verified against docs). Current design never fakes liq labels (honesty note rides in every snapshot). Next step if wanted: per whale address userEvents subscriptions, or the QuickNode gRPC reference pattern (research/HL_API_NOTES.md).

## What I would do next
- Set the key, run 2 to 3 dual vendor cycles a day for a week, then `npm run scorecard` for the first honest stats (including the control comparison).
- Wire `oiChange24hPct` (needs OI history across cycles; the field exists, currently null and disclosed as such).
- Add per whale address tracking for the biggest HL accounts (positions are public; that IS the transparency edge).
- A verdict card visual pass, later, as its own thing.

## Exact commands
```
cd "C:\Users\lawre\Documents\Claude\Projects\Code-Light\parallax"
npm test              runs the 36 test suite, no network, no spend
npm run once          one full cycle: live data, both vendors, synthesis, alert, ledger
npm run loop          the same cycle every 60 minutes (config.loop.intervalMinutes)
npm run scorecard     replay the ledger against what price actually did
```
Local config: copy `config.example.json` to `config.json` (gitignored). The eval run used a lowered alert floor (0.45) to demonstrate delivery; delete config.json or raise the floor back to 0.55 for quiet operation.

## House rules honored
No order code anywhere. No X automation. No secrets in the repo. No fabricated stats. Root folder untouched by git. Other reps untouched.


