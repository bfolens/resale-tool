import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";

const chooseSpecifics = vi.fn(async (_facts: Record<string, unknown>, fields: { name: string }[]) =>
  Object.fromEntries(fields.map((f) => [f.name, f.name === "Focus Type" ? "Auto & Manual Focus" : "Standard"])),
);

vi.mock("@/server/ai", () => ({
  AiError: class extends Error {},
  identifyItem: vi.fn(),
  readReceipts: vi.fn(async () => []),
  draftListing: vi.fn(async () => ({ title: "Canon EF 50mm f/1.8 STM Lens", description: "Canon lens in good condition." })),
  chooseSpecifics,
}));

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "resale-spec-"));
const { resetDbForTests } = await import("@/server/db");
const repo = await import("@/server/repo");
const service = await import("@/server/service");
const publisher = await import("@/server/publisher");
const { ingestPhoto } = await import("@/server/photos");

beforeEach(() => resetDbForTests(":memory:"));

async function approvedJob() {
  repo.saveSettings({ pickupArea: "Mission", pickupZip: "94110" });
  const item = repo.createItem();
  await ingestPhoto(item.id, await sharp({ create: { width: 20, height: 20, channels: 3, background: "#333" } }).jpeg().toBuffer());
  service.editItem(item.id, { brand: "Canon", model: "EF 50mm f/1.8 STM", category: "Camera lens", condition: "good", confirmIdentification: true, price: 95 });
  await service.generateDraft(item.id);
  service.approve(item.id, ["ebay"]);
  return publisher.startPostJob(item.id, "ebay");
}

describe("required item specifics from the extension", () => {
  it("passes eBay's options and the item's facts to the model and returns its picks", async () => {
    const job = await approvedJob();
    const res = await publisher.suggestSpecifics(job.id, [
      { name: "Type", options: ["Standard", "Telephoto", "Wide-Angle"] },
      { name: "Focus Type", options: ["Auto & Manual Focus", "Manual Focus"] },
    ]);
    expect(res.values).toEqual({ Type: "Standard", "Focus Type": "Auto & Manual Focus" });
    const [facts, fields] = chooseSpecifics.mock.calls.at(-1)!;
    expect(facts).toMatchObject({ brand: "Canon", model: "EF 50mm f/1.8 STM" });
    expect(fields).toHaveLength(2);
  });

  it("does nothing for an empty list and refuses a finished job", async () => {
    const job = await approvedJob();
    chooseSpecifics.mockClear();
    expect(await publisher.suggestSpecifics(job.id, [])).toEqual({ values: {} });
    expect(chooseSpecifics).not.toHaveBeenCalled();
    publisher.cancelJob(job.id);
    await expect(publisher.suggestSpecifics(job.id, [{ name: "Type", options: [] }])).rejects.toThrow();
  });
});
