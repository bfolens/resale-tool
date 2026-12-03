// End-to-end: the app asks the real extension to read eBay sold prices in a
// background window; eBay search pages are replaced by fixtures.
// Usage: ITEM_ID=<id of an identified item> node tests/e2e/comps.js
// (expects the app on http://127.0.0.1:3000 with EXTENSION_TOKEN=e2e-token)
const { chromium } = require("playwright");
const path = require("path");
const fx = require("./fixtures");

const APP = "http://127.0.0.1:3000";
const ext = path.resolve(__dirname, "../../extension");
const assert = (c, m) => { if (!c) throw new Error("ASSERT: " + m); console.log("ok -", m); };

(async () => {
  const ctx = await chromium.launchPersistentContext("", {
    headless: true,
    channel: "chromium",
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
  });
  const searches = [];
  const newSearches = [];
  await ctx.route("https://www.ebay.com/sch/**", (route) => {
    const u = new URL(route.request().url());
    const q = u.searchParams.get("_nkw");
    if (!u.searchParams.get("LH_Sold")) {
      newSearches.push(q);
      return route.fulfill({ contentType: "text/html", body: fx.search({ cards: [["Sony WH-1000XM4 New Sealed", 278], ["NEW Sony WH1000XM4 black", 290], ["Sony WH-1000XM5 new", 399]] }) });
    }
    searches.push({ q, cond: u.searchParams.get("LH_ItemCondition") });
    // First (exact) search: 2 real sales, then eBay's "fewer words" filler that must be ignored.
    if (searches.length === 1)
      return route.fulfill({ contentType: "text/html", body: fx.search({ cards: [["Sony WH-1000XM4 Black", 150], ["Sony WH-1000XM4 Silver", 160]], fewer: [["Bose QC45", 999], ["Phone case", 5]] }) });
    // Broader search: plenty.
    const cards = Array.from({ length: 7 }, (_, i) => [`Sony WH1000XM4 headphones lot ${i}`, 140 + i * 5]);
    cards.push(["Sony WH-1000XM5 headphones", 230]); // a different model: dropped by the app
    return route.fulfill({ contentType: "text/html", body: fx.search({ cards }) });
  });

  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent("serviceworker");

  const itemId = process.env.ITEM_ID;
  const app = await ctx.newPage();
  await app.goto(`${APP}/items/${itemId}`); // pairs the extension
  await app.waitForFunction(() => document.documentElement.dataset.resaleCaps?.includes("comps-auto"));
  await app.waitForTimeout(500);
  const view = await (await fetch(`${APP}/api/items/${itemId}`)).json();
  const plan = view.compsSearch[0].plan;
  assert(plan.length >= 2, `plan has ${plan.length} searches, first "${plan[0].query}"`);

  const res = await app.evaluate((args) => new Promise((resolve) => {
    addEventListener("message", (e) => e.data?.type === "compsFetched" && e.data.requestId === "t1" && resolve(e.data));
    postMessage({ source: "resale-app", type: "fetchComps", requestId: "t1", itemId: args.itemId, plan: args.plan }, location.origin);
  }), { itemId, plan });
  console.log("extension answered:", JSON.stringify(res));
  assert(res.ok, "extension answered ok");
  assert(searches.length === 2, `widened once, then stopped (${searches.map((s) => `${s.q} [${s.cond ?? "any"}]`).join(" | ")})`);
  assert(searches[1].q === searches[0].q && !searches[1].cond, "second search is the same model in any condition");
  assert(res.saved === 9, "2 exact + 7 broader sales kept");
  const after = await (await fetch(`${APP}/api/items/${itemId}`)).json();
  assert(!after.comps.some((c) => c.price === 999 || c.price === 5), "'fewer words' filler ignored");
  assert(!after.comps.some((c) => c.price === 230), "other model from the broader search dropped");
  assert(ctx.pages().every((p) => !p.url().includes("ebay.com")), "background window closed");

  // What it costs new: Buy It Now listings in New condition, same model only.
  const res2 = await app.evaluate((args) => new Promise((resolve) => {
    addEventListener("message", (e) => e.data?.type === "compsFetched" && e.data.requestId === "t2" && resolve(e.data));
    postMessage({ source: "resale-app", type: "fetchComps", requestId: "t2", itemId: args.itemId, plan: args.plan, enough: 4 }, location.origin);
  }), { itemId, plan: view.compsSearch[0].newPlan });
  console.log("new prices:", JSON.stringify(res2));
  assert(res2.ok && res2.saved === 2, "2 new listings of the same model kept (XM5 dropped)");
  const priced = await (await fetch(`${APP}/api/items/${itemId}`)).json();
  assert(priced.pricing.newPrice === 285 && priced.pricing.newSource === "new_listings", `new price from listings: ${priced.pricing.newPrice}`);
  assert(priced.comps.filter((c) => c.sold).length === 9, "sold comps untouched by the new-price search");
  console.log("reasons:", priced.pricing.reasons.join(" | "));
  await ctx.close();
  console.log("COMPS E2E PASSED");
})().catch((e) => { console.error(e); process.exit(1); });
