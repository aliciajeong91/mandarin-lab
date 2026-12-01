"use client";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { Play, Square, Repeat, Eye, EyeOff, BookmarkPlus, Check, ChevronRight, RotateCcw } from "lucide-react";
import { api, useApi } from "@/lib/client";
import { Button, Card, PageHeader, Segmented, Spinner, ErrorBox, Empty, Badge, Input, Notice, Toggle, useToast, cx, OriginBadge } from "@/components/ui";
import { ShowToggles, Zh, useShow } from "@/components/zh";
import { charDiff, segmentZh, shuffle, playZh, stopAll, wasCancelled, sleep } from "./lib";

type Sent = { id: string; material_id?: string; zh: string; pinyin?: string | null; ko?: string | null; origin?: string };
type LItem = Sent & { question_ko: string; answer_ko: string };
type Dialogue = { id: string; material_id: string; title: string; lines: { speaker: string; zh: string; pinyin?: string; ko?: string }[]; origin: string };
type Data = {
  sentences: Sent[];
  listening: LItem[];
  dialogues: Dialogue[];
  corrections: { id: string; zh: string; pinyin: string | null; ko: string | null }[];
  vocabWords: string[];
  adaptive: { avgAccuracy: number | null; suggestedRate: number; samples: number };
  materials: { id: string; title: string }[];
};
type Mode = "sentences" | "dialogue" | "dictation" | "questions" | "cloze" | "keywords" | "shadowing";
const MODES: { value: Mode; label: string }[] = [
  { value: "sentences", label: "문장별" },
  { value: "dialogue", label: "대화" },
  { value: "dictation", label: "받아쓰기" },
  { value: "questions", label: "이해 문제" },
  { value: "cloze", label: "빈칸" },
  { value: "keywords", label: "핵심어" },
  { value: "shadowing", label: "쉐도잉" },
];
const RATES = [0.5, 0.75, 0.9, 1, 1.25, 1.5];

export default function ListeningPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Listening />
    </Suspense>
  );
}

function Listening() {
  const sp = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const mats = sp.getAll("material").filter(Boolean);
  const conv = sp.get("conversation");
  const qs = new URLSearchParams();
  mats.forEach((m) => qs.append("material", m));
  if (conv) qs.set("conversation", conv);
  const { data, error, loading, reload } = useApi<Data>(`/api/listening?${qs.toString()}`);
  const [mode, setMode] = useState<Mode>("sentences");
  const [rate, setRate] = useState(1);
  const [slow, setSlow] = useState(false);
  const rateSet = useRef(false);
  useEffect(() => {
    if (data && !rateSet.current) {
      rateSet.current = true;
      setRate(RATES.reduce((b, r) => (Math.abs(r - data.adaptive.suggestedRate) < Math.abs(b - data.adaptive.suggestedRate) ? r : b), 1));
    }
  }, [data]);
  const eff = slow ? Math.max(0.5, rate * 0.75) : rate;

  // Results actually answered in this set → accuracy for adaptive difficulty.
  const results = useRef<number[]>([]);
  const started = useRef(Date.now());
  const logged = useRef(false);
  const record = (score: number) => results.current.push(score);

  const pool: Sent[] = useMemo(() => {
    if (!data) return [];
    const seen = new Set<string>();
    return [...data.sentences, ...data.corrections.map((c) => ({ ...c, origin: "conversation" })), ...data.listening].filter((s) => s.zh && !seen.has(s.zh) && (seen.add(s.zh), true));
  }, [data]);

  const finish = async (silent = false) => {
    const seconds = Math.round((Date.now() - started.current) / 1000);
    const answered = results.current.length;
    const accuracy = answered ? results.current.reduce((a, b) => a + b, 0) / answered : undefined;
    const body = { type: "listening", seconds, meta: { materialId: mats[0] || null, conversationId: conv, accuracy, answered, rate: eff, mode } };
    if (silent) {
      if (seconds >= 15 && !logged.current) navigator.sendBeacon?.("/api/activity", new Blob([JSON.stringify(body)], { type: "application/json" }));
      return;
    }
    try {
      await api("/api/activity", { body });
      toast(accuracy !== undefined ? `세트 완료 · 정답률 ${Math.round(accuracy * 100)}% (${answered}문항)` : `세트 완료 · ${Math.round(seconds / 60)}분 기록`);
      results.current = [];
      started.current = Date.now();
      logged.current = false;
      reload();
    } catch (e) {
      toast((e as Error).message, "bad");
    }
  };
  const finishRef = useRef(finish);
  finishRef.current = finish;
  useEffect(() => () => {
    stopAll();
    finishRef.current(true);
  }, []);

  const saveHard = async (s: { zh: string; ko?: string | null; pinyin?: string | null }) => {
    try {
      await api("/api/vocab", { body: { hanzi: s.zh, ko: s.ko || "", pinyin: s.pinyin || undefined, weak: 1, origin: "manual", notes: "듣기에서 어려웠던 표현" } });
      toast("단어장·약한 표현에 저장했습니다");
    } catch (e) {
      toast((e as Error).message, "bad");
    }
  };

  const toggleMat = (id: string) => {
    const next = mats.includes(id) ? mats.filter((m) => m !== id) : [...mats, id];
    const q = new URLSearchParams();
    next.forEach((m) => q.append("material", m));
    if (conv) q.set("conversation", conv);
    rateSet.current = true;
    router.replace(`/listening?${q.toString()}`);
  };

  return (
    <div className="space-y-4">
      <PageHeader title="듣기" sub="업로드한 자료와 회화 교정으로 만든 맞춤 듣기 연습" action={<ShowToggles />} />
      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data && <Spinner />}
      {data && (
        <>
          <Card className="space-y-3">
            <div>
              <div className="mb-1.5 text-[13px] font-medium text-muted">자료 선택 {mats.length ? `(${mats.length})` : "(전체)"}</div>
              {data.materials.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {data.materials.map((m) => (
                    <button key={m.id} onClick={() => toggleMat(m.id)} className={cx("rounded-full border px-3 py-1 text-[13px]", mats.includes(m.id) ? "border-rose bg-blush text-rose-dark" : "border-line bg-surface text-muted hover:text-ink")}>
                      {m.title}
                    </button>
                  ))}
                  {conv && <Badge tone="rose">회화 교정 포함</Badge>}
                </div>
              ) : (
                <p className="text-sm text-muted">분석된 자료가 없습니다. <Link href="/materials" className="text-rose underline">자료 올리기</Link></p>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <Segmented value={rate} onChange={setRate} options={RATES.map((r) => ({ value: r, label: `${r}x` }))} />
              <Toggle checked={slow} onChange={setSlow} label="느리게 (×0.75)" />
            </div>
            <p className="text-[12.5px] text-muted">
              추천 속도 {data.adaptive.suggestedRate}x —{" "}
              {data.adaptive.samples ? `최근 정답률 기반 (최근 ${data.adaptive.samples}세트 평균 ${Math.round((data.adaptive.avgAccuracy ?? 0) * 100)}%)` : "아직 채점 기록이 없어 기본값입니다. 받아쓰기·빈칸·이해 문제를 풀면 속도가 자동 조정됩니다."}
            </p>
          </Card>

          <div className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
            <Segmented value={mode} onChange={(m) => { stopAll(); setMode(m); }} options={MODES} className="flex-nowrap" />
          </div>

          {!pool.length && !data.dialogues.length ? (
            <Empty title="듣기 연습할 문장이 없습니다" action={<Link href="/materials"><Button variant="soft">자료 올리고 분석하기</Button></Link>}>
              자료를 분석하면 원문 문장과 AI 듣기 문제가 여기에 나타납니다.
            </Empty>
          ) : (
            <>
              {mode === "sentences" && <SentenceMode pool={pool} rate={eff} onSave={saveHard} />}
              {mode === "dialogue" && <DialogueMode dialogues={data.dialogues} rate={eff} />}
              {mode === "dictation" && <DictationMode pool={pool} rate={eff} onResult={record} onSave={saveHard} />}
              {mode === "questions" && <QuestionMode items={data.listening} rate={eff} onResult={record} />}
              {mode === "cloze" && <ClozeMode pool={pool} words={data.vocabWords} rate={eff} onResult={record} />}
              {mode === "keywords" && <KeywordMode pool={pool} words={data.vocabWords} rate={eff} onResult={record} />}
              {mode === "shadowing" && <ShadowMode pool={pool} rate={eff} />}
            </>
          )}

          <div className="flex justify-end">
            <Button variant="primary" onClick={() => finish()}><Check className="size-4" />세트 마치고 기록</Button>
          </div>
        </>
      )}
    </div>
  );
}

// ---------------- Sentence-by-sentence ----------------
function SentenceMode({ pool, rate, onSave }: { pool: Sent[]; rate: number; onSave: (s: Sent) => void }) {
  const [hide, setHide] = useState(true);
  const [revealed, setRevealed] = useState<Set<string>>(new Set());
  const [repeat, setRepeat] = useState(2);
  const [gap, setGap] = useState(1500);
  const [playing, setPlaying] = useState<number | null>(null);
  const [auto, setAuto] = useState(false);

  const playOne = async (i: number, times = 1) => {
    setPlaying(i);
    for (let k = 0; k < times; k++) {
      await playZh(pool[i].zh, rate);
      if (wasCancelled()) break;
      if (k < times - 1) await sleep(gap);
    }
    setPlaying(null);
  };
  const playAll = async () => {
    setAuto(true);
    for (let i = 0; i < pool.length; i++) {
      setPlaying(i);
      document.getElementById(`s-${i}`)?.scrollIntoView({ block: "nearest", behavior: "smooth" });
      for (let k = 0; k < repeat; k++) {
        await playZh(pool[i].zh, rate);
        if (wasCancelled()) break;
        await sleep(gap);
      }
      if (wasCancelled()) break;
    }
    setPlaying(null);
    setAuto(false);
  };
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center gap-3">
        {auto ? (
          <Button variant="primary" onClick={() => { stopAll(); setAuto(false); setPlaying(null); }}><Square className="size-4" />정지</Button>
        ) : (
          <Button variant="primary" onClick={playAll}><Play className="size-4" />전체 자동 재생</Button>
        )}
        <label className="flex items-center gap-1.5 text-sm text-muted">반복
          <select value={repeat} onChange={(e) => setRepeat(Number(e.target.value))} className="h-8 rounded-lg border border-line bg-surface px-2 text-ink">{[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}회</option>)}</select>
        </label>
        <label className="flex items-center gap-1.5 text-sm text-muted">간격
          <select value={gap} onChange={(e) => setGap(Number(e.target.value))} className="h-8 rounded-lg border border-line bg-surface px-2 text-ink">{[500, 1000, 1500, 2000, 3000, 5000].map((n) => <option key={n} value={n}>{n / 1000}초</option>)}</select>
        </label>
        <Toggle checked={hide} onChange={setHide} label="자막 숨기기" />
      </div>
      <ul className="divide-y divide-line">
        {pool.map((s, i) => {
          const shown = !hide || revealed.has(s.id);
          return (
            <li key={s.id} id={`s-${i}`} className={cx("flex items-start gap-2 py-3", playing === i && "bg-blush-2 -mx-2 px-2 rounded-xl")}>
              <button onClick={() => playOne(i)} aria-label="재생" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-blush text-rose-dark"><Play className="size-4" /></button>
              <button onClick={() => playOne(i, repeat)} aria-label={`${repeat}회 반복`} title={`${repeat}회 반복`} className="flex size-10 shrink-0 items-center justify-center rounded-full text-muted hover:bg-blush-2"><Repeat className="size-4" /></button>
              <div className="min-w-0 flex-1">
                {shown ? <Zh zh={s.zh} pinyin={s.pinyin} ko={s.ko} size="sm" speak={false} /> : <div className="pt-2 text-sm text-[#c2b8bb]">· · · (자막 숨김)</div>}
                {s.origin && shown && <div className="mt-1"><OriginBadge origin={s.origin} /></div>}
              </div>
              {hide && (
                <button onClick={() => setRevealed((r) => new Set(r).add(s.id))} aria-label="자막 보기" className="p-2 text-muted"><Eye className="size-4" /></button>
              )}
              <button onClick={() => onSave(s)} aria-label="어려운 표현 저장" title="어려운 표현 저장" className="p-2 text-muted hover:text-rose"><BookmarkPlus className="size-4" /></button>
            </li>
          );
        })}
      </ul>
    </Card>
  );
}

// ---------------- Dialogue ----------------
function DialogueMode({ dialogues, rate }: { dialogues: Dialogue[]; rate: number }) {
  const [idx, setIdx] = useState(0);
  const [hide, setHide] = useState(false);
  const [line, setLine] = useState<number | null>(null);
  if (!dialogues.length) return <Empty title="대화 듣기 자료가 없습니다">AI 분석을 실행한 자료에는 실제 업무 상황 대화가 생성됩니다.</Empty>;
  const d = dialogues[Math.min(idx, dialogues.length - 1)];
  const speakers = [...new Set(d.lines.map((l) => l.speaker))];
  const playLine = (i: number) => playZh(d.lines[i].zh, rate, speakers.indexOf(d.lines[i].speaker));
  const playAll = async () => {
    for (let i = 0; i < d.lines.length; i++) {
      setLine(i);
      await playLine(i);
      if (wasCancelled()) break;
      await sleep(500);
    }
    setLine(null);
  };
  return (
    <Card className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <select value={idx} onChange={(e) => { stopAll(); setIdx(Number(e.target.value)); }} className="h-10 rounded-xl border border-line bg-surface px-3 text-sm">
          {dialogues.map((x, i) => <option key={x.id} value={i}>{x.title}</option>)}
        </select>
        {line !== null ? <Button onClick={() => { stopAll(); setLine(null); }}><Square className="size-4" />정지</Button> : <Button variant="primary" onClick={playAll}><Play className="size-4" />전체 대화 듣기</Button>}
        <Toggle checked={hide} onChange={setHide} label="자막 숨기기" />
        <OriginBadge origin={d.origin} />
      </div>
      <ul className="space-y-2">
        {d.lines.map((l, i) => {
          const sIdx = speakers.indexOf(l.speaker);
          return (
            <li key={i} className={cx("flex gap-2", sIdx % 2 ? "flex-row-reverse text-right" : "")}>
              <button onClick={() => { setLine(i); playLine(i).then(() => setLine(null)); }} className={cx("max-w-[85%] rounded-2xl px-3 py-2 text-left", sIdx % 2 ? "bg-blush" : "bg-[#f3efed]", line === i && "ring-2 ring-rose")}>
                <div className="mb-0.5 text-[11.5px] font-medium text-muted">{l.speaker}</div>
                {hide ? <div className="text-sm text-[#b5abae]">· · ·</div> : <Zh zh={l.zh} pinyin={l.pinyin} ko={l.ko} size="sm" speak={false} />}
              </button>
            </li>
          );
        })}
      </ul>
      <p className="text-[12px] text-muted">TTS가 설정되어 있으면 화자마다 다른 목소리로 재생됩니다. 브라우저 음성 대체 시에는 같은 목소리일 수 있습니다.</p>
    </Card>
  );
}

// ---------------- Dictation ----------------
function DictationMode({ pool, rate, onResult, onSave }: { pool: Sent[]; rate: number; onResult: (s: number) => void; onSave: (s: Sent) => void }) {
  const order = useMemo(() => shuffle(pool.filter((s) => s.zh.length <= 60)), [pool]);
  const [i, setI] = useState(0);
  const [text, setText] = useState("");
  const [res, setRes] = useState<ReturnType<typeof charDiff> | null>(null);
  const [scores, setScores] = useState<number[]>([]);
  const s = order[i % Math.max(1, order.length)];
  if (!s) return <Empty title="받아쓰기 문장이 없습니다" />;
  const check = () => {
    const r = charDiff(s.zh, text);
    setRes(r);
    setScores((x) => [...x, r.score]);
    onResult(r.score);
  };
  const next = () => {
    setI(i + 1);
    setText("");
    setRes(null);
    setTimeout(() => playZh(order[(i + 1) % order.length].zh, rate), 100);
  };
  return (
    <Card className="space-y-4">
      <div className="flex items-center justify-between text-[13px] text-muted">
        <span>{(i % order.length) + 1} / {order.length}</span>
        {scores.length > 0 && <span>평균 {Math.round((scores.reduce((a, b) => a + b, 0) / scores.length) * 100)}% · {scores.length}문항</span>}
      </div>
      <div className="flex gap-2">
        <Button size="lg" variant="primary" onClick={() => playZh(s.zh, rate)}><Play className="size-5" />듣기</Button>
        <Button size="lg" onClick={() => playZh(s.zh, Math.max(0.5, rate * 0.7))}>천천히</Button>
      </div>
      <Input lang="zh-CN" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === "Enter" && !e.nativeEvent.isComposing && (res ? next() : check())} placeholder="들은 문장을 중국어로 입력하세요 (병음 입력기 사용)" className="zh h-12 text-lg" />
      {!res ? (
        <Button onClick={check} disabled={!text.trim()}>채점</Button>
      ) : (
        <div className="space-y-3">
          <div className="text-sm">점수 <b className="text-lg tabular-nums">{Math.round(res.score * 100)}%</b> <span className="text-muted">(구두점·띄어쓰기 제외 글자 일치율)</span></div>
          <div className="zh text-xl leading-relaxed" aria-label="정답 비교">
            {res.parts.map((p, k) => <span key={k} className={p.ok ? "text-ok" : "rounded bg-[#fbeceb] text-bad underline decoration-2"}>{p.ch}</span>)}
          </div>
          {res.extra.length > 0 && <div className="text-[13px] text-muted">불필요하게 입력한 글자: <span className="zh line-through">{res.extra.join("")}</span></div>}
          <Zh zh={s.zh} pinyin={s.pinyin} ko={s.ko} size="sm" speak={false} forceHanzi />
          <div className="flex gap-2">
            <Button variant="primary" onClick={next}>다음 <ChevronRight className="size-4" /></Button>
            <Button onClick={() => { setRes(null); setText(""); }}><RotateCcw className="size-4" />다시</Button>
            <Button variant="ghost" onClick={() => onSave(s)}><BookmarkPlus className="size-4" />어려운 표현 저장</Button>
          </div>
        </div>
      )}
    </Card>
  );
}

// ---------------- Comprehension questions ----------------
function QuestionMode({ items, rate, onResult }: { items: LItem[]; rate: number; onResult: (s: number) => void }) {
  const [i, setI] = useState(0);
  const [shown, setShown] = useState(false);
  const [marked, setMarked] = useState(false);
  const [showText, setShowText] = useState(false);
  if (!items.length) return <Empty title="듣기 이해 문제가 없습니다">AI 분석을 실행한 자료에 듣기 문제가 생성됩니다.</Empty>;
  const it = items[i % items.length];
  const mark = (ok: boolean) => {
    onResult(ok ? 1 : 0);
    setMarked(true);
  };
  return (
    <Card className="space-y-4">
      <div className="flex items-center justify-between text-[13px] text-muted"><span>{(i % items.length) + 1} / {items.length}</span><OriginBadge origin={it.origin || "ai"} /></div>
      <Button size="lg" variant="primary" onClick={() => playZh(it.zh, rate)}><Play className="size-5" />듣기</Button>
      <div className="rounded-xl bg-blush-2 p-3"><div className="text-[12px] text-muted">질문</div><div className="font-medium">{it.question_ko}</div></div>
      {!shown ? (
        <Button onClick={() => setShown(true)}>정답 보기</Button>
      ) : (
        <div className="space-y-3">
          <div className="rounded-xl border border-line p-3"><div className="text-[12px] text-muted">정답</div>{it.answer_ko}</div>
          {!marked ? (
            <div className="flex gap-2"><Button variant="primary" onClick={() => mark(true)}>맞혔어요</Button><Button onClick={() => mark(false)}>틀렸어요</Button></div>
          ) : (
            <Badge tone="ok">기록됨</Badge>
          )}
          <button onClick={() => setShowText(!showText)} className="flex items-center gap-1 text-[13px] text-muted">{showText ? <EyeOff className="size-4" /> : <Eye className="size-4" />}원문 {showText ? "숨기기" : "보기"}</button>
          {showText && <Zh zh={it.zh} pinyin={it.pinyin} ko={it.ko} size="sm" />}
          <Button variant="soft" onClick={() => { setI(i + 1); setShown(false); setMarked(false); setShowText(false); }}>다음 문제 <ChevronRight className="size-4" /></Button>
        </div>
      )}
    </Card>
  );
}

// ---------------- Cloze ----------------
function ClozeMode({ pool, words, rate, onResult }: { pool: Sent[]; words: string[]; rate: number; onResult: (s: number) => void }) {
  const qs = useMemo(() => {
    const sorted = [...words].sort((a, b) => b.length - a.length);
    return shuffle(
      pool
        .map((s) => {
          const w = sorted.find((x) => s.zh.includes(x));
          if (!w) return null;
          const opts = shuffle([w, ...shuffle(words.filter((x) => x !== w && !s.zh.includes(x))).slice(0, 3)]);
          return { s, w, opts };
        })
        .filter((x): x is { s: Sent; w: string; opts: string[] } => !!x)
    );
  }, [pool, words]);
  const [i, setI] = useState(0);
  const [pick, setPick] = useState<string | null>(null);
  if (!qs.length) return <Empty title="빈칸 문제를 만들 수 없습니다">단어장에 있는 단어가 포함된 문장이 필요합니다. 자료의 단어를 승인해 단어장에 추가하세요.</Empty>;
  const q = qs[i % qs.length];
  const answer = (o: string) => {
    if (pick) return;
    setPick(o);
    onResult(o === q.w ? 1 : 0);
  };
  const [before, after] = [q.s.zh.slice(0, q.s.zh.indexOf(q.w)), q.s.zh.slice(q.s.zh.indexOf(q.w) + q.w.length)];
  return (
    <Card className="space-y-4">
      <div className="text-[13px] text-muted">{(i % qs.length) + 1} / {qs.length} · 듣고 빈칸에 들어갈 단어를 고르세요</div>
      <Button size="lg" variant="primary" onClick={() => playZh(q.s.zh, rate)}><Play className="size-5" />듣기</Button>
      <div className="zh text-xl leading-relaxed">
        {before}<span className={cx("mx-1 inline-block min-w-12 border-b-2 text-center", pick ? (pick === q.w ? "border-ok text-ok" : "border-bad text-bad") : "border-rose")}>{pick ? q.w : "＿＿"}</span>{after}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {q.opts.map((o) => (
          <button key={o} onClick={() => answer(o)} className={cx("zh h-12 rounded-xl border text-lg", !pick ? "border-line bg-surface hover:bg-blush-2" : o === q.w ? "border-ok bg-[#e9f3ed]" : o === pick ? "border-bad bg-[#fbeceb]" : "border-line opacity-60")}>{o}</button>
        ))}
      </div>
      {pick && (
        <div className="space-y-3">
          {q.s.ko && <p className="text-sm text-muted">{q.s.ko}</p>}
          <Button variant="soft" onClick={() => { setI(i + 1); setPick(null); }}>다음 <ChevronRight className="size-4" /></Button>
        </div>
      )}
    </Card>
  );
}

// ---------------- Keyword identification ----------------
function KeywordMode({ pool, words, rate, onResult }: { pool: Sent[]; words: string[]; rate: number; onResult: (s: number) => void }) {
  const qs = useMemo(() => shuffle(pool.filter((s) => segmentZh(s.zh).filter((w) => w.length >= 2).length >= 2)), [pool]);
  const [i, setI] = useState(0);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [done, setDone] = useState<number | null>(null);
  const q = qs[i % Math.max(1, qs.length)];
  const { keys, chips } = useMemo(() => {
    if (!q) return { keys: [] as string[], chips: [] as string[] };
    const keys = [...new Set(segmentZh(q.zh).filter((w) => w.length >= 2))];
    const distract = shuffle(words.filter((w) => !q.zh.includes(w))).slice(0, Math.max(3, Math.ceil(keys.length * 0.7)));
    return { keys, chips: shuffle([...keys, ...distract]) };
  }, [q, words]);
  if (!q) return <Empty title="핵심어 문제를 만들 문장이 없습니다" />;
  const check = () => {
    const tp = [...sel].filter((w) => keys.includes(w)).length;
    const fp = sel.size - tp;
    const score = keys.length ? Math.max(0, tp / (keys.length + fp)) : 0;
    setDone(score);
    onResult(score);
  };
  return (
    <Card className="space-y-4">
      <div className="text-[13px] text-muted">{(i % qs.length) + 1} / {qs.length} · 들린 단어를 모두 고르세요</div>
      <Button size="lg" variant="primary" onClick={() => playZh(q.zh, rate)}><Play className="size-5" />듣기</Button>
      <div className="flex flex-wrap gap-2">
        {chips.map((c) => {
          const on = sel.has(c);
          const st = done === null ? (on ? "border-rose bg-blush text-rose-dark" : "border-line bg-surface") : keys.includes(c) ? (on ? "border-ok bg-[#e9f3ed] text-ok" : "border-warn bg-[#f8f0e1] text-warn") : on ? "border-bad bg-[#fbeceb] text-bad" : "border-line opacity-50";
          return (
            <button key={c} disabled={done !== null} onClick={() => setSel((s) => { const n = new Set(s); n.has(c) ? n.delete(c) : n.add(c); return n; })} className={cx("zh h-11 rounded-xl border px-4 text-lg", st)}>{c}</button>
          );
        })}
      </div>
      {done === null ? (
        <Button onClick={check} disabled={!sel.size}>확인</Button>
      ) : (
        <div className="space-y-3">
          <div className="text-sm">정확도 <b className="tabular-nums">{Math.round(done * 100)}%</b> <span className="text-muted">· 노란색 = 놓친 단어, 빨간색 = 들리지 않은 단어</span></div>
          <Zh zh={q.zh} pinyin={q.pinyin} ko={q.ko} size="sm" />
          <Button variant="soft" onClick={() => { setI(i + 1); setSel(new Set()); setDone(null); }}>다음 <ChevronRight className="size-4" /></Button>
        </div>
      )}
    </Card>
  );
}

// ---------------- Shadowing ----------------
function ShadowMode({ pool, rate }: { pool: Sent[]; rate: number }) {
  const [running, setRunning] = useState(false);
  const [i, setI] = useState(0);
  const [phase, setPhase] = useState<"listen" | "repeat" | null>(null);
  const [factor, setFactor] = useState(1.2);
  const [showText, setShowText] = useState(true);
  const runRef = useRef(false);
  const start = async (from: number) => {
    runRef.current = true;
    setRunning(true);
    for (let k = from; k < pool.length && runRef.current; k++) {
      setI(k);
      setPhase("listen");
      await playZh(pool[k].zh, rate);
      if (!runRef.current || wasCancelled()) break;
      setPhase("repeat");
      await sleep(Math.max(1500, ([...pool[k].zh].length * 300 * factor) / rate));
    }
    runRef.current = false;
    setRunning(false);
    setPhase(null);
  };
  const stop = () => {
    runRef.current = false;
    stopAll();
    setRunning(false);
    setPhase(null);
  };
  const s = pool[i] || pool[0];
  if (!s) return <Empty title="쉐도잉할 문장이 없습니다" />;
  return (
    <Card className="space-y-4">
      <Notice>원어민 음성을 듣고, 쉼 구간에서 소리 내어 따라 말하세요. 녹음·비교는 <Link href="/speaking" className="text-rose underline">말하기·발음</Link>에서 할 수 있습니다.</Notice>
      <div className="flex flex-wrap items-center gap-3">
        {running ? <Button size="lg" onClick={stop}><Square className="size-5" />정지</Button> : <Button size="lg" variant="primary" onClick={() => start(i)}><Play className="size-5" />{i ? "이어서 시작" : "시작"}</Button>}
        <label className="flex items-center gap-1.5 text-sm text-muted">따라 말하기 시간
          <select value={factor} onChange={(e) => setFactor(Number(e.target.value))} className="h-8 rounded-lg border border-line bg-surface px-2 text-ink">
            <option value={1}>짧게</option><option value={1.2}>보통</option><option value={1.6}>길게</option><option value={2.2}>아주 길게</option>
          </select>
        </label>
        <Toggle checked={showText} onChange={setShowText} label="문장 보기" />
      </div>
      <div className={cx("rounded-2xl p-5 text-center", phase === "repeat" ? "bg-blush" : "bg-[#f8f4f2]")}>
        <div className="mb-2 text-sm font-medium text-rose-dark">{phase === "listen" ? "듣기" : phase === "repeat" ? "따라 말하기" : `${i + 1} / ${pool.length}`}</div>
        {showText ? <Zh zh={s.zh} pinyin={s.pinyin} ko={s.ko} size="lg" speak={false} className="text-left sm:text-center" /> : <div className="text-[#c2b8bb]">· · ·</div>}
      </div>
      <div className="flex justify-between">
        <Button variant="ghost" disabled={running || i === 0} onClick={() => setI(i - 1)}>이전</Button>
        <Button variant="ghost" disabled={running || i >= pool.length - 1} onClick={() => setI(i + 1)}>다음</Button>
      </div>
    </Card>
  );
}
