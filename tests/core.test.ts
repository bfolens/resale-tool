import { describe, expect, it } from "vitest";
import { suggestPrice, parsePrice, roundPrice } from "@/core/pricing";
import { normalizeComps, parseSoldDate, withinDays } from "@/core/comps";
import { gmailQueries, textMatchScore } from "@/core/matching";
import { ebay } from "@/core/adapters/ebay";
import { fitTitle } from "@/core/adapters/types";
import { draftFacts, unsupportedNumbers } from "@/core/draft";
import { afterEdit, afterIdentify, approvalBlockers } from "@/core/status";
import { DEFAULT_SETTINGS, type Comp, type Item } from "@/core/types";

const comp = (id: string, price: number, sold = true, included = true): Comp => ({
  id, itemId: "i", platform: "ebay", title: `c${id}`, price, sold, date: null, url: null, condition: null, included, kind: "used",
});

const baseItem = (over: Partial<Item> = {}): Item => ({
  id: "item1", status: "identified", notes: "", price: 120, priceLow: null, priceHigh: null, showOriginalPrice: false,
  userEdited: [], master: null, approvedAt: null, approvedPlatforms: [], createdAt: "", updatedAt: "",
  brand: "Sony", model: "WH-1000XM4", category: "Headphones", attributes: { Color: "Black" }, condition: "good",
  ...over,
});

describe("pricing", () => {
  it("uses the median for balanced and drops outliers", () => {
    const s = suggestPrice([comp("a", 100), comp("b", 110), comp("c", 120), comp("d", 130), comp("e", 900)], "balanced");
    expect(s.dropped).toEqual(["e"]);
    expect(s.used).toBe(4);
    expect(s.price).toBe(115);
    expect(s.basis).toBe("sold");
    expect(s.thin).toBe(false);
  });

  it("orders fast < balanced < maximize", () => {
    const cs = [comp("a", 40), comp("b", 50), comp("c", 60), comp("d", 70)];
    const f = suggestPrice(cs, "fast").price!;
    const b = suggestPrice(cs, "balanced").price!;
    const m = suggestPrice(cs, "maximize").price!;
    expect(f).toBeLessThan(b);
    expect(b).toBeLessThan(m);
  });

  it("prefers sold comps when there are at least 3", () => {
    const s = suggestPrice([comp("a", 50), comp("b", 52), comp("c", 54), comp("d", 200, false)], "balanced");
    expect(s.basis).toBe("sold");
    expect(s.price).toBe(52);
  });

  it("flags thin data and ignores excluded comps", () => {
    const s = suggestPrice([comp("a", 50), comp("b", 60, true, false)], "balanced", 100);
    expect(s.thin).toBe(true);
    expect(s.used).toBe(1);
    expect(s.percentOfPurchase).toBe(50);
  });

  it("returns null with no comps", () => {
    expect(suggestPrice([], "balanced").price).toBeNull();
  });

  it("parses and rounds prices", () => {
    expect(parsePrice("US $1,234.50")).toBe(1234.5);
    expect(parsePrice("$20.00 to $30.00")).toBe(20);
    expect(parsePrice("free")).toBeNull();
    expect(roundPrice(117.4)).toBe(115);
    expect(roundPrice(42.6)).toBe(43);
  });
});

describe("comps normalization", () => {
  it("parses eBay sold captions", () => {
    expect(parseSoldDate("Sold  Nov 3, 2026")).toBe("2026-11-03");
    expect(parseSoldDate("Sold Sept 21, 2026")).toBe("2026-09-21");
    expect(parseSoldDate("Buy It Now")).toBeNull();
  });

  it("drops junk cards, dedupes and cleans URLs", () => {
    const out = normalizeComps(
      [
        { title: "Shop on eBay", priceText: "$20.00" },
        { title: "New ListingSony WH-1000XM4", priceText: "$150.00", captionText: "Sold Nov 1, 2026", url: "https://www.ebay.com/itm/123456?hash=abc&_trkparms=x" },
        { title: "Sony WH-1000XM4 dupOpens in a new window or tab", priceText: "$150.00", url: "https://www.ebay.com/itm/123456?other=1" },
        { title: "No price", priceText: "" },
        { title: "Bad link", priceText: "$10", url: "javascript:alert(1)" },
      ],
      { sold: true },
    );
    expect(out).toHaveLength(2);
    expect(out[0]).toMatchObject({ title: "Sony WH-1000XM4", price: 150, sold: true, date: "2026-11-01", url: "https://www.ebay.com/itm/123456" });
    expect(out[1].url).toBeNull();
    // Live eBay markup (checked 2026-12-03) appends screen-reader text to titles.
    expect(normalizeComps([{ title: "Sony XM4Opens in a new window or tab", priceText: "$95.00" }], { sold: false })[0].title).toBe("Sony XM4");
  });

  it("keeps only recent comps", () => {
    const today = new Date("2026-12-03T00:00:00Z");
    const cs = normalizeComps(
      [
        { title: "old", priceText: "$1", captionText: "Sold Jan 1, 2026" },
        { title: "new", priceText: "$1", captionText: "Sold Nov 30, 2026" },
        { title: "undated", priceText: "$1" },
      ],
      { sold: true },
    );
    expect(withinDays(cs, 90, today).map((c) => c.title)).toEqual(["new", "undated"]);
  });
});

describe("purchase matching", () => {
  it("scores an exact model number highest", () => {
    const t = { brand: "Sony", model: "WH-1000XM4", category: "Headphones" };
    const hit = textMatchScore(t, "Your Amazon order: Sony WH1000XM4 Wireless Headphones, $278.00");
    const brandOnly = textMatchScore(t, "Sony Bravia TV order confirmation");
    const none = textMatchScore(t, "Your pizza order");
    expect(hit).toBeGreaterThan(0.8);
    expect(brandOnly).toBeGreaterThan(none);
    expect(brandOnly).toBeLessThan(0.5);
  });

  it("builds queries from specific to broad", () => {
    const q = gmailQueries({ brand: "Sony", model: "WH-1000XM4", category: "Over-ear headphones" });
    expect(q[0]).toContain('"Sony" "WH-1000XM4"');
    expect(q[1]).toContain('"WH-1000XM4"');
    expect(q.length).toBe(3);
  });
});

describe("eBay adapter", () => {
  const pickupOnly = { ...DEFAULT_SETTINGS.platforms.ebay, delivery: "pickup" as const, footer: DEFAULT_SETTINGS.paymentFooter };
  const settings = { ...DEFAULT_SETTINGS, pickupArea: "Mission", pickupZip: "94110", platforms: { ...DEFAULT_SETTINGS.platforms, ebay: pickupOnly } };
  const master = {
    title: "Sony WH-1000XM4 Wireless Noise Cancelling Over-Ear Headphones Black With Case And Cable Extra Words",
    description: "Works well. Light wear on the headband.",
    condition: "good" as const,
    category: "Headphones",
    attributes: { Color: "Black" },
    price: 120,
    pickupArea: "Mission",
    photoIds: ["p1", "p2"],
    generated: true,
  };

  it("fits the title to 80 characters at a word boundary and adds the footer", () => {
    const l = ebay.map(master, baseItem(), settings);
    expect(l.title.length).toBeLessThanOrEqual(80);
    expect(l.title.endsWith(" ")).toBe(false);
    expect(master.title.startsWith(l.title)).toBe(true);
    expect(l.description).toContain(DEFAULT_SETTINGS.paymentFooter);
    expect(l.condition).toBe("Used");
    expect(l.fields).toMatchObject({ Brand: "Sony", Model: "WH-1000XM4", Color: "Black", delivery: "Local pickup only" });
    expect(l.location).toBe("Mission, 94110");
    expect(ebay.validate(l).filter((i) => i.level === "error")).toEqual([]);
  });

  it("blocks missing brand, photos and location", () => {
    const l = ebay.map({ ...master, photoIds: [] }, baseItem({ brand: "" }), { ...settings, pickupArea: "", pickupZip: "" });
    const fields = ebay.validate(l).filter((i) => i.level === "error").map((i) => i.field);
    expect(fields).toEqual(expect.arrayContaining(["Brand", "photos", "location"]));
  });

  it("warns when the description mentions shipping", () => {
    const l = ebay.map({ ...master, description: "Fast shipping available, works great." }, baseItem(), settings);
    expect(ebay.validate(l).some((i) => i.message.includes("shipping"))).toBe(true);
  });

  it("uses eBay's own settings: shipping, offers, price adjustment, footer", () => {
    const ebayPrefs = { delivery: "both" as const, shippingCost: "flat" as const, flatShippingCost: 9.5, allowOffers: true, priceAdjustPct: 10, footer: "Ships in 2 days." };
    const l = ebay.map(master, baseItem(), { ...DEFAULT_SETTINGS, platforms: { ...DEFAULT_SETTINGS.platforms, ebay: ebayPrefs } });
    expect(l.price).toBe(132);
    expect(l.allowOffers).toBe(true);
    expect(l.delivery).toEqual({ mode: "both", shippingCost: "flat", flatShippingCost: 9.5 });
    expect(l.fields.delivery).toBe("Shipping ($9.50 flat shipping) or local pickup");
    expect(l.description).toContain("Ships in 2 days.");
    expect(l.description).not.toContain("Local pickup only");
    // Shipping is fine to mention when eBay ships.
    const s = ebay.map({ ...master, description: "Fast shipping available, works great." }, baseItem(), { ...DEFAULT_SETTINGS, platforms: { ...DEFAULT_SETTINGS.platforms, ebay: ebayPrefs } });
    expect(ebay.validate(s).some((i) => i.message.includes("shipping"))).toBe(false);
    // Flat shipping needs an amount.
    const noCost = ebay.map(master, baseItem(), { ...DEFAULT_SETTINGS, platforms: { ...DEFAULT_SETTINGS.platforms, ebay: { ...ebayPrefs, flatShippingCost: null } } });
    expect(ebay.validate(noCost).some((i) => i.field === "delivery" && i.level === "error")).toBe(true);
  });

  it("defaults: eBay ships at calculated cost, Marketplace and Craigslist are pickup only", () => {
    expect(DEFAULT_SETTINGS.platforms.ebay).toMatchObject({ delivery: "shipping", shippingCost: "calculated" });
    expect(DEFAULT_SETTINGS.platforms.facebook.delivery).toBe("pickup");
    expect(DEFAULT_SETTINGS.platforms.craigslist.delivery).toBe("pickup");
    const l = ebay.map(master, baseItem(), DEFAULT_SETTINGS);
    expect(l.fields.delivery).toBe("Shipping (calculated shipping)");
    expect(ebay.validate(l).filter((i) => i.level === "error")).toEqual([]);
  });

  it("builds a sold-listings search URL tagged with the item id", () => {
    const u = ebay.compsSearchUrl(baseItem())!;
    expect(u).toContain("LH_Sold=1");
    expect(u).toContain("_nkw=Sony+WH-1000XM4");
    expect(u).toMatch(/#resale-item=item1$/);
    expect(ebay.compsSearchUrl(baseItem({ brand: "", model: "" }))).toBeNull();
  });

  it("fitTitle never cuts mid-word when it can avoid it", () => {
    expect(fitTitle("aaa bbb ccc", 9)).toBe("aaa bbb");
    expect(fitTitle("short", 80)).toBe("short");
  });
});

describe("draft facts and guards", () => {
  const purchase = {
    itemId: "item1", source: "gmail" as const, retailer: "Amazon", orderDate: "2024-05-01", pricePaid: 278, tax: 20,
    orderNumber: "113-123", evidenceLink: null, serial: "SN123", warrantyEnd: null, confirmedAt: "",
  };

  it("keeps purchase data private unless opted in, never includes serial or order number", () => {
    const hidden = draftFacts(baseItem(), purchase, DEFAULT_SETTINGS);
    expect(JSON.stringify(hidden)).not.toContain("278");
    const shown = draftFacts(baseItem({ showOriginalPrice: true }), purchase, DEFAULT_SETTINGS);
    expect(JSON.stringify(shown)).toContain("278");
    expect(JSON.stringify(shown)).not.toContain("SN123");
    expect(JSON.stringify(shown)).not.toContain("113-123");
  });

  it("flags numbers the facts do not support", () => {
    const facts = draftFacts(baseItem(), null, DEFAULT_SETTINGS);
    expect(unsupportedNumbers("Sony WH-1000XM4 with 30 hour battery", facts)).toEqual(["30"]);
  });
});

describe("status rules", () => {
  it("never moves backward on identify, and edits after approval reset to review", () => {
    expect(afterIdentify("draft")).toBe("identified");
    expect(afterIdentify("priced")).toBe("priced");
    expect(afterIdentify("approved")).toBe("ready_for_review");
    expect(afterEdit("approved")).toBe("ready_for_review");
    expect(afterEdit("priced")).toBe("priced");
  });

  it("lists approval blockers", () => {
    expect(approvalBlockers(baseItem(), 0)).toEqual(["Generate the listing draft first.", "Add at least one photo."]);
  });
});
