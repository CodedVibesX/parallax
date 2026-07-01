// news.ts - free RSS aggregation, zero dependencies. Fetch feeds in parallel,
// parse items with a tolerant regex pass, filter by age, tag relevance.
// A dead feed degrades gracefully: it is reported in the health note, never fatal.

import type { NewsItem } from "../types.ts";

const pick = (block: string, tag: string): string => {
  const m = block.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return m ? m[1].trim() : "";
};

const unhtml = (s: string): string =>
  s
    .replace(/<!\[CDATA\[|\]\]>/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#0?39;|&apos;/g, "'")
    .replace(/&nbsp;/g, " ")
    .trim();

export interface NewsResult {
  items: NewsItem[];
  feedsOk: number;
  feedsTotal: number;
  notes: string[];
}

export async function fetchNews(
  feeds: string[],
  maxItemsPerFeed: number,
  maxAgeHours: number,
): Promise<NewsResult> {
  const cutoff = Date.now() - maxAgeHours * 3600e3;
  const notes: string[] = [];
  let feedsOk = 0;

  const results = await Promise.all(
    feeds.map(async (url) => {
      try {
        const res = await fetch(url, {
          headers: { "User-Agent": "parallax/0.1 (signal research; rss reader)", Accept: "application/rss+xml, application/xml, text/xml" },
          signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) {
          notes.push(`feed ${new URL(url).hostname}: HTTP ${res.status}`);
          return [] as NewsItem[];
        }
        const xml = await res.text();
        const source = unhtml(pick(xml, "title")) || new URL(url).hostname;
        const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) ?? [];
        const items: NewsItem[] = [];
        for (const block of blocks.slice(0, maxItemsPerFeed * 2)) {
          const title = unhtml(pick(block, "title"));
          const link = unhtml(pick(block, "link")) || unhtml(pick(block, "guid"));
          const pub = pick(block, "pubDate") || pick(block, "dc:date");
          const ts = pub ? Date.parse(unhtml(pub)) : NaN;
          if (!title || Number.isNaN(ts) || ts < cutoff) continue;
          items.push({ source, title, publishedAt: new Date(ts).toISOString(), url: link });
          if (items.length >= maxItemsPerFeed) break;
        }
        feedsOk += 1;
        return items;
      } catch (err) {
        notes.push(`feed ${new URL(url).hostname}: ${(err as Error).message}`);
        return [] as NewsItem[];
      }
    }),
  );

  const items = results.flat().sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt));
  return { items, feedsOk, feedsTotal: feeds.length, notes };
}

/** Keyword relevance per asset, plus macro terms every asset cares about. */
const ASSET_TERMS: Record<string, string[]> = {
  BTC: ["btc", "bitcoin"],
  ETH: ["eth", "ethereum", "ether "],
  SOL: ["sol ", "solana"],
};

const MACRO_TERMS = [
  "fed", "fomc", "rate cut", "rate hike", "cpi", "inflation", "sec", "etf",
  "treasury", "tariff", "regulation", "hack", "exploit", "liquidat", "crypto market",
  "stablecoin", "hyperliquid",
];

export function relevantNews(items: NewsItem[], asset: string, max: number): NewsItem[] {
  const assetTerms = ASSET_TERMS[asset] ?? [asset.toLowerCase()];
  const scored = items
    .map((it) => {
      const t = ` ${it.title.toLowerCase()} `;
      const assetHit = assetTerms.some((term) => t.includes(term));
      const macroHit = MACRO_TERMS.some((term) => t.includes(term));
      return { it, score: (assetHit ? 2 : 0) + (macroHit ? 1 : 0) };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || Date.parse(b.it.publishedAt) - Date.parse(a.it.publishedAt));
  return scored.slice(0, max).map((s) => s.it);
}
