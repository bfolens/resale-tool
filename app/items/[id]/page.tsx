"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api, money, STATUS_LABEL } from "@/ui/api";

const CONDITIONS: [string, string][] = [
  ["new", "New"],
  ["like_new", "Like new"],
  ["good", "Good"],
  ["fair", "Fair"],
  ["for_parts", "For parts / not working"],
];

type View = any;

export default function ItemPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [v, setV] = useState<View | null>(null);
  const [busy, setBusy] = useState<string>("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [proposing, setProposing] = useState("");

  const load = useCallback(() => api(`/api/items/${id}`).then(setV).catch((e) => setError(e.message)), [id]);
  useEffect(() => {
    load();
  }, [load]);
  // Comps arrive from the extension in another tab; refresh when we come back.
  useEffect(() => {
    const f = () => document.visibilityState === "visible" && load();
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, [load]);

  async function act(label: string, fn: () => Promise<View>, after?: (r: View) => void) {
    setBusy(label);
    setError("");
    setNote("");
    try {
      const r = await fn();
      setV(r);
      after?.(r);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy("");
    }
  }

  /**
   * The automatic proposal: identify + Gmail (server), eBay sold prices (the
   * extension, in a background window), then price + draft (server).
   * from "start" redoes everything; from "comps" only refreshes prices and the draft.
   */
  async function propose(from: "start" | "comps") {
    setError("");
    setNote("");
    try {
      let r: View = v;
      if (from === "start") {
        setProposing("Identifying the item from the photos and looking for your order…");
        r = await api(`/api/items/${id}/propose`, { method: "POST", json: { stage: "start" } });
        setV(r);
        if (r.item.autopilot?.stage === "failed") return;
      }
      setProposing("Reading recent eBay sold prices, and what it costs new, in a background window…");
      const soldNote = await readCompsViaExtension(id, r.compsSearch?.[0]?.plan ?? [], "sold");
      const newNote = /^Searched/.test(soldNote) ? await readCompsViaExtension(id, r.compsSearch?.[0]?.newPlan ?? [], "new") : "";
      const compsNote = [soldNote, newNote].filter(Boolean).join(" ");
      setProposing("Setting the price and writing the listing…");
      setV(await api(`/api/items/${id}/propose`, { method: "POST", json: { stage: "finish", compsNote } }));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setProposing("");
    }
  }

  if (!v) return <p className="muted">{error || "Loading…"}</p>;
  const { item } = v;
  const props = { v, act, busy: busy || (proposing ? "proposal" : ""), id, setNote, reload: load, propose };

  return (
    <>
      <div className="section-head">
        <h1 style={{ margin: 0 }}>{[item.brand, item.model].filter(Boolean).join(" ") || "New item"}</h1>
        <div className="row">
          <span className={`chip ${item.status === "approved" ? "ok" : ""}`}>{STATUS_LABEL[item.status]}</span>
          <button
            className="small danger"
            onClick={async () => {
              if (!confirm("Delete this item, its photos and its purchase record?")) return;
              await api(`/api/items/${id}`, { method: "DELETE" });
              router.push("/");
            }}
          >
            Delete item
          </button>
        </div>
      </div>
      {error && <div className="banner error">{error}</div>}
      {note && <div className="banner">{note}</div>}
      <Proposal v={v} proposing={proposing} propose={propose} />
      <PhotosStep {...props} />
      <IdentifyStep {...props} />
      <PurchaseStep {...props} />
      <PriceStep {...props} />
      <DraftStep {...props} />
      <ReviewStep {...props} />
      <PostStep {...props} />
      <History v={v} />
      <p><Link href="/">← All items</Link></p>
    </>
  );
}

type StepProps = {
  v: View;
  act: (label: string, fn: () => Promise<View>, after?: (r: View) => void) => Promise<void>;
  busy: string;
  id: string;
  setNote: (s: string) => void;
  reload: () => Promise<unknown>;
  propose: (from: "start" | "comps") => Promise<void>;
};

// ---------- Proposal ----------

/** Asks the browser extension to read eBay sold listings; returns a one-line note for the proposal. */
function readCompsViaExtension(itemId: string, plan: { query: string; url: string }[], kind: "sold" | "new"): Promise<string> {
  const root = document.documentElement.dataset;
  if (!plan.length) return Promise.resolve("No search to run yet: the item has no brand or model.");
  if (!root.resaleExtension) return Promise.resolve("The Resale tool helper extension isn't in this browser, so no eBay prices were read.");
  if (!root.resaleCaps?.includes("comps-auto"))
    return Promise.resolve("The browser extension is out of date: reload it in chrome://extensions, then press Refresh prices.");
  const requestId = Math.random().toString(36).slice(2);
  return new Promise((resolve) => {
    const done = (s: string) => {
      clearTimeout(timer);
      window.removeEventListener("message", onMsg);
      resolve(s);
    };
    const timer = setTimeout(() => done("eBay took too long to answer. Press Refresh prices to try again."), 4 * 60_000);
    const onMsg = (e: MessageEvent) => {
      const m = e.data;
      if (e.source !== window || m?.source !== "resale-ext" || m.type !== "compsFetched" || m.requestId !== requestId) return;
      if (!m.ok) return done(`Couldn't read eBay prices: ${m.error}`);
      if (m.problem === "signin") return done("eBay wants you signed in to show sold prices. Sign in to eBay in this browser, then press Refresh prices.");
      if (m.problem === "blocked") return done("eBay showed a robot check. Open the search under Price, get past it, then press Refresh prices.");
      const queries = (m.tried ?? []).map((t: any) => `"${t.query}"`).join(", ");
      done(
        kind === "sold"
          ? `Searched eBay sold listings for ${queries || "the item"}: ${m.saved} recent sales kept.`
          : `Checked new prices (${queries || "the item"}): ${m.saved} new listings of the same model.`,
      );
    };
    window.addEventListener("message", onMsg);
    window.postMessage({ source: "resale-app", type: "fetchComps", requestId, itemId, plan, enough: kind === "new" ? 4 : 8 }, location.origin);
  });
}

function Proposal({ v, proposing, propose }: { v: View; proposing: string; propose: (from: "start" | "comps") => Promise<void> }) {
  const ap = v.item.autopilot;
  const hasPhotos = v.photos.length > 0;
  if (!hasPhotos && !ap) return null;
  const m = v.item.master;
  return (
    <section className="section" style={{ borderColor: "var(--accent, #1f6feb)" }}>
      <div className="section-head">
        <h2>Proposal</h2>
        <div className="row">
          <button className="small" disabled={!!proposing || !v.item.brand && !v.item.model} onClick={() => propose("comps")}>Refresh prices</button>
          <button className="small" disabled={!!proposing || !hasPhotos} onClick={() => propose("start")}>{ap ? "Redo from photos" : "Make a proposal"}</button>
        </div>
      </div>
      {proposing ? (
        <p><span className="spinner" aria-hidden /> {proposing}</p>
      ) : !ap ? (
        <p className="muted">Add photos and the listing fills itself in: item, purchase, price and text.</p>
      ) : (
        <>
          {m && (
            <div style={{ marginBottom: 8 }}>
              <div style={{ fontWeight: 600 }}>{m.title}</div>
              <div style={{ fontSize: 24, fontWeight: 700 }}>{v.item.price ? money(v.item.price) : "No price yet"}</div>
            </div>
          )}
          <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
            {ap.notes.map((n: string, i: number) => <li key={i}>{n}</li>)}
          </ul>
          {ap.stage === "done" && <p className="small muted">Check it below, change anything you like, then approve under Review.</p>}
        </>
      )}
    </section>
  );
}

function Head({ n, title, done, children }: { n: number; title: string; done: boolean; children?: React.ReactNode }) {
  return (
    <div className="section-head">
      <h2>
        <span className={`step ${done ? "done" : ""}`}>{done ? "✓" : n}</span>
        {title}
      </h2>
      <div className="row">{children}</div>
    </div>
  );
}

// ---------- 1. Photos ----------

function PhotosStep({ v, act, busy, id, propose }: StepProps) {
  const photos: any[] = v.photos;
  const [notes, setNotes] = useState(v.item.notes);
  const order = photos.map((p) => p.id);
  const move = (i: number, d: number) => {
    const o = [...order];
    [o[i], o[i + d]] = [o[i + d], o[i]];
    return act("reorder", () => api(`/api/items/${id}/photos`, { method: "PUT", json: { order: o } }));
  };
  return (
    <section className="section">
      <Head n={1} title="Photos" done={photos.length > 0}>
        <span className="small muted">{photos.length}/12 · location data is removed from every photo</span>
        <label className="btn primary">
          {busy === "upload" ? "Uploading…" : "Add photos"}
          <input
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            hidden
            disabled={!!busy || photos.length >= 12}
            onChange={(e) => {
              const files = Array.from(e.target.files ?? []);
              e.target.value = "";
              if (!files.length) return;
              const fd = new FormData();
              files.slice(0, 12 - photos.length).forEach((f) => fd.append("photos", f));
              const first = !v.item.autopilot && !v.item.brand && !v.item.model;
              act("upload", () => api(`/api/items/${id}/photos`, { method: "POST", body: fd }), () => {
                if (first) propose("start");
              });
            }}
          />
        </label>
      </Head>
      <div className="photos">
        {photos.map((p, i) => (
          <div key={p.id} className={`photo ${p.isCover ? "cover" : ""}`}>
            <img src={`/api/photos/${p.id}`} alt="" />
            <div className="bar">
              <button className="small" disabled={i === 0 || !!busy} onClick={() => move(i, -1)} aria-label="Move left">←</button>
              <button className="small" disabled={i === photos.length - 1 || !!busy} onClick={() => move(i, 1)} aria-label="Move right">→</button>
              {p.isCover ? (
                <span className="chip">Cover</span>
              ) : (
                <button className="small" disabled={!!busy} onClick={() => act("cover", () => api(`/api/items/${id}/photos`, { method: "PUT", json: { order, cover: p.id } }))}>
                  Cover
                </button>
              )}
              <button className="small danger" disabled={!!busy} onClick={() => act("del", () => api(`/api/items/${id}/photos/${p.id}`, { method: "DELETE" }))}>✕</button>
            </div>
          </div>
        ))}
      </div>
      <label className="f">Notes for the listing (optional): defects, what's included…</label>
      <textarea
        style={{ minHeight: 60 }}
        value={notes}
        onChange={(e) => setNotes(e.target.value)}
        onBlur={() => notes !== v.item.notes && act("notes", () => api(`/api/items/${id}`, { method: "PATCH", json: { notes } }))}
        placeholder="Has a small scratch on the left side. Comes with the original box and charger."
      />
    </section>
  );
}

// ---------- 2. Identify ----------

function IdentifyStep({ v, act, busy, id, setNote }: StepProps) {
  const it = v.item;
  const [f, setF] = useState<any>({});
  useEffect(() => {
    setF({
      brand: it.brand ?? "",
      model: it.model ?? "",
      category: it.category ?? "",
      condition: it.condition ?? "good",
      conditionNotes: it.conditionNotes ?? "",
      attributes: Object.entries(it.attributes ?? {}).map(([k, val]) => ({ k, v: val })),
    });
  }, [it.brand, it.model, it.category, it.condition, it.conditionNotes, it.attributes]);

  const identified = it.status !== "draft";
  const hasResult = it.confidence !== undefined && it.confidence !== null;
  const low = hasResult && it.confidence < 0.7;
  const dirty =
    f.brand !== (it.brand ?? "") || f.model !== (it.model ?? "") || f.category !== (it.category ?? "") ||
    f.condition !== (it.condition ?? "good") || f.conditionNotes !== (it.conditionNotes ?? "") ||
    JSON.stringify(Object.fromEntries((f.attributes ?? []).filter((a: any) => a.k).map((a: any) => [a.k, a.v]))) !== JSON.stringify(it.attributes ?? {});

  const save = (confirm: boolean) => {
    const json: any = {
      brand: f.brand.trim(), model: f.model.trim(), category: f.category.trim(), condition: f.condition, conditionNotes: f.conditionNotes.trim(),
      attributes: Object.fromEntries(f.attributes.filter((a: any) => a.k.trim()).map((a: any) => [a.k.trim(), a.v.trim()])),
    };
    if (confirm) json.confirmIdentification = true;
    return act("save-id", () => api(`/api/items/${id}`, { method: "PATCH", json }));
  };

  return (
    <section className="section">
      <Head n={2} title="Identify" done={identified}>
        {hasResult && <span className={`chip ${low ? "warn" : "ok"}`}>Confidence {Math.round(it.confidence * 100)}%</span>}
        <button
          className={identified ? "" : "primary"}
          disabled={!!busy || v.photos.length === 0}
          onClick={() => act("identify", () => api(`/api/items/${id}/identify`, { method: "POST" }), (r) => r.reasoning && setNote(`Identified: ${r.reasoning}`))}
        >
          {busy === "identify" ? "Identifying…" : hasResult ? "Identify again" : "Identify from photos"}
        </button>
      </Head>
      {low && <div className="banner warn">Not sure about this one. Check the brand and model (type the exact model number if you have it), then press Confirm.</div>}
      {it.labelText && <p className="small muted">Read from label: <code>{it.labelText}</code></p>}
      <div className="grid3">
        <div><label className="f">Brand</label><input type="text" value={f.brand ?? ""} onChange={(e) => setF({ ...f, brand: e.target.value })} /></div>
        <div><label className="f">Model</label><input type="text" value={f.model ?? ""} onChange={(e) => setF({ ...f, model: e.target.value })} /></div>
        <div><label className="f">Category</label><input type="text" value={f.category ?? ""} onChange={(e) => setF({ ...f, category: e.target.value })} /></div>
        <div>
          <label className="f">Condition</label>
          <select value={f.condition} onChange={(e) => setF({ ...f, condition: e.target.value })}>
            {CONDITIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <div style={{ gridColumn: "span 2" }}><label className="f">Condition notes</label><input type="text" value={f.conditionNotes ?? ""} onChange={(e) => setF({ ...f, conditionNotes: e.target.value })} /></div>
      </div>
      <label className="f">Attributes</label>
      {(f.attributes ?? []).map((a: any, i: number) => (
        <div className="row" key={i} style={{ marginBottom: 6 }}>
          <input type="text" style={{ flex: 1 }} value={a.k} placeholder="Color" onChange={(e) => { const at = [...f.attributes]; at[i] = { ...a, k: e.target.value }; setF({ ...f, attributes: at }); }} />
          <input type="text" style={{ flex: 2 }} value={a.v} placeholder="Black" onChange={(e) => { const at = [...f.attributes]; at[i] = { ...a, v: e.target.value }; setF({ ...f, attributes: at }); }} />
          <button className="small" onClick={() => setF({ ...f, attributes: f.attributes.filter((_: any, j: number) => j !== i) })}>✕</button>
        </div>
      ))}
      <div className="row" style={{ marginTop: 8 }}>
        <button className="small" onClick={() => setF({ ...f, attributes: [...(f.attributes ?? []), { k: "", v: "" }] })}>Add attribute</button>
        <span style={{ flex: 1 }} />
        {dirty && <button disabled={!!busy} onClick={() => save(false)}>Save changes</button>}
        {(low || !identified) && (f.brand || f.model) && <button className="primary" disabled={!!busy} onClick={() => save(true)}>Confirm</button>}
      </div>
    </section>
  );
}

// ---------- 3. Purchase ----------

function PurchaseStep({ v, act, busy, id }: StepProps) {
  const p = v.purchase;
  const cands: any[] | null = v.purchaseCandidates;
  const [manual, setManual] = useState(false);
  const [m, setM] = useState<any>({ retailer: "", orderDate: "", pricePaid: "", orderNumber: "" });
  const identified = !!(v.item.brand || v.item.model);
  return (
    <section className="section">
      <Head n={3} title="Find the purchase" done={!!p}>
        <span className="small muted">Private: never shown in a listing unless you tick the box below</span>
        <button disabled={!!busy || !identified} onClick={() => act("gmail", () => api(`/api/items/${id}/purchase/search`, { method: "POST" }))}>
          {busy === "gmail" ? "Searching Gmail…" : cands ? "Search again" : "Search Gmail"}
        </button>
      </Head>
      {p && (
        <div className="banner">
          {p.source === "unknown" ? (
            <>Purchase marked <strong>not found</strong>. Pricing uses comps only.</>
          ) : (
            <>
              Paid <strong>{money(p.pricePaid)}</strong>
              {p.retailer && <> at {p.retailer}</>}
              {p.orderDate && <> on {p.orderDate}</>}
              {p.orderNumber && <> · order {p.orderNumber}</>}
              {p.evidenceLink && <> · <a href={p.evidenceLink} target="_blank" rel="noreferrer">receipt</a></>}
              <span className="muted"> ({p.source})</span>
            </>
          )}
        </div>
      )}
      {cands && cands.length === 0 && <p className="muted">No matching order emails found.</p>}
      {cands?.map((c) => (
        <div key={c.messageId} className="cand">
          <div className="row" style={{ justifyContent: "space-between" }}>
            <strong>{c.productName || c.subject}</strong>
            <span className="chip">{Math.round(c.score * 100)}% match</span>
          </div>
          <div className="small">
            {c.retailer || c.from} · {c.orderDate || "date?"} · paid <strong>{money(c.pricePaid)}</strong>
            {c.orderNumber && <> · order {c.orderNumber}</>}
          </div>
          <div className="small muted">{c.subject}</div>
          <div className="row" style={{ marginTop: 6 }}>
            <a className="small" href={c.evidenceLink} target="_blank" rel="noreferrer">Open email</a>
            <button className="small primary" disabled={!!busy} onClick={() => act("confirm", () => api(`/api/items/${id}/purchase`, { method: "PUT", json: { messageId: c.messageId } }))}>
              This is it
            </button>
          </div>
        </div>
      ))}
      <div className="row" style={{ marginTop: 8 }}>
        <button className="small" disabled={!!busy} onClick={() => act("nf", () => api(`/api/items/${id}/purchase`, { method: "PUT", json: { notFound: true } }))}>Not found</button>
        <button className="small" onClick={() => setManual(!manual)}>Enter by hand</button>
        <label className="small row" style={{ gap: 6 }}>
          <input
            type="checkbox"
            checked={v.item.showOriginalPrice}
            onChange={(e) => act("show", () => api(`/api/items/${id}`, { method: "PATCH", json: { showOriginalPrice: e.target.checked } }))}
          />
          Show original price in the listing
        </label>
      </div>
      {manual && (
        <div className="grid3" style={{ marginTop: 8 }}>
          <div><label className="f">Retailer</label><input type="text" value={m.retailer} onChange={(e) => setM({ ...m, retailer: e.target.value })} /></div>
          <div><label className="f">Order date</label><input type="date" value={m.orderDate} onChange={(e) => setM({ ...m, orderDate: e.target.value })} /></div>
          <div><label className="f">Price paid ($)</label><input type="number" value={m.pricePaid} onChange={(e) => setM({ ...m, pricePaid: e.target.value })} /></div>
          <div><label className="f">Order number</label><input type="text" value={m.orderNumber} onChange={(e) => setM({ ...m, orderNumber: e.target.value })} /></div>
          <div style={{ alignSelf: "end" }}>
            <button className="primary" disabled={!!busy} onClick={() => act("manual", () => api(`/api/items/${id}/purchase`, { method: "PUT", json: { manual: m } }), () => setManual(false))}>Save</button>
          </div>
        </div>
      )}
    </section>
  );
}

// ---------- 4. Price ----------

function PriceStep({ v, act, busy, id }: StepProps) {
  const s = v.pricing;
  const comps: any[] = v.comps;
  const [price, setPrice] = useState<string>(v.item.price?.toString() ?? "");
  const [mc, setMc] = useState<any>({ title: "", price: "", sold: true, url: "" });
  useEffect(() => setPrice(v.item.price?.toString() ?? ""), [v.item.price]);
  const search = v.compsSearch?.[0];
  return (
    <section className="section">
      <Head n={4} title="Price" done={!!v.item.price} />

      <div className="grid2">
        <div>
          <h3>Suggestion</h3>
          {s.price !== null && (
            <>
              <div style={{ fontSize: 28, fontWeight: 700 }}>{money(s.price)}</div>
              <div className="small">Range {money(s.low)} – {money(s.high)}</div>
            </>
          )}
          <ul className="small" style={{ margin: "6px 0", paddingLeft: 18 }}>
            {s.reasons.map((r: string, i: number) => <li key={i}>{r}</li>)}
            {s.dropped.length > 0 && <li>{s.dropped.length} unusually high or low sales ignored.</li>}
          </ul>
          {v.purchase?.pricePaid && s.percentOfPurchase && <div className="small">That's {s.percentOfPurchase}% of what you paid.</div>}
          <div className="small muted">Preference: {v.settings.pricingPreference} (change in Settings). Condition and age rules of thumb: new 85%, like new 75%, good 60%, fair 45%, for parts 20% of the new price, then about 15% less per year of age.</div>
        </div>
        <div>
          <h3>Your price</h3>
          <div className="row">
            <input type="number" style={{ width: 120 }} value={price} onChange={(e) => setPrice(e.target.value)} />
            <button disabled={!!busy || !price || Number(price) === v.item.price} onClick={() => act("price", () => api(`/api/items/${id}`, { method: "PATCH", json: { price: Number(price) } }))}>Set</button>
            <button className="primary" disabled={!!busy || s.price === null} onClick={() => act("apply", () => api(`/api/items/${id}/price`, { method: "POST" }))}>Use suggestion</button>
          </div>
          {v.item.priceLow && <div className="small muted">Saved range {money(v.item.priceLow)} – {money(v.item.priceHigh)}</div>}
        </div>
      </div>

      <details style={{ marginTop: 12 }}>
        <summary className="small">
          {comps.length ? `The ${comps.length} eBay listings behind this price` : "Where prices come from"}
        </summary>
        <p className="small muted">
          The proposal reads recent eBay sold listings and current new Buy It Now listings in a background window, starting with an exact search and widening it until it has enough sales.
          Untick any listing that isn't the same item, then press Use suggestion.
          {search?.url && (
            <> You can also <a href={search.url} target="_blank" rel="noreferrer">open the search yourself</a> and click <em>Send comps</em> on that page.</>
          )}
        </p>
      {comps.length > 0 && (
        <div className="tablewrap" style={{ marginTop: 12 }}>
          <table>
            <thead><tr><th>Use</th><th>Title</th><th>Price</th><th>Type</th><th>Date</th><th></th></tr></thead>
            <tbody>
              {comps.map((c) => (
                <tr key={c.id} className={c.included && !s.dropped.includes(c.id) ? "" : "excluded"}>
                  <td><input type="checkbox" checked={c.included} onChange={(e) => act("inc", () => api(`/api/items/${id}/comps/${c.id}`, { method: "PATCH", json: { included: e.target.checked } }))} /></td>
                  <td>{c.url ? <a href={c.url} target="_blank" rel="noreferrer">{c.title}</a> : c.title}{c.condition && <div className="small muted">{c.condition}</div>}</td>
                  <td>{money(c.price)}</td>
                  <td>{c.kind === "new" ? "New (reference)" : c.sold ? "Sold" : "Active"}{s.dropped.includes(c.id) && <div className="small warn">outlier</div>}</td>
                  <td className="small">{c.date ?? ""}</td>
                  <td><button className="small" onClick={() => act("delc", () => api(`/api/items/${id}/comps/${c.id}`, { method: "DELETE" }))}>✕</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <details style={{ marginTop: 10 }}>
        <summary className="small">Add a listing by hand</summary>
        <div className="row" style={{ marginTop: 8 }}>
          <input type="text" style={{ flex: 3 }} placeholder="Title" value={mc.title} onChange={(e) => setMc({ ...mc, title: e.target.value })} />
          <input type="number" style={{ width: 100 }} placeholder="Price" value={mc.price} onChange={(e) => setMc({ ...mc, price: e.target.value })} />
          <input type="text" style={{ flex: 2 }} placeholder="Link (optional)" value={mc.url} onChange={(e) => setMc({ ...mc, url: e.target.value })} />
          <label className="small"><input type="checkbox" checked={mc.sold} onChange={(e) => setMc({ ...mc, sold: e.target.checked })} /> Sold</label>
          <button disabled={!mc.title || !mc.price} onClick={() => act("addc", () => api(`/api/items/${id}/comps`, { method: "POST", json: mc }), () => setMc({ title: "", price: "", sold: true, url: "" }))}>Add</button>
        </div>
      </details>
      </details>
    </section>
  );
}

// ---------- 5. Draft ----------

function DraftStep({ v, act, busy, id }: StepProps) {
  const m = v.item.master;
  const [f, setF] = useState<any>(null);
  useEffect(() => setF(m ? { title: m.title, description: m.description, category: m.category, condition: m.condition } : null), [m]);
  const dirty = m && f && (f.title !== m.title || f.description !== m.description || f.category !== m.category || f.condition !== m.condition);
  return (
    <section className="section">
      <Head n={5} title="Listing draft" done={!!m}>
        <button className={m ? "" : "primary"} disabled={!!busy || !v.item.price} onClick={() => {
          if (m && !m.generated && !confirm("Replace your edited draft with a new one?")) return;
          act("draft", () => api(`/api/items/${id}/draft`, { method: "POST" }));
        }}>
          {busy === "draft" ? "Writing…" : m ? "Write again" : "Write draft"}
        </button>
      </Head>
      {!v.item.price && <p className="small muted">Set a price first.</p>}
      {m && f && (
        <div className={m.generated ? "generated" : ""}>
          {m.generated && <p className="small warn">Written by AI from your confirmed facts. Read it before approving.</p>}
          <label className="f">Title ({f.title.length} characters)</label>
          <input type="text" value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} />
          <label className="f">Description</label>
          <textarea value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} />
          <div className="grid2">
            <div><label className="f">Category</label><input type="text" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} /></div>
            <div>
              <label className="f">Condition</label>
              <select value={f.condition} onChange={(e) => setF({ ...f, condition: e.target.value })}>
                {CONDITIONS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
              </select>
            </div>
          </div>
          <div className="row" style={{ marginTop: 8 }}>
            <span className="small muted">Price {money(m.price)} · pickup {m.pickupArea || <span className="warn">no pickup area set</span>}</span>
            <span style={{ flex: 1 }} />
            {dirty && <button className="primary" disabled={!!busy} onClick={() => act("savem", () => api(`/api/items/${id}/draft`, { method: "PATCH", json: f }))}>Save draft</button>}
          </div>
        </div>
      )}
    </section>
  );
}

// ---------- 6. Review ----------

function ReviewStep({ v, act, busy, id }: StepProps) {
  const listings: any[] = v.listings;
  const [chosen, setChosen] = useState<string[]>(["ebay"]);
  const approved = v.item.status === "approved" || v.item.status === "listed";
  if (!v.item.master) {
    return (
      <section className="section">
        <Head n={6} title="Review and approve" done={false} />
        <p className="muted small">Write the draft first.</p>
      </section>
    );
  }
  const errors = listings.filter((l) => chosen.includes(l.platform)).flatMap((l) => l.issues.filter((i: any) => i.level === "error"));
  return (
    <section className="section">
      <Head n={6} title="Review and approve" done={approved}>
        {approved && <span className="chip ok">Approved {new Date(v.item.approvedAt).toLocaleString()}</span>}
      </Head>
      <div className="thumbs" style={{ marginBottom: 12 }}>
        {v.item.master.photoIds.map((pid: string) => <img key={pid} src={`/api/photos/${pid}`} alt="" />)}
      </div>
      {listings.map((l) => <PlatformCard key={l.platform} l={l} act={act} busy={busy} id={id} />)}
      <div className="row" style={{ marginTop: 12 }}>
        <strong className="small">Post to:</strong>
        {listings.map((l) => (
          <label key={l.platform} className="small">
            <input type="checkbox" checked={chosen.includes(l.platform)} onChange={(e) => setChosen(e.target.checked ? [...chosen, l.platform] : chosen.filter((p) => p !== l.platform))} /> {l.name}
          </label>
        ))}
        <label className="small muted"><input type="checkbox" disabled /> Facebook Marketplace (M3)</label>
        <label className="small muted"><input type="checkbox" disabled /> Craigslist (M3)</label>
      </div>
      {v.blockers.length > 0 && <ul className="issues error small">{v.blockers.map((b: string) => <li key={b}>{b}</li>)}</ul>}
      <div className="row" style={{ marginTop: 10 }}>
        <button
          className="primary"
          disabled={!!busy || approved || chosen.length === 0 || errors.length > 0 || v.blockers.length > 0}
          onClick={() => act("approve", () => api(`/api/items/${id}/approve`, { method: "POST", json: { platforms: chosen } }))}
        >
          {approved ? "Approved" : "Approve"}
        </button>
        <span className="small muted">
          {approved
            ? "Post it from the next step. Any edit sends the item back to review."
            : "Nothing is sent to any marketplace. Approval is logged."}
        </span>
      </div>
    </section>
  );
}

function PlatformCard({ l, act, busy, id }: { l: any; act: StepProps["act"]; busy: string; id: string }) {
  const [edit, setEdit] = useState(false);
  const [f, setF] = useState<any>({});
  useEffect(() => setF({ title: l.listing.title, price: l.listing.price, description: l.listing.description }), [l.listing.title, l.listing.price, l.listing.description]);
  return (
    <div className="cand">
      <div className="section-head" style={{ marginBottom: 6 }}>
        <h3 style={{ margin: 0 }}>{l.name} version</h3>
        <button className="small" onClick={() => setEdit(!edit)}>{edit ? "Close" : "Edit for " + l.name}</button>
      </div>
      {!edit ? (
        <div className="grid2">
          <div>
            <div><strong>{l.listing.title}</strong> <span className="small muted">({l.listing.title.length}/80)</span></div>
            <div className="small">{money(l.listing.price)} · {l.listing.condition} · {l.listing.category || "category on form"} · {l.listing.location || "no location"}</div>
            <div className="small muted">{Object.entries(l.listing.fields).map(([k, val]) => `${k}: ${val}`).join(" · ")}</div>
          </div>
          <div className="small pre">{l.listing.description}</div>
        </div>
      ) : (
        <div>
          <label className="f">Title ({(f.title ?? "").length}/80)</label>
          <input type="text" value={f.title ?? ""} onChange={(e) => setF({ ...f, title: e.target.value })} />
          <label className="f">Price for {l.name}</label>
          <input type="number" style={{ width: 140 }} value={f.price ?? ""} onChange={(e) => setF({ ...f, price: e.target.value })} />
          <label className="f">Description</label>
          <textarea value={f.description ?? ""} onChange={(e) => setF({ ...f, description: e.target.value })} />
          <div className="row" style={{ marginTop: 8 }}>
            <button className="primary" disabled={!!busy} onClick={() => act("plat", () => api(`/api/items/${id}/listings/${l.platform}`, { method: "PUT", json: f }), () => setEdit(false))}>Save</button>
            {Object.keys(l.overrides).length > 0 && (
              <button disabled={!!busy} onClick={() => act("plat", () => api(`/api/items/${id}/listings/${l.platform}`, { method: "PUT", json: {} }), () => setEdit(false))}>Reset to master</button>
            )}
          </div>
        </div>
      )}
      {l.issues.length > 0 && (
        <ul className="issues small">
          {l.issues.map((i: any, k: number) => <li key={k} className={i.level === "error" ? "error" : "warn"}>{i.message}</li>)}
        </ul>
      )}
    </div>
  );
}

// ---------- 7. Post ----------

const JOB_LABEL: Record<string, string> = {
  pending: "Starting…",
  running: "Filling the form in your browser",
  filled: "Form filled. Waiting for you to click List it on eBay",
  failed: "Stopped",
  posted: "Posted",
  cancelled: "Cancelled",
};

function PostStep({ v, act, busy, id, setNote, reload }: StepProps) {
  const [hasExt, setHasExt] = useState(false);
  const [pasted, setPasted] = useState<Record<string, string>>({});
  const [copied, setCopied] = useState("");
  const approvedSet: string[] = v.item.approvedPlatforms ?? [];
  const listings: any[] = (v.listings ?? []).filter((l: any) => l.approvedAt || l.listingUrl);
  const jobs: any[] = v.postJobs ?? [];
  const openJob = jobs.find((j) => ["pending", "running", "filled"].includes(j.status));

  useEffect(() => {
    setHasExt(!!document.documentElement.dataset.resaleExtension);
    const onMsg = (e: MessageEvent) => {
      if (e.source !== window || e.data?.source !== "resale-ext") return;
      if (e.data.type === "jobError") setNote(`The extension couldn't start: ${e.data.error}`);
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [setNote]);

  // While a job runs in another tab, keep this page current.
  useEffect(() => {
    if (!openJob) return;
    const t = setInterval(() => reload(), 5000);
    return () => clearInterval(t);
  }, [openJob?.id, openJob?.status]); // eslint-disable-line react-hooks/exhaustive-deps

  if (listings.length === 0) {
    return (
      <section className="section">
        <Head n={7} title="Post" done={false} />
        <p className="muted small">Approve the listing first.</p>
      </section>
    );
  }

  const copy = async (label: string, value: string) => {
    await navigator.clipboard.writeText(value);
    setCopied(label);
    setTimeout(() => setCopied(""), 1500);
  };

  return (
    <section className="section">
      <Head n={7} title="Post" done={listings.every((l) => l.listingUrl)} />
      {listings.map((l) => {
        const job = jobs.find((j) => j.platform === l.platform);
        const canPost = approvedSet.includes(l.platform) && !l.listingUrl;
        return (
          <div key={l.platform} className="cand">
            <h3>{l.name}</h3>
            {l.listingUrl ? (
              <p>Live: <a href={l.listingUrl} target="_blank" rel="noreferrer">{l.listingUrl}</a></p>
            ) : (
              <>
                <div className="row">
                  <button
                    className="primary"
                    disabled={!!busy || !canPost || !hasExt}
                    onClick={() =>
                      act("post", () => api(`/api/items/${id}/post`, { method: "POST", json: { platform: l.platform } }), (r) => {
                        window.postMessage({ source: "resale-app", type: "startJob", jobId: r.job.id }, window.location.origin);
                        setNote(`Opening ${l.name} in a new tab. Follow the panel at the bottom right of that page.`);
                      })
                    }
                  >
                    {job && ["pending", "running", "filled"].includes(job.status) ? "Start again" : `Post to ${l.name}`}
                  </button>
                  {!hasExt && <span className="small warn">Install the Resale tool helper extension (see README) to fill the form for you.</span>}
                </div>
                {job && (
                  <p className="small">
                    <span className={job.status === "failed" ? "error" : ""}>{JOB_LABEL[job.status]}</span>
                    {job.error && job.status !== "posted" && <span className="muted"> · last problem: {job.error}</span>}
                    {["pending", "running", "filled"].includes(job.status) && (
                      <> · <button className="small" onClick={() => act("cancel", async () => { await api(`/api/jobs/${job.id}`, { method: "DELETE" }); return api(`/api/items/${id}`); })}>Cancel</button></>
                    )}
                  </p>
                )}
                <details style={{ marginTop: 6 }}>
                  <summary className="small">Copy and open (if the automatic fill breaks)</summary>
                  <div className="row" style={{ marginTop: 6 }}>
                    <button className="small" onClick={() => copy("title", l.listing.title)}>Copy title</button>
                    <button className="small" onClick={() => copy("description", l.listing.description)}>Copy description</button>
                    <button className="small" onClick={() => copy("price", String(l.listing.price))}>Copy price</button>
                    <a className="btn small" href={l.manualCreateUrl} target="_blank" rel="noreferrer">Open {l.name}</a>
                    {copied && <span className="small ok">Copied {copied}</span>}
                  </div>
                  <div className="small muted" style={{ marginTop: 6 }}>
                    Photos: {l.listing.photoIds.map((pid: string, i: number) => (
                      <a key={pid} href={`/api/photos/${pid}`} download={`photo-${i + 1}.jpg`} style={{ marginRight: 6 }}>{i + 1}</a>
                    ))}
                    · Condition {l.listing.condition} · {l.listing.fields?.delivery || "Local pickup only"}{l.listing.allowOffers ? " · offers on" : ""} · {l.listing.location}
                  </div>
                </details>
                <div className="row" style={{ marginTop: 8 }}>
                  <input type="text" style={{ flex: 1 }} placeholder={`Paste the live ${l.name} link if the app didn't catch it`} value={pasted[l.platform] ?? ""} onChange={(e) => setPasted({ ...pasted, [l.platform]: e.target.value })} />
                  <button className="small" disabled={!pasted[l.platform] || !!busy} onClick={() => act("live", () => api(`/api/items/${id}/listings/${l.platform}/live`, { method: "PUT", json: { url: pasted[l.platform] } }))}>Save link</button>
                </div>
              </>
            )}
          </div>
        );
      })}
      <p className="small muted">The extension fills the form and stops. You always click the platform&apos;s own Post button.</p>
    </section>
  );
}

function History({ v }: { v: View }) {
  return (
    <details className="section">
      <summary>History</summary>
      <table style={{ marginTop: 8 }}>
        <tbody>
          {v.audit.map((a: any, i: number) => (
            <tr key={i}><td className="small muted">{new Date(a.at).toLocaleString()}</td><td className="small">{a.action}</td></tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}
