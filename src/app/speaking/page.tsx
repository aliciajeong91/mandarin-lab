"use client";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Mic, Square, Play, Volume2, Repeat, Headphones, Gauge, AudioWaveform, Loader2, Info } from "lucide-react";
import { api, useApi, relTime } from "@/lib/client";
import { Button, Card, PageHeader, SectionTitle, Segmented, Select, Textarea, Badge, Spinner, ErrorBox, Notice, Empty, Field, useToast, cx } from "@/components/ui";
import { speak, stopSpeaking, ttsUrl, ShowToggles, useShow } from "@/components/zh";
import { toPy } from "../conversation/_shared";
import { extractPitch, normalize, decode } from "./_pitch";

type Item = { key: string; zh: string; pinyin?: string | null; ko?: string | null };
type Source = "vocab" | "material" | "corrections" | "custom";
type PronResult = {
  recognized: string; accuracy: number | null; fluency: number | null; completeness: number | null; prosody: number | null; pronScore: number | null;
  words: { word: string; accuracy: number | null; errorType: string; syllables: { syllable: string; accuracy: number | null }[] }[];
};
type Contour = { t: number; st: number | null }[];

export default function Page() {
  return (
    <Suspense fallback={<Spinner />}>
      <SpeakingLab />
    </Suspense>
  );
}

function SpeakingLab() {
  const sp = useSearchParams();
  const conv = sp.get("conversation");
  const [source, setSource] = useState<Source>(conv ? "corrections" : "vocab");
  const [material, setMaterial] = useState("");
  const [custom, setCustom] = useState("");
  const [current, setCurrent] = useState<Item | null>(null);
  const status = useApi<{ providers: Record<string, { ok: boolean }> }>("/api/status");
  const vocab = useApi<{ vocab: { id: string; hanzi: string; pinyin: string; ko: string; example: string | null; example_pinyin: string | null; example_ko: string | null; pos: string | null }[] }>(source === "vocab" ? "/api/vocab" : null);
  const listen = useApi<{
    sentences: { id: string; zh: string; pinyin?: string; ko?: string }[];
    listening: { id: string; zh: string; pinyin?: string; ko?: string }[];
    dialogues: { id: string; lines: { zh: string; pinyin?: string; ko?: string }[] }[];
    corrections: { id: string; zh: string; pinyin: string | null; ko: string | null }[];
    materials: { id: string; title: string }[];
  }>(source === "material" ? `/api/listening${material ? `?material=${material}` : ""}` : source === "corrections" ? `/api/listening${conv ? `?conversation=${conv}` : ""}` : source === "custom" ? null : null);
  const mats = useApi<{ materials: { id: string; title: string }[] }>(source === "material" ? "/api/materials" : null);

  const items: Item[] = useMemo(() => {
    if (source === "vocab")
      return (vocab.data?.vocab || []).flatMap((v) => [
        { key: "v" + v.id, zh: v.hanzi, pinyin: v.pinyin, ko: v.ko },
        ...(v.example ? [{ key: "e" + v.id, zh: v.example, pinyin: v.example_pinyin, ko: v.example_ko }] : []),
      ]);
    if (source === "material" && listen.data)
      return [
        ...listen.data.listening.map((l) => ({ key: l.id, zh: l.zh, pinyin: l.pinyin, ko: l.ko })),
        ...listen.data.sentences.map((l) => ({ key: l.id, zh: l.zh, pinyin: l.pinyin, ko: l.ko })),
        ...listen.data.dialogues.flatMap((d) => d.lines.map((l, i) => ({ key: d.id + i, zh: l.zh, pinyin: l.pinyin, ko: l.ko }))),
      ];
    if (source === "corrections" && listen.data) return listen.data.corrections.map((c) => ({ key: c.id, zh: c.zh, pinyin: c.pinyin, ko: c.ko }));
    if (source === "custom")
      return custom.split("\n").map((l) => l.trim()).filter((l) => /\p{Script=Han}/u.test(l)).map((l, i) => ({ key: "c" + i, zh: l }));
    return [];
  }, [source, vocab.data, listen.data, custom]);

  useEffect(() => {
    if (!current && items.length) setCurrent(items[0]);
  }, [items, current]);

  const loading = (source === "vocab" && vocab.loading && !vocab.data) || ((source === "material" || source === "corrections") && listen.loading && !listen.data);
  const err = source === "vocab" ? vocab.error : listen.error;

  return (
    <div className="space-y-5">
      <PageHeader title="말하기 · 발음 랩" sub="원어민 음성을 듣고, 녹음하고, 비교합니다. 점수는 검증된 평가 서비스가 연결된 경우에만 표시합니다." action={<ShowToggles />} />

      <div className="grid gap-5 lg:grid-cols-[320px_1fr]">
        <Card className="lg:sticky lg:top-6 lg:self-start">
          <Segmented value={source} onChange={(v) => { setSource(v); setCurrent(null); }}
            options={[{ value: "vocab", label: "단어" }, { value: "material", label: "자료 문장" }, { value: "corrections", label: "교정" }, { value: "custom", label: "직접" }]} />
          <div className="mt-3">
            {source === "material" && (
              <Select value={material} onChange={(e) => { setMaterial(e.target.value); setCurrent(null); }} className="mb-2">
                <option value="">모든 자료</option>
                {(mats.data?.materials || []).map((m) => <option key={m.id} value={m.id}>{m.title}</option>)}
              </Select>
            )}
            {source === "custom" && (
              <Field label="연습할 문장" hint="한 줄에 하나">
                <Textarea rows={4} value={custom} onChange={(e) => { setCustom(e.target.value); setCurrent(null); }} className="zh" placeholder="您好，我是负责招聘的。" />
              </Field>
            )}
            {loading ? <Spinner /> : err ? <ErrorBox error={err} /> : !items.length ? (
              source !== "custom" && (
                <Empty title="연습할 항목이 없습니다">
                  {source === "vocab" ? "단어장에 단어를 추가하세요." : source === "material" ? "자료를 올리고 분석하면 문장이 생깁니다." : "회화 리포트에서 교정을 저장하면 여기 나타납니다."}
                </Empty>
              )
            ) : (
              <ul className="mt-2 max-h-[55vh] space-y-1 overflow-y-auto pr-1">
                {items.map((it) => (
                  <li key={it.key}>
                    <button onClick={() => setCurrent(it)} className={cx("w-full rounded-lg px-2.5 py-1.5 text-left", current?.key === it.key ? "bg-blush" : "hover:bg-blush-2")}>
                      <span className="zh block truncate text-[15px]" lang="zh-CN">{it.zh}</span>
                      {it.ko && <span className="block truncate text-[12px] text-muted">{it.ko}</span>}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Card>

        <div className="space-y-5">
          {current ? <Practice key={current.key + current.zh} item={current} pronOk={!!status.data?.providers.pronunciation?.ok} statusLoaded={!!status.data} /> : (
            <Card><Empty title="목록에서 연습할 항목을 고르세요" /></Card>
          )}
          <History />
        </div>
      </div>
    </div>
  );
}

const pickMime = () => {
  if (typeof MediaRecorder === "undefined") return "";
  for (const m of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"]) if (MediaRecorder.isTypeSupported(m)) return m;
  return "";
};

function Practice({ item, pronOk, statusLoaded }: { item: Item; pronOk: boolean; statusLoaded: boolean }) {
  const toast = useToast();
  const { show } = useShow();
  const py = item.pinyin || toPy(item.zh);
  const [rate, setRate] = useState(1);
  const [repeat, setRepeat] = useState(1);
  const [playingRef, setPlayingRef] = useState(false);
  const [recording, setRecording] = useState(false);
  const [rec, setRec] = useState<{ blob: Blob; url: string; seconds: number } | null>(null);
  const [recErr, setRecErr] = useState<string | null>(null);
  const [refContour, setRefContour] = useState<Contour | null>(null);
  const [refNote, setRefNote] = useState<string | null>(null);
  const [myContour, setMyContour] = useState<Contour | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [assessing, setAssessing] = useState(false);
  const [result, setResult] = useState<PronResult | null>(null);
  const [assessErr, setAssessErr] = useState<string | null>(null);
  const mrRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const startRef = useRef(0);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSec = useRef(0);
  const myAudio = useRef<HTMLAudioElement | null>(null);

  const release = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  // Flush practice time on unmount; release mic.
  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    try { mrRef.current?.state === "recording" && mrRef.current.stop(); } catch {}
    release();
    stopSpeaking();
    if (pendingSec.current >= 3) navigator.sendBeacon?.("/api/activity", new Blob([JSON.stringify({ type: "speaking", seconds: Math.round(pendingSec.current), meta: { action: "record" } })], { type: "application/json" }));
  }, [release]);

  useEffect(() => () => { if (rec) URL.revokeObjectURL(rec.url); }, [rec]);

  const playRef = async (times = repeat) => {
    setPlayingRef(true);
    try {
      for (let i = 0; i < times; i++) {
        await speak(item.zh, "zh", rate);
        if (i < times - 1) await new Promise((r) => setTimeout(r, 600));
      }
    } finally {
      setPlayingRef(false);
    }
  };

  const stopRec = useCallback(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    if (mrRef.current?.state === "recording") mrRef.current.stop();
  }, []);

  const startRec = async (autoStopSec?: number) => {
    setRecErr(null);
    setResult(null);
    setAssessErr(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") return setRecErr("이 브라우저는 녹음을 지원하지 않습니다.");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      streamRef.current = stream;
      const mime = pickMime();
      const mr = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
      const chunks: Blob[] = [];
      mr.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      mr.onstop = async () => {
        release();
        setRecording(false);
        const seconds = (Date.now() - startRef.current) / 1000;
        pendingSec.current += seconds;
        const blob = new Blob(chunks, { type: mr.mimeType || mime || "audio/webm" });
        setRec({ blob, url: URL.createObjectURL(blob), seconds });
        setAnalyzing(true);
        try {
          const buf = await decode(await blob.arrayBuffer());
          setMyContour(normalize(extractPitch(buf)));
        } catch {
          setMyContour(null);
        } finally {
          setAnalyzing(false);
        }
      };
      mrRef.current = mr;
      startRef.current = Date.now();
      mr.start();
      setRecording(true);
      if (autoStopSec) timerRef.current = setTimeout(stopRec, autoStopSec * 1000);
    } catch {
      release();
      setRecErr("마이크를 사용할 수 없습니다. 브라우저 권한을 확인하세요.");
    }
  };

  const shadow = async () => {
    await playRef(1);
    const est = Math.max(2, Math.min(15, (item.zh.replace(/[^\p{Script=Han}]/gu, "").length / 3.2) / rate + 1.2));
    await startRec(est);
  };

  const playMine = () =>
    new Promise<void>((resolve) => {
      if (!rec) return resolve();
      const a = new Audio(rec.url);
      myAudio.current = a;
      a.onended = () => resolve();
      a.onerror = () => resolve();
      a.play().catch(() => resolve());
    });

  const compare = async () => {
    await playRef(1);
    await new Promise((r) => setTimeout(r, 400));
    await playMine();
  };

  // Reference contour: only from real server TTS audio. Browser voices can't be captured.
  useEffect(() => {
    let off = false;
    (async () => {
      setRefContour(null);
      setRefNote(null);
      try {
        const r = await fetch(ttsUrl(item.zh, "zh", rate));
        if (!r.ok) {
          if (!off) setRefNote(r.status === 503 ? "서버 TTS가 설정되지 않아 기준 음높이 곡선을 만들 수 없습니다(브라우저 음성은 분석 불가)." : "기준 음성을 불러오지 못했습니다.");
          return;
        }
        const buf = await decode(await r.arrayBuffer());
        if (!off) setRefContour(normalize(extractPitch(buf)));
      } catch {
        if (!off) setRefNote("기준 음성을 분석하지 못했습니다.");
      }
    })();
    return () => {
      off = true;
    };
  }, [item.zh, rate]);

  const assess = async () => {
    if (!rec) return;
    setAssessing(true);
    setAssessErr(null);
    try {
      const fd = new FormData();
      fd.append("audio", rec.blob, rec.blob.type.includes("mp4") ? "rec.mp4" : rec.blob.type.includes("ogg") ? "rec.ogg" : "rec.webm");
      fd.append("text", item.zh);
      fd.append("seconds", String(Math.round(rec.seconds)));
      const r = await api<{ result: PronResult }>("/api/pronunciation", { form: fd });
      pendingSec.current = Math.max(0, pendingSec.current - rec.seconds); // logged server-side with the attempt
      setResult(r.result);
    } catch (e) {
      setAssessErr((e as Error).message);
    } finally {
      setAssessing(false);
    }
  };

  return (
    <>
      <Card className="space-y-4">
        <div>
          {show.hanzi && <div className="zh text-3xl font-medium leading-snug sm:text-4xl" lang="zh-CN">{item.zh}</div>}
          {show.pinyin && <div className="pinyin mt-1 text-lg">{py}</div>}
          {show.ko && item.ko && <div className="mt-0.5 text-[15px] text-ink/80">{item.ko}</div>}
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <Button variant="soft" size="lg" onClick={() => playRef()} loading={playingRef}><Volume2 className="size-5" />원어민 듣기</Button>
          <Field label={`속도 ${rate.toFixed(2)}x`} className="w-40">
            <input type="range" min={0.5} max={1.25} step={0.05} value={rate} onChange={(e) => setRate(Number(e.target.value))} className="h-10 w-full accent-[#b4636f]" />
          </Field>
          <Field label="반복" className="w-24">
            <Select value={repeat} onChange={(e) => setRepeat(Number(e.target.value))}>{[1, 2, 3, 5].map((n) => <option key={n} value={n}>{n}회</option>)}</Select>
          </Field>
        </div>

        <div className="flex flex-wrap gap-2 border-t border-line pt-4">
          {!recording ? (
            <Button variant="primary" size="lg" onClick={() => startRec()}><Mic className="size-5" />녹음</Button>
          ) : (
            <Button variant="danger" size="lg" onClick={stopRec}><Square className="size-5" />정지</Button>
          )}
          <Button size="lg" onClick={shadow} disabled={recording || playingRef}><Repeat className="size-5" />쉐도잉</Button>
          <Button size="lg" onClick={() => playMine()} disabled={!rec || recording}><Play className="size-5" />내 녹음</Button>
          <Button size="lg" onClick={compare} disabled={!rec || recording}><Headphones className="size-5" />A/B 비교</Button>
        </div>
        {recording && (
          <div className="flex items-center gap-2 text-sm font-medium text-bad" role="status">
            <span className="size-2.5 animate-pulse rounded-full bg-bad" />녹음 중… 말한 뒤 정지를 누르세요{timerRef.current ? " (쉐도잉: 자동 정지)" : ""}
          </div>
        )}
        {recErr && <ErrorBox error={recErr} />}
        <p className="text-[12.5px] text-muted">쉐도잉: 원어민 음성을 한 번 들려준 뒤 자동으로 녹음을 시작하고, 문장 길이에 맞춰 자동 정지합니다. 마이크는 녹음 중에만 켜집니다.</p>
      </Card>

      <Card>
        <SectionTitle sub="두 곡선 모두 실제 오디오에서 측정한 값입니다. 각 화자의 평균 음높이를 0으로 맞춘 반음(semitone) 단위입니다.">
          <span className="inline-flex items-center gap-1.5"><AudioWaveform className="size-4" />측정된 음높이 곡선 (점수 아님)</span>
        </SectionTitle>
        <PitchChart refC={refContour} mine={myContour} analyzing={analyzing} />
        <div className="mt-2 flex flex-wrap gap-4 text-[12.5px]">
          <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-5 bg-[#9a95c9]" />원어민 (서버 TTS)</span>
          <span className="inline-flex items-center gap-1.5"><span className="h-0.5 w-5 bg-rose" />내 녹음</span>
        </div>
        {refNote && <p className="mt-2 text-[12.5px] text-muted">{refNote}</p>}
        <Notice>
          <Info className="mr-1 inline size-3.5" />
          연결된 말에서는 성조가 바뀝니다: 3성+3성 → 앞 음절 2성 (你好 ní hǎo), 一·不 성조 변화 (一个 yí gè, 不对 bú duì), 경성은 짧고 가볍게. 곡선 모양을 참고용으로 비교하세요 — 이 그래프는 성조 정확도를 판정하지 않습니다.
        </Notice>
      </Card>

      <Card>
        <SectionTitle><span className="inline-flex items-center gap-1.5"><Gauge className="size-4" />발음 평가</span></SectionTitle>
        {!statusLoaded ? <Spinner /> : !pronOk ? (
          <Notice tone="warn">
            <b>발음 점수: 사용 불가</b> — Azure Speech 키가 없어 점수를 제공하지 않습니다. 녹음·A/B 비교·음높이 곡선은 그대로 사용할 수 있습니다. (설정 → 연결 상태에서 AZURE_SPEECH_KEY / AZURE_SPEECH_REGION 설정 방법 확인)
          </Notice>
        ) : (
          <div className="space-y-3">
            <Button variant="primary" onClick={assess} disabled={!rec || recording} loading={assessing}>발음 평가 (Azure)</Button>
            {!rec && <p className="text-[13px] text-muted">먼저 문장을 녹음하세요. 녹음은 평가를 위해 Azure Speech로 전송됩니다.</p>}
            {assessErr && <ErrorBox error={assessErr} />}
            {result && <ResultView r={result} />}
          </div>
        )}
      </Card>
    </>
  );
}

function PitchChart({ refC, mine, analyzing }: { refC: Contour | null; mine: Contour | null; analyzing: boolean }) {
  const W = 600, H = 180;
  const path = (c: Contour) => {
    let d = "";
    let pen = false;
    for (const p of c) {
      if (p.st === null) {
        pen = false;
        continue;
      }
      const x = p.t * W;
      const y = H / 2 - (p.st / 12) * (H / 2 - 8);
      d += `${pen ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)} `;
      pen = true;
    }
    return d;
  };
  if (!refC && !mine)
    return <div className="flex h-[180px] items-center justify-center rounded-xl bg-[#faf7f6] text-[13px] text-muted">{analyzing ? <><Loader2 className="mr-1 size-4 animate-spin" />분석 중…</> : "녹음하면 내 음높이 곡선이 표시됩니다."}</div>;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-[180px] w-full rounded-xl bg-[#faf7f6]" role="img" aria-label="원어민과 내 녹음의 음높이 곡선">
      {[-6, 0, 6].map((st) => {
        const y = H / 2 - (st / 12) * (H / 2 - 8);
        return (
          <g key={st}>
            <line x1={0} x2={W} y1={y} y2={y} stroke="#ebe4e1" strokeDasharray={st ? "4 4" : undefined} />
            <text x={4} y={y - 3} fontSize={10} fill="#a69ca0">{st > 0 ? `+${st}` : st}</text>
          </g>
        );
      })}
      {refC && <path d={path(refC)} fill="none" stroke="#9a95c9" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />}
      {mine && <path d={path(mine)} fill="none" stroke="#b4636f" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />}
    </svg>
  );
}

const scoreTone = (v: number | null) => (v === null ? "neutral" : v >= 80 ? "ok" : v >= 60 ? "warn" : "bad");
const ERR_KO: Record<string, string> = { None: "", Mispronunciation: "잘못 발음", Omission: "빠뜨림", Insertion: "추가됨", UnexpectedBreak: "어색한 끊김", MissingBreak: "끊김 없음", Monotone: "단조로움" };

function ResultView({ r }: { r: PronResult }) {
  const scores: [string, number | null][] = [["종합", r.pronScore], ["정확도", r.accuracy], ["유창성", r.fluency], ["완성도", r.completeness], ["운율", r.prosody]];
  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
        {scores.filter(([, v]) => v !== null).map(([l, v]) => (
          <div key={l} className="rounded-xl border border-line p-2 text-center">
            <div className="text-[12px] text-muted">{l}</div>
            <div className={cx("text-xl font-semibold tabular-nums", v! >= 80 ? "text-ok" : v! >= 60 ? "text-warn" : "text-bad")}>{Math.round(v!)}</div>
          </div>
        ))}
      </div>
      <div className="text-[13px] text-muted">인식된 문장: <span className="zh text-ink">{r.recognized || "—"}</span></div>
      <ul className="flex flex-wrap gap-2">
        {r.words.map((w, i) => (
          <li key={i} className="rounded-xl border border-line px-2.5 py-1.5">
            <div className="flex items-center gap-1.5">
              <span className="zh text-lg">{w.word}</span>
              {w.accuracy !== null && <Badge tone={scoreTone(w.accuracy)}>{Math.round(w.accuracy)}</Badge>}
            </div>
            {w.syllables.length > 0 && (
              <div className="mt-0.5 flex gap-1">
                {w.syllables.map((s, k) => (
                  <span key={k} className={cx("pinyin text-[12px]", s.accuracy !== null && s.accuracy < 60 && "text-bad underline")}>{s.syllable}{s.accuracy !== null ? `·${Math.round(s.accuracy)}` : ""}</span>
                ))}
              </div>
            )}
            {ERR_KO[w.errorType] && <div className="text-[11.5px] text-bad">{ERR_KO[w.errorType]}</div>}
          </li>
        ))}
      </ul>
      <p className="text-[12px] text-muted">점수 출처: Azure Speech 발음 평가(zh-CN). 60점 미만 단어는 약한 항목으로 복습에 추가됩니다.</p>
    </div>
  );
}

function History() {
  const { data, loading, error } = useApi<{ attempts: { id: string; text: string; pron_score: number | null; accuracy: number | null; fluency: number | null; created_at: string }[] }>("/api/pronunciation");
  if (loading && !data) return null;
  if (error) return null;
  if (!data?.attempts.length) return null;
  return (
    <Card>
      <SectionTitle>최근 발음 평가 기록</SectionTitle>
      <ul className="divide-y divide-line">
        {data.attempts.slice(0, 10).map((a) => (
          <li key={a.id} className="flex items-center gap-3 py-2 text-sm">
            <span className="zh min-w-0 flex-1 truncate">{a.text}</span>
            {a.pron_score !== null && <Badge tone={scoreTone(a.pron_score)}>종합 {Math.round(a.pron_score)}</Badge>}
            <span className="text-[12px] text-muted">{relTime(a.created_at)}</span>
          </li>
        ))}
      </ul>
    </Card>
  );
}
