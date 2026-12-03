import { NextResponse } from "next/server";
import { normalizeComps, sameModel, withinDays, type RawComp } from "@/core/comps";
import { getAdapter } from "@/core/adapters";
import { safeEqual } from "@/server/crypto";
import * as repo from "@/server/repo";

// Called by the Chrome extension's service worker with comps it read from a
// search page the user opened, or one it ran in a background window (F4.1). Authenticated by a shared token.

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

  const body = (await req.json().catch(() => null)) as { itemId?: string; platform?: string; sold?: boolean; append?: boolean; kind?: string; comps?: RawComp[] } | null;
  if (!body?.itemId || !Array.isArray(body.comps)) return NextResponse.json({ error: "Missing itemId or comps" }, { status: 400, headers: CORS });
  const item = repo.getItem(body.itemId);
  if (!item) return NextResponse.json({ error: "Unknown item" }, { status: 404, headers: CORS });
  const adapter = getAdapter(body.platform ?? "");
  if (!adapter) return NextResponse.json({ error: "Unknown platform" }, { status: 400, headers: CORS });

  // eBay comps source: sold listings, last 90 days (FSD adapter table).
  let comps = withinDays(normalizeComps(body.comps.slice(0, 200), { sold: !!body.sold, limit: 60 }), 90);
  const kind = body.kind === "new" ? "new" : "used";
  // New listings are current (no date filter) and must name the same model.
  if (kind === "new") comps = sameModel(normalizeComps(body.comps.slice(0, 200), { sold: false, limit: 60 }), item.model);
  // append: a broader follow-up search adds to the first one's results, keeping only the same model.
  else if (body.append) comps = sameModel(comps, item.model);
  const saved = body.append ? repo.addComps(body.itemId, adapter.id, comps, kind) : repo.replaceComps(body.itemId, adapter.id, comps, kind);
  return NextResponse.json({ saved }, { headers: CORS });
}
