"use client";
import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus, Search, Download, Trash2, FolderPlus, AlertTriangle, Layers, AudioLines, MessagesSquare, Merge, X } from "lucide-react";
import { api, useApi, relTime, fmtDate } from "@/lib/client";
import { Badge, Button, Card, Checkbox, Empty, ErrorBox, Field, Input, Modal, OriginBadge, PageHeader, Select, Spinner, Textarea, Toggle, useToast, cx } from "@/components/ui";
import { Zh, ShowToggles } from "@/components/zh";
import { CATEGORY_KO, DEFAULT_CATEGORIES, catLabel } from "../materials/_shared";

type Vocab = {
  id: string; hanzi: string; pinyin: string; ko: string; en: string; pos: string | null; example: string | null; example_pinyin: string | null; example_ko: string | null;
  topic: string | null; category: string | null; tags: string[]; hsk: string | null; register: string | null; notes: string | null; origin: string; mastery: string;
  skill_recognition: number; skill_listening: number; skill_speaking: number; weak: number; created_at: string; updated_at: string;
  sources?: { source_type: string; source_id: string; title: string | null }[];
  review?: { due: string; reps: number; last_review: string | null } | null;
};
type Collection = { id: string; name: string; n: number };
type Dup = { a: string; b: string; ah: string; bh: string };

const MASTERY: [string, string, "neutral" | "rose" | "ok" | "warn"][] = [
  ["new", "새 단어", "neutral"], ["learning", "학습 중", "warn"], ["familiar", "익숙함", "rose"], ["confident", "자신 있음", "rose"], ["mastered", "완전 습득", "ok"],
];
const mLabel = (m: string) => MASTERY.find((x) => x[0] === m) || MASTERY[0];

export default function Page() {
  return (
    <Suspense fallback={<Spinner />}>
      <VocabPage />
    </Suspense>
  );
}

function VocabPage() {
  const sp = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const [q, setQ] = useState("");
  const [qd, setQd] = useState("");
  const [mastery, setMastery] = useState("");
  const [category, setCategory] = useState("");
  const [weak, setWeak] = useState(sp.get("weak") === "1");
  const [material, setMaterial] = useState(sp.get("material") || "");
  const [collection, setCollection] = useState(sp.get("collection") || "");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [editId, setEditId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [colOpen, setColOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [dupsOpen, setDupsOpen] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const t = setTimeout(() => setQd(q), 250);
    return () => clearTimeout(t);
  }, [q]);
  const url = useMemo(() => {
    const p = new URLSearchParams();
    if (qd) p.set("q", qd);
    if (mastery) p.set("mastery", mastery);
    if (category) p.set("category", category);
    if (weak) p.set("weak", "1");
    if (material) p.set("material", material);
    if (collection) p.set("collection", collection);
    return `/api/vocab?${p}`;
  }, [qd, mastery, category, weak, material, collection]);
  const { data, error, loading, reload } = useApi<{ vocab: Vocab[] }>(url);
  const cols = useApi<{ collections: Collection[] }>("/api/vocab/collections");
  const list = data?.vocab || [];
  const ids = [...sel];
  const selected = list.filter((v) => sel.has(v.id));
  const cats = [...new Set([...DEFAULT_CATEGORIES, ...list.map((v) => v.category).filter(Boolean) as string[]])];

  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const run = async (key: string, fn: () => Promise<void>) => {
    setBusy(key);
    try { await fn(); } catch (e) { toast((e as Error).message, "bad"); } finally { setBusy(null); }
  };

  return (
    <div>
      <PageHeader
        title="단어장"
        sub={data ? `${list.length}개 · 숙련도는 실제 복습 결과로만 바뀝니다` : undefined}
        action={
          <>
            <a href="/api/export?what=vocab"><Button size="sm"><Download className="size-4" />CSV</Button></a>
            <Button size="sm" onClick={() => setDupsOpen(true)}><Merge className="size-4" />중복 찾기</Button>
            <Button size="sm" variant="primary" onClick={() => setAdding(true)}><Plus className="size-4" />단어 추가</Button>
          </>
        }
      />

      <Card className="mb-4 space-y-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="한자·병음·한국어·영어·태그 검색" className="pl-9" aria-label="단어 검색" />
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <Select value={mastery} onChange={(e) => setMastery(e.target.value)} aria-label="숙련도">
            <option value="">모든 숙련도</option>
            {MASTERY.map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </Select>
          <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="카테고리">
            <option value="">모든 카테고리</option>
            {cats.map((c) => <option key={c} value={c}>{catLabel(c)}</option>)}
          </Select>
          <div className="col-span-2 flex items-center sm:col-span-1"><Toggle checked={weak} onChange={setWeak} label="약한 단어만" /></div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {material && (
            <button onClick={() => { setMaterial(""); router.replace("/vocabulary"); }} className="inline-flex h-7 items-center gap-1 rounded-full bg-blush px-3 text-[12.5px] text-rose-dark">
              자료 필터 <X className="size-3" />
            </button>
          )}
          {(cols.data?.collections || []).map((c) => (
            <button key={c.id} onClick={() => setCollection(collection === c.id ? "" : c.id)} className={cx("h-7 rounded-full px-3 text-[12.5px]", collection === c.id ? "bg-rose text-white" : "bg-[#f3eeec] text-muted hover:text-ink")}>
              {c.name} {c.n}
            </button>
          ))}
          <span className="flex-1" />
          <ShowToggles />
        </div>
      </Card>

      {sel.size > 0 && (
        <div className="sticky top-2 z-20 mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface/95 p-3 backdrop-blur">
          <span className="mr-1 text-sm font-medium">{sel.size}개 선택</span>
          <Button size="sm" variant="primary" loading={busy === "audio"} onClick={() => run("audio", async () => {
            const r = await api<{ id: string }>("/api/audio/script", { body: { format: "vocab_repeat", source: { vocabIds: ids } } });
            router.push(`/audio?script=${r.id}`);
          })}><AudioLines className="size-4" />오디오 만들기</Button>
          <Button size="sm" onClick={() => router.push(`/conversation?targets=${encodeURIComponent(selected.map((v) => v.hanzi).join(","))}`)}><MessagesSquare className="size-4" />연습 회화</Button>
          <Link href="/review"><Button size="sm"><Layers className="size-4" />복습하기</Button></Link>
          <Button size="sm" onClick={() => setColOpen(true)}><FolderPlus className="size-4" />컬렉션</Button>
          <Button size="sm" loading={busy === "weak"} onClick={() => run("weak", async () => {
            for (const id of ids) await api("/api/vocab", { method: "PATCH", body: { id, patch: { weak: 1 } } });
            toast(`${ids.length}개를 약한 단어로 표시했습니다.`);
            reload();
          })}><AlertTriangle className="size-4" />약한 단어로</Button>
          {sel.size >= 2 && <Button size="sm" onClick={() => setMergeOpen(true)}><Merge className="size-4" />병합</Button>}
          <Button size="sm" variant="danger" loading={busy === "del"} onClick={() => {
            if (!confirm(`${ids.length}개 단어와 복습 기록을 삭제할까요?`)) return;
            run("del", async () => { await api("/api/vocab", { method: "DELETE", body: { ids } }); setSel(new Set()); toast("삭제했습니다."); reload(); });
          }}><Trash2 className="size-4" />삭제</Button>
          <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>해제</Button>
        </div>
      )}

      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data ? (
        <Spinner />
      ) : list.length === 0 ? (
        <Empty title={qd || mastery || category || weak || material || collection ? "조건에 맞는 단어가 없습니다" : "단어장이 비어 있습니다"} action={<div className="flex gap-2"><Link href="/materials?new=1"><Button variant="primary">자료 올리기</Button></Link><Button onClick={() => setAdding(true)}>직접 추가</Button></div>}>
          자료를 분석한 뒤 승인하거나, 회화 리포트에서 저장하거나, 직접 추가할 수 있습니다.
        </Empty>
      ) : (
        <>
          <div className="mb-2 flex items-center gap-2 px-1">
            <Checkbox checked={sel.size === list.length} onChange={(v) => setSel(v ? new Set(list.map((x) => x.id)) : new Set())} label={<span className="text-[13px] text-muted">전체 선택</span>} />
          </div>
          <ul className="space-y-2">
            {list.map((v) => {
              const [, ml, tone] = mLabel(v.mastery);
              return (
                <li key={v.id}>
                  <Card className={cx("flex items-start gap-3 !p-3 sm:!p-4", sel.has(v.id) && "border-rose")}>
                    <div className="pt-1.5"><Checkbox checked={sel.has(v.id)} onChange={() => toggle(v.id)} /></div>
                    <div
                      role="button"
                      tabIndex={0}
                      className="min-w-0 flex-1 cursor-pointer text-left"
                      onClick={() => setEditId(v.id)}
                      onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), setEditId(v.id))}
                      aria-label={`${v.hanzi} 편집`}
                    >
                      <Zh zh={v.hanzi} pinyin={v.pinyin} ko={v.ko || "(뜻 미입력)"} en={v.en} />
                    </div>
                    <div className="flex shrink-0 flex-col items-end gap-1">
                      <div className="flex gap-1">
                        {v.weak ? <Badge tone="bad">약함</Badge> : null}
                        <Badge tone={tone}>{ml}</Badge>
                      </div>
                      <Skills v={v} />
                      <span className="text-[11.5px] text-muted">{v.review ? (v.review.reps ? `다음 복습 ${relTime(v.review.due)}` : "복습 대기") : ""}</span>
                      <OriginBadge origin={v.origin} />
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {adding && <AddModal onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} cats={cats} />}
      {editId && <EditModal id={editId} cats={cats} onClose={() => setEditId(null)} onSaved={reload} />}
      <CollectionModal open={colOpen} onClose={() => setColOpen(false)} existing={cols.data?.collections || []} onSave={async (name) => {
        await api("/api/vocab/collections", { body: { name, vocabIds: ids } });
        toast(`'${name}' 컬렉션에 ${ids.length}개 추가했습니다.`);
        setColOpen(false);
        cols.reload();
      }} />
      {mergeOpen && <MergeModal items={selected} onClose={() => setMergeOpen(false)} onDone={() => { setMergeOpen(false); setSel(new Set()); reload(); }} />}
      {dupsOpen && <DupsModal onClose={() => setDupsOpen(false)} onDone={reload} />}
    </div>
  );
}

function Skills({ v }: { v: Vocab }) {
  const items: [string, number][] = [["인식", v.skill_recognition], ["듣기", v.skill_listening], ["말하기", v.skill_speaking]];
  return (
    <div className="flex gap-2" title="복습 결과로 계산된 기술별 단계 (0–4)">
      {items.map(([l, n]) => (
        <span key={l} className="flex items-center gap-1 text-[11px] text-muted">
          {l}
          <span className="flex gap-px">
            {[0, 1, 2, 3].map((i) => <span key={i} className={cx("h-2 w-1 rounded-sm", i < n ? "bg-rose" : "bg-[#e9e1df]")} />)}
          </span>
        </span>
      ))}
    </div>
  );
}

type Form = Record<string, string>;
const FIELDS: [keyof Vocab & string, string, "input" | "textarea" | "zh"][] = [
  ["hanzi", "중국어 (간체)", "zh"], ["pinyin", "병음 (비우면 자동)", "input"], ["ko", "한국어 뜻", "input"], ["en", "영어 뜻", "input"], ["pos", "품사", "input"],
  ["hsk", "HSK", "input"], ["example", "예문", "zh"], ["example_pinyin", "예문 병음 (비우면 자동)", "input"], ["example_ko", "예문 번역", "input"],
  ["topic", "주제", "input"], ["notes", "메모", "textarea"],
];

function VocabForm({ f, setF, cats }: { f: Form; setF: (f: Form) => void; cats: string[] }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {FIELDS.map(([k, label, t]) => (
        <Field key={k} label={label} className={t === "textarea" || k === "example" ? "sm:col-span-2" : ""}>
          {t === "textarea" ? <Textarea rows={3} value={f[k] || ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} /> : <Input className={t === "zh" ? "zh" : ""} value={f[k] || ""} onChange={(e) => setF({ ...f, [k]: e.target.value })} />}
        </Field>
      ))}
      <Field label="카테고리">
        <Input list="ml-vcats" value={f.category || ""} onChange={(e) => setF({ ...f, category: e.target.value })} />
        <datalist id="ml-vcats">{cats.map((c) => <option key={c} value={c}>{CATEGORY_KO[c] || c}</option>)}</datalist>
      </Field>
      <Field label="문체">
        <Select value={f.register || ""} onChange={(e) => setF({ ...f, register: e.target.value })}>
          <option value="">—</option><option value="spoken">구어</option><option value="business">비즈니스</option><option value="formal">서면·격식</option><option value="casual">캐주얼</option>
        </Select>
      </Field>
      <Field label="태그" hint="쉼표로 구분" className="sm:col-span-2"><Input value={f.tags || ""} onChange={(e) => setF({ ...f, tags: e.target.value })} /></Field>
    </div>
  );
}
const toPatch = (f: Form) => {
  const o: Record<string, unknown> = {};
  for (const [k] of FIELDS) o[k] = (f[k] || "").trim() || (k === "hanzi" || k === "pinyin" || k === "ko" || k === "en" ? "" : null);
  o.category = f.category?.trim() || null;
  o.register = f.register || null;
  o.tags = (f.tags || "").split(",").map((t) => t.trim()).filter(Boolean);
  return o;
};

function AddModal({ onClose, onSaved, cats }: { onClose: () => void; onSaved: () => void; cats: string[] }) {
  const toast = useToast();
  const [f, setF] = useState<Form>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal open onClose={onClose} title="단어 추가" wide>
      <VocabForm f={f} setF={setF} cats={cats} />
      {err && <div className="mt-3"><ErrorBox error={err} /></div>}
      <div className="mt-4 flex justify-end gap-2">
        <Button onClick={onClose}>취소</Button>
        <Button variant="primary" loading={busy} onClick={async () => {
          setErr(null);
          if (!f.hanzi?.trim()) return setErr("중국어를 입력하세요.");
          setBusy(true);
          try {
            const p = toPatch(f);
            for (const k of Object.keys(p)) if (p[k] === null || p[k] === "") delete p[k];
            const r = await api<{ created: boolean }>("/api/vocab", { body: p });
            toast(r.created ? "추가했습니다. 복습에 포함됩니다." : "이미 있는 단어라 빈 항목만 채웠습니다.");
            onSaved();
          } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
        }}>추가</Button>
      </div>
    </Modal>
  );
}

function EditModal({ id, onClose, onSaved, cats }: { id: string; onClose: () => void; onSaved: () => void; cats: string[] }) {
  const toast = useToast();
  const { data, error, loading } = useApi<{ vocab: Vocab | null }>(`/api/vocab?id=${id}`);
  const [f, setF] = useState<Form | null>(null);
  const [weak, setWeak] = useState(false);
  const [busy, setBusy] = useState(false);
  const v = data?.vocab;
  useEffect(() => {
    if (!v) return;
    const o: Form = {};
    for (const [k] of FIELDS) o[k] = (v[k] as string) || "";
    o.category = v.category || "";
    o.register = v.register || "";
    o.tags = v.tags.join(", ");
    setF(o);
    setWeak(!!v.weak);
  }, [v]);
  return (
    <Modal open onClose={onClose} title="단어 편집" wide>
      {loading && <Spinner />}
      {error && <ErrorBox error={error} />}
      {v && f && (
        <div className="space-y-4">
          <div className="rounded-xl bg-blush-2 p-3"><Zh zh={v.hanzi} pinyin={v.pinyin} ko={v.ko} en={v.en} size="lg" /></div>
          <VocabForm f={f} setF={setF} cats={cats} />
          <Toggle checked={weak} onChange={setWeak} label="약한 단어 (복습·회화·드라이빙에서 우선)" />
          <div className="grid gap-1 text-[13px] text-muted sm:grid-cols-2">
            <span>숙련도: {mLabel(v.mastery)[1]}</span>
            <span>추가: {fmtDate(v.created_at)}</span>
            <span>마지막 복습: {v.review?.last_review ? fmtDate(v.review.last_review) : "—"}</span>
            <span>출처: <OriginBadge origin={v.origin} /></span>
          </div>
          {v.sources && v.sources.length > 0 && (
            <div>
              <div className="mb-1 text-[13px] font-medium text-muted">연결된 자료·회화</div>
              <ul className="space-y-1 text-sm">
                {v.sources.map((s) => (
                  <li key={s.source_type + s.source_id}>
                    <Link className="text-rose hover:underline" href={s.source_type === "material" ? `/materials/${s.source_id}` : `/conversation/${s.source_id}`}>
                      {s.source_type === "material" ? "자료" : "회화"} · {s.title || s.source_id}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
            <Button variant="danger" className="mr-auto" onClick={async () => {
              if (!confirm(`'${v.hanzi}'와 복습 기록을 삭제할까요?`)) return;
              try { await api("/api/vocab", { method: "DELETE", body: { ids: [id] } }); toast("삭제했습니다."); onSaved(); onClose(); } catch (e) { toast((e as Error).message, "bad"); }
            }}><Trash2 className="size-4" />삭제</Button>
            <Button onClick={onClose}>취소</Button>
            <Button variant="primary" loading={busy} onClick={async () => {
              if (!f.hanzi.trim()) return toast("중국어는 비울 수 없습니다.", "bad");
              setBusy(true);
              try {
                await api("/api/vocab", { method: "PATCH", body: { id, patch: { ...toPatch(f), weak: weak ? 1 : 0 } } });
                toast("저장했습니다.");
                onSaved();
                onClose();
              } catch (e) { toast((e as Error).message, "bad"); } finally { setBusy(false); }
            }}>저장</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

function CollectionModal({ open, onClose, onSave, existing }: { open: boolean; onClose: () => void; onSave: (name: string) => Promise<void>; existing: Collection[] }) {
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal open={open} onClose={onClose} title="컬렉션에 추가">
      <Field label="컬렉션 이름" hint="새 이름이면 새로 만듭니다">
        <Input list="ml-cols" value={name} onChange={(e) => setName(e.target.value)} placeholder="예: 다음 주 인터뷰" />
        <datalist id="ml-cols">{existing.map((c) => <option key={c.id} value={c.name} />)}</datalist>
      </Field>
      {err && <div className="mt-3"><ErrorBox error={err} /></div>}
      <div className="mt-4 flex justify-end gap-2">
        <Button onClick={onClose}>취소</Button>
        <Button variant="primary" loading={busy} onClick={async () => {
          setErr(null); setBusy(true);
          try { await onSave(name.trim()); setName(""); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
        }}>추가</Button>
      </div>
    </Modal>
  );
}

function MergeModal({ items, onClose, onDone }: { items: Vocab[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [keep, setKeep] = useState(items[0]?.id);
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} title="단어 병합">
      <p className="mb-3 text-sm text-muted">남길 항목을 고르세요. 나머지 항목의 빈 칸 정보·태그·출처·더 많이 진행된 복습 기록이 합쳐지고 나머지는 삭제됩니다.</p>
      <ul className="space-y-2">
        {items.map((v) => (
          <li key={v.id}>
            <label className={cx("flex cursor-pointer items-start gap-3 rounded-xl border p-3", keep === v.id ? "border-rose bg-blush-2" : "border-line")}>
              <input type="radio" name="keep" checked={keep === v.id} onChange={() => setKeep(v.id)} className="mt-1.5 accent-[#b4636f]" />
              <Zh zh={v.hanzi} pinyin={v.pinyin} ko={v.ko} speak={false} size="sm" />
            </label>
          </li>
        ))}
      </ul>
      <div className="mt-4 flex justify-end gap-2">
        <Button onClick={onClose}>취소</Button>
        <Button variant="primary" loading={busy} onClick={async () => {
          setBusy(true);
          try { await api("/api/vocab/merge", { body: { keepId: keep, mergeIds: items.map((i) => i.id).filter((i) => i !== keep) } }); toast("병합했습니다."); onDone(); }
          catch (e) { toast((e as Error).message, "bad"); } finally { setBusy(false); }
        }}>병합</Button>
      </div>
    </Modal>
  );
}

function DupsModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const { data, error, loading, reload } = useApi<{ duplicates: Dup[] }>("/api/vocab?dups=1&q=__none__");
  const dups = data?.duplicates || [];
  return (
    <Modal open onClose={onClose} title="중복 후보">
      <p className="mb-3 text-[13px] text-muted">뜻이 같고 한 단어가 다른 단어를 포함하는 쌍입니다. 남길 쪽을 눌러 병합하세요.</p>
      {loading && <Spinner />}
      {error && <ErrorBox error={error} />}
      {data && !dups.length && <Empty title="중복 후보가 없습니다" />}
      <ul className="space-y-2">
        {dups.map((d) => (
          <li key={d.a + d.b} className="flex flex-wrap items-center gap-2 rounded-xl border border-line p-3">
            <span className="zh text-lg">{d.ah}</span><span className="text-muted">↔</span><span className="zh text-lg">{d.bh}</span>
            <span className="flex-1" />
            {[[d.a, d.ah, d.b], [d.b, d.bh, d.a]].map(([keepId, h, other]) => (
              <Button key={keepId} size="sm" onClick={async () => {
                try { await api("/api/vocab/merge", { body: { keepId, mergeIds: [other] } }); toast(`'${h}'로 병합했습니다.`); reload(); onDone(); }
                catch (e) { toast((e as Error).message, "bad"); }
              }}><span className="zh">{h}</span> 남기기</Button>
            ))}
          </li>
        ))}
      </ul>
    </Modal>
  );
}
