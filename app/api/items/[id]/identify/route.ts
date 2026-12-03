import { route, type Ctx } from "@/server/http";
import { itemView, runIdentify } from "@/server/service";

export const maxDuration = 60;
export const POST = route(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const r = await runIdentify(id);
  return { ...itemView(id), reasoning: r.reasoning, needsConfirmation: r.needsConfirmation };
});
