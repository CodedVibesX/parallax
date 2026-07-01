// types.ts - the core contracts of the parallax engine.
// Everything flows: MarketSnapshot -> two blind VendorReads -> SynthesizedSignal -> alert + log.

export type Direction = "long" | "short" | "no_trade";

export interface Candle {
  t: number; // open time, ms epoch
  o: number;
  h: number;
  l: number;
  c: number;
  v: number; // base volume
}

export interface WhaleTrade {
  time: number; // ms epoch
  side: "buy" | "sell";
  price: number;
  size: number;
  notionalUsd: number;
  liquidation: boolean;
}

export interface NewsItem {
  source: string;
  title: string;
  publishedAt: string; // ISO
  url: string;
}

/** Everything both vendors see. One snapshot, same bytes to each. */
export interface MarketSnapshot {
  asset: string;
  takenAt: string; // ISO
  price: {
    mid: number;
    change1hPct: number | null;
    change24hPct: number | null;
    candles1h: Candle[]; // most recent last
  };
  flow: {
    openInterestUsd: number | null;
    oiChange24hPct: number | null;
    fundingHourly: number | null;
    fundingAnnualizedPct: number | null;
    fundingExtreme: boolean;
    dayNotionalVolumeUsd: number | null;
    whaleTrades: WhaleTrade[];
    liquidations: WhaleTrade[];
    takerImbalance: number | null; // -1 (all sells) .. +1 (all buys), whale trades weighted by notional
  };
  news: NewsItem[]; // asset relevant + macro, newest first
  streamHealth: {
    hyperliquid: boolean;
    price: boolean;
    news: boolean;
    notes: string[];
  };
}

/** One vendor's independent, blind read of a snapshot. */
export interface VendorRead {
  vendor: "claude" | "grok";
  model: string;
  ok: boolean;
  direction: Direction;
  conviction: number; // vendor self reported, 0..1
  reasons: string[]; // each must cite evidence visible in the snapshot
  risks: string[];
  invalidation: string; // what would change this read
  horizonHours: number; // the read's intended horizon
  raw: string; // full raw model output, for the log
  latencyMs: number;
  error?: string;
}

export type Agreement =
  | "agree" // same direction
  | "partial" // one directional, one no_trade
  | "disagree" // opposite directions
  | "single_vendor" // only one vendor returned ok
  | "none"; // neither returned ok

/** The one call. */
export interface SynthesizedSignal {
  id: string;
  asset: string;
  createdAt: string; // ISO
  direction: Direction;
  abstained: boolean; // true => direction is no_trade because evidence was thin/conflicted
  confidence: number; // base ~0.4, hard cap 0.95, never 1.0
  agreement: Agreement;
  reasons: string[]; // top cited reasons, max 3 in alerts
  whatWouldChange: string;
  horizonHours: number;
  priceAtSignal: number;
  vendors: {
    claude: VendorRead | null;
    grok: VendorRead | null;
  };
  streamHealth: MarketSnapshot["streamHealth"];
}

/** One row in the append only signal log (data/signals.jsonl). */
export interface SignalLogRow {
  signal: SynthesizedSignal;
  snapshot: MarketSnapshot; // full inputs snapshot for auditability
  confidenceParts: Array<{ rule: string; delta: number }>; // the audited math
  alert: {
    delivered: boolean;
    channel: "discord" | "file" | "none";
    reason: string; // why delivered or why not (floor, cooldown, no webhook)
  };
}

/** Scorecard output shapes. */
export interface OutcomeRow {
  signalId: string;
  asset: string;
  direction: Direction;
  confidence: number;
  agreement: Agreement;
  createdAt: string;
  horizonHours: number;
  priceAtSignal: number;
  priceAtHorizon: number | null; // null => horizon not yet reached or data unavailable
  returnPct: number | null; // signed, from the signal's perspective (long: up is +)
  hit: boolean | null;
}

export interface Scorecard {
  generatedAt: string;
  totalSignals: number;
  directional: number;
  noTrade: number;
  abstained: number;
  resolved: number;
  pending: number;
  hitRate: number | null;
  avgReturnPct: number | null;
  /** Control: "always long" over the exact same windows. Edge must beat this. */
  controlAlwaysLong: { hitRate: number | null; avgReturnPct: number | null };
  byConfidenceBand: Array<{ band: string; n: number; hitRate: number | null; avgReturnPct: number | null }>;
  byAgreement: Array<{ agreement: Agreement; n: number; hitRate: number | null; avgReturnPct: number | null }>;
  byHorizon: Array<{ horizonHours: number; n: number; hitRate: number | null; avgReturnPct: number | null }>;
  worstCalls: OutcomeRow[]; // losses included, always
  bestCalls: OutcomeRow[];
}
