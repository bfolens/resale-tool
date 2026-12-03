import type { Item, ItemStatus } from "./types";

const ORDER: ItemStatus[] = ["draft", "identified", "priced", "ready_for_review", "approved"];

/** Status after identification is confirmed. Never moves an item forward past later work. */
export function afterIdentify(current: ItemStatus): ItemStatus {
  return rank(current) >= rank("identified") ? demoteIfApproved(current) : "identified";
}

export function afterPrice(current: ItemStatus): ItemStatus {
  return rank(current) >= rank("priced") ? demoteIfApproved(current) : "priced";
}

export function afterDraft(): ItemStatus {
  return "ready_for_review";
}

/** F6.3: any edit after approval sends the item back to review. */
export function afterEdit(current: ItemStatus): ItemStatus {
  return demoteIfApproved(current);
}

function demoteIfApproved(s: ItemStatus): ItemStatus {
  return s === "approved" ? "ready_for_review" : s;
}

function rank(s: ItemStatus): number {
  const i = ORDER.indexOf(s);
  return i === -1 ? ORDER.length : i;
}

/** F6.4: what must be true before approval is allowed. */
export function approvalBlockers(item: Item, photoCount: number): string[] {
  const out: string[] = [];
  if (!item.master) out.push("Generate the listing draft first.");
  if (photoCount === 0) out.push("Add at least one photo.");
  if (!item.price || item.price <= 0) out.push("Set a price.");
  if (item.status === "sold" || item.status === "archived") out.push(`Item is ${item.status}.`);
  return out;
}
