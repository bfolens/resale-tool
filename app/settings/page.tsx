"use client";

import { useEffect, useState } from "react";
import { api } from "@/ui/api";

export default function SettingsPage() {
  const [v, setV] = useState<any>(null);
  const [s, setS] = useState<any>(null);
  const [msg, setMsg] = useState("");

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
        <h2>Pickup and payment</h2>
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
        <label className="f">Footer added to every description</label>
        <textarea style={{ minHeight: 60 }} value={s.paymentFooter} onChange={(e) => setS({ ...s, paymentFooter: e.target.value })} />
        <label className="f">Pricing preference</label>
        <select value={s.pricingPreference} onChange={(e) => setS({ ...s, pricingPreference: e.target.value })} style={{ maxWidth: 320 }}>
          <option value="fast">Sell fast (lower end of the range)</option>
          <option value="balanced">Balanced (median)</option>
          <option value="maximize">Maximize (upper end of the range)</option>
        </select>
        <div style={{ marginTop: 12 }}><button className="primary" onClick={save}>Save</button></div>
      </section>

      <section className="section">
        <h2>Connections</h2>
        <table>
          <tbody>
            <tr>
              <td>Claude API</td>
              <td>{v.claude.configured ? <span className="ok">API key set</span> : <span className="muted">No ANTHROPIC_API_KEY; using an <code>ant auth login</code> profile if you have one</span>}</td>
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
              <td>{v.extension.configured ? <span className="ok">Token set; paste the same EXTENSION_TOKEN in the extension options</span> : <span className="warn">Set EXTENSION_TOKEN in .env.local</span>}</td>
            </tr>
          </tbody>
        </table>
      </section>
    </>
  );
}
