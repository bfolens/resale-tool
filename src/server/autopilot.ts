import type { AutopilotState } from "@/core/types";
import { findPurchases, gmailAccount, gmailConfigured } from "./gmail";
import * as repo from "./repo";
import { applySuggestedPrice, generateDraft, LOW_CONFIDENCE, mustItem, pricingFor, runIdentify } from "./service";

// The automatic proposal: photos in, filled-in listing out, for the user to review.
// Runs in two halves because comps come from the user's browser (the extension):
//   start:  identify from photos, then look for the purchase in Gmail
//   (the page asks the extension to read eBay sold listings in a background tab)
//   finish: price from those comps, then write the draft
// Nothing the user typed is overwritten, and nothing is approved or posted.

/** A Gmail match this strong (and with a price) is taken without asking; it stays editable. */
export const AUTO_PURCHASE_SCORE = 0.75;

function setState(id: string, stage: AutopilotState["stage"], notes: string[]) {
  repo.updateItem(id, { autopilot: { stage, notes, at: new Date().toISOString() } });
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function proposeStart(id: string, origin: string) {
  mustItem(id);
  const notes: string[] = [];
  setState(id, "identifying", notes);
  try {
    const r = await runIdentify(id);
    const it = r.item;
    notes.push(
      `Identified as ${[it.brand, it.model].filter(Boolean).join(" ") || it.category || "an item"} (${Math.round((it.confidence ?? 0) * 100)}% sure).` +
        (r.needsConfirmation ? " Check the brand and model." : ""),
    );
  } catch (e) {
    notes.push(`Could not identify the item: ${msg(e)}`);
    setState(id, "failed", notes);
    repo.audit(id, "proposal.failed", { stage: "identify" });
    return;
  }

  setState(id, "purchase", notes);
  const item = mustItem(id);
  if (repo.getPurchase(id)) {
    notes.push("Purchase already recorded.");
  } else if (!gmailConfigured() || !gmailAccount()) {
    notes.push("Gmail isn't connected, so I skipped the purchase lookup.");
  } else {
    try {
      const cands = await findPurchases(origin, item);
      repo.setPurchaseCandidates(id, cands);
      const top = cands[0];
      if (top && top.score >= AUTO_PURCHASE_SCORE && top.pricePaid !== null) {
        repo.savePurchase({
          itemId: id, source: top.source, retailer: top.retailer, orderDate: top.orderDate, pricePaid: top.pricePaid, tax: top.tax,
          orderNumber: top.orderNumber, serial: top.serial, warrantyEnd: top.warrantyEnd, evidenceLink: top.evidenceLink,
        });
        notes.push(`Found your order: paid $${top.pricePaid}${top.retailer ? ` at ${top.retailer}` : ""}${top.orderDate ? ` on ${top.orderDate}` : ""}.`);
      } else if (top) {
        notes.push(`${cands.length} possible order email(s) found, none certain. Pick one under Purchase if it's right.`);
      } else {
        notes.push("No order email found.");
      }
    } catch (e) {
      notes.push(`Gmail search failed: ${msg(e)}`);
    }
  }
  setState(id, "comps", notes);
  repo.audit(id, "proposal.started", { confidence: item.confidence, lowConfidence: (item.confidence ?? 0) < LOW_CONFIDENCE });
}

/** compsNote: what the extension reported (how many sales it read, or why it couldn't). */
export async function proposeFinish(id: string, compsNote?: string) {
  const before = mustItem(id);
  // Keep the identify and purchase notes from the start; replace earlier pricing notes.
  const notes = [...(before.autopilot?.notes ?? []).slice(0, 2)];
  if (compsNote) notes.push(compsNote);

  setState(id, "pricing", notes);
  const s = pricingFor(before);
  if (before.userEdited.includes("price") && before.price) {
    notes.push(`Kept your price of $${before.price}. For reference:`, ...s.reasons);
  } else if (s.price !== null) {
    applySuggestedPrice(id);
    notes.push(...s.reasons);
  } else {
    notes.push(...s.reasons, "Type a price under Price.");
  }

  setState(id, "drafting", notes);
  const item = mustItem(id);
  if (item.master && !item.master.generated) {
    notes.push("Kept your edited title and description.");
  } else {
    try {
      await generateDraft(id);
      notes.push("Wrote the title and description from the confirmed facts.");
    } catch (e) {
      notes.push(`Could not write the draft: ${msg(e)}`);
      setState(id, "failed", notes);
      return;
    }
  }
  setState(id, "done", notes);
  repo.audit(id, "proposal.done");
}
