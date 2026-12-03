// eBay posting flow (F7.2 to F7.6). Runs only while the app has handed the
// extension an approved job. It walks eBay's sell pages on its own, at a human
// pace: product search -> "continue without match" -> condition -> listing form,
// then fills the form one field at a time. It stops on the first field it can't
// fill, and never clicks eBay's own List it button: you do that.
// Field selectors were checked on eBay's real sell pages on 2026-12-03 (selectors.js).
(async () => {
  const F = globalThis.ResaleFill;
  const P = globalThis.ResalePanel;
  const S = globalThis.RESALE_SELECTORS;

  const send = (msg) => chrome.runtime.sendMessage(msg);
  const { job } = (await send({ type: "getActive" })) || {};
  if (!job || job.payload.platform !== "ebay") return;
  const L = job.payload.listing;
  const report = (r) => send({ type: "report", jobId: job.jobId, report: r });

  // eBay's condition labels vary by category; first match wins.
  const CONDITION = {
    new: [/^new$/i, /^brand new$/i, /^new with/i],
    like_new: [/like new/i, /excellent/i, /^used$/i, /^pre-owned/i],
    good: [/^used$/i, /^pre-owned$/i, /good/i, /^pre-owned/i],
    fair: [/^used$/i, /^pre-owned$/i, /fair/i, /acceptable/i, /^pre-owned/i],
    for_parts: [/for parts/i, /not working/i, /fair/i],
  };
  const wantedCondition = CONDITION[L.conditionKey] || CONDITION.good;

  const stopButton = { label: "Stop", onClick: async () => { await send({ type: "cancel" }); P.render({ title: "Resale tool", body: "Stopped. Nothing was posted. You can close this tab." }); } };

  // ---------- F7.6: signed out ----------
  if (location.hostname === "signin.ebay.com") {
    await report({ step: "login", ok: true, message: "eBay asked to sign in" });
    P.render({ title: "Resale tool", body: "Sign in to eBay as usual. The Resale tool picks up where it left off.", buttons: [stopButton] });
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

  // A job that already filled its form, or one left over from an earlier day, never
  // touches another sell page: those are listings you're making yourself.
  const thisDraft = new URLSearchParams(location.search).get("draftId");
  const ownDraft = thisDraft && (job.completed || []).some((k) => k.startsWith(`${thisDraft}:`));
  if (!ownDraft && (job.status === "filled" || (job.startedAt && Date.now() - job.startedAt > 12 * 3600 * 1000))) return;

  // ---------- Step 1: eBay's start pages, done for you ----------
  if (location.pathname.startsWith("/sl/prelist") || location.pathname.startsWith("/sl/sell")) {
    await prelist();
    return;
  }

  // ---------- Step 2: the listing form ----------
  if (!location.pathname.startsWith("/lstng")) return;

  const STEPS = [
    { key: "photos", label: `Photos (${job.payload.photos.length})`, run: fillPhotos },
    { key: "title", label: "Title", run: () => fillText(S.ebayForm.title, L.title) },
    { key: "condition", label: `Condition: ${L.condition}`, run: checkCondition },
    { key: "brand", label: `Brand: ${L.brand}`, run: () => fillSpecific("Brand", L.brand), skip: !L.brand },
    { key: "model", label: `Model: ${L.model}`, run: () => fillSpecific("Model", L.model), skip: !L.model },
    { key: "specifics", label: "Other item specifics", run: fillOtherSpecifics },
    { key: "description", label: "Description", run: fillDescription },
    { key: "format", label: "Format: Buy It Now", run: () => pickListbox(S.ebayForm.format, /buy it now/i, "FixedPrice") },
    { key: "offers", label: L.allowOffers ? "Offers: on" : "Offers: off (fixed price)", run: () => setOffers(!!L.allowOffers), optional: true },
    { key: "delivery", label: `Delivery: ${L.fields?.delivery || "local pickup only"}`, run: fillDelivery },
    // Last: eBay may refill its own suggested price when other pricing or delivery settings change.
    { key: "price", label: `Price: $${L.price}`, run: fillPrice },
  ].filter((s) => !s.skip);
  const draftId = new URLSearchParams(location.search).get("draftId") || location.pathname;
  const doneKey = (k) => `${draftId}:${k}`;
  const state = Object.fromEntries(STEPS.map((s) => [s.key, (job.completed || []).includes(doneKey(s.key)) ? "ok" : "todo"]));
  const notes = {};

  function draw(extra = {}) {
    P.render({
      title: "Resale tool: eBay, filling the form",
      body: extra.body ?? "Filling in the approved listing. Nothing is posted: you check the form and click List it yourself.",
      steps: STEPS.map((s) => ({ label: s.label, state: state[s.key], note: notes[s.key] })),
      buttons: extra.buttons ?? [stopButton],
    });
  }
  draw();
  // Let eBay finish building the form, then start on its own.
  await F.waitFor(() => F.find(S.ebayForm.title), 15000);
  await F.sleep(1500);
  runFrom(0);

  async function runFrom(start) {
    for (let i = start; i < STEPS.length; i++) {
      const s = STEPS[i];
      if (state[s.key] === "ok") continue;
      state[s.key] = "run";
      draw({ body: "Filling…" });
      let res;
      try {
        res = await s.run();
      } catch (e) {
        res = { ok: false, message: e.message };
      }
      if (res.ok) {
        state[s.key] = "ok";
        if (res.note) notes[s.key] = res.note;
        await send({ type: "markDone", jobId: job.jobId, step: doneKey(s.key) });
        await report({ step: s.key, ok: true, status: "running", message: res.note });
        await F.humanPause();
        continue;
      }
      if (s.optional) {
        state[s.key] = "fail";
        notes[s.key] = `${res.message || "not found"}; check it yourself`;
        await report({ step: s.key, ok: false, status: "running", message: notes[s.key] });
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
          { label: "Try again", onClick: () => { state[s.key] = "todo"; runFrom(i); } },
          stopButton,
        ],
      });
      return;
    }
    // Final check: read back what eBay now shows, since its redraws can undo earlier steps.
    const off = await finalCheck();
    if (off.length) {
      await report({ step: "verify", ok: false, status: "running", message: off.join("; ") });
      draw({
        body: `Almost done, but eBay changed these after they were filled: ${off.join("; ")}. Fix them, then continue.`,
        buttons: [{ label: "Check again", primary: true, onClick: () => runFrom(STEPS.length) }, stopButton],
      });
      return;
    }
    await report({ step: "ready", ok: true, status: "filled", message: "Form filled; waiting for you to click List it" });
    const post = F.find(S.ebayForm.postButton);
    if (post) F.highlight(post, "#1a7f37");
    draw({ body: "Done. Check every field and photo (and the item location under Preferences), then click eBay's own List it button, outlined in green. The app saves the link once the listing is live." });
  }

  async function finalCheck() {
    const off = [];
    for (let attempt = 0; attempt < 2; attempt++) {
      off.length = 0;
      await F.settle(1000, 6000);
      const price = F.find(S.ebayForm.price);
      if (Number(String(price?.value ?? "").replace(/[^0-9.]/g, "")) !== Number(L.price)) {
        off.push(`price shows $${price?.value ?? "?"}`);
        if (attempt === 0) { await fillPrice(); continue; }
      }
      if (document.querySelector(S.ebayForm.format)?.value !== "FixedPrice") off.push("format isn't Buy It Now");
      off.push(...deliveryProblems());
      const missing = requiredSpecifics().filter((n) => !specificValue(n));
      if (missing.length) off.push(`eBay requires ${missing.join(", ")}`);
      if (!off.length) break;
    }
    return off;
  }

  // ---------- step 1 ----------

  async function prelist() {
    const query = [L.brand, L.model].filter(Boolean).join(" ") || L.title;
    const say = (body, buttons = [stopButton]) => P.render({ title: "Resale tool: eBay, getting to the form", body, buttons });
    say(`Searching eBay for "${query}", then continuing without a catalog match and choosing "${L.condition}". Nothing is posted.`);
    // Typing into eBay's start page sends some items (tablets, phones) to a
    // "sell your device for cash" page instead, so go straight to the match step.
    if (location.pathname.startsWith("/sl/prelist/suggest")) {
      await report({ step: "prelist-search", ok: true, status: "running", message: query });
      location.assign(`/sl/prelist/identify?title=${encodeURIComponent(query)}&isUid=false&sr=sug`);
      return;
    }
    const deadline = Date.now() + 90000;
    let searched = false;
    let continued = false;
    // The pages change in place, so look at what's on screen until the form opens.
    while (Date.now() < deadline) {
      // Clothing and shoes get a full "Select condition" page of buttons instead of a dialog.
      const grades = [...document.querySelectorAll(S.ebayPrelist.conditionGrade)].filter(F.visible);
      if (grades.length) {
        const gradeLabel = (g) => F.text(g.querySelector(S.ebayPrelist.conditionGradeLabel) || g);
        let grade = null;
        for (const re of wantedCondition) { grade = grades.find((g) => re.test(gradeLabel(g))); if (grade) break; }
        if (!grade) {
          await report({ step: "prelist-condition", ok: false, status: "running", message: `No condition like "${L.condition}" offered` });
          say(`Pick the condition yourself (eBay doesn't offer "${L.condition}" here), then press Continue.`);
          return;
        }
        if (grade.getAttribute("aria-pressed") !== "true") F.safeClick(grade);
        const next = await F.waitFor(() => { const b = F.findButton(S.ebayPrelist.conditionGradeContinue); return b && !b.disabled ? b : null; }, 3000);
        if (next) {
          await report({ step: "prelist-condition", ok: true, status: "running", message: gradeLabel(grade) });
          F.safeClick(next);
          say("Opening eBay's listing form…");
          return;
        }
        await F.sleep(700);
        continue;
      }
      const radios = [...document.querySelectorAll(S.ebayPrelist.conditionRadio)].filter(F.visible);
      if (radios.length) {
        const radio = pickConditionRadio(radios);
        if (!radio) {
          await report({ step: "prelist-condition", ok: false, status: "running", message: `No condition like "${L.condition}" offered` });
          say(`Pick the condition yourself (eBay doesn't offer "${L.condition}" here), then press "Continue to listing".`);
          return;
        }
        F.safeClick(radio);
        await F.humanPause();
        const next = F.findButton(S.ebayPrelist.conditionContinue);
        if (next && !next.disabled) {
          await report({ step: "prelist-condition", ok: true, status: "running", message: labelOf(radio) });
          F.safeClick(next);
          say("Opening eBay's listing form…");
          return;
        }
      }
      // When eBay can't place the item it asks for a category first.
      const cats = [...document.querySelectorAll(S.ebayPrelist.categorySuggestion)].filter(F.visible);
      if (cats.length) {
        const cat = pickCategory(cats);
        await F.humanPause();
        await report({ step: "prelist-category", ok: true, status: "running", message: F.text(cat) });
        F.safeClick(cat, { pickerChoice: true });
        await F.sleep(2000);
        continue;
      }
      const noMatch = !continued && F.findButton(S.ebayPrelist.noMatch);
      if (noMatch) {
        await F.humanPause();
        await report({ step: "prelist-match", ok: true, status: "running", message: "Continued without a catalog match" });
        F.safeClick(noMatch);
        continued = true;
        await F.sleep(1500);
        continue;
      }
      const box = !searched && F.find(S.ebayPrelist.search);
      if (box) {
        F.setValue(box, query);
        await F.humanPause();
        const go = F.find(S.ebayPrelist.searchButton);
        if (go) F.safeClick(go);
        else box.form?.requestSubmit?.();
        searched = true;
        await report({ step: "prelist-search", ok: true, status: "running", message: query });
        await F.sleep(2500);
        continue;
      }
      await F.sleep(700);
    }
    await report({ step: "prelist", ok: false, status: "running", message: "eBay's start pages didn't look as expected" });
    say("eBay's start pages didn't look as expected. Get to the listing form yourself (search, continue, pick the condition); filling starts there by itself.");
  }

  /** eBay's suggested category that shares the most words with ours, else its first suggestion. */
  function pickCategory(cards) {
    const words = (str) => new Set((str || "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2));
    const ours = words([L.category, L.title].filter(Boolean).join(" "));
    let best = cards[0];
    let bestScore = 0;
    for (const c of cards) {
      const leaf = F.text(c).split(">").pop();
      const score = [...words(leaf)].filter((w) => ours.has(w) || ours.has(w.replace(/s$/, ""))).length;
      if (score > bestScore) { best = c; bestScore = score; }
    }
    return best;
  }

  function labelOf(input) {
    return F.text(document.querySelector(`label[for="${CSS.escape(input.id)}"]`) || input.closest("label")) || input.value;
  }

  function pickConditionRadio(radios) {
    for (const re of wantedCondition) {
      const r = radios.find((x) => re.test(labelOf(x)));
      if (r) return r;
    }
    return null;
  }

  // ---------- step 2 implementations ----------

  function fillText(spec, value) {
    const el = F.find(spec);
    if (!el) return { ok: false, message: "field not found" };
    return F.setValue(el, value) ? { ok: true } : { ok: false, el, message: "value didn't stick" };
  }

  async function fillPrice() {
    // eBay redraws the pricing section for a few seconds after switching to Buy It Now
    // and may autofill a suggested price, so set it, wait, and read it back from the page.
    const amount = (el) => Number(String(el?.value ?? "").replace(/[^0-9.]/g, ""));
    let el = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      await F.settle(1000, 8000);
      el = await F.waitFor(() => F.find(S.ebayForm.price), 8000);
      if (!el) continue;
      F.setValue(el, String(L.price));
      await F.sleep(1500);
      await F.settle(800, 5000);
      el = F.find(S.ebayForm.price);
      if (amount(el) === Number(L.price)) return { ok: true };
    }
    return { ok: false, el, message: el ? `eBay shows $${amount(el)}, not $${L.price}` : "price field not found" };
  }

  function checkCondition() {
    const el = F.find(S.ebayForm.conditionValue);
    if (!el) return { ok: false, message: "condition not found" };
    const shown = F.text(el);
    if (wantedCondition.some((re) => re.test(shown))) return { ok: true, note: shown };
    return { ok: false, el, message: `eBay shows "${shown}"; change it to ${L.condition}` };
  }

  /** Item specifics: open the picker, search, pick the matching option or add our own value. */
  async function fillSpecific(name, value) {
    // eBay redraws the specifics after each pick, so the field can be gone for a moment.
    await F.settle(800, 5000);
    const btn = await F.waitFor(() => { const b = document.querySelector(S.ebayForm.specificButton(name)); return b && F.visible(b) ? b : null; }, 6000);
    if (!btn) return { ok: true, note: `eBay doesn't ask for ${name} in this category` };
    const norm = (s) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
    const current = F.text(btn);
    if (current && current !== name && (norm(current) === norm(value) || norm(current).includes(norm(value)))) return { ok: true, note: `eBay already has "${current}"` };
    btn.scrollIntoView({ block: "center" });
    F.safeClick(btn);
    const box = await F.waitFor(() => { const b = document.querySelector(S.ebayForm.specificSearch(name)); return b && F.visible(b) ? b : null; }, 3000);
    if (!box) return { ok: false, el: btn, message: `${name} picker didn't open` };
    F.setValue(box, value, { blur: false });
    // eBay searches its value list as you type; results can take a second or two.
    const scope = box.closest("[class*='filter-menu'], [class*='menu']") || box.parentElement.parentElement.parentElement.parentElement;
    const exactOption = () => [...(scope?.querySelectorAll(S.ebayForm.specificOption) || [])].find((o) => F.visible(o) && norm(F.text(o)) === norm(value));
    // eBay's button reads "Add custom value" followed by what was typed.
    const customButton = () => [...document.querySelectorAll(S.ebayForm.specificCustom)].find((c) => F.visible(c) && norm(F.text(c)).replace(/^addcustomvalue/, "") === norm(value));
    let target = (await F.waitFor(exactOption, 5000)) || (await F.waitFor(customButton, 1000));
    if (!target) {
      // eBay's value search sometimes misses the first keystrokes; type it again and wait longer.
      F.setValue(box, "", { blur: false });
      await F.sleep(300);
      F.setValue(box, value, { blur: false });
      target = (await F.waitFor(exactOption, 8000)) || (await F.waitFor(customButton, 2000));
    }
    if (!target) return { ok: false, el: btn, message: `couldn't choose "${value}"` };
    F.safeClick(target);
    const now = await F.waitFor(() => {
      const t = F.text(document.querySelector(S.ebayForm.specificButton(name)));
      return norm(t).includes(norm(value)) ? t : null;
    }, 4000);
    return now ? { ok: true } : { ok: false, el: btn, message: `${name} shows "${F.text(document.querySelector(S.ebayForm.specificButton(name)))}"` };
  }

  /**
   * Required item specifics beyond brand and model (Type, Size, ...): take eBay's own
   * suggestions ("Apply all"), then our attributes where names match, then stop on
   * any required one that's still empty.
   */
  async function fillOtherSpecifics() {
    const applied = [];
    const apply = F.findButton(S.ebayForm.specificsApplyAll);
    if (apply) {
      apply.scrollIntoView({ block: "center" });
      F.safeClick(apply);
      await F.sleep(1500);
      await F.settle(800, 6000);
      applied.push("eBay's suggestions");
    }
    const ours = Object.entries(L.fields || {}).filter(([k, v]) => v && !["format", "delivery", "Brand", "Model"].includes(k));
    for (const [k, v] of ours) {
      const name = [...document.querySelectorAll("button[name^='attributes.']")].map((b) => b.name.slice(11)).find((n) => n.toLowerCase() === k.toLowerCase());
      if (!name || specificValue(name)) continue;
      const r = await fillSpecific(name, String(v));
      if (r.ok) applied.push(name);
    }
    let missing = requiredSpecifics().filter((n) => !specificValue(n));
    if (missing.length) {
      // Still empty: show the app eBay's choices for each and let it pick from the item's facts.
      const fields = [];
      for (const name of missing) fields.push({ name, options: await specificOptions(name) });
      const res = await send({ type: "specifics", jobId: job.jobId, fields }).catch(() => null);
      for (const [name, value] of Object.entries(res?.ok ? res.values : {})) {
        if (!missing.includes(name) || specificValue(name)) continue;
        const r = await fillSpecific(name, String(value));
        if (r.ok) applied.push(name);
      }
      missing = requiredSpecifics().filter((n) => !specificValue(n));
    }
    if (missing.length) {
      return { ok: false, el: document.querySelector(S.ebayForm.specificButton(missing[0])), message: `eBay requires ${missing.join(", ")}` };
    }
    return { ok: true, note: applied.length ? `filled: ${applied.join(", ")}` : undefined };
  }

  /** The values eBay offers for an item specific (opens its picker, reads, closes it). */
  async function specificOptions(name) {
    const btn = document.querySelector(S.ebayForm.specificButton(name));
    if (!btn) return [];
    btn.scrollIntoView({ block: "center" });
    F.safeClick(btn);
    const box = await F.waitFor(() => { const b = document.querySelector(S.ebayForm.specificSearch(name)); return b && F.visible(b) ? b : null; }, 3000);
    if (!box) return [];
    const scope = box.closest("[class*='filter-menu'], [class*='menu']") || box.parentElement.parentElement.parentElement.parentElement;
    const read = () => [...(scope?.querySelectorAll(S.ebayForm.specificOption) || [])].filter(F.visible).map((o) => F.text(o)).filter(Boolean);
    await F.waitFor(() => read().length > 0, 3000);
    const options = [...new Set(read())].slice(0, 60);
    // Close it again so fillSpecific opens it fresh.
    if (F.visible(box)) F.safeClick(btn);
    await F.waitFor(() => !F.visible(box), 1500);
    if (F.visible(box)) box.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
    await F.sleep(300);
    return options;
  }

  function specificValue(name) {
    const t = F.text(document.querySelector(S.ebayForm.specificButton(name)));
    return t && t !== name ? t : "";
  }

  function requiredSpecifics() {
    const label = [...document.querySelectorAll("span, h3, h4, div")].find((e) => e.children.length === 0 && S.ebayForm.requiredLabel.test(F.text(e)));
    const section = label?.closest(S.ebayForm.specificsSection);
    if (!section) return [];
    return [...section.querySelectorAll("button[name^='attributes.']")].map((b) => b.name.slice(11));
  }

  async function fillDescription() {
    const frame = document.querySelector(S.ebayForm.descriptionFrame);
    const doc = frame?.contentDocument;
    const ed = doc?.querySelector(S.ebayForm.descriptionEditor);
    if (!ed) return { ok: false, el: frame, message: "description editor not found" };
    return F.typeRichText(ed, L.description) ? { ok: true } : { ok: false, el: frame, message: "editor didn't accept the text" };
  }

  /** eBay's styled dropdowns: a button over a hidden <select>. */
  /** Like pickListbox, for a select found by a function; ok(value) says whether the result is acceptable. */
  async function pickListboxEl(getSel, optionText, ok) {
    await F.settle(800, 8000);
    const sel = await F.waitFor(getSel, 8000);
    if (!sel) return { ok: false, message: "field not found" };
    if (ok(sel.value)) return { ok: true };
    const wrap = sel.parentElement;
    const btn = wrap.querySelector("button");
    if (!btn) return { ok: false, message: "dropdown not found" };
    btn.scrollIntoView({ block: "center" });
    F.safeClick(btn);
    await F.sleep(400);
    const opt = [...wrap.querySelectorAll("[role='option']")].find((o) => optionText.test(F.text(o)));
    if (!opt) return { ok: false, el: btn, message: "option not offered" };
    F.safeClick(opt);
    await F.sleep(800);
    await F.settle(1000, 10000);
    const again = await F.waitFor(getSel, 8000);
    return again && ok(again.value) ? { ok: true } : { ok: false, el: again?.parentElement?.querySelector("button") || btn, message: "choice didn't stick" };
  }

  async function pickListbox(selectCss, optionText, value) {
    await F.settle(800, 8000);
    const sel = await F.waitFor(() => document.querySelector(selectCss), 8000);
    if (!sel) return { ok: false, message: "field not found" };
    if (sel.value === value) return { ok: true };
    const wrap = sel.parentElement;
    const btn = wrap.querySelector("button");
    if (!btn) return { ok: false, message: "dropdown not found" };
    btn.scrollIntoView({ block: "center" });
    F.safeClick(btn);
    await F.sleep(400);
    const opt = [...wrap.querySelectorAll("[role='option']")].find((o) => optionText.test(F.text(o)));
    if (!opt) return { ok: false, el: btn, message: "option not offered" };
    F.safeClick(opt);
    // Changing format or delivery redraws that part of the form; wait for it to come back.
    await F.sleep(800);
    await F.settle(1000, 10000);
    const again = await F.waitFor(() => document.querySelector(selectCss), 8000);
    return again?.value === value ? { ok: true } : { ok: false, el: again?.parentElement?.querySelector("button") || btn, message: "choice didn't stick" };
  }

  async function setOffers(on) {
    await F.settle(800, 8000);
    const box = await F.waitFor(() => document.querySelector(S.ebayForm.bestOffer), 6000);
    if (!box) return on ? { ok: false, message: "no offers option" } : { ok: true, note: "no offers option" };
    if (box.checked !== on) F.safeClick(box);
    await F.sleep(800);
    const again = document.querySelector(S.ebayForm.bestOffer);
    return again?.checked === on ? { ok: true } : { ok: false, el: again, message: `couldn't turn offers ${on ? "on" : "off"}` };
  }

  // eBay's delivery section has two dropdowns with the same name: the shipping
  // method (includes "No shipping. Local pickup only") and the cost type
  // (Calculated / Flat), plus checkboxes for free shipping and adding local pickup.
  const shipSelects = () => [...document.querySelectorAll(S.ebayForm.shippingType)];
  const methodSelect = () => shipSelects().find((s) => [...s.options].some((o) => o.value === "NOT_SPECIFIED"));
  const costSelect = () => shipSelects().find((s) => s !== methodSelect() && [...s.options].some((o) => o.value === "ACTUAL_RATE" || o.value === "FLAT_RATE"));
  const DELIVERY = L.delivery || { mode: "pickup", shippingCost: "flat", flatShippingCost: null };

  async function fillDelivery() {
    await F.settle(800, 8000);
    if (!(await F.waitFor(methodSelect, 8000))) return { ok: false, message: "delivery options not found" };
    if (DELIVERY.mode === "pickup") return pickListboxEl(methodSelect, /local pickup only/i, (v) => v === "NOT_SPECIFIED");

    const isStandard = (v) => v && v !== "NOT_SPECIFIED" && v !== "FREIGHT_RATE";
    let r = await pickListboxEl(methodSelect, /standard shipping/i, isStandard);
    if (!r.ok) return r;
    const weight = () => {
      const lb = Number(document.querySelector(S.ebayForm.weightLb)?.value || 0);
      const oz = Number(document.querySelector(S.ebayForm.weightOz)?.value || 0);
      return lb * 16 + oz;
    };
    if (!(await F.waitFor(() => weight() > 0, 4000))) {
      return { ok: false, el: document.querySelector(S.ebayForm.weightLb), message: "eBay needs the package weight and size; enter them" };
    }
    const wantCost = DELIVERY.shippingCost === "calculated" ? "ACTUAL_RATE" : "FLAT_RATE";
    r = await pickListboxEl(costSelect, wantCost === "ACTUAL_RATE" ? /calculated/i : /flat/i, (v) => v === wantCost);
    if (!r.ok) return r;
    if (DELIVERY.shippingCost === "flat") {
      const cost = await F.waitFor(() => document.querySelector(S.ebayForm.flatShippingCost), 5000);
      if (!cost) return { ok: false, message: "flat shipping cost field not found" };
      F.setValue(cost, Number(DELIVERY.flatShippingCost || 0).toFixed(2));
      await F.settle(600, 4000);
    }
    r = await setCheckbox(S.ebayForm.freeShipping, DELIVERY.shippingCost === "free", "free shipping");
    if (!r.ok) return r;
    r = await setCheckbox(S.ebayForm.addLocalPickup, DELIVERY.mode === "both", "local pickup");
    if (!r.ok) return r;
    const off = deliveryProblems();
    return off.length ? { ok: false, el: methodSelect()?.parentElement?.querySelector("button"), message: off.join("; ") } : { ok: true };
  }

  async function setCheckbox(css, on, what) {
    const box = await F.waitFor(() => document.querySelector(css), 4000);
    if (!box) return on ? { ok: false, message: `${what} option not found` } : { ok: true };
    if (box.checked !== on) { box.scrollIntoView({ block: "center" }); F.safeClick(box); }
    await F.sleep(600);
    await F.settle(600, 5000);
    const again = document.querySelector(css);
    return !!again?.checked === on ? { ok: true } : { ok: false, el: again, message: `couldn't turn ${what} ${on ? "on" : "off"}` };
  }

  /** What on eBay's form differs from this marketplace's delivery settings. */
  function deliveryProblems() {
    const out = [];
    const method = methodSelect()?.value;
    if (DELIVERY.mode === "pickup") {
      if (method !== "NOT_SPECIFIED") out.push("delivery isn't local pickup only");
      return out;
    }
    if (!method || method === "NOT_SPECIFIED" || method === "FREIGHT_RATE") out.push("shipping isn't set to standard shipping");
    const cost = costSelect()?.value;
    const wantCost = DELIVERY.shippingCost === "calculated" ? "ACTUAL_RATE" : "FLAT_RATE";
    if (cost !== wantCost) out.push(`shipping cost type isn't ${DELIVERY.shippingCost}`);
    if (DELIVERY.shippingCost === "flat") {
      const v = Number(String(document.querySelector(S.ebayForm.flatShippingCost)?.value ?? "").replace(/[^0-9.]/g, ""));
      if (v !== Number(DELIVERY.flatShippingCost || 0)) out.push(`flat shipping shows $${v}`);
    }
    if (!!document.querySelector(S.ebayForm.freeShipping)?.checked !== (DELIVERY.shippingCost === "free")) out.push("free shipping setting is off");
    if (!!document.querySelector(S.ebayForm.addLocalPickup)?.checked !== (DELIVERY.mode === "both")) out.push("local pickup setting is off");
    return out;
  }

  async function fillPhotos() {
    const input = F.find(S.ebayForm.photos);
    if (!input) return { ok: false, message: "upload field not found" };
    const res = await send({ type: "getPhotos" });
    if (!res?.ok) return { ok: false, el: input, message: res?.error || "couldn't load photos from the app" };
    const files = res.photos.map(F.base64ToFile);
    // eBay empties the file input once it has taken the files, so count photos on the page instead.
    const counter = () => { const m = document.body.innerText.match(/(\d+)\s*\/\s*2[45]\b/); return m ? Number(m[1]) : null; };
    const before = counter();
    F.setFiles(input, input.multiple ? files : files.slice(0, 1));
    const after = await F.waitFor(() => { const n = counter(); return n !== null && before !== null && n > before ? n : null; }, 8000 + 2000 * files.length);
    if (before !== null && !after) return { ok: false, el: input, message: "eBay didn't take the photos" };
    await F.settle(1000, 15000); // uploads finish in the background
    return { ok: true, note: after ? `${after - before} added` : undefined };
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
