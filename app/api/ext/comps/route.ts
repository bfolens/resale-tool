import { NextResponse } from "next/server";
import { normalizeComps, withinDays, type RawComp } from "@/core/comps";
import { getAdapter } from "@/core/adapters";
import { safeEqual } from "@/server/crypto";
import * as repo from "@/server/repo";

// Called by the Chrome extension's service worker with comps it read from a
// search page the user opened (F4.1). Authenticated by a shared token.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, X-Extension-Token",
};

export function OPTIONS() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function POST(req: Request) {
  const token = process.env.EXTENSION_TOKEN;
  const given = req.headers.get("x-extension-token") ?? "";
  if (!token || !safeEqual(token, given)) return NextResponse.json({ error: "Bad extension token" }, { status: 401, headers: CORS });

  const body = (await req.json().catch(() => null)) as { itemId?: string; platform?: string; sold?: boolean; comps?: RawComp[] } | null;
  if (!body?.itemId || !Array.isArray(body.comps)) return NextResponse.json({ error: "Missing itemId or comps" }, { status: 400, headers: CORS });
  if (!repo.getItem(body.itemId)) return NextResponse.json({ error: "Unknown item" }, { status: 404, headers: CORS });
  const adapter = getAdapter(body.platform ?? "");
  if (!adapter) return NextResponse.json({ error: "Unknown platform" }, { status: 400, headers: CORS });

  // eBay comps source: sold listings, last 90 days (FSD adapter table).
  const comps = withinDays(normalizeComps(body.comps.slice(0, 200), { sold: !!body.sold, limit: 60 }), 90);
  const saved = repo.replaceComps(body.itemId, adapter.id, comps);
  return NextResponse.json({ saved }, { headers: CORS });
}
