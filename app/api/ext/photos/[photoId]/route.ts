import fs from "node:fs";
import { requireExtension, route } from "@/server/http";
import * as repo from "@/server/repo";
import { NotFound } from "@/server/service";

// Cleaned (EXIF-free) copy only, for the extension to upload to the marketplace form.
export const GET = route(async (req: Request, { params }: { params: Promise<{ photoId: string }> }) => {
  requireExtension(req);
  const f = repo.getPhotoFile((await params).photoId);
  if (!f || !fs.existsSync(f.clean)) throw new NotFound("Photo not found");
  return new Response(fs.readFileSync(f.clean), { headers: { "Content-Type": "image/jpeg", "Cache-Control": "no-store" } });
});
