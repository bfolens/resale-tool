import sharp from "sharp";
import fs from "node:fs";
import path from "node:path";
import { nanoid } from "nanoid";
import { dataDir } from "./db";
import { addPhoto, photoCount } from "./repo";

export const MAX_PHOTOS = 12;
const MAX_EDGE = 2000;

/**
 * F1.1/F1.4: keeps the original on local disk, and writes a cleaned copy that is
 * the only version that ever leaves the app (to the AI or a marketplace).
 * sharp drops all metadata (EXIF incl. GPS, XMP, IPTC) unless asked to keep it;
 * .rotate() bakes the EXIF orientation into pixels first.
 */
export async function ingestPhoto(itemId: string, input: Buffer) {
  if (photoCount(itemId) >= MAX_PHOTOS) throw new Error(`An item can have at most ${MAX_PHOTOS} photos.`);
  const id = nanoid(12);
  const dir = path.join(dataDir(), "photos", itemId);
  fs.mkdirSync(dir, { recursive: true });

  const meta = await sharp(input).metadata();
  if (!meta.format) throw new Error("Unsupported image file.");
  const originalFile = path.join(dir, `${id}.orig.${meta.format}`);
  fs.writeFileSync(originalFile, input);

  const cleanFile = path.join(dir, `${id}.jpg`);
  const info = await sharp(input)
    .rotate()
    .resize({ width: MAX_EDGE, height: MAX_EDGE, fit: "inside", withoutEnlargement: true })
    .jpeg({ quality: 86, mozjpeg: true })
    .toFile(cleanFile);

  return addPhoto({ id, itemId, originalFile, cleanFile, width: info.width, height: info.height });
}

/** Smaller copy for the vision model (long edge 1568px is the useful maximum). */
export async function forModel(file: string): Promise<string> {
  const buf = await sharp(file).resize({ width: 1568, height: 1568, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 82 }).toBuffer();
  return buf.toString("base64");
}
