// synthesis.ts - two blind reads in, ONE call out. Deterministic, unit tested.
// Agreement strengthens. Disagreement is surfaced as information and forces
// abstention. Nothing is ever silently averaged.

import { randomUUID } from "node:crypto";
import type { Agreement, Direction, MarketSnapshot, SynthesizedSignal, VendorRead } from "../types.ts";
import { computeConfidence } from "./confidence.ts";

/** Conviction a lone directional read needs before a partial split follows it. */
export const PARTIAL_FOLLOW_THRESHOLD = 0.55;

export function classifyAgreement(claude: VendorRead | null, grok: VendorRead | null): Agreement {
  const c = claude?.ok ? claude : null;
  const g = grok?.ok ? grok : null;
  if (!c && !g) return "none";
  if (!c || !g) return "single_vendor";
  if (c.direction === g.direction) return "agree";
  if (c.direction === "no_trade" || g.direction === "no_trade") return "partial";
  return "disagree";
}

function tag(v: VendorRead, reason: string): string {
  return `[${v.vendor}] ${reason}`;
}

/** Top reasons for the alert: interleave vendors, strongest first, max 3. */
function topReasons(agreement: Agreement, ok: VendorRead[], direction: Direction): string[] {
  const relevant = ok.filter((v) => agreement !== "partial" || v.direction === direction || direction === "no_trade");
  const interleaved: string[] = [];
  for (let i = 0; i < 3; i++) {
    for (const v of relevant) {
      if (v.reasons[i]) interleaved.push(tag(v, v.reasons[i]));
    }
  }
  return interleaved.slice(0, 3);
}

export interface SynthesisResult {
  signal: SynthesizedSignal;
  confidenceParts: Array<{ rule: string; delta: number }>;
}

export function synthesize(
  snapshot: MarketSnapshot,
  claude: VendorRead | null,
  grok: VendorRead | null,
): SynthesisResult {
  const agreement = classifyAgreement(claude, grok);
  const ok = [claude, grok].filter((v): v is VendorRead => !!v && v.ok);

  // --- settle the direction
  let direction: Direction = "no_trade";
  let abstained = false;
  let abstainWhy = "";

  if (agreement === "agree") {
    direction = ok[0].direction;
  } else if (agreement === "partial") {
    const directional = ok.find((v) => v.direction !== "no_trade")!;
    if (directional.conviction >= PARTIAL_FOLLOW_THRESHOLD) {
      direction = directional.direction;
    } else {
      abstained = true;
      abstainWhy = `one vendor sees ${directional.direction} but only at conviction ${directional.conviction.toFixed(2)} while the other sees no trade`;
    }
  } else if (agreement === "disagree") {
    abstained = true;
    const c = ok.find((v) => v.vendor === "claude");
    const g = ok.find((v) => v.vendor === "grok");
    abstainWhy = `vendors disagree: claude says ${c?.direction}, grok says ${g?.direction}. Disagreement between independent models is information: the edge is not clear`;
  } else if (agreement === "single_vendor") {
    const only = ok[0];
    direction = only.direction; // may itself be no_trade
  } else {
    abstained = true;
    abstainWhy = "no vendor produced a valid read";
  }

  // Both vendors independently saying no_trade is a real, agreed no trade call,
  // not an abstention. Abstention = thin or conflicted evidence.
  const { confidence, parts } = computeConfidence(agreement, direction, claude, grok, snapshot);

  // --- reasons + invalidation
  const reasons = abstained
    ? [abstainWhy, ...topReasons(agreement, ok, direction)].filter(Boolean).slice(0, 3)
    : topReasons(agreement, ok, direction);

  const invalidations = ok
    .filter((v) => v.invalidation)
    .map((v) => `[${v.vendor}] ${v.invalidation}`);
  const whatWouldChange = abstained
    ? `A cleaner setup: ${invalidations.join(" | ") || "either vendor developing a confident, cited view"}`
    : invalidations.join(" | ") || "material change in flow, funding, or the cited news drivers";

  const horizonHours = ok.length > 0 ? Math.max(...ok.map((v) => v.horizonHours)) : 24;

  const signal: SynthesizedSignal = {
    id: randomUUID(),
    asset: snapshot.asset,
    createdAt: new Date().toISOString(),
    direction: abstained ? "no_trade" : direction,
    abstained,
    confidence,
    agreement,
    reasons,
    whatWouldChange,
    horizonHours,
    priceAtSignal: snapshot.price.mid,
    vendors: { claude, grok },
    streamHealth: snapshot.streamHealth,
  };
  return { signal, confidenceParts: parts };
}
