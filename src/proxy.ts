import { NextResponse, type NextRequest } from "next/server";
import { authToken } from "@/lib/auth";

/** When APP_PASSCODE is set, every page and API requires the auth cookie. */
export async function proxy(req: NextRequest) {
  const pass = process.env.APP_PASSCODE;
  if (!pass) return NextResponse.next();
  const p = req.nextUrl.pathname;
  if (p === "/login" || p === "/api/login" || p.startsWith("/_next") || p === "/manifest.webmanifest" || p.startsWith("/icon") || p === "/sw.js") return NextResponse.next();
  if (req.cookies.get("ml_auth")?.value === (await authToken(pass))) return NextResponse.next();
  if (p.startsWith("/api/")) return NextResponse.json({ error: "로그인이 필요합니다." }, { status: 401 });
  return NextResponse.redirect(new URL("/login", req.url));
}
export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
