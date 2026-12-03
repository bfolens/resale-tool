// Runs on the Resale tool's own pages. Lets the app hand a posting job to the
// extension (window.postMessage -> background) and tells the app it's installed.
(() => {
  document.documentElement.dataset.resaleExtension = chrome.runtime.getManifest().version;
  document.documentElement.dataset.resaleCaps = "comps-auto";

  // Pair automatically: read the app's extension token from this same origin
  // and hand it to the extension, so there's nothing to paste in its options.
  fetch("/api/ext/pair", { headers: { "X-Resale-Pair": "1" }, cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((b) => b?.token && chrome.runtime.sendMessage({ type: "pair", token: b.token, appUrl: location.origin }))
    .catch(() => {});
  window.addEventListener("message", async (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const m = e.data;
    if (!m || m.source !== "resale-app") return;
    if (m.type === "reloadExtension") {
      chrome.runtime.sendMessage({ type: "reloadSelf" });
      return;
    }
    if (m.type === "fetchComps" && typeof m.itemId === "string" && Array.isArray(m.plan)) {
      const res = await chrome.runtime.sendMessage({ type: "fetchComps", itemId: m.itemId, plan: m.plan, enough: m.enough });
      window.postMessage({ source: "resale-ext", type: "compsFetched", requestId: m.requestId, ...(res || { ok: false, error: "No answer from the extension" }) }, location.origin);
      return;
    }
    if (m.type === "startJob" && typeof m.jobId === "string") {
      const res = await chrome.runtime.sendMessage({ type: "startJob", jobId: m.jobId, appUrl: location.origin, openTab: m.openTab !== false });
      window.postMessage({ source: "resale-ext", type: res?.ok ? "jobStarted" : "jobError", jobId: m.jobId, error: res?.error }, location.origin);
    }
  });
})();
