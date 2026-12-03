import { parsePrice } from "./pricing";

/** What the extension scrapes from one search-result card, as raw page text. */
export interface RawComp {
  title: string;
  priceText: string;
  captionText?: string; // e.g. "Sold  Nov 3, 2026"
  url?: string;
  conditionText?: string;
}

export interface NormalizedComp {
  title: string;
  price: number;
  sold: boolean;
  date: string | null;
  url: string | null;
  condition: string | null;
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/** "Sold  Nov 3, 2026" -> "2026-11-03". */
export function parseSoldDate(text: string): string | null {
  const m = text.match(/([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/);
  if (!m) return null;
  const mo = MONTHS[m[1].toLowerCase()];
  if (!mo) return null;
  return `${m[3]}-${String(mo).padStart(2, "0")}-${m[2].padStart(2, "0")}`;
}

/** eBay pads result lists with ads and "Shop on eBay" placeholders. */
function isJunk(title: string): boolean {
  return !title || /^shop on ebay$/i.test(title.trim());
}

function cleanUrl(url?: string): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    if (!/^https?:$/.test(u.protocol)) return null;
    // Drop tracking params; eBay item URLs are stable at /itm/<id>.
    const itm = u.pathname.match(/\/itm\/(?:[^/]+\/)?(\d+)/);
    return itm ? `${u.origin}/itm/${itm[1]}` : `${u.origin}${u.pathname}`;
  } catch {
    return null;
  }
}

export function normalizeComps(raw: RawComp[], opts: { sold: boolean; limit?: number }): NormalizedComp[] {
  const out: NormalizedComp[] = [];
  const seen = new Set<string>();
  for (const r of raw) {
    const title = (r.title ?? "").replace(/^New Listing/i, "").replace(/Opens in a new window or tab$/i, "").replace(/\s+/g, " ").trim();
    if (isJunk(title)) continue;
    const price = parsePrice(r.priceText ?? "");
    if (price === null || price <= 0) continue;
    const url = cleanUrl(r.url);
    const key = url ?? `${title}|${price}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      title: title.slice(0, 300),
      price,
      sold: opts.sold,
      date: r.captionText ? parseSoldDate(r.captionText) : null,
      url,
      condition: r.conditionText?.trim().slice(0, 80) || null,
    });
    if (opts.limit && out.length >= opts.limit) break;
  }
  return out;
}

/** F4.1 "recent": drop sold comps older than `days`. Comps without a date are kept. */
export function withinDays(comps: NormalizedComp[], days: number, today = new Date()): NormalizedComp[] {
  const cutoff = new Date(today.getTime() - days * 86400_000).toISOString().slice(0, 10);
  return comps.filter((c) => !c.date || c.date >= cutoff);
}
