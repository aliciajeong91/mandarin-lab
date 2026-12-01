import { NextResponse } from "next/server";
import { ZodError } from "zod";

/** Wrap a route handler: consistent JSON errors with Korean messages and correct status codes. */
export function handle<A extends unknown[]>(fn: (...args: A) => Promise<unknown> | unknown) {
  return async (...args: A) => {
    try {
      const r = await fn(...args);
      if (r instanceof Response) return r;
      return NextResponse.json(r ?? { ok: true });
    } catch (e) {
      const err = e as Error & { status?: number };
      const status = e instanceof ZodError ? 400 : typeof err.status === "number" && err.status >= 400 ? err.status : 500;
      if (status >= 500) console.error("[api]", err);
      const msg = e instanceof ZodError ? "입력값이 올바르지 않습니다: " + e.issues.map((i) => i.path.join(".") + " " + i.message).join(", ") : err.message || "알 수 없는 오류";
      return NextResponse.json({ error: msg }, { status });
    }
  };
}

export async function body<T = Record<string, unknown>>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw Object.assign(new Error("요청 본문(JSON)이 올바르지 않습니다."), { status: 400 });
  }
}

export type Ctx<P extends Record<string, string> = { id: string }> = { params: Promise<P> };
