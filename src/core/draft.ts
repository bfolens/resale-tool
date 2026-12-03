import { CONDITION_LABELS, type Item, type Purchase, type Settings } from "./types";

/**
 * F5.2: the only facts the draft may use. Purchase details are included only
 * when the user opted in to showing the original price (F3.7); serial numbers
 * and order numbers are never included.
 */
export function draftFacts(item: Item, purchase: Purchase | null, settings: Settings) {
  const facts: Record<string, unknown> = {
    brand: item.brand || null,
    model: item.model || null,
    category: item.category || null,
    attributes: item.attributes ?? {},
    condition: item.condition ? CONDITION_LABELS[item.condition] : null,
    condition_notes: item.conditionNotes || null,
    seller_notes: item.notes || null,
    price_usd: item.price,
    pickup_area: settings.pickupArea || null,
  };
  if (item.showOriginalPrice && purchase?.pricePaid) {
    facts.original_purchase = {
      retailer: purchase.retailer,
      price_paid_usd: purchase.pricePaid,
      date: purchase.orderDate,
    };
  }
  if (purchase?.warrantyEnd && purchase.warrantyEnd >= new Date().toISOString().slice(0, 10)) {
    facts.warranty_until = purchase.warrantyEnd;
  }
  return facts;
}

/**
 * Flags numbers in generated text that appear nowhere in the facts, a cheap
 * guard against invented specs (shown as review warnings, never auto-fixed).
 */
export function unsupportedNumbers(text: string, facts: unknown): string[] {
  const factText = JSON.stringify(facts).toLowerCase();
  const nums = text.match(/\d+(?:[.,]\d+)?/g) ?? [];
  const bad = new Set<string>();
  for (const n of nums) {
    const plain = n.replace(",", "");
    if (!factText.includes(plain) && !factText.includes(n)) bad.add(n);
  }
  return [...bad];
}

export function pickupLine(settings: Settings): string {
  return settings.pickupArea ? `Pickup in ${settings.pickupArea}.` : "";
}
