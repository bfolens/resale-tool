import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ebay } from "@/core/adapters/ebay";

vi.mock("@/server/ai", () => ({
  AiError: class extends Error {},
  identifyItem: vi.fn(),
  readReceipts: vi.fn(async () => []),
  draftListing: vi.fn(async () => ({ title: "Sony WH-1000XM4 Headphones, Black", description: "Sony WH-1000XM4 in good condition. Color: Black." })),
}));

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "resale-pub-"));
const { resetDbForTests } = await import("@/server/db");
const repo = await import("@/server/repo");
const service = await import("@/server/service");
const pub = await import("@/server/publisher");
const { ingestPhoto } = await import("@/server/photos");

async function approvedItem() {
  repo.saveSettings({ pickupArea: "Mission", pickupZip: "94110" });
  const item = repo.createItem();
  await ingestPhoto(item.id, await sharp({ create: { width: 20, height: 20, channels: 3, background: "#000" } }).jpeg().toBuffer());
  service.editItem(item.id, { brand: "Sony", model: "WH-1000XM4", category: "Headphones", condition: "good", confirmIdentification: true, price: 150 });
  await service.generateDraft(item.id);
  service.approve(item.id, ["ebay"]);
  return item.id;
}

beforeEach(() => resetDbForTests(":memory:"));

describe("eBay listing URLs", () => {
  it("parses item ids and rejects other sites", () => {
    expect(ebay.parseListingUrl("https://www.ebay.com/itm/123456789012?hash=x")).toEqual({ id: "123456789012", url: "https://www.ebay.com/itm/123456789012" });
    expect(ebay.parseListingUrl("https://www.ebay.com/itm/sony-headphones/123456789012")?.id).toBe("123456789012");
    expect(ebay.parseListingUrl("https://evil.example/itm/123456789012")).toBeNull();
    expect(ebay.parseListingUrl("not a url")).toBeNull();
  });
});

describe("post jobs", () => {
  it("refuses to start without approval (F6.4)", async () => {
    const item = repo.createItem();
    expect(() => pub.startPostJob(item.id, "ebay")).toThrow(/Approve/);
  });

  it("runs a job from start to posted and marks the item Listed", async () => {
    const id = await approvedItem();
    const job = pub.startPostJob(id, "ebay");
    const payload = pub.jobPayload(job.id, "http://localhost:3000");
    expect(payload.startUrl).toContain("ebay.com");
    expect(payload.listing).toMatchObject({ title: "Sony WH-1000XM4 Headphones, Black", price: 150, brand: "Sony", model: "WH-1000XM4", condition: "Used" });
    expect(payload.listing.delivery).toMatchObject({ mode: "shipping", shippingCost: "calculated" });
    expect(payload.listing.allowOffers).toBe(false);
    expect(payload.photos[0].url).toMatch(/^http:\/\/localhost:3000\/api\/ext\/photos\//);

    pub.reportJob(job.id, { step: "title", ok: true, status: "running" });
    pub.reportJob(job.id, { step: "price", ok: false, status: "running", message: "field not found" });
    let j = repo.getPostJob(job.id)!;
    expect(j.status).toBe("running");
    expect(j.error).toBe("field not found");
    expect(j.stepReached).toBe("price");

    pub.reportJob(job.id, { step: "ready", ok: true, status: "filled" });
    expect(() => pub.reportJob(job.id, { step: "confirm", ok: true, status: "posted" })).toThrow(/listing URL/);
    pub.reportJob(job.id, { step: "confirm", ok: true, status: "posted", listingUrl: "https://www.ebay.com/itm/987654321098" });

    j = repo.getPostJob(job.id)!;
    expect(j.status).toBe("posted");
    expect(j.finishedAt).toBeTruthy();
    expect(j.steps.map((s) => s.step)).toEqual(["title", "price", "ready", "confirm"]);
    expect(repo.getItem(id)!.status).toBe("listed");
    expect(service.itemView(id).listings[0].listingUrl).toBe("https://www.ebay.com/itm/987654321098");
    const actions = repo.auditFor(id).map((a) => a.action);
    expect(actions).toEqual(expect.arrayContaining(["post.started", "post.step_failed", "post.filled", "listing.live"]));

    // Already live: no second job.
    expect(() => pub.startPostJob(id, "ebay")).toThrow(/Already live/);
  });

  it("allows one job at a time (F7.7) and refuses payloads for finished jobs", async () => {
    const id = await approvedItem();
    const first = pub.startPostJob(id, "ebay");
    const second = pub.startPostJob(id, "ebay");
    expect(repo.getPostJob(first.id)!.status).toBe("cancelled");
    expect(() => pub.jobPayload(first.id, "http://x")).toThrow(/cancelled/);
    expect(pub.jobPayload(second.id, "http://x").jobId).toBe(second.id);
  });

  it("refuses the payload once the listing was edited after approval", async () => {
    const id = await approvedItem();
    const job = pub.startPostJob(id, "ebay");
    service.editMaster(id, { title: "Changed title" });
    expect(() => pub.jobPayload(job.id, "http://x")).toThrow(/no longer approved/);
  });

  it("accepts a pasted listing link and closes the open job", async () => {
    const id = await approvedItem();
    const job = pub.startPostJob(id, "ebay");
    expect(() => pub.recordListing(id, "ebay", "https://example.com/itm/1")).toThrow(/eBay listing link/);
    pub.recordListing(id, "ebay", "https://www.ebay.com/itm/111222333444");
    expect(repo.getPostJob(job.id)!.status).toBe("posted");
    expect(repo.getItem(id)!.status).toBe("listed");
  });
});
