import { route, type Ctx } from "@/server/http";
import { approve, itemView } from "@/server/service";

export const POST = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  approve(id, (await req.json()).platforms ?? []);
  return itemView(id);
});
