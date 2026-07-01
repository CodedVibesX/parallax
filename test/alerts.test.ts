import { test } from "node:test";
import assert from "node:assert/strict";
import { decideAlert, formatAlert } from "../src/alerts/discord.ts";
import { synthesize } from "../src/engine/synthesis.ts";
import { snap, read } from "./helpers.ts";
import type { ParallaxConfig } from "../src/config.ts";
import type { SignalLogRow } from "../src/types.ts";

const cfg = {
  alerts: { webhookUrl: null, confidenceFloor: 0.55, cooldownMinutes: 120, alwaysLogToFile: true },
} as ParallaxConfig;

const freshSignal = () => synthesize(snap(), read({ conviction: 0.9 }), read({ vendor: "grok", conviction: 0.9 })).signal;

const asDeliveredRow = (signal: ReturnType<typeof freshSignal>, minutesAgo: number): SignalLogRow => ({
  signal: { ...signal, createdAt: new Date(Date.now() - minutesAgo * 60000).toISOString() },
  snapshot: snap(),
  confidenceParts: [],
  alert: { delivered: true, channel: "file", reason: "test" },
});

test("no_trade signals are logged, never alerted", () => {
  const { signal } = synthesize(snap(), read({ direction: "no_trade" }), read({ vendor: "grok", direction: "no_trade" }));
  const d = decideAlert(signal, cfg, undefined);
  assert.equal(d.deliver, false);
});

test("below the confidence floor: held", () => {
  const signal = { ...freshSignal(), confidence: 0.5 };
  assert.equal(decideAlert(signal, cfg, undefined).deliver, false);
});

test("fresh confident directional signal: fires", () => {
  const signal = freshSignal();
  assert.ok(signal.confidence >= 0.55, "test premise: strong agree should clear the floor");
  assert.equal(decideAlert(signal, cfg, undefined).deliver, true);
});

test("cooldown: same direction within window is held", () => {
  const signal = freshSignal();
  const d = decideAlert(signal, cfg, asDeliveredRow(signal, 30));
  assert.equal(d.deliver, false);
  assert.match(d.reason, /cooldown/);
});

test("direction flip overrides cooldown", () => {
  const signal = freshSignal();
  const prior = asDeliveredRow({ ...signal, direction: "short" }, 30);
  const d = decideAlert(signal, cfg, prior);
  assert.equal(d.deliver, true);
  assert.match(d.reason, /flip/);
});

test("cooldown expiry: same direction fires again", () => {
  const signal = freshSignal();
  assert.equal(decideAlert(signal, cfg, asDeliveredRow(signal, 200)).deliver, true);
});

test("alert format carries reasons, invalidation line, and the research disclaimer", () => {
  const { content, embed } = formatAlert(freshSignal());
  assert.match(content, /LONG/);
  const desc = String(embed.description);
  assert.match(desc, /What would change this call/);
  assert.match(String((embed.footer as { text: string }).text), /signal research/);
});
