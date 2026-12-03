import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";

// The model is mocked: these tests cover the workflow, not Claude's answers.
vi.mock("@/server/ai", () => ({
  AiError: class extends Error {},
  identifyItem: vi.fn(async () => ({
    brand: "Sony", model: "WH-1000XM4", category: "Headphones", attributes: { Color: "Black" }, condition: "good",
    conditionNotes: "", labelText: "", confidence: 0.92, reasoning: "Logo and model on the headband.",
  })),
  draftListing: vi.fn(async () => ({ title: "Sony WH-1000XM4 Wireless Headphones, Black", description: "Sony WH-1000XM4 in good condition. Color: Black." })),
  readReceipts: vi.fn(async () => []),
}));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "resale-"));
process.env.DATA_DIR = tmp;

const { resetDbForTests } = await import("@/server/db");
const repo = await import("@/server/repo");
const service = await import("@/server/service");
const { ingestPhoto } = await import("@/server/photos");

async function jpegWithGps(): Promise<Buffer> {
  return sharp({ create: { width: 64, height: 48, channels: 3, background: "#c33" } })
    .withMetadata({ orientation: 6 })
    .withExif({ IFD0: { Make: "TestCam" }, IFD3: { GPSLatitudeRef: "N", GPSLatitude: "37/1 46/1 0/1" } })
    .jpeg()
    .toBuffer();
}

beforeEach(() => resetDbForTests(":memory:"));

describe("photos", () => {
  it("strips EXIF/GPS from the cleaned copy and applies orientation", async () => {
    const input = await jpegWithGps();
    const inMeta = await sharp(input).metadata();
    expect(inMeta.exif).toBeTruthy();
    expect(inMeta.orientation).toBe(6);
    const item = repo.createItem();
    const p = await ingestPhoto(item.id, input);
    const file = repo.getPhotoFile(p.id)!.clean;
    const meta = await sharp(file).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.orientation).toBeUndefined();
    expect([p.width, p.height]).toEqual([48, 64]); // rotated by orientation 6
    expect(p.isCover).toBe(true);
  });

  it("caps an item at 12 photos", async () => {
    const item = repo.createItem();
    const img = await jpegWithGps();
    for (let i = 0; i < 12; i++) await ingestPhoto(item.id, img);
    await expect(ingestPhoto(item.id, img)).rejects.toThrow(/at most 12/);
  });
});

describe("item to approved draft", () => {
  it("runs the M1 flow and resets approval on edit", async () => {
    repo.saveSettings({ pickupArea: "Mission", pickupZip: "94110" });
    const item = repo.createItem("Comes with case");
    await ingestPhoto(item.id, await jpegWithGps());

    const idr = await service.runIdentify(item.id);
    expect(idr.item.status).toBe("identified");
    expect(idr.needsConfirmation).toBe(false);

    // A user edit wins over a re-run of identification (F2.4).
    service.editItem(item.id, { model: "WH-1000XM4 (2020)" });
    await service.runIdentify(item.id);
    expect(repo.getItem(item.id)!.model).toBe("WH-1000XM4 (2020)");

    repo.savePurchase({ itemId: item.id, source: "manual", retailer: "Best Buy", orderDate: "2024-01-02", pricePaid: 300, tax: null, orderNumber: null, serial: null, warrantyEnd: null, evidenceLink: null });
    repo.replaceComps(item.id, "ebay", [140, 150, 160, 170].map((price, i) => ({ title: `c${i}`, price, sold: true, date: null, url: null, condition: null })));
    const priced = service.applySuggestedPrice(item.id);
    expect(priced.price).toBe(155);
    expect(priced.status).toBe("priced");

    await service.generateDraft(item.id);
    const view = service.itemView(item.id);
    expect(view.item.status).toBe("ready_for_review");
    expect(view.pricing.percentOfPurchase).toBe(52);
    const eb = view.listings.find((l) => l.platform === "ebay")!;
    expect(eb.issues.filter((i) => i.level === "error")).toEqual([]);

    // Nothing in the listing leaks purchase cost (F3.7).
    expect(JSON.stringify(eb.listing)).not.toContain("300");

    expect(() => service.approve(item.id, [])).toThrow(/Choose at least one/);
    service.approve(item.id, ["ebay", "craigslist"]);
    const approved = repo.getItem(item.id)!;
    expect(approved.status).toBe("approved");
    expect(approved.approvedPlatforms).toEqual(["ebay"]); // Craigslist not available until M3
    expect(repo.auditFor(item.id).some((a) => a.action === "approved")).toBe(true);

    // F6.3: an edit after approval sends it back to review.
    service.editMaster(item.id, { title: "Sony WH-1000XM4 headphones" });
    expect(repo.getItem(item.id)!.status).toBe("ready_for_review");
    expect(repo.getListingRows(item.id).every((r) => r.approvedAt === null)).toBe(true);

    service.approve(item.id, ["ebay"]);
    service.editPlatformListing(item.id, "ebay", { price: 149 });
    expect(repo.getItem(item.id)!.status).toBe("ready_for_review");
    expect(service.itemView(item.id).listings[0].listing.price).toBe(149);
  });

  it("refuses approval without a draft and deletes everything", async () => {
    const item = repo.createItem();
    const p = await ingestPhoto(item.id, await jpegWithGps());
    expect(() => service.approve(item.id, ["ebay"])).toThrow(/draft/);
    const file = repo.getPhotoFile(p.id)!.clean;
    repo.deleteItem(item.id);
    expect(repo.getItem(item.id)).toBeNull();
    expect(fs.existsSync(file)).toBe(false);
  });
});

describe("secrets", () => {
  it("encrypts tokens at rest", async () => {
    process.env.APP_SECRET = "test-secret-0123456789";
    const { encrypt, decrypt } = await import("@/server/crypto");
    const blob = encrypt("refresh-token-value");
    expect(blob).not.toContain("refresh-token-value");
    expect(decrypt(blob)).toBe("refresh-token-value");
  });
});

describe("gmail helpers", () => {
  it("turns HTML receipts into text and keeps only the parts near the item", async () => {
    const { htmlToText, excerptAround } = await import("@/server/gmail");
    const text = htmlToText("<style>x{}</style><p>Order #113-55</p><table><tr><td>Sony WH-1000XM4</td><td>&#36;278.00</td></tr></table>");
    expect(text).toContain("Order #113-55");
    expect(text).toContain("Sony WH-1000XM4 $278.00");
    const long = "Header line\n" + "filler ".repeat(500) + "Sony WH-1000XM4 $278" + " tail".repeat(500);
    const ex = excerptAround(long, { brand: "Sony", model: "WH-1000XM4" });
    expect(ex.length).toBeLessThanOrEqual(2500);
    expect(ex).toContain("WH-1000XM4 $278");
  });
});
