"use client";
import Link from "next/link";
import { useState } from "react";
import { useApi, fmtMin, fmtDate, relTime } from "@/lib/client";
import { Card, PageHeader, SectionTitle, Spinner, ErrorBox, Segmented, Empty, Badge } from "@/components/ui";

type History = {
  week: Stats;
  month: Stats;
  streak: number;
  review: { reviews: number; accuracy: number | null };
  vocab: { byLevel: Record<string, number>; total: number; recognition: number; listening: number; activeSpeaking: number };
  mistakes: { pattern_key: string; n: number; example: string; corrected: string; rule: string | null; explanation_ko: string | null; kind: string }[];
  conversations: { n: number; s: number };
  learnedWeek: number;
  byTopic: { category: string; n: number; correct: number }[];
  byFormat: { format: string; n: number; correct: number }[];
  upcoming: { d: string; n: number }[];
  skills: {
    listening: { words: number; minutes: number };
    speaking: { words: number; minutes: number };
    vocabulary: { total: number; mastered: number; confident: number };
    grammar: { reviews: number; accuracy: number | null };
    pronunciation: { attempts: number; avg: number | null } | null;
    professional: { roleplays: number };
  };
  summary: string[];
  nextSteps: string[];
  recent: { type: string; seconds: number; meta: Record<string, unknown>; created_at: string }[];
};
type Stats = { byDay: Record<string, Record<string, number>>; byType: Record<string, number>; totalSeconds: number; sessions: number };

const TYPE_LABEL: Record<string, string> = { review: "복습", conversation: "AI 회화", listening: "듣기", speaking: "말하기·발음", audio: "오디오", driving: "드라이빙", material: "자료 학습", grammar: "문법" };
// Activity types folded into 4 groups so the stacked chart stays readable. Palette validated (dataviz validator, light surface).
const GROUPS: { key: string; label: string; color: string; types: string[] }[] = [
  { key: "review", label: "복습·문법", color: "#257de0", types: ["review", "grammar"] },
  { key: "speak", label: "회화·말하기", color: "#f47230", types: ["conversation", "speaking"] },
  { key: "listen", label: "듣기·오디오", color: "#00b894", types: ["listening", "audio", "driving"] },
  { key: "material", label: "자료 학습", color: "#f2a600", types: ["material"] },
];
const FORMAT_KO: Record<string, string> = { zh_ko: "중→한", ko_zh: "한→중", audio_meaning: "듣고 뜻", meaning_speak: "뜻→말하기", cloze: "빈칸", listening_recall: "듣고 떠올리기" };
const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : 0);

export default function HistoryPage() {
  const { data, error, loading, reload } = useApi<History>("/api/history");
  const convs = useApi<{ conversations: { id: string; title: string; mode: string; status: string; started_at: string; duration_sec: number; n: number }[] }>("/api/conversations");
  const [range, setRange] = useState<7 | 28>(7);

  return (
    <div className="space-y-5">
      <PageHeader title="학습 기록" sub="모든 수치는 실제 학습 활동 기록에서 계산합니다." />
      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data && <Spinner />}
      {data && (
        <>
          <Card>
            <SectionTitle>이번 주 요약</SectionTitle>
            <ul className="space-y-1 text-[14.5px]">{data.summary.map((l, i) => <li key={i}>{l}</li>)}</ul>
            {data.nextSteps.length > 0 && (
              <>
                <div className="mt-4 mb-1 text-[13px] font-medium text-muted">다음에 할 일</div>
                <ul className="list-disc space-y-1 pl-5 text-[14px]">{data.nextSteps.map((l, i) => <li key={i}>{l}</li>)}</ul>
              </>
            )}
          </Card>

          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Tile label="이번 주 학습 시간" value={fmtMin(data.week.totalSeconds)} />
            <Tile label="완료한 세션 (7일)" value={`${data.week.sessions}회`} />
            <Tile label="연속 학습" value={`${data.streak}일`} />
            <Tile label="복습 정답률 (7일)" value={data.review.reviews ? `${Math.round((data.review.accuracy ?? 0) * 100)}%` : "—"} sub={`복습 ${data.review.reviews}회`} />
          </div>

          <Card>
            <SectionTitle action={<Segmented value={range} onChange={setRange} options={[{ value: 7, label: "7일" }, { value: 28, label: "28일" }]} />}>일별 학습 시간</SectionTitle>
            <DayChart stats={range === 7 ? data.week : data.month} />
          </Card>

          <Card>
            <SectionTitle sub="측정된 데이터만 표시합니다. 점수를 추정하지 않습니다.">영역별 비교</SectionTitle>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <Skill title="듣기" lines={[`듣고 이해 가능한 단어 ${data.skills.listening.words}개`, `듣기·오디오 시간 (28일) ${data.skills.listening.minutes}분`]} />
              <Skill title="말하기" lines={[`말로 꺼낼 수 있는 단어 ${data.skills.speaking.words}개`, `회화·말하기 시간 (28일) ${data.skills.speaking.minutes}분`]} />
              <Skill title="어휘" lines={[`전체 ${data.skills.vocabulary.total}개`, `자신 있음 ${data.skills.vocabulary.confident} · 완전 습득 ${data.skills.vocabulary.mastered}`, `이번 주 추가 ${data.learnedWeek}개`]} />
              <Skill title="문법·교정" lines={data.skills.grammar.reviews ? [`복습 ${data.skills.grammar.reviews}회 (28일)`, `정답률 ${Math.round((data.skills.grammar.accuracy ?? 0) * 100)}%`] : null} />
              <Skill title="발음" lines={data.skills.pronunciation ? [`평가 ${data.skills.pronunciation.attempts}회 (Azure)`, `평균 발음 점수 ${data.skills.pronunciation.avg?.toFixed(0) ?? "—"}`] : null} empty="발음 평가 서비스가 연결되어야 측정됩니다." />
              <Skill title="비즈니스 커뮤니케이션" lines={[`완료한 롤플레이 ${data.skills.professional.roleplays}회`, `이번 주 AI 회화 ${data.conversations.n}회 · ${fmtMin(data.conversations.s)}`]} />
            </div>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <SectionTitle sub="여러 회화에서 2회 이상 나온 실수">반복되는 실수</SectionTitle>
              {data.mistakes.length ? (
                <ul className="space-y-3">
                  {data.mistakes.map((m) => (
                    <li key={m.pattern_key} className="text-sm">
                      <div className="flex items-center gap-2"><span className="font-medium">{m.rule || m.corrected}</span><Badge tone="bad">{m.n}회</Badge></div>
                      <div className="zh text-[13.5px] text-muted"><s>{m.example}</s> → {m.corrected}</div>
                      {m.explanation_ko && <div className="text-[13px] text-muted">{m.explanation_ko}</div>}
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-muted">아직 반복된 실수가 없습니다. 회화 리포트를 쌓으면 자동으로 찾아냅니다.</p>}
            </Card>
            <Card>
              <SectionTitle sub="최근 28일 단어 복습 · Good/Easy 비율">주제별 정답률</SectionTitle>
              <AccBars rows={data.byTopic.map((t) => ({ label: t.category, n: t.n, correct: t.correct }))} empty="단어 복습 기록이 없습니다." />
              <div className="mt-5 mb-2 text-[13px] font-medium text-muted">복습 형식별 정답률</div>
              <AccBars rows={data.byFormat.map((f) => ({ label: FORMAT_KO[f.format] || f.format, n: f.n, correct: f.correct }))} empty="복습 기록이 없습니다." />
            </Card>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <SectionTitle sub="밀린 항목 포함, 앞으로 7일">예정된 복습</SectionTitle>
              {data.upcoming.length ? (
                <ul className="space-y-1.5 text-sm">
                  {data.upcoming.map((u) => {
                    const past = u.d < new Date().toISOString().slice(0, 10);
                    return (
                      <li key={u.d} className="flex justify-between">
                        <span className={past ? "text-bad" : ""}>{past ? `${fmtDate(u.d)} (밀림)` : fmtDate(u.d)}</span>
                        <span className="tabular-nums">{u.n}개</span>
                      </li>
                    );
                  })}
                </ul>
              ) : <p className="text-sm text-muted">예정된 복습이 없습니다.</p>}
              <Link href="/review" className="mt-3 inline-block text-[13px] text-rose">복습하러 가기 →</Link>
            </Card>
            <Card>
              <SectionTitle>최근 활동</SectionTitle>
              {data.recent.length ? (
                <ul className="space-y-1.5 text-sm">
                  {data.recent.map((r, i) => (
                    <li key={i} className="flex justify-between gap-3">
                      <span>{TYPE_LABEL[r.type] || r.type}{r.meta?.action ? <span className="text-muted"> · {String(r.meta.action)}</span> : null}</span>
                      <span className="shrink-0 text-muted">{r.seconds ? fmtMin(r.seconds) + " · " : ""}{relTime(r.created_at)}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-muted">기록된 활동이 없습니다.</p>}
            </Card>
          </div>

          <Card>
            <SectionTitle action={<Link href="/conversation" className="text-[13px] text-rose">새 회화</Link>}>회화 기록</SectionTitle>
            {convs.data?.conversations.length ? (
              <ul className="divide-y divide-line">
                {convs.data.conversations.map((c) => (
                  <li key={c.id}>
                    <Link href={`/conversation/${c.id}`} className="-mx-2 flex items-center justify-between gap-3 rounded-xl px-2 py-2.5 hover:bg-blush-2">
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium">{c.title}</span>
                        <span className="text-[12px] text-muted">{fmtDate(c.started_at)} · {fmtMin(c.duration_sec)} · 발화 {c.n}개</span>
                      </span>
                      {c.status === "reported" ? <Badge tone="ok">리포트</Badge> : c.status === "active" ? <Badge>진행 중</Badge> : <Badge tone="rose">리포트 대기</Badge>}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : convs.loading ? <Spinner /> : <Empty title="회화 기록이 없습니다" />}
          </Card>
        </>
      )}
    </div>
  );
}

function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return (
    <Card>
      <div className="text-[13px] text-muted">{label}</div>
      <div className="text-xl font-semibold tabular-nums">{value}</div>
      {sub && <div className="text-[12px] text-muted">{sub}</div>}
    </Card>
  );
}

function Skill({ title, lines, empty }: { title: string; lines: string[] | null; empty?: string }) {
  return (
    <div className="rounded-xl border border-line p-3">
      <div className="mb-1 text-sm font-medium">{title}</div>
      {lines ? lines.map((l, i) => <div key={i} className="text-[13px] text-muted">{l}</div>) : <div className="text-[13px] text-[#a99fa2]">측정 데이터 없음{empty ? ` — ${empty}` : ""}</div>}
    </div>
  );
}

function DayChart({ stats }: { stats: Stats }) {
  const days = Object.entries(stats.byDay);
  const rows = days.map(([d, v]) => ({ d, parts: GROUPS.map((g) => g.types.reduce((s, t) => s + (v[t] || 0), 0)) }));
  const totals = rows.map((r) => r.parts.reduce((a, b) => a + b, 0));
  const max = Math.max(...totals, 600);
  const H = 140;
  const [hover, setHover] = useState<number | null>(null);
  if (!totals.some(Boolean)) return <p className="py-6 text-center text-sm text-muted">이 기간에 기록된 학습 시간이 없습니다.</p>;
  const groupTotals = GROUPS.map((_, gi) => rows.reduce((s, r) => s + r.parts[gi], 0));
  return (
    <div>
      <div className="mb-3 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] text-muted" aria-hidden>
        {GROUPS.map((g) => (
          <span key={g.key} className="inline-flex items-center gap-1.5"><span className="size-2.5 rounded-sm" style={{ background: g.color }} />{g.label}</span>
        ))}
      </div>
      <div className="relative">
        <div className="absolute inset-x-0 top-0 border-t border-dashed border-line" />
        <span className="absolute right-0 -top-4 text-[10.5px] text-muted">{fmtMin(max)}</span>
        <div className="flex items-end gap-[3px] border-b border-line" style={{ height: H }} role="img" aria-label="일별 학습 시간 막대 그래프">
          {rows.map((r, i) => (
            <div key={r.d} className="relative flex h-full flex-1 flex-col-reverse items-stretch" onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} tabIndex={0} aria-label={`${r.d} ${fmtMin(totals[i])}`}>
              {r.parts.map((s, gi) =>
                s ? <div key={gi} style={{ height: Math.max(2, (s / max) * H - 2), background: GROUPS[gi].color, marginTop: 2 }} className={gi === r.parts.findLastIndex((x) => x > 0) ? "rounded-t-[4px]" : ""} /> : null
              )}
              {hover === i && (
                <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 w-40 -translate-x-1/2 rounded-lg border border-line bg-surface p-2 text-[12px] shadow-md">
                  <div className="font-medium">{fmtDate(r.d)} · {fmtMin(totals[i])}</div>
                  {r.parts.map((s, gi) => s ? <div key={gi} className="flex justify-between text-muted"><span>{GROUPS[gi].label}</span><span>{fmtMin(s)}</span></div> : null)}
                </div>
              )}
            </div>
          ))}
        </div>
        <div className="mt-1 flex gap-[3px]">
          {rows.map((r, i) => (
            <div key={r.d} className="flex-1 text-center text-[10px] text-muted">
              {rows.length <= 7 ? "일월화수목금토"[new Date(r.d).getDay()] : i % 7 === 0 ? fmtDate(r.d) : ""}
            </div>
          ))}
        </div>
      </div>
      <table className="mt-4 w-full text-[13px]">
        <caption className="sr-only">기간 합계</caption>
        <tbody>
          {GROUPS.map((g, gi) => (
            <tr key={g.key} className="border-t border-line">
              <td className="py-1.5"><span className="mr-2 inline-block size-2.5 rounded-sm" style={{ background: g.color }} />{g.label}</td>
              <td className="py-1.5 text-right tabular-nums">{fmtMin(groupTotals[gi])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function AccBars({ rows, empty }: { rows: { label: string; n: number; correct: number }[]; empty: string }) {
  if (!rows.length) return <p className="text-sm text-muted">{empty}</p>;
  return (
    <ul className="space-y-2">
      {rows.map((r) => (
        <li key={r.label} className="text-[13px]">
          <div className="flex justify-between"><span>{r.label}</span><span className="tabular-nums text-muted">{pct(r.correct, r.n)}% · {r.n}회</span></div>
          <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#f1ebe9]" title={`${r.correct}/${r.n}`}>
            <div className="h-full rounded-full bg-rose" style={{ width: `${pct(r.correct, r.n)}%` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}
