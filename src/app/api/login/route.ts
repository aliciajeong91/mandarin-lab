import { handle, body } from "@/lib/api";
import { authToken } from "@/lib/auth";
import { NextResponse } from "next/server";
export const dynamic = "force-dynamic";
export const POST = handle(async (req: Request) => {
  const b = await body<{ passcode: string }>(req);
  const expected = process.env.APP_PASSCODE;
  if (!expected) return { ok: true };
  if (b.passcode !== expected) throw Object.assign(new Error("암호가 올바르지 않습니다."), { status: 401 });
  const res = NextResponse.json({ ok: true });
  res.cookies.set("ml_auth", await authToken(expected), { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 60 * 60 * 24 * 180, path: "/" });
  return res;
});
