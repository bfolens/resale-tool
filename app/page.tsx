"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { api, money, STATUS_LABEL } from "@/ui/api";

export default function Inventory() {
  const router = useRouter();
  const [items, setItems] = useState<any[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api("/api/items").then((r) => setItems(r.items)).catch((e) => setError(e.message));
  }, []);

  async function newItem() {
    try {
      const r = await api("/api/items", { method: "POST", json: {} });
      router.push(`/items/${r.item.id}`);
    } catch (e: any) {
      setError(e.message);
    }
  }

  return (
    <>
      <div className="section-head">
        <h1>Items</h1>
        <button className="primary" onClick={newItem}>New item</button>
      </div>
      {error && <p className="error">{error}</p>}
      {items && items.length === 0 && <p className="muted">No items yet. Start with “New item” and add a few photos.</p>}
      <div className="items">
        {items?.map((it) => (
          <Link key={it.id} href={`/items/${it.id}`} className="itemrow">
            {it.coverPhotoId ? <img src={`/api/photos/${it.coverPhotoId}`} alt="" /> : <div className="ph" />}
            <div>
              <div><strong>{[it.brand, it.model].filter(Boolean).join(" ") || "Unidentified item"}</strong></div>
              <div className="small muted">
                {it.photoCount} photo{it.photoCount === 1 ? "" : "s"} · price {money(it.price)} · paid {money(it.pricePaid)}
              </div>
            </div>
            <span className={`chip ${it.status === "approved" ? "ok" : ""}`}>{STATUS_LABEL[it.status]}</span>
          </Link>
        ))}
      </div>
    </>
  );
}
