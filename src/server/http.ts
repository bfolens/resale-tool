import { NextResponse } from "next/server";
import { AiError } from "./ai";
import { BadRequest, NotFound } from "./service";

export type Ctx<P extends Record<string, string> = { id: string }> = { params: Promise<P> };

/** Wraps a route handler: JSON out, typed errors to status codes. */
export function route<A extends unknown[]>(fn: (...args: A) => Promise<unknown> | unknown) {
  return async (...args: A) => {
    try {
      const out = await fn(...args);
      if (out instanceof Response) return out;
      return NextResponse.json(out ?? { ok: true });
    } catch (e) {
      if (e instanceof NotFound) return NextResponse.json({ error: e.message }, { status: 404 });
      if (e instanceof BadRequest) return NextResponse.json({ error: e.message }, { status: 400 });
      if (e instanceof AiError) return NextResponse.json({ error: e.message }, { status: 502 });
      console.error(e);
      return NextResponse.json({ error: e instanceof Error ? e.message : "Unexpected error" }, { status: 500 });
    }
  };
}

export function origin(req: Request): string {
  const u = new URL(req.url);
  return `${u.protocol}//${u.host}`;
}
