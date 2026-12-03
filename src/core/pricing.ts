import type { Comp, Condition, PricingPreference } from "./types";

export interface PriceSuggestion {
  price: number | null;
  low: number | null;
  high: number | null;
  median: number | null;
  used: number;
  dropped: string[]; // comp ids dropped as outliers
  /** True when fewer than 3 usable comps: the user should set the price. */
  thin: boolean;
  basis: "sold" | "active" | "mixed" | "none";
  percentOfPurchase: number | null;
}

export const MIN_COMPS = 3;

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/** Rounds to a price people actually type: whole dollars, $5 steps above $100. */
export function roundPrice(n: number): number {
  if (n >= 100) return Math.round(n / 5) * 5;
  return Math.max(1, Math.round(n));
}

/**
 * F4.2/F4.3/F4.5: prefer sold comps when there are enough, drop outliers (Tukey
 * fences once there are 4+ comps), then pick a price from the range by preference.
 */
export function suggestPrice(
  comps: Comp[],
  preference: PricingPreference,
  purchasePrice: number | null = null,
): PriceSuggestion {
  const included = comps.filter((c) => c.included && c.price > 0);
  const sold = included.filter((c) => c.sold);
  const pool = sold.length >= MIN_COMPS ? sold : included;
  const basis: PriceSuggestion["basis"] =
    pool.length === 0 ? "none" : pool.every((c) => c.sold) ? "sold" : pool.some((c) => c.sold) ? "mixed" : "active";

  let kept = pool;
  const dropped: string[] = [];
  if (pool.length >= 4) {
    const prices = pool.map((c) => c.price).sort((a, b) => a - b);
    const q1 = quantile(prices, 0.25);
    const q3 = quantile(prices, 0.75);
    const iqr = q3 - q1;
    const lo = q1 - 1.5 * iqr;
    const hi = q3 + 1.5 * iqr;
    kept = pool.filter((c) => {
      const ok = c.price >= lo && c.price <= hi;
      if (!ok) dropped.push(c.id);
      return ok;
    });
  }

  if (kept.length === 0) {
    return { price: null, low: null, high: null, median: null, used: 0, dropped, thin: true, basis, percentOfPurchase: null };
  }

  const prices = kept.map((c) => c.price).sort((a, b) => a - b);
  const low = quantile(prices, 0.25);
  const median = quantile(prices, 0.5);
  const high = quantile(prices, 0.75);
  const raw = preference === "fast" ? low : preference === "maximize" ? high : median;
  const price = roundPrice(raw);
  return {
    price,
    low: roundPrice(low),
    high: roundPrice(high),
    median: roundPrice(median),
    used: kept.length,
    dropped,
    thin: kept.length < MIN_COMPS,
    basis,
    percentOfPurchase: purchasePrice && purchasePrice > 0 ? Math.round((price / purchasePrice) * 100) : null,
  };
}

/** Parses "$1,234.56", "US $45.00", "$20.00 to $30.00" (takes the first). */
export function parsePrice(text: string): number | null {
  const m = text.replace(/,/g, "").match(/(\d+(?:\.\d{1,2})?)/);
  return m ? Number(m[1]) : null;
}

// ---------- proposal: used sales + new price + condition and age ----------

/**
 * Rule-of-thumb share of the new price a second-hand item fetches, by condition.
 * Used when there are too few sales to price from, and as a sanity cap.
 */
export const CONDITION_FACTOR: Record<Condition, number> = {
  new: 0.85, // sealed but second-hand: buyers expect a discount over the store
  like_new: 0.75,
  good: 0.6,
  fair: 0.45,
  for_parts: 0.2,
};

/** Share of value kept per year of age (compounding), with a floor so old items keep some value. */
export const YEARLY_KEEP = 0.85;
export const AGE_FLOOR = 0.45;
/** A used item is never proposed above this share of what it costs new. */
export const NEW_PRICE_CAP = 0.9;
const PREFERENCE_FACTOR: Record<PricingPreference, number> = { fast: 0.9, balanced: 1, maximize: 1.1 };

export interface PriceInputs {
  comps: Comp[]; // both kinds; split here
  preference: PricingPreference;
  condition: Condition | null;
  purchasePrice: number | null;
  purchaseDate: string | null; // YYYY-MM-DD
  releaseYear: number | null;
  today?: Date;
}

export interface PriceProposal extends PriceSuggestion {
  method: "sold" | "blend" | "estimate" | "none";
  newPrice: number | null;
  newSource: "new_listings" | "purchase" | null;
  newCount: number;
  estimate: number | null;
  conditionFactor: number | null;
  ageYears: number | null;
  ageSource: "purchase" | "release" | null;
  ageFactor: number | null;
  capped: boolean;
  /** The used-sales suggestion on its own, for display. */
  sales: PriceSuggestion;
  /** Plain sentences explaining the number, for the proposal and the Price step. */
  reasons: string[];
}

export function itemAge(inp: Pick<PriceInputs, "purchaseDate" | "releaseYear" | "today">): { years: number; source: "purchase" | "release" } | null {
  const today = inp.today ?? new Date();
  if (inp.purchaseDate) {
    const t = Date.parse(inp.purchaseDate);
    if (!Number.isNaN(t)) return { years: Math.max(0, (today.getTime() - t) / (365.25 * 86400_000)), source: "purchase" };
  }
  if (inp.releaseYear) return { years: Math.max(0, today.getFullYear() + today.getMonth() / 12 - (inp.releaseYear + 0.5)), source: "release" };
  return null;
}

export function ageFactor(years: number): number {
  return Math.max(AGE_FLOOR, Math.pow(YEARLY_KEEP, years));
}

const usd = (n: number) => `$${n.toLocaleString("en-US")}`;
const yrs = (y: number) => (y < 1 ? "under a year" : `about ${Math.round(y)} year${Math.round(y) === 1 ? "" : "s"}`);

/**
 * The proposed price. With 3+ recent sales, the sales decide (capped below the new
 * price). With fewer, they are averaged with an estimate from the new price,
 * condition and age; with none, the estimate stands alone.
 */
export function proposePrice(inp: PriceInputs): PriceProposal {
  const used = inp.comps.filter((c) => c.kind !== "new");
  const fresh = inp.comps.filter((c) => c.kind === "new" && c.included && c.price > 0);
  const sales = suggestPrice(used, inp.preference, inp.purchasePrice);
  const reasons: string[] = [];

  // What it costs new today: median of 2+ new listings, else what you paid.
  const newRef = fresh.length >= 2 ? suggestPrice(fresh.map((c) => ({ ...c, sold: false })), "balanced") : null;
  let newPrice: number | null = null;
  let newSource: PriceProposal["newSource"] = null;
  if (newRef?.median) {
    newPrice = newRef.median;
    newSource = "new_listings";
    reasons.push(`New, it sells for about ${usd(newPrice)} today (median of ${newRef.used} new listings on eBay).`);
  } else if (inp.purchasePrice) {
    newPrice = inp.purchasePrice;
    newSource = "purchase";
    reasons.push(`You paid ${usd(newPrice)} new.`);
  }

  const age = itemAge(inp);
  const condF = inp.condition ? CONDITION_FACTOR[inp.condition] : null;
  const ageF = age ? ageFactor(age.years) : null;
  let estimate: number | null = null;
  if (newPrice && condF !== null) {
    estimate = roundPrice(newPrice * condF * (ageF ?? 1) * PREFERENCE_FACTOR[inp.preference]);
    reasons.push(
      `Estimate from that: ${usd(estimate)} (${inp.condition?.replace("_", " ")} condition keeps ~${Math.round(condF * 100)}%` +
        (age && ageF ? `; ${yrs(age.years)} ${age.source === "release" ? "since the model came out" : "since you bought it"} keeps ~${Math.round(ageF * 100)}%` : "") +
        `).`,
    );
  }

  const soldEnough = sales.basis === "sold" && !sales.thin && sales.price !== null;
  if (sales.price !== null) {
    reasons.push(
      `${sales.used} recent ${sales.basis === "sold" ? "sales" : "listings"} on eBay: ${usd(sales.low!)} to ${usd(sales.high!)}, median ${usd(sales.median!)}.`,
    );
  } else {
    reasons.push("No recent used sales found.");
  }

  let method: PriceProposal["method"] = "none";
  let price: number | null = null;
  let low: number | null = null;
  let high: number | null = null;
  let capped = false;
  if (soldEnough) {
    method = "sold";
    ({ price, low, high } = sales);
    reasons.push(`Proposed ${usd(sales.price!)} from the sales (${inp.preference} preference).`);
  } else if (sales.price !== null && estimate !== null) {
    method = "blend";
    price = roundPrice((sales.price + estimate) / 2);
    low = roundPrice(Math.min(sales.low!, estimate * 0.85));
    high = roundPrice(Math.max(sales.high!, estimate * 1.15));
    reasons.push(`Too few sales to rely on alone, so proposed ${usd(price)}, halfway between the sales and the estimate.`);
  } else if (estimate !== null) {
    method = "estimate";
    price = estimate;
    low = roundPrice(estimate * 0.85);
    high = roundPrice(estimate * 1.15);
    reasons.push(`Proposed ${usd(price)} from the estimate, since there are no sales to compare.`);
  } else if (sales.price !== null) {
    method = "sold";
    ({ price, low, high } = sales);
    reasons.push(`Proposed ${usd(sales.price)} from very few sales, so check it.`);
  } else {
    reasons.push(newPrice ? "Set the condition to get an estimate." : "Nothing to price from yet: no sales, no new price and no purchase price.");
  }

  if (price !== null && newPrice && inp.condition !== "new" && price > newPrice * NEW_PRICE_CAP) {
    price = roundPrice(newPrice * NEW_PRICE_CAP);
    high = Math.min(high ?? price, price);
    capped = true;
    reasons.push(`Lowered to ${usd(price)} so a used one isn't priced near new (${Math.round(NEW_PRICE_CAP * 100)}% cap).`);
  }

  return {
    ...sales,
    price,
    low,
    high,
    thin: method !== "sold" ? price === null : sales.thin,
    percentOfPurchase: price && inp.purchasePrice ? Math.round((price / inp.purchasePrice) * 100) : null,
    method,
    newPrice,
    newSource,
    newCount: fresh.length,
    estimate,
    conditionFactor: condF,
    ageYears: age ? Math.round(age.years * 10) / 10 : null,
    ageSource: age?.source ?? null,
    ageFactor: ageF,
    capped,
    sales,
    reasons,
  };
}
