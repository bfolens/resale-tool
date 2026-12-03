// eBay posting flow (F7.2 to F7.6). Runs only while the app has handed the
// extension an approved job. It fills fields when you press the button, one
// step at a time at a human pace, stops on the first field it can't fill, and
// never clicks eBay's own List/Post button: you do that.
(async () => {
  const F = globalThis.ResaleFill;
  const P = globalThis.ResalePanel;
  const S = globalThis.RESALE_SELECTORS;

  const send = (msg) => chrome.runtime.sendMessage(msg);
  const { job } = (await send({ type: "getActive" })) || {};
  if (!job || job.payload.platform !== "ebay") return;
  const L = job.payload.listing;
  const report = (r) => send({ type: "report", jobId: job.jobId, report: r });

  const CONDITION = {
    new: [/^new$/i, /new with tags/i, /brand new/i],
    like_new: [/open box/i, /like new/i, /new other/i, /excellent/i],
    good: [/^used$/i, /pre-owned/i, /good/i],
    fair: [/^used$/i, /pre-owned/i, /fair/i, /acceptable/i],
    for_parts: [/for parts/i, /not working/i],
  };

  const stopButton = { label: "Stop", onClick: async () => { await send({ type: "cancel" }); P.render({ title: "Resale tool", body: "Stopped. Nothing was posted. You can close this tab." }); } };

  // ---------- F7.6: signed out ----------
  if (location.hostname === "signin.ebay.com") {
    await report({ step: "login", ok: true, message: "eBay asked to sign in" });
    P.render({ title: "Resale tool", body: "Sign in to eBay as usual. You'll come back to the listing form and the Resale tool will pick up where it left off.", buttons: [stopButton] });
    return;
  }

  // ---------- F7.4: listing is live ----------
  const liveUrl = findLiveListingUrl();
  if (liveUrl && job.status === "filled") {
    await report({ step: "confirm", ok: true, status: "posted", listingUrl: liveUrl, message: "Listing is live" });
    P.render({ title: "Resale tool", body: `Live on eBay. Saved the link to the app: ${liveUrl}`, buttons: [{ label: "Close", onClick: () => P.remove() }] });
    return;
  }
  if (location.pathname.startsWith("/itm/")) return;

  // ---------- Step 1: prelist (find the product) ----------
  if (location.pathname.startsWith("/sl/prelist") || location.pathname.startsWith("/sl/sell")) {
    const query = [L.brand, L.model].filter(Boolean).join(" ") || L.title;
    P.render({
      title: "Resale tool: eBay, step 1 of 2",
      body: `Put "${query}" in eBay's search box. Then pick the matching product (or continue without a match) and the condition. eBay will open the listing form.`,
      buttons: [
        {
          label: "Fill the search box",
          primary: true,
          onClick: async () => {
            const el = F.find(S.ebayPrelist.search);
            if (!el || !F.setValue(el, query)) {
              await report({ step: "prelist-search", ok: false, status: "failed", message: "Couldn't find eBay's search box" });
              P.render({ title: "Resale tool", body: "Couldn't find eBay's search box. Type the item name yourself; the form step will still work.", buttons: [stopButton] });
              return;
            }
            el.focus();
            await report({ step: "prelist-search", ok: true });
            P.render({ title: "Resale tool: eBay, step 1 of 2", body: "Search box filled. Press Enter or eBay's search button, pick the match and condition.", buttons: [stopButton] });
          },
        },
        stopButton,
      ],
    });
    return;
  }

  // ---------- Step 2: the listing form ----------
  const STEPS = [
    { key: "photos", label: `Photos (${job.payload.photos.length})`, run: fillPhotos },
    { key: "title", label: "Title", run: () => fillText(S.ebayForm.title, L.title) },
    { key: "condition", label: `Condition: ${L.condition}`, run: () => fillChoice(S.ebayForm.condition, CONDITION[L.conditionKey] || [/^used$/i]), optional: true },
    { key: "brand", label: `Brand: ${L.brand}`, run: () => fillText(S.ebayForm.brand, L.brand), optional: !L.brand },
    { key: "model", label: `Model: ${L.model}`, run: () => fillText(S.ebayForm.model, L.model), optional: !L.model },
    { key: "description", label: "Description", run: fillDescription },
    { key: "format", label: "Format: Buy It Now", run: () => fillChoice(S.ebayForm.format, [/buy it now/i, /fixed price/i]), optional: true },
    { key: "price", label: `Price: $${L.price}`, run: () => fillText(S.ebayForm.price, String(L.price)) },
    { key: "localPickup", label: "Delivery: local pickup", run: () => fillChoice(S.ebayForm.localPickup, [/local pickup/i]) },
  ];
  const state = Object.fromEntries(STEPS.map((s) => [s.key, (job.completed || []).includes(s.key) ? "ok" : "todo"]));
  const notes = {};

  function draw(extra = {}) {
    P.render({
      title: "Resale tool: eBay, step 2 of 2",
      body: extra.body ?? "Press Fill to put the approved listing into this form. Nothing is posted: you check the form and click List it yourself.",
      steps: STEPS.map((s) => ({ label: s.label, state: state[s.key], note: notes[s.key] })),
      buttons: extra.buttons ?? [{ label: "Fill the form", primary: true, onClick: () => runFrom(0) }, stopButton],
    });
  }
  draw();

  async function runFrom(start) {
    for (let i = start; i < STEPS.length; i++) {
      const s = STEPS[i];
      if (state[s.key] === "ok") continue;
      state[s.key] = "run";
      draw({ body: "Filling…", buttons: [stopButton] });
      let res;
      try {
        res = await s.run();
      } catch (e) {
        res = { ok: false, message: e.message };
      }
      if (res.ok) {
        state[s.key] = "ok";
        await send({ type: "markDone", jobId: job.jobId, step: s.key });
        await report({ step: s.key, ok: true, status: "running" });
        await F.humanPause();
        continue;
      }
      // F7.5: stop, highlight, say which step failed.
      state[s.key] = "fail";
      notes[s.key] = res.message || "field not found";
      F.highlight(res.el);
      await report({ step: s.key, ok: false, status: "running", message: notes[s.key] });
      draw({
        body: `Stopped at "${s.label}". ${res.el ? "The field is outlined in red." : "eBay's layout may have changed."} Fill it in yourself, then continue.`,
        buttons: [
          { label: "I did it, continue", primary: true, onClick: async () => { state[s.key] = "ok"; notes[s.key] = "done by you"; await report({ step: s.key, ok: true, status: "running", message: "Filled by hand" }); runFrom(i + 1); } },
          stopButton,
        ],
      });
      return;
    }
    await report({ step: "ready", ok: true, status: "filled", message: "Form filled; waiting for you to click List it" });
    const post = F.find(S.ebayForm.postButton);
    if (post) F.highlight(post, "#1a7f37");
    draw({ body: "Done. Check every field and photo, then click eBay's own List it button (outlined in green). The app saves the link once the listing is live.", buttons: [stopButton] });
  }

  // ---------- step implementations ----------

  function fillText(spec, value) {
    const el = F.find(spec);
    if (!el) return { ok: false, message: "field not found" };
    if (el.tagName === "BUTTON" || el.getAttribute("role") === "combobox" && !("value" in el)) return { ok: false, el, message: "this is a picker; choose it by hand" };
    return F.setValue(el, value) ? { ok: true } : { ok: false, el, message: "value didn't stick" };
  }

  function fillChoice(spec, wanted) {
    const el = F.find(spec);
    if (!el) return { ok: false, message: "field not found" };
    return F.choose(el, wanted) ? { ok: true } : { ok: false, el, message: "no matching option" };
  }

  function fillDescription() {
    const el = F.find(S.ebayForm.description);
    if (!el) return { ok: false, message: "field not found" };
    return F.setRichText(el, L.description) ? { ok: true } : { ok: false, el, message: "editor didn't accept the text" };
  }

  async function fillPhotos() {
    const input = F.find(S.ebayForm.photos);
    if (!input) return { ok: false, message: "upload field not found" };
    const res = await send({ type: "getPhotos" });
    if (!res?.ok) return { ok: false, el: input, message: res?.error || "couldn't load photos from the app" };
    const files = res.photos.map(F.base64ToFile);
    return F.setFiles(input, input.multiple ? files : files.slice(0, 1)) ? { ok: true } : { ok: false, el: input, message: "upload field rejected the files" };
  }

  function findLiveListingUrl() {
    const m = location.pathname.match(/^\/itm\/(?:[^/]+\/)?(\d{9,15})/);
    if (m && /\b(revise|edit listing|sell similar|you.re the seller)\b/i.test(document.body.innerText)) return `https://www.ebay.com/itm/${m[1]}`;
    if (/\b(your listing is (now )?live|you.ve listed|listing (is|was) (successfully )?(submitted|created)|congratulations)\b/i.test(document.body.innerText)) {
      const a = [...document.querySelectorAll("a[href*='/itm/']")].map((x) => x.href.match(/\/itm\/(?:[^/]+\/)?(\d{9,15})/)).find(Boolean);
      if (a) return `https://www.ebay.com/itm/${a[1]}`;
    }
    return null;
  }
})();
