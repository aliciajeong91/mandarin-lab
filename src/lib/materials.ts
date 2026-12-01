import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { all, get, run, tx, newId, now, sha, USER_ID, FILES_DIR, parseJSON } from "./db";
import { basicExtract, toPinyin, hasHan, splitSentences } from "./chinese";
import { generateJSON, learnerContext } from "./providers/llm";
import { upsertVocab } from "./vocab";
import { upsertGrammar } from "./grammar";
import { logActivity } from "./activity";

export const DEFAULT_CATEGORIES = [
  "Recruitment & HR",
  "Candidate Interviews",
  "Business Communication",
  "AI & Technology",
  "Machine Vision",
  "Manufacturing",
  "Daily Chinese",
  "Private Chinese Lessons",
];
export const CATEGORY_KO: Record<string, string> = {
  "Recruitment & HR": "채용·HR",
  "Candidate Interviews": "후보자 인터뷰",
  "Business Communication": "비즈니스 커뮤니케이션",
  "AI & Technology": "AI·기술",
  "Machine Vision": "머신비전",
  Manufacturing: "제조",
  "Daily Chinese": "일상 중국어",
  "Private Chinese Lessons": "개인 수업",
};

export type Material = {
  id: string;
  title: string;
  category: string;
  topic: string | null;
  tags: string[];
  difficulty: string | null;
  status: string;
  lesson_date: string | null;
  source_type: string;
  filename: string | null;
  file_path: string | null;
  text: string;
  extraction_note: string | null;
  analysis_mode: string | null;
  analysis_summary: string | null;
  sensitive: number;
  created_at: string;
  analyzed_at: string | null;
  counts?: Record<string, number>;
};

export type MaterialItem = { id: string; material_id: string; kind: string; data: Record<string, unknown>; origin: "source" | "ai"; status: string; created_at: string };

const toMaterial = (r: Record<string, unknown>): Material => ({ ...(r as unknown as Material), tags: parseJSON(r.tags, [] as string[]) });

export function createMaterial(o: {
  title: string;
  category: string;
  topic?: string;
  tags?: string[];
  lessonDate?: string;
  sourceType: string;
  text: string;
  filename?: string;
  file?: Buffer;
  extractionNote?: string;
  sensitive?: boolean;
}): { id: string; duplicate: boolean } {
  const hash = sha((o.file ? o.file.toString("base64") : "") + "|" + o.text.trim());
  const dup = get<{ id: string }>("SELECT id FROM materials WHERE user_id=? AND content_hash=?", USER_ID, hash);
  if (dup) return { id: dup.id, duplicate: true };
  const id = newId("m_");
  let filePath: string | null = null;
  if (o.file && o.filename) {
    filePath = path.join(FILES_DIR, `${id}-${o.filename.replace(/[^\w.\-가-힣一-鿿]/g, "_")}`);
    fs.writeFileSync(filePath, o.file);
  }
  run(
    `INSERT INTO materials (id,user_id,title,category,topic,tags,lesson_date,source_type,filename,file_path,content_hash,text,extraction_note,sensitive,status,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    id, USER_ID, o.title.trim() || "제목 없음", o.category, o.topic || null, JSON.stringify(o.tags || []), o.lessonDate || null,
    o.sourceType, o.filename || null, filePath, hash, o.text, o.extractionNote || null, o.sensitive ? 1 : 0, "new", now()
  );
  return { id, duplicate: false };
}

export function listMaterials(o: { q?: string; category?: string; status?: string; sort?: string } = {}): Material[] {
  const where = ["user_id=?"];
  const p: unknown[] = [USER_ID];
  if (o.q) {
    where.push("(title LIKE ? OR topic LIKE ? OR tags LIKE ?)");
    p.push(`%${o.q}%`, `%${o.q}%`, `%${o.q}%`);
  }
  if (o.category) {
    where.push("category=?");
    p.push(o.category);
  }
  if (o.status) {
    where.push("status=?");
    p.push(o.status);
  }
  const order =
    o.sort === "title" ? "title COLLATE NOCASE" : o.sort === "lesson" ? "COALESCE(lesson_date,'') DESC" : o.sort === "difficulty" ? "COALESCE(difficulty,'') DESC" : "created_at DESC";
  const rows = all<Record<string, unknown>>(
    `SELECT id,title,category,topic,tags,difficulty,status,lesson_date,source_type,filename,NULL as file_path,'' as text,extraction_note,analysis_mode,analysis_summary,sensitive,created_at,analyzed_at,
      (SELECT COUNT(*) FROM material_items i WHERE i.material_id=materials.id) n_items,
      (SELECT COUNT(*) FROM vocab_sources s WHERE s.source_type='material' AND s.source_id=materials.id) n_vocab
     FROM materials WHERE ${where.join(" AND ")} ORDER BY ${order}`,
    ...p
  );
  return rows.map((r) => ({ ...toMaterial(r), counts: { items: r.n_items as number, vocab: r.n_vocab as number } }));
}

export function getMaterial(id: string): (Material & { items: MaterialItem[] }) | null {
  const r = get<Record<string, unknown>>("SELECT * FROM materials WHERE id=? AND user_id=?", id, USER_ID);
  if (!r) return null;
  const items = all<Record<string, unknown>>("SELECT * FROM material_items WHERE material_id=? ORDER BY kind, created_at", id).map(toItem);
  return { ...toMaterial(r), items };
}
const toItem = (r: Record<string, unknown>): MaterialItem => ({ ...(r as unknown as MaterialItem), data: parseJSON(r.data, {}) });

export function updateMaterial(id: string, patch: Partial<Pick<Material, "title" | "category" | "topic" | "tags" | "difficulty" | "status" | "lesson_date" | "text" | "sensitive">>) {
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, v] of Object.entries(patch)) {
    if (!["title", "category", "topic", "tags", "difficulty", "status", "lesson_date", "text", "sensitive"].includes(k)) continue;
    sets.push(`${k}=?`);
    vals.push(k === "tags" ? JSON.stringify(v) : k === "sensitive" ? (v ? 1 : 0) : v);
  }
  if (sets.length) run(`UPDATE materials SET ${sets.join(",")} WHERE id=? AND user_id=?`, ...vals, id, USER_ID);
}

export function deleteMaterial(id: string) {
  const m = get<{ file_path: string | null }>("SELECT file_path FROM materials WHERE id=? AND user_id=?", id, USER_ID);
  if (!m) return;
  tx(() => {
    run("DELETE FROM vocab_sources WHERE source_type='material' AND source_id=?", id);
    run("DELETE FROM materials WHERE id=?", id);
  });
  if (m.file_path && fs.existsSync(m.file_path)) fs.unlinkSync(m.file_path);
}

// ----------------------------- Analysis -----------------------------

const Ex = z.object({ zh: z.string(), pinyin: z.string(), ko: z.string() });
const AnalysisSchema = z.object({
  summary_ko: z.string(),
  difficulty: z.string().describe("Estimated HSK level of the material, e.g. 'HSK 5'"),
  vocab: z.array(
    z.object({
      hanzi: z.string(),
      pinyin: z.string(),
      ko: z.string(),
      en: z.string(),
      pos: z.string(),
      hsk: z.string().describe("HSK level like 'HSK 4', or 'Beyond HSK' for professional terms"),
      register: z.enum(["spoken", "business", "formal", "casual"]),
      is_term: z.boolean().describe("true for professional/technical terminology"),
      example: z.string(),
      example_pinyin: z.string(),
      example_ko: z.string(),
    })
  ),
  phrases: z.array(
    z.object({
      zh: z.string(),
      pinyin: z.string(),
      ko: z.string(),
      literal_ko: z.string().describe("literal gloss when useful, else empty"),
      register: z.enum(["spoken", "business", "formal", "casual"]),
      kind: z.enum(["phrase", "expression", "term"]),
      simpler_alternative: z.string().describe("simpler natural alternative if the phrase is stiff, else empty"),
      note_ko: z.string(),
    })
  ),
  grammar: z.array(
    z.object({
      pattern: z.string(),
      explanation_ko: z.string(),
      examples: z.array(Ex),
      common_mistakes: z.string(),
      similar: z.string(),
      professional_usage: z.string(),
      variants: z.string().describe("formal vs informal variations"),
    })
  ),
  dialogues: z.array(z.object({ title: z.string(), lines: z.array(z.object({ speaker: z.string(), zh: z.string(), pinyin: z.string(), ko: z.string() })) })),
  listening: z.array(z.object({ zh: z.string(), pinyin: z.string(), ko: z.string(), question_ko: z.string(), answer_ko: z.string() })),
  speaking: z.array(z.object({ prompt_ko: z.string(), model_answer_zh: z.string(), pinyin: z.string(), ko: z.string() })),
  roleplays: z.array(z.object({ title: z.string(), user_role: z.string(), ai_role: z.string(), objective: z.string(), background: z.string() })),
  quiz: z.array(
    z.object({ type: z.enum(["mcq", "cloze", "translate"]), question: z.string(), options: z.array(z.string()), answer: z.string(), explanation_ko: z.string() })
  ),
});
type Analysis = z.infer<typeof AnalysisSchema>;

const KIND_TO_KEY: Record<string, keyof Analysis> = {
  vocab: "vocab",
  phrase: "phrases",
  grammar: "grammar",
  dialogue: "dialogues",
  listening: "listening",
  speaking: "speaking",
  roleplay: "roleplays",
  quiz: "quiz",
};

const MAX_CHARS = 60000;

function analysisPrompt(m: Material, onlyKey?: keyof Analysis) {
  const existing = all<{ hanzi: string }>("SELECT hanzi FROM vocab WHERE user_id=? ORDER BY updated_at DESC LIMIT 400", USER_ID).map((r) => r.hanzi);
  return `Analyze this learning material for the learner and produce study content.
Material title: ${m.title}
Category: ${m.category}${m.topic ? `\nTopic: ${m.topic}` : ""}

Rules:
- Extract vocabulary/phrases/grammar that actually appear in the material first; you may add a few closely related items needed to use them, but never unrelated beginner content.
- Skip words an HSK 4–5 learner surely knows. Prioritise professional terminology (recruiting, HR, AI, machine vision, manufacturing) and natural spoken expressions used at work in Shanghai.
- Words already in the learner's vocabulary (skip unless the material uses them with a new meaning): ${existing.slice(0, 300).join("、") || "(none)"}
- Example sentences, dialogues, listening items, speaking prompts, roleplays and quizzes must be grounded in the material's topic and terms. Dialogues should sound like real Chinese candidates, engineers or colleagues (natural fillers, short turns).
- Korean (ko) is required; English (en) brief.
- Quantities: vocab 10–30, phrases 5–15, grammar 2–6, dialogues 1–2 (6–12 lines), listening 4–8, speaking 3–6, roleplays 1–3, quiz 5–10. If the material is short, produce fewer.
${onlyKey ? `\nOnly the "${onlyKey}" list matters for this request; return the other arrays empty and summary/difficulty brief.` : ""}

<material>
${m.text.slice(0, MAX_CHARS)}
</material>`;
}

export async function analyzeMaterial(id: string, mode: "ai" | "basic", onlyKind?: string) {
  const m = getMaterial(id);
  if (!m) throw Object.assign(new Error("자료를 찾을 수 없습니다."), { status: 404 });
  if (!m.text.trim()) throw Object.assign(new Error("자료에 텍스트가 없습니다. 텍스트를 먼저 입력/수정하세요."), { status: 400 });
  if (mode === "ai" && m.sensitive)
    throw Object.assign(new Error("이 자료는 '민감 자료'로 표시되어 외부 AI로 전송하지 않습니다. 기본 분석을 사용하거나 표시를 해제하세요."), { status: 403 });
  if (mode === "ai" && m.text.length > MAX_CHARS)
    throw Object.assign(new Error(`자료가 너무 깁니다(${m.text.length.toLocaleString()}자). ${MAX_CHARS.toLocaleString()}자 이하로 나눠 올려주세요.`), { status: 413 });

  const started = Date.now();
  if (mode === "basic") {
    const { vocab, sentences } = basicExtract(m.text);
    tx(() => {
      run("DELETE FROM material_items WHERE material_id=? AND status='draft'", id);
      for (const v of vocab)
        insertItem(id, "vocab", { hanzi: v.hanzi, pinyin: v.pinyin, ko: "", en: "", example: v.example, example_pinyin: toPinyin(v.example), count: v.count }, "source");
      for (const s of sentences.slice(0, 80)) insertItem(id, "sentence", { zh: s, pinyin: toPinyin(s), ko: "" }, "source");
      run("UPDATE materials SET status='analyzed', analysis_mode='basic', analyzed_at=?, analysis_summary=? WHERE id=?", now(), `기본 분석: 단어 후보 ${vocab.length}개, 문장 ${sentences.length}개 (AI 미사용 — 뜻은 직접 입력하거나 AI 분석을 실행하세요)`, id);
    });
    return { mode, items: vocab.length + sentences.length };
  }

  run("UPDATE materials SET status='analyzing' WHERE id=?", id);
  const onlyKey = onlyKind ? KIND_TO_KEY[onlyKind] : undefined;
  let a: Analysis;
  try {
    a = await generateJSON({
      operation: onlyKind ? `regenerate_${onlyKind}` : "analyze_material",
      system: `You are an expert Mandarin teacher for Korean professionals.\n${learnerContext()}`,
      prompt: analysisPrompt(m, onlyKey),
      schema: AnalysisSchema,
      effort: "medium",
    });
  } catch (e) {
    run("UPDATE materials SET status=? WHERE id=?", m.analyzed_at ? "analyzed" : "error", id);
    throw e;
  }
  const inSource = (s: string) => !!s && m.text.includes(s.replace(/[。！？.!?]$/, ""));
  const counts: Record<string, number> = {};
  tx(() => {
    const kinds = onlyKind ? [onlyKind] : Object.keys(KIND_TO_KEY).concat("sentence");
    for (const k of kinds) run("DELETE FROM material_items WHERE material_id=? AND kind=? AND status='draft'", id, k);
    const add = (kind: string, data: Record<string, unknown>, origin: "source" | "ai") => {
      insertItem(id, kind, data, origin);
      counts[kind] = (counts[kind] || 0) + 1;
    };
    if (!onlyKey || onlyKey === "vocab") for (const v of a.vocab) add("vocab", v, inSource(v.hanzi) ? "source" : "ai");
    if (!onlyKey || onlyKey === "phrases") for (const p of a.phrases) add("phrase", p, inSource(p.zh) ? "source" : "ai");
    if (!onlyKey || onlyKey === "grammar") for (const g of a.grammar) add("grammar", g, g.examples.some((e) => inSource(e.zh)) ? "source" : "ai");
    if (!onlyKey || onlyKey === "dialogues") for (const d of a.dialogues) add("dialogue", d, "ai");
    if (!onlyKey || onlyKey === "listening") for (const l of a.listening) add("listening", l, inSource(l.zh) ? "source" : "ai");
    if (!onlyKey || onlyKey === "speaking") for (const s of a.speaking) add("speaking", s, "ai");
    if (!onlyKey || onlyKey === "roleplays") for (const r of a.roleplays) add("roleplay", r, "ai");
    if (!onlyKey || onlyKey === "quiz") for (const q of a.quiz) add("quiz", q, "ai");
    if (!onlyKind) {
      // Source sentences are always available for dictation / shadowing without AI.
      for (const s of splitSentences(m.text).filter(hasHan).slice(0, 80)) add("sentence", { zh: s, pinyin: toPinyin(s), ko: "" }, "source");
      run("UPDATE materials SET status='analyzed', analysis_mode='ai', analyzed_at=?, analysis_summary=?, difficulty=COALESCE(difficulty, ?) WHERE id=?", now(), a.summary_ko, a.difficulty, id);
    } else run("UPDATE materials SET status='analyzed' WHERE id=?", id);
  });
  logActivity("material", Math.round((Date.now() - started) / 1000), { materialId: id, action: "analyze" });
  return { mode, counts };
}

function insertItem(materialId: string, kind: string, data: Record<string, unknown>, origin: "source" | "ai") {
  run(
    "INSERT INTO material_items (id,user_id,material_id,kind,data,origin,status,created_at) VALUES (?,?,?,?,?,?,?,?)",
    newId("mi_"), USER_ID, materialId, kind, JSON.stringify(data), origin, "draft", now()
  );
}

export function updateItem(id: string, data: Record<string, unknown>) {
  run("UPDATE material_items SET data=? WHERE id=? AND user_id=?", JSON.stringify(data), id, USER_ID);
}
export function deleteItems(ids: string[]) {
  for (const id of ids) run("DELETE FROM material_items WHERE id=? AND user_id=?", id, USER_ID);
}

/**
 * Approve items: vocab/phrases go into the vocabulary DB (deduplicated, source-linked, scheduled for review),
 * grammar into the grammar library; other kinds are marked approved for use in Listening / Speaking / Conversation.
 */
export function approveItems(ids: string[]) {
  let vocabNew = 0, vocabMerged = 0, grammarNew = 0;
  tx(() => {
    for (const id of ids) {
      const r = get<Record<string, unknown>>("SELECT i.*, m.category, m.topic FROM material_items i JOIN materials m ON m.id=i.material_id WHERE i.id=? AND i.user_id=?", id, USER_ID);
      if (!r) continue;
      const it = toItem(r);
      const d = it.data as Record<string, string>;
      const src = { type: "material" as const, id: it.material_id };
      if (it.kind === "vocab" || it.kind === "phrase") {
        const res = upsertVocab(
          {
            hanzi: d.hanzi || d.zh,
            pinyin: d.pinyin,
            ko: d.ko,
            en: d.en,
            pos: it.kind === "phrase" ? (d.kind === "term" ? "term" : "phrase") : d.pos,
            hsk: d.hsk,
            register: d.register,
            example: d.example,
            example_pinyin: d.example_pinyin,
            example_ko: d.example_ko,
            notes: [d.note_ko, d.literal_ko ? `직역: ${d.literal_ko}` : "", d.simpler_alternative ? `더 쉬운 표현: ${d.simpler_alternative}` : ""].filter(Boolean).join("\n") || undefined,
            category: r.category as string,
            topic: (r.topic as string) || undefined,
            origin: it.origin,
          },
          src,
          "material"
        );
        res.created ? vocabNew++ : vocabMerged++;
      } else if (it.kind === "grammar") {
        const g = upsertGrammar({ ...(it.data as { pattern: string }), source_material_id: it.material_id, origin: it.origin });
        if (g.created) grammarNew++;
      }
      run("UPDATE material_items SET status='approved' WHERE id=?", id);
    }
  });
  return { vocabNew, vocabMerged, grammarNew };
}

/** Text of one or more materials (excluding sensitive ones) for AI context. */
export function materialContext(ids: string[], maxChars = 6000): { text: string; skippedSensitive: number } {
  let skipped = 0;
  const parts: string[] = [];
  for (const id of ids) {
    const m = get<{ title: string; text: string; sensitive: number }>("SELECT title, text, sensitive FROM materials WHERE id=? AND user_id=?", id, USER_ID);
    if (!m) continue;
    if (m.sensitive) {
      skipped++;
      continue;
    }
    parts.push(`[${m.title}]\n${m.text}`);
  }
  const per = Math.floor(maxChars / Math.max(1, parts.length));
  return { text: parts.map((p) => p.slice(0, per)).join("\n\n"), skippedSensitive: skipped };
}

export function materialIdsForCategory(category: string) {
  return all<{ id: string }>("SELECT id FROM materials WHERE user_id=? AND category=?", USER_ID, category).map((r) => r.id);
}

export function itemsOfKind(kinds: string[], materialIds?: string[]): MaterialItem[] {
  const ph = kinds.map(() => "?").join(",");
  const rows: Record<string, unknown>[] = materialIds?.length
    ? all<Record<string, unknown>>(
        `SELECT * FROM material_items WHERE user_id=? AND kind IN (${ph}) AND material_id IN (${materialIds.map(() => "?").join(",")}) ORDER BY created_at`,
        USER_ID, ...kinds, ...materialIds
      )
    : all<Record<string, unknown>>(`SELECT * FROM material_items WHERE user_id=? AND kind IN (${ph}) ORDER BY created_at DESC LIMIT 300`, USER_ID, ...kinds);
  return rows.map(toItem);
}
