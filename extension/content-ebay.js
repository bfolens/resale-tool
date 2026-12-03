// Runs on eBay search pages. Does nothing unless the page was opened from the
// Resale tool (URL hash "#resale-item=<id>"). Reads only what is on screen and
// never clicks anything on eBay.
//  - "#resale-item=<id>": shows a small panel; you click Send comps.
//  - "#resale-item=<id>&auto=1": opened by the extension itself in a background
//    window; reads the results and hands them to the extension, which closes it.
(() => {
  const m = location.hash.match(/resale-item=([A-Za-z0-9_-]+)/);
  if (!m) return;
  const itemId = m[1];
  const auto = /[#&]auto=1\b/.test(location.hash);
  const S = globalThis.RESALE_SELECTORS.ebay;
  const sold = new URLSearchParams(location.search).get("LH_Sold") === "1";

  const first = (root, list) => {
    for (const sel of list) {
      const el = root.querySelector(sel);
      if (el) return el;
    }
    return null;
  };
  const text = (el) => (el ? el.textContent.replace(/\s+/g, " ").trim() : "");

  /** The "Results matching fewer words" divider, if eBay added one. */
  function fewerWordsDivider() {
    for (const sel of S.fewerWordsDivider) {
      for (const el of document.querySelectorAll(sel)) if (S.fewerWordsText.test(text(el))) return el;
    }
    return null;
  }

  function readCards() {
    let cards = [];
    for (const sel of S.searchCard) {
      cards = [...document.querySelectorAll(sel)];
      if (cards.length) break;
    }
    const divider = fewerWordsDivider();
    if (divider) cards = cards.filter((c) => c.compareDocumentPosition(divider) & Node.DOCUMENT_POSITION_FOLLOWING);
    return cards.map((card) => ({
      title: text(first(card, S.title)),
      priceText: text(first(card, S.price)),
      captionText: text(first(card, S.caption)),
      conditionText: text(first(card, S.condition)),
      url: first(card, S.link)?.href || undefined,
    })).filter((c) => c.title && c.priceText && !/^shop on ebay$/i.test(c.title));
  }

  if (auto) {
    // Wait for results (or a page with none), then hand them over.
    let tries = 0;
    const tick = () => {
      const comps = readCards();
      const settled = comps.length > 0 || document.readyState === "complete";
      if ((settled && tries >= 2) || tries >= 20) {
        chrome.runtime.sendMessage({ type: "autoComps", itemId, sold, comps });
        return;
      }
      tries++;
      setTimeout(tick, 500);
    };
    tick();
    return;
  }

  const panel = document.createElement("div");
  panel.style.cssText =
    "position:fixed;right:16px;bottom:16px;z-index:2147483647;background:#fff;color:#111;border:1px solid #ccc;" +
    "border-radius:10px;padding:12px 14px;font:14px system-ui;box-shadow:0 6px 24px rgba(0,0,0,.18);max-width:300px";
  const msg = document.createElement("div");
  const btn = document.createElement("button");
  btn.style.cssText = "margin-top:8px;padding:6px 12px;border-radius:6px;border:0;background:#1f6feb;color:#fff;cursor:pointer;font:inherit";
  panel.append(msg, btn);
  document.body.append(panel);

  function refresh() {
    const n = readCards().length;
    msg.textContent = n
      ? `Resale tool: ${n} ${sold ? "sold" : "active"} results on this page.`
      : "Resale tool: no matching results on this page. Try a shorter search, or add comps by hand in the app.";
    btn.textContent = `Send ${n} comps`;
    btn.disabled = n === 0;
  }
  refresh();

  btn.addEventListener("click", async () => {
    btn.disabled = true;
    btn.textContent = "Sending…";
    const comps = readCards();
    const res = await chrome.runtime.sendMessage({ type: "sendComps", payload: { itemId, platform: "ebay", sold, comps } });
    if (res?.ok) {
      msg.textContent = `Sent. The app kept ${res.saved} comps (sold in the last 90 days). You can close this tab.`;
      btn.remove();
    } else {
      msg.textContent = `Could not send: ${res?.error || "unknown error"}.`;
      btn.disabled = false;
      btn.textContent = "Try again";
    }
  });
})();
