// End-to-end: real app + real extension in Chromium, eBay pages replaced by fixtures.
// Usage: node tests/e2e/run.js  (expects the app on http://127.0.0.1:3000 with EXTENSION_TOKEN=e2e-token)
const { chromium } = require("playwright");
const path = require("path");
const fx = require("./fixtures");

const APP = "http://127.0.0.1:3000";
const ext = path.resolve(__dirname, "../../extension");
const out = process.env.SHOTS || "/tmp";
const assert = (c, m) => { if (!c) throw new Error("ASSERT: " + m); console.log("ok -", m); };

(async () => {
  const ctx = await chromium.launchPersistentContext("", {
    headless: true,
    channel: "chromium",
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`],
    viewport: { width: 1200, height: 900 },
  });
  let withPrice = false;
  await ctx.route("https://www.ebay.com/**", (route) => {
    const u = new URL(route.request().url());
    if (u.pathname.startsWith("/sl/prelist/identify")) return route.fulfill({ contentType: "text/html", body: fx.identify });
    if (u.pathname.startsWith("/sl/prelist")) return route.fulfill({ contentType: "text/html", body: fx.prelist });
    if (u.pathname.startsWith("/lstng")) return route.fulfill({ contentType: "text/html", body: fx.form({ withPrice }) });
    if (u.pathname.startsWith("/sl/success")) return route.fulfill({ contentType: "text/html", body: fx.success("123456789012") });
    return route.fulfill({ status: 404, body: "" });
  });

  let [sw] = ctx.serviceWorkers();
  if (!sw) sw = await ctx.waitForEvent("serviceworker");
  const extId = new URL(sw.url()).host;

  // Configure the extension like a user would.
  const opt = await ctx.newPage();
  await opt.goto(`chrome-extension://${extId}/options.html`);
  await opt.fill("#appUrl", APP);
  await opt.fill("#token", "e2e-token");
  await opt.click("#test");
  await opt.waitForFunction(() => document.getElementById("status").textContent.length > 0);
  assert((await opt.textContent("#status")).includes("Connected"), "options page connects to the app");

  // Seeded approved item id comes from env.
  const itemId = process.env.ITEM_ID;
  const app = await ctx.newPage();
  await app.goto(`${APP}/items/${itemId}`);
  const postBtn = app.locator("button", { hasText: /Post to eBay|Start again/ });
  await postBtn.waitFor();
  await postBtn.click();
  let ebayTab;
  for (let i = 0; i < 50 && !ebayTab; i++) {
    ebayTab = ctx.pages().find((p) => p.url().includes("ebay.com"));
    if (!ebayTab) await new Promise((r) => setTimeout(r, 200));
  }
  if (!ebayTab) console.log("pages:", ctx.pages().map((p) => p.url()), "note:", await app.locator(".banner").allTextContents());
  assert(ebayTab && ebayTab.url().includes("/sl/prelist"), "extension opened eBay's start page");

  // Step 1 runs on its own: search, continue without match, condition Used, open the form.
  await ebayTab.waitForURL(/\/lstng\?/, { timeout: 30000 });
  const formUrl = new URL(ebayTab.url());
  assert(formUrl.searchParams.get("cond") === "3000", "searched, skipped the catalog match and chose Used");

  // Step 2 also starts on its own; the stand-in form has no price field after Buy It Now.
  await ebayTab.waitForSelector("#resale-tool-panel >> text=I did it, continue", { timeout: 150000 }).catch(async (e) => {
    console.log("panel:", await ebayTab.textContent("#resale-tool-panel").catch(() => "(none)"));
    throw e;
  });
  const panel1 = await ebayTab.textContent("#resale-tool-panel");
  assert(/Stopped at "Price/.test(panel1), "stops at the missing price field and says which step");
  await ebayTab.screenshot({ path: `${out}/e2e-stopped.png` });

  // The user types the price by hand, then continues.
  await ebayTab.evaluate(() => { document.getElementById("pricing").innerHTML = '<label for="p">Item price</label><input id="p" name="price" value="150.00">'; });
  await ebayTab.click("#resale-tool-panel >> text=I did it, continue");
  await ebayTab.waitForSelector("#resale-tool-panel >> text=click eBay's own List it", { timeout: 20000 });

  const vals = await ebayTab.evaluate(() => ({
    title: document.getElementById("t").value,
    brand: document.querySelector('button[name="attributes.Brand"]').textContent.trim(),
    model: document.querySelector('button[name="attributes.Model"]').textContent.trim(),
    type: document.querySelector('button[name="attributes.Type"]').textContent.trim(),
    color: document.querySelector('button[name="attributes.Color"]').textContent.trim(),
    desc: document.getElementById("se-rte-frame__summary").contentDocument.querySelector(".se-rte-editor__rich").innerText,
    fmt: document.querySelector("select[name=format]").value,
    offers: document.querySelector("input[name=bestOfferEnabled]").checked,
    ship: [...document.querySelectorAll("select[name=domesticShippingType]")].map((s) => s.value).join(","),
    freeShip: document.querySelector("input[name=freeShipping]").checked,
    pickupToo: document.querySelector("input[name=localPickup]").checked,
    files: window.__uploaded || 0,
    submitted: !!window.__submitted,
    listOutline: document.getElementById("listit").style.outline,
  }));
  assert(vals.title === "Sony WH-1000XM4 Wireless Noise Cancelling Headphones, Black", "title filled");
  assert(vals.brand === "Sony", "brand picked from eBay's options");
  assert(vals.model === "WH-1000XM4", "model added as a custom value");
  assert(vals.type === "Over-Ear", "required Type filled from eBay's suggestions");
  assert(vals.color === "Black", "Color filled from the item's attributes");
  assert(vals.desc.includes("wireless headphones in good condition"), "description typed into the editor");
  assert(vals.fmt === "FixedPrice", "Buy It Now selected");
  assert(!vals.offers, "offers turned off");
  assert(vals.ship === "ACTUAL_RATE,ACTUAL_RATE", "eBay's default settings: standard shipping, calculated cost");
  assert(!vals.freeShip && !vals.pickupToo, "free shipping off, local pickup not added");
  assert(vals.files === 1, "photo uploaded (eBay-style counter went up; input emptied after)");
  assert(!vals.submitted, "List it was NOT clicked");
  assert(vals.listOutline.includes("solid"), "List it button highlighted for the user");
  await ebayTab.screenshot({ path: `${out}/e2e-filled.png` });

  // The user clicks List it; eBay shows its confirmation page.
  await ebayTab.goto("https://www.ebay.com/sl/success?id=1");
  await ebayTab.waitForSelector("#resale-tool-panel >> text=Live on eBay", { timeout: 15000 });
  const view = await (await fetch(`${APP}/api/items/${itemId}`)).json();
  assert(view.item.status === "listed", "item marked Listed");
  assert(view.listings[0].listingUrl === "https://www.ebay.com/itm/123456789012", "listing URL captured");
  assert(view.postJobs[0].status === "posted", "job recorded as posted");

  await app.reload();
  await app.waitForSelector("text=Live:");
  await app.screenshot({ path: `${out}/e2e-app.png`, fullPage: true });
  await ctx.close();
  console.log("E2E PASSED");
})().catch((e) => { console.error(e); process.exit(1); });
