import { handle } from "@/lib/api";
import { itemsOfKind } from "@/lib/materials";
import { savedCorrections } from "@/lib/conversation";
import { all, USER_ID, parseJSON } from "@/lib/db";

export const dynamic = "force-dynamic";
/** Listening material comes from real uploaded materials and past conversation corrections. */
export const GET = handle((req: Request) => {
  const u = new URL(req.url);
  const mats = u.searchParams.getAll("material").filter(Boolean);
  const conv = u.searchParams.get("conversation") || undefined;
  const sentences = itemsOfKind(["sentence"], mats.length ? mats : undefined).slice(0, 120).map((i) => ({ id: i.id, material_id: i.material_id, ...(i.data as object), origin: i.origin }));
  const listening = itemsOfKind(["listening"], mats.length ? mats : undefined).map((i) => ({ id: i.id, material_id: i.material_id, ...(i.data as object), origin: i.origin }));
  const dialogues = itemsOfKind(["dialogue"], mats.length ? mats : undefined).map((i) => ({ id: i.id, material_id: i.material_id, ...(i.data as object), origin: i.origin }));
  const corrections = savedCorrections({ conversationId: conv, limit: 60 }).map((c) => ({ id: c.id, zh: c.natural || c.corrected, pinyin: c.pinyin, ko: c.ko }));
  const vocabWords = all<{ hanzi: string }>("SELECT hanzi FROM vocab WHERE user_id=? AND length(hanzi)>=2", USER_ID).map((r) => r.hanzi);
  // Adaptive speed: based on accuracy logged in the last 10 listening activities.
  const recent = all<{ meta: string }>("SELECT meta FROM activities WHERE user_id=? AND type='listening' ORDER BY created_at DESC LIMIT 10", USER_ID)
    .map((r) => parseJSON(r.meta, {} as { accuracy?: number; rate?: number }))
    .filter((m) => typeof m.accuracy === "number");
  const avg = recent.length ? recent.reduce((s, m) => s + (m.accuracy || 0), 0) / recent.length : null;
  const lastRate = recent[0]?.rate ?? 0.9;
  const suggestedRate = avg === null ? 0.9 : avg > 0.85 ? Math.min(1.25, lastRate + 0.1) : avg < 0.6 ? Math.max(0.7, lastRate - 0.1) : lastRate;
  const materials = all("SELECT id, title FROM materials WHERE user_id=? AND status IN ('analyzed','learning','done') ORDER BY created_at DESC", USER_ID);
  return { sentences, listening, dialogues, corrections, vocabWords, adaptive: { avgAccuracy: avg, suggestedRate: Math.round(suggestedRate * 100) / 100, samples: recent.length }, materials };
});
