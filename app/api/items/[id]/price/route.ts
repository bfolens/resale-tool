import { route, type Ctx } from "@/server/http";
import { applySuggestedPrice, itemView } from "@/server/service";

export const POST = route(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  applySuggestedPrice(id);
  return itemView(id);
});
