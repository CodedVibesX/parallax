// helpers.ts - factories for deterministic tests. No network, no LLMs.
import type { MarketSnapshot, VendorRead } from "../src/types.ts";

export function snap(over: Partial<MarketSnapshot> = {}): MarketSnapshot {
  return {
    asset: "BTC",
    takenAt: "2026-07-01T12:00:00.000Z",
    price: { mid: 60000, change1hPct: 0.5, change24hPct: 2.0, candles1h: [], ...over.price },
    flow: {
      openInterestUsd: 2e9,
      oiChange24hPct: null,
      fundingHourly: 0.0000125,
      fundingAnnualizedPct: 11,
      fundingExtreme: false,
      dayNotionalVolumeUsd: 3e9,
      whaleTrades: [],
      liquidations: [],
      takerImbalance: 0,
      ...over.flow,
    },
    news: over.news ?? [],
    streamHealth: over.streamHealth ?? { hyperliquid: true, price: true, news: true, notes: [] },
    ...(over.asset ? { asset: over.asset } : {}),
  } as MarketSnapshot;
}

export function read(over: Partial<VendorRead> = {}): VendorRead {
  return {
    vendor: "claude",
    model: "test",
    ok: true,
    direction: "long",
    conviction: 0.7,
    reasons: ["funding 11% annualized", "taker imbalance +0.7", "24h +2%"],
    risks: ["chop"],
    invalidation: "loses 59k",
    horizonHours: 24,
    raw: "{}",
    latencyMs: 100,
    ...over,
  };
}
