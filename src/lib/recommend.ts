import { get, USER_ID } from "./db";
import { dueCounts } from "./review";

export type PlanStep = { type: "review" | "weak" | "conversation" | "listening" | "speaking" | "material" | "audio"; minutes: number; title: string; reason: string; href: string };

/**
 * Rule-based session planner. Uses only real data: due/weak review counts, unanalysed materials,
 * days since last conversation / listening / speaking. Deterministic and explainable.
 */
export function recommendSession(minutes: number): PlanStep[] {
  const due = dueCounts();
  const daysSince = (type: string) => {
    const r = get<{ t: string | null }>("SELECT MAX(created_at) t FROM activities WHERE user_id=? AND type=?", USER_ID, type);
    return r?.t ? (Date.now() - new Date(r.t).getTime()) / 86400000 : Infinity;
  };
  const unanalyzed = get<{ n: number }>("SELECT COUNT(*) n FROM materials WHERE user_id=? AND status IN ('new','error')", USER_ID)!.n;
  const newMat = get<{ id: string; title: string } | undefined>(
    "SELECT id, title FROM materials WHERE user_id=? AND status='analyzed' AND id NOT IN (SELECT json_extract(meta,'$.materialId') FROM activities WHERE type='listening' AND json_extract(meta,'$.materialId') IS NOT NULL) ORDER BY created_at DESC LIMIT 1",
    USER_ID
  );
  const vocabTotal = get<{ n: number }>("SELECT COUNT(*) n FROM vocab WHERE user_id=?", USER_ID)!.n;

  const steps: PlanStep[] = [];
  let left = minutes;
  const push = (s: PlanStep) => {
    const m = Math.min(s.minutes, left);
    if (m >= 2) {
      steps.push({ ...s, minutes: m });
      left -= m;
    }
  };

  const materialsTotal = get<{ n: number }>("SELECT COUNT(*) n FROM materials WHERE user_id=?", USER_ID)!.n;
  if (!materialsTotal && !vocabTotal)
    push({ type: "material", minutes: 3, title: "첫 학습 자료 올리기", reason: "수업 노트·인터뷰 스크립트를 올리면 맞춤 학습이 시작됩니다", href: "/materials?new=1" });
  if (unanalyzed > 0) push({ type: "material", minutes: 3, title: "새 자료 분석하기", reason: `분석되지 않은 자료 ${unanalyzed}개`, href: "/materials" });
  if (due.weak > 0) push({ type: "weak", minutes: Math.min(5, 2 + Math.ceil(due.weak / 4)), title: "약한 표현 집중 복습", reason: `복습 우선순위가 높은 항목 ${due.weak}개`, href: "/review?weak=1" });
  if (due.due + due.fresh > 0) {
    const est = Math.ceil((due.due * 12 + Math.min(due.fresh, 15) * 25) / 60); // ~12s per review, ~25s per new card
    push({ type: "review", minutes: Math.max(3, Math.min(est, Math.round(minutes * 0.4))), title: "오늘의 복습", reason: `복습 예정 ${due.due}개 · 새 항목 ${due.fresh}개`, href: "/review" });
  }
  if (minutes >= 10 && daysSince("conversation") > 1)
    push({ type: "conversation", minutes: minutes >= 30 ? 12 : minutes >= 15 ? 8 : 5, title: "AI 음성 회화", reason: daysSince("conversation") === Infinity ? "아직 회화 기록이 없습니다" : `마지막 회화 ${Math.floor(daysSince("conversation"))}일 전`, href: "/conversation" });
  if (newMat) push({ type: "listening", minutes: 5, title: `듣기: ${newMat.title}`, reason: "최근 자료로 아직 듣기 연습을 하지 않았습니다", href: `/listening?material=${newMat.id}` });
  else if (daysSince("listening") > 1 && vocabTotal > 0) push({ type: "listening", minutes: 5, title: "듣기 연습", reason: "이틀 이상 듣기 연습을 하지 않았습니다", href: "/listening" });
  if (daysSince("speaking") > 2 && vocabTotal > 0) push({ type: "speaking", minutes: 4, title: "쉐도잉·발음 연습", reason: "최근 말하기 연습 기록이 없습니다", href: "/speaking" });
  if (left >= 3 && steps.some((s) => s.type === "conversation")) {
    const conv = steps.find((s) => s.type === "conversation")!;
    conv.minutes += left;
    left = 0;
  } else if (left >= 3 && vocabTotal > 0) push({ type: "audio", minutes: left, title: "오디오 반복 듣기", reason: "남은 시간은 듣기만으로 복습", href: "/driving" });
  if (!steps.length)
    steps.push({ type: "material", minutes, title: "첫 학습 자료 올리기", reason: "자료를 올리면 맞춤 학습이 시작됩니다", href: "/materials?new=1" });
  return steps;
}
