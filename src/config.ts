// config.ts - layered config: defaults <- config.json (gitignored) <- env vars.
// No secrets ever live in the repo. Missing key = the engine tells you exactly what to set.

import { readFileSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

export interface ParallaxConfig {
  assets: string[];
  claude: { model: string; maxTokens: number; apiKey: string | null };
  grok: { bridge: string; timeoutMs: number; enabled: boolean };
  news: { feeds: string[]; maxItemsPerFeed: number; maxAgeHours: number };
  flow: { whaleNotionalMinUsd: number; tradeLookbackMinutes: number; fundingExtremeHourlyRate: number };
  alerts: { webhookUrl: string | null; confidenceFloor: number; cooldownMinutes: number; alwaysLogToFile: boolean };
  loop: { intervalMinutes: number };
  log: { dir: string };
  root: string;
}

const DEFAULTS = {
  assets: ["BTC", "ETH", "SOL"],
  claude: { model: "claude-opus-4-8", maxTokens: 1500, apiKeyEnv: "ANTHROPIC_API_KEY" },
  grok: { bridge: "../tools/grok.mjs", timeoutMs: 480000, enabled: true },
  news: {
    feeds: [
      "https://www.coindesk.com/arc/outboundfeeds/rss/",
      "https://cointelegraph.com/rss",
      "https://feeds.a.dj.com/rss/RSSMarketsMain.xml",
    ],
    maxItemsPerFeed: 12,
    maxAgeHours: 24,
  },
  flow: { whaleNotionalMinUsd: 1_000_000, tradeLookbackMinutes: 60, fundingExtremeHourlyRate: 0.0004 },
  alerts: { webhookEnv: "DISCORD_WEBHOOK_URL", confidenceFloor: 0.55, cooldownMinutes: 120, alwaysLogToFile: true },
  loop: { intervalMinutes: 60 },
  log: { dir: "data" },
};

function deepMerge<T>(base: T, over: Partial<T> | undefined): T {
  if (!over) return base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(over)) {
    const cur = out[k];
    if (v && typeof v === "object" && !Array.isArray(v) && cur && typeof cur === "object" && !Array.isArray(cur)) {
      out[k] = deepMerge(cur, v as Record<string, unknown>);
    } else if (v !== undefined) {
      out[k] = v;
    }
  }
  return out as T;
}

export function loadConfig(): ParallaxConfig {
  const userPath = resolve(ROOT, "config.json");
  let user: Record<string, unknown> = {};
  if (existsSync(userPath)) {
    user = JSON.parse(readFileSync(userPath, "utf-8"));
  }
  const merged = deepMerge(DEFAULTS as unknown as Record<string, unknown>, user) as typeof DEFAULTS;

  const apiKey = process.env[merged.claude.apiKeyEnv] ?? null;
  const webhookUrl = process.env[merged.alerts.webhookEnv] ?? null;

  return {
    assets: merged.assets,
    claude: { model: merged.claude.model, maxTokens: merged.claude.maxTokens, apiKey },
    grok: {
      bridge: resolve(ROOT, merged.grok.bridge),
      timeoutMs: merged.grok.timeoutMs,
      enabled: merged.grok.enabled,
    },
    news: merged.news,
    flow: merged.flow,
    alerts: {
      webhookUrl,
      confidenceFloor: merged.alerts.confidenceFloor,
      cooldownMinutes: merged.alerts.cooldownMinutes,
      alwaysLogToFile: merged.alerts.alwaysLogToFile,
    },
    loop: merged.loop,
    log: { dir: resolve(ROOT, merged.log.dir) },
    root: ROOT,
  };
}

/** Human instructions for anything missing, printed at startup. Never throws. */
export function configGaps(cfg: ParallaxConfig): string[] {
  const gaps: string[] = [];
  if (!cfg.claude.apiKey) {
    gaps.push(
      "ANTHROPIC_API_KEY is not set. The Claude vendor pass will be skipped. Set it with: setx ANTHROPIC_API_KEY \"sk-ant-...\" (new shell) or $env:ANTHROPIC_API_KEY=\"sk-ant-...\" (this shell).",
    );
  }
  if (!cfg.alerts.webhookUrl) {
    gaps.push(
      "DISCORD_WEBHOOK_URL is not set. Alerts fall back to data/alerts.log. Create a webhook in your private Discord channel (Server Settings > Integrations > Webhooks) and set $env:DISCORD_WEBHOOK_URL.",
    );
  }
  return gaps;
}
