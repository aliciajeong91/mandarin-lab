"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { MessagesSquare, Car, Layers, FolderOpen, Headphones, Mic, AudioLines, ArrowRight, Flame, PlayCircle, AlertTriangle } from "lucide-react";
import { useApi, fmtMin, fmtDate, relTime } from "@/lib/client";
import { Card, SectionTitle, Segmented, Spinner, ErrorBox, Badge, Button, Empty, Notice, cx } from "@/components/ui";
import { Zh } from "@/components/zh";

type Dash = {
  minutes: number;
  plan: { type: string; minutes: number; title: string; reason: string; href: string }[];
  due: { due: number; fresh: number; weak: number };
  weak: { item_type: string; ref_id: string; zh: string; ko: string | null; pinyin: string | null }[];
  materials: { id: string; title: string; category: string; status: string; created_at: string; counts?: { vocab: number } }[];
  conversations: { id: string; title: string; status: string; started_at: string; duration_sec: number }[];
  playlists: { id: string; title: string; duration_sec: number | null; created_at: string; last_position_sec: number; kind: string }[];
  continue: { playlist: { id: string; title: string; last_position_sec: number; duration_sec: number | null } | null; conversation: { id: string; title: string } | null };
  week: { totalSeconds: number; byDay: Record<string, Record<string, number>>; byType: Record<string, number>; sessions: number };
  vocab: { byLevel: Record<string, number>; total: number; recognition: number; listening: number; activeSpeaking: number };
  streak: number;
  providers: Record<string, { ok: boolean; name: string }>;
  profileSet: boolean;
};

const ICON: Record<string, typeof Layers> = { review: Layers, weak: AlertTriangle, conversation: MessagesSquare, listening: Headphones, speaking: Mic, material: FolderOpen, audio: AudioLines };
const TIMES = [5, 10, 15, 20, 30, 60];
const LEVELS: [string, string][] = [["new", "새 단어"], ["learning", "학습 중"], ["familiar", "익숙함"], ["confident", "자신 있음"], ["mastered", "완전 습득"]];

export default function Home() {
  const [minutes, setMinutes] = useState<number | null>(null);
  useEffect(() => {
    try {
      const m = Number(localStorage.getItem("ml-minutes"));
      setMinutes(TIMES.includes(m) ? m : 15);
    } catch {
      setMinutes(15);
    }
  }, []);
  const { data, error, loading, reload } = useApi<Dash>(minutes ? `/api/dashboard?minutes=${minutes}` : null);
  const pick = (m: number) => {
    setMinutes(m);
    try {
      localStorage.setItem("ml-minutes", String(m));
    } catch {}
  };
  const today = new Date().toLocaleDateString("ko-KR", { month: "long", day: "numeric", weekday: "long" });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-sm text-muted">{today}</p>
          <h1 className="text-2xl font-semibold tracking-tight">오늘의 학습</h1>
        </div>
        <div className="flex gap-2">
          <Link href="/conversation"><Button variant="primary"><MessagesSquare className="size-4" />AI 회화 시작</Button></Link>
          <Link href="/driving"><Button><Car className="size-4" />드라이빙 모드</Button></Link>
        </div>
      </div>

      {error && <ErrorBox error={error} onRetry={reload} />}
      {data && !data.providers.llm.ok && (
        <Notice tone="warn">
          AI 기능(자료 분석·회화 리포트)이 아직 연결되지 않았습니다. 기본 단어 추출·복습·브라우저 음성은 바로 사용할 수 있습니다. <Link href="/settings" className="font-medium underline">설정 → 연결 상태</Link>
        </Notice>
      )}

      <Card>
        <SectionTitle sub="가능한 시간을 고르면 복습 우선순위와 최근 실수를 바탕으로 세션을 구성합니다.">오늘 몇 분 공부할 수 있나요?</SectionTitle>
        <Segmented value={minutes ?? 15} onChange={pick} options={TIMES.map((t) => ({ value: t, label: `${t}분` }))} />
        <div className="mt-4">
          {loading && !data ? (
            <Spinner />
          ) : (
            data && (
              <ol className="divide-y divide-line">
                {data.plan.map((s, i) => {
                  const Icon = ICON[s.type] || Layers;
                  return (
                    <li key={i}>
                      <Link href={s.href} className="flex items-center gap-3 py-3 hover:bg-blush-2 -mx-2 px-2 rounded-xl">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-blush text-rose-dark"><Icon className="size-[18px]" /></span>
                        <span className="min-w-0 flex-1">
                          <span className="block font-medium">{s.title}</span>
                          <span className="block text-[13px] text-muted">{s.reason}</span>
                        </span>
                        <Badge>{s.minutes}분</Badge>
                        <ArrowRight className="size-4 text-muted" />
                      </Link>
                    </li>
                  );
                })}
              </ol>
            )
          )}
        </div>
      </Card>

      {data && (
        <>
          {(data.continue.playlist || data.continue.conversation) && (
            <div className="grid gap-3 sm:grid-cols-2">
              {data.continue.playlist && (
                <Link href={`/driving?playlist=${data.continue.playlist.id}`}>
                  <Card className="flex items-center gap-3 hover:bg-blush-2">
                    <PlayCircle className="size-8 text-rose" />
                    <div className="min-w-0">
                      <div className="text-[13px] text-muted">이어 듣기</div>
                      <div className="truncate font-medium">{data.continue.playlist.title}</div>
                    </div>
                  </Card>
                </Link>
              )}
              {data.continue.conversation && (
                <Link href={`/conversation/${data.continue.conversation.id}`}>
                  <Card className="flex items-center gap-3 hover:bg-blush-2">
                    <MessagesSquare className="size-8 text-rose" />
                    <div className="min-w-0">
                      <div className="text-[13px] text-muted">피드백 리포트 확인하기</div>
                      <div className="truncate font-medium">{data.continue.conversation.title}</div>
                    </div>
                  </Card>
                </Link>
              )}
            </div>
          )}

          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <div className="text-[13px] text-muted">오늘 복습</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums">{data.due.due}<span className="ml-1 text-sm font-normal text-muted">개 예정</span></div>
              <div className="text-[13px] text-muted">새 항목 {data.due.fresh} · 약한 표현 {data.due.weak}</div>
              <Link href="/review" className="mt-3 inline-block"><Button size="sm" variant="soft">복습 시작</Button></Link>
            </Card>
            <Card>
              <div className="text-[13px] text-muted">이번 주 학습 시간</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums">{fmtMin(data.week.totalSeconds)}</div>
              <WeekBars byDay={data.week.byDay} />
            </Card>
            <Card>
              <div className="flex items-center gap-1 text-[13px] text-muted"><Flame className="size-4 text-rose" />연속 학습</div>
              <div className="mt-1 text-2xl font-semibold tabular-nums">{data.streak}<span className="ml-1 text-sm font-normal text-muted">일</span></div>
              <div className="text-[13px] text-muted">실제 학습 기록이 있는 날만 계산합니다.</div>
            </Card>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <SectionTitle action={<Link href="/vocabulary?weak=1" className="text-[13px] text-rose">전체</Link>}>약한 단어·표현</SectionTitle>
              {data.weak.length ? (
                <ul className="space-y-3">
                  {data.weak.map((w) => (
                    <li key={w.item_type + w.ref_id}><Zh zh={w.zh} pinyin={w.pinyin} ko={w.ko} size="sm" /></li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">복습에서 틀리거나 회화에서 교정된 표현이 여기에 모입니다.</p>
              )}
            </Card>
            <Card>
              <SectionTitle sub={`총 ${data.vocab.total}개 · 복습 결과로만 단계가 올라갑니다`}>단어 숙련도</SectionTitle>
              {data.vocab.total ? (
                <>
                  <div className="flex h-3 overflow-hidden rounded-full bg-[#f1ebe9]">
                    {LEVELS.map(([k], i) => (
                      <div key={k} style={{ width: `${(data.vocab.byLevel[k] / data.vocab.total) * 100}%`, background: ["#e7dcdc", "#e9c3c8", "#d8959f", "#c27482", "#94505b"][i] }} />
                    ))}
                  </div>
                  <ul className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-[13px]">
                    {LEVELS.map(([k, l]) => (
                      <li key={k} className="flex justify-between"><span className="text-muted">{l}</span><span className="tabular-nums">{data.vocab.byLevel[k]}</span></li>
                    ))}
                  </ul>
                  <div className="mt-3 border-t border-line pt-3 text-[13px] text-muted">
                    인식 {data.vocab.recognition} · 듣기 {data.vocab.listening} · <b className="text-ink">말하기 가능 {data.vocab.activeSpeaking}</b>
                  </div>
                </>
              ) : (
                <Empty title="아직 단어가 없습니다">자료를 올리고 분석하면 단어장이 채워집니다.</Empty>
              )}
            </Card>
          </div>

          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <SectionTitle action={<Link href="/materials" className="text-[13px] text-rose">전체</Link>}>최근 자료</SectionTitle>
              {data.materials.length ? (
                <ul className="space-y-2">
                  {data.materials.map((m) => (
                    <li key={m.id}>
                      <Link href={`/materials/${m.id}`} className="block rounded-lg hover:bg-blush-2 -mx-1 px-1 py-0.5">
                        <div className="truncate text-sm font-medium">{m.title}</div>
                        <div className="text-[12px] text-muted">{fmtDate(m.created_at)} · {m.status === "analyzed" ? `단어 ${m.counts?.vocab ?? 0}` : m.status === "new" ? "분석 전" : m.status}</div>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <Link href="/materials?new=1"><Button size="sm" variant="soft">첫 자료 올리기</Button></Link>
              )}
            </Card>
            <Card>
              <SectionTitle action={<Link href="/conversation" className="text-[13px] text-rose">전체</Link>}>최근 AI 회화</SectionTitle>
              {data.conversations.length ? (
                <ul className="space-y-2">
                  {data.conversations.map((c) => (
                    <li key={c.id}>
                      <Link href={`/conversation/${c.id}`} className="block rounded-lg hover:bg-blush-2 -mx-1 px-1 py-0.5">
                        <div className="truncate text-sm font-medium">{c.title}</div>
                        <div className="text-[12px] text-muted">{relTime(c.started_at)} · {fmtMin(c.duration_sec)} {c.status === "reported" && "· 리포트"}</div>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">아직 회화 기록이 없습니다.</p>
              )}
            </Card>
            <Card>
              <SectionTitle action={<Link href="/audio" className="text-[13px] text-rose">전체</Link>}>최근 오디오</SectionTitle>
              {data.playlists.length ? (
                <ul className="space-y-2">
                  {data.playlists.map((p) => (
                    <li key={p.id}>
                      <Link href={`/driving?playlist=${p.id}`} className="block rounded-lg hover:bg-blush-2 -mx-1 px-1 py-0.5">
                        <div className="truncate text-sm font-medium">{p.title}</div>
                        <div className="text-[12px] text-muted">{p.duration_sec ? fmtMin(p.duration_sec) : "브라우저 음성"} · {fmtDate(p.created_at)}</div>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-sm text-muted">오디오 스튜디오나 드라이빙 모드에서 만든 플레이리스트가 표시됩니다.</p>
              )}
            </Card>
          </div>

          <Card>
            <SectionTitle sub="최근 7일 실제 기록 기준">듣기·말하기 연습</SectionTitle>
            <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
              {[
                ["듣기", (data.week.byType.listening || 0) + (data.week.byType.audio || 0)],
                ["드라이빙", data.week.byType.driving || 0],
                ["AI 회화", data.week.byType.conversation || 0],
                ["말하기·발음", data.week.byType.speaking || 0],
              ].map(([l, s]) => (
                <div key={l as string}>
                  <div className="text-[13px] text-muted">{l}</div>
                  <div className={cx("text-lg font-semibold tabular-nums", !s && "text-[#c2b8bb]")}>{fmtMin(s as number)}</div>
                </div>
              ))}
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

function WeekBars({ byDay }: { byDay: Record<string, Record<string, number>> }) {
  const days = Object.entries(byDay);
  const totals = days.map(([, v]) => Object.values(v).reduce((a, b) => a + b, 0));
  const max = Math.max(60, ...totals);
  return (
    <div className="mt-3 flex h-12 items-end gap-1.5" aria-label="최근 7일 학습 시간">
      {days.map(([d], i) => (
        <div key={d} className="flex flex-1 flex-col items-center gap-1" title={`${d}: ${fmtMin(totals[i])}`}>
          <div className="w-full rounded-sm bg-rose/70" style={{ height: `${Math.max(totals[i] ? 6 : 2, (totals[i] / max) * 36)}px`, opacity: totals[i] ? 1 : 0.25 }} />
          <span className="text-[10px] text-muted">{"일월화수목금토"[new Date(d).getDay()]}</span>
        </div>
      ))}
    </div>
  );
}
