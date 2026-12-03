import { requireExtension, route } from "@/server/http";
import { suggestSpecifics } from "@/server/publisher";

type P = { params: Promise<{ jobId: string }> };

/** Body: { fields: [{ name, options[] }] } -> { values: { name: value } } */
export const POST = route(async (req: Request, { params }: P) => {
  requireExtension(req);
  const body = await req.json();
  return suggestSpecifics((await params).jobId, body.fields);
});
