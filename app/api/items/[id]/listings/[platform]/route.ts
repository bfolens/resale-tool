import { route, type Ctx } from "@/server/http";
import { editPlatformListing, itemView } from "@/server/service";

/** F4.6 / F6.1: per-platform overrides of title, description, price, category. */
export const PUT = route(async (req: Request, { params }: Ctx<{ id: string; platform: string }>) => {
  const { id, platform } = await params;
  editPlatformListing(id, platform, await req.json());
  return itemView(id);
});
