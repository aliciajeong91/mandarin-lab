"use client";
import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Mic, Eye, RotateCcw, Timer, Layers, AlertTriangle } from "lucide-react";
import { api, useApi, fmtMin } from "@/lib/client";
import { Button, Card, PageHeader, Segmented, Spinner, ErrorBox, Empty, Badge, Notice, SectionTitle, useToast, cx } from "@/components/ui";
import { Zh, SpeakButton, ShowToggles, speak, stopSpeaking } from "@/components/zh";

type Fmt = "zh_ko" | "ko_zh" | "audio_meaning" | "meaning_speak" | "cloze" | "listening_recall";
type Card_ = {
  id: string;
  item_type: string;
  ref_id: string;
  source: string;
  reps: number;
  lapses: number;
  priority: number;
  front: { zh: string; pinyin: string; ko: string; en?: string; example?: string | null; example_pinyin?: string | null; example_ko?: string | null; extra?: string | null };
  intervals: Record<"1" | "2" | "3" | "4", string>;
};
type ReviewData = { queue: Card_[]; counts: { due: number; fresh: number; weak: number }; stats: { reviews: number; accuracy: number | null } };

const FORMATS: { value: Fmt; label: string; desc: string }[] = [
  { value: "zh_ko", label: "중→한", desc: "중국어를 보고 뜻 떠올리기" },
  { value: "ko_zh", label: "한→중", desc: "한국어를 보고 중국어 떠올리기" },
  { value: "audio_meaning", label: "듣고 뜻", desc: "소리만 듣고 뜻 떠올리기" },
  { value: "meaning_speak", label: "뜻→말하기", desc: "뜻을 보고 소리 내어 말하기" },
  { value: "cloze", label: "빈칸", desc: "예문 속 빈칸 채우기" },
  { value: "listening_recall", label: "듣고 따라 말하기", desc: "듣고 중국어 그대로 떠올리기" },
];
const ROTATION: Fmt[] = ["zh_ko", "ko_zh", "audio_meaning", "cloze", "meaning_speak", "listening_recall"];
const TYPE_KO: Record<string, string> = { vocab: "단어", correction: "교정", grammar: "문법" };
const SOURCE_KO: Record<string, string> = { material: "자료", manual: "직접 추가", conversation: "회화", quiz: "퀴즈", listening: "듣기", pronunciation: "발음", recall: "떠올리지 못한 표현" };
const RATINGS: { r: 1 | 2 | 3 | 4; label: string; cls: string }[] = [
  { r: 1, label: "다시", cls: "border-[#f0d3d0] text-bad hover:bg-[#fdf3f2]" },
  { r: 2, label: "어려움", cls: "border-line text-warn hover:bg-[#fcf7ec]" },
  { r: 3, label: "알맞음", cls: "border-line text-ok hover:bg-[#eef6f1]" },
  { r: 4, label: "쉬움", cls: "border-line text-[#3f6e7d] hover:bg-[#eef5f7]" },
];

/** Pick a format the card can actually support (cloze needs the word inside its example). */
function supported(c: Card_, f: Fmt): Fmt {
  if (f === "cloze" && !(c.front.example && c.front.example.includes(c.front.zh) && c.front.example !== c.front.zh)) return c.front.ko ? "ko_zh" : "zh_ko";
  if ((f === "ko_zh" || f === "meaning_speak") && !c.front.ko) return "zh_ko";
  if (f === "audio_meaning" && !c.front.ko) return "listening_recall";
  return f;
}

export default function ReviewPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Review />
    </Suspense>
  );
}

function Review() {
  const sp = useSearchParams();
  const conv = sp.get("conversation");
  const [weakOnly, setWeakOnly] = useState(sp.get("weak") === "1");
  const [limitMin, setLimitMin] = useState<number>(0);
  const [mode, setMode] = useState<"auto" | Fmt>("auto");
  const url = `/api/review?limit=100${weakOnly ? "&weak=1" : ""}${conv ? `&conversation=${conv}` : ""}`;
  const { data, error, loading, reload } = useApi<ReviewData>(url);
  const [session, setSession] = useState<{ queue: Card_[]; started: number } | null>(null);

  if (session)
    return (
      <Session
        queue={session.queue}
        mode={mode}
        limitMs={limitMin ? limitMin * 60000 : 0}
        onExit={() => {
          setSession(null);
          reload();
        }}
      />
    );

  return (
    <div className="space-y-5">
      <PageHeader title="스마트 복습" sub="FSRS 간격 반복 — 실제 복습 결과로 다음 복습일이 정해집니다." />
      {error && <ErrorBox error={error} onRetry={reload} />}
      {conv && <Notice>이 회화에서 저장한 교정 표현만 퀴즈로 복습합니다. <Link href="/review" className="font-medium underline">전체 복습으로</Link></Notice>}
      {loading && !data ? (
        <Spinner />
      ) : (
        data && (
          <>
            <div className="grid grid-cols-3 gap-3">
              <Card><div className="text-[13px] text-muted">복습 예정</div><div className="text-2xl font-semibold tabular-nums">{data.counts.due}</div></Card>
              <Card><div className="text-[13px] text-muted">새 항목</div><div className="text-2xl font-semibold tabular-nums">{data.counts.fresh}</div></Card>
              <Card><div className="flex items-center gap-1 text-[13px] text-muted"><AlertTriangle className="size-3.5" />약한 표현</div><div className="text-2xl font-semibold tabular-nums">{data.counts.weak}</div></Card>
            </div>

            <Card className="space-y-4">
              <div>
                <SectionTitle>범위</SectionTitle>
                <Segmented value={weakOnly ? "weak" : "all"} onChange={(v) => setWeakOnly(v === "weak")} options={[{ value: "all", label: "전체 예정 항목" }, { value: "weak", label: "약한 표현만" }]} />
              </div>
              <div>
                <SectionTitle sub="시간이 끝나면 새 카드를 더 내지 않습니다.">시간 제한</SectionTitle>
                <Segmented value={limitMin} onChange={setLimitMin} options={[{ value: 0, label: "제한 없음" }, ...[5, 10, 15, 20].map((m) => ({ value: m, label: `${m}분` }))]} />
              </div>
              <div>
                <SectionTitle sub="자동은 카드마다 형식을 바꿔 인식·듣기·말하기를 골고루 훈련합니다.">복습 형식</SectionTitle>
                <Segmented value={mode} onChange={setMode} options={[{ value: "auto", label: "자동" }, ...FORMATS.map((f) => ({ value: f.value, label: f.label }))]} />
                {mode !== "auto" && <p className="mt-1 text-[13px] text-muted">{FORMATS.find((f) => f.value === mode)?.desc}</p>}
              </div>
              <div className="flex items-center justify-between gap-3 border-t border-line pt-4">
                <div className="text-sm text-muted">
                  {data.queue.length}개 준비됨{data.stats.reviews ? ` · 최근 7일 ${data.stats.reviews}회, 정답률 ${Math.round((data.stats.accuracy ?? 0) * 100)}%` : ""}
                </div>
                <Button variant="primary" size="lg" disabled={!data.queue.length} onClick={() => setSession({ queue: data.queue, started: Date.now() })}>
                  <Layers className="size-4" />복습 시작
                </Button>
              </div>
            </Card>

            {!data.queue.length && (
              <Empty
                title={weakOnly ? "지금 복습할 약한 표현이 없습니다" : "지금 복습할 항목이 없습니다"}
                action={
                  <div className="flex gap-2">
                    <Link href="/materials"><Button size="sm" variant="soft">자료 올리기</Button></Link>
                    <Link href="/vocabulary"><Button size="sm">단어장</Button></Link>
                  </div>
                }
              >
                자료에서 단어를 승인하거나, 회화 교정을 저장하면 복습 항목이 생깁니다.
              </Empty>
            )}
          </>
        )
      )}
    </div>
  );
}

function Session({ queue, mode, limitMs, onExit }: { queue: Card_[]; mode: "auto" | Fmt; limitMs: number; onExit: () => void }) {
  const toast = useToast();
  const startedAt = useRef(Date.now());
  const [cards, setCards] = useState<Card_[]>(queue);
  const [i, setI] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState<{ rating: number }[]>([]);
  const [done, setDone] = useState(false);
  const [now, setNow] = useState(Date.now());
  const cardStart = useRef(Date.now());
  const card = cards[i];
  const fmt: Fmt = useMemo(() => (card ? supported(card, mode === "auto" ? ROTATION[i % ROTATION.length] : mode) : "zh_ko"), [card, mode, i]);

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => {
    cardStart.current = Date.now();
    setRevealed(false);
    if (card && (fmt === "audio_meaning" || fmt === "listening_recall")) speak(card.front.zh).catch(() => {});
    return () => stopSpeaking();
  }, [card, fmt]);

  const timeUp = limitMs > 0 && now - startedAt.current >= limitMs;

  const rate = useCallback(
    async (r: 1 | 2 | 3 | 4) => {
      if (!card || busy) return;
      setBusy(true);
      try {
        await api("/api/review", { body: { id: card.id, rating: r, format: fmt, durationMs: Date.now() - cardStart.current } });
        setResults((x) => [...x, { rating: r }]);
        // "Again" cards come back once more at the end of this session.
        let next = cards;
        if (r === 1 && cards.filter((c) => c.id === card.id).length < 2) next = [...cards, card];
        setCards(next);
        const over = limitMs > 0 && Date.now() - startedAt.current >= limitMs;
        if (i + 1 >= next.length || over) setDone(true);
        else setI(i + 1);
      } catch (e) {
        toast((e as Error).message, "bad");
      } finally {
        setBusy(false);
      }
    },
    [card, busy, fmt, cards, i, limitMs, toast]
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (done || (e.target as HTMLElement)?.closest("input,textarea")) return;
      if (e.code === "Space") {
        e.preventDefault();
        setRevealed(true);
      } else if (revealed && ["1", "2", "3", "4"].includes(e.key)) rate(Number(e.key) as 1 | 2 | 3 | 4);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [revealed, rate, done]);

  const elapsed = Math.round((Date.now() - startedAt.current) / 1000);
  if (done || !card) {
    const again = results.filter((r) => r.rating === 1).length;
    const good = results.filter((r) => r.rating >= 3).length;
    return (
      <div className="mx-auto max-w-xl space-y-5">
        <PageHeader title="복습 완료" />
        <Card className="grid grid-cols-3 gap-4 text-center">
          <div><div className="text-[13px] text-muted">복습한 카드</div><div className="text-2xl font-semibold tabular-nums">{results.length}</div></div>
          <div><div className="text-[13px] text-muted">다시</div><div className="text-2xl font-semibold tabular-nums">{again}</div></div>
          <div><div className="text-[13px] text-muted">걸린 시간</div><div className="text-2xl font-semibold tabular-nums">{fmtMin(elapsed)}</div></div>
        </Card>
        {results.length > 0 && <p className="text-center text-sm text-muted">알맞음·쉬움 {good}개 ({Math.round((good / results.length) * 100)}%). 틀린 항목은 약한 표현으로 표시되어 회화와 드라이빙 재생목록에 다시 등장합니다.</p>}
        <div className="flex justify-center gap-2">
          <Button variant="primary" onClick={onExit}>처음으로</Button>
          {again > 0 && <Link href="/driving"><Button>틀린 표현 듣기</Button></Link>}
        </div>
      </div>
    );
  }

  const f = card.front;
  const progress = (i / cards.length) * 100;
  const clozeText = fmt === "cloze" && f.example ? f.example.split(f.zh).join("＿＿") : null;

  return (
    <div className="mx-auto max-w-xl space-y-4">
      <div className="flex items-center justify-between gap-3">
        <button onClick={() => (results.length ? setDone(true) : onExit())} className="text-sm text-muted hover:text-ink">← 종료</button>
        <ShowToggles />
      </div>
      <div className="flex items-center gap-3 text-[13px] text-muted">
        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#efe8e6]" role="progressbar" aria-valuenow={i} aria-valuemax={cards.length} aria-label="진행">
          <div className="h-full bg-rose transition-all" style={{ width: `${progress}%` }} />
        </div>
        <span className="tabular-nums">{i + 1}/{cards.length}</span>
        {limitMs > 0 && (
          <span className={cx("flex items-center gap-1 tabular-nums", timeUp && "text-bad")}>
            <Timer className="size-3.5" />
            {timeUp ? "시간 종료" : fmtMin(Math.max(0, (limitMs - (now - startedAt.current)) / 1000))}
          </span>
        )}
      </div>

      <Card className="min-h-[300px] space-y-5 p-5 sm:p-7">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge>{TYPE_KO[card.item_type] || card.item_type}</Badge>
          <Badge>{SOURCE_KO[card.source] || card.source}</Badge>
          {card.priority > 0 && <Badge tone="bad">약한 표현</Badge>}
          {card.reps === 0 && <Badge tone="rose">새 항목</Badge>}
          <span className="ml-auto text-[12px] text-muted">{FORMATS.find((x) => x.value === fmt)?.desc}</span>
        </div>

        {/* Front */}
        <div className="flex min-h-[120px] flex-col items-center justify-center text-center">
          {fmt === "zh_ko" && <div className="zh text-4xl font-medium" lang="zh-CN">{f.zh}</div>}
          {(fmt === "ko_zh" || fmt === "meaning_speak") && (
            <>
              <div className="text-2xl font-medium">{f.ko}</div>
              <p className="mt-2 text-sm text-muted">{fmt === "meaning_speak" ? "중국어로 소리 내어 말해 보세요." : "중국어로 어떻게 말할까요?"}</p>
              {fmt === "meaning_speak" && !revealed && <SpeechCheck target={f.zh} />}
            </>
          )}
          {(fmt === "audio_meaning" || fmt === "listening_recall") && (
            <>
              <SpeakButton text={f.zh} className="size-14 [&_svg]:size-7 bg-blush" label="다시 듣기" />
              <p className="mt-3 text-sm text-muted">{fmt === "audio_meaning" ? "듣고 뜻을 떠올려 보세요." : "들은 문장을 그대로 따라 말해 보세요."}</p>
              <div className="mt-2 flex gap-1">
                {[0.75, 1].map((r) => (
                  <Button key={r} size="sm" variant="ghost" onClick={() => speak(f.zh, "zh", r)}>{r}x</Button>
                ))}
              </div>
            </>
          )}
          {fmt === "cloze" && clozeText && (
            <>
              <div className="zh text-2xl leading-relaxed" lang="zh-CN">{clozeText}</div>
              {f.example_ko && <div className="mt-2 text-sm text-muted">{f.example_ko}</div>}
              <p className="mt-2 text-[13px] text-muted">빈칸 힌트: {f.ko}</p>
            </>
          )}
        </div>

        {/* Back */}
        {revealed ? (
          <div className="space-y-4 border-t border-line pt-5">
            <Zh zh={f.zh} pinyin={f.pinyin} ko={f.ko} en={f.en} size="lg" forceHanzi />
            {f.example && f.example !== f.zh && (
              <div className="rounded-xl bg-blush-2 p-3">
                <Zh zh={f.example} pinyin={f.example_pinyin} ko={f.example_ko} size="sm" forceHanzi />
              </div>
            )}
            {f.extra && <p className="whitespace-pre-line text-[13.5px] text-muted">{f.extra}</p>}
          </div>
        ) : (
          <div className="flex justify-center pt-2">
            <Button size="lg" variant="soft" onClick={() => setRevealed(true)}><Eye className="size-4" />정답 보기 <kbd className="ml-1 hidden text-[11px] text-muted sm:inline">Space</kbd></Button>
          </div>
        )}
      </Card>

      {revealed && (
        <div className="grid grid-cols-4 gap-2" role="group" aria-label="평가">
          {RATINGS.map((x) => (
            <button
              key={x.r}
              disabled={busy}
              onClick={() => rate(x.r)}
              className={cx("flex h-16 flex-col items-center justify-center rounded-xl border bg-surface font-medium transition-colors disabled:opacity-50", x.cls)}
            >
              {x.label}
              <span className="text-[11.5px] font-normal text-muted">{card.intervals[String(x.r) as "1"]} <span className="hidden sm:inline">· {x.r}</span></span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

type SR = { lang: string; interimResults: boolean; maxAlternatives: number; start: () => void; stop: () => void; onresult: (e: { results: { 0: { transcript: string } }[] }) => void; onerror: () => void; onend: () => void };

/** Optional browser speech recognition to compare what you said with the target. No scores are claimed. */
function SpeechCheck({ target }: { target: string }) {
  const [heard, setHeard] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [unsupported, setUnsupported] = useState(false);
  const recRef = useRef<SR | null>(null);
  useEffect(() => {
    setHeard(null);
    return () => recRef.current?.stop();
  }, [target]);
  const start = () => {
    const W = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
    const C = W.SpeechRecognition || W.webkitSpeechRecognition;
    if (!C) return setUnsupported(true);
    const r = new C();
    r.lang = "zh-CN";
    r.interimResults = false;
    r.maxAlternatives = 1;
    r.onresult = (e) => setHeard(e.results[0][0].transcript);
    r.onerror = () => setListening(false);
    r.onend = () => setListening(false);
    recRef.current = r;
    setListening(true);
    r.start();
  };
  const norm = (s: string) => s.replace(/[\s，。！？,.!?、]/g, "");
  return (
    <div className="mt-4 flex flex-col items-center gap-2">
      <Button size="sm" variant={listening ? "primary" : "secondary"} onClick={listening ? () => recRef.current?.stop() : start} aria-pressed={listening}>
        <Mic className="size-4" />{listening ? "듣는 중… (누르면 중지)" : "말하고 인식 결과 확인"}
      </Button>
      {unsupported && <p className="text-[12px] text-muted">이 브라우저는 음성 인식을 지원하지 않습니다. 소리 내어 말한 뒤 정답을 확인하세요.</p>}
      {heard !== null && (
        <p className="text-sm">
          인식된 문장: <span className="zh font-medium">{heard || "(인식 안 됨)"}</span>{" "}
          {heard && (norm(heard).includes(norm(target)) ? <Badge tone="ok">목표 표현 포함</Badge> : <Badge>목표 표현과 다름</Badge>)}
        </p>
      )}
      {heard !== null && <p className="text-[11.5px] text-muted">브라우저 음성 인식 결과일 뿐 발음·성조 평가는 아닙니다.</p>}
      {heard !== null && (
        <button className="flex items-center gap-1 text-[12px] text-muted" onClick={() => setHeard(null)}><RotateCcw className="size-3" />다시</button>
      )}
    </div>
  );
}
