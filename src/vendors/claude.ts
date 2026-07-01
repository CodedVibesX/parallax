// claude.ts - vendor pass #1: the Claude API, called raw (zero deps).
// Engine default model is a config knob (claude-opus-4-8). Missing key is a
// graceful single vendor degradation, never a crash.

import type { MarketSnapshot, VendorRead } from "../types.ts";
import type { ParallaxConfig } from "../config.ts";
import { analystPrompt } from "./prompt.ts";
import { toVendorRead } from "./parse.ts";

const API_URL = "https://api.anthropic.com/v1/messages";

export async function claudeRead(cfg: ParallaxConfig, snapshot: MarketSnapshot): Promise<VendorRead> {
  const started = Date.now();
  const fail = (error: string): VendorRead => ({
    vendor: "claude", model: cfg.claude.model, ok: false, direction: "no_trade",
    conviction: 0, reasons: [], risks: [], invalidation: "", horizonHours: 24,
    raw: "", latencyMs: Date.now() - started, error,
  });

  if (!cfg.claude.apiKey) {
    return fail("ANTHROPIC_API_KEY not set; Claude pass skipped");
  }

  try {
    const res = await fetch(API_URL, {
      method: "POST",
      headers: {
        "x-api-key": cfg.claude.apiKey,
        "anthropic-version": "2023-06-01",
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: cfg.claude.model,
        max_tokens: cfg.claude.maxTokens,
        messages: [{ role: "user", content: analystPrompt(snapshot) }],
      }),
      signal: AbortSignal.timeout(120000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      return fail(`claude API HTTP ${res.status}: ${body.slice(0, 300)}`);
    }
    const data = (await res.json()) as { content?: Array<{ type: string; text?: string }> };
    const text = (data.content ?? [])
      .filter((b) => b.type === "text" && b.text)
      .map((b) => b.text)
      .join("\n");
    if (!text) return fail("claude API returned no text content");
    return toVendorRead("claude", cfg.claude.model, text, Date.now() - started);
  } catch (err) {
    return fail(`claude call failed: ${(err as Error).message}`);
  }
}
