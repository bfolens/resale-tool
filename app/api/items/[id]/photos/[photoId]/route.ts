import { route, type Ctx } from "@/server/http";
import * as repo from "@/server/repo";
import { itemView } from "@/server/service";

export const DELETE = route(async (_req: Request, { params }: Ctx<{ id: string; photoId: string }>) => {
  const { id, photoId } = await params;
  repo.deletePhoto(id, photoId);
  return itemView(id);
});
