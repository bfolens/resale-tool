// Text similarity between an identified item and a purchase email, used to rank
// Gmail matches (F3.4) before and after the model reads them.

const STOP = new Set([
  "the", "and", "for", "with", "your", "order", "you", "our", "has", "been", "of", "a", "an", "to", "in", "on",
  "new", "item", "items", "pack", "size", "color", "black", "white",
]);

export function tokens(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((t) => t.length > 1 && !STOP.has(t));
}

/** Model numbers ("WH-1000XM4" -> "wh1000xm4") compared without punctuation. */
export function compact(s: string): string {
  return s.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export interface MatchTarget {
  brand?: string;
  model?: string;
  category?: string;
  labelText?: string;
}

/** 0..1: model-number hit dominates, then brand, then token overlap. */
export function textMatchScore(target: MatchTarget, text: string): number {
  const hay = text.toLowerCase();
  const hayCompact = compact(text);
  let score = 0;

  const model = target.model?.trim();
  if (model) {
    const mc = compact(model);
    if (mc.length >= 3 && hayCompact.includes(mc)) score += 0.55;
    else {
      const mt = tokens(model);
      const hits = mt.filter((t) => hay.includes(t)).length;
      if (mt.length) score += 0.35 * (hits / mt.length);
    }
  }
  const brand = target.brand?.trim();
  if (brand && hay.includes(brand.toLowerCase())) score += 0.25;

  const cat = tokens(target.category ?? "");
  if (cat.length) score += 0.1 * (cat.filter((t) => hay.includes(t)).length / cat.length);

  const label = compact(target.labelText ?? "");
  if (label.length >= 5 && hayCompact.includes(label)) score += 0.1;

  return Math.min(1, score);
}

/** Gmail search queries, most specific first (F3.2). */
export function gmailQueries(target: MatchTarget): string[] {
  const receipt = "(order OR receipt OR purchase OR confirmation OR invoice OR shipped)";
  const q: string[] = [];
  const brand = target.brand?.trim();
  const model = target.model?.trim();
  if (brand && model) q.push(`"${brand}" "${model}" ${receipt}`);
  if (model) q.push(`"${model}" ${receipt}`);
  if (brand && target.category) q.push(`"${brand}" ${tokens(target.category).slice(0, 2).join(" ")} ${receipt}`);
  if (brand && !target.category) q.push(`"${brand}" ${receipt}`);
  return Array.from(new Set(q));
}
