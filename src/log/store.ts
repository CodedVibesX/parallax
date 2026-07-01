// store.ts - the append only signal log. JSONL, one row per signal, full
// inputs snapshot included. This file IS the scorecard's raw material and the
// engine's audit trail. Rows are never rewritten.

import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { SignalLogRow } from "../types.ts";

export function logPath(dir: string): string {
  return join(dir, "signals.jsonl");
}

export function appendRow(dir: string, row: SignalLogRow): void {
  mkdirSync(dir, { recursive: true });
  appendFileSync(logPath(dir), JSON.stringify(row) + "\n", "utf-8");
}

export function readRows(dir: string): SignalLogRow[] {
  const p = logPath(dir);
  if (!existsSync(p)) return [];
  const rows: SignalLogRow[] = [];
  for (const line of readFileSync(p, "utf-8").split("\n")) {
    const t = line.trim();
    if (!t) continue;
    try {
      rows.push(JSON.parse(t) as SignalLogRow);
    } catch {
      // a torn line (crash mid write) is skipped, never fatal
    }
  }
  return rows;
}

/** Most recent DELIVERED alert per asset, for cooldown decisions. */
export function lastAlerts(rows: SignalLogRow[]): Map<string, SignalLogRow> {
  const map = new Map<string, SignalLogRow>();
  for (const row of rows) {
    if (!row.alert.delivered) continue;
    const prev = map.get(row.signal.asset);
    if (!prev || Date.parse(row.signal.createdAt) > Date.parse(prev.signal.createdAt)) {
      map.set(row.signal.asset, row);
    }
  }
  return map;
}
