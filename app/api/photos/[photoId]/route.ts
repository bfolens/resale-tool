import fs from "node:fs";
import * as repo from "@/server/repo";

// Serves the cleaned (EXIF-free) copy only; originals never leave the server.
export async function GET(_req: Request, { params }: { params: Promise<{ photoId: string }> }) {
  const f = repo.getPhotoFile((await params).photoId);
  if (!f || !fs.existsSync(f.clean)) return new Response("Not found", { status: 404 });
  return new Response(fs.readFileSync(f.clean), {
    headers: { "Content-Type": "image/jpeg", "Cache-Control": "private, max-age=86400" },
  });
}
