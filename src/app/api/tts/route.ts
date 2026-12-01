import fs from "node:fs";
import { handle } from "@/lib/api";
import { synthesize, pickVoice, type Lang } from "@/lib/providers/speech";
import { rateLimit } from "@/lib/usage";

export const dynamic = "force-dynamic";
/** Single-utterance native audio (cached). Clients fall back to the browser voice on 503. */
export const GET = handle(async (req: Request) => {
  const u = new URL(req.url);
  const text = (u.searchParams.get("text") || "").slice(0, 600);
  const lang = (u.searchParams.get("lang") || "zh") as Lang;
  const rate = Math.min(1.5, Math.max(0.5, Number(u.searchParams.get("rate") || 1)));
  const speaker = u.searchParams.get("speaker");
  const voice = u.searchParams.get("voice") || (speaker !== null && speaker !== "" ? pickVoice(lang, Number(speaker) || 0) : undefined);
  if (!text.trim()) throw Object.assign(new Error("text가 필요합니다."), { status: 400 });
  rateLimit("tts-clip", 120);
  const { wav } = await synthesize(text, lang, rate, voice);
  return new Response(new Uint8Array(fs.readFileSync(wav)), { headers: { "Content-Type": "audio/wav", "Cache-Control": "private, max-age=31536000, immutable" } });
});
