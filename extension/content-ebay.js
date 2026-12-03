// Runs on eBay search pages. Does nothing unless the page was opened from the
// Resale tool (URL hash "#resale-item=<id>"). Reads only what is on screen and
// sends it when you click the button. Never clicks anything on eBay.
(() => {
  const m = location.hash.match(/resale-item=([A-Za-z0-9_-]+)/);
  if (!m) return;
  const itemId = m[1];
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

  function readCards() {
    let cards = [];
    for (const sel of S.searchCard) {
      cards = [...document.querySelectorAll(sel)];
      if (cards.length) break;
    }
    return cards.map((card) => ({
      title: text(first(card, S.title)),
      priceText: text(first(card, S.price)),
      captionText: text(first(card, S.caption)),
      conditionText: text(first(card, S.condition)),
      url: first(card, S.link)?.href || undefined,
    })).filter((c) => c.title && c.priceText);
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
      : "Resale tool: no results found on this page. eBay's layout may have changed; add comps by hand in the app.";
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
      msg.textContent = `Could not send: ${res?.error || "unknown error"}. Check the extension options.`;
      btn.disabled = false;
      btn.textContent = "Try again";
    }
  });
})();
