import { route } from "@/server/http";
import { gmailAccount, gmailConfigured } from "@/server/gmail";
import * as repo from "@/server/repo";

function view() {
  return {
    settings: repo.getSettings(),
    gmail: { configured: gmailConfigured(), account: gmailAccount() },
    claude: { configured: !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN) },
    extension: { configured: !!process.env.EXTENSION_TOKEN },
  };
}
export const GET = route(() => view());
export const PUT = route(async (req: Request) => {
  repo.saveSettings(await req.json());
  return view();
});
