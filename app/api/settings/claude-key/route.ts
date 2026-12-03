import { checkClaudeKey } from "@/server/ai";
import { encrypt } from "@/server/crypto";
import { route } from "@/server/http";
import * as repo from "@/server/repo";
import { BadRequest } from "@/server/service";

/** Body: { key }. Checked against the API, then stored encrypted with APP_SECRET. */
export const PUT = route(async (req: Request) => {
  const key = String((await req.json()).key ?? "").trim();
  if (!/^sk-ant-[A-Za-z0-9_-]{20,}$/.test(key)) throw new BadRequest("That doesn't look like a Claude API key (it starts with sk-ant-).");
  const problem = await checkClaudeKey(key);
  if (problem) throw new BadRequest(problem);
  repo.setSecret("claude.api_key", encrypt(key));
  repo.audit(null, "settings.claude_key_saved");
  return { ok: true };
});

export const DELETE = route(() => {
  repo.setSecret("claude.api_key", null);
  return { ok: true };
});
