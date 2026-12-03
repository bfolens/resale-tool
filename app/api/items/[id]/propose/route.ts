import { proposeFinish, proposeStart } from "@/server/autopilot";
import { origin, route, type Ctx } from "@/server/http";
import { BadRequest, itemView } from "@/server/service";

export const maxDuration = 120;

/** Body: { stage: "start" } or { stage: "finish", compsNote?: string } */
export const POST = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const body = await req.json().catch(() => ({}));
  if (body.stage === "start") await proposeStart(id, origin(req));
  else if (body.stage === "finish") await proposeFinish(id, typeof body.compsNote === "string" ? body.compsNote.slice(0, 300) : undefined);
  else throw new BadRequest("stage must be start or finish");
  return itemView(id);
});
