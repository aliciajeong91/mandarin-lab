import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { all, get, run, newId, now, USER_ID, AUDIO_DIR, TTS_CACHE_DIR, parseJSON } from "./db";
import { synthesize, silenceWav, wavDuration, ffmpeg, pickVoice, type Lang } from "./providers/speech";
import { ttsProvider } from "./providers/config";
import { generateJSON, learnerContext } from "./providers/llm";
import { listVocab } from "./vocab";
import { dueQueue, weakItems } from "./review";
import { itemsOfKind, materialContext } from "./materials";
import { savedCorrections } from "./conversation";
import { toPinyin } from "./chinese";
import { getProfile } from "./profile";
import { assertWithinLimits } from "./usage";

export type Entry = { zh: string; ko: string; en?: string; pinyin?: string; example?: string; exampleKo?: string; explanation?: string; speaker?: number; label?: string };
export type Segment = { type: "speech"; lang: Lang; text: string; rate: number; speaker?: number; item: number } | { type: "pause"; ms: number; item: number };
export type Block = "zh" | "zh_word" | "zh_sentence" | "ko" | "en" | "zh_slow" | "zh_natural" | "example" | "example_ko" | "explanation" | "pause";
export type Format = "vocab_repeat" | "sentence_repeat" | "immersion" | "recall" | "dialogue" | "podcast" | "custom";
export type AudioSettings = {
  rate: number;
  repeat: number; // repeat whole sequence per item
  pauseMs: number;
  recallPauseMs: number;
  shuffle: boolean;
  targetMinutes: number | null;
  chineseOnly: boolean;
  blocks?: Block[]; // custom sequence
};

export const PRESET_BLOCKS: Record<Exclude<Format, "dialogue" | "podcast" | "custom">, Block[]> = {
  vocab_repeat: ["zh", "ko", "zh", "zh", "pause"],
  sentence_repeat: ["zh", "ko", "zh_slow", "zh_natural", "pause"],
  immersion: ["zh", "pause", "zh"],
  recall: ["ko", "pause", "zh", "zh"],
};

export type SourceSel = {
  vocabIds?: string[];
  collectionId?: string;
  materialIds?: string[];
  conversationId?: string;
  include?: ("due" | "weak" | "recent" | "corrections" | "grammar" | "sentences" | "dialogues")[];
  customText?: string;
  limit?: number;
};

/** Gather learning entries from the selected sources (deduplicated by Chinese text). */
export function collectEntries(sel: SourceSel): Entry[] {
  const out: Entry[] = [];
  const add = (e: Entry) => {
    if (e.zh && !out.some((x) => x.zh === e.zh)) out.push(e);
  };
  if (sel.vocabIds?.length) for (const v of listVocab().filter((v) => sel.vocabIds!.includes(v.id))) add(vocabEntry(v));
  if (sel.collectionId) for (const v of listVocab({ collectionId: sel.collectionId })) add(vocabEntry(v));
  const inc = new Set(sel.include || []);
  if (inc.has("weak")) for (const w of weakItems(40)) add({ zh: w.zh, ko: w.ko || "", pinyin: w.pinyin || undefined });
  if (inc.has("due")) for (const c of dueQueue({ limit: 60, newLimit: 10 })) add({ zh: c.front.zh, ko: c.front.ko, pinyin: c.front.pinyin, example: c.front.example || undefined, exampleKo: c.front.example_ko || undefined });
  if (inc.has("recent")) for (const v of listVocab({ limit: 30 })) add(vocabEntry(v));
  if (inc.has("corrections") || sel.conversationId)
    for (const c of savedCorrections({ conversationId: sel.conversationId, limit: 60 }))
      add({ zh: String(c.natural || c.corrected), ko: String(c.ko || ""), pinyin: String(c.pinyin || ""), explanation: String(c.explanation_ko || ""), example: (c.example as string) || undefined });
  if (sel.materialIds?.length) {
    for (const it of itemsOfKind(["vocab", "phrase"], sel.materialIds)) {
      const d = it.data as Record<string, string>;
      add({ zh: d.hanzi || d.zh, ko: d.ko || "", pinyin: d.pinyin, example: d.example, exampleKo: d.example_ko, explanation: d.note_ko });
    }
    if (inc.has("sentences") || !inc.size)
      for (const it of itemsOfKind(["sentence", "listening"], sel.materialIds)) {
        const d = it.data as Record<string, string>;
        add({ zh: d.zh, ko: d.ko || "" });
      }
    if (inc.has("grammar"))
      for (const it of itemsOfKind(["grammar"], sel.materialIds))
        for (const e of ((it.data as { examples?: { zh: string; ko: string }[] }).examples || [])) add({ zh: e.zh, ko: e.ko });
  }
  if (sel.customText)
    for (const line of sel.customText.split("\n")) {
      const [zh, ko, en] = line.split(/\s*[|\t]\s*/);
      if (zh?.trim()) add({ zh: zh.trim(), ko: (ko || "").trim(), en: en?.trim() });
    }
  return out.slice(0, sel.limit ?? 200);
}

function vocabEntry(v: { hanzi: string; ko: string; en: string; pinyin: string; example: string | null; example_ko: string | null; notes: string | null }): Entry {
  return { zh: v.hanzi, ko: v.ko, en: v.en, pinyin: v.pinyin, example: v.example || undefined, exampleKo: v.example_ko || undefined, explanation: v.notes || undefined };
}

/** Rough spoken duration estimate used to fit a target session length (Chinese ≈4 char/s, Korean ≈6 char/s at 1x). */
export function estimateSeconds(segs: Segment[]) {
  return segs.reduce((s, g) => s + (g.type === "pause" ? g.ms / 1000 : (g.text.length / (g.lang === "zh" ? 4 : g.lang === "ko" ? 6 : 12)) / g.rate + 0.4), 0);
}

export function buildSegments(entries: Entry[], format: Format, s: AudioSettings): Segment[] {
  let list = [...entries];
  if (s.shuffle) list = list.sort(() => Math.random() - 0.5);
  const blocks = format === "custom" ? s.blocks || PRESET_BLOCKS.sentence_repeat : PRESET_BLOCKS[format as keyof typeof PRESET_BLOCKS];
  const segs: Segment[] = [];
  if (format === "dialogue") {
    list.forEach((e, i) => {
      segs.push({ type: "speech", lang: "zh", text: e.zh, rate: s.rate, speaker: e.speaker ?? i % 2, item: i });
      if (!s.chineseOnly && e.ko) segs.push({ type: "speech", lang: "ko", text: e.ko, rate: 1, item: i });
      segs.push({ type: "pause", ms: Math.min(s.pauseMs, 1200), item: i });
    });
    return fit(segs, s);
  }
  list.forEach((e, i) => {
    for (let r = 0; r < Math.max(1, s.repeat); r++) {
      for (const b of blocks) {
        const sp = (lang: Lang, text: string | undefined, rate = s.rate) => {
          if (!text) return;
          if (s.chineseOnly && lang !== "zh") return;
          segs.push({ type: "speech", lang, text, rate, item: i });
        };
        if (b === "zh" || b === "zh_word" || b === "zh_sentence" || b === "zh_natural") sp("zh", e.zh, b === "zh_natural" ? Math.max(1, s.rate) : s.rate);
        else if (b === "zh_slow") sp("zh", e.zh, Math.max(0.5, s.rate * 0.75));
        else if (b === "ko") sp("ko", e.ko, 1);
        else if (b === "en") sp("en", e.en, 1);
        else if (b === "example") sp("zh", e.example);
        else if (b === "example_ko") sp("ko", e.exampleKo, 1);
        else if (b === "explanation") sp("ko", e.explanation, 1);
        else if (b === "pause") segs.push({ type: "pause", ms: format === "recall" ? s.recallPauseMs : s.pauseMs, item: i });
      }
    }
  });
  return fit(segs, s);
}

function fit(segs: Segment[], s: AudioSettings) {
  if (!s.targetMinutes) return segs;
  const limit = s.targetMinutes * 60;
  const items = [...new Set(segs.map((g) => g.item))];
  let out: Segment[] = [];
  for (const it of items) {
    const chunk = segs.filter((g) => g.item === it);
    if (estimateSeconds(out) + estimateSeconds(chunk) > limit && out.length) break;
    out = out.concat(chunk);
  }
  // Loop the list to fill a long session (e.g. 60-min drive) when there are few items.
  let loops = 0;
  while (out.length && estimateSeconds(out) < limit * 0.9 && loops < 20) {
    const base = out.slice(0, segs.length);
    const off = Math.max(...out.map((g) => g.item)) + 1;
    for (const g of base) {
      if (estimateSeconds(out) > limit) break;
      out.push({ ...g, item: g.item + off });
    }
    loops++;
  }
  return out;
}

// ----------------------------- AI dialogue / podcast scripts -----------------------------

const DialogueSchema = z.object({ title: z.string(), lines: z.array(z.object({ speaker: z.number().int(), zh: z.string(), ko: z.string() })) });
const PodcastSchema = z.object({ title: z.string(), segments: z.array(z.object({ speaker: z.number().int(), lang: z.enum(["zh", "ko"]), text: z.string() })) });

export async function aiDialogue(sel: SourceSel, entries: Entry[]) {
  const ctx = materialContext(sel.materialIds || [], 4000).text;
  return generateJSON({
    operation: "audio_dialogue",
    system: `You write natural Mandarin dialogues for listening practice.\n${learnerContext()}`,
    prompt: `Write one realistic two-person workplace dialogue (12–20 short lines, speaker 0 and 1) using these expressions naturally: ${entries.slice(0, 25).map((e) => e.zh).join("、")}.
Include natural pauses/fillers (嗯、那个、对对对) like real speech. Provide Korean translation per line.${ctx ? `\nGround it in this material:\n<material>${ctx}</material>` : ""}`,
    schema: DialogueSchema,
    effort: "low",
  });
}

export async function aiPodcast(sel: SourceSel, entries: Entry[], length: "short" | "long", koExplanations: boolean) {
  const ctx = materialContext(sel.materialIds || [], 6000).text;
  return generateJSON({
    operation: "audio_podcast",
    system: `You write focused audio lessons (podcasts) for one learner.\n${learnerContext()}`,
    prompt: `Write a two-host podcast lesson (${length === "short" ? "about 4–6 minutes, 25–40 segments" : "about 12–15 minutes, 70–100 segments"}).
Host 0 is a Mandarin teacher, host 1 is a colleague who uses the expressions in professional examples.
Focus ONLY on the selected material/expressions — no unrelated generic content. Break down vocabulary, give professional examples, and repeat key expressions.
${koExplanations ? "Use short Korean explanations (lang 'ko') between Chinese segments." : "Explain in simple Mandarin only (all lang 'zh')."}
Key expressions: ${entries.slice(0, 30).map((e) => `${e.zh}(${e.ko})`).join("、")}
${ctx ? `<material>${ctx}</material>` : ""}`,
    schema: PodcastSchema,
    effort: "medium",
  });
}

// ----------------------------- Scripts & generation -----------------------------

export function saveScript(o: { id?: string; title: string; format: Format; settings: AudioSettings; segments: Segment[]; source?: string }) {
  const id = o.id || newId("as_");
  run(
    `INSERT INTO audio_scripts (id,user_id,title,format,settings,segments,source,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)
     ON CONFLICT(id) DO UPDATE SET title=excluded.title, settings=excluded.settings, segments=excluded.segments, updated_at=excluded.updated_at`,
    id, USER_ID, o.title, o.format, JSON.stringify(o.settings), JSON.stringify(o.segments), o.source || null, now(), now()
  );
  return id;
}

export function getScript(id: string) {
  const r = get<Record<string, unknown>>("SELECT * FROM audio_scripts WHERE id=? AND user_id=?", id, USER_ID);
  if (!r) return null;
  return { ...r, settings: parseJSON(r.settings, {} as AudioSettings), segments: parseJSON(r.segments, [] as Segment[]) } as {
    id: string; title: string; format: Format; settings: AudioSettings; segments: Segment[]; source: string | null; created_at: string;
  };
}

/**
 * Render a script into ONE continuous MP3 (best for Bluetooth / lock-screen / background playback),
 * synthesizing each unique utterance once (cached) and stitching with ffmpeg. Item cue points enable prev/next.
 */
export async function renderScript(scriptId: string, kind: "studio" | "driving" | "podcast" = "studio") {
  const sc = getScript(scriptId);
  if (!sc) throw Object.assign(new Error("스크립트를 찾을 수 없습니다."), { status: 404 });
  if (!ttsProvider()) throw Object.assign(new Error("음성 합성(TTS) 제공자가 설정되지 않아 MP3를 만들 수 없습니다. 미리듣기는 브라우저 음성으로 가능합니다."), { status: 503 });
  const speechChars = sc.segments.reduce((n, g) => n + (g.type === "speech" ? g.text.length : 0), 0);
  assertWithinLimits("tts", 0);
  const wavs: string[] = [];
  const cues: { t: number; label: string }[] = [];
  let t = 0, lastItem = -1, synthChars = 0, hits = 0;
  for (const g of sc.segments) {
    if (g.item !== lastItem) {
      const first = sc.segments.find((x) => x.item === g.item && x.type === "speech" && x.lang === "zh") as Extract<Segment, { type: "speech" }> | undefined;
      cues.push({ t, label: first?.text.slice(0, 40) || `#${g.item + 1}` });
      lastItem = g.item;
    }
    let f: string;
    if (g.type === "pause") f = await silenceWav(g.ms);
    else {
      const r = await synthesize(g.text, g.lang, g.rate, pickVoice(g.lang, g.speaker ?? 0));
      f = r.wav;
      if (r.hit) hits++;
      else synthChars += g.text.length;
      wavs.push(await silenceWav(250)); // breathing gap between utterances
      t += 0.25;
    }
    wavs.push(f);
    t += wavDuration(f);
  }
  const id = newId("af_");
  const list = path.join(TTS_CACHE_DIR, `${id}.txt`);
  fs.writeFileSync(list, wavs.map((w) => `file '${w.replace(/'/g, "'\\''")}'`).join("\n"));
  const out = path.join(AUDIO_DIR, `${id}.mp3`);
  try {
    await ffmpeg(["-f", "concat", "-safe", "0", "-i", list, "-c:a", "libmp3lame", "-b:a", "64k", "-ar", "24000", "-ac", "1",
      "-metadata", `title=${sc.title}`, "-metadata", "artist=Mandarin Lab", out]);
  } finally {
    fs.unlinkSync(list);
  }
  const bytes = fs.statSync(out).size;
  run(
    "INSERT INTO audio_files (id,user_id,script_id,path,duration_sec,bytes,chars_synthesized,cues,cache_hits,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    id, USER_ID, scriptId, out, t, bytes, synthChars, JSON.stringify(cues), hits, now()
  );
  const pl = newId("pl_");
  run("INSERT INTO playlists (id,user_id,title,kind,script_id,audio_file_id,created_at) VALUES (?,?,?,?,?,?,?)", pl, USER_ID, sc.title, kind, scriptId, id, now());
  return { playlistId: pl, audioFileId: id, durationSec: t, bytes, synthChars, cacheHits: hits, totalChars: speechChars };
}

export function listPlaylists(kind?: string) {
  return all<Record<string, unknown>>(
    `SELECT p.*, f.duration_sec, f.bytes, f.cues, s.format, s.segments FROM playlists p
     LEFT JOIN audio_files f ON f.id=p.audio_file_id LEFT JOIN audio_scripts s ON s.id=p.script_id
     WHERE p.user_id=? ${kind ? "AND p.kind=?" : ""} ORDER BY COALESCE(p.last_played_at, p.created_at) DESC`,
    USER_ID, ...(kind ? [kind] : [])
  ).map((r) => ({
    id: r.id as string,
    title: r.title as string,
    kind: r.kind as string,
    script_id: r.script_id as string | null,
    audio_file_id: r.audio_file_id as string | null,
    format: r.format as string,
    duration_sec: r.duration_sec as number | null,
    bytes: r.bytes as number | null,
    last_position_sec: r.last_position_sec as number,
    play_count: r.play_count as number,
    created_at: r.created_at as string,
    last_played_at: r.last_played_at as string | null,
    cues: parseJSON(r.cues, [] as { t: number; label: string }[]),
    segments: r.audio_file_id ? undefined : parseJSON(r.segments, [] as Segment[]),
  }));
}

export function deletePlaylist(id: string) {
  const p = get<{ audio_file_id: string | null; script_id: string | null }>("SELECT audio_file_id, script_id FROM playlists WHERE id=? AND user_id=?", id, USER_ID);
  if (!p) return;
  if (p.audio_file_id) {
    const f = get<{ path: string }>("SELECT path FROM audio_files WHERE id=?", p.audio_file_id);
    if (f && fs.existsSync(f.path)) fs.unlinkSync(f.path);
    run("DELETE FROM audio_files WHERE id=?", p.audio_file_id);
  }
  run("DELETE FROM playlists WHERE id=?", id);
}

export function defaultAudioSettings(): AudioSettings {
  const p = getProfile().prefs;
  return { rate: p.speakingSpeed, repeat: 1, pauseMs: p.pauseMs, recallPauseMs: 3000, shuffle: false, targetMinutes: null, chineseOnly: false };
}

/** Script entries for the browser fallback player (Web Speech API) — no server TTS needed. */
export function pinyinFor(text: string) {
  return toPinyin(text);
}
