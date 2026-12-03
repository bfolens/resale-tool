import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "resale-set-"));
const { resetDbForTests } = await import("@/server/db");
const repo = await import("@/server/repo");

beforeEach(() => resetDbForTests(":memory:"));

describe("per-marketplace settings", () => {
  it("starts from the defaults and keeps what was saved", () => {
    expect(repo.getSettings().platforms.ebay.delivery).toBe("shipping");
    repo.saveSettings({ platforms: { ebay: { delivery: "both", shippingCost: "flat", flatShippingCost: 8.499, allowOffers: true } } as any });
    const p = repo.getSettings().platforms;
    expect(p.ebay).toMatchObject({ delivery: "both", shippingCost: "flat", flatShippingCost: 8.5, allowOffers: true, priceAdjustPct: 0 });
    expect(p.facebook.delivery).toBe("pickup");
  });

  it("ignores bad values", () => {
    repo.saveSettings({ platforms: { ebay: { delivery: "teleport", flatShippingCost: -3, priceAdjustPct: 900 }, nope: { delivery: "pickup" } } as any });
    const p = repo.getSettings().platforms as any;
    expect(p.ebay.delivery).toBe("shipping");
    expect(p.ebay.flatShippingCost).toBeNull();
    expect(p.ebay.priceAdjustPct).toBe(100);
    expect(p.nope).toBeUndefined();
  });
});
