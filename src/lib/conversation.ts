import { z } from "zod";
import { all, get, run, tx, newId, now, USER_ID, parseJSON } from "./db";
import { generateJSON, learnerContext } from "./providers/llm";
import { materialContext } from "./materials";
import { weakItems, ensureReviewItem } from "./review";
import { upsertVocab } from "./vocab";
import { mistakeKey, toPinyin } from "./chinese";
import { logActivity } from "./activity";
import { getProfile } from "./profile";

export type Mode = "guided" | "free" | "roleplay";
export type ConvSettings = {
  level: string; // "HSK 4" | "HSK 5" | "HSK 6" | custom
  speed: number;
  voice: string;
  durationMin: number;
  correction: "low" | "medium" | "high";
  feedbackTiming: "immediate" | "end";
  guidance: "low" | "medium" | "high";
  showPinyin: boolean;
  showKo: boolean;
  targetExpressions: string[];
};

export type Scenario = {
  id: string;
  title: string;
  user_role: string;
  ai_role: string;
  objective: string;
  background: string | null;
  material_ids: string[];
  target_vocab: string[];
  difficulty: string | null;
  duration_min: number | null;
  builtin: number;
};

const BUILTIN: Omit<Scenario, "id" | "builtin" | "material_ids" | "target_vocab">[] = [
  { title: "후보자 1차 스크리닝", user_role: "AI 머신비전 회사의 리크루터", ai_role: "이직을 고민 중인 중국인 후보자(경력 5년)", objective: "경력, 이직 동기, 희망 연봉, 입사 가능 시기 확인", background: "상하이 오피스 포지션. 후보자는 현재 다른 회사에 재직 중.", difficulty: "HSK 5", duration_min: 10 },
  { title: "기술영업 엔지니어 인터뷰", user_role: "리크루터(인터뷰어)", ai_role: "Technical Sales Engineer 지원자", objective: "고객 대응 경험, 기술 이해도, 영업 실적을 구체적으로 질문", background: "머신비전 검사 솔루션을 제조업 고객에게 판매하는 역할.", difficulty: "HSK 5", duration_min: 15 },
  { title: "비전 랩 엔지니어 인터뷰", user_role: "리크루터(인터뷰어)", ai_role: "Vision Lab Engineer 지원자", objective: "광학/조명/카메라 셋업, 딥러닝 검사 모델 경험 확인", background: "고객 샘플로 POC 테스트를 수행하는 랩 엔지니어 포지션.", difficulty: "HSK 5", duration_min: 15 },
  { title: "후보자 프로젝트 경험 심층 질문", user_role: "리크루터", ai_role: "프로젝트 경험을 설명하는 엔지니어 후보자", objective: "STAR 방식으로 프로젝트 역할·성과·어려움을 깊게 질문", background: null, difficulty: "HSK 5", duration_min: 15 },
  { title: "채용 매니저 인테이크 미팅", user_role: "리크루터", ai_role: "중국 지사의 채용 매니저(Hiring Manager)", objective: "포지션 요구사항, 필수/우대 조건, 인터뷰 프로세스 합의", background: null, difficulty: "HSK 5", duration_min: 15 },
  { title: "연봉 협상", user_role: "리크루터", ai_role: "오퍼를 받은 후보자", objective: "희망 연봉과 오퍼 차이를 조율하고 보상 구성 설명", background: "기본급, 13薪, 보너스, 스톡옵션 등 중국 보상 관행 포함.", difficulty: "HSK 5", duration_min: 10 },
  { title: "후보자 첫 연락(아웃리치)", user_role: "리크루터", ai_role: "링크드인/전화로 처음 연락받은 후보자", objective: "회사와 포지션을 소개하고 관심을 끌어 통화 일정 잡기", background: null, difficulty: "HSK 4", duration_min: 5 },
  { title: "인터뷰 일정 조율", user_role: "리크루터", ai_role: "바쁜 후보자", objective: "면접 일정, 형식(온라인/오프라인), 참석자 안내", background: null, difficulty: "HSK 4", duration_min: 5 },
  { title: "후보자에게 결과 피드백 전달", user_role: "리크루터", ai_role: "결과를 기다리는 후보자", objective: "불합격/합격 피드백을 정중하고 구체적으로 전달", background: null, difficulty: "HSK 5", duration_min: 5 },
  { title: "사내 팀 미팅", user_role: "채용 담당 리드", ai_role: "중국 팀 동료", objective: "채용 진행 상황 공유, 다음 주 우선순위 논의", background: null, difficulty: "HSK 5", duration_min: 10 },
  { title: "사무실 스몰토크", user_role: "새로 온 동료", ai_role: "상하이 사무실의 친절한 동료", objective: "주말, 음식, 출퇴근, 상하이 생활 이야기", background: null, difficulty: "HSK 4", duration_min: 5 },
  { title: "비즈니스 협상", user_role: "회사 대표 담당자", ai_role: "헤드헌팅 업체 담당자", objective: "수수료율, 보증 기간, 후보자 추천 조건 협상", background: null, difficulty: "HSK 5", duration_min: 10 },
  { title: "고객사·공장 방문", user_role: "방문하는 회사 직원", ai_role: "제조 공장의 생산 매니저", objective: "생산 라인 소개 듣기, 검사 공정의 문제점 질문", background: "자동차 부품 공장의 외관 검사 라인.", difficulty: "HSK 5", duration_min: 10 },
  { title: "상하이 일상생활", user_role: "상하이에 막 이사 온 사람", ai_role: "집주인/이웃/가게 직원", objective: "집 계약, 택배, 병원, 식당 등 일상 문제 해결", background: null, difficulty: "HSK 4", duration_min: 10 },
];

export function seedScenarios() {
  const n = get<{ n: number }>("SELECT COUNT(*) n FROM scenarios WHERE user_id=? AND builtin=1", USER_ID)!.n;
  if (n > 0) return;
  tx(() => {
    for (const s of BUILTIN)
      run(
        "INSERT INTO scenarios (id,user_id,title,user_role,ai_role,objective,background,difficulty,duration_min,builtin,created_at) VALUES (?,?,?,?,?,?,?,?,?,1,?)",
        newId("sc_"), USER_ID, s.title, s.user_role, s.ai_role, s.objective, s.background, s.difficulty, s.duration_min, now()
      );
  });
}

export function listScenarios(): Scenario[] {
  seedScenarios();
  return all<Record<string, unknown>>("SELECT * FROM scenarios WHERE user_id=? ORDER BY builtin ASC, created_at ASC", USER_ID).map((r) => ({
    ...(r as unknown as Scenario),
    material_ids: parseJSON(r.material_ids, []),
    target_vocab: parseJSON(r.target_vocab, []),
  }));
}

export function saveScenario(s: Partial<Scenario> & { title: string; user_role: string; ai_role: string; objective: string }) {
  const id = s.id && !s.builtin ? s.id : newId("sc_");
  run(
    `INSERT INTO scenarios (id,user_id,title,user_role,ai_role,objective,background,material_ids,target_vocab,difficulty,duration_min,builtin,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,0,?) ON CONFLICT(id) DO UPDATE SET title=excluded.title,user_role=excluded.user_role,ai_role=excluded.ai_role,
     objective=excluded.objective,background=excluded.background,material_ids=excluded.material_ids,target_vocab=excluded.target_vocab,difficulty=excluded.difficulty,duration_min=excluded.duration_min`,
    id, USER_ID, s.title, s.user_role, s.ai_role, s.objective, s.background || null, JSON.stringify(s.material_ids || []), JSON.stringify(s.target_vocab || []),
    s.difficulty || null, s.duration_min || null, now()
  );
  return id;
}
export function deleteScenario(id: string) {
  run("DELETE FROM scenarios WHERE id=? AND user_id=? AND builtin=0", id, USER_ID);
}

/** Build the system instructions for the voice / text tutor from mode, scenario, materials and weak items. */
export function buildInstructions(o: { mode: Mode; scenario?: Scenario | null; materialIds: string[]; settings: ConvSettings }) {
  const { mode, scenario, settings } = o;
  const mat = materialContext(o.materialIds, 5000);
  const weak = weakItems(12).map((w) => `${w.zh}${w.ko ? `(${w.ko})` : ""}`);
  const recent = all<{ hanzi: string }>("SELECT hanzi FROM vocab WHERE user_id=? ORDER BY created_at DESC LIMIT 15", USER_ID).map((r) => r.hanzi);
  const targets = [...new Set([...settings.targetExpressions, ...(scenario?.target_vocab || [])])];

  const modeText =
    mode === "guided"
      ? `MODE: Guided learning. You are a warm, professional private Mandarin tutor. Introduce 1–2 useful expressions at a time, ask questions, give hints, and correct mistakes ${settings.feedbackTiming === "immediate" ? "briefly right after the learner's turn (recast the correct sentence, then continue)" : "only by natural recasts; save detailed corrections for the end-of-session report"}. Correction frequency: ${settings.correction}.`
      : mode === "free"
        ? "MODE: Free conversation. Be a natural conversation partner. Keep corrections minimal (only if meaning is unclear, via a natural recast). Prioritise fluency and keep the conversation going."
        : `MODE: Professional roleplay. Stay in character and respond dynamically like a real person. Do not lecture. Corrections only as brief natural recasts${settings.feedbackTiming === "immediate" ? " when the error matters" : ""}.`;

  return `You are speaking with a learner of Mandarin in a live voice call.
${learnerContext()}

${modeText}
${scenario ? `SCENARIO: ${scenario.title}\n- Learner's role: ${scenario.user_role}\n- Your role: ${scenario.ai_role}\n- Objective: ${scenario.objective}${scenario.background ? `\n- Background: ${scenario.background}` : ""}` : ""}

SPEAKING STYLE:
- Speak natural Mainland Mandarin (Simplified Chinese), level around ${settings.level}. Short turns (1–3 sentences), like a phone call. Natural fillers are fine (嗯、对、那个).
- Ask natural follow-up questions based on what the learner actually said.
- Guidance level: ${settings.guidance}. If the learner struggles (long pause, says "嗯…", or switches to Korean/English), give a short hint or a simpler expression, optionally a very short Korean explanation, then return to Chinese. Never abandon Chinese.
- The learner may use Korean or English for a word they can't say: tell them the Chinese for it and let them retry.
- Naturally create chances for the learner to USE these expressions (don't list them, don't make it feel scripted): ${[...targets, ...weak].slice(0, 20).join("、") || "(none)"}
- Recently learned words you may weave in: ${recent.join("、") || "(none)"}
- Never claim to evaluate pronunciation or tones.
${mat.text ? `\nLEARNING MATERIAL (ground the conversation in this content):\n<material>\n${mat.text}\n</material>` : ""}

Start by greeting the learner in Chinese and opening the ${scenario ? "scenario" : "conversation"} naturally.`;
}

export function startConversation(o: { mode: Mode; scenarioId?: string | null; materialIds: string[]; settings: ConvSettings; provider: string }) {
  const scenario = o.scenarioId ? listScenarios().find((s) => s.id === o.scenarioId) ?? null : null;
  const id = newId("c_");
  const title = scenario ? scenario.title : o.mode === "guided" ? "가이드 학습 회화" : o.mode === "free" ? "자유 회화" : "롤플레이";
  run(
    "INSERT INTO conversations (id,user_id,title,mode,scenario_id,material_ids,settings,provider,status,started_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    id, USER_ID, title, o.mode, o.scenarioId || null, JSON.stringify(o.materialIds), JSON.stringify(o.settings), o.provider, "active", now()
  );
  return { id, title, instructions: buildInstructions({ mode: o.mode, scenario, materialIds: o.materialIds, settings: o.settings }) };
}

export function addMessage(conversationId: string, role: "user" | "assistant", text: string) {
  if (!text.trim()) return;
  run("INSERT INTO conversation_messages (id,conversation_id,role,text,created_at) VALUES (?,?,?,?,?)", newId("cm_"), conversationId, role, text.trim(), now());
}

export function endConversation(id: string, durationSec: number) {
  const c = get<{ status: string }>("SELECT status FROM conversations WHERE id=? AND user_id=?", id, USER_ID);
  if (!c) throw Object.assign(new Error("대화를 찾을 수 없습니다."), { status: 404 });
  if (c.status === "active") {
    run("UPDATE conversations SET status='ended', ended_at=?, duration_sec=? WHERE id=?", now(), Math.round(durationSec), id);
    logActivity("conversation", durationSec, { conversationId: id });
  }
}

export function getConversation(id: string) {
  const c = get<{ id: string; title: string; mode: Mode; scenario_id: string | null; status: string; provider: string | null; started_at: string; ended_at: string | null; duration_sec: number; material_ids: string; settings: string; report: string | null }>(
    "SELECT * FROM conversations WHERE id=? AND user_id=?", id, USER_ID
  );
  if (!c) return null;
  return {
    ...c,
    material_ids: parseJSON(c.material_ids, [] as string[]),
    settings: parseJSON(c.settings, {} as ConvSettings),
    report: parseJSON(c.report, null as Report | null),
    messages: all<{ id: string; role: string; text: string; created_at: string }>("SELECT * FROM conversation_messages WHERE conversation_id=? ORDER BY created_at", id),
    corrections: all<Record<string, unknown>>("SELECT * FROM corrections WHERE conversation_id=? ORDER BY created_at", id),
  };
}

export function listConversations(limit = 50) {
  return all<{ id: string; title: string; mode: string; status: string; started_at: string; duration_sec: number; n: number }>(
    "SELECT c.id,c.title,c.mode,c.status,c.started_at,c.duration_sec,(SELECT COUNT(*) FROM conversation_messages m WHERE m.conversation_id=c.id) n FROM conversations c WHERE user_id=? ORDER BY started_at DESC LIMIT ?",
    USER_ID, limit
  );
}

export function deleteConversation(id: string) {
  tx(() => {
    const cids = all<{ id: string }>("SELECT id FROM corrections WHERE conversation_id=?", id).map((r) => r.id);
    for (const cid of cids) run("DELETE FROM review_items WHERE item_type='correction' AND ref_id=?", cid);
    run("DELETE FROM corrections WHERE conversation_id=?", id);
    run("DELETE FROM vocab_sources WHERE source_type='conversation' AND source_id=?", id);
    run("DELETE FROM conversations WHERE id=? AND user_id=?", id, USER_ID);
  });
}

// ----------------------------- Report -----------------------------

const ReportSchema = z.object({
  summary_ko: z.string(),
  used_well: z.array(z.object({ zh: z.string(), pinyin: z.string(), ko: z.string(), note_ko: z.string() })),
  corrections: z.array(
    z.object({
      kind: z.enum(["grammar", "word_order", "vocabulary", "unnatural", "style"]),
      is_error: z.boolean().describe("true only for actual grammatical/lexical errors; false for stylistic suggestions on acceptable speech"),
      original: z.string(),
      corrected: z.string(),
      natural: z.string().describe("more natural spoken alternative"),
      pinyin: z.string().describe("pinyin of the natural version"),
      ko: z.string(),
      explanation_ko: z.string(),
      rule: z.string().describe("short grammar rule name, e.g. '把字句', '了 위치', '量词'"),
      example: z.string().describe("one additional example sentence in Chinese"),
    })
  ),
  professional_ko: z.string().describe("appropriateness of professional communication"),
  fluency_ko: z.string().describe("fluency observations from the transcript only (turn length, fillers, Korean fallbacks) — NOT pronunciation"),
  improvements_ko: z.array(z.string()),
  struggled: z.array(z.object({ attempt: z.string(), zh: z.string(), pinyin: z.string(), ko: z.string() })),
  followups: z.array(z.object({ type: z.enum(["vocab", "listening", "speaking", "conversation", "quiz", "audio"]), title_ko: z.string(), detail_ko: z.string() })),
});
export type Report = z.infer<typeof ReportSchema> & { generated_at: string; recurring: string[] };

export async function generateReport(id: string): Promise<Report> {
  const c = getConversation(id);
  if (!c) throw Object.assign(new Error("대화를 찾을 수 없습니다."), { status: 404 });
  const msgs = c.messages;
  if (!msgs.some((m) => m.role === "user")) throw Object.assign(new Error("학습자 발화가 없어 리포트를 만들 수 없습니다."), { status: 400 });
  const transcript = msgs.map((m) => `${m.role === "user" ? "LEARNER" : "AI"}: ${m.text}`).join("\n");
  const past = all<{ rule: string; n: number }>(
    "SELECT rule, COUNT(*) n FROM corrections WHERE user_id=? AND is_error=1 AND rule IS NOT NULL GROUP BY rule ORDER BY n DESC LIMIT 15",
    USER_ID
  );
  const r = await generateJSON({
    operation: "conversation_report",
    system: `You are an expert Mandarin teacher writing a personalised feedback report in Korean.\n${learnerContext()}`,
    prompt: `Write a learning report for this conversation (mode: ${c.mode as string}, title: ${c.title as string}).
Rules:
- The transcript comes from automatic speech recognition. Do NOT comment on pronunciation or tones, and don't treat obvious ASR homophone errors as learner mistakes.
- Do not overcorrect acceptable spoken Chinese. Mark is_error=false for stylistic suggestions.
- Corrections only for LEARNER lines; 'original' must quote the learner's words.
- 'struggled' = things the learner tried to say in Korean/English or gave up on, with the Chinese they needed.
- Learner's past recurring mistake areas (mention if repeated): ${past.map((p) => `${p.rule}×${p.n}`).join(", ") || "none"}

<transcript>
${transcript.slice(0, 40000)}
</transcript>`,
    schema: ReportSchema,
    effort: "medium",
  });
  const recurring: string[] = [];
  tx(() => {
    run("DELETE FROM corrections WHERE conversation_id=? AND saved=0", id);
    for (const k of r.corrections) {
      const key = mistakeKey(k.corrected, k.rule);
      const prev = get<{ n: number }>("SELECT COUNT(*) n FROM corrections WHERE user_id=? AND pattern_key=? AND is_error=1", USER_ID, key)!.n;
      if (k.is_error && prev > 0) recurring.push(k.rule || k.corrected);
      run(
        `INSERT INTO corrections (id,user_id,conversation_id,kind,is_error,original,corrected,natural,pinyin,ko,explanation_ko,rule,example,pattern_key,created_at)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        newId("cr_"), USER_ID, id, k.kind, k.is_error ? 1 : 0, k.original, k.corrected, k.natural || k.corrected, k.pinyin || toPinyin(k.natural || k.corrected),
        k.ko, k.explanation_ko, k.rule || null, k.example || null, key, now()
      );
    }
  });
  const report: Report = { ...r, generated_at: now(), recurring: [...new Set(recurring)] };
  run("UPDATE conversations SET report=?, status='reported' WHERE id=?", JSON.stringify(report), id);
  return report;
}

/** Save corrections to Smart Review (and weak expressions). Recurring mistakes get higher priority. */
export function saveCorrections(ids: string[]) {
  let n = 0;
  tx(() => {
    for (const cid of ids) {
      const c = get<{ id: string; pattern_key: string; is_error: number }>("SELECT id, pattern_key, is_error FROM corrections WHERE id=? AND user_id=?", cid, USER_ID);
      if (!c) continue;
      const repeats = get<{ n: number }>("SELECT COUNT(*) n FROM corrections WHERE user_id=? AND pattern_key=? AND is_error=1", USER_ID, c.pattern_key)!.n;
      run("UPDATE corrections SET saved=1 WHERE id=?", cid);
      ensureReviewItem("correction", cid, "conversation", c.is_error ? (repeats > 1 ? 3 : 2) : 1);
      n++;
    }
  });
  return n;
}

export function saveStruggled(conversationId: string, items: { zh: string; pinyin?: string; ko?: string }[]) {
  let n = 0;
  for (const it of items) {
    upsertVocab({ hanzi: it.zh, pinyin: it.pinyin, ko: it.ko, origin: "conversation", weak: 1, notes: "대화 중 떠올리지 못한 표현" }, { type: "conversation", id: conversationId }, "recall");
    n++;
  }
  return n;
}

export function savedCorrections(o: { conversationId?: string; limit?: number } = {}) {
  return all<Record<string, string | number | null>>(
    `SELECT * FROM corrections WHERE user_id=? AND saved=1 ${o.conversationId ? "AND conversation_id=?" : ""} ORDER BY created_at DESC LIMIT ?`,
    USER_ID, ...(o.conversationId ? [o.conversationId] : []), o.limit ?? 200
  );
}

// ----------------------------- Text-mode fallback -----------------------------
// Used when realtime voice is not configured or unavailable (e.g. network restrictions).
const TurnSchema = z.object({ reply_zh: z.string(), pinyin: z.string(), ko: z.string(), hint_ko: z.string().describe("short hint if the learner struggled, else empty") });

export async function textTurn(id: string, userText: string) {
  const c = getConversation(id);
  if (!c) throw Object.assign(new Error("대화를 찾을 수 없습니다."), { status: 404 });
  addMessage(id, "user", userText);
  const scenario = c.scenario_id ? listScenarios().find((s) => s.id === c.scenario_id) : null;
  const sys = buildInstructions({ mode: c.mode as Mode, scenario, materialIds: c.material_ids, settings: { ...defaultConvSettings(), ...c.settings } });
  const history = [...c.messages, { role: "user", text: userText }].slice(-30).map((m) => `${m.role === "user" ? "LEARNER" : "YOU"}: ${m.text}`).join("\n");
  const r = await generateJSON({
    operation: "text_conversation_turn",
    system: sys.replace("in a live voice call", "in a text chat (the learner may read your replies aloud)"),
    prompt: `Conversation so far:\n${history}\n\nReply as YOU with your next turn.`,
    schema: TurnSchema,
    effort: "low",
    maxTokens: 4000,
  });
  addMessage(id, "assistant", r.reply_zh);
  return r;
}

export function defaultConvSettings(): ConvSettings {
  const p = getProfile();
  return {
    level: "HSK 5",
    speed: p.prefs.speakingSpeed,
    voice: p.prefs.aiVoice,
    durationMin: p.prefs.sessionMinutes,
    correction: p.prefs.correctionFrequency,
    feedbackTiming: p.prefs.feedbackTiming,
    guidance: p.prefs.guidance,
    showPinyin: p.prefs.show.pinyin,
    showKo: p.prefs.show.ko,
    targetExpressions: [],
  };
}
