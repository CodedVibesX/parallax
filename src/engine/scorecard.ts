// scorecard.ts - the honest ledger. Replays every logged signal against what
// price actually did next. Losses included. Nothing capped, nothing deleted.
// Includes an "always long" control over the SAME windows: if the engine does
// not beat the control, the scorecard says so. That is the product working.

import type { Candle, Direction, OutcomeRow, Scorecard, SignalLogRow } from "../types.ts";

export type CandleFetcher = (asset: string, startMs: number, endMs: number) => Promise<Candle[]>;

/**
 * Price at the horizon = close of the first hourly bar whose close time is at
 * or after the horizon. A bar opening at t closes at t + 3600e3; the bar
 * ending exactly ON the horizon is the honest "price at horizon".
 */
export function priceAtHorizon(candles: Candle[], horizonMs: number): number | null {
  let best: Candle | null = null;
  for (const c of candles) {
    const closeTime = c.t + 3600e3;
    if (closeTime >= horizonMs) {
      if (!best || c.t < best.t) best = c;
    }
  }
  return best ? best.c : null;
}

export function signedReturnPct(direction: Direction, entry: number, exit: number): number {
  const raw = ((exit - entry) / entry) * 100;
  return direction === "short" ? -raw : raw;
}

export async function computeOutcomes(rows: SignalLogRow[], fetch: CandleFetcher): Promise<OutcomeRow[]> {
  const out: OutcomeRow[] = [];
  for (const row of rows) {
    const s = row.signal;
    const created = Date.parse(s.createdAt);
    const horizonMs = created + s.horizonHours * 3600e3;
    let exit: number | null = null;
    if (Date.now() >= horizonMs) {
      try {
        const candles = await fetch(s.asset, horizonMs - 2 * 3600e3, horizonMs + 2 * 3600e3);
        exit = priceAtHorizon(candles, horizonMs);
      } catch {
        exit = null; // data unavailable now; row stays pending, never guessed
      }
    }
    const directional = s.direction !== "no_trade";
    const ret = directional && exit !== null ? signedReturnPct(s.direction, s.priceAtSignal, exit) : null;
    out.push({
      signalId: s.id,
      asset: s.asset,
      direction: s.direction,
      confidence: s.confidence,
      agreement: s.agreement,
      createdAt: s.createdAt,
      horizonHours: s.horizonHours,
      priceAtSignal: s.priceAtSignal,
      priceAtHorizon: exit,
      returnPct: ret,
      hit: ret === null ? null : ret > 0,
    });
  }
  return out;
}

const rate = (xs: boolean[]): number | null => (xs.length ? xs.filter(Boolean).length / xs.length : null);
const avg = (xs: number[]): number | null => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const band = (c: number): string => (c < 0.5 ? "0.40 to 0.49" : c < 0.6 ? "0.50 to 0.59" : c < 0.7 ? "0.60 to 0.69" : c < 0.8 ? "0.70 to 0.79" : "0.80 plus");

export function buildScorecard(rows: SignalLogRow[], outcomes: OutcomeRow[]): Scorecard {
  const directionalRows = outcomes.filter((o) => o.direction !== "no_trade");
  const resolved = directionalRows.filter((o) => o.hit !== null);
  const hits = resolved.map((o) => o.hit as boolean);
  const rets = resolved.map((o) => o.returnPct as number);

  // control: always long, same asset, same window
  const controlRets = resolved.map((o) =>
    signedReturnPct("long", o.priceAtSignal, o.priceAtHorizon as number),
  );

  const groupBy = <K extends string | number>(key: (o: OutcomeRow) => K) => {
    const m = new Map<K, OutcomeRow[]>();
    for (const o of resolved) {
      const k = key(o);
      m.set(k, [...(m.get(k) ?? []), o]);
    }
    return [...m.entries()].map(([k, os]) => ({
      k,
      n: os.length,
      hitRate: rate(os.map((o) => o.hit as boolean)),
      avgReturnPct: avg(os.map((o) => o.returnPct as number)),
    }));
  };

  const sortedByReturn = [...resolved].sort((a, b) => (a.returnPct as number) - (b.returnPct as number));

  return {
    generatedAt: new Date().toISOString(),
    totalSignals: rows.length,
    directional: directionalRows.length,
    noTrade: outcomes.filter((o) => o.direction === "no_trade").length,
    abstained: rows.filter((r) => r.signal.abstained).length,
    resolved: resolved.length,
    pending: directionalRows.length - resolved.length,
    hitRate: rate(hits),
    avgReturnPct: avg(rets),
    controlAlwaysLong: { hitRate: rate(controlRets.map((r) => r > 0)), avgReturnPct: avg(controlRets) },
    byConfidenceBand: groupBy((o) => band(o.confidence)).map(({ k, ...rest }) => ({ band: k as string, ...rest })),
    byAgreement: groupBy((o) => o.agreement).map(({ k, ...rest }) => ({ agreement: k as OutcomeRow["agreement"], ...rest })),
    byHorizon: groupBy((o) => o.horizonHours).map(({ k, ...rest }) => ({ horizonHours: k as number, ...rest })),
    worstCalls: sortedByReturn.slice(0, 3),
    bestCalls: sortedByReturn.slice(-3).reverse(),
  };
}

export function renderScorecard(sc: Scorecard): string {
  const pct = (n: number | null): string => (n === null ? "n/a" : `${(n * 100).toFixed(0)}%`);
  const ret = (n: number | null): string => (n === null ? "n/a" : `${n >= 0 ? "+" : ""}${n.toFixed(2)}%`);
  const lines: string[] = [];
  lines.push(`PARALLAX SCORECARD  (generated ${sc.generatedAt})`);
  lines.push(`signals ${sc.totalSignals} | directional ${sc.directional} | no trade ${sc.noTrade} (abstained ${sc.abstained}) | resolved ${sc.resolved} | pending ${sc.pending}`);
  lines.push(`hit rate ${pct(sc.hitRate)} | avg return ${ret(sc.avgReturnPct)}   [control always long: hit ${pct(sc.controlAlwaysLong.hitRate)}, avg ${ret(sc.controlAlwaysLong.avgReturnPct)}]`);
  if (sc.byConfidenceBand.length) {
    lines.push("by confidence band:");
    for (const b of sc.byConfidenceBand) lines.push(`  ${b.band}: n=${b.n} hit ${pct(b.hitRate)} avg ${ret(b.avgReturnPct)}`);
  }
  if (sc.byAgreement.length) {
    lines.push("by vendor agreement:");
    for (const a of sc.byAgreement) lines.push(`  ${a.agreement}: n=${a.n} hit ${pct(a.hitRate)} avg ${ret(a.avgReturnPct)}`);
  }
  if (sc.worstCalls.length) {
    lines.push("worst calls (losses stay on the record):");
    for (const w of sc.worstCalls) lines.push(`  ${w.asset} ${w.direction} conf ${w.confidence.toFixed(2)} -> ${ret(w.returnPct)}`);
  }
  if (sc.resolved === 0) lines.push("no resolved outcomes yet: the ledger is young, not hiding anything");
  return lines.join("\n");
}
