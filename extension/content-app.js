// Runs on the Resale tool's own pages. Lets the app hand a posting job to the
// extension (window.postMessage -> background) and tells the app it's installed.
(() => {
  document.documentElement.dataset.resaleExtension = chrome.runtime.getManifest().version;
  window.addEventListener("message", async (e) => {
    if (e.source !== window || e.origin !== location.origin) return;
    const m = e.data;
    if (!m || m.source !== "resale-app") return;
    if (m.type === "startJob" && typeof m.jobId === "string") {
      const res = await chrome.runtime.sendMessage({ type: "startJob", jobId: m.jobId, appUrl: location.origin });
      window.postMessage({ source: "resale-ext", type: res?.ok ? "jobStarted" : "jobError", jobId: m.jobId, error: res?.error }, location.origin);
    }
  });
})();
