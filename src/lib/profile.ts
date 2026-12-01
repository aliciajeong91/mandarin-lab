import { get, run, now, USER_ID, parseJSON } from "./db";

export type Profile = {
  displayName: string;
  background: string; // free text used in every AI prompt so the user never re-explains
  proficiency: string; // e.g. "HSK 4-5"
  goals: string[];
  professionalDomains: string[];
  prefs: {
    uiLang: "ko" | "en";
    show: { hanzi: boolean; pinyin: boolean; ko: boolean; en: boolean };
    speakingSpeed: number; // 0.5–1.5 (voice AI + TTS default)
    aiVoice: string; // realtime voice
    zhVoice: string; // TTS voice for Mandarin
    koVoice: string; // TTS voice for Korean
    feedbackTiming: "immediate" | "end";
    correctionFrequency: "low" | "medium" | "high";
    guidance: "low" | "medium" | "high";
    sessionMinutes: number;
    pauseMs: number;
    repeatCount: number;
  };
  privacy: {
    allowExternalAI: boolean; // master consent to send text to the LLM provider
    allowExternalSpeech: boolean; // consent to send audio to speech providers
  };
  limits: {
    monthlyBudgetUsd: number;
    dailyLlmCalls: number;
    dailyTtsChars: number;
  };
};

export const DEFAULT_PROFILE: Profile = {
  displayName: "",
  background:
    "한국어 원어민, 영어 유창. 중국어 중급(HSK 4–5). AI 머신비전 회사의 Lead Recruiter. 상하이 이주·근무 준비 중. 중국어로 후보자 인터뷰 진행. 채용/HR, 비즈니스, AI, 머신비전, 제조 용어 학습 중. 듣기와 즉흥 말하기 향상이 목표.",
  proficiency: "HSK 4-5",
  goals: ["중국어 후보자 인터뷰 진행", "상하이 생활·업무 회화", "듣기 이해력 향상", "즉흥 말하기"],
  professionalDomains: ["채용/HR", "후보자 인터뷰", "비즈니스 커뮤니케이션", "AI", "머신비전", "제조"],
  prefs: {
    uiLang: "ko",
    show: { hanzi: true, pinyin: true, ko: true, en: false },
    speakingSpeed: 1.0,
    aiVoice: "marin",
    zhVoice: "zh-CN-XiaoxiaoNeural",
    koVoice: "ko-KR-SunHiNeural",
    feedbackTiming: "end",
    correctionFrequency: "medium",
    guidance: "medium",
    sessionMinutes: 15,
    pauseMs: 2000,
    repeatCount: 2,
  },
  privacy: { allowExternalAI: false, allowExternalSpeech: false },
  limits: { monthlyBudgetUsd: 20, dailyLlmCalls: 150, dailyTtsChars: 150000 },
};

function merge<T>(base: T, over: unknown): T {
  if (!over || typeof over !== "object" || Array.isArray(base)) return (over ?? base) as T;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(over as Record<string, unknown>)) {
    const b = (base as Record<string, unknown>)[k];
    out[k] = b && typeof b === "object" && !Array.isArray(b) ? merge(b, v) : v;
  }
  return out as T;
}

export function getProfile(): Profile {
  const r = get<{ data: string }>("SELECT data FROM learner_profiles WHERE user_id = ?", USER_ID);
  return merge(DEFAULT_PROFILE, parseJSON(r?.data, {}));
}

export function saveProfile(patch: Partial<Profile>): Profile {
  const p = merge(getProfile(), patch);
  run(
    `INSERT INTO learner_profiles (user_id, data, updated_at) VALUES (?, ?, ?)
     ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
    USER_ID,
    JSON.stringify(p),
    now()
  );
  return p;
}
