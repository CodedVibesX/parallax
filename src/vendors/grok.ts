// grok.ts - vendor pass #2: xAI Grok through the free local bridge
// (tools/grok.mjs over the logged in grok CLI; no API key, no metered billing).
// Design: Grok is the slow decorrelated pass; calls can take minutes, so the
// timeout is generous and the engine runs both vendors concurrently.
// execFile with an argv array: no shell, no quoting hazards, read only.

import { execFile } from "node:child_process";
import type { MarketSnapshot, VendorRead } from "../types.ts";
import type { ParallaxConfig } from "../config.ts";
import { analystPrompt } from "./prompt.ts";
import { toVendorRead } from "./parse.ts";

const GROK_MODEL = "grok (local bridge)";

export async function grokRead(cfg: ParallaxConfig, snapshot: MarketSnapshot): Promise<VendorRead> {
  const started = Date.now();
  const fail = (error: string, raw = ""): VendorRead => ({
    vendor: "grok", model: GROK_MODEL, ok: false, direction: "no_trade",
    conviction: 0, reasons: [], risks: [], invalidation: "", horizonHours: 24,
    raw, latencyMs: Date.now() - started, error,
  });

  if (!cfg.grok.enabled) return fail("grok pass disabled in config");

  // The bridge already forces a JSON answer; --no-web keeps the read blind to
  // anything outside the shared snapshot (same information set as Claude).
  const prompt = analystPrompt(snapshot);

  return new Promise((resolve) => {
    execFile(
      "node",
      [cfg.grok.bridge, "json", prompt, "--no-web"],
      {
        timeout: cfg.grok.timeoutMs,
        maxBuffer: 64 * 1024 * 1024,
        windowsHide: true,
        cwd: cfg.root,
      },
      (err, stdout, stderr) => {
        if (err && !stdout) {
          resolve(fail(`grok bridge failed: ${err.message}${stderr ? ` | ${stderr.slice(0, 200)}` : ""}`));
          return;
        }
        const out = String(stdout).trim();
        if (!out) {
          resolve(fail("grok bridge returned empty output"));
          return;
        }
        resolve(toVendorRead("grok", GROK_MODEL, out, Date.now() - started));
      },
    );
  });
}
