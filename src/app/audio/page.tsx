"use client";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ArrowUp, ArrowDown, X, Plus, Play, Square, Save, Wand2, Music, Trash2, Clock } from "lucide-react";
import { api, useApi, fmtClock } from "@/lib/client";
import { Button, Card, PageHeader, SectionTitle, Segmented, Spinner, ErrorBox, Notice, Toggle, Checkbox, Textarea, Input, Select, Badge, Field, useToast, cx } from "@/components/ui";
import { useSegmentPlayer, type Seg } from "@/components/player";
import { PlaylistPanel } from "./PlaylistPanel";

type Format = "vocab_repeat" | "sentence_repeat" | "immersion" | "recall" | "dialogue" | "podcast" | "custom";
type Block = "zh" | "ko" | "en" | "zh_slow" | "zh_natural" | "example" | "example_ko" | "explanation" | "pause";
const FORMATS: { value: Format; title: string; desc: string; ai?: boolean }[] = [
  { value: "vocab_repeat", title: "단어 반복", desc: "중국어 → 한국어 뜻 → 중국어 → 중국어 → 쉼" },
  { value: "sentence_repeat", title: "문장 반복", desc: "문장 → 한국어 → 느린 문장 → 보통 속도 문장 → 쉼" },
  { value: "immersion", title: "중국어 몰입", desc: "문장 → 쉼 → 다시 문장 → 다음 문장 (한국어 없음)" },
  { value: "recall", title: "듣고 떠올리기", desc: "한국어 뜻 → 생각할 시간 → 중국어 정답 ×2" },
  { value: "dialogue", title: "대화", desc: "선택한 표현으로 자연스러운 2인 대화 생성", ai: true },
  { value: "podcast", title: "AI 팟캐스트", desc: "선택한 자료에 집중한 2인 진행 오디오 레슨", ai: true },
  { value: "custom", title: "커스텀 시퀀스", desc: "블록을 직접 조합해 나만의 반복 순서" },
];
const BLOCK_LABEL: Record<Block, string> = {
  zh: "중국어", ko: "한국어 뜻", en: "영어 뜻", zh_slow: "느린 중국어", zh_natural: "보통 속도 중국어", example: "예문", example_ko: "예문 번역", explanation: "설명(한국어)", pause: "쉼",
};
const ALL_BLOCKS = Object.keys(BLOCK_LABEL) as Block[];
const LANG_LABEL = { zh: "中", ko: "한", en: "EN" } as const;

type Script = { id: string; title: string; segments: Seg[]; estSeconds?: number };
type Template = { id: string; name: string; config: { kind?: string; blocks?: Block[] } };

export default function AudioPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Studio />
    </Suspense>
  );
}

function Studio() {
  const sp = useSearchParams();
  const toast = useToast();
  const mats = useApi<{ materials: { id: string; title: string; status: string; category: string }[] }>("/api/materials");
  const cols = useApi<{ collections: { id: string; name: string; n: number }[] }>("/api/vocab/collections");
  const presets = useApi<{ presets: Template[] }>("/api/driving/presets");
  const status = useApi<{ providers: Record<string, { ok: boolean; name: string }> }>("/api/status");
  const templates = (presets.data?.presets || []).filter((p) => p.config?.kind === "template");

  // ---- Source selection ----
  const [vocabScope, setVocabScope] = useState<"none" | "all" | "weak" | "recent" | "collection">("weak");
  const [collectionId, setCollectionId] = useState("");
  const [materialIds, setMaterialIds] = useState<string[]>([]);
  const [matSentences, setMatSentences] = useState(true);
  const [corrections, setCorrections] = useState(true);
  const [due, setDue] = useState(false);
  const [grammarEx, setGrammarEx] = useState(false);
  const [custom, setCustom] = useState("");
  useEffect(() => {
    const m = sp.get("materials");
    if (m) {
      setMaterialIds(m.split(",").filter(Boolean));
      setVocabScope("none");
    }
  }, [sp]);

  // ---- Format & settings ----
  const [format, setFormat] = useState<Format>("sentence_repeat");
  const [blocks, setBlocks] = useState<Block[]>(["zh", "ko", "zh_slow", "zh_natural", "pause"]);
  const [rate, setRate] = useState(1);
  const [repeat, setRepeat] = useState(1);
  const [pauseMs, setPauseMs] = useState(2000);
  const [recallPauseMs, setRecallPauseMs] = useState(3000);
  const [shuffle, setShuffle] = useState(false);
  const [targetMinutes, setTargetMinutes] = useState<number | null>(null);
  const [chineseOnly, setChineseOnly] = useState(false);
  const [podcastLength, setPodcastLength] = useState<"short" | "long">("short");
  const [koExplanations, setKoExplanations] = useState(true);
  const [title, setTitle] = useState("");

  // ---- Script ----
  const [script, setScript] = useState<Script | null>(null);
  const [dirty, setDirty] = useState(false);
  const [building, setBuilding] = useState(false);
  const [buildError, setBuildError] = useState<string | null>(null);
  const [rendering, setRendering] = useState(false);
  const [renderStart, setRenderStart] = useState(0);
  const [renderMsg, setRenderMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const seg = useSegmentPlayer();
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    if (!rendering) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [rendering]);

  useEffect(() => {
    const id = sp.get("script");
    if (!id) return;
    api<{ script: Script | null }>(`/api/audio/script?id=${id}`)
      .then((r) => r.script && setScript(r.script))
      .catch((e) => setBuildError(e.message));
  }, [sp]);

  const estSeconds = useMemo(() => {
    if (!script) return 0;
    return Math.round(script.segments.reduce((s, g) => s + (g.type === "pause" ? g.ms / 1000 : g.text.length / (g.lang === "zh" ? 4 : g.lang === "ko" ? 6 : 12) / g.rate + 0.4), 0));
  }, [script]);

  const build = async () => {
    setBuilding(true);
    setBuildError(null);
    setRenderMsg(null);
    seg.stop();
    try {
      const include: string[] = [];
      let vocabIds: string[] | undefined;
      if (vocabScope === "weak") include.push("weak");
      if (vocabScope === "recent") include.push("recent");
      if (vocabScope === "all") vocabIds = (await api<{ vocab: { id: string }[] }>("/api/vocab")).vocab.map((v) => v.id);
      if (corrections) include.push("corrections");
      if (due) include.push("due");
      if (materialIds.length && matSentences) include.push("sentences");
      let customText = custom;
      if (grammarEx) {
        const g = await api<{ grammar: { examples: { zh: string; ko: string }[] }[] }>("/api/grammar");
        customText += "\n" + g.grammar.flatMap((x) => x.examples).map((e) => `${e.zh} | ${e.ko || ""}`).join("\n");
      }
      const source = {
        vocabIds,
        collectionId: vocabScope === "collection" && collectionId ? collectionId : undefined,
        materialIds: materialIds.length ? materialIds : undefined,
        include,
        customText: customText.trim() || undefined,
      };
      const r = await api<Script & { entries: number; estSeconds: number }>("/api/audio/script", {
        body: { title: title || undefined, format, source, podcastLength, koExplanations, settings: { rate, repeat, pauseMs, recallPauseMs, shuffle, targetMinutes, chineseOnly, blocks: format === "custom" ? blocks : undefined } },
      });
      setScript({ id: r.id, title: r.title, segments: r.segments });
      setDirty(false);
      toast(`${r.entries}개 항목으로 스크립트를 만들었습니다`);
    } catch (e) {
      setBuildError((e as Error).message);
    } finally {
      setBuilding(false);
    }
  };

  const saveEdits = async () => {
    if (!script) return;
    try {
      await api("/api/audio/script", { method: "PUT", body: { id: script.id, title: script.title, segments: script.segments } });
      setDirty(false);
      toast("스크립트를 저장했습니다");
      return true;
    } catch (e) {
      toast((e as Error).message, "bad");
      return false;
    }
  };

  const render = async () => {
    if (!script) return;
    if (dirty && !(await saveEdits())) return;
    seg.stop();
    setRendering(true);
    setRenderStart(Date.now());
    setRenderMsg(null);
    try {
      const r = await api<{ durationSec: number; synthChars: number; cacheHits: number; totalChars: number; bytes: number }>("/api/audio/render", { body: { scriptId: script.id, kind: format === "podcast" ? "podcast" : "studio" } });
      setRenderMsg({
        tone: "ok",
        text: `MP3 생성 완료 · ${fmtClock(r.durationSec)} · ${(r.bytes / 1048576).toFixed(1)}MB — 전체 ${r.totalChars.toLocaleString()}자 중 새로 합성 ${r.synthChars.toLocaleString()}자, 캐시 재사용 ${r.cacheHits}개 구간`,
      });
      setRefreshKey((k) => k + 1);
    } catch (e) {
      const err = e as Error & { status?: number };
      setRenderMsg({ tone: "bad", text: err.status === 503 ? `${err.message}\n설정의 .env.local에 TTS 키(Azure 또는 OpenAI)를 넣으면 MP3를 만들 수 있습니다. 그 전에도 아래 '미리듣기'(브라우저 음성)는 사용할 수 있습니다.` : err.message });
    } finally {
      setRendering(false);
    }
  };

  const editSeg = (i: number, patch: Partial<Seg>) => {
    if (!script) return;
    const segs = script.segments.map((s, k) => (k === i ? ({ ...s, ...patch } as Seg) : s));
    setScript({ ...script, segments: segs });
    setDirty(true);
  };
  const removeSeg = (i: number) => {
    if (!script) return;
    setScript({ ...script, segments: script.segments.filter((_, k) => k !== i) });
    setDirty(true);
  };
  const insertPause = (i: number) => {
    if (!script) return;
    const segs = [...script.segments];
    segs.splice(i + 1, 0, { type: "pause", ms: 1500, item: segs[i].item });
    setScript({ ...script, segments: segs });
    setDirty(true);
  };

  const saveTemplate = async () => {
    const name = prompt("템플릿 이름", "나의 반복 순서");
    if (!name) return;
    try {
      await api("/api/driving/presets", { body: { name, config: { kind: "template", blocks } } });
      toast("템플릿을 저장했습니다");
      presets.reload();
    } catch (e) {
      toast((e as Error).message, "bad");
    }
  };
  const delTemplate = async (id: string) => {
    await api("/api/driving/presets", { method: "DELETE", body: { id } }).catch(() => {});
    presets.reload();
  };
  const moveBlock = (i: number, d: -1 | 1) => {
    const b = [...blocks];
    const j = i + d;
    if (j < 0 || j >= b.length) return;
    [b[i], b[j]] = [b[j], b[i]];
    setBlocks(b);
  };

  const isAi = format === "dialogue" || format === "podcast";
  const llmOk = status.data?.providers.llm.ok;
  const ttsOk = status.data?.providers.tts.ok;
  const nothingSelected = vocabScope === "none" && !materialIds.length && !corrections && !due && !grammarEx && !custom.trim();

  return (
    <div className="space-y-4">
      <PageHeader title="오디오 스튜디오" sub="내 학습 자료로 반복 듣기 오디오를 만들고 MP3로 저장합니다" />
      {status.data && !ttsOk && (
        <Notice tone="warn">음성 합성(TTS) 키가 없어 MP3 생성은 불가합니다. 스크립트 만들기와 브라우저 음성 미리듣기는 사용할 수 있습니다. (설정 → 연결 상태)</Notice>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="space-y-4">
          <SectionTitle>1. 학습 내용 선택</SectionTitle>
          <Field label="내 단어">
            <Segmented value={vocabScope} onChange={setVocabScope} options={[{ value: "none", label: "사용 안 함" }, { value: "weak", label: "약한 표현" }, { value: "recent", label: "최근" }, { value: "all", label: "전체" }, { value: "collection", label: "컬렉션" }]} />
          </Field>
          {vocabScope === "collection" && (
            <Select value={collectionId} onChange={(e) => setCollectionId(e.target.value)}>
              <option value="">컬렉션 선택</option>
              {(cols.data?.collections || []).map((c) => <option key={c.id} value={c.id}>{c.name} ({c.n})</option>)}
            </Select>
          )}
          <div>
            <div className="mb-1.5 text-[13px] font-medium text-muted">자료 {materialIds.length ? `(${materialIds.length}개 선택)` : ""}</div>
            {mats.loading && <Spinner />}
            <div className="flex max-h-40 flex-wrap gap-1.5 overflow-y-auto">
              {(mats.data?.materials || []).filter((m) => m.status !== "new").map((m) => (
                <button key={m.id} onClick={() => setMaterialIds((ids) => (ids.includes(m.id) ? ids.filter((x) => x !== m.id) : [...ids, m.id]))} className={cx("rounded-full border px-3 py-1 text-[13px]", materialIds.includes(m.id) ? "border-rose bg-blush text-rose-dark" : "border-line text-muted hover:text-ink")}>
                  {m.title}
                </button>
              ))}
              {mats.data && !mats.data.materials.filter((m) => m.status !== "new").length && <span className="text-[13px] text-muted">분석된 자료가 없습니다.</span>}
            </div>
            {materialIds.length > 0 && <div className="mt-2"><Checkbox checked={matSentences} onChange={setMatSentences} label="자료의 원문 문장 포함" /></div>}
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            <Checkbox checked={corrections} onChange={setCorrections} label="저장한 회화 교정" />
            <Checkbox checked={due} onChange={setDue} label="오늘 복습 항목" />
            <Checkbox checked={grammarEx} onChange={setGrammarEx} label="문법 예문" />
          </div>
          <Field label="직접 입력" hint="한 줄에 하나: 中文 | 한국어 | English">
            <Textarea rows={3} value={custom} onChange={(e) => setCustom(e.target.value)} placeholder={"您方便聊一下吗？ | 잠깐 통화 괜찮으세요?\n我们这边在招视觉算法工程师。 | 저희 쪽에서 비전 알고리즘 엔지니어를 채용 중입니다."} className="zh" />
          </Field>
        </Card>

        <Card className="space-y-4">
          <SectionTitle>2. 형식</SectionTitle>
          <div className="grid gap-2 sm:grid-cols-2">
            {FORMATS.map((f) => (
              <button key={f.value} onClick={() => setFormat(f.value)} className={cx("rounded-xl border p-3 text-left", format === f.value ? "border-rose bg-blush-2" : "border-line hover:bg-blush-2")}>
                <div className="flex items-center gap-1.5 font-medium">{f.title}{f.ai && <Badge tone="ai">AI</Badge>}</div>
                <div className="text-[12.5px] text-muted">{f.desc}</div>
              </button>
            ))}
          </div>
          {isAi && status.data && !llmOk && <Notice tone="warn">AI 대화·팟캐스트는 AI 언어 모델 연결과 외부 전송 동의가 필요합니다.</Notice>}
          {format === "podcast" && (
            <div className="flex flex-wrap items-center gap-4">
              <Segmented value={podcastLength} onChange={setPodcastLength} options={[{ value: "short", label: "짧게 (~5분)" }, { value: "long", label: "길게 (~15분)" }]} />
              <Toggle checked={koExplanations} onChange={setKoExplanations} label="한국어 설명 포함" />
            </div>
          )}
          {format === "custom" && (
            <div className="space-y-2 rounded-xl border border-line p-3">
              <div className="text-[13px] font-medium text-muted">항목마다 재생할 순서</div>
              <ol className="space-y-1.5">
                {blocks.map((b, i) => (
                  <li key={i} className="flex items-center gap-2 rounded-lg bg-[#f8f4f2] px-2 py-1.5">
                    <span className="w-5 text-center text-[12px] text-muted tabular-nums">{i + 1}</span>
                    <span className="flex-1 text-sm">{BLOCK_LABEL[b]}</span>
                    <button onClick={() => moveBlock(i, -1)} aria-label="위로" className="rounded p-1.5 text-muted hover:bg-surface"><ArrowUp className="size-4" /></button>
                    <button onClick={() => moveBlock(i, 1)} aria-label="아래로" className="rounded p-1.5 text-muted hover:bg-surface"><ArrowDown className="size-4" /></button>
                    <button onClick={() => setBlocks(blocks.filter((_, k) => k !== i))} aria-label="삭제" className="rounded p-1.5 text-muted hover:bg-surface hover:text-bad"><X className="size-4" /></button>
                  </li>
                ))}
              </ol>
              <div className="flex flex-wrap gap-1.5">
                {ALL_BLOCKS.map((b) => (
                  <button key={b} onClick={() => setBlocks([...blocks, b])} className="inline-flex items-center gap-1 rounded-full border border-line px-2.5 py-1 text-[12.5px] hover:bg-blush-2"><Plus className="size-3" />{BLOCK_LABEL[b]}</button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-2 border-t border-line pt-2">
                <Button size="sm" onClick={saveTemplate} disabled={!blocks.length}><Save className="size-3.5" />템플릿 저장</Button>
                {templates.map((t) => (
                  <span key={t.id} className="inline-flex items-center rounded-full bg-blush text-[12.5px] text-rose-dark">
                    <button onClick={() => t.config.blocks && setBlocks(t.config.blocks)} className="py-1 pl-3 pr-1">{t.name}</button>
                    <button onClick={() => delTemplate(t.id)} aria-label={`${t.name} 삭제`} className="py-1 pl-1 pr-2"><X className="size-3" /></button>
                  </span>
                ))}
              </div>
            </div>
          )}

          <SectionTitle>3. 설정</SectionTitle>
          <div className="grid grid-cols-2 gap-3">
            <Field label="중국어 속도"><Select value={rate} onChange={(e) => setRate(Number(e.target.value))}>{[0.5, 0.6, 0.75, 0.9, 1, 1.1, 1.25, 1.5].map((r) => <option key={r} value={r}>{r}x</option>)}</Select></Field>
            <Field label="항목 반복"><Select value={repeat} onChange={(e) => setRepeat(Number(e.target.value))}>{[1, 2, 3, 4, 5].map((r) => <option key={r} value={r}>{r}회</option>)}</Select></Field>
            <Field label="쉼 길이"><Select value={pauseMs} onChange={(e) => setPauseMs(Number(e.target.value))}>{[500, 1000, 1500, 2000, 3000, 5000].map((r) => <option key={r} value={r}>{r / 1000}초</option>)}</Select></Field>
            <Field label="떠올리기 시간" hint="듣고 떠올리기"><Select value={recallPauseMs} onChange={(e) => setRecallPauseMs(Number(e.target.value))}>{[2000, 3000, 4000, 5000, 7000, 10000].map((r) => <option key={r} value={r}>{r / 1000}초</option>)}</Select></Field>
            <Field label="목표 길이"><Select value={targetMinutes ?? ""} onChange={(e) => setTargetMinutes(e.target.value ? Number(e.target.value) : null)}><option value="">제한 없음</option>{[5, 10, 15, 20, 30, 45, 60].map((m) => <option key={m} value={m}>{m}분</option>)}</Select></Field>
            <Field label="제목 (선택)"><Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="자동 생성" /></Field>
          </div>
          <div className="flex flex-wrap gap-x-5 gap-y-2">
            <Toggle checked={chineseOnly} onChange={setChineseOnly} label="중국어만" />
            <Toggle checked={shuffle} onChange={setShuffle} label="섞어서 재생" />
          </div>
          <Button variant="primary" size="lg" className="w-full" onClick={build} loading={building} disabled={nothingSelected || (format === "custom" && !blocks.length)}>
            <Wand2 className="size-4" />{isAi ? "AI로 스크립트 만들기" : "스크립트 만들기"}
          </Button>
          {nothingSelected && <p className="text-[12.5px] text-muted">학습 내용을 하나 이상 선택하세요.</p>}
          {buildError && <ErrorBox error={buildError} />}
        </Card>
      </div>

      {script && (
        <Card className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0 flex-1 basis-full sm:basis-64">
              <Input value={script.title} onChange={(e) => { setScript({ ...script, title: e.target.value }); setDirty(true); }} className="font-medium" aria-label="스크립트 제목" />
              <div className="mt-1 flex items-center gap-1 text-[12.5px] text-muted"><Clock className="size-3.5" />예상 길이 약 {fmtClock(estSeconds)} · {script.segments.length}개 구간 {dirty && <Badge tone="warn">저장 안 됨</Badge>}</div>
            </div>
            <div className="flex flex-wrap gap-2">
              {seg.playing ? (
                <Button onClick={seg.stop}><Square className="size-4" />정지</Button>
              ) : (
                <Button onClick={() => seg.play(script.segments, 0)}><Play className="size-4" />미리듣기</Button>
              )}
              {dirty && <Button onClick={saveEdits}><Save className="size-4" />편집 저장</Button>}
              <Button variant="primary" onClick={render} loading={rendering} disabled={status.data ? !ttsOk : false}><Music className="size-4" />MP3 생성</Button>
            </div>
          </div>
          <p className="text-[12px] text-muted">미리듣기는 기기 내장(브라우저) 음성입니다. MP3는 원어민 TTS로 생성되며, 이미 합성한 문장은 캐시를 재사용해 비용이 들지 않습니다.</p>
          {rendering && <Notice>MP3를 생성하는 중입니다… {Math.round((now - renderStart) / 1000)}초 경과. 처음 합성하는 문장이 많으면 몇 분 걸릴 수 있습니다. 이 창을 닫지 마세요.</Notice>}
          {renderMsg && (renderMsg.tone === "ok" ? <div className="rounded-xl border border-[#cfe3d6] bg-[#eef6f1] p-3 text-sm text-ok">{renderMsg.text}</div> : <ErrorBox error={renderMsg.text} />)}
          <ol className="max-h-[480px] divide-y divide-line overflow-y-auto rounded-xl border border-line">
            {script.segments.map((g, i) => (
              <li key={i} className={cx("flex items-center gap-2 px-2 py-1.5", seg.playing && seg.index === i && "bg-blush")}>
                <span className="w-8 shrink-0 text-right text-[11px] tabular-nums text-muted">{g.item + 1}</span>
                {g.type === "pause" ? (
                  <>
                    <span className="text-[13px] text-muted">쉼</span>
                    <input type="number" min={100} max={20000} step={100} value={g.ms} onChange={(e) => editSeg(i, { ms: Number(e.target.value) } as Partial<Seg>)} className="h-8 w-24 rounded-lg border border-line px-2 text-sm" aria-label="쉼 길이(ms)" />
                    <span className="flex-1 text-[12px] text-muted">ms</span>
                  </>
                ) : (
                  <>
                    <select value={g.lang} onChange={(e) => editSeg(i, { lang: e.target.value as "zh" | "ko" | "en" } as Partial<Seg>)} className="h-8 rounded-lg border border-line bg-surface px-1 text-[12.5px]" aria-label="언어">
                      {(["zh", "ko", "en"] as const).map((l) => <option key={l} value={l}>{LANG_LABEL[l]}</option>)}
                    </select>
                    <input value={g.text} onChange={(e) => editSeg(i, { text: e.target.value } as Partial<Seg>)} className={cx("h-8 min-w-0 flex-1 rounded-lg border border-transparent px-2 text-sm hover:border-line focus:border-rose focus:outline-none", g.lang === "zh" && "zh")} aria-label="문장" />
                    {g.rate !== 1 && <span className="text-[11px] text-muted">{g.rate}x</span>}
                    {g.speaker !== undefined && <span className="text-[11px] text-muted">화자{g.speaker + 1}</span>}
                    <button onClick={() => seg.play(script.segments, i)} aria-label="여기부터 듣기" className="rounded p-1.5 text-muted hover:bg-blush-2"><Play className="size-3.5" /></button>
                  </>
                )}
                <button onClick={() => insertPause(i)} aria-label="뒤에 쉼 추가" title="뒤에 쉼 추가" className="rounded p-1.5 text-muted hover:bg-blush-2"><Plus className="size-3.5" /></button>
                <button onClick={() => removeSeg(i)} aria-label="구간 삭제" className="rounded p-1.5 text-muted hover:bg-blush-2 hover:text-bad"><Trash2 className="size-3.5" /></button>
              </li>
            ))}
          </ol>
        </Card>
      )}

      <PlaylistPanel refreshKey={refreshKey} />
    </div>
  );
}
