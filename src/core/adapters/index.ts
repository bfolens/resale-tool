import type { PlatformId } from "../types";
import { ebay } from "./ebay";
import type { PlatformAdapter } from "./types";

// Facebook Marketplace and Craigslist adapters arrive in milestone 3.
export const ADAPTERS: Partial<Record<PlatformId, PlatformAdapter>> = { ebay };

export const PLANNED_PLATFORMS: { id: PlatformId; name: string; milestone: string }[] = [
  { id: "facebook", name: "Facebook Marketplace", milestone: "M3" },
  { id: "craigslist", name: "Craigslist", milestone: "M3" },
];

export function getAdapter(id: string): PlatformAdapter | undefined {
  return ADAPTERS[id as PlatformId];
}

export function availableAdapters(): PlatformAdapter[] {
  return Object.values(ADAPTERS).filter((a): a is PlatformAdapter => !!a && a.available);
}

export type { PlatformAdapter } from "./types";
