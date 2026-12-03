import { requireExtension, route } from "@/server/http";

export const GET = route((req: Request) => {
  requireExtension(req);
  return { ok: true };
});
