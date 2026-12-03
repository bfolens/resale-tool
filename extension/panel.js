// Small floating panel shown on marketplace pages while a job is active.
globalThis.ResalePanel = (() => {
  let root;
  function ensure() {
    if (root) return root;
    root = document.createElement("div");
    root.id = "resale-tool-panel";
    root.style.cssText =
      "position:fixed;right:16px;bottom:16px;z-index:2147483647;background:#fff;color:#111;border:1px solid #c9ced6;" +
      "border-radius:10px;padding:12px 14px;font:14px/1.4 system-ui,sans-serif;box-shadow:0 6px 24px rgba(0,0,0,.18);width:320px;max-height:70vh;overflow:auto";
    document.body.append(root);
    return root;
  }
  function render({ title, body, steps = [], buttons = [] }) {
    const r = ensure();
    r.replaceChildren();
    const h = document.createElement("div");
    h.style.cssText = "font-weight:700;margin-bottom:6px";
    h.textContent = title;
    r.append(h);
    if (body) {
      const p = document.createElement("div");
      p.style.cssText = "margin-bottom:8px";
      p.textContent = body;
      r.append(p);
    }
    if (steps.length) {
      const ul = document.createElement("ul");
      ul.style.cssText = "margin:0 0 8px;padding-left:18px";
      for (const s of steps) {
        const li = document.createElement("li");
        li.textContent = `${s.state === "ok" ? "✓" : s.state === "fail" ? "✕" : s.state === "run" ? "…" : "○"} ${s.label}${s.note ? `: ${s.note}` : ""}`;
        li.style.color = s.state === "fail" ? "#d1242f" : s.state === "ok" ? "#1a7f37" : "#444";
        ul.append(li);
      }
      r.append(ul);
    }
    const row = document.createElement("div");
    row.style.cssText = "display:flex;gap:8px;flex-wrap:wrap";
    for (const b of buttons) {
      const el = document.createElement("button");
      el.textContent = b.label;
      el.style.cssText = `padding:6px 12px;border-radius:6px;border:1px solid ${b.primary ? "#1f6feb" : "#c9ced6"};background:${b.primary ? "#1f6feb" : "#fff"};color:${b.primary ? "#fff" : "#111"};cursor:pointer;font:inherit`;
      el.addEventListener("click", b.onClick);
      row.append(el);
    }
    r.append(row);
  }
  function remove() {
    root?.remove();
    root = null;
  }
  return { render, remove };
})();
