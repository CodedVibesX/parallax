// prompt.ts - the ONE analyst brief both vendors receive, byte for byte.
// Blindness is structural: same input, zero mention of the other vendor's read.

import type { MarketSnapshot } from "../types.ts";

const fmtUsd = (n: number | null): string =>
  n === null ? "unavailable" : `$${Math.round(n).toLocaleString("en-US")}`;

const pct = (n: number | null, digits = 2): string =>
  n === null ? "unavailable" : `${n >= 0 ? "+" : ""}${n.toFixed(digits)}%`;

const age = (iso: string, now: number): string => {
  const h = (now - Date.parse(iso)) / 3600e3;
  return h < 1 ? `${Math.round(h * 60)}m ago` : `${h.toFixed(1)}h ago`;
};

/** Compact, complete, honest serialization of the snapshot for an LLM analyst. */
export function snapshotBrief(s: MarketSnapshot): string {
  const now = Date.parse(s.takenAt);
  const lines: string[] = [];

  lines.push(`ASSET: ${s.asset} perpetual on Hyperliquid`);
  lines.push(`SNAPSHOT TIME: ${s.takenAt}`);
  lines.push("");
  lines.push("PRICE");
  lines.push(`  mid ${s.price.mid} | 1h ${pct(s.price.change1hPct)} | 24h ${pct(s.price.change24hPct)}`);
  const c = s.price.candles1h;
  if (c.length >= 7) {
    const lastSix = c.slice(-7, -1).map((x) => x.c).join(" -> ");
    const hi = Math.max(...c.map((x) => x.h));
    const lo = Math.min(...c.map((x) => x.l));
    lines.push(`  last 6 hourly closes: ${lastSix}`);
    lines.push(`  25h range: ${lo} to ${hi}`);
  }
  lines.push("");
  lines.push("ON CHAIN FLOW (Hyperliquid public data)");
  lines.push(`  open interest ${fmtUsd(s.flow.openInterestUsd)} | 24h volume ${fmtUsd(s.flow.dayNotionalVolumeUsd)}`);
  lines.push(
    `  funding ${s.flow.fundingHourly ?? "unavailable"}/hr (${pct(s.flow.fundingAnnualizedPct, 1)} annualized)${s.flow.fundingExtreme ? " EXTREME" : ""}`,
  );
  lines.push(
    `  live taker imbalance ${s.flow.takerImbalance === null ? "unavailable" : (s.flow.takerImbalance >= 0 ? "+" : "") + s.flow.takerImbalance.toFixed(3)} (notional weighted; +1 all aggressive buys, -1 all aggressive sells)`,
  );
  if (s.flow.whaleTrades.length > 0) {
    lines.push(`  whale trades in sample window (largest first):`);
    for (const w of s.flow.whaleTrades.slice(0, 8)) {
      lines.push(`    ${w.side.toUpperCase()} ${fmtUsd(w.notionalUsd)} @ ${w.price}`);
    }
  } else {
    lines.push("  whale trades in sample window: none above threshold");
  }
  lines.push("");
  lines.push("NEWS (last 24h, most relevant first)");
  if (s.news.length === 0) lines.push("  none relevant");
  for (const n of s.news) lines.push(`  [${n.source}] ${n.title} (${age(n.publishedAt, now)})`);
  lines.push("");
  lines.push("DATA HEALTH");
  lines.push(
    `  hyperliquid=${s.streamHealth.hyperliquid} price=${s.streamHealth.price} news=${s.streamHealth.news}`,
  );
  for (const note of s.streamHealth.notes) lines.push(`  note: ${note}`);
  return lines.join("\n");
}

/** The full analyst prompt around the brief. Identical for both vendors. */
export function analystPrompt(s: MarketSnapshot): string {
  return `You are one of two independent market analysts. You cannot see the other analyst and must not speculate about their view. Read the data, form YOUR OWN view.

${snapshotBrief(s)}

YOUR TASK
Produce a directional read for ${s.asset} over the next 24 hours: long, short, or no_trade.

RULES
1. Every reason must cite a specific number or item from the data above. No outside knowledge of price levels you cannot see here.
2. If the evidence is thin, conflicted, or the data health notes matter, say no_trade. A clear no_trade is a valid, complete answer. Never force a direction.
3. conviction is YOUR honest 0 to 1 self assessment. Calibrate: 0.5 means you would expect to be right barely more than a coin flip.
4. horizonHours is the window your read applies to (default 24).
5. invalidation: the specific observable thing that would flip or void your read.

OUTPUT
Reply with ONLY this JSON, no prose before or after:
{"direction":"long|short|no_trade","conviction":0.0,"reasons":["...","...","..."],"risks":["..."],"invalidation":"...","horizonHours":24}`;
}
