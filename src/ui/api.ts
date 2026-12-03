"use client";

export async function api<T = any>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(path, {
    ...rest,
    headers: json !== undefined ? { "Content-Type": "application/json", ...(rest.headers ?? {}) } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Request failed (${res.status})`);
  return body as T;
}

export const money = (n: number | null | undefined) =>
  n === null || n === undefined ? "–" : `$${n.toLocaleString(undefined, { maximumFractionDigits: 2 })}`;

export const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  identified: "Identified",
  priced: "Priced",
  ready_for_review: "Ready for review",
  approved: "Approved",
  listed: "Listed",
  sold: "Sold",
  archived: "Archived",
};
