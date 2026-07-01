// discord.ts - real alert delivery with the anti noise rules users actually
// asked for: a confidence floor, per asset cooldowns, and flips always fire.
// No webhook configured -> alerts append to data/alerts.log so nothing is lost.

import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { SignalLogRow, SynthesizedSignal } from "../types.ts";
import type { ParallaxConfig } from "../config.ts";

export interface AlertDecision {
  deliver: boolean;
  reason: string;
}

/**
 * Anti noise policy:
 * - directional signals below the confidence floor: log only
 * - no_trade / abstain signals: log only (visible in the scorecard, not pinged)
 * - same asset alerted within cooldown AND direction unchanged: log only
 * - a direction FLIP always fires, cooldown or not
 */
export function decideAlert(
  signal: SynthesizedSignal,
  cfg: ParallaxConfig,
  lastDelivered: SignalLogRow | undefined,
  now = Date.now(),
): AlertDecision {
  if (signal.direction === "no_trade") {
    return { deliver: false, reason: signal.abstained ? "abstained: logged, not alerted" : "agreed no trade: logged, not alerted" };
  }
  if (signal.confidence < cfg.alerts.confidenceFloor) {
    return { deliver: false, reason: `confidence ${signal.confidence.toFixed(2)} below floor ${cfg.alerts.confidenceFloor}` };
  }
  if (lastDelivered) {
    const ageMin = (now - Date.parse(lastDelivered.signal.createdAt)) / 60000;
    const flipped = lastDelivered.signal.direction !== signal.direction;
    if (!flipped && ageMin < cfg.alerts.cooldownMinutes) {
      return { deliver: false, reason: `cooldown: same direction alerted ${Math.round(ageMin)}m ago (< ${cfg.alerts.cooldownMinutes}m)` };
    }
    if (flipped) return { deliver: true, reason: "direction flip: overrides cooldown" };
  }
  return { deliver: true, reason: "passed floor + cooldown" };
}

const DIR_LABEL: Record<string, string> = { long: "LONG", short: "SHORT", no_trade: "NO TRADE" };
const DIR_COLOR: Record<string, number> = { long: 0x2ecc71, short: 0xe74c3c, no_trade: 0x95a5a6 };

export function formatAlert(signal: SynthesizedSignal): { content: string; embed: Record<string, unknown> } {
  const health = signal.streamHealth;
  const degraded = !health.hyperliquid || !health.price || !health.news;
  const title = `${signal.asset} ${DIR_LABEL[signal.direction]} | confidence ${signal.confidence.toFixed(2)} | vendors ${signal.agreement.replace("_", " ")}`;
  const lines = [
    ...signal.reasons.map((r, i) => `${i + 1}. ${r}`),
    "",
    `What would change this call: ${signal.whatWouldChange}`,
  ];
  if (degraded) lines.push("", `DATA WARNING: degraded streams (hl=${health.hyperliquid} price=${health.price} news=${health.news})`);

  return {
    content: `**${title}**`,
    embed: {
      title,
      description: lines.join("\n").slice(0, 3900),
      color: DIR_COLOR[signal.direction],
      fields: [
        { name: "price at signal", value: String(signal.priceAtSignal), inline: true },
        { name: "horizon", value: `${signal.horizonHours}h`, inline: true },
        { name: "signal id", value: signal.id.slice(0, 8), inline: true },
      ],
      footer: { text: "parallax | signal research, not financial advice | no orders are ever placed" },
      timestamp: signal.createdAt,
    },
  };
}

export interface DeliveryResult {
  delivered: boolean;
  channel: "discord" | "file" | "none";
  reason: string;
}

export async function deliverAlert(signal: SynthesizedSignal, cfg: ParallaxConfig): Promise<DeliveryResult> {
  const { content, embed } = formatAlert(signal);

  if (cfg.alerts.webhookUrl) {
    try {
      const res = await fetch(cfg.alerts.webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ content, embeds: [embed] }),
        signal: AbortSignal.timeout(15000),
      });
      if (res.ok) return { delivered: true, channel: "discord", reason: "webhook 2xx" };
      return { delivered: false, channel: "none", reason: `webhook HTTP ${res.status}` };
    } catch (err) {
      return { delivered: false, channel: "none", reason: `webhook failed: ${(err as Error).message}` };
    }
  }

  // fallback: the alert is real, the channel is a file until the webhook exists
  mkdirSync(cfg.log.dir, { recursive: true });
  appendFileSync(
    join(cfg.log.dir, "alerts.log"),
    `${signal.createdAt} | ${content}\n${(embed.description as string) ?? ""}\n---\n`,
    "utf-8",
  );
  return { delivered: true, channel: "file", reason: "no webhook set: appended to data/alerts.log" };
}
