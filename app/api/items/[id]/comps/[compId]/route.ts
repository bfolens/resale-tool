import { route, type Ctx } from "@/server/http";
import * as repo from "@/server/repo";
import { itemView } from "@/server/service";

type P = Ctx<{ id: string; compId: string }>;

export const PATCH = route(async (req: Request, { params }: P) => {
  const { id, compId } = await params;
  repo.setCompIncluded(id, compId, !!(await req.json()).included);
  return itemView(id);
});
export const DELETE = route(async (_req: Request, { params }: P) => {
  const { id, compId } = await params;
  repo.deleteComp(id, compId);
  return itemView(id);
});
