import { handle } from "@/lib/api";
import { stats, streak, vocabMastery, recurringMistakes, recentActivities, TYPE_LABEL } from "@/lib/activity";
import { reviewStats } from "@/lib/review";
import { all, get, USER_ID } from "@/lib/db";

export const dynamic = "force-dynamic";
export const GET = handle(() => {
  const week = stats(7);
  const month = stats(28);
  const prevWeek = get<{ s: number }>(
    "SELECT COALESCE(SUM(seconds),0) s FROM activities WHERE user_id=? AND created_at>=? AND created_at<?",
    USER_ID, new Date(Date.now() - 14 * 86400000).toISOString(), new Date(Date.now() - 7 * 86400000).toISOString()
  )!.s;
  const rev = reviewStats(7);
  const vm = vocabMastery();
  const mistakes = recurringMistakes(8);
  const conversations = get<{ n: number; s: number }>("SELECT COUNT(*) n, COALESCE(SUM(duration_sec),0) s FROM conversations WHERE user_id=? AND started_at>=?", USER_ID, new Date(Date.now() - 7 * 86400000).toISOString())!;
  const learnedWeek = get<{ n: number }>("SELECT COUNT(*) n FROM vocab WHERE user_id=? AND created_at>=?", USER_ID, new Date(Date.now() - 7 * 86400000).toISOString())!.n;
  const byTopic = all<{ category: string; n: number; correct: number }>(
    `SELECT COALESCE(v.category,'기타') category, COUNT(*) n, SUM(CASE WHEN l.rating>=3 THEN 1 ELSE 0 END) correct
     FROM review_logs l JOIN review_items r ON r.id=l.review_item_id JOIN vocab v ON r.item_type='vocab' AND v.id=r.ref_id
     WHERE l.user_id=? AND l.reviewed_at>=? GROUP BY category ORDER BY n DESC`,
    USER_ID, new Date(Date.now() - 28 * 86400000).toISOString()
  );
  const byFormat = all<{ format: string; n: number; correct: number }>(
    "SELECT format, COUNT(*) n, SUM(CASE WHEN rating>=3 THEN 1 ELSE 0 END) correct FROM review_logs WHERE user_id=? AND reviewed_at>=? GROUP BY format",
    USER_ID, new Date(Date.now() - 28 * 86400000).toISOString()
  );
  const grammarAcc = get<{ n: number; correct: number }>(
    "SELECT COUNT(*) n, SUM(CASE WHEN l.rating>=3 THEN 1 ELSE 0 END) correct FROM review_logs l JOIN review_items r ON r.id=l.review_item_id WHERE l.user_id=? AND r.item_type IN ('grammar','correction') AND l.reviewed_at>=?",
    USER_ID, new Date(Date.now() - 28 * 86400000).toISOString()
  )!;
  const pron = get<{ n: number; avg: number | null }>("SELECT COUNT(*) n, AVG(pron_score) avg FROM pronunciation_attempts WHERE user_id=? AND provider='azure' AND pron_score IS NOT NULL", USER_ID)!;
  const roleplays = get<{ n: number }>("SELECT COUNT(*) n FROM conversations WHERE user_id=? AND mode='roleplay' AND status<>'active'", USER_ID)!.n;
  const upcoming = all<{ d: string; n: number }>(
    "SELECT substr(due,1,10) d, COUNT(*) n FROM review_items WHERE user_id=? AND suspended=0 AND reps>0 AND due<=? GROUP BY d ORDER BY d",
    USER_ID, new Date(Date.now() + 7 * 86400000).toISOString()
  );

  // Weekly summary in Korean, generated from the numbers above (no AI, no invented figures).
  const lines: string[] = [];
  const min = Math.round(week.totalSeconds / 60);
  if (!min && !rev.reviews) lines.push("이번 주에는 아직 기록된 학습 활동이 없습니다. 홈에서 오늘 가능한 시간을 고르면 맞춤 세션을 추천해 드립니다.");
  else {
    lines.push(`이번 주 총 ${min ? `${min}분` : "1분 미만"} 학습했습니다${prevWeek ? ` (지난주 ${Math.round(prevWeek / 60)}분)` : ""}.`);
    const top = Object.entries(week.byType).sort((a, b) => b[1] - a[1])[0];
    if (top && top[1] >= 60) lines.push(`가장 많이 한 활동은 ${TYPE_LABEL[top[0]] || top[0]}(${Math.round(top[1] / 60)}분)입니다.`);
    if (rev.reviews) lines.push(`복습 ${rev.reviews}회, 정답률 ${Math.round((rev.accuracy ?? 0) * 100)}% (Good/Easy 기준).`);
    if (learnedWeek) lines.push(`새 단어·표현 ${learnedWeek}개를 추가했습니다.`);
    if (conversations.n) lines.push(`AI 회화 ${conversations.n}회, 총 ${Math.round(conversations.s / 60)}분.`);
  }
  const next: string[] = [];
  if (mistakes[0]) next.push(`반복되는 실수 '${mistakes[0].rule || mistakes[0].corrected}'(${mistakes[0].n}회)를 문법 & 표현에서 집중 연습하세요.`);
  if (!week.byType.listening && !week.byType.driving && !week.byType.audio) next.push("이번 주 듣기 기록이 없습니다. 출퇴근 시간에 드라이빙 모드를 사용해 보세요.");
  if (!conversations.n) next.push("이번 주 회화 기록이 없습니다. 짧은 5분 롤플레이부터 시작해 보세요.");
  if (vm.total && vm.activeSpeaking < vm.recognition / 2) next.push("뜻은 아는데 말로 꺼내지 못하는 단어가 많습니다. 복습에서 '한국어 → 중국어 말하기' 형식을 늘려 보세요.");
  const weakFormat = byFormat.filter((f) => f.n >= 5).sort((a, b) => a.correct / a.n - b.correct / b.n)[0];
  if (weakFormat) next.push(`복습 형식 중 '${FORMAT_KO[weakFormat.format] || weakFormat.format}' 정답률이 가장 낮습니다(${Math.round((weakFormat.correct / weakFormat.n) * 100)}%).`);

  return {
    week, month, streak: streak(), review: rev, vocab: vm, mistakes, conversations, learnedWeek, byTopic, byFormat, upcoming,
    skills: {
      listening: { words: vm.listening, minutes: Math.round(((month.byType.listening || 0) + (month.byType.driving || 0) + (month.byType.audio || 0)) / 60) },
      speaking: { words: vm.activeSpeaking, minutes: Math.round(((month.byType.speaking || 0) + (month.byType.conversation || 0)) / 60) },
      vocabulary: { total: vm.total, mastered: vm.byLevel.mastered, confident: vm.byLevel.confident },
      grammar: { reviews: grammarAcc.n, accuracy: grammarAcc.n ? (grammarAcc.correct ?? 0) / grammarAcc.n : null },
      pronunciation: pron.n ? { attempts: pron.n, avg: pron.avg } : null,
      professional: { roleplays },
    },
    summary: lines, nextSteps: next, recent: recentActivities(15),
  };
});
const FORMAT_KO: Record<string, string> = { zh_ko: "중→한", ko_zh: "한→중", audio_meaning: "듣고 뜻", meaning_speak: "뜻→말하기", cloze: "빈칸", listening_recall: "듣고 떠올리기" };
