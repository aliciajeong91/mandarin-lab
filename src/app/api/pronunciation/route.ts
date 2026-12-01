import { handle } from "@/lib/api";
import { assessPronunciation } from "@/lib/providers/speech";
import { all, run, newId, now, USER_ID, parseJSON } from "@/lib/db";
import { logActivity } from "@/lib/activity";
import { rateLimit } from "@/lib/usage";
import { upsertVocab } from "@/lib/vocab";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
export const GET = handle(() => ({
  attempts: all<Record<string, unknown>>("SELECT id,text,provider,accuracy,fluency,completeness,pron_score,result,created_at FROM pronunciation_attempts WHERE user_id=? ORDER BY created_at DESC LIMIT 50", USER_ID).map((a) => {
    const r = parseJSON(a.result, {} as { words?: unknown });
    return { ...a, result: undefined, words: r.words };
  }),
}));
/** Real assessment only (Azure). Never fabricates scores; returns 503 if not configured. */
export const POST = handle(async (req: Request) => {
  rateLimit("pron", 30);
  const fd = await req.formData();
  const audio = fd.get("audio");
  const text = String(fd.get("text") || "").trim();
  const seconds = Number(fd.get("seconds") || 0);
  if (!(audio instanceof File) || !text) throw Object.assign(new Error("녹음과 기준 문장이 필요합니다."), { status: 400 });
  const r = await assessPronunciation(Buffer.from(await audio.arrayBuffer()), text);
  run(
    "INSERT INTO pronunciation_attempts (id,user_id,text,provider,result,accuracy,fluency,completeness,pron_score,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    newId("pa_"), USER_ID, text, "azure", JSON.stringify({ ...r, raw: undefined }), r.accuracy, r.fluency, r.completeness, r.pronScore, now()
  );
  logActivity("speaking", seconds, { action: "assess" });
  // Words scored < 60 become weak pronunciation review items.
  for (const w of r.words) if (w.accuracy !== null && w.accuracy < 60 && /\p{Script=Han}/u.test(w.word)) upsertVocab({ hanzi: w.word, origin: "manual", weak: 1, notes: "발음 평가에서 낮은 점수" }, undefined, "pronunciation");
  return { result: { ...r, raw: undefined } };
});
