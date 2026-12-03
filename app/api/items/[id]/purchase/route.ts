import { route, type Ctx } from "@/server/http";
import * as repo from "@/server/repo";
import { BadRequest, itemView, mustItem } from "@/server/service";

/**
 * Body: { messageId } to confirm a candidate, { notFound: true } (F3.5),
 * or { manual: { retailer, orderDate, pricePaid, ... } }.
 */
export const PUT = route(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  mustItem(id);
  const body = await req.json();
  const empty = { retailer: null, orderDate: null, pricePaid: null, tax: null, orderNumber: null, serial: null, warrantyEnd: null, evidenceLink: null };
  if (body.notFound) {
    repo.savePurchase({ itemId: id, source: "unknown", ...empty });
  } else if (body.messageId) {
    const c = (repo.getPurchaseCandidates(id) ?? []).find((x) => x.messageId === body.messageId);
    if (!c) throw new BadRequest("That match is no longer in the list; search again.");
    repo.savePurchase({
      itemId: id, source: c.source, retailer: c.retailer, orderDate: c.orderDate, pricePaid: c.pricePaid, tax: c.tax,
      orderNumber: c.orderNumber, serial: c.serial, warrantyEnd: c.warrantyEnd, evidenceLink: c.evidenceLink,
    });
  } else if (body.manual) {
    const m = body.manual;
    const num = (v: unknown) => (v === "" || v === null || v === undefined ? null : Number(v));
    repo.savePurchase({
      itemId: id, source: "manual", ...empty,
      retailer: m.retailer || null, orderDate: m.orderDate || null, pricePaid: num(m.pricePaid), tax: num(m.tax), orderNumber: m.orderNumber || null,
    });
  } else throw new BadRequest("Nothing to save.");
  return itemView(id);
});
