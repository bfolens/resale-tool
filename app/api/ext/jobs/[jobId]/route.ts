import { origin, requireExtension, route } from "@/server/http";
import { jobPayload, reportJob } from "@/server/publisher";

type P = { params: Promise<{ jobId: string }> };

export const GET = route(async (req: Request, { params }: P) => {
  requireExtension(req);
  return jobPayload((await params).jobId, origin(req));
});

/** Body: { step, ok, message?, status?, listingUrl? } */
export const POST = route(async (req: Request, { params }: P) => {
  requireExtension(req);
  return { job: reportJob((await params).jobId, await req.json()) };
});
