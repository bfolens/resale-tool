// Seeds an approved item for the extension end-to-end test (tests/e2e/run.js).
// Skipped in the normal suite. Usage:
//   SEED_DATA_DIR=/tmp/e2e-data npx vitest run tests/e2e/seed.test.ts   -> prints ITEM_ID=...
// then start the app with DATA_DIR=/tmp/e2e-data EXTENSION_TOKEN=e2e-token.
import fs from "node:fs";
import sharp from "sharp";
import { describe, it, vi } from "vitest";

vi.mock("@/server/ai", () => ({
  AiError: class extends Error {},
  identifyItem: vi.fn(),
  readReceipts: vi.fn(async () => []),
  draftListing: vi.fn(async () => ({
    title: "Sony WH-1000XM4 Wireless Noise Cancelling Headphones, Black",
    description: "Sony WH-1000XM4 wireless headphones in good condition. Color: Black.",
  })),
}));

const dir = process.env.SEED_DATA_DIR;

describe.skipIf(!dir)("seed e2e data", () => {
  it("creates an approved item", async () => {
    process.env.DATA_DIR = dir;
    fs.mkdirSync(dir!, { recursive: true });
    const repo = await import("@/server/repo");
    const service = await import("@/server/service");
    const { ingestPhoto } = await import("@/server/photos");
    repo.saveSettings({ pickupArea: "Mission", pickupZip: "94110" });
    const item = repo.createItem();
    await ingestPhoto(item.id, await sharp({ create: { width: 400, height: 400, channels: 3, background: "#222" } }).jpeg().toBuffer());
    service.editItem(item.id, { brand: "Sony", model: "WH-1000XM4", category: "Headphones", condition: "good", attributes: { Color: "Black" }, confirmIdentification: true, price: 150 });
    await service.generateDraft(item.id);
    service.approve(item.id, ["ebay"]);
    console.log(`ITEM_ID=${item.id}`);
  });
});
