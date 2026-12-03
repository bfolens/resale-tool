// Platform-neutral domain types. Nothing in src/core touches the database, the
// network or Node APIs, so a future phone app can reuse it unchanged.

export const ITEM_STATUSES = [
  "draft",
  "identified",
  "priced",
  "ready_for_review",
  "approved",
  "listed",
  "sold",
  "archived",
] as const;
export type ItemStatus = (typeof ITEM_STATUSES)[number];

export const CONDITIONS = ["new", "like_new", "good", "fair", "for_parts"] as const;
export type Condition = (typeof CONDITIONS)[number];

export const CONDITION_LABELS: Record<Condition, string> = {
  new: "New",
  like_new: "Like new",
  good: "Good",
  fair: "Fair",
  for_parts: "For parts / not working",
};

export const PLATFORMS = ["ebay", "facebook", "craigslist"] as const;
export type PlatformId = (typeof PLATFORMS)[number];

export type PricingPreference = "fast" | "balanced" | "maximize";

export interface Identification {
  brand: string;
  model: string;
  category: string;
  /** Free-form key attributes: size, color, capacity... */
  attributes: Record<string, string>;
  condition: Condition;
  conditionNotes: string;
  /** Text read from a label, model number or barcode, if any. */
  labelText: string;
  /** 0..1 */
  confidence: number;
  /** Short marketplace search queries, most specific first. */
  searchQueries: string[];
  /** Approximate year this model came out, if the model knows it (for age-based pricing). */
  releaseYear: number | null;
}

/** Progress of the automatic proposal (photos -> filled-in listing). */
export interface AutopilotState {
  stage: "identifying" | "purchase" | "comps" | "pricing" | "drafting" | "done" | "failed";
  notes: string[];
  at: string;
}

export interface Item extends Partial<Identification> {
  id: string;
  status: ItemStatus;
  notes: string;
  price: number | null;
  priceLow: number | null;
  priceHigh: number | null;
  showOriginalPrice: boolean;
  /** Fields the user edited by hand; their values win over the model. */
  userEdited: string[];
  master: MasterListing | null;
  autopilot?: AutopilotState | null;
  approvedAt: string | null;
  approvedPlatforms: PlatformId[];
  createdAt: string;
  updatedAt: string;
}

export interface Photo {
  id: string;
  itemId: string;
  position: number;
  isCover: boolean;
  width: number;
  height: number;
}

export type PurchaseSource = "gmail" | "amazon" | "manual" | "unknown";

export interface PurchaseFacts {
  retailer: string | null;
  orderDate: string | null; // YYYY-MM-DD
  pricePaid: number | null;
  tax: number | null;
  orderNumber: string | null;
  serial: string | null;
  warrantyEnd: string | null;
}

export interface Purchase extends PurchaseFacts {
  itemId: string;
  source: PurchaseSource;
  evidenceLink: string | null;
  confirmedAt: string;
}

export interface PurchaseCandidate extends PurchaseFacts {
  source: Exclude<PurchaseSource, "manual" | "unknown">;
  messageId: string;
  subject: string;
  from: string;
  snippet: string;
  evidenceLink: string;
  productName: string | null;
  /** 0..1 combined match score */
  score: number;
}

export interface Comp {
  id: string;
  itemId: string;
  platform: PlatformId | "manual";
  title: string;
  price: number;
  sold: boolean;
  date: string | null; // YYYY-MM-DD
  url: string | null;
  condition: string | null;
  included: boolean;
  /** "used": comparable sales that set the price; "new": what it costs new today. */
  kind: CompKind;
}

export type CompKind = "used" | "new";

export interface MasterListing {
  title: string;
  description: string;
  condition: Condition;
  category: string;
  attributes: Record<string, string>;
  price: number;
  pickupArea: string;
  /** Photo ids in display order, cover first. */
  photoIds: string[];
  /** True while the text is unedited model output. */
  generated: boolean;
}

export interface PlatformListing {
  platform: PlatformId;
  /** This marketplace's delivery and offer settings at the time of mapping. */
  delivery?: { mode: DeliveryMode; shippingCost: ShippingCost; flatShippingCost: number | null };
  allowOffers?: boolean;
  title: string;
  description: string;
  price: number;
  category: string;
  condition: string;
  /** Platform-specific fields (item specifics, section, etc.). */
  fields: Record<string, string>;
  photoIds: string[];
  location: string;
}

export const POST_JOB_STATUSES = ["pending", "running", "filled", "failed", "posted", "cancelled"] as const;
export type PostJobStatus = (typeof POST_JOB_STATUSES)[number];

export interface PostJobStep {
  step: string;
  ok: boolean;
  message?: string;
  at: string;
}

/** One extension run for one item on one platform (F7.1, audit trail). */
export interface PostJob {
  id: string;
  itemId: string;
  platform: PlatformId;
  status: PostJobStatus;
  stepReached: string | null;
  error: string | null;
  steps: PostJobStep[];
  startedAt: string;
  finishedAt: string | null;
}

export interface ValidationIssue {
  level: "error" | "warning";
  field: string;
  message: string;
}

/** How buyers get the item on a given marketplace. */
export type DeliveryMode = "pickup" | "shipping" | "both";
/** How shipping is charged: by the marketplace's calculator, a fixed amount, or included in the price. */
export type ShippingCost = "calculated" | "flat" | "free";

/** What's unique to one marketplace: delivery, offers, price adjustment, description footer. */
export interface PlatformPrefs {
  delivery: DeliveryMode;
  shippingCost: ShippingCost;
  /** Used when shippingCost is "flat". */
  flatShippingCost: number | null;
  allowOffers: boolean;
  /** Percent added to (or, if negative, taken off) the proposed price on this marketplace, e.g. 10 to cover fees. */
  priceAdjustPct: number;
  /** Added to the end of every description on this marketplace. */
  footer: string;
}

const PICKUP_FOOTER = "Local pickup only. Cash or payment app at pickup. No holds, no shipping.";

export const DEFAULT_PLATFORM_PREFS: Record<PlatformId, PlatformPrefs> = {
  ebay: { delivery: "shipping", shippingCost: "calculated", flatShippingCost: null, allowOffers: false, priceAdjustPct: 0, footer: "" },
  facebook: { delivery: "pickup", shippingCost: "flat", flatShippingCost: null, allowOffers: false, priceAdjustPct: 0, footer: PICKUP_FOOTER },
  craigslist: { delivery: "pickup", shippingCost: "flat", flatShippingCost: null, allowOffers: false, priceAdjustPct: 0, footer: PICKUP_FOOTER },
};

export interface Settings {
  pickupArea: string;
  pickupZip: string;
  /** Older single footer; kept so saved settings still load. Per-platform footers replace it. */
  paymentFooter: string;
  pricingPreference: PricingPreference;
  platforms: Record<PlatformId, PlatformPrefs>;
}

export const DEFAULT_SETTINGS: Settings = {
  pickupArea: "",
  pickupZip: "",
  paymentFooter: PICKUP_FOOTER,
  pricingPreference: "balanced",
  platforms: DEFAULT_PLATFORM_PREFS,
};

/** One-line summary of a marketplace's delivery terms, for review screens. */
export function deliveryLabel(p: Pick<PlatformPrefs, "delivery" | "shippingCost" | "flatShippingCost">): string {
  if (p.delivery === "pickup") return "Local pickup only";
  const cost = p.shippingCost === "free" ? "free shipping" : p.shippingCost === "flat" ? `$${(p.flatShippingCost ?? 0).toFixed(2)} flat shipping` : "calculated shipping";
  return p.delivery === "both" ? `Shipping (${cost}) or local pickup` : `Shipping (${cost})`;
}
