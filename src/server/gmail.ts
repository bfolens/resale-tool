import { google, type gmail_v1 } from "googleapis";
import { gmailQueries, textMatchScore, type MatchTarget } from "@/core/matching";
import type { PurchaseCandidate } from "@/core/types";
import { decrypt, encrypt } from "./crypto";
import { readReceipts, type ReceiptInput } from "./ai";
import { getSecret, setSecret } from "./repo";

// F3.1: read-only scope, nothing else. The app never sends, deletes or labels mail.
const SCOPES = ["https://www.googleapis.com/auth/gmail.readonly"];

export function gmailConfigured(): boolean {
  return !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

function oauth(origin: string) {
  return new google.auth.OAuth2(process.env.GOOGLE_CLIENT_ID, process.env.GOOGLE_CLIENT_SECRET, `${origin}/api/gmail/callback`);
}

export function authUrl(origin: string, state: string): string {
  return oauth(origin).generateAuthUrl({ access_type: "offline", prompt: "consent", scope: SCOPES, state });
}

export async function handleCallback(origin: string, code: string) {
  const client = oauth(origin);
  const { tokens } = await client.getToken(code);
  if (!tokens.refresh_token) throw new Error("Google did not return a refresh token. Remove the app's access in your Google account and connect again.");
  client.setCredentials(tokens);
  const profile = await google.gmail({ version: "v1", auth: client }).users.getProfile({ userId: "me" });
  setSecret("gmail.refresh_token", encrypt(tokens.refresh_token));
  setSecret("gmail.email", profile.data.emailAddress ?? "");
}

export function gmailAccount(): string | null {
  return getSecret("gmail.refresh_token") ? getSecret("gmail.email") || "connected" : null;
}

export function disconnectGmail() {
  setSecret("gmail.refresh_token", null);
  setSecret("gmail.email", null);
}

function gmailClient(origin: string): gmail_v1.Gmail {
  const blob = getSecret("gmail.refresh_token");
  if (!blob) throw new Error("Gmail is not connected. Connect it in Settings.");
  const client = oauth(origin);
  client.setCredentials({ refresh_token: decrypt(blob) });
  return google.gmail({ version: "v1", auth: client });
}

// ---------- message text ----------

function b64url(s: string): string {
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(style|script)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, "\n")
    .replace(/<\/td>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#36;|&dollar;/g, "$")
    .replace(/&[a-z]+;|&#\d+;/g, " ")
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n+/g, "\n")
    .trim();
}

function bodyText(part: gmail_v1.Schema$MessagePart | undefined): string {
  if (!part) return "";
  const plain: string[] = [];
  const html: string[] = [];
  const walk = (p: gmail_v1.Schema$MessagePart) => {
    if (p.body?.data) {
      if (p.mimeType === "text/plain") plain.push(b64url(p.body.data));
      else if (p.mimeType === "text/html") html.push(b64url(p.body.data));
    }
    p.parts?.forEach(walk);
  };
  walk(part);
  return plain.length ? plain.join("\n") : htmlToText(html.join("\n"));
}

/**
 * Keeps only the parts of a receipt near the item's brand/model (plus the
 * header area with order number and date), so the model never sees the
 * whole email.
 */
export function excerptAround(text: string, target: MatchTarget, max = 2500): string {
  const head = text.slice(0, 700);
  const needles = [target.model, target.brand].filter((s): s is string => !!s && s.length > 1).map((s) => s.toLowerCase());
  const lower = text.toLowerCase();
  const windows: string[] = [];
  for (const n of needles) {
    let i = lower.indexOf(n);
    let hits = 0;
    while (i !== -1 && hits < 2) {
      windows.push(text.slice(Math.max(0, i - 300), i + 600));
      i = lower.indexOf(n, i + n.length + 600);
      hits++;
    }
    if (windows.length) break;
  }
  const out = [head, ...windows].join("\n…\n");
  return out.slice(0, max);
}

function header(m: gmail_v1.Schema$Message, name: string): string {
  return m.payload?.headers?.find((h) => h.name?.toLowerCase() === name.toLowerCase())?.value ?? "";
}

// ---------- search ----------

export async function findPurchases(origin: string, target: MatchTarget): Promise<PurchaseCandidate[]> {
  const gmail = gmailClient(origin);
  const ids: string[] = [];
  for (const q of gmailQueries(target)) {
    const res = await gmail.users.messages.list({ userId: "me", q, maxResults: 15 });
    for (const m of res.data.messages ?? []) if (m.id && !ids.includes(m.id)) ids.push(m.id);
    if (ids.length >= 15) break;
  }
  if (ids.length === 0) return [];

  const msgs = await Promise.all(ids.slice(0, 20).map((id) => gmail.users.messages.get({ userId: "me", id, format: "full" }).then((r) => r.data)));
  const prepared = msgs
    .map((m) => {
      const text = bodyText(m.payload);
      const subject = header(m, "Subject");
      const from = header(m, "From");
      return { m, text, subject, from, local: textMatchScore(target, `${subject}\n${text}`) };
    })
    .sort((a, b) => b.local - a.local)
    .slice(0, 8);

  const inputs: ReceiptInput[] = prepared.map((p) => ({
    subject: p.subject,
    from: p.from,
    date: new Date(Number(p.m.internalDate ?? 0)).toISOString().slice(0, 10),
    excerpt: excerptAround(p.text, target),
  }));
  const readings = await readReceipts(target, inputs);

  const cands: PurchaseCandidate[] = prepared.map((p, i) => {
    const r = readings.find((x) => x.index === i);
    const ai = r?.is_purchase_of_item ?? 0;
    const isAmazon = /amazon\./i.test(p.from);
    return {
      source: isAmazon ? "amazon" : "gmail",
      messageId: p.m.id!,
      subject: p.subject,
      from: p.from,
      snippet: p.m.snippet ?? "",
      evidenceLink: `https://mail.google.com/mail/u/0/#all/${p.m.id}`,
      productName: r?.product_name ?? null,
      retailer: r?.retailer ?? null,
      orderDate: r?.order_date ?? inputs[i].date,
      pricePaid: r?.price_paid ?? null,
      tax: r?.tax ?? null,
      orderNumber: r?.order_number ?? null,
      serial: r?.serial ?? null,
      warrantyEnd: r?.warranty_end ?? null,
      score: Math.round((0.4 * p.local + 0.6 * ai) * 100) / 100,
    };
  });
  return cands.filter((c) => c.score >= 0.2).sort((a, b) => b.score - a.score).slice(0, 3);
}
