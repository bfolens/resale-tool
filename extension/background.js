// Relays comps from content scripts to the app (pages on https can't call
// http://localhost directly). Holds no marketplace data or credentials.
chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  if (msg?.type !== "sendComps") return false;
  (async () => {
    const { appUrl = "http://localhost:3000", token = "" } = await chrome.storage.local.get(["appUrl", "token"]);
    try {
      const r = await fetch(`${appUrl.replace(/\/$/, "")}/api/ext/comps`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Extension-Token": token },
        body: JSON.stringify(msg.payload),
      });
      const body = await r.json().catch(() => ({}));
      reply(r.ok ? { ok: true, saved: body.saved } : { ok: false, error: body.error || `HTTP ${r.status}` });
    } catch (e) {
      reply({ ok: false, error: `App not reachable at ${appUrl}. Is it running?` });
    }
  })();
  return true; // async reply
});
