// confidence.ts - the calibration math, fully deterministic and unit tested.
// Base ~0.4. Hard cap 0.95. Never 1.00. Every adjustment is a named, auditable rule.

import type { Agreement, MarketSnapshot, VendorRead } from "../types.ts";

export const BASE = 0.4;
export const HARD_CAP = 0.95;
export const FLOOR = 0.05;
export const SINGLE_VENDOR_CAP = 0.7;

export interface ConfidenceBreakdown {
  confidence: number;
  parts: Array<{ rule: string; delta: number }>;
}

/**
 * Deterministic confidence from the two reads + snapshot context.
 * direction is the SYNTHESIZED direction the caller settled on.
 */
export function computeConfidence(
  agreement: Agreement,
  direction: "long" | "short" | "no_trade",
  claude: VendorRead | null,
  grok: VendorRead | null,
  snapshot: MarketSnapshot,
): ConfidenceBreakdown {
  const parts: Array<{ rule: string; delta: number }> = [{ rule: "base", delta: BASE }];
  const ok = [claude, grok].filter((v): v is VendorRead => !!v && v.ok);

  // --- agreement structure
  if (agreement === "agree") {
    const weaker = Math.min(...ok.map((v) => v.conviction));
    parts.push({ rule: `agree, weighted by weaker conviction (${weaker.toFixed(2)})`, delta: 0.2 * weaker });
  } else if (agreement === "partial") {
    const directional = ok.find((v) => v.direction !== "no_trade");
    const conv = directional?.conviction ?? 0;
    parts.push({ rule: `partial agreement, directional conviction ${conv.toFixed(2)}`, delta: 0.1 * conv - 0.05 });
  } else if (agreement === "disagree") {
    parts.push({ rule: "vendors disagree on direction", delta: -0.15 });
  } else if (agreement === "single_vendor") {
    const only = ok[0];
    parts.push({ rule: `single vendor (${only?.vendor}), conviction ${only?.conviction.toFixed(2)}`, delta: 0.1 * (only?.conviction ?? 0) });
  } else {
    parts.push({ rule: "no vendor read available", delta: -0.35 });
  }

  // --- evidence depth: distinct cited reasons across ok reads (max +0.06)
  const reasonCount = new Set(ok.flatMap((v) => v.reasons.map((r) => r.toLowerCase().trim()))).size;
  const evidence = Math.min(reasonCount, 3) * 0.02;
  if (evidence > 0) parts.push({ rule: `${reasonCount} distinct cited reasons`, delta: evidence });

  // --- live flow alignment (only for directional calls)
  const imb = snapshot.flow.takerImbalance;
  if (direction !== "no_trade" && imb !== null && Math.abs(imb) >= 0.3) {
    const aligned = (direction === "long" && imb > 0) || (direction === "short" && imb < 0);
    parts.push({
      rule: `taker imbalance ${imb.toFixed(2)} ${aligned ? "aligns with" : "fights"} the call`,
      delta: aligned ? 0.03 : -0.05,
    });
  }

  // --- crowded funding against the call
  if (direction !== "no_trade" && snapshot.flow.fundingExtreme && snapshot.flow.fundingHourly !== null) {
    const crowdedSameSide =
      (direction === "long" && snapshot.flow.fundingHourly > 0) ||
      (direction === "short" && snapshot.flow.fundingHourly < 0);
    if (crowdedSameSide) parts.push({ rule: "funding extreme: the call joins a crowded side", delta: -0.05 });
  }

  // --- degraded streams
  const health = snapshot.streamHealth;
  const dead = [health.hyperliquid, health.price, health.news].filter((x) => !x).length;
  if (dead > 0) parts.push({ rule: `${dead} data stream(s) degraded`, delta: -0.05 * dead });

  // --- sum, then structural caps
  let confidence = parts.reduce((acc, p) => acc + p.delta, 0);
  if (agreement === "single_vendor") confidence = Math.min(confidence, SINGLE_VENDOR_CAP);
  confidence = Math.max(FLOOR, Math.min(HARD_CAP, confidence));

  return { confidence, parts };
}
