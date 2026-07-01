import { test } from "node:test";
import assert from "node:assert/strict";
import { priceAtHorizon, signedReturnPct, computeOutcomes, buildScorecard } from "../src/engine/scorecard.ts";
import { snap, read } from "./helpers.ts";
import { synthesize } from "../src/engine/synthesis.ts";
import type { Candle, SignalLogRow } from "../src/types.ts";

const candle = (t: number, c: number): Candle => ({ t, o: c, h: c, l: c, c, v: 1 });

test("priceAtHorizon picks the bar that CLOSES at/after the horizon", () => {
  const h = Date.parse("2026-07-01T12:00:00Z");
  const candles = [candle(h - 7200e3, 100), candle(h - 3600e3, 101), candle(h, 102), candle(h + 3600e3, 103)];
  // the bar opening at h-1h closes exactly ON the horizon: that close IS the price at h
  assert.equal(priceAtHorizon(candles, h), 101);
});

test("priceAtHorizon: history short of the horizon returns null, never guesses", () => {
  const h = Date.parse("2026-07-01T12:00:00Z");
  assert.equal(priceAtHorizon([candle(h - 7200e3, 100)], h), null);
});

test("signedReturnPct: shorts invert", () => {
  assert.equal(signedReturnPct("long", 100, 110), 10);
  assert.equal(signedReturnPct("short", 100, 110), -10);
  assert.equal(signedReturnPct("short", 100, 90), 10);
});

function loggedRow(direction: "long" | "short" | "no_trade", priceAt: number, hoursAgo: number): SignalLogRow {
  const base = synthesize(
    snap(),
    read({ direction, conviction: 0.8 }),
    read({ vendor: "grok", direction, conviction: 0.8 }),
  );
  return {
    signal: {
      ...base.signal,
      direction,
      priceAtSignal: priceAt,
      horizonHours: 1,
      createdAt: new Date(Date.now() - hoursAgo * 3600e3).toISOString(),
    },
    snapshot: snap(),
    confidenceParts: base.confidenceParts,
    alert: { delivered: false, channel: "none", reason: "test" },
  };
}

test("outcomes + scorecard: hits, losses, control, pending all honest", async () => {
  const rows = [
    loggedRow("long", 100, 5),   // resolved: price went to 105 -> +5% hit
    loggedRow("short", 100, 5),  // resolved: price went to 105 -> -5% loss
    loggedRow("long", 100, 0),   // horizon not reached -> pending
    loggedRow("no_trade", 100, 5),
  ];
  const fetcher = async (_asset: string, s: number, _e: number): Promise<Candle[]> => [candle(s + 3600e3, 105)];
  const outcomes = await computeOutcomes(rows, fetcher);
  const sc = buildScorecard(rows, outcomes);

  assert.equal(sc.totalSignals, 4);
  assert.equal(sc.directional, 3);
  assert.equal(sc.noTrade, 1);
  assert.equal(sc.resolved, 2);
  assert.equal(sc.pending, 1);
  assert.equal(sc.hitRate, 0.5); // one hit one loss - the loss STAYS on the record
  assert.equal(sc.avgReturnPct, 0); // +5 and -5
  assert.equal(sc.controlAlwaysLong.hitRate, 1); // control went up in both windows
  assert.ok(sc.worstCalls.length > 0 && (sc.worstCalls[0].returnPct as number) < 0);
});

test("empty ledger renders without lying", () => {
  const sc = buildScorecard([], []);
  assert.equal(sc.totalSignals, 0);
  assert.equal(sc.hitRate, null);
});
