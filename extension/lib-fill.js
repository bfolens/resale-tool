// DOM helpers for filling marketplace forms the way a person would.
// Nothing here ever clicks a submit/post control: safeClick refuses them.
globalThis.ResaleFill = (() => {
  const POST_WORDS = /\b(list it|list item|post( listing)?|publish|submit|place order|confirm and list|pay)\b/i;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const humanPause = () => sleep(400 + Math.random() * 500);

  const visible = (el) => !!el && el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden";
  const text = (el) => (el?.textContent || "").replace(/\s+/g, " ").trim();

  /** Element by CSS candidates, then by label / aria-label / placeholder text. */
  function find(spec, root = document) {
    for (const css of spec.css || []) {
      const all = [...root.querySelectorAll(css)];
      const el = all.find((e) => visible(e) || e.type === "file") || null;
      if (el) return el;
    }
    for (const re of spec.labels || []) {
      for (const label of root.querySelectorAll("label")) {
        if (!re.test(text(label))) continue;
        const target = label.htmlFor ? root.getElementById?.(label.htmlFor) || document.getElementById(label.htmlFor) : label.querySelector("input,select,textarea,[contenteditable='true']");
        if (target) return target;
      }
      const aria = [...root.querySelectorAll("[aria-label],[placeholder]")].find(
        (e) => re.test(e.getAttribute("aria-label") || "") || re.test(e.getAttribute("placeholder") || ""),
      );
      if (aria) return aria;
      const byId = [...root.querySelectorAll("[aria-labelledby]")].find((e) =>
        e.getAttribute("aria-labelledby").split(/\s+/).some((id) => re.test(text(document.getElementById(id)))),
      );
      if (byId) return byId;
    }
    return null;
  }

  /** Polls until fn() returns something truthy, or gives up and returns null. */
  async function waitFor(fn, ms = 5000, every = 250) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const v = fn();
      if (v) return v;
      await sleep(every);
    }
    return null;
  }

  /** Resolves once the page has stopped changing for `quiet` ms (or after `max` ms). */
  function settle(quiet = 1000, max = 10000) {
    return new Promise((resolve) => {
      let timer;
      const done = () => { obs.disconnect(); clearTimeout(timer); clearTimeout(cap); resolve(); };
      // Our own panel redraws don't count.
      const ours = (n) => (n.nodeType === 1 ? n : n.parentElement)?.closest?.("#resale-tool-panel");
      const obs = new MutationObserver((recs) => {
        if (recs.every((r) => ours(r.target))) return;
        clearTimeout(timer);
        timer = setTimeout(done, quiet);
      });
      obs.observe(document.body, { childList: true, subtree: true, attributes: true });
      timer = setTimeout(done, quiet);
      const cap = setTimeout(done, max);
    });
  }

  /** A visible button by CSS candidates whose text matches spec.text (if given). */
  function findButton(spec, root = document) {
    for (const css of spec.css || []) {
      const el = [...root.querySelectorAll(css)].find((e) => visible(e) && (!spec.text || spec.text.test(text(e))));
      if (el) return el;
    }
    if (spec.text) return [...root.querySelectorAll("button")].find((e) => visible(e) && spec.text.test(text(e))) || null;
    return null;
  }

  /** Types into a contenteditable editor like a paste, so the editor keeps its own state in sync. */
  function typeRichText(editor, value) {
    const doc = editor.ownerDocument;
    editor.focus();
    doc.execCommand("selectAll");
    const ok = doc.execCommand("insertText", false, value);
    if (!ok) {
      editor.textContent = value;
    }
    editor.dispatchEvent(new Event("input", { bubbles: true }));
    editor.blur();
    return text(editor).length > 0;
  }

  /** Sets a value through the native setter so React/Marko-style inputs notice. */
  function setValue(el, value, opts = {}) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, "value")?.set;
    el.focus();
    setter ? setter.call(el, value) : (el.value = value);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
    if (opts.blur !== false) el.blur();
    return String(el.value) === String(value);
  }

  function setRichText(el, value) {
    let target = el;
    if (el.tagName === "IFRAME") target = el.contentDocument?.body;
    if (!target) return false;
    if (target.tagName === "TEXTAREA" || target.tagName === "INPUT") return setValue(target, value);
    target.focus();
    target.innerHTML = "";
    for (const para of value.split(/\n{2,}/)) {
      const p = target.ownerDocument.createElement("p");
      para.split("\n").forEach((line, i) => {
        if (i) p.append(target.ownerDocument.createElement("br"));
        p.append(line);
      });
      target.append(p);
    }
    target.dispatchEvent(new Event("input", { bubbles: true }));
    target.dispatchEvent(new Event("change", { bubbles: true }));
    return text(target).length > 0;
  }

  /** Picks an option in a <select>, or a radio/checkbox labelled with the text. */
  function choose(el, wanted) {
    const res = Array.isArray(wanted) ? wanted : [wanted];
    if (el instanceof HTMLSelectElement) {
      for (const re of res) {
        const opt = [...el.options].find((o) => re.test(o.textContent) || re.test(o.value));
        if (opt) return setValue(el, opt.value);
      }
      return false;
    }
    if (el instanceof HTMLInputElement && (el.type === "checkbox" || el.type === "radio")) {
      if (!el.checked) safeClick(el);
      return el.checked;
    }
    return false;
  }

  function setFiles(input, files) {
    const dt = new DataTransfer();
    files.forEach((f) => dt.items.add(f));
    input.files = dt.files;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    return input.files.length === files.length;
  }

  function isPostControl(el, opts = {}) {
    const label = [text(el), el.getAttribute?.("aria-label"), el.value].filter(Boolean).join(" ");
    if (POST_WORDS.test(label)) return true;
    // A submit-type button is refused too, unless the caller knows this one is a
    // picker choice (eBay's category cards are untyped buttons inside a form).
    return el.type === "submit" && !opts.pickerChoice;
  }

  /** The only click helper. Throws rather than click anything that could publish. */
  function safeClick(el, opts = {}) {
    if (isPostControl(el, opts)) throw new Error("Refusing to click a post/submit control");
    el.click();
  }

  function highlight(el, color = "#d1242f") {
    if (!el) return;
    const target = el.tagName === "INPUT" && el.type === "file" ? el.closest("div,section,label") || el : el;
    target.style.outline = `3px solid ${color}`;
    target.style.outlineOffset = "2px";
    target.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  function base64ToFile(p) {
    const bin = atob(p.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return new File([bytes], p.name, { type: p.type });
  }

  return { find, findButton, waitFor, settle, typeRichText, setValue, setRichText, choose, setFiles, safeClick, isPostControl, highlight, humanPause, sleep, base64ToFile, text, visible };
})();
