import type { PlatformId } from "@/core/types";
import { route, type Ctx } from "@/server/http";
import { recordListing } from "@/server/publisher";
import { itemView } from "@/server/service";

/** Body: { url }. Manual fallback for F7.4 when the extension did not catch the live page. */
export const PUT = route(async (req: Request, { params }: Ctx<{ id: string; platform: string }>) => {
  const { id, platform } = await params;
  recordListing(id, platform as PlatformId, String((await req.json()).url ?? ""));
  return itemView(id);
});
