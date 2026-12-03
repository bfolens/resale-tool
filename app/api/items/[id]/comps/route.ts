import { normalizeComps } from "@/core/comps";
import { route, type Ctx } from "@/server/http";
import * as repo from "@/server/repo";
import { BadRequest, itemView, mustItem } from "@/server/service";

/** Manual comp entry (fallback when the extension isn't set up). */
export const POST = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  mustItem(id);
  const b = await req.json();
  const [c] = normalizeComps([{ title: String(b.title ?? ""), priceText: String(b.price ?? ""), url: b.url || undefined }], { sold: !!b.sold });
  if (!c) throw new BadRequest("A comp needs a title and a price.");
  c.date = b.date || null;
  repo.replaceComps(id, "manual", [c]);
  return itemView(id);
});
