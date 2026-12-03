# Extension end-to-end test

Runs the real extension in Chromium with eBay pages replaced by stand-in fixtures.

1. Start the app with `EXTENSION_TOKEN=e2e-token` and a throwaway `DATA_DIR`.
2. Create an approved item (photo, identified, priced, draft, approved) and note its id.
3. `ITEM_ID=<id> node tests/e2e/run.js`

It checks: the handoff opens eBay, the form is filled, a missing field stops the run with the step named, the List it button is highlighted and never clicked, and the live link is captured.
