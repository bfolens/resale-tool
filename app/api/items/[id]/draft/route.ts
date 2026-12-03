import { route, type Ctx } from "@/server/http";
import { editMaster, generateDraft, itemView } from "@/server/service";

export const maxDuration = 60;
export const POST = route(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  await generateDraft(id);
  return itemView(id);
});
export const PATCH = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  editMaster(id, await req.json());
  return itemView(id);
});
