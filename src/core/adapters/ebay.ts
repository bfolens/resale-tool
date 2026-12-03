import { deliveryLabel, type Condition, type Item, type MasterListing, type PlatformListing, type Settings, type ValidationIssue } from "../types";
import { compsQueries } from "../comps";
import { adjustPrice, fitTitle, withFooter, type PlatformAdapter } from "./types";

// eBay's generic condition names. Some categories use finer grades
// ("Pre-owned - Excellent"); the fill script (M2) picks the closest one on the page.
const EBAY_CONDITION: Record<Condition, string> = {
  new: "New",
  like_new: "Open box",
  good: "Used",
  fair: "Used",
  for_parts: "For parts or not working",
};

// eBay search filter: LH_ItemCondition codes.
const EBAY_CONDITION_FILTER: Record<Condition, string> = {
  new: "1000",
  like_new: "1500|3000",
  good: "3000",
  fair: "3000",
  for_parts: "7000",
};

function soldSearchUrl(item: Item, q: string, sameCondition: boolean, auto: boolean): string {
  const p = new URLSearchParams({ _nkw: q, LH_Sold: "1", LH_Complete: "1", _sop: "13", _ipg: "120" });
  if (sameCondition && item.condition) p.set("LH_ItemCondition", EBAY_CONDITION_FILTER[item.condition]);
  // The hash tells the extension which item these comps belong to (and, with auto, to read them unattended).
  return `https://www.ebay.com/sch/i.html?${p.toString()}#resale-item=${encodeURIComponent(item.id)}${auto ? "&auto=1" : ""}`;
}

export const ebay: PlatformAdapter = {
  id: "ebay",
  name: "eBay",
  available: true,
  titleMax: 80,
  photoMax: 24,

  map(master: MasterListing, item: Item, settings: Settings): PlatformListing {
    const prefs = settings.platforms.ebay;
    const fields: Record<string, string> = {
      format: "Buy It Now",
      delivery: deliveryLabel(prefs),
      Brand: item.brand ?? "",
      Model: item.model ?? "",
    };
    for (const [k, v] of Object.entries(master.attributes)) if (v && !(k in fields)) fields[k] = v;
    return {
      platform: "ebay",
      title: fitTitle(master.title, 80),
      description: withFooter(master.description, prefs.footer),
      price: adjustPrice(master.price, prefs.priceAdjustPct),
      delivery: { mode: prefs.delivery, shippingCost: prefs.shippingCost, flatShippingCost: prefs.flatShippingCost },
      allowOffers: prefs.allowOffers,
      category: master.category,
      condition: EBAY_CONDITION[master.condition],
      fields,
      photoIds: master.photoIds.slice(0, 24),
      location: [settings.pickupArea, settings.pickupZip].filter(Boolean).join(", "),
    };
  },

  validate(l: PlatformListing): ValidationIssue[] {
    const out: ValidationIssue[] = [];
    if (!l.title.trim()) out.push({ level: "error", field: "title", message: "Title is required." });
    if (l.title.length > 80) out.push({ level: "error", field: "title", message: `Title is ${l.title.length} characters; eBay allows 80.` });
    if (!(l.price > 0)) out.push({ level: "error", field: "price", message: "Price must be above zero." });
    if (l.photoIds.length === 0) out.push({ level: "error", field: "photos", message: "eBay needs at least one photo." });
    if (!l.fields.Brand) out.push({ level: "error", field: "Brand", message: "Item specific Brand is required." });
    if (!l.fields.Model) out.push({ level: "warning", field: "Model", message: "Most categories require item specific Model." });
    const pickup = !l.delivery || l.delivery.mode !== "shipping";
    if (!l.location && pickup) out.push({ level: "error", field: "location", message: "Set your pickup area and ZIP in Settings." });
    if (l.delivery?.mode !== "pickup" && l.delivery?.shippingCost === "flat" && !(Number(l.delivery.flatShippingCost) > 0))
      out.push({ level: "error", field: "delivery", message: "Set the flat shipping cost for eBay in Settings." });
    if (!l.category) out.push({ level: "warning", field: "category", message: "No category; you will pick it on eBay's form." });
    if (l.description.length < 40) out.push({ level: "warning", field: "description", message: "Description is very short." });
    const shipping = l.description.split(/[.!?\n]/).some((s) => /\bship(ping|s|ped)?\b/i.test(s) && !/\bno shipping\b|\bnot ship|\bwon'?t ship|\bdoes not ship/i.test(s));
    if (shipping && l.delivery?.mode === "pickup")
      out.push({ level: "warning", field: "description", message: "Description mentions shipping; listings are local pickup only." });
    return out;
  },

  postStartUrl: "https://www.ebay.com/sl/prelist/suggest",
  manualCreateUrl: "https://www.ebay.com/sl/prelist/suggest",

  parseListingUrl(raw: string) {
    try {
      const u = new URL(raw.trim());
      if (!/(^|\.)ebay\.com$/.test(u.hostname)) return null;
      const m = u.pathname.match(/\/itm\/(?:[^/]+\/)?(\d{9,15})/) ?? (u.searchParams.get("item") ?? "").match(/^(\d{9,15})$/);
      return m ? { id: m[1], url: `https://www.ebay.com/itm/${m[1]}` } : null;
    } catch {
      return null;
    }
  },

  compsSearchUrl(item: Item): string | null {
    const q = compsQueries(item)[0];
    return q ? soldSearchUrl(item, q, true, false) : null;
  },

  compsSearchPlan(item: Item) {
    const qs = compsQueries(item);
    // Each query in the same condition, then in any condition, before moving to a broader query,
    // so the same model is preferred over similar items.
    const plan: { query: string; url: string }[] = [];
    for (const q of qs) {
      plan.push({ query: q, url: soldSearchUrl(item, q, true, true) });
      if (item.condition) plan.push({ query: `${q} (any condition)`, url: soldSearchUrl(item, q, false, true) });
    }
    return plan.slice(0, 6);
  },

  newPriceSearchPlan(item: Item) {
    // Buy It Now listings in New condition, most specific queries only: a new price is only useful for the same model.
    return compsQueries(item).slice(0, 2).map((q) => {
      const p = new URLSearchParams({ _nkw: q, LH_ItemCondition: "1000", LH_BIN: "1", _ipg: "60" });
      return { query: `${q} (new)`, kind: "new" as const, url: `https://www.ebay.com/sch/i.html?${p.toString()}#resale-item=${encodeURIComponent(item.id)}&auto=1&kind=new` };
    });
  },
};
