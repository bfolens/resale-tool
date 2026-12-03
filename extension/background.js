// Service worker. Talks to the app (pages on https can't call http://localhost),
// keeps the one active posting job, and opens the marketplace tab.
// Holds no marketplace passwords or cookies.

async function config() {
  const { appUrl = "http://localhost:3000", token = "" } = await chrome.storage.local.get(["appUrl", "token"]);
  return { appUrl: appUrl.replace(/\/$/, ""), token };
}

/** Fetches the app's token directly (the app answers only its own extension). */
async function repair(appUrl) {
  try {
    const r = await fetch(`${appUrl}/api/ext/pair`, { headers: { "X-Resale-Pair": "1" }, cache: "no-store" });
    const b = r.ok ? await r.json() : null;
    if (b?.token) {
      await chrome.storage.local.set({ token: b.token });
      return b.token;
    }
  } catch {}
  return null;
}

async function appFetch(path, init = {}, retried = false) {
  const { appUrl, token } = await config();
  let r;
  try {
    r = await fetch(`${appUrl}${path}`, { ...init, headers: { "Content-Type": "application/json", "X-Extension-Token": token, ...(init.headers || {}) } });
  } catch {
    throw new Error(`App not reachable at ${appUrl}. Is it running?`);
  }
  if (r.status === 401 && !retried && (await repair(appUrl))) return appFetch(path, init, true);
  if (!r.ok) {
    const body = await r.json().catch(() => ({}));
    throw new Error(body.error || `HTTP ${r.status}`);
  }
  return r;
}

async function getActive() {
  const { activeJob = null } = await chrome.storage.session.get("activeJob");
  return activeJob;
}

async function setActive(job) {
  if (job) await chrome.storage.session.set({ activeJob: job });
  else await chrome.storage.session.remove("activeJob");
}

function toBase64(buf) {
  const bytes = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

// ---------- comps in a background window ----------

/** Stop widening the search once the app holds this many recent sales. */
const ENOUGH_COMPS = 8;
const PAGE_TIMEOUT_MS = 25000;
const pendingReads = new Map(); // tabId -> settle(result)

/** Loads one search in the helper tab and waits for content-ebay.js to read it. */
function readSearch(tabId, url) {
  return new Promise((resolve) => {
    const timer = setTimeout(async () => {
      const tab = await chrome.tabs.get(tabId).catch(() => null);
      settle(classify(tab?.url) || { timeout: true });
    }, PAGE_TIMEOUT_MS);
    const settle = (r) => {
      clearTimeout(timer);
      pendingReads.delete(tabId);
      resolve(r);
    };
    pendingReads.set(tabId, settle);
    chrome.tabs.update(tabId, { url }).catch(() => settle({ timeout: true }));
  });
}

/** Pages that mean "the user has to act": eBay sign-in or its bot check. */
function classify(url = "") {
  if (/^https:\/\/signin\.ebay\./.test(url)) return { signin: true };
  if (/ebay\.com\/splashui\//.test(url)) return { blocked: true };
  return null;
}

chrome.tabs.onUpdated.addListener((tabId, info) => {
  const settle = pendingReads.get(tabId);
  const c = settle && info.url && classify(info.url);
  if (c) settle(c);
});

async function fetchComps(itemId, plan, enough = ENOUGH_COMPS) {
  const valid = (plan || []).filter(
    (p) => typeof p?.url === "string" && p.url.startsWith("https://www.ebay.com/sch/") && p.url.includes(`resale-item=${itemId}`) && p.url.includes("auto=1"),
  ).slice(0, 6);
  if (!valid.length) throw new Error("Nothing to search yet: identify the item first.");

  // A small unfocused window, so the searches don't take over your screen.
  const win = await chrome.windows.create({ url: "about:blank", focused: false, state: "minimized" });
  const tabId = win.tabs[0].id;
  const tried = [];
  let total = 0;
  let replaced = false;
  let problem = null;
  try {
    for (const step of valid) {
      const r = await readSearch(tabId, step.url);
      if (r.signin || r.blocked) {
        problem = r.signin ? "signin" : "blocked";
        break;
      }
      if (!r.comps) {
        tried.push({ query: step.query, read: 0 });
        continue;
      }
      const res = await appFetch("/api/ext/comps", {
        method: "POST",
        body: JSON.stringify({ itemId, platform: "ebay", sold: r.sold, comps: r.comps, append: replaced, kind: step.kind === "new" ? "new" : "used" }),
      });
      replaced = true;
      total = (await res.json()).saved;
      tried.push({ query: step.query, read: r.comps.length });
      if (total >= enough) break;
    }
  } finally {
    chrome.windows.remove(win.id).catch(() => {});
  }
  return { saved: total, tried, problem };
}

const handlers = {
  async fetchComps(msg) {
    return fetchComps(msg.itemId, msg.plan, Number(msg.enough) > 0 ? Number(msg.enough) : ENOUGH_COMPS);
  },

  async autoComps(msg, sender) {
    pendingReads.get(sender.tab?.id)?.({ comps: Array.isArray(msg.comps) ? msg.comps : [], sold: !!msg.sold });
    return {};
  },

  async sendComps(msg) {
    const r = await appFetch("/api/ext/comps", { method: "POST", body: JSON.stringify(msg.payload) });
    return { saved: (await r.json()).saved };
  },

  async startJob(msg) {
    const { appUrl } = await config();
    if (msg.appUrl && msg.appUrl.replace(/\/$/, "") !== appUrl) {
      throw new Error(`The extension is set to ${appUrl} but the app is at ${msg.appUrl}. Fix it in the extension options.`);
    }
    const payload = await (await appFetch(`/api/ext/jobs/${encodeURIComponent(msg.jobId)}`)).json();
    await setActive({ jobId: payload.jobId, payload, status: "running", completed: [], startedAt: Date.now() });
    await report(payload.jobId, { step: "opened", ok: true, status: "running", message: "Opened the marketplace in the browser" });
    // openTab false: the caller opens the marketplace page itself (used for testing in a given tab).
    if (msg.openTab !== false) await chrome.tabs.create({ url: payload.startUrl, active: true });
    return {};
  },

  /** Asks the app to pick values for required fields the draft doesn't cover. */
  async specifics(msg) {
    const job = await getActive();
    if (!job || job.jobId !== msg.jobId) throw new Error("No active job");
    const r = await appFetch(`/api/ext/jobs/${encodeURIComponent(msg.jobId)}/specifics`, { method: "POST", body: JSON.stringify({ fields: msg.fields }) });
    return { values: (await r.json()).values || {} };
  },

  async getActive() {
    return { job: await getActive() };
  },

  async markDone(msg) {
    const job = await getActive();
    if (job && job.jobId === msg.jobId) await setActive({ ...job, completed: Array.from(new Set([...(job.completed || []), msg.step])) });
    return {};
  },

  async report(msg) {
    const job = await getActive();
    if (!job || job.jobId !== msg.jobId) throw new Error("No active job");
    await report(msg.jobId, msg.report);
    const status = msg.report.status || job.status;
    if (["posted", "failed", "cancelled"].includes(status) && status !== "failed") await setActive(null);
    else await setActive({ ...job, status });
    return {};
  },

  async cancel() {
    const job = await getActive();
    if (job) await report(job.jobId, { step: "cancelled", ok: false, status: "failed", message: "Stopped from the extension panel" }).catch(() => {});
    await setActive(null);
    return {};
  },

  async getPhotos() {
    const job = await getActive();
    if (!job) throw new Error("No active job");
    const out = [];
    for (const p of job.payload.photos) {
      const r = await appFetch(new URL(p.url).pathname);
      out.push({ name: p.name, type: "image/jpeg", data: toBase64(await r.arrayBuffer()) });
    }
    return { photos: out };
  },

  async pair(msg) {
    // Only accepted from the app's own pages (content-app.js runs nowhere else).
    if (!/^http:\/\/(localhost|127\.0\.0\.1):3000$/.test(msg.appUrl || "")) throw new Error("Unexpected app address");
    await chrome.storage.local.set({ appUrl: msg.appUrl, token: msg.token });
    return {};
  },

  /** After a code update: reloads this unpacked extension from disk (asked by the app page). */
  async reloadSelf() {
    setTimeout(() => chrome.runtime.reload(), 200);
    return { version: chrome.runtime.getManifest().version };
  },

  async ping() {
    await appFetch("/api/ext/ping");
    return {};
  },
};

async function report(jobId, body) {
  await appFetch(`/api/ext/jobs/${encodeURIComponent(jobId)}`, { method: "POST", body: JSON.stringify(body) });
}

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  const h = handlers[msg?.type];
  if ((msg?.type === "pair" || msg?.type === "reloadSelf") && !/^http:\/\/(localhost|127\.0\.0\.1):3000\//.test(sender.url || "")) return false;
  if (!h) return false;
  h(msg, sender)
    .then((r) => reply({ ok: true, ...r }))
    .catch((e) => reply({ ok: false, error: e.message || String(e) }));
  return true; // async reply
});
