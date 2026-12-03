import { route, type Ctx } from "@/server/http";
import * as repo from "@/server/repo";
import { editItem, itemView, mustItem } from "@/server/service";

export const GET = route(async (_req: Request, { params }: Ctx) => itemView((await params).id));
export const PATCH = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  editItem(id, await req.json());
  return itemView(id);
});
// FSD "Delete": the item and all its data, including photos and purchase records.
export const DELETE = route(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  mustItem(id);
  repo.deleteItem(id);
  return { ok: true };
});
