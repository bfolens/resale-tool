import { route, type Ctx } from "@/server/http";
import { startPostJob } from "@/server/publisher";
import { itemView } from "@/server/service";

/** Body: { platform }. Creates the job the extension will run (F7.1). */
export const POST = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const job = startPostJob(id, String((await req.json()).platform ?? ""));
  return { job, ...itemView(id) };
});
