import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanQuery, compsQueries, modelKey, sameModel } from "@/core/comps";
import { ebay } from "@/core/adapters/ebay";

// The model's guess for Bastien's first test item, hedges and all.
vi.mock("@/server/ai", () => ({
  AiError: class extends Error {},
  identifyItem: vi.fn(async () => ({
    brand: "Retevis", model: "RT22-style compact two-way radio (exact model not visible)", category: "Two-way radio",
    attributes: {}, condition: "good", conditionNotes: "", labelText: "", confidence: 0.5,
    searchQueries: ["Retevis RT22", "Retevis walkie talkie"], reasoning: "Logo on the front.",
  })),
  draftListing: vi.fn(async () => ({ title: "Retevis two-way radios", description: "Pair of Retevis radios in good condition." })),
  readReceipts: vi.fn(async () => []),
}));

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "resale-auto-"));
delete process.env.GOOGLE_CLIENT_ID;
const { resetDbForTests } = await import("@/server/db");
const repo = await import("@/server/repo");
const service = await import("@/server/service");
const auto = await import("@/server/autopilot");
const { ingestPhoto } = await import("@/server/photos");

beforeEach(() => resetDbForTests(":memory:"));

async function itemWithPhoto() {
  repo.saveSettings({ pickupArea: "Mission", pickupZip: "94110" });
  const item = repo.createItem();
  await ingestPhoto(item.id, await sharp({ create: { width: 20, height: 20, channels: 3, background: "#333" } }).jpeg().toBuffer());
  return item.id;
}

const sold = (title: string, price: number) => ({ title, price, sold: true, date: null, url: `https://www.ebay.com/itm/${price}${title.length}`, condition: null });

describe("comps search queries", () => {
  it("strips hedges and brackets from a model guess", () => {
    expect(cleanQuery("RT22-style compact two-way radio (exact model not visible)")).toBe("RT22 compact two-way radio");
    expect(cleanQuery("Sony WH-1000XM4")).toBe("Sony WH-1000XM4");
    expect(cleanQuery("Apple Watch Series 7 [45mm]")).toBe("Apple Watch Series 7");
  });

  it("goes from specific to broad and needs a brand or model", () => {
    const q = compsQueries({ brand: "Retevis", model: "RT22-style radio (not visible)", category: "Two-way radio", searchQueries: ["Retevis RT22", "Retevis walkie talkie"] });
    expect(q[0]).toBe("Retevis RT22");
    expect(q).toContain("Retevis walkie talkie");
    expect(q).toContain("Retevis Two-way radio");
    expect(q.length).toBeLessThanOrEqual(4);
    expect(compsQueries({ brand: "", model: "", category: "Headphones" })).toEqual([]);
  });

  it("keeps only the same model from broader searches", () => {
    expect(modelKey("RT22-style compact two-way radio (exact model not visible)")).toBe("rt22");
    expect(modelKey("Stand mixer")).toBeNull();
    const got = sameModel([{ title: "Retevis RT-22 pair" }, { title: "Retevis RT22S" }, { title: "Retevis H777" }], "RT22").map((c) => c.title);
    expect(got).toEqual(["Retevis RT-22 pair", "Retevis RT22S"]);
  });

  it("plans same-condition searches first, then any condition, all tagged for auto-reading", () => {
    const item = { ...repo.createItem(), brand: "Sony", model: "WH-1000XM4", category: "Headphones", condition: "good" as const };
    const plan = ebay.compsSearchPlan(item);
    expect(plan[0].url).toContain("_nkw=Sony+WH-1000XM4");
    expect(plan[0].url).toContain("LH_ItemCondition=");
    expect(plan.at(-1)!.url).not.toContain("LH_ItemCondition=");
    expect(plan.every((p) => p.url.endsWith(`#resale-item=${item.id}&auto=1`))).toBe(true);
    expect(ebay.compsSearchUrl(item)).not.toContain("auto=1");
  });
});

describe("adding comps from a broader search", () => {
  it("skips duplicates and returns the total", async () => {
    const id = await itemWithPhoto();
    expect(repo.replaceComps(id, "ebay", [sold("a", 10), sold("b", 12)])).toBe(2);
    expect(repo.addComps(id, "ebay", [sold("b", 12), sold("c", 14)])).toBe(3);
  });
});

describe("automatic proposal", () => {
  it("goes from photos to a priced draft without overwriting the user's choices", async () => {
    const id = await itemWithPhoto();
    await auto.proposeStart(id, "http://localhost:3000");
    let item = repo.getItem(id)!;
    expect(item.autopilot?.stage).toBe("comps");
    expect(item.searchQueries).toEqual(["Retevis RT22", "Retevis walkie talkie"]);
    expect(item.autopilot?.notes.join(" ")).toMatch(/Check the brand and model/);
    expect(item.autopilot?.notes.join(" ")).toMatch(/Gmail isn't connected/);
    expect(service.itemView(id).compsSearch[0].plan[0].query).toBe("Retevis RT22");

    repo.replaceComps(id, "ebay", [sold("r1", 40), sold("r2", 45), sold("r3", 50), sold("r4", 55)]);
    await auto.proposeFinish(id, "Searched eBay: 4 recent sales kept.");
    item = repo.getItem(id)!;
    expect(item.autopilot?.stage).toBe("done");
    expect(item.price).toBeGreaterThan(0);
    expect(item.master?.title).toBe("Retevis two-way radios");
    expect(item.master?.price).toBe(item.price);
    expect(item.status).toBe("ready_for_review");

    // The user's own price survives a refresh.
    service.editItem(id, { price: 99 });
    await auto.proposeFinish(id);
    expect(repo.getItem(id)!.price).toBe(99);
    expect(repo.getItem(id)!.autopilot?.notes.join(" ")).toMatch(/Kept your price of \$99/);
  });

  it("still writes the draft when no sales were found, and approval waits for a price", async () => {
    const id = await itemWithPhoto();
    await auto.proposeStart(id, "http://localhost:3000");
    await auto.proposeFinish(id, "Searched eBay: 0 recent sales kept.");
    const item = repo.getItem(id)!;
    expect(item.master).toBeTruthy();
    expect(item.autopilot?.notes.join(" ")).toMatch(/No recent used sales/);
    expect(service.itemView(id).blockers).toContain("Set a price.");
  });

  it("a corrected brand or model drops the photo-based queries", async () => {
    const id = await itemWithPhoto();
    await auto.proposeStart(id, "http://localhost:3000");
    service.editItem(id, { model: "RT22" });
    const item = repo.getItem(id)!;
    expect(item.searchQueries).toEqual([]);
    expect(compsQueries(item)[0]).toBe("Retevis RT22");
  });
});
