import { route, type Ctx } from "@/server/http";
import { ingestPhoto } from "@/server/photos";
import * as repo from "@/server/repo";
import { BadRequest, itemView, mustItem } from "@/server/service";

export const POST = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  mustItem(id);
  const form = await req.formData();
  const files = form.getAll("photos").filter((f): f is File => f instanceof File);
  if (files.length === 0) throw new BadRequest("No photos in the upload.");
  for (const f of files) {
    try {
      await ingestPhoto(id, Buffer.from(await f.arrayBuffer()));
    } catch (e) {
      throw new BadRequest(e instanceof Error ? e.message : "Could not read photo.");
    }
  }
  repo.audit(id, "photos.added", { count: files.length });
  return itemView(id);
});

/** Body: { order: string[], cover?: string } */
export const PUT = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  mustItem(id);
  const body = await req.json();
  const existing = new Set(repo.listPhotos(id).map((p) => p.id));
  const order: string[] = (body.order ?? []).filter((p: string) => existing.has(p));
  if (order.length !== existing.size) throw new BadRequest("Order must list every photo once.");
  repo.reorderPhotos(id, order, body.cover);
  return itemView(id);
});
