import { describe, expect, it } from "vitest";
import { ageFactor, itemAge, proposePrice } from "@/core/pricing";
import type { Comp } from "@/core/types";

let n = 0;
const used = (price: number, sold = true): Comp => ({
  id: `u${n++}`, itemId: "i", platform: "ebay", title: "x", price, sold, date: null, url: null, condition: null, included: true, kind: "used",
});
const fresh = (price: number): Comp => ({ ...used(price, false), id: `n${n++}`, kind: "new" });
const today = new Date("2026-12-03T12:00:00Z");
const base = { preference: "balanced" as const, condition: "good" as const, purchasePrice: null, purchaseDate: null, releaseYear: null, today };

describe("price proposal", () => {
  it("uses the sales when there are enough of them", () => {
    const p = proposePrice({ ...base, comps: [used(40), used(45), used(50), used(55), fresh(100), fresh(110)] });
    expect(p.method).toBe("sold");
    expect(p.price).toBe(48); // median of 40..55
    expect(p.newPrice).toBe(105);
    expect(p.reasons.join(" ")).toMatch(/median of 2 new listings/);
  });

  it("estimates from the new price, condition and age when there are no sales", () => {
    const p = proposePrice({ ...base, comps: [fresh(200), fresh(200)], releaseYear: 2022 });
    expect(p.method).toBe("estimate");
    const expected = Math.round((200 * 0.6 * ageFactor(4.42)) / 5) * 5;
    expect(Math.abs(p.price! - expected)).toBeLessThanOrEqual(5);
    expect(p.ageSource).toBe("release");
    expect(p.reasons.join(" ")).toMatch(/since the model came out/);
  });

  it("falls back to what you paid, and uses the purchase date for age", () => {
    const p = proposePrice({ ...base, comps: [], purchasePrice: 100, purchaseDate: "2025-12-03" });
    expect(p.newSource).toBe("purchase");
    expect(p.ageYears).toBe(1);
    expect(p.price).toBe(Math.round(100 * 0.6 * 0.85)); // 51
  });

  it("blends a couple of sales with the estimate", () => {
    const p = proposePrice({ ...base, comps: [used(80), used(90), fresh(200), fresh(200)] });
    expect(p.method).toBe("blend");
    expect(p.price).toBe(Math.round((85 + 120) / 2 / 5) * 5);
  });

  it("never proposes a used item near the new price", () => {
    const p = proposePrice({ ...base, comps: [used(190), used(195), used(200), fresh(200), fresh(200)] });
    expect(p.capped).toBe(true);
    expect(p.price).toBe(180);
  });

  it("returns no price with nothing to go on", () => {
    const p = proposePrice({ ...base, comps: [] });
    expect(p.price).toBeNull();
    expect(p.method).toBe("none");
  });

  it("ages from the purchase date first, then the release year", () => {
    expect(itemAge({ purchaseDate: "2024-12-03", releaseYear: 2010, today })?.source).toBe("purchase");
    expect(itemAge({ purchaseDate: null, releaseYear: 2020, today })?.source).toBe("release");
    expect(ageFactor(30)).toBe(0.45);
  });
});
