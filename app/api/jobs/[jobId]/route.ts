import { route } from "@/server/http";
import { cancelJob } from "@/server/publisher";

export const DELETE = route(async (_req: Request, { params }: { params: Promise<{ jobId: string }> }) => ({ job: cancelJob((await params).jobId) }));
