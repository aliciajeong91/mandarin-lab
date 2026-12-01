import { handle, body } from "@/lib/api";
import { collectEntries, buildSegments, saveScript, getScript, aiDialogue, aiPodcast, defaultAudioSettings, estimateSeconds, type Format, type AudioSettings, type SourceSel, type Segment } from "@/lib/audio";
import { all, run, USER_ID } from "@/lib/db";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export const GET = handle((req: Request) => {
  const id = new URL(req.url).searchParams.get("id");
  if (id) return { script: getScript(id) };
  return { scripts: all("SELECT id,title,format,source,created_at FROM audio_scripts WHERE user_id=? ORDER BY updated_at DESC LIMIT 100", USER_ID) };
});

/** Build an editable script (preview before generating audio). */
export const POST = handle(async (req: Request) => {
  const b = await body<{ title?: string; format: Format; settings?: Partial<AudioSettings>; source: SourceSel; podcastLength?: "short" | "long"; koExplanations?: boolean }>(req);
  const settings = { ...defaultAudioSettings(), ...(b.settings || {}) };
  const entries = collectEntries(b.source || {});
  if (!entries.length) throw Object.assign(new Error("선택한 범위에 학습 항목이 없습니다. 단어·자료·교정 항목을 먼저 추가하세요."), { status: 400 });
  let segments: Segment[];
  let title = b.title || "";
  if (b.format === "dialogue") {
    const d = await aiDialogue(b.source, entries);
    title ||= d.title;
    segments = buildSegments(d.lines.map((l) => ({ zh: l.zh, ko: l.ko, speaker: l.speaker })), "dialogue", settings);
  } else if (b.format === "podcast") {
    const p = await aiPodcast(b.source, entries, b.podcastLength || "short", b.koExplanations !== false);
    title ||= p.title;
    segments = p.segments.map((s, i) => [
      { type: "speech" as const, lang: s.lang, text: s.text, rate: s.lang === "zh" ? settings.rate : 1, speaker: s.speaker, item: i },
      { type: "pause" as const, ms: 400, item: i },
    ]).flat();
  } else {
    segments = buildSegments(entries, b.format, settings);
  }
  title ||= `${new Date().toLocaleDateString("ko-KR")} ${FORMAT_KO[b.format]}`;
  const id = saveScript({ title, format: b.format, settings, segments, source: JSON.stringify(b.source) });
  return { id, title, segments, entries: entries.length, estSeconds: Math.round(estimateSeconds(segments)) };
});

/** Save user edits to the script. */
export const PUT = handle(async (req: Request) => {
  const b = await body<{ id: string; title: string; segments: Segment[] }>(req);
  const s = getScript(b.id);
  if (!s) throw Object.assign(new Error("스크립트가 없습니다."), { status: 404 });
  saveScript({ id: b.id, title: b.title || s.title, format: s.format, settings: s.settings, segments: b.segments });
  return { ok: true, estSeconds: Math.round(estimateSeconds(b.segments)) };
});

export const DELETE = handle(async (req: Request) => {
  run("DELETE FROM audio_scripts WHERE id=? AND user_id=?", (await body<{ id: string }>(req)).id, USER_ID);
  return { ok: true };
});

const FORMAT_KO: Record<Format, string> = {
  vocab_repeat: "단어 반복",
  sentence_repeat: "문장 반복",
  immersion: "중국어 몰입",
  recall: "듣고 떠올리기",
  dialogue: "대화",
  podcast: "AI 팟캐스트",
  custom: "커스텀 시퀀스",
};
