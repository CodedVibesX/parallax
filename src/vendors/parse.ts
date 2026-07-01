// parse.ts - robust vendor output -> VendorRead. A model that returns garbage
// yields ok:false, never a fabricated read.

import type { Direction, VendorRead } from "../types.ts";

const DIRECTIONS: Direction[] = ["long", "short", "no_trade"];

/** Extract the first balanced top level JSON object from text (fences, prose tolerated). */
export function extractJson(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (esc) { esc = false; continue; }
    if (ch === "\\") { if (inStr) esc = true; continue; }
    if (ch === '"') { inStr = !inStr; continue; }
    if (inStr) continue;
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(text.slice(start, i + 1)) as Record<string, unknown>;
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

const clamp01 = (n: number): number => Math.max(0, Math.min(1, n));

export function toVendorRead(
  vendor: "claude" | "grok",
  model: string,
  raw: string,
  latencyMs: number,
): VendorRead {
  const bad = (error: string): VendorRead => ({
    vendor, model, ok: false, direction: "no_trade", conviction: 0,
    reasons: [], risks: [], invalidation: "", horizonHours: 24, raw, latencyMs, error,
  });

  const obj = extractJson(raw);
  if (!obj) return bad("no parseable JSON in vendor output");

  const direction = obj.direction as Direction;
  if (!DIRECTIONS.includes(direction)) return bad(`invalid direction: ${String(obj.direction)}`);

  const conviction = Number(obj.conviction);
  if (Number.isNaN(conviction)) return bad("conviction is not a number");

  const reasons = Array.isArray(obj.reasons) ? obj.reasons.map(String).filter(Boolean) : [];
  if (direction !== "no_trade" && reasons.length === 0) return bad("directional read with zero cited reasons");

  return {
    vendor,
    model,
    ok: true,
    direction,
    conviction: clamp01(conviction),
    reasons,
    risks: Array.isArray(obj.risks) ? obj.risks.map(String).filter(Boolean) : [],
    invalidation: String(obj.invalidation ?? ""),
    horizonHours: Number(obj.horizonHours) > 0 ? Number(obj.horizonHours) : 24,
    raw,
    latencyMs,
  };
}
