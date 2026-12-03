import { NextResponse } from "next/server";

// Lets the extension pick up EXTENSION_TOKEN by itself when you open the app,
// so there is nothing to paste. Only the extension's script on the app's own
// pages can read this: the custom header forces a CORS preflight that other
// websites can't pass (no Access-Control-Allow-* headers are sent here).
export function GET(req: Request) {
  if (req.headers.get("x-resale-pair") !== "1") return NextResponse.json({ error: "Missing pairing header" }, { status: 400 });
  const site = req.headers.get("sec-fetch-site");
  // "same-origin": the extension's script on the app page. "none": the extension's
  // own service worker. Websites always send "cross-site" or "same-site".
  if (site && site !== "same-origin" && site !== "none") return NextResponse.json({ error: "Not allowed" }, { status: 403 });
  const token = process.env.EXTENSION_TOKEN;
  if (!token) return NextResponse.json({ error: "EXTENSION_TOKEN is not set" }, { status: 503 });
  return NextResponse.json({ token }, { headers: { "Cache-Control": "no-store" } });
}
