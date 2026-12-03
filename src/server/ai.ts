import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { CONDITIONS, type Identification } from "@/core/types";
import { decrypt } from "./crypto";
import { getSecret } from "./repo";

// All model calls live here. Only photos, item text and the receipt snippets
// needed for a match are ever sent (FSD privacy rules); never a whole inbox.

const MODEL = process.env.CLAUDE_MODEL || "claude-opus-5-5";

let client: Anthropic | null = null;
let clientKey: string | undefined;

/** Key saved in Settings (encrypted at rest), if any. */
export function storedClaudeKey(): string | undefined {
  const blob = getSecret("claude.api_key");
  if (!blob) return undefined;
  try {
    return decrypt(blob);
  } catch {
    return undefined;
  }
}

function anthropic(): Anthropic {
  // An empty ANTHROPIC_API_KEY= line in .env.local would otherwise shadow a saved sign-in.
  if (process.env.ANTHROPIC_API_KEY === "") delete process.env.ANTHROPIC_API_KEY;
  // ANTHROPIC_API_KEY in the environment wins; else the key saved in Settings;
  // else the zero-arg constructor's own lookup (e.g. an `ant auth login` profile).
  const key = process.env.ANTHROPIC_API_KEY || storedClaudeKey();
  if (!client || key !== clientKey) {
    client = key ? new Anthropic({ apiKey: key }) : new Anthropic();
    clientKey = key;
  }
  return client;
}

/** Cheap check that a key works (lists models; no tokens spent). */
export async function checkClaudeKey(key: string): Promise<string | null> {
  try {
    await new Anthropic({ apiKey: key, maxRetries: 0 }).models.list({ limit: 1 });
    return null;
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError) return "That key was rejected by the Claude API.";
    if (e instanceof Anthropic.APIConnectionError) return "Could not reach the Claude API to check the key.";
    if (e instanceof Anthropic.APIError) return `Claude API error ${e.status}: ${e.message}`;
    return e instanceof Error ? e.message : "Could not check the key.";
  }
}

export class AiError extends Error {}

async function structured<T extends z.ZodType>(opts: {
  schema: T;
  system: string;
  content: Anthropic.Beta.BetaContentBlockParam[];
  effort: "low" | "medium" | "high";
  maxTokens?: number;
}): Promise<z.infer<T>> {
  let res;
  try {
    res = await anthropic().beta.messages.parse({
      model: MODEL,
      max_tokens: opts.maxTokens ?? 16000,
      // Server-side fallback: if a safety classifier declines, the API retries on a fallback model.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: opts.effort, format: betaZodOutputFormat(opts.schema) },
      system: opts.system,
      messages: [{ role: "user", content: opts.content }],
    });
  } catch (e) {
    if (e instanceof Anthropic.AuthenticationError)
      throw new AiError("The Claude API key is missing or invalid. Check it in Settings.");
    if (e instanceof Anthropic.RateLimitError) throw new AiError("Claude API rate limit hit; try again in a minute.");
    if (e instanceof Anthropic.APIConnectionError) throw new AiError("Could not reach the Claude API.");
    if (e instanceof Anthropic.APIError) throw new AiError(`Claude API error ${e.status}: ${e.message}`);
    if (e instanceof Error && /authentication method/i.test(e.message))
      throw new AiError("No Claude API key yet. Add it in Settings.");
    throw e;
  }
  if (res.stop_reason === "refusal") throw new AiError("The model declined this request.");
  if (res.stop_reason === "max_tokens") throw new AiError("The model's answer was cut off; try again.");
  if (!res.parsed_output) throw new AiError("The model returned an answer that did not match the expected format.");
  return res.parsed_output as z.infer<T>;
}

// ---------- F2: identification ----------

const IdentifySchema = z.object({
  brand: z.string().describe("Manufacturer brand, empty string if unknown"),
  model: z.string().describe("Model name/number only, as a seller would write it (e.g. 'WH-1000XM4', 'RT22'). No commentary, hedges or brackets; put doubts in reasoning. Model family if the exact number isn't readable; empty if unknown."),
  category: z.string().describe("Short resale category, e.g. 'Over-ear headphones', 'Stand mixer'"),
  attributes: z.array(z.object({ name: z.string(), value: z.string() })).describe("Visible key attributes: color, size, capacity, material..."),
  condition: z.enum(CONDITIONS),
  condition_notes: z.string().describe("Visible wear or defects only; empty if none visible"),
  label_text: z.string().describe("Verbatim model number / label / barcode digits read from the photos, empty if none"),
  search_queries: z.array(z.string()).describe("2 or 3 short queries (2 to 5 words) a buyer would type on eBay to find this item sold, most specific first, the last one broad (brand + item type). No hedging words, brackets or condition words."),
  release_year: z.number().nullable().describe("Approximate year this exact model first went on sale; null if you are not reasonably sure"),
  confidence: z.number().describe("0 to 1: how sure you are about brand AND exact model together"),
  reasoning: z.string().describe("One sentence: what evidence identified the model"),
});

export async function identifyItem(photosB64: string[], notes: string): Promise<Identification & { reasoning: string }> {
  const content: Anthropic.Beta.BetaContentBlockParam[] = photosB64.map((data) => ({
    type: "image" as const,
    source: { type: "base64" as const, media_type: "image/jpeg" as const, data },
  }));
  content.push({
    type: "text",
    text:
      `Identify this item for a resale listing. ${photosB64.length} photo(s) of the same physical item.` +
      (notes ? `\nSeller's note: ${notes}` : "") +
      `\n\nRules: read any visible label, model number or barcode and prefer it over visual guesses. ` +
      `Do not guess a precise model number you cannot see or are not confident about: give the model family and lower the confidence. ` +
      `Condition is only what is visible (new = sealed/unused).`,
  });
  const r = await structured({
    schema: IdentifySchema,
    system: "You identify second-hand items from photos for their owner, accurately and conservatively.",
    content,
    effort: "medium",
  });
  return {
    brand: r.brand.trim(),
    model: r.model.trim(),
    category: r.category.trim(),
    attributes: Object.fromEntries(r.attributes.filter((a) => a.name && a.value).map((a) => [a.name, a.value])),
    condition: r.condition,
    conditionNotes: r.condition_notes.trim(),
    labelText: r.label_text.trim(),
    confidence: Math.max(0, Math.min(1, r.confidence)),
    releaseYear: r.release_year && r.release_year > 1950 && r.release_year <= new Date().getFullYear() ? Math.round(r.release_year) : null,
    searchQueries: r.search_queries.map((q) => q.trim()).filter(Boolean).slice(0, 3),
    reasoning: r.reasoning,
  };
}

// ---------- F3: reading receipt emails ----------

const ReceiptSchema = z.object({
  emails: z.array(
    z.object({
      index: z.number().describe("Index of the email in the input list"),
      is_purchase_of_item: z.number().describe("0 to 1: likelihood this email confirms buying THIS item (not a different model, accessory, return or marketing)"),
      product_name: z.string().nullable(),
      retailer: z.string().nullable(),
      order_date: z.string().nullable().describe("YYYY-MM-DD"),
      price_paid: z.number().nullable().describe("Price of this item line in USD before tax, not the order total if other items are present"),
      tax: z.number().nullable(),
      order_number: z.string().nullable(),
      serial: z.string().nullable(),
      warranty_end: z.string().nullable().describe("YYYY-MM-DD if stated"),
    }),
  ),
});

export interface ReceiptInput {
  subject: string;
  from: string;
  date: string;
  excerpt: string; // already trimmed to the relevant part
}

export type ReceiptReading = z.infer<typeof ReceiptSchema>["emails"][number];

export async function readReceipts(item: { brand?: string; model?: string; category?: string }, emails: ReceiptInput[]): Promise<ReceiptReading[]> {
  if (emails.length === 0) return [];
  const list = emails
    .map((e, i) => `<email index="${i}">\nFrom: ${e.from}\nDate: ${e.date}\nSubject: ${e.subject}\n${e.excerpt}\n</email>`)
    .join("\n\n");
  const r = await structured({
    schema: ReceiptSchema,
    system: "You extract purchase facts from order emails. Only report what the email states; use null for anything absent.",
    content: [
      {
        type: "text",
        text:
          `Item being sold: brand "${item.brand ?? ""}", model "${item.model ?? ""}", category "${item.category ?? ""}".\n` +
          `For each email below, judge whether it is the order/receipt for this item and extract the facts.\n\n${list}`,
      },
    ],
    effort: "low",
  });
  return r.emails;
}

// ---------- F5: listing draft ----------

const DraftSchema = z.object({
  title: z.string().describe("Listing title, max 80 characters, brand and model first, no emojis or ALL CAPS"),
  description: z.string().describe("Plain-text description, 3 short paragraphs or fewer"),
});

export async function draftListing(facts: Record<string, unknown>): Promise<{ title: string; description: string }> {
  return structured({
    schema: DraftSchema,
    system:
      "You write honest, plain second-hand listings for a private seller. " +
      "Use ONLY the facts provided. Never invent specs, included accessories, defects, usage history, or reasons for selling. " +
      "If a fact is missing, leave it out. Do not mention shipping, pickup or payment terms; each marketplace adds its own delivery and payment terms separately.",
    content: [{ type: "text", text: `Facts (JSON):\n${JSON.stringify(facts, null, 2)}\n\nWrite the title and description.` }],
    effort: "medium",
  });
}

// ---------- F7: marketplace-required item specifics ----------

const SpecificsSchema = z.object({
  values: z.array(
    z.object({
      name: z.string().describe("The field name, exactly as given"),
      value: z.string().describe("One of the listed options, copied exactly, when one fits; otherwise a short value; empty string if unsure"),
    }),
  ),
});

/**
 * Picks values for marketplace fields the listing form requires but the draft
 * doesn't cover (e.g. a lens "Focus Type"). Uses the item's facts and general
 * product knowledge about this exact model; empty when it can't tell.
 */
export async function chooseSpecifics(
  facts: Record<string, unknown>,
  fields: { name: string; options: string[] }[],
): Promise<Record<string, string>> {
  const out = await structured({
    schema: SpecificsSchema,
    system:
      "You fill required item-specific fields on a marketplace listing form for a private seller. " +
      "Use the item's facts and well-known specifications of this exact product model. " +
      "Prefer one of the listed options, copied exactly. If none fits but the answer is a plain fact about the model, give a short value. " +
      "Never guess about this particular unit's condition, accessories or history. If you are not reasonably sure, return an empty string.",
    content: [{ type: "text", text: `Item facts (JSON):\n${JSON.stringify(facts, null, 2)}\n\nFields to fill (JSON):\n${JSON.stringify(fields, null, 2)}` }],
    effort: "low",
    maxTokens: 4000,
  });
  const wanted = new Set(fields.map((f) => f.name));
  return Object.fromEntries(out.values.filter((v) => wanted.has(v.name) && v.value.trim()).map((v) => [v.name, v.value.trim()]));
}
