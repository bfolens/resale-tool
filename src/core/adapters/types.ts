import type { Item, MasterListing, PlatformId, PlatformListing, Settings, ValidationIssue } from "../types";

/**
 * One marketplace behind a common interface. Adding a platform means writing
 * one of these (plus its extension fill/comps scripts) and registering it.
 *
 * In M1 only the server-side half exists: map, validate and the comps search URL.
 * Fill and Confirm (the extension side) arrive in M2.
 */
export interface PlatformAdapter {
  id: PlatformId;
  name: string;
  /** Whether posting through this adapter is available in the current build. */
  available: boolean;
  titleMax: number;
  photoMax: number;
  /** Master listing -> this platform's fields and limits (F5.3). */
  map(master: MasterListing, item: Item, settings: Settings): PlatformListing;
  /** Blocking errors and warnings for the review screen (F6.1). */
  validate(listing: PlatformListing): ValidationIssue[];
  /** URL of a search the user opens in their own browser to collect comps (F4.1). */
  compsSearchUrl(item: Item): string | null;
  /** Searches the extension runs on its own, specific to broad; it stops once it has enough sales. */
  compsSearchPlan(item: Item): { query: string; url: string; kind?: "used" | "new" }[];
  /** Searches for what the item costs new today (active new listings). */
  newPriceSearchPlan(item: Item): { query: string; url: string; kind: "new" }[];
  /** Where a posting job starts in the user's browser (F7.2). */
  postStartUrl: string;
  /** Platform's own page for creating a listing by hand (Copy and open, F7.8). */
  manualCreateUrl: string;
  /** Listing id from a listing URL the extension captured or the user pasted (F7.4). */
  parseListingUrl(url: string): { url: string; id: string } | null;
}

/** Cuts at a word boundary so titles never end mid-word. */
export function fitTitle(title: string, max: number): string {
  const t = title.replace(/\s+/g, " ").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max + 1);
  const sp = cut.lastIndexOf(" ");
  return (sp > max * 0.6 ? cut.slice(0, sp) : t.slice(0, max)).trim();
}

/** A marketplace's price after its percent adjustment, in whole dollars. */
export function adjustPrice(price: number, pct: number): number {
  if (!pct || !(price > 0)) return price;
  return Math.max(1, Math.round(price * (1 + pct / 100)));
}

export function withFooter(description: string, footer: string): string {
  const d = description.trim();
  const f = footer.trim();
  if (!f || d.includes(f)) return d;
  return `${d}\n\n${f}`;
}
