// cli.ts - the conductor. Commands:
//   node src/cli.ts once        one full cycle: snapshot -> two blind reads -> synthesis -> alert -> log
//   node src/cli.ts loop        the once cycle on an interval
//   node src/cli.ts scorecard   replay the ledger against what price actually did
// This engine produces research signals. It has no order code and never will.

import { loadConfig, configGaps } from "./config.ts";
import { buildSnapshots } from "./data/snapshot.ts";
import { candleSnapshot } from "./data/hyperliquid.ts";
import { claudeRead } from "./vendors/claude.ts";
import { grokRead } from "./vendors/grok.ts";
import { synthesize } from "./engine/synthesis.ts";
import { computeOutcomes, buildScorecard, renderScorecard } from "./engine/scorecard.ts";
import { decideAlert, deliverAlert } from "./alerts/discord.ts";
import { appendRow, readRows, lastAlerts } from "./log/store.ts";
import type { SignalLogRow } from "./types.ts";

const say = (s: string): void => console.log(s);

async function runOnce(flowWindowMs: number): Promise<void> {
  const cfg = loadConfig();
  for (const gap of configGaps(cfg)) say(`CONFIG: ${gap}`);

  say(`pulling live data (flow window ${Math.round(flowWindowMs / 1000)}s) for ${cfg.assets.join(", ")}...`);
  const bundle = await buildSnapshots(cfg, flowWindowMs);
  const prior = lastAlerts(readRows(cfg.log.dir));

  for (const snapshot of bundle.snapshots) {
    say(`\n=== ${snapshot.asset} @ ${snapshot.price.mid} ===`);
    say(`running both vendor passes concurrently (blind)...`);
    const [claude, grok] = await Promise.all([claudeRead(cfg, snapshot), grokRead(cfg, snapshot)]);
    say(`  claude: ${claude.ok ? `${claude.direction} conv ${claude.conviction.toFixed(2)} (${Math.round(claude.latencyMs / 1000)}s)` : `FAILED: ${claude.error}`}`);
    say(`  grok:   ${grok.ok ? `${grok.direction} conv ${grok.conviction.toFixed(2)} (${Math.round(grok.latencyMs / 1000)}s)` : `FAILED: ${grok.error}`}`);

    const { signal, confidenceParts } = synthesize(snapshot, claude, grok);
    say(`  SYNTHESIS: ${signal.direction.toUpperCase()}${signal.abstained ? " (abstained)" : ""} | confidence ${signal.confidence.toFixed(2)} | vendors ${signal.agreement}`);
    for (const r of signal.reasons) say(`    - ${r}`);

    const decision = decideAlert(signal, cfg, prior.get(signal.asset));
    let alert: SignalLogRow["alert"];
    if (decision.deliver) {
      const result = await deliverAlert(signal, cfg);
      alert = { delivered: result.delivered, channel: result.channel, reason: `${decision.reason}; ${result.reason}` };
      say(`  ALERT: ${result.delivered ? `delivered via ${result.channel}` : `delivery FAILED (${result.reason})`}`);
    } else {
      alert = { delivered: false, channel: "none", reason: decision.reason };
      say(`  ALERT: held (${decision.reason})`);
    }

    appendRow(cfg.log.dir, { signal, snapshot, confidenceParts, alert });
    say(`  logged ${signal.id.slice(0, 8)} to ${cfg.log.dir}\\signals.jsonl`);
  }
}

async function runScorecard(): Promise<void> {
  const cfg = loadConfig();
  const rows = readRows(cfg.log.dir);
  if (rows.length === 0) {
    say("no signals logged yet. Run: node src/cli.ts once");
    return;
  }
  const outcomes = await computeOutcomes(rows, (asset, s, e) => candleSnapshot(asset, "1h", s, e));
  say(renderScorecard(buildScorecard(rows, outcomes)));
}

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);
  const flowMs = (() => {
    const i = rest.indexOf("--flow-ms");
    return i >= 0 ? Math.max(5000, Number(rest[i + 1]) || 45000) : 45000;
  })();

  if (cmd === "once") {
    await runOnce(flowMs);
  } else if (cmd === "loop") {
    const cfg = loadConfig();
    const intervalMs = cfg.loop.intervalMinutes * 60000;
    say(`loop mode: one cycle every ${cfg.loop.intervalMinutes}m. Ctrl+C to stop.`);
    for (;;) {
      const started = Date.now();
      try {
        await runOnce(flowMs);
      } catch (err) {
        say(`cycle failed (loop continues): ${(err as Error).message}`);
      }
      const wait = Math.max(5000, intervalMs - (Date.now() - started));
      say(`\nnext cycle in ${Math.round(wait / 60000)}m...`);
      await new Promise((r) => setTimeout(r, wait));
    }
  } else if (cmd === "scorecard") {
    await runScorecard();
  } else if (cmd === "deliver") {
    // re deliver a logged signal through the real alert path (e.g. after the
    // webhook is configured, or to demonstrate delivery). Floor/cooldown are
    // deliberately bypassed: this is an explicit human request.
    const cfg = loadConfig();
    const id = rest.find((a) => !a.startsWith("--")) ?? "latest";
    const rows = readRows(cfg.log.dir);
    const row = id === "latest" ? rows[rows.length - 1] : rows.find((r) => r.signal.id.startsWith(id));
    if (!row) {
      say(`no logged signal matching "${id}"`);
      process.exitCode = 1;
      return;
    }
    const result = await deliverAlert(row.signal, cfg);
    say(`redelivered ${row.signal.id.slice(0, 8)} (${row.signal.asset} ${row.signal.direction}, conf ${row.signal.confidence.toFixed(2)}): ${result.delivered ? `via ${result.channel}` : `FAILED (${result.reason})`}`);
  } else {
    say("usage: node src/cli.ts <once|loop|scorecard|deliver [signalId|latest]> [--flow-ms 45000]");
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`fatal: ${(err as Error).stack ?? err}`);
  process.exitCode = 1;
});
