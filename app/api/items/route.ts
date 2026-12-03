import { route } from "@/server/http";
import * as repo from "@/server/repo";

export const GET = route(() => ({ items: repo.listItems() }));
export const POST = route(async (req: Request) => {
  const body = await req.json().catch(() => ({}));
  return { item: repo.createItem(String(body.notes ?? "")) };
});
