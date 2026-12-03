import type { Comp, PricingPreference } from "./types";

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
