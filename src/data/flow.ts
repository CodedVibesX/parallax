// flow.ts - live trade flow over the Hyperliquid public WebSocket.
// recentTrades (REST) is only ~10 trades deep (verified live 2026-07-01), so real
// flow reading requires the WS trades channel. In once mode we sample for a
// configurable window; in loop mode the collector stays open between cycles.
// Read only: subscribe + listen. Nothing is ever sent except subscribe frames.

import type { RawTrade } from "./hyperliquid.ts";

const WS_URL = "wss://api.hyperliquid.xyz/ws";

export interface FlowSample {
  trades: RawTrade[];
  sampleMs: number;
  coins: string[];
  ok: boolean;
  note: string;
}

/**
 * Open the public WS, subscribe to trades for the given coins, collect for
 * windowMs, close, return everything seen. Resolves (never rejects) with
 * ok=false + note on failure, so a dead stream degrades gracefully.
 */
export function sampleTrades(coins: string[], windowMs: number): Promise<FlowSample> {
  return new Promise((resolve) => {
    const trades: RawTrade[] = [];
    const started = Date.now();
    let settled = false;

    const finish = (ok: boolean, note: string) => {
      if (settled) return;
      settled = true;
      try { ws.close(); } catch { /* already closed */ }
      resolve({ trades, sampleMs: Date.now() - started, coins, ok, note });
    };

    let ws: WebSocket;
    try {
      ws = new WebSocket(WS_URL);
    } catch (err) {
      resolve({ trades, sampleMs: 0, coins, ok: false, note: `ws construct failed: ${(err as Error).message}` });
      return;
    }

    const timer = setTimeout(() => finish(true, `sampled ${windowMs}ms`), windowMs);

    ws.addEventListener("open", () => {
      for (const coin of coins) {
        ws.send(JSON.stringify({ method: "subscribe", subscription: { type: "trades", coin } }));
      }
    });

    ws.addEventListener("message", (ev) => {
      try {
        const msg = JSON.parse(String(ev.data));
        if (msg.channel === "trades" && Array.isArray(msg.data)) {
          for (const t of msg.data) trades.push(t as RawTrade);
        }
      } catch { /* ignore non json frames */ }
    });

    ws.addEventListener("error", () => {
      clearTimeout(timer);
      finish(trades.length > 0, "ws error mid sample");
    });

    ws.addEventListener("close", () => {
      clearTimeout(timer);
      finish(trades.length > 0, trades.length > 0 ? "ws closed early, partial sample" : "ws closed before any trades");
    });
  });
}
