"use client";

import { useEffect, useState } from "react";
import { api } from "@/ui/api";

const MARKETS: [string, string, string][] = [
  ["ebay", "eBay", ""],
  ["facebook", "Facebook Marketplace", "used once Marketplace posting is added"],
  ["craigslist", "Craigslist", "used once Craigslist posting is added"],
];

export default function SettingsPage() {
  const [v, setV] = useState<any>(null);
  const [s, setS] = useState<any>(null);
  const [msg, setMsg] = useState("");
  const [key, setKey] = useState("");
  const [keyBusy, setKeyBusy] = useState(false);

  useEffect(() => {
    api("/api/settings").then((r) => {
      setV(r);
      setS(r.settings);
    });
    const q = new URLSearchParams(location.search).get("gmail");
    if (q === "connected") setMsg("Gmail connected (read-only).");
    if (q === "error") setMsg("Gmail connection failed. Check the OAuth client settings and try again.");
  }, []);

  if (!v || !s) return <p className="muted">Loading…</p>;

  async function save() {
    const r = await api("/api/settings", { method: "PUT", json: s });
    setV(r);
    setS(r.settings);
    setMsg("Saved.");
  }

  return (
    <>
      <h1>Settings</h1>
      {msg && <div className="banner">{msg}</div>}
      <section className="section">
        <h2>Pickup and pricing</h2>
        <div className="grid2">
          <div>
            <label className="f">Pickup area (neighborhood or cross streets, never your address)</label>
            <input type="text" value={s.pickupArea} onChange={(e) => setS({ ...s, pickupArea: e.target.value })} placeholder="Mission Dolores, near 18th & Dolores" />
          </div>
          <div>
            <label className="f">ZIP code (used for eBay item location)</label>
            <input type="text" value={s.pickupZip} onChange={(e) => setS({ ...s, pickupZip: e.target.value })} />
          </div>
        </div>
        <label className="f">Pricing preference</label>
        <select value={s.pricingPreference} onChange={(e) => setS({ ...s, pricingPreference: e.target.value })} style={{ maxWidth: 320 }}>
          <option value="fast">Sell fast (lower end of the range)</option>
          <option value="balanced">Balanced (median)</option>
          <option value="maximize">Maximize (upper end of the range)</option>
        </select>
        <div style={{ marginTop: 12 }}><button className="primary" onClick={save}>Save</button></div>
      </section>

      <section className="section">
        <h2>Marketplaces</h2>
        <p className="small muted">What's different on each marketplace. Listings use these when they're mapped, so re-open an item's review step after changing them.</p>
        {MARKETS.map(([id, name, note]) => {
          const p = s.platforms[id];
          const set = (patch: any) => setS({ ...s, platforms: { ...s.platforms, [id]: { ...p, ...patch } } });
          return (
            <div key={id} className="card" style={{ marginBottom: 12 }}>
              <h3 style={{ marginTop: 0 }}>{name} {note && <span className="small muted">({note})</span>}</h3>
              <div className="grid2">
                <div>
                  <label className="f">Delivery</label>
                  <select value={p.delivery} onChange={(e) => set({ delivery: e.target.value })}>
                    <option value="pickup">Local pickup only</option>
                    <option value="shipping">Shipping</option>
                    <option value="both">Shipping or local pickup</option>
                  </select>
                </div>
                {p.delivery !== "pickup" && (
                  <div>
                    <label className="f">Shipping cost</label>
                    <div className="row">
                      <select value={p.shippingCost} onChange={(e) => set({ shippingCost: e.target.value })}>
                        <option value="calculated">Calculated by the buyer's location</option>
                        <option value="flat">Flat amount</option>
                        <option value="free">Free (included in the price)</option>
                      </select>
                      {p.shippingCost === "flat" && (
                        <input type="number" min="0" step="0.01" style={{ maxWidth: 110 }} placeholder="$" value={p.flatShippingCost ?? ""} onChange={(e) => set({ flatShippingCost: e.target.value === "" ? null : Number(e.target.value) })} />
                      )}
                    </div>
                  </div>
                )}
                <div>
                  <label className="f">Price adjustment (%)</label>
                  <input type="number" step="1" value={p.priceAdjustPct} onChange={(e) => set({ priceAdjustPct: Number(e.target.value) || 0 })} style={{ maxWidth: 110 }} />
                  <div className="small muted">e.g. 10 to cover fees; applied to the proposed price.</div>
                </div>
                <div>
                  <label className="f">
                    <input type="checkbox" checked={p.allowOffers} onChange={(e) => set({ allowOffers: e.target.checked })} /> Accept offers
                  </label>
                </div>
              </div>
              <label className="f">Footer added to every description here</label>
              <textarea style={{ minHeight: 50 }} value={p.footer} onChange={(e) => set({ footer: e.target.value })} />
              {id === "ebay" && p.delivery !== "pickup" && (
                <div className="small muted">Package weight and size come from eBay's own estimate on the form; handling time and returns come from your eBay account preferences.</div>
              )}
            </div>
          );
        })}
        <div><button className="primary" onClick={save}>Save</button></div>
      </section>

      <section className="section">
        <h2>Connections</h2>
        <table>
          <tbody>
            <tr>
              <td>Claude API</td>
              <td>
                {v.claude.source === "env" && <span className="ok">Using the key from .env.local</span>}
                {v.claude.source === "settings" && (
                  <span className="row">
                    <span className="ok">Key saved (encrypted)</span>
                    <button className="small" onClick={async () => { await api("/api/settings/claude-key", { method: "DELETE" }); location.reload(); }}>Remove</button>
                  </span>
                )}
                {!v.claude.source && (
                  <div className="row">
                    <input type="password" style={{ flex: 1, minWidth: 220 }} placeholder="sk-ant-… (or sign in with ant auth login)" value={key} onChange={(e) => setKey(e.target.value)} />
                    <button
                      className="small primary"
                      disabled={!key || keyBusy}
                      onClick={async () => {
                        setKeyBusy(true);
                        try {
                          await api("/api/settings/claude-key", { method: "PUT", json: { key } });
                          setKey("");
                          setMsg("Claude API key checked and saved.");
                          setV(await api("/api/settings"));
                        } catch (e: any) {
                          setMsg(e.message);
                        } finally {
                          setKeyBusy(false);
                        }
                      }}
                    >
                      {keyBusy ? "Checking…" : "Save key"}
                    </button>
                  </div>
                )}
              </td>
            </tr>
            <tr>
              <td>Gmail (read-only)</td>
              <td>
                {!v.gmail.configured ? (
                  <span className="warn">Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in .env.local</span>
                ) : v.gmail.account ? (
                  <span className="row">
                    <span className="ok">Connected: {v.gmail.account}</span>
                    <button className="small" onClick={async () => { await api("/api/gmail/auth", { method: "DELETE" }); location.reload(); }}>Disconnect</button>
                  </span>
                ) : (
                  <a className="btn primary small" href="/api/gmail/auth">Connect Gmail</a>
                )}
              </td>
            </tr>
            <tr>
              <td>Browser extension</td>
              <td>{v.extension.configured ? <span className="ok">Ready. The extension pairs itself when you open this app with it installed.</span> : <span className="warn">Set EXTENSION_TOKEN in .env.local</span>}</td>
            </tr>
          </tbody>
        </table>
      </section>
    </>
  );
}
