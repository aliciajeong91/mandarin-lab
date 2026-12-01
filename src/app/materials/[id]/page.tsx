"use client";
import Link from "next/link";
import { use, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowLeft, Download, Sparkles, Wand2, Trash2, Check, Pencil, RefreshCw, MessagesSquare, Headphones, AudioLines, Lock, ChevronDown, ChevronUp } from "lucide-react";
import { api, useApi, fmtDate } from "@/lib/client";
import { Badge, Button, Card, Checkbox, Empty, ErrorBox, Field, Input, Modal, Notice, OriginBadge, Select, Spinner, Textarea, Toggle, useToast, cx } from "@/components/ui";
import { Zh, ShowToggles, SpeakButton } from "@/components/zh";
import { CATEGORY_KO, DEFAULT_CATEGORIES, STATUS_KO, catLabel, type MaterialRow } from "../_shared";

type Item = { id: string; material_id: string; kind: string; data: Record<string, unknown>; origin: "source" | "ai"; status: string; created_at: string };
type VocabLite = { id: string; hanzi: string; pinyin: string; ko: string; mastery: string };
type Detail = { material: MaterialRow & { text: string; items: Item[]; hasFile: boolean }; vocab: VocabLite[] };

const KINDS: { kind: string; label: string; regen: boolean }[] = [
  { kind: "vocab", label: "단어", regen: true },
  { kind: "phrase", label: "표현", regen: true },
  { kind: "grammar", label: "문법", regen: true },
  { kind: "dialogue", label: "대화문", regen: true },
  { kind: "listening", label: "듣기", regen: true },
  { kind: "speaking", label: "말하기", regen: true },
  { kind: "roleplay", label: "롤플레이", regen: true },
  { kind: "quiz", label: "퀴즈", regen: true },
  { kind: "sentence", label: "원문 문장", regen: false },
];
const REGISTER_KO: Record<string, string> = { spoken: "구어", business: "비즈니스", formal: "서면·격식", casual: "캐주얼" };
const s = (v: unknown) => (typeof v === "string" ? v : v == null ? "" : String(v));

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<Detail>(`/api/materials/${id}`);
  const [tab, setTab] = useState("vocab");
  const [analyzing, setAnalyzing] = useState<string | null>(null);
  const [aErr, setAErr] = useState<string | null>(null);
  const [editMeta, setEditMeta] = useState(false);
  const [showText, setShowText] = useState(false);

  const m = data?.material;
  const byKind = useMemo(() => {
    const g: Record<string, Item[]> = {};
    for (const it of m?.items || []) (g[it.kind] ||= []).push(it);
    return g;
  }, [m]);
  const firstTab = KINDS.find((k) => byKind[k.kind]?.length)?.kind;
  const activeTab = byKind[tab]?.length ? tab : firstTab || tab;

  const analyze = async (mode: "ai" | "basic", kind?: string) => {
    setAErr(null);
    setAnalyzing(kind ? `${mode}:${kind}` : mode);
    try {
      await api(`/api/materials/${id}/analyze`, { body: { mode, kind } });
      toast(kind ? "다시 생성했습니다." : mode === "ai" ? "AI 분석을 완료했습니다." : "기본 분석을 완료했습니다.");
      reload();
    } catch (e) {
      setAErr((e as Error).message);
    } finally {
      setAnalyzing(null);
    }
  };

  const approve = async (ids: string[]) => {
    if (!ids.length) return;
    try {
      const r = await api<{ vocabNew: number; vocabMerged: number; grammarNew: number }>("/api/items", { body: { ids } });
      const parts = [r.vocabNew && `새 단어 ${r.vocabNew}`, r.vocabMerged && `기존 단어 병합 ${r.vocabMerged}`, r.grammarNew && `새 문법 ${r.grammarNew}`].filter(Boolean);
      toast(parts.length ? `승인 완료 · ${parts.join(" · ")} (복습에 추가됨)` : `${ids.length}개 승인했습니다.`);
      reload();
    } catch (e) {
      toast((e as Error).message, "bad");
    }
  };
  const remove = async (ids: string[]) => {
    try {
      await api("/api/items", { method: "DELETE", body: { ids } });
      reload();
    } catch (e) {
      toast((e as Error).message, "bad");
    }
  };
  const saveItem = async (itemId: string, d: Record<string, unknown>) => {
    await api("/api/items", { method: "PATCH", body: { id: itemId, data: d } });
    reload();
  };
  const deleteMaterial = async () => {
    if (!confirm("이 자료와 생성된 학습 항목을 삭제할까요? (승인되어 단어장에 들어간 단어는 유지됩니다)")) return;
    try {
      await api(`/api/materials/${id}`, { method: "DELETE" });
      toast("삭제했습니다.");
      router.push("/materials");
    } catch (e) {
      toast((e as Error).message, "bad");
    }
  };

  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!m) return null;
  const items = byKind[activeTab] || [];
  const drafts = items.filter((i) => i.status !== "approved");
  const consentErr = aErr && /동의|설정|API|키|key/i.test(aErr);

  return (
    <div className="space-y-4">
      <Link href="/materials" className="inline-flex items-center gap-1 text-sm text-muted hover:text-ink"><ArrowLeft className="size-4" />내 자료</Link>

      <Card>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-semibold tracking-tight">{m.title}</h1>
            <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted">
              <Badge tone="rose">{catLabel(m.category)}</Badge>
              <Badge tone={m.status === "analyzed" ? "ok" : m.status === "error" ? "bad" : "neutral"}>{STATUS_KO[m.status] || m.status}</Badge>
              {m.difficulty && <Badge>{m.difficulty}</Badge>}
              {m.sensitive ? <Badge tone="warn"><Lock className="size-3" />민감 자료</Badge> : null}
              {m.topic && <span>{m.topic}</span>}
              <span>· {m.source_type.toUpperCase()}</span>
              <span>· 업로드 {fmtDate(m.created_at)}</span>
              {m.lesson_date && <span>· 수업 {fmtDate(m.lesson_date)}</span>}
            </div>
            {m.tags.length > 0 && <div className="mt-1 flex flex-wrap gap-1">{m.tags.map((t) => <span key={t} className="text-[12px] text-rose-dark">#{t}</span>)}</div>}
          </div>
          <div className="flex flex-wrap gap-2">
            {m.hasFile && (
              <a href={`/api/materials/${id}/file`}><Button size="sm"><Download className="size-4" />원본</Button></a>
            )}
            <Button size="sm" onClick={() => setEditMeta(true)}><Pencil className="size-4" />정보 수정</Button>
            <Button size="sm" variant="danger" onClick={deleteMaterial}><Trash2 className="size-4" />삭제</Button>
          </div>
        </div>
        {m.extraction_note && <div className="mt-3"><Notice tone="warn">{m.extraction_note}</Notice></div>}
        {m.analysis_summary && <p className="mt-3 text-sm leading-relaxed">{m.analysis_summary}</p>}

        <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
          <Button variant="primary" loading={analyzing === "ai"} disabled={!!analyzing || !!m.sensitive} onClick={() => analyze("ai")}>
            <Sparkles className="size-4" />{m.analysis_mode === "ai" ? "AI 다시 분석" : "AI 분석"}
          </Button>
          <Button loading={analyzing === "basic"} disabled={!!analyzing} onClick={() => analyze("basic")}>
            <Wand2 className="size-4" />기본 분석 (AI 없이)
          </Button>
          <span className="flex-1" />
          <Link href={`/conversation?materials=${id}`}><Button size="sm"><MessagesSquare className="size-4" />회화</Button></Link>
          <Link href={`/listening?material=${id}`}><Button size="sm"><Headphones className="size-4" />듣기</Button></Link>
          <Link href={`/audio?materials=${id}`}><Button size="sm"><AudioLines className="size-4" />오디오</Button></Link>
        </div>
        {analyzing === "ai" && <p className="mt-2 text-[13px] text-muted">AI가 자료를 분석하고 있습니다. 자료 길이에 따라 1–3분 걸릴 수 있습니다. 이 화면을 닫아도 분석은 계속됩니다.</p>}
        {m.sensitive ? <p className="mt-2 text-[13px] text-muted">민감 자료는 외부 AI로 보내지 않습니다. 기본 분석만 가능합니다.</p> : null}
        {aErr && (
          <div className="mt-3 space-y-1">
            <ErrorBox error={aErr} />
            {consentErr && <Link href="/settings" className="text-[13px] font-medium text-rose">설정에서 연결 상태·동의 확인하기 →</Link>}
          </div>
        )}
      </Card>

      <Card>
        <button className="flex w-full items-center justify-between text-left" onClick={() => setShowText(!showText)} aria-expanded={showText}>
          <span className="font-semibold">원문 텍스트 <span className="text-[13px] font-normal text-muted">{m.text.length.toLocaleString()}자</span></span>
          {showText ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
        </button>
        {showText && <SourceText id={id} text={m.text} onSaved={reload} />}
      </Card>

      {m.items.length === 0 ? (
        <Empty title="아직 생성된 학습 항목이 없습니다">
          &lsquo;AI 분석&rsquo;은 단어·표현·문법·대화문·연습 문제를 만들고, &lsquo;기본 분석&rsquo;은 AI 없이 단어 후보와 원문 문장을 뽑습니다.
        </Empty>
      ) : (
        <div>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1" role="tablist">
              {KINDS.filter((k) => byKind[k.kind]?.length).map((k) => (
                <button
                  key={k.kind}
                  role="tab"
                  aria-selected={activeTab === k.kind}
                  onClick={() => setTab(k.kind)}
                  className={cx("h-8 shrink-0 rounded-full px-3 text-[13px] font-medium", activeTab === k.kind ? "bg-rose text-white" : "bg-[#f3eeec] text-muted hover:text-ink")}
                >
                  {k.label} {byKind[k.kind].length}
                </button>
              ))}
            </div>
            <ShowToggles />
          </div>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <span className="text-[13px] text-muted">
              승인 {items.length - drafts.length} / {items.length}
              {["vocab", "phrase", "grammar"].includes(activeTab) && " · 승인하면 단어장/문법 라이브러리와 복습에 추가됩니다"}
            </span>
            <span className="flex-1" />
            {drafts.length > 0 && <Button size="sm" variant="soft" onClick={() => approve(drafts.map((d) => d.id))}><Check className="size-4" />모두 승인 ({drafts.length})</Button>}
            {KINDS.find((k) => k.kind === activeTab)?.regen && !m.sensitive && (
              <Button size="sm" loading={analyzing === `ai:${activeTab}`} disabled={!!analyzing} onClick={() => analyze("ai", activeTab)}>
                <RefreshCw className="size-4" />다시 생성
              </Button>
            )}
          </div>
          {activeTab === "quiz" ? (
            <QuizPanel items={items} onApprove={approve} onDelete={remove} onSave={saveItem} />
          ) : (
            <ul className="space-y-2">
              {items.map((it) => (
                <ItemCard key={it.id} item={it} materialId={id} onApprove={() => approve([it.id])} onDelete={() => remove([it.id])} onSave={(d) => saveItem(it.id, d)} />
              ))}
            </ul>
          )}
        </div>
      )}

      {data.vocab.length > 0 && (
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-[15px] font-semibold">이 자료에서 단어장에 추가된 단어 {data.vocab.length}</h2>
            <Link href={`/vocabulary?material=${id}`} className="text-[13px] text-rose">단어장에서 보기</Link>
          </div>
          <div className="flex flex-wrap gap-2">
            {data.vocab.map((v) => (
              <span key={v.id} className="inline-flex items-center gap-1.5 rounded-xl border border-line px-2.5 py-1">
                <span className="zh">{v.hanzi}</span>
                <span className="pinyin text-[12px]">{v.pinyin}</span>
                {v.ko && <span className="text-[12px] text-muted">{v.ko}</span>}
              </span>
            ))}
          </div>
        </Card>
      )}

      <MetaModal open={editMeta} onClose={() => setEditMeta(false)} material={m} onSaved={reload} />
    </div>
  );
}

function SourceText({ id, text, onSaved }: { id: string; text: string; onSaved: () => void }) {
  const toast = useToast();
  const [v, setV] = useState(text);
  const [busy, setBusy] = useState(false);
  return (
    <div className="mt-3 space-y-2">
      <Textarea rows={12} value={v} onChange={(e) => setV(e.target.value)} className="zh text-[15px]" lang="zh-CN" />
      <div className="flex justify-end gap-2">
        <span className="mr-auto text-[12.5px] text-muted">OCR·받아쓰기 오류를 고친 뒤 다시 분석하세요.</span>
        <Button
          size="sm"
          variant="primary"
          disabled={v === text}
          loading={busy}
          onClick={async () => {
            setBusy(true);
            try {
              await api(`/api/materials/${id}`, { method: "PATCH", body: { text: v } });
              toast("원문을 저장했습니다.");
              onSaved();
            } catch (e) {
              toast((e as Error).message, "bad");
            } finally {
              setBusy(false);
            }
          }}
        >
          저장
        </Button>
      </div>
    </div>
  );
}

function MetaModal({ open, onClose, material, onSaved }: { open: boolean; onClose: () => void; material: MaterialRow; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    title: material.title,
    category: material.category,
    topic: material.topic || "",
    tags: material.tags.join(", "),
    lesson_date: material.lesson_date || "",
    difficulty: material.difficulty || "",
    status: material.status,
    sensitive: !!material.sensitive,
  });
  const [busy, setBusy] = useState(false);
  const cats = [...new Set([...DEFAULT_CATEGORIES, material.category])];
  return (
    <Modal open={open} onClose={onClose} title="자료 정보 수정">
      <div className="space-y-3">
        <Field label="제목"><Input value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="카테고리" hint="직접 입력 가능">
            <Input list="ml-cats" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })} />
            <datalist id="ml-cats">{cats.map((c) => <option key={c} value={c}>{CATEGORY_KO[c] || c}</option>)}</datalist>
          </Field>
          <Field label="주제"><Input value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })} /></Field>
          <Field label="태그" hint="쉼표로 구분"><Input value={f.tags} onChange={(e) => setF({ ...f, tags: e.target.value })} /></Field>
          <Field label="수업 날짜"><Input type="date" value={f.lesson_date} onChange={(e) => setF({ ...f, lesson_date: e.target.value })} /></Field>
          <Field label="난이도"><Input value={f.difficulty} onChange={(e) => setF({ ...f, difficulty: e.target.value })} placeholder="예: HSK 5" /></Field>
          <Field label="학습 상태">
            <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
              {Object.entries(STATUS_KO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
        </div>
        <Toggle checked={f.sensitive} onChange={(v) => setF({ ...f, sensitive: v })} label="민감 자료 (외부 AI로 전송 안 함)" />
        <div className="flex justify-end gap-2 pt-2">
          <Button onClick={onClose}>취소</Button>
          <Button
            variant="primary"
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api(`/api/materials/${material.id}`, {
                  method: "PATCH",
                  body: { ...f, tags: f.tags.split(",").map((t) => t.trim()).filter(Boolean), lesson_date: f.lesson_date || null, difficulty: f.difficulty || null, topic: f.topic || null },
                });
                toast("저장했습니다.");
                onSaved();
                onClose();
              } catch (e) {
                toast((e as Error).message, "bad");
              } finally {
                setBusy(false);
              }
            }}
          >
            저장
          </Button>
        </div>
      </div>
    </Modal>
  );
}

function ItemCard({ item, materialId, onApprove, onDelete, onSave }: { item: Item; materialId: string; onApprove: () => void; onDelete: () => void; onSave: (d: Record<string, unknown>) => Promise<void> }) {
  const [editing, setEditing] = useState(false);
  const d = item.data;
  return (
    <li>
      <Card className={cx("!p-3 sm:!p-4", item.status === "approved" && "bg-[#fdfbfa]")}>
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            {editing ? (
              <ItemEditor
                data={d}
                onCancel={() => setEditing(false)}
                onSave={async (nd) => {
                  await onSave(nd);
                  setEditing(false);
                }}
              />
            ) : (
              <ItemView kind={item.kind} d={d} />
            )}
          </div>
          {!editing && (
            <div className="flex shrink-0 flex-col items-end gap-1.5">
              <div className="flex gap-1">
                <OriginBadge origin={item.origin} />
                {item.status === "approved" ? <Badge tone="ok">승인됨</Badge> : <Badge>초안</Badge>}
              </div>
              <div className="flex gap-0.5">
                {item.status !== "approved" && (
                  <button onClick={onApprove} className="rounded-lg p-1.5 text-ok hover:bg-[#e9f3ed]" aria-label="승인" title="승인"><Check className="size-4" /></button>
                )}
                <button onClick={() => setEditing(true)} className="rounded-lg p-1.5 text-muted hover:bg-blush-2" aria-label="수정" title="수정"><Pencil className="size-4" /></button>
                <button onClick={onDelete} className="rounded-lg p-1.5 text-muted hover:bg-[#fbeceb] hover:text-bad" aria-label="삭제" title="삭제"><Trash2 className="size-4" /></button>
              </div>
              {item.kind === "roleplay" && (
                <Link href={`/conversation?materials=${materialId}&roleplay=${item.id}`}><Button size="sm" variant="soft"><MessagesSquare className="size-4" />연습</Button></Link>
              )}
            </div>
          )}
        </div>
      </Card>
    </li>
  );
}

function ItemView({ kind, d }: { kind: string; d: Record<string, unknown> }) {
  if (kind === "vocab")
    return (
      <div>
        <Zh zh={s(d.hanzi)} pinyin={s(d.pinyin)} ko={s(d.ko) || "(뜻 없음 — 수정해서 입력)"} en={s(d.en)} />
        <div className="mt-1 flex flex-wrap gap-1">
          {!!d.pos && <Badge>{s(d.pos)}</Badge>}
          {!!d.hsk && <Badge>{s(d.hsk)}</Badge>}
          {!!d.register && <Badge>{REGISTER_KO[s(d.register)] || s(d.register)}</Badge>}
          {!!d.is_term && <Badge tone="rose">전문 용어</Badge>}
          {typeof d.count === "number" && <Badge>원문 {d.count}회</Badge>}
        </div>
        {!!d.example && <Zh className="mt-2 border-l-2 border-line pl-3" size="sm" zh={s(d.example)} pinyin={s(d.example_pinyin)} ko={s(d.example_ko)} />}
      </div>
    );
  if (kind === "phrase")
    return (
      <div>
        <Zh zh={s(d.zh)} pinyin={s(d.pinyin)} ko={s(d.ko)} literal={s(d.literal_ko) || null} />
        <div className="mt-1 flex flex-wrap gap-1">
          {!!d.kind && <Badge>{d.kind === "term" ? "전문 용어" : d.kind === "expression" ? "구어 표현" : "구문"}</Badge>}
          {!!d.register && <Badge>{REGISTER_KO[s(d.register)] || s(d.register)}</Badge>}
        </div>
        {!!d.simpler_alternative && <p className="mt-1 text-[13px]"><span className="text-muted">더 쉬운 표현: </span><span className="zh">{s(d.simpler_alternative)}</span></p>}
        {!!d.note_ko && <p className="mt-1 text-[13px] text-muted">{s(d.note_ko)}</p>}
      </div>
    );
  if (kind === "grammar") {
    const exs = (d.examples as { zh: string; pinyin: string; ko: string }[]) || [];
    return (
      <div className="space-y-1.5">
        <div className="zh text-lg font-medium">{s(d.pattern)}</div>
        <p className="text-sm">{s(d.explanation_ko)}</p>
        {exs.map((e, i) => <Zh key={i} size="sm" zh={e.zh} pinyin={e.pinyin} ko={e.ko} className="border-l-2 border-line pl-3" />)}
        {!!d.common_mistakes && <p className="text-[13px]"><span className="font-medium text-bad">자주 하는 실수 </span>{s(d.common_mistakes)}</p>}
        {!!d.similar && <p className="text-[13px]"><span className="font-medium text-muted">비슷한 표현 </span>{s(d.similar)}</p>}
        {!!d.professional_usage && <p className="text-[13px]"><span className="font-medium text-muted">업무 활용 </span>{s(d.professional_usage)}</p>}
        {!!d.variants && <p className="text-[13px]"><span className="font-medium text-muted">격식/비격식 </span>{s(d.variants)}</p>}
      </div>
    );
  }
  if (kind === "dialogue") {
    const lines = (d.lines as { speaker: string; zh: string; pinyin: string; ko: string }[]) || [];
    return (
      <div>
        <div className="mb-2 font-medium">{s(d.title)}</div>
        <ul className="space-y-2">
          {lines.map((l, i) => (
            <li key={i} className="flex gap-2">
              <span className="mt-1 w-12 shrink-0 truncate text-[12px] text-muted">{l.speaker}</span>
              <Zh size="sm" zh={l.zh} pinyin={l.pinyin} ko={l.ko} />
            </li>
          ))}
        </ul>
      </div>
    );
  }
  if (kind === "listening")
    return (
      <div>
        <Zh zh={s(d.zh)} pinyin={s(d.pinyin)} ko={s(d.ko)} />
        {!!d.question_ko && <p className="mt-2 text-[13.5px]"><span className="font-medium">Q. </span>{s(d.question_ko)}</p>}
        {!!d.answer_ko && <p className="text-[13px] text-muted">A. {s(d.answer_ko)}</p>}
      </div>
    );
  if (kind === "speaking")
    return (
      <div>
        <p className="text-sm font-medium">{s(d.prompt_ko)}</p>
        <Zh className="mt-1" size="sm" zh={s(d.model_answer_zh)} pinyin={s(d.pinyin)} ko={s(d.ko)} />
      </div>
    );
  if (kind === "roleplay")
    return (
      <div className="space-y-0.5 text-sm">
        <div className="font-medium">{s(d.title)}</div>
        <p><span className="text-muted">내 역할: </span>{s(d.user_role)}</p>
        <p><span className="text-muted">AI 역할: </span>{s(d.ai_role)}</p>
        <p><span className="text-muted">목표: </span>{s(d.objective)}</p>
        {!!d.background && <p className="text-[13px] text-muted">{s(d.background)}</p>}
      </div>
    );
  if (kind === "sentence") return <Zh size="sm" zh={s(d.zh)} pinyin={s(d.pinyin)} ko={s(d.ko)} />;
  return <pre className="whitespace-pre-wrap text-[13px]">{JSON.stringify(d, null, 2)}</pre>;
}

/** Generic editor: strings → inputs, booleans → checkbox, arrays/objects → JSON textarea. */
function ItemEditor({ data, onSave, onCancel }: { data: Record<string, unknown>; onSave: (d: Record<string, unknown>) => Promise<void>; onCancel: () => void }) {
  const [draft, setDraft] = useState<Record<string, string | boolean | number>>(() => {
    const o: Record<string, string | boolean | number> = {};
    for (const [k, v] of Object.entries(data)) o[k] = typeof v === "object" && v !== null ? JSON.stringify(v, null, 2) : (v as string | boolean | number);
    return o;
  });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const LABEL: Record<string, string> = {
    hanzi: "중국어", zh: "중국어", pinyin: "병음", ko: "한국어", en: "영어", pos: "품사", hsk: "HSK", register: "문체", example: "예문", example_pinyin: "예문 병음", example_ko: "예문 번역",
    literal_ko: "직역", simpler_alternative: "더 쉬운 표현", note_ko: "메모", pattern: "패턴", explanation_ko: "설명", examples: "예문(JSON)", common_mistakes: "자주 하는 실수",
    similar: "비슷한 표현", professional_usage: "업무 활용", variants: "격식/비격식", title: "제목", lines: "대사(JSON)", question_ko: "질문", answer_ko: "답",
    prompt_ko: "말하기 과제", model_answer_zh: "모범 답안", user_role: "내 역할", ai_role: "AI 역할", objective: "목표", background: "배경", type: "유형", question: "문제", options: "선택지(JSON)", answer: "정답",
  };
  return (
    <div className="space-y-2">
      {Object.entries(draft).map(([k, v]) =>
        typeof v === "boolean" ? (
          <Checkbox key={k} checked={v} onChange={(nv) => setDraft({ ...draft, [k]: nv })} label={LABEL[k] || k} />
        ) : typeof v === "number" ? null : (
          <Field key={k} label={LABEL[k] || k}>
            {String(v).length > 60 || String(v).includes("\n") ? (
              <Textarea rows={Math.min(10, String(v).split("\n").length + 1)} value={String(v)} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
            ) : (
              <Input value={String(v)} onChange={(e) => setDraft({ ...draft, [k]: e.target.value })} />
            )}
          </Field>
        )
      )}
      {err && <ErrorBox error={err} />}
      <div className="flex justify-end gap-2">
        <Button size="sm" onClick={onCancel}>취소</Button>
        <Button
          size="sm"
          variant="primary"
          loading={busy}
          onClick={async () => {
            setErr(null);
            const out: Record<string, unknown> = {};
            try {
              for (const [k, v] of Object.entries(draft)) {
                const orig = data[k];
                if (typeof orig === "object" && orig !== null) {
                  try {
                    out[k] = JSON.parse(String(v));
                  } catch {
                    throw new Error(`'${LABEL[k] || k}' 항목의 JSON 형식이 올바르지 않습니다.`);
                  }
                } else out[k] = v;
              }
              setBusy(true);
              await onSave(out);
            } catch (e) {
              setErr((e as Error).message);
            } finally {
              setBusy(false);
            }
          }}
        >
          저장
        </Button>
      </div>
    </div>
  );
}

function QuizPanel({ items, onApprove, onDelete, onSave }: { items: Item[]; onApprove: (ids: string[]) => void; onDelete: (ids: string[]) => void; onSave: (id: string, d: Record<string, unknown>) => Promise<void> }) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [editing, setEditing] = useState<string | null>(null);
  const norm = (x: string) => x.replace(/[\s，。！？,.!?、]/g, "").toLowerCase();
  const answered = items.filter((i) => revealed[i.id]);
  const correct = answered.filter((i) => norm(answers[i.id] || "") === norm(s(i.data.answer)));
  return (
    <div className="space-y-2">
      {answered.length > 0 && <p className="text-[13px] text-muted">확인한 문제 {answered.length}개 중 자동 채점 정답 {correct.length}개 (번역 문제는 직접 비교하세요)</p>}
      {items.map((it, n) => {
        const d = it.data;
        const opts = (d.options as string[]) || [];
        const ok = norm(answers[it.id] || "") === norm(s(d.answer));
        if (editing === it.id)
          return (
            <Card key={it.id} className="!p-3">
              <ItemEditor data={d} onCancel={() => setEditing(null)} onSave={async (nd) => { await onSave(it.id, nd); setEditing(null); }} />
            </Card>
          );
        return (
          <Card key={it.id} className="!p-3 sm:!p-4">
            <div className="mb-2 flex items-start justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="text-[13px] font-semibold text-muted">Q{n + 1}</span>
                <Badge>{d.type === "mcq" ? "객관식" : d.type === "cloze" ? "빈칸" : "번역"}</Badge>
                <OriginBadge origin={it.origin} />
                {it.status === "approved" && <Badge tone="ok">승인됨</Badge>}
              </div>
              <div className="flex gap-0.5">
                {it.status !== "approved" && <button onClick={() => onApprove([it.id])} className="rounded-lg p-1.5 text-ok hover:bg-[#e9f3ed]" aria-label="승인"><Check className="size-4" /></button>}
                <button onClick={() => setEditing(it.id)} className="rounded-lg p-1.5 text-muted hover:bg-blush-2" aria-label="수정"><Pencil className="size-4" /></button>
                <button onClick={() => onDelete([it.id])} className="rounded-lg p-1.5 text-muted hover:text-bad" aria-label="삭제"><Trash2 className="size-4" /></button>
              </div>
            </div>
            <p className="zh mb-2 text-[16px]">{s(d.question)}</p>
            {opts.length > 0 ? (
              <div className="grid gap-1.5 sm:grid-cols-2">
                {opts.map((o) => (
                  <button
                    key={o}
                    disabled={revealed[it.id]}
                    onClick={() => { setAnswers({ ...answers, [it.id]: o }); setRevealed({ ...revealed, [it.id]: true }); }}
                    className={cx(
                      "zh rounded-xl border px-3 py-2 text-left text-[15px]",
                      revealed[it.id] && norm(o) === norm(s(d.answer)) ? "border-ok bg-[#e9f3ed]" : revealed[it.id] && answers[it.id] === o ? "border-bad bg-[#fbeceb]" : "border-line hover:bg-blush-2"
                    )}
                  >
                    {o}
                  </button>
                ))}
              </div>
            ) : (
              <div className="flex gap-2">
                <Input value={answers[it.id] || ""} onChange={(e) => setAnswers({ ...answers, [it.id]: e.target.value })} placeholder="답을 입력하세요" className="zh" disabled={revealed[it.id]} />
                <Button onClick={() => setRevealed({ ...revealed, [it.id]: true })} disabled={revealed[it.id]}>확인</Button>
              </div>
            )}
            {revealed[it.id] && (
              <div className="mt-2 rounded-xl bg-blush-2 p-3 text-sm">
                {d.type !== "translate" && <div className={cx("font-medium", ok ? "text-ok" : "text-bad")}>{ok ? "정답" : "오답"}</div>}
                <div className="flex items-center gap-1">정답: <span className="zh">{s(d.answer)}</span><SpeakButton text={s(d.answer)} /></div>
                {!!d.explanation_ko && <p className="mt-1 text-muted">{s(d.explanation_ko)}</p>}
              </div>
            )}
          </Card>
        );
      })}
    </div>
  );
}
