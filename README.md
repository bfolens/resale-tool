# Resale tool

Personal tool that turns a few photos of an item into a reviewed listing: identify the item, find what you paid for it in Gmail, price it from recent eBay sold listings, draft the listing, and approve it. Nothing is ever posted without your approval and your own click on the marketplace's Post button.

This is **milestone 1** of the FSD: item to draft, no posting. Posting through the browser extension (M2), Facebook Marketplace and Craigslist (M3), and inventory/sold tracking (M4) come next.

## What works in M1

| Step | What happens |
| --- | --- |
| Photos | 1 to 12 photos per item (upload or phone camera), reorder, cover, delete. Every photo is re-encoded with all metadata (incl. GPS) removed; the original stays on your disk and is never served. |
| Identify | Claude reads the photos (labels and model numbers first) and fills brand, model, category, attributes, condition, with a confidence score. Under 70% it asks you to confirm. Your edits always win over a re-run. |
| Purchase | Read-only Gmail search for the order email; Claude reads only the excerpt near the item. Top 3 matches with evidence and a link to the email. Confirm one, mark "not found", or type it in. Private unless you tick "show original price". |
| Price | "Open eBay sold listings" opens the search in your browser; the extension's **Send comps** button sends the results back. Outliers are dropped, a price and range are suggested by your preference (fast, balanced, maximize), with % of what you paid. Comps can also be added by hand. |
| Draft | Claude writes a title and description from confirmed facts only. Numbers in the text that are not in the facts are flagged on review. |
| Review | Master draft plus the eBay version (80-char title, item specifics, condition mapping, pickup location), validation errors and warnings, per-platform overrides, Approve. Approval is logged; any edit afterwards sends the item back to review. |

## Setup

Requires Node 20+.

```bash
npm install
cp .env.example .env.local   # then fill it in, see below
npm run dev                  # http://localhost:3000
```

`.env.local`:

- **Claude**: set `ANTHROPIC_API_KEY`, or run `ant auth login` once (`ant auth login   # or set ANTHROPIC_API_KEY`).
- **APP_SECRET**: `openssl rand -hex 32`. Encrypts the Gmail token at rest.
- **Gmail** (optional, for purchase lookup): in Google Cloud console create a project, enable the Gmail API, set up the OAuth consent screen (External, add yourself as a test user), then create an OAuth client of type *Web application* with redirect URI `http://localhost:3000/api/gmail/callback`. Put its ID and secret in `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`, then use **Settings → Connect Gmail**. Scope is `gmail.readonly` only.
- **EXTENSION_TOKEN**: `openssl rand -hex 16`.

Then in **Settings**, set your pickup area (neighborhood, never your street address), ZIP and description footer.

### Chrome extension

1. Open `chrome://extensions`, turn on Developer mode, **Load unpacked**, pick the `extension/` folder.
2. Click the extension icon, set the app address (`http://localhost:3000`) and paste the same `EXTENSION_TOKEN`.
3. On an item's Price step, click **Open eBay sold listings**. eBay only shows sold results when you are signed in. A small panel appears bottom-right; click **Send comps**.

The extension only reads search results on pages you open from the app (it ignores any eBay page without the app's `#resale-item=` tag) and never clicks anything on eBay. Selectors live in `extension/selectors.js` so a layout change is a one-file fix; they were checked against live eBay search results on 2026-12-03.

## Layout

```
src/core/      platform-neutral logic (types, pricing, matching, adapters, status rules); no Node or DB code, reusable by a phone app
src/server/    SQLite repository, photo processing, Claude calls, Gmail, workflow service
app/api/       HTTP API used by the web UI (and later the phone app and extension)
app/           web screens: items, item workflow, settings
extension/     Chrome MV3 extension (comps reader now, form filling in M2)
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
npm test          # 26 tests
npm run typecheck
```
