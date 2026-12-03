import { findPurchases } from "@/server/gmail";
import { origin, route, type Ctx } from "@/server/http";
import * as repo from "@/server/repo";
import { BadRequest, itemView, mustItem } from "@/server/service";

export const maxDuration = 60;
export const POST = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const item = mustItem(id);
  if (!item.brand && !item.model) throw new BadRequest("Identify the item first.");
  let cands;
  try {
    cands = await findPurchases(origin(req), item);
  } catch (e) {
    throw new BadRequest(e instanceof Error ? e.message : "Gmail search failed.");
  }
  repo.setPurchaseCandidates(id, cands);
  repo.audit(id, "purchase.searched", { found: cands.length });
  return itemView(id);
});
