import { NextResponse, type NextRequest } from "next/server";
import { handleCallback } from "@/server/gmail";
import { origin } from "@/server/http";

export async function GET(req: NextRequest) {
  const u = new URL(req.url);
  const state = u.searchParams.get("state");
  const code = u.searchParams.get("code");
  if (!code || !state || state !== req.cookies.get("gmail_oauth_state")?.value)
    return NextResponse.redirect(`${origin(req)}/settings?gmail=error`);
  try {
    await handleCallback(origin(req), code);
  } catch (e) {
    console.error(e);
    return NextResponse.redirect(`${origin(req)}/settings?gmail=error`);
  }
  const res = NextResponse.redirect(`${origin(req)}/settings?gmail=connected`);
  res.cookies.delete("gmail_oauth_state");
  return res;
}
