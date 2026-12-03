import { parsePrice } from "./pricing";
import type { Item } from "./types";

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

// ---------- search queries ----------

// Hedging words a model adds to a guess ("RT22-style ... (exact model not visible)")
// that match nothing on a marketplace.
const HEDGES = /\b(style|type|like|similar|compatible|generic|unknown|unbranded|possibly|probably|approx(imately)?|model|exact|not|visible|unclear|variant)\b/gi;

/** Turns a free-text guess into a short buyer-style query: "Retevis RT22-style radio (not visible)" -> "Retevis RT22 radio". */
export function cleanQuery(s: string, maxWords = 6): string {
  const words = s
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .replace(/-(style|type|like|compatible)\b/gi, " ")
    .replace(HEDGES, " ")
    .replace(/[^\p{L}\p{N}\s\-.+&\/]/gu, " ")
    .split(/\s+/)
    .filter((w) => w && !/^[-./+&]+$/.test(w));
  const out: string[] = [];
  for (const w of words) if (!out.some((o) => o.toLowerCase() === w.toLowerCase())) out.push(w);
  return out.slice(0, maxWords).join(" ").trim();
}

/** Comps search queries, most specific first, ending broad enough to find sales. */
export function compsQueries(item: Pick<Item, "brand" | "model" | "category" | "searchQueries">, max = 4): string[] {
  const brand = cleanQuery(item.brand ?? "", 3);
  const model = cleanQuery(item.model ?? "", 4);
  const cat = cleanQuery(item.category ?? "", 3);
  // A category alone ("Headphones") prices nothing useful.
  if (!brand && !model && !(item.searchQueries ?? []).length) return [];
  const raw = [
    ...(item.searchQueries ?? []),
    [brand, model].filter(Boolean).join(" "),
    [brand, cat].filter(Boolean).join(" "),
    model && !brand ? [model, cat].join(" ") : "",
  ];
  const out: string[] = [];
  for (const q of raw.map((r) => cleanQuery(r))) {
    if (q.split(" ").length < (brand || model ? 2 : 1) && out.length) continue;
    if (q && !out.some((o) => o.toLowerCase() === q.toLowerCase())) out.push(q);
  }
  return out.slice(0, max);
}

/** The model number to require in broader searches' results ("RT22-style radio" -> "rt22"), if there is one. */
export function modelKey(model: string | undefined): string | null {
  const tok = cleanQuery(model ?? "").split(" ").find((t) => /\d/.test(t) && t.replace(/[^a-z0-9]/gi, "").length >= 3);
  return tok ? tok.toLowerCase().replace(/[^a-z0-9]/g, "") : null;
}

/** Keeps results that name the same model; broad searches otherwise pull in neighbours. */
export function sameModel<T extends { title: string }>(comps: T[], model: string | undefined): T[] {
  const key = modelKey(model);
  if (!key) return comps;
  return comps.filter((c) => c.title.toLowerCase().replace(/[^a-z0-9]/g, "").includes(key));
}
