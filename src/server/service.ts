import { getAdapter, availableAdapters } from "@/core/adapters";
import { draftFacts, unsupportedNumbers } from "@/core/draft";
import { proposePrice } from "@/core/pricing";
import { afterDraft, afterEdit, afterIdentify, afterPrice, approvalBlockers } from "@/core/status";
import type { Identification, Item, MasterListing, PlatformId, PlatformListing, ValidationIssue } from "@/core/types";
import { draftListing, identifyItem } from "./ai";
import { forModel } from "./photos";
import * as repo from "./repo";

export class NotFound extends Error {}
export class BadRequest extends Error {}

export function mustItem(id: string): Item {
  const item = repo.getItem(id);
  if (!item) throw new NotFound("Item not found");
  return item;
}

/** Everything the item page needs in one call. */
export function itemView(id: string) {
  const item = mustItem(id);
  const settings = repo.getSettings();
  const purchase = repo.getPurchase(id);
  const comps = repo.listComps(id);
  return {
    item,
    photos: repo.listPhotos(id),
    purchase,
    purchaseCandidates: repo.getPurchaseCandidates(id),
    comps,
    pricing: pricingFor(item),
    compsSearch: availableAdapters().map((a) => ({
      platform: a.id, name: a.name, url: a.compsSearchUrl(item), plan: a.compsSearchPlan(item), newPlan: a.newPriceSearchPlan(item),
    })),
    listings: platformListings(item),
    blockers: approvalBlockers(item, repo.photoCount(id)),
    audit: repo.auditFor(id),
    postJobs: repo.listPostJobs(id),
    settings,
  };
}

// ---------- F2 ----------

export const LOW_CONFIDENCE = 0.7;

export async function runIdentify(id: string) {
  const item = mustItem(id);
  const files = repo.cleanPhotoFiles(id);
  if (files.length === 0) throw new BadRequest("Add at least one photo first.");
  const images = await Promise.all(files.slice(0, 8).map((f) => forModel(f.file)));
  const result = await identifyItem(images, item.notes);

  // F2.4: fields the user edited keep the user's value.
  const patch: Partial<Item> = {};
  for (const k of ["brand", "model", "category", "attributes", "condition", "conditionNotes", "labelText"] as const) {
    if (!item.userEdited.includes(k)) (patch as any)[k] = result[k];
  }
  patch.releaseYear = item.userEdited.includes("model") ? item.releaseYear ?? null : result.releaseYear;
  patch.confidence = result.confidence;
  // Queries follow the user's corrections: only the model's own when brand and model are its own.
  patch.searchQueries = item.userEdited.some((k) => k === "brand" || k === "model") ? [] : result.searchQueries;
  patch.status = afterIdentify(item.status);
  const updated = repo.updateItem(id, patch);
  repo.audit(id, "identify.ran", { confidence: result.confidence, reasoning: result.reasoning });
  return { item: updated, reasoning: result.reasoning, needsConfirmation: result.confidence < LOW_CONFIDENCE };
}

const EDITABLE_ID_FIELDS = ["brand", "model", "category", "attributes", "condition", "conditionNotes", "labelText"] as const;

export function editItem(id: string, body: Record<string, unknown>) {
  const item = mustItem(id);
  const patch: Partial<Item> = {};
  const edited = new Set(item.userEdited);
  for (const k of EDITABLE_ID_FIELDS) {
    if (k in body) {
      (patch as any)[k] = body[k];
      edited.add(k);
    }
  }
  // A corrected brand or model makes the photo-based search queries stale.
  if ("brand" in body || "model" in body) patch.searchQueries = [];
  if ("notes" in body) patch.notes = String(body.notes ?? "");
  if ("showOriginalPrice" in body) patch.showOriginalPrice = !!body.showOriginalPrice;
  if ("price" in body) {
    const p = body.price === null || body.price === "" ? null : Number(body.price);
    if (p !== null && !(p > 0)) throw new BadRequest("Price must be a positive number.");
    patch.price = p;
    edited.add("price");
    if (item.master && p) patch.master = { ...item.master, price: p };
  }
  if ("confirmIdentification" in body) {
    patch.status = afterIdentify(item.status);
    repo.audit(id, "identify.confirmed");
  }
  patch.userEdited = [...edited];
  if (item.status === "approved" && !("confirmIdentification" in body && Object.keys(body).length === 1)) {
    patch.status = afterEdit(item.status);
    repo.clearApprovals(id);
    repo.audit(id, "approval.reset", { reason: "item edited" });
  }
  return repo.updateItem(id, patch);
}

// ---------- F4 ----------

/** Price proposal from used sales, the new price, condition and age. */
export function pricingFor(item: Item) {
  const purchase = repo.getPurchase(item.id);
  return proposePrice({
    comps: repo.listComps(item.id),
    preference: repo.getSettings().pricingPreference,
    condition: item.condition ?? null,
    purchasePrice: purchase?.pricePaid ?? null,
    purchaseDate: purchase?.orderDate ?? null,
    releaseYear: item.releaseYear ?? null,
  });
}

export function applySuggestedPrice(id: string) {
  const item = mustItem(id);
  const s = pricingFor(item);
  if (s.price === null) throw new BadRequest("Nothing to price from yet. Type a price.");
  const updated = repo.updateItem(id, {
    price: s.price,
    priceLow: s.low,
    priceHigh: s.high,
    status: afterPrice(item.status),
    master: item.master ? { ...item.master, price: s.price } : null,
  });
  if (item.status === "approved") repo.clearApprovals(id);
  repo.audit(id, "price.applied", s);
  return updated;
}

// ---------- F5 ----------

export async function generateDraft(id: string) {
  const item = mustItem(id);
  if (!item.brand && !item.model) throw new BadRequest("Identify the item first.");
  const settings = repo.getSettings();
  const facts = draftFacts(item, repo.getPurchase(id), settings);
  const text = await draftListing(facts);
  const master: MasterListing = {
    title: text.title.trim(),
    description: text.description.trim(),
    condition: item.condition ?? "good",
    category: item.category ?? "",
    attributes: item.attributes ?? {},
    price: item.price ?? 0,
    pickupArea: settings.pickupArea,
    photoIds: repo.orderedPhotoIds(id),
    generated: true,
  };
  if (item.status === "approved") repo.clearApprovals(id);
  const updated = repo.updateItem(id, { master, status: afterDraft() });
  repo.audit(id, "draft.generated");
  return updated;
}

export function editMaster(id: string, patch: Partial<MasterListing>) {
  const item = mustItem(id);
  if (!item.master) throw new BadRequest("No draft yet.");
  const allowed: (keyof MasterListing)[] = ["title", "description", "condition", "category", "attributes", "price", "pickupArea"];
  const next = { ...item.master };
  for (const k of allowed) if (k in patch) (next as any)[k] = (patch as any)[k];
  if ("title" in patch || "description" in patch) next.generated = false;
  if (item.status === "approved") {
    repo.clearApprovals(id);
    repo.audit(id, "approval.reset", { reason: "draft edited" });
  }
  return repo.updateItem(id, {
    master: next,
    price: next.price,
    status: item.status === "approved" ? afterEdit(item.status) : item.status,
  });
}

/** F5.3 + F6.1: each platform version, with overrides and validation. */
export interface PlatformListingView {
  platform: PlatformId;
  name: string;
  listing: PlatformListing;
  issues: ValidationIssue[];
  approvedAt: string | null;
  overrides: repo.ListingOverrides;
  listingUrl: string | null;
  manualCreateUrl: string;
}

export function platformListings(item: Item): PlatformListingView[] {
  if (!item.master) return [];
  const settings = repo.getSettings();
  const rows = repo.getListingRows(item.id);
  const master = { ...item.master, photoIds: repo.orderedPhotoIds(item.id) };
  const facts = draftFacts(item, repo.getPurchase(item.id), settings);
  return availableAdapters().map((a) => {
    const row = rows.find((r) => r.platform === a.id);
    const base = a.map(master, item, settings);
    const listing: PlatformListing = { ...base, ...(row?.overrides ?? {}) };
    const issues = a.validate(listing);
    if (item.master!.generated) {
      const nums = unsupportedNumbers(`${item.master!.title}\n${item.master!.description}`, facts);
      if (nums.length)
        issues.push({ level: "warning", field: "description", message: `Generated text has numbers not in the item facts: ${nums.join(", ")}. Check them.` });
    }
    return {
      platform: a.id, name: a.name, listing, issues, approvedAt: row?.approvedAt ?? null, overrides: row?.overrides ?? {},
      listingUrl: row?.listingUrl ?? null, manualCreateUrl: a.manualCreateUrl,
    };
  });
}

export function editPlatformListing(id: string, platform: string, overrides: repo.ListingOverrides) {
  const item = mustItem(id);
  if (!getAdapter(platform)) throw new BadRequest("Unknown platform");
  const clean: repo.ListingOverrides = {};
  for (const k of ["title", "description", "price", "category"] as const) if (overrides[k] !== undefined && overrides[k] !== "") (clean as any)[k] = k === "price" ? Number(overrides[k]) : overrides[k];
  repo.setListingOverrides(id, platform as PlatformId, clean);
  if (item.status === "approved") {
    repo.clearApprovals(id);
    repo.updateItem(id, { status: afterEdit(item.status) });
    repo.audit(id, "approval.reset", { reason: `${platform} version edited` });
  }
}

// ---------- F6 ----------

export function approve(id: string, platforms: string[]) {
  const item = mustItem(id);
  const blockers = approvalBlockers(item, repo.photoCount(id));
  if (blockers.length) throw new BadRequest(blockers.join(" "));
  const chosen = platforms.filter((p) => getAdapter(p)?.available) as PlatformId[];
  if (chosen.length === 0) throw new BadRequest("Choose at least one platform.");
  const views = platformListings(item).filter((v) => chosen.includes(v.platform));
  const errors = views.flatMap((v) => v.issues.filter((i) => i.level === "error").map((i) => `${v.name}: ${i.message}`));
  if (errors.length) throw new BadRequest(errors.join(" "));
  const at = new Date().toISOString();
  repo.markListingsApproved(id, chosen, at);
  repo.updateItem(id, { status: "approved", approvedAt: at, approvedPlatforms: chosen });
  repo.audit(id, "approved", { platforms: chosen, listings: views.map((v) => v.listing) });
  return mustItem(id);
}
