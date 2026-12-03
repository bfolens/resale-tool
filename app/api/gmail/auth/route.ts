import crypto from "node:crypto";
import { NextResponse } from "next/server";
import { authUrl, disconnectGmail, gmailConfigured } from "@/server/gmail";
import { origin, route } from "@/server/http";

export async function GET(req: Request) {
  if (!gmailConfigured()) return NextResponse.json({ error: "Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET first." }, { status: 400 });
  const state = crypto.randomBytes(16).toString("hex");
  const res = NextResponse.redirect(authUrl(origin(req), state));
  res.cookies.set("gmail_oauth_state", state, { httpOnly: true, sameSite: "lax", maxAge: 600, path: "/" });
  return res;
}
export const DELETE = route(() => {
  disconnectGmail();
  return { ok: true };
});
