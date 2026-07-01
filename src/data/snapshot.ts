// snapshot.ts - assembles the one MarketSnapshot both vendors see.
// Sources: Hyperliquid REST (ctx + candles) + Hyperliquid WS (live trade flow)
// + RSS news. Any dead stream degrades gracefully and is reported in
// streamHealth: the vendors are told what they can and cannot see.

import type { MarketSnapshot } from "../types.ts";
import type { ParallaxConfig } from "../config.ts";
import {
  metaAndAssetCtxs,
  candleSnapshot,
  ctxForAsset,
  toWhaleTrades,
  takerImbalance,
  type RawTrade,
} from "./hyperliquid.ts";
import { sampleTrades, type FlowSample } from "./flow.ts";
import { fetchNews, relevantNews, type NewsResult } from "./news.ts";

export interface SnapshotBundle {
  snapshots: MarketSnapshot[];
  flowSample: FlowSample;
  news: NewsResult;
}

/** One cycle's data pull for all configured assets. Shared calls happen once. */
export async function buildSnapshots(cfg: ParallaxConfig, flowWindowMs = 45000): Promise<SnapshotBundle> {
  const now = Date.now();

  // Parallel: ctxs + flow sample + news. Candles fetched per asset after.
  const [ctxResult, flowSample, news] = await Promise.all([
    metaAndAssetCtxs().then(
      (r) => ({ ok: true as const, ...r }),
      (err: Error) => ({ ok: false as const, error: err.message, meta: null, ctxs: null }),
    ),
    sampleTrades(cfg.assets, flowWindowMs),
    fetchNews(cfg.news.feeds, cfg.news.maxItemsPerFeed, cfg.news.maxAgeHours),
  ]);

  const tradesByCoin = new Map<string, RawTrade[]>();
  for (const t of flowSample.trades) {
    const arr = tradesByCoin.get(t.coin) ?? [];
    arr.push(t);
    tradesByCoin.set(t.coin, arr);
  }

  const snapshots: MarketSnapshot[] = [];
  for (const asset of cfg.assets) {
    const notes: string[] = [];
    let hlOk = false;
    let priceOk = false;

    // --- flow context from metaAndAssetCtxs
    let mid = NaN;
    let fundingHourly: number | null = null;
    let openInterestUsd: number | null = null;
    let dayNotionalVolumeUsd: number | null = null;
    let change24hPct: number | null = null;
    if (ctxResult.ok && ctxResult.meta && ctxResult.ctxs) {
      const ctx = ctxForAsset(ctxResult.meta, ctxResult.ctxs, asset);
      if (ctx) {
        hlOk = true;
        mid = ctx.markPx;
        fundingHourly = ctx.fundingHourly;
        openInterestUsd = ctx.openInterestUsd;
        dayNotionalVolumeUsd = ctx.dayNotionalVolumeUsd;
        change24hPct = ctx.prevDayPx > 0 ? ((ctx.markPx - ctx.prevDayPx) / ctx.prevDayPx) * 100 : null;
      } else {
        notes.push(`asset ${asset} not found in Hyperliquid universe`);
      }
    } else if (!ctxResult.ok) {
      notes.push(`metaAndAssetCtxs failed: ${ctxResult.error}`);
    }

    // --- candles (25h of 1h bars: 24 deltas + the live bar)
    let candles1h: MarketSnapshot["price"]["candles1h"] = [];
    try {
      candles1h = await candleSnapshot(asset, "1h", now - 25 * 3600e3, now);
      priceOk = candles1h.length > 0;
      if (!priceOk) notes.push("candleSnapshot returned 0 bars");
      if (Number.isNaN(mid) && priceOk) mid = candles1h[candles1h.length - 1].c;
    } catch (err) {
      notes.push(`candleSnapshot failed: ${(err as Error).message}`);
    }

    let change1hPct: number | null = null;
    if (candles1h.length >= 2) {
      const prevClose = candles1h[candles1h.length - 2].c;
      if (prevClose > 0) change1hPct = ((mid - prevClose) / prevClose) * 100;
    }

    // --- live flow from the WS sample
    const coinTrades = tradesByCoin.get(asset) ?? [];
    if (!flowSample.ok) notes.push(`flow sample degraded: ${flowSample.note}`);
    notes.push(
      `whale threshold $${cfg.flow.whaleNotionalMinUsd.toLocaleString("en-US")}; flow window ${Math.round(flowSample.sampleMs / 1000)}s live WS sample (${coinTrades.length} trades)`,
    );
    notes.push("liquidation labels unavailable on the public trades feed; liquidations list is empty by honesty, not by absence of liquidations");

    const fundingExtreme =
      fundingHourly !== null && Math.abs(fundingHourly) >= cfg.flow.fundingExtremeHourlyRate;

    const whaleTrades = toWhaleTrades(coinTrades, cfg.flow.whaleNotionalMinUsd, 0);

    snapshots.push({
      asset,
      takenAt: new Date(now).toISOString(),
      price: { mid, change1hPct, change24hPct, candles1h },
      flow: {
        openInterestUsd,
        oiChange24hPct: null, // needs history we accumulate across cycles; null until then
        fundingHourly,
        fundingAnnualizedPct: fundingHourly !== null ? fundingHourly * 24 * 365 * 100 : null,
        fundingExtreme,
        dayNotionalVolumeUsd,
        whaleTrades: whaleTrades.slice(0, 12),
        liquidations: [], // see honesty note above
        takerImbalance: takerImbalance(coinTrades, 0),
      },
      news: relevantNews(news.items, asset, 8),
      streamHealth: {
        hyperliquid: hlOk,
        price: priceOk,
        news: news.feedsOk > 0,
        notes: [...notes, ...news.notes.map((n) => `news: ${n}`)],
      },
    });
  }

  return { snapshots, flowSample, news };
}
