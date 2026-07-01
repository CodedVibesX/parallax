// hyperliquid.ts - read only client for Hyperliquid PUBLIC market data.
// POST https://api.hyperliquid.xyz/info with typed JSON bodies. No auth, no keys,
// and by design: there is NO order code in this file or anywhere in this repo.

import type { Candle, WhaleTrade } from "../types.ts";

const INFO_URL = "https://api.hyperliquid.xyz/info";

async function info<T>(body: Record<string, unknown>, timeoutMs = 15000): Promise<T> {
  const res = await fetch(INFO_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) throw new Error(`hyperliquid info ${body.type}: HTTP ${res.status}`);
  return (await res.json()) as T;
}

/** {"BTC":"97123.5", ...} - every mid, one call. */
export async function allMids(): Promise<Record<string, string>> {
  return info({ type: "allMids" });
}

export interface AssetCtx {
  funding: string; // hourly rate
  openInterest: string; // base units
  prevDayPx: string;
  dayNtlVlm: string; // 24h notional volume USD
  markPx: string;
  midPx: string | null;
  oraclePx: string;
  premium: string | null;
}

export interface PerpMeta {
  universe: Array<{ name: string; szDecimals: number; maxLeverage: number; isDelisted?: boolean }>;
}

/** [meta, ctxs] - ctx array index aligns with universe index. */
export async function metaAndAssetCtxs(): Promise<{ meta: PerpMeta; ctxs: AssetCtx[] }> {
  const [meta, ctxs] = await info<[PerpMeta, AssetCtx[]]>({ type: "metaAndAssetCtxs" });
  return { meta, ctxs };
}

export interface AssetSnapshotCtx {
  asset: string;
  markPx: number;
  prevDayPx: number;
  fundingHourly: number;
  openInterestBase: number;
  openInterestUsd: number;
  dayNotionalVolumeUsd: number;
}

export function ctxForAsset(meta: PerpMeta, ctxs: AssetCtx[], asset: string): AssetSnapshotCtx | null {
  const idx = meta.universe.findIndex((u) => u.name === asset);
  if (idx < 0 || !ctxs[idx]) return null;
  const c = ctxs[idx];
  const markPx = Number(c.markPx);
  const oiBase = Number(c.openInterest);
  return {
    asset,
    markPx,
    prevDayPx: Number(c.prevDayPx),
    fundingHourly: Number(c.funding),
    openInterestBase: oiBase,
    openInterestUsd: oiBase * markPx,
    dayNotionalVolumeUsd: Number(c.dayNtlVlm),
  };
}

interface RawCandle {
  t: number; T: number; s: string; i: string;
  o: string; c: string; h: string; l: string; v: string; n: number;
}

/** Historical candles. interval e.g. "1h", "15m", "1d". Times in ms epoch. */
export async function candleSnapshot(
  coin: string,
  interval: string,
  startTime: number,
  endTime: number,
): Promise<Candle[]> {
  const raw = await info<RawCandle[]>({
    type: "candleSnapshot",
    req: { coin, interval, startTime, endTime },
  });
  return raw.map((r) => ({ t: r.t, o: Number(r.o), h: Number(r.h), l: Number(r.l), c: Number(r.c), v: Number(r.v) }));
}

export interface RawTrade {
  coin: string;
  side: "B" | "A"; // B = buyer was taker (aggressive buy), A = seller was taker
  px: string;
  sz: string;
  time: number;
  hash: string;
  tid: number;
  users?: [string, string];
}

/** Most recent public trades for a coin (REST; the WS trades channel is the live path). */
export async function recentTrades(coin: string): Promise<RawTrade[]> {
  return info({ type: "recentTrades", coin });
}

/**
 * Liquidation detection: an all zeros trade hash is NOT a liquidation marker.
 * Live probe 2026-07-01 found zero hashes on ordinary small trades, so that
 * heuristic is dead. Until a verified public liquidation feed is wired (see
 * research/HL_API_NOTES.md), trades are never falsely labeled: the classifier
 * defaults to "not a liquidation" and the snapshot notes the limitation.
 */
export type LiquidationClassifier = (trade: RawTrade) => boolean;
const NO_LIQ_CLAIM: LiquidationClassifier = () => false;

export function toWhaleTrades(
  trades: RawTrade[],
  minNotionalUsd: number,
  sinceMs: number,
  isLiquidation: LiquidationClassifier = NO_LIQ_CLAIM,
): WhaleTrade[] {
  const out: WhaleTrade[] = [];
  for (const t of trades) {
    if (t.time < sinceMs) continue;
    const price = Number(t.px);
    const size = Number(t.sz);
    const notional = price * size;
    if (notional < minNotionalUsd) continue;
    out.push({
      time: t.time,
      side: t.side === "B" ? "buy" : "sell",
      price,
      size,
      notionalUsd: notional,
      liquidation: isLiquidation(t),
    });
  }
  out.sort((a, b) => b.notionalUsd - a.notionalUsd);
  return out;
}

/** Notional weighted taker imbalance over trades: -1 all aggressive selling, +1 all aggressive buying. */
export function takerImbalance(trades: RawTrade[], sinceMs: number): number | null {
  let buy = 0;
  let sell = 0;
  for (const t of trades) {
    if (t.time < sinceMs) continue;
    const notional = Number(t.px) * Number(t.sz);
    if (t.side === "B") buy += notional;
    else sell += notional;
  }
  const total = buy + sell;
  if (total <= 0) return null;
  return (buy - sell) / total;
}
