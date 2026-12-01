import { all, get, run, newId, now, USER_ID, parseJSON } from "./db";

export type ActivityType = "review" | "conversation" | "listening" | "speaking" | "audio" | "driving" | "material" | "grammar";

export function logActivity(type: ActivityType, seconds: number, meta: Record<string, unknown> = {}) {
  run("INSERT INTO activities (id,user_id,type,seconds,meta,created_at) VALUES (?,?,?,?,?,?)", newId("a_"), USER_ID, type, Math.max(0, Math.round(seconds)), JSON.stringify(meta), now());
}

function dayKey(d: Date) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** All statistics are computed from real rows in activities / review_logs / vocab. Nothing is estimated. */
export function stats(days = 7) {
  const since = new Date();
  since.setHours(0, 0, 0, 0);
  since.setDate(since.getDate() - (days - 1));
  const rows = all<{ type: string; seconds: number; created_at: string }>(
    "SELECT type, seconds, created_at FROM activities WHERE user_id=? AND created_at>=? ORDER BY created_at",
    USER_ID,
    since.toISOString()
  );
  const byDay: Record<string, Record<string, number>> = {};
  for (let i = 0; i < days; i++) {
    const d = new Date(since);
    d.setDate(since.getDate() + i);
    byDay[dayKey(d)] = {};
  }
  const byType: Record<string, number> = {};
  for (const r of rows) {
    const k = dayKey(new Date(r.created_at));
    if (byDay[k]) byDay[k][r.type] = (byDay[k][r.type] || 0) + r.seconds;
    byType[r.type] = (byType[r.type] || 0) + r.seconds;
  }
  const reviewSessions = get<{ n: number }>(
    "SELECT COUNT(DISTINCT substr(created_at,1,13)) n FROM activities WHERE user_id=? AND type='review' AND created_at>=?",
    USER_ID,
    since.toISOString()
  )!.n;
  const totalSeconds = Object.values(byType).reduce((a, b) => a + b, 0);
  return { byDay, byType, totalSeconds, sessions: rows.filter((r) => r.type !== "review").length + reviewSessions };
}

export function streak(): number {
  const days = new Set(
    all<{ d: string }>("SELECT DISTINCT created_at d FROM activities WHERE user_id=? ORDER BY created_at DESC LIMIT 5000", USER_ID).map((r) =>
      dayKey(new Date(r.d))
    )
  );
  let n = 0;
  const d = new Date();
  if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1); // today not started yet doesn't break the streak
  while (days.has(dayKey(d))) {
    n++;
    d.setDate(d.getDate() - 1);
  }
  return n;
}

export function vocabMastery() {
  const rows = all<{ mastery: string; n: number }>("SELECT mastery, COUNT(*) n FROM vocab WHERE user_id=? GROUP BY mastery", USER_ID);
  const out: Record<string, number> = { new: 0, learning: 0, familiar: 0, confident: 0, mastered: 0 };
  for (const r of rows) out[r.mastery] = r.n;
  const skills = get<{ recog: number; listen: number; speak: number; total: number }>(
    `SELECT SUM(CASE WHEN skill_recognition>=2 THEN 1 ELSE 0 END) recog,
            SUM(CASE WHEN skill_listening>=2 THEN 1 ELSE 0 END) listen,
            SUM(CASE WHEN skill_speaking>=2 THEN 1 ELSE 0 END) speak, COUNT(*) total FROM vocab WHERE user_id=?`,
    USER_ID
  )!;
  return { byLevel: out, total: skills.total, recognition: skills.recog ?? 0, listening: skills.listen ?? 0, activeSpeaking: skills.speak ?? 0 };
}

export function recentActivities(limit = 20) {
  return all<{ type: string; seconds: number; meta: string; created_at: string }>(
    "SELECT type, seconds, meta, created_at FROM activities WHERE user_id=? ORDER BY created_at DESC LIMIT ?",
    USER_ID,
    limit
  ).map((r) => ({ ...r, meta: parseJSON(r.meta, {} as Record<string, unknown>) }));
}

export function recurringMistakes(limit = 10) {
  return all<{ pattern_key: string; n: number; example: string; corrected: string; rule: string | null; explanation_ko: string | null; kind: string }>(
    `SELECT pattern_key, COUNT(*) n, MAX(original) example, MAX(corrected) corrected, MAX(rule) rule, MAX(explanation_ko) explanation_ko, MAX(kind) kind
     FROM corrections WHERE user_id=? AND is_error=1 GROUP BY pattern_key HAVING COUNT(*)>=2 ORDER BY n DESC LIMIT ?`,
    USER_ID,
    limit
  );
}

export const TYPE_LABEL: Record<string, string> = {
  review: "복습",
  conversation: "AI 회화",
  listening: "듣기",
  speaking: "말하기·발음",
  audio: "오디오",
  driving: "드라이빙",
  material: "자료 학습",
  grammar: "문법",
};
