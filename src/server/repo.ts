import { nanoid } from "nanoid";
import fs from "node:fs";
import { getDb } from "./db";
import {
  DEFAULT_SETTINGS,
  type Comp,
  type CompKind,
  type Item,
  type ItemStatus,
  type MasterListing,
  type Photo,
  type PlatformId,
  type PlatformListing,
  type PostJob,
  type Purchase,
  type PurchaseCandidate,
  type Settings,
} from "@/core/types";
import type { NormalizedComp } from "@/core/comps";

const now = () => new Date().toISOString();
const json = <T>(s: string | null, fallback: T): T => (s ? (JSON.parse(s) as T) : fallback);

// ---------- items ----------

type ItemRow = Record<string, any>;

function toItem(r: ItemRow): Item {
  return {
    id: r.id,
    status: r.status,
    brand: r.brand ?? undefined,
    model: r.model ?? undefined,
    category: r.category ?? undefined,
    attributes: json(r.attributes, {}),
    condition: r.condition ?? undefined,
    conditionNotes: r.condition_notes ?? undefined,
    labelText: r.label_text ?? undefined,
    confidence: r.confidence ?? undefined,
    notes: r.notes,
    userEdited: json(r.user_edited, []),
    price: r.price,
    priceLow: r.price_low,
    priceHigh: r.price_high,
    showOriginalPrice: !!r.show_original_price,
    master: json<MasterListing | null>(r.master, null),
    searchQueries: json(r.search_queries, []),
    releaseYear: r.release_year ?? null,
    autopilot: json(r.autopilot, null),
    approvedAt: r.approved_at,
    approvedPlatforms: json(r.approved_platforms, []),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function createItem(notes = ""): Item {
  const id = nanoid(12);
  const t = now();
  getDb()
    .prepare(`INSERT INTO items (id, status, notes, created_at, updated_at) VALUES (?, 'draft', ?, ?, ?)`)
    .run(id, notes, t, t);
  audit(id, "item.created");
  return getItem(id)!;
}

export function getItem(id: string): Item | null {
  const r = getDb().prepare(`SELECT * FROM items WHERE id = ?`).get(id) as ItemRow | undefined;
  return r ? toItem(r) : null;
}

export function listItems(): (Item & { coverPhotoId: string | null; photoCount: number; pricePaid: number | null })[] {
  const rows = getDb()
    .prepare(
      `SELECT i.*,
        (SELECT id FROM photos p WHERE p.item_id = i.id ORDER BY is_cover DESC, position LIMIT 1) AS cover_photo_id,
        (SELECT COUNT(*) FROM photos p WHERE p.item_id = i.id) AS photo_count,
        (SELECT price_paid FROM purchases pu WHERE pu.item_id = i.id) AS price_paid
       FROM items i ORDER BY updated_at DESC`,
    )
    .all() as ItemRow[];
  return rows.map((r) => ({ ...toItem(r), coverPhotoId: r.cover_photo_id, photoCount: r.photo_count, pricePaid: r.price_paid }));
}

const ITEM_COLUMNS: Record<string, string> = {
  status: "status",
  brand: "brand",
  model: "model",
  category: "category",
  attributes: "attributes",
  condition: "condition",
  conditionNotes: "condition_notes",
  labelText: "label_text",
  confidence: "confidence",
  notes: "notes",
  userEdited: "user_edited",
  price: "price",
  priceLow: "price_low",
  priceHigh: "price_high",
  showOriginalPrice: "show_original_price",
  master: "master",
  searchQueries: "search_queries",
  releaseYear: "release_year",
  autopilot: "autopilot",
  approvedAt: "approved_at",
  approvedPlatforms: "approved_platforms",
};

export function updateItem(id: string, patch: Partial<Item>): Item {
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, v] of Object.entries(patch)) {
    const col = ITEM_COLUMNS[k];
    if (!col || v === undefined) continue;
    sets.push(`${col} = ?`);
    vals.push(typeof v === "object" && v !== null ? JSON.stringify(v) : typeof v === "boolean" ? (v ? 1 : 0) : v);
  }
  sets.push("updated_at = ?");
  vals.push(now());
  getDb().prepare(`UPDATE items SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);
  return getItem(id)!;
}

export function setStatus(id: string, status: ItemStatus) {
  updateItem(id, { status });
}

export function setPurchaseCandidates(id: string, cands: PurchaseCandidate[]) {
  getDb().prepare(`UPDATE items SET purchase_candidates = ? WHERE id = ?`).run(JSON.stringify(cands), id);
}

export function getPurchaseCandidates(id: string): PurchaseCandidate[] | null {
  const r = getDb().prepare(`SELECT purchase_candidates FROM items WHERE id = ?`).get(id) as { purchase_candidates: string | null } | undefined;
  return r ? json(r.purchase_candidates, null) : null;
}

/** Deletes the item and every file and record it owns. */
export function deleteItem(id: string) {
  for (const p of getDb().prepare(`SELECT original_file, clean_file FROM photos WHERE item_id = ?`).all(id) as any[]) {
    for (const f of [p.original_file, p.clean_file]) fs.rmSync(f, { force: true });
  }
  getDb().prepare(`DELETE FROM items WHERE id = ?`).run(id);
  getDb().prepare(`DELETE FROM audit_log WHERE item_id = ?`).run(id);
}

// ---------- photos ----------

function toPhoto(r: any): Photo {
  return { id: r.id, itemId: r.item_id, position: r.position, isCover: !!r.is_cover, width: r.width, height: r.height };
}

export function listPhotos(itemId: string): Photo[] {
  return (getDb().prepare(`SELECT * FROM photos WHERE item_id = ? ORDER BY position`).all(itemId) as any[]).map(toPhoto);
}

export function addPhoto(p: { id: string; itemId: string; originalFile: string; cleanFile: string; width: number; height: number }): Photo {
  const db = getDb();
  const count = (db.prepare(`SELECT COUNT(*) AS n FROM photos WHERE item_id = ?`).get(p.itemId) as any).n as number;
  db.prepare(
    `INSERT INTO photos (id, item_id, position, is_cover, original_file, clean_file, width, height, created_at) VALUES (?,?,?,?,?,?,?,?,?)`,
  ).run(p.id, p.itemId, count, count === 0 ? 1 : 0, p.originalFile, p.cleanFile, p.width, p.height, now());
  return toPhoto(db.prepare(`SELECT * FROM photos WHERE id = ?`).get(p.id));
}

export function photoCount(itemId: string): number {
  return (getDb().prepare(`SELECT COUNT(*) AS n FROM photos WHERE item_id = ?`).get(itemId) as any).n;
}

export function getPhotoFile(photoId: string): { clean: string; itemId: string } | null {
  const r = getDb().prepare(`SELECT clean_file, item_id FROM photos WHERE id = ?`).get(photoId) as any;
  return r ? { clean: r.clean_file, itemId: r.item_id } : null;
}

export function reorderPhotos(itemId: string, orderedIds: string[], coverId?: string) {
  const db = getDb();
  db.transaction(() => {
    orderedIds.forEach((id, i) => db.prepare(`UPDATE photos SET position = ? WHERE id = ? AND item_id = ?`).run(i, id, itemId));
    if (coverId) {
      db.prepare(`UPDATE photos SET is_cover = 0 WHERE item_id = ?`).run(itemId);
      db.prepare(`UPDATE photos SET is_cover = 1 WHERE id = ? AND item_id = ?`).run(coverId, itemId);
    }
  })();
}

export function deletePhoto(itemId: string, photoId: string) {
  const db = getDb();
  const r = db.prepare(`SELECT * FROM photos WHERE id = ? AND item_id = ?`).get(photoId, itemId) as any;
  if (!r) return;
  fs.rmSync(r.original_file, { force: true });
  fs.rmSync(r.clean_file, { force: true });
  db.prepare(`DELETE FROM photos WHERE id = ?`).run(photoId);
  const rest = listPhotos(itemId);
  reorderPhotos(itemId, rest.map((p) => p.id), r.is_cover && rest[0] ? rest[0].id : undefined);
}

/** Photos in display order with the cover first. */
export function orderedPhotoIds(itemId: string): string[] {
  const ps = listPhotos(itemId);
  const cover = ps.find((p) => p.isCover);
  return cover ? [cover.id, ...ps.filter((p) => p.id !== cover.id).map((p) => p.id)] : ps.map((p) => p.id);
}

export function cleanPhotoFiles(itemId: string): { id: string; file: string }[] {
  const order = orderedPhotoIds(itemId);
  const rows = getDb().prepare(`SELECT id, clean_file FROM photos WHERE item_id = ?`).all(itemId) as any[];
  const byId = new Map(rows.map((r) => [r.id, r.clean_file as string]));
  return order.map((id) => ({ id, file: byId.get(id)! }));
}

// ---------- purchases ----------

export function getPurchase(itemId: string): Purchase | null {
  const r = getDb().prepare(`SELECT * FROM purchases WHERE item_id = ?`).get(itemId) as any;
  if (!r) return null;
  return {
    itemId: r.item_id,
    source: r.source,
    retailer: r.retailer,
    orderDate: r.order_date,
    pricePaid: r.price_paid,
    tax: r.tax,
    orderNumber: r.order_number,
    evidenceLink: r.evidence_link,
    serial: r.serial,
    warrantyEnd: r.warranty_end,
    confirmedAt: r.confirmed_at,
  };
}

export function savePurchase(p: Omit<Purchase, "confirmedAt">) {
  getDb()
    .prepare(
      `INSERT INTO purchases (item_id, source, retailer, order_date, price_paid, tax, order_number, evidence_link, serial, warranty_end, confirmed_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(item_id) DO UPDATE SET source=excluded.source, retailer=excluded.retailer, order_date=excluded.order_date,
         price_paid=excluded.price_paid, tax=excluded.tax, order_number=excluded.order_number, evidence_link=excluded.evidence_link,
         serial=excluded.serial, warranty_end=excluded.warranty_end, confirmed_at=excluded.confirmed_at`,
    )
    .run(p.itemId, p.source, p.retailer, p.orderDate, p.pricePaid, p.tax, p.orderNumber, p.evidenceLink, p.serial, p.warrantyEnd, now());
  audit(p.itemId, "purchase.confirmed", { source: p.source });
}

// ---------- comps ----------

function toComp(r: any): Comp {
  return {
    id: r.id, itemId: r.item_id, platform: r.platform, title: r.title, price: r.price, sold: !!r.sold,
    date: r.date, url: r.url, condition: r.condition, included: !!r.included, kind: r.kind === "new" ? "new" : "used",
  };
}

export function listComps(itemId: string): Comp[] {
  return (getDb().prepare(`SELECT * FROM comps WHERE item_id = ? ORDER BY sold DESC, date DESC, price`).all(itemId) as any[]).map(toComp);
}

/** Adds comps from a broader search, skipping ones already saved. Returns this platform's total. */
export function addComps(itemId: string, platform: Comp["platform"], comps: NormalizedComp[], kind: CompKind = "used"): number {
  const db = getDb();
  const have = listComps(itemId).filter((c) => c.platform === platform && c.kind === kind);
  const key = (c: { url: string | null; title: string; price: number }) => c.url || `${c.title}|${c.price}`;
  const seen = new Set(have.map(key));
  const fresh = comps.filter((c) => !seen.has(key(c)) && (seen.add(key(c)), true));
  const t = now();
  const ins = db.prepare(
    `INSERT INTO comps (id, item_id, platform, title, price, sold, date, url, condition, included, created_at, kind) VALUES (?,?,?,?,?,?,?,?,?,1,?,?)`,
  );
  db.transaction(() => {
    for (const c of fresh) ins.run(nanoid(10), itemId, platform, c.title, c.price, c.sold ? 1 : 0, c.date, c.url, c.condition, t, kind);
  })();
  audit(itemId, "comps.added", { platform, kind, count: fresh.length });
  return have.length + fresh.length;
}

/** Replaces this platform's comps for the item with a fresh snapshot. */
export function replaceComps(itemId: string, platform: Comp["platform"], comps: NormalizedComp[], kind: CompKind = "used"): number {
  const db = getDb();
  const t = now();
  db.transaction(() => {
    if (platform !== "manual") db.prepare(`DELETE FROM comps WHERE item_id = ? AND platform = ? AND kind = ?`).run(itemId, platform, kind);
    const ins = db.prepare(
      `INSERT INTO comps (id, item_id, platform, title, price, sold, date, url, condition, included, created_at, kind) VALUES (?,?,?,?,?,?,?,?,?,1,?,?)`,
    );
    for (const c of comps) ins.run(nanoid(10), itemId, platform, c.title, c.price, c.sold ? 1 : 0, c.date, c.url, c.condition, t, kind);
  })();
  audit(itemId, "comps.saved", { platform, kind, count: comps.length });
  return comps.length;
}

export function setCompIncluded(itemId: string, compId: string, included: boolean) {
  getDb().prepare(`UPDATE comps SET included = ? WHERE id = ? AND item_id = ?`).run(included ? 1 : 0, compId, itemId);
}

export function deleteComp(itemId: string, compId: string) {
  getDb().prepare(`DELETE FROM comps WHERE id = ? AND item_id = ?`).run(compId, itemId);
}

// ---------- platform listings ----------

export type ListingOverrides = Partial<Pick<PlatformListing, "title" | "description" | "price" | "category">>;

export interface ListingRow {
  platform: PlatformId;
  overrides: ListingOverrides;
  status: string;
  approvedAt: string | null;
  listingUrl: string | null;
  platformListingId: string | null;
}

export function getListingRows(itemId: string): ListingRow[] {
  return (getDb().prepare(`SELECT * FROM listings WHERE item_id = ?`).all(itemId) as any[]).map((r) => ({
    platform: r.platform,
    overrides: json(r.overrides, {}),
    status: r.status,
    approvedAt: r.approved_at,
    listingUrl: r.listing_url,
    platformListingId: r.platform_listing_id,
  }));
}

export function markListingLive(itemId: string, platform: PlatformId, url: string, listingId: string) {
  getDb()
    .prepare(`UPDATE listings SET status = 'listed', listing_url = ?, platform_listing_id = ? WHERE item_id = ? AND platform = ?`)
    .run(url, listingId, itemId, platform);
}

export function setListingOverrides(itemId: string, platform: PlatformId, overrides: ListingOverrides) {
  getDb()
    .prepare(
      `INSERT INTO listings (item_id, platform, overrides) VALUES (?,?,?)
       ON CONFLICT(item_id, platform) DO UPDATE SET overrides = excluded.overrides, status = 'draft', approved_at = NULL`,
    )
    .run(itemId, platform, JSON.stringify(overrides));
}

export function markListingsApproved(itemId: string, platforms: PlatformId[], at: string) {
  const db = getDb();
  db.transaction(() => {
    db.prepare(`UPDATE listings SET status = 'draft', approved_at = NULL WHERE item_id = ?`).run(itemId);
    for (const p of platforms) {
      db.prepare(
        `INSERT INTO listings (item_id, platform, status, approved_at) VALUES (?,?,'approved',?)
         ON CONFLICT(item_id, platform) DO UPDATE SET status = 'approved', approved_at = excluded.approved_at`,
      ).run(itemId, p, at);
    }
  })();
}

export function clearApprovals(itemId: string) {
  getDb().prepare(`UPDATE listings SET status = 'draft', approved_at = NULL WHERE item_id = ? AND status = 'approved'`).run(itemId);
}

// ---------- post jobs ----------

function toJob(r: any): PostJob {
  return {
    id: r.id, itemId: r.item_id, platform: r.platform, status: r.status, stepReached: r.step_reached, error: r.error,
    steps: json(r.steps, []), startedAt: r.started_at, finishedAt: r.finished_at,
  };
}

export function createPostJob(itemId: string, platform: PlatformId): PostJob {
  const id = nanoid(14);
  getDb().prepare(`INSERT INTO post_jobs (id, item_id, platform, status, started_at) VALUES (?,?,?,'pending',?)`).run(id, itemId, platform, now());
  return getPostJob(id)!;
}

export function getPostJob(id: string): PostJob | null {
  const r = getDb().prepare(`SELECT * FROM post_jobs WHERE id = ?`).get(id);
  return r ? toJob(r) : null;
}

export function listPostJobs(itemId: string): PostJob[] {
  return (getDb().prepare(`SELECT * FROM post_jobs WHERE item_id = ? ORDER BY started_at DESC LIMIT 20`).all(itemId) as any[]).map(toJob);
}

/** Jobs not yet finished, across all items: F7.7 allows only one at a time. */
export function openPostJobs(): PostJob[] {
  return (getDb().prepare(`SELECT * FROM post_jobs WHERE status IN ('pending','running','filled')`).all() as any[]).map(toJob);
}

export function updatePostJob(id: string, patch: Partial<Pick<PostJob, "status" | "stepReached" | "error" | "steps" | "finishedAt">>) {
  const cols: Record<string, string> = { status: "status", stepReached: "step_reached", error: "error", steps: "steps", finishedAt: "finished_at" };
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in cols) || v === undefined) continue;
    sets.push(`${cols[k]} = ?`);
    vals.push(k === "steps" ? JSON.stringify(v) : v);
  }
  if (sets.length) getDb().prepare(`UPDATE post_jobs SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);
  return getPostJob(id)!;
}

// ---------- audit ----------

export function audit(itemId: string | null, action: string, detail?: unknown) {
  getDb()
    .prepare(`INSERT INTO audit_log (item_id, action, detail, at) VALUES (?,?,?,?)`)
    .run(itemId, action, detail === undefined ? null : JSON.stringify(detail), now());
}

export function auditFor(itemId: string): { action: string; detail: unknown; at: string }[] {
  return (getDb().prepare(`SELECT action, detail, at FROM audit_log WHERE item_id = ? ORDER BY id DESC LIMIT 50`).all(itemId) as any[]).map(
    (r) => ({ action: r.action, detail: json(r.detail, null), at: r.at }),
  );
}

// ---------- settings ----------

export function getSettings(): Settings {
  const rows = getDb().prepare(`SELECT key, value FROM settings WHERE key LIKE 'pref.%'`).all() as any[];
  const s: Settings = { ...DEFAULT_SETTINGS };
  for (const r of rows) (s as any)[r.key.slice(5)] = JSON.parse(r.value);
  // Saved per-platform settings may predate a field or a platform: fill from defaults.
  const saved = (s.platforms ?? {}) as Record<string, Partial<Settings["platforms"]["ebay"]>>;
  s.platforms = Object.fromEntries(
    Object.entries(DEFAULT_SETTINGS.platforms).map(([id, d]) => [id, { ...d, ...saved[id] }]),
  ) as Settings["platforms"];
  return s;
}

export function saveSettings(patch: Partial<Settings>) {
  if (patch.platforms) patch = { ...patch, platforms: cleanPlatformPrefs(patch.platforms, getSettings().platforms) };
  const ins = getDb().prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`);
  for (const [k, v] of Object.entries(patch)) if (k in DEFAULT_SETTINGS && v !== undefined) ins.run(`pref.${k}`, JSON.stringify(v));
}

function cleanPlatformPrefs(input: unknown, current: Settings["platforms"]): Settings["platforms"] {
  const src = (input && typeof input === "object" ? input : {}) as Record<string, any>;
  const out = { ...current };
  for (const id of Object.keys(current) as (keyof Settings["platforms"])[]) {
    const p = src[id];
    if (!p || typeof p !== "object") continue;
    const c = { ...current[id] };
    if (["pickup", "shipping", "both"].includes(p.delivery)) c.delivery = p.delivery;
    if (["calculated", "flat", "free"].includes(p.shippingCost)) c.shippingCost = p.shippingCost;
    if (p.flatShippingCost === null || p.flatShippingCost === "") c.flatShippingCost = null;
    else if (Number.isFinite(Number(p.flatShippingCost)) && Number(p.flatShippingCost) >= 0) c.flatShippingCost = Math.round(Number(p.flatShippingCost) * 100) / 100;
    if (typeof p.allowOffers === "boolean") c.allowOffers = p.allowOffers;
    if (Number.isFinite(Number(p.priceAdjustPct))) c.priceAdjustPct = Math.max(-50, Math.min(100, Number(p.priceAdjustPct)));
    if (typeof p.footer === "string") c.footer = p.footer.slice(0, 500);
    out[id] = c;
  }
  return out;
}

export function getSecret(key: string): string | null {
  const r = getDb().prepare(`SELECT value FROM settings WHERE key = ?`).get(`secret.${key}`) as any;
  return r ? r.value : null;
}

export function setSecret(key: string, value: string | null) {
  if (value === null) getDb().prepare(`DELETE FROM settings WHERE key = ?`).run(`secret.${key}`);
  else getDb().prepare(`INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(`secret.${key}`, value);
}
