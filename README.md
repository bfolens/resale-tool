# Resale tool

Personal tool that turns a few photos of an item into a reviewed listing: identify the item, find what you paid for it in Gmail, price it from recent eBay sold listings, draft the listing, and approve it. Nothing is ever posted without your approval and your own click on the marketplace's Post button.

Built so far: **milestone 1** (item to draft) and **milestone 2** (eBay assisted posting). Facebook Marketplace and Craigslist (M3) and inventory/sold tracking (M4) come next.

## Automatic proposal

Add photos to a new item and the listing fills itself in, with no button to press:

1. Claude identifies the item from the photos (brand, model, condition) and suggests short eBay search terms.
2. If Gmail is connected, it looks for your order and takes it when the match is strong (75%+ with a price). Weaker matches wait for you under Purchase.
3. The extension reads recent eBay sold listings in a small background window: the exact model in the same condition first, then any condition, then broader searches, until it has 8 sales. Results from broader searches are kept only if they name the same model number, and eBay's "results matching fewer words" filler is ignored. eBay has to be signed in in that browser.
4. It also checks what the item costs new today (new Buy It Now listings of the same model, else what you paid).
5. The price: with 3+ recent sales, the sales decide, capped at 90% of the new price. With fewer, they are averaged with an estimate from the new price, condition (new 85%, like new 75%, good 60%, fair 45%, for parts 20%) and age (about 15% less per year since purchase, or since the model came out). With none, the estimate stands alone. The Price step lists each of these numbers.
6. The title and description are written.

The **Proposal** box at the top says what was found and what to check. Anything you type (brand, model, price, edited text) is kept on **Refresh prices** or **Redo from photos**. Nothing is approved or posted without you.

## What works in M1

| Step | What happens |
| --- | --- |
| Photos | 1 to 12 photos per item (upload or phone camera), reorder, cover, delete. Every photo is re-encoded with all metadata (incl. GPS) removed; the original stays on your disk and is never served. |
| Identify | Claude reads the photos (labels and model numbers first) and fills brand, model, category, attributes, condition, with a confidence score. Under 70% it asks you to confirm. Your edits always win over a re-run. |
| Purchase | Read-only Gmail search for the order email; Claude reads only the excerpt near the item. Top 3 matches with evidence and a link to the email. Confirm one, mark "not found", or type it in. Private unless you tick "show original price". |
| Price | Filled by the proposal (above). The listings behind the price are under "The N listings behind this price"; untick any that aren't the same item. You can still open the search yourself and click **Send comps**. Outliers are dropped, a price and range are suggested by your preference (fast, balanced, maximize), with % of what you paid. Comps can also be added by hand. |
| Draft | Claude writes a title and description from confirmed facts only. Numbers in the text that are not in the facts are flagged on review. |
| Review | Master draft plus the eBay version (80-char title, item specifics, condition mapping, pickup location), validation errors and warnings, per-platform overrides, Approve. Approval is logged; any edit afterwards sends the item back to review. |

## Posting to eBay (M2)

On an approved item, the **Post** step has **Post to eBay**. The app creates a post job and hands it to the extension, which opens eBay in a new tab with a small panel at the bottom right, and then works on its own at a human pace:

1. **eBay's start pages**: it searches for brand and model, picks **Continue without match** (so your own title and details are used), chooses the condition and opens eBay's listing form.
2. **The form**: it uploads the photos and fills the title, brand and model (eBay's item-specific pickers, choosing eBay's own value when one matches, else adding yours), checks the condition, types the description, switches to **Buy It Now**, sets the price, and sets offers and delivery from your eBay settings (shipping method, calculated / flat / free cost, optional local pickup, or pickup only).
3. If a field can't be filled, it **stops**, outlines the field in red, and says which step failed (also recorded in the app). Fill it yourself and press *I did it, continue*, or *Try again*.
4. When done, it outlines eBay's **List it** button in green. **You click it.** The extension refuses to click any post/submit control.
5. When eBay shows the live listing, the extension sends the link back and the item becomes **Listed**. If it misses it, paste the link in the app.

The item location comes from your eBay account settings (shown under Preferences on the form); check it before listing.

If eBay asks you to sign in, sign in normally; the job picks up after. **Copy and open** in the app (copy title, description, price, download photos, open eBay's sell page) works with no extension at all. Every job and step is in the item's history.

Selectors for eBay's sell pages live in `extension/selectors.js` (`ebayPrelist`, `ebayForm`). They were checked field by field on eBay's real signed-in sell pages on 2026-12-03, and the end-to-end test (`tests/e2e`) runs the extension against stand-in pages that copy that structure. If eBay changes its layout, a stop names the field to fix.

## Setup

Requires Node 20+.

```bash
npm install
cp .env.example .env.local   # then fill it in, see below
npm run dev                  # http://localhost:3000
```

`.env.local`:

- **Claude**: easiest is to paste a key in the app under **Settings → Claude API** (checked, then stored encrypted). Or set `ANTHROPIC_API_KEY` here, or run `ant auth login` once (`ant auth login   # or set ANTHROPIC_API_KEY`). Keys: https://platform.claude.com/settings/keys
- **APP_SECRET**: `openssl rand -hex 32`. Encrypts the Gmail token at rest.
- **Gmail** (optional, for purchase lookup): in Google Cloud console create a project, enable the Gmail API, set up the OAuth consent screen (External, add yourself as a test user), then create an OAuth client of type *Web application* with redirect URI `http://localhost:3000/api/gmail/callback`. Put its ID and secret in `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, then use **Settings → Connect Gmail**. Scope is `gmail.readonly` only.
- **EXTENSION_TOKEN**: `openssl rand -hex 16`.

Then in **Settings**, set your pickup area (neighborhood, never your street address) and ZIP. Under **Marketplaces**, set what differs per site: delivery (eBay ships by default; Marketplace and Craigslist are pickup only), shipping cost, offers, a price adjustment and the description footer.

### Chrome extension

1. Open `chrome://extensions`, turn on Developer mode, **Load unpacked**, pick the `extension/` folder. (After pulling a new version, press the reload icon on the extension.)
2. Open the app (http://localhost:3000) once: the extension pairs itself with the app automatically. The extension's options page has **Test connection** to check.
3. On an item's Price step, click **Open eBay sold listings**. eBay only shows sold results when you are signed in. A small panel appears bottom-right; click **Send comps**.

For comps, the extension only reads search results on pages you open from the app (it ignores any eBay page without the app's `#resale-item=` tag) and never clicks anything on eBay. Selectors live in `extension/selectors.js` so a layout change is a one-file fix; they were checked against live eBay search results on 2026-12-03.

## Layout

```
src/core/      platform-neutral logic (types, pricing, matching, adapters, status rules); no Node or DB code, reusable by a phone app
src/server/    SQLite repository, photo processing, Claude calls, Gmail, workflow service
app/api/       HTTP API used by the web UI (and later the phone app and extension)
app/           web screens: items, item workflow, settings
extension/     Chrome MV3 extension: comps reader, eBay form filler (lib-fill.js, content-ebay-post.js), selectors.js
tests/         vitest: core rules + server workflow with the model mocked
```

Adding a marketplace = one adapter in `src/core/adapters/` (map, validate, comps search URL) plus its extension scripts.

## Decisions taken from the FSD defaults

- **Model**: `claude-opus-5-5` for identification, receipt reading and drafting (override with `CLAUDE_MODEL`). Server-side refusal fallback is enabled.
- **Database**: SQLite in `./data` for a local single-user install instead of Postgres; all SQL is in `src/server/repo.ts`, so moving to Postgres for hosting is contained.
- **Hosting**: runs locally, bound to 127.0.0.1. There is no login screen, so do not expose it to the internet as is.
- **Amazon**: order emails from Amazon found in Gmail are used now; the "Request your data" CSV import is M3.

## Tests

```bash
npm test          # unit and workflow tests
npm run typecheck
npm run e2e       # real extension in Chromium against stand-in eBay pages (see tests/e2e/run.js)
```
