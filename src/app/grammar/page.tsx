"use client";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Plus, Search, Pencil, Trash2, Sparkles, RotateCcw, Check } from "lucide-react";
import { api, useApi } from "@/lib/client";
import { Badge, Button, Card, Empty, ErrorBox, Field, Input, Modal, OriginBadge, PageHeader, Spinner, Textarea, Toggle, useToast, cx } from "@/components/ui";
import { Zh, ShowToggles, SpeakButton } from "@/components/zh";

type Ex = { zh: string; pinyin: string; ko: string };
type Grammar = {
  id: string; pattern: string; explanation_ko: string; examples: Ex[]; common_mistakes: string | null; similar: string | null; professional_usage: string | null;
  variants: string | null; source_material_id: string | null; source_title?: string | null; origin: string; notes: string | null; weak: number; created_at: string; mistake_count?: number;
};
type Exercise = { type: "reorder" | "cloze" | "translate" | "error_correction" | "choose" | "speak"; prompt_ko: string; question: string; options: string[]; answer: string; explanation_ko: string };

const TYPE_KO: Record<Exercise["type"], string> = { reorder: "문장 배열", cloze: "빈칸 채우기", translate: "번역", error_correction: "오류 고치기", choose: "표현 고르기", speak: "말하기" };

export default function GrammarPage() {
  const toast = useToast();
  const [q, setQ] = useState("");
  const [qd, setQd] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setQd(q), 250);
    return () => clearTimeout(t);
  }, [q]);
  const { data, error, loading, reload } = useApi<{ grammar: Grammar[] }>(`/api/grammar${qd ? `?q=${encodeURIComponent(qd)}` : ""}`);
  const [edit, setEdit] = useState<Grammar | "new" | null>(null);
  const [practice, setPractice] = useState<{ g: Grammar; ex: Exercise[] } | null>(null);
  const [genBusy, setGenBusy] = useState<string | null>(null);
  const list = data?.grammar || [];

  const gen = async (g: Grammar) => {
    setGenBusy(g.id);
    try {
      const r = await api<{ exercises: Exercise[] }>("/api/grammar", { body: { action: "exercises", id: g.id, pattern: g.pattern } });
      setPractice({ g, ex: r.exercises });
    } catch (e) {
      toast((e as Error).message, "bad");
    } finally {
      setGenBusy(null);
    }
  };

  return (
    <div>
      <PageHeader
        title="문법·표현"
        sub="자료와 실제 회화 실수에서 모은 패턴입니다. 실수가 반복된 패턴이 위에 표시됩니다."
        action={<Button variant="primary" size="sm" onClick={() => setEdit("new")}><Plus className="size-4" />패턴 추가</Button>}
      />
      <Card className="mb-4 flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="패턴·설명 검색" className="pl-9" aria-label="문법 검색" />
        </div>
        <ShowToggles />
      </Card>

      {practice && <Practice g={practice.g} exercises={practice.ex} onClose={() => setPractice(null)} onRegenerate={() => gen(practice.g)} busy={genBusy === practice.g.id} />}

      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data ? (
        <Spinner />
      ) : list.length === 0 ? (
        <Empty title={qd ? "검색 결과가 없습니다" : "아직 문법 패턴이 없습니다"} action={<Link href="/materials"><Button variant="primary">자료에서 문법 가져오기</Button></Link>}>
          자료를 AI 분석한 뒤 문법 항목을 승인하거나, 직접 추가하세요.
        </Empty>
      ) : (
        <ul className="space-y-3">
          {list.map((g) => (
            <li key={g.id}>
              <Card>
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="zh text-xl font-medium">{g.pattern}</div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {g.weak ? <Badge tone="bad">약함</Badge> : null}
                      {g.mistake_count ? <Badge tone="warn">회화 실수 {g.mistake_count}회</Badge> : null}
                      <OriginBadge origin={g.origin === "material" ? "source" : g.origin} />
                      {g.source_material_id && (
                        <Link href={`/materials/${g.source_material_id}`} className="text-[12px] text-rose hover:underline">{g.source_title || "원본 자료"}</Link>
                      )}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <Button size="sm" variant="soft" loading={genBusy === g.id} onClick={() => gen(g)}><Sparkles className="size-4" />연습 문제</Button>
                    <button onClick={() => setEdit(g)} className="rounded-lg p-2 text-muted hover:bg-blush-2" aria-label="수정"><Pencil className="size-4" /></button>
                    <button
                      onClick={async () => {
                        if (!confirm(`'${g.pattern}'을(를) 삭제할까요?`)) return;
                        try { await api("/api/grammar", { method: "DELETE", body: { id: g.id } }); reload(); } catch (e) { toast((e as Error).message, "bad"); }
                      }}
                      className="rounded-lg p-2 text-muted hover:text-bad" aria-label="삭제"
                    ><Trash2 className="size-4" /></button>
                  </div>
                </div>
                {g.explanation_ko && <p className="mt-2 text-sm leading-relaxed">{g.explanation_ko}</p>}
                {g.examples.length > 0 && (
                  <div className="mt-3 space-y-2">
                    {g.examples.map((e, i) => <Zh key={i} size="sm" zh={e.zh} pinyin={e.pinyin} ko={e.ko} className="border-l-2 border-line pl-3" />)}
                  </div>
                )}
                <dl className="mt-3 space-y-1 text-[13.5px]">
                  {g.common_mistakes && <Row k="자주 하는 실수" v={g.common_mistakes} tone="text-bad" />}
                  {g.similar && <Row k="비슷한 표현" v={g.similar} />}
                  {g.professional_usage && <Row k="업무에서" v={g.professional_usage} />}
                  {g.variants && <Row k="격식/비격식" v={g.variants} />}
                  {g.notes && <Row k="메모" v={g.notes} />}
                </dl>
              </Card>
            </li>
          ))}
        </ul>
      )}
      {edit && <EditModal g={edit === "new" ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </div>
  );
}

function Row({ k, v, tone }: { k: string; v: string; tone?: string }) {
  return (
    <div className="flex gap-2">
      <dt className={cx("w-24 shrink-0 font-medium text-muted", tone)}>{k}</dt>
      <dd className="min-w-0 whitespace-pre-line">{v}</dd>
    </div>
  );
}

function EditModal({ g, onClose, onSaved }: { g: Grammar | null; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const [f, setF] = useState({
    pattern: g?.pattern || "", explanation_ko: g?.explanation_ko || "", common_mistakes: g?.common_mistakes || "", similar: g?.similar || "",
    professional_usage: g?.professional_usage || "", variants: g?.variants || "", notes: g?.notes || "",
  });
  const [examples, setExamples] = useState<Ex[]>(g?.examples?.length ? g.examples : [{ zh: "", pinyin: "", ko: "" }]);
  const [weak, setWeak] = useState(!!g?.weak);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const labels: Record<string, string> = { pattern: "패턴", explanation_ko: "한국어 설명", common_mistakes: "자주 하는 실수", similar: "비슷한 표현", professional_usage: "업무 활용", variants: "격식/비격식 변형", notes: "메모" };
  return (
    <Modal open onClose={onClose} title={g ? "문법 수정" : "문법 추가"} wide>
      <div className="space-y-3">
        {Object.keys(f).map((k) => (
          <Field key={k} label={labels[k]}>
            {k === "pattern" ? (
              <Input className="zh" value={f[k as keyof typeof f]} onChange={(e) => setF({ ...f, [k]: e.target.value })} placeholder="예: 把 + 목적어 + 동사 + 결과" />
            ) : (
              <Textarea rows={2} value={f[k as keyof typeof f]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
            )}
          </Field>
        ))}
        <div>
          <div className="mb-1 text-[13px] font-medium text-muted">예문 <span className="font-normal">(병음 비우면 그대로 저장)</span></div>
          <div className="space-y-2">
            {examples.map((e, i) => (
              <div key={i} className="grid gap-1.5 rounded-xl border border-line p-2 sm:grid-cols-3">
                <Input className="zh" placeholder="중국어" value={e.zh} onChange={(ev) => setExamples(examples.map((x, j) => (j === i ? { ...x, zh: ev.target.value } : x)))} />
                <Input placeholder="병음" value={e.pinyin} onChange={(ev) => setExamples(examples.map((x, j) => (j === i ? { ...x, pinyin: ev.target.value } : x)))} />
                <div className="flex gap-1">
                  <Input placeholder="한국어" value={e.ko} onChange={(ev) => setExamples(examples.map((x, j) => (j === i ? { ...x, ko: ev.target.value } : x)))} />
                  <button onClick={() => setExamples(examples.filter((_, j) => j !== i))} className="px-1 text-muted hover:text-bad" aria-label="예문 삭제"><Trash2 className="size-4" /></button>
                </div>
              </div>
            ))}
          </div>
          <Button size="sm" variant="ghost" className="mt-1" onClick={() => setExamples([...examples, { zh: "", pinyin: "", ko: "" }])}><Plus className="size-4" />예문 추가</Button>
        </div>
        <Toggle checked={weak} onChange={setWeak} label="약한 패턴으로 표시 (복습 우선)" />
        {err && <ErrorBox error={err} />}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>취소</Button>
          <Button variant="primary" loading={busy} onClick={async () => {
            setErr(null);
            if (!f.pattern.trim()) return setErr("패턴을 입력하세요.");
            setBusy(true);
            const exs = examples.filter((e) => e.zh.trim());
            const payload = { ...f, examples: exs, weak: weak ? 1 : 0 };
            try {
              if (g) await api("/api/grammar", { method: "PATCH", body: { id: g.id, patch: payload } });
              else await api("/api/grammar", { body: payload });
              toast("저장했습니다.");
              onSaved();
            } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
          }}>저장</Button>
        </div>
      </div>
    </Modal>
  );
}

const norm = (x: string) => x.replace(/[\s，。！？,.!?、；;：:“”"'‘’]/g, "").toLowerCase();

function Practice({ g, exercises, onClose, onRegenerate, busy }: { g: Grammar; exercises: Exercise[]; onClose: () => void; onRegenerate: () => void; busy: boolean }) {
  const started = useRef(Date.now());
  const [done, setDone] = useState<Record<number, boolean | null>>({}); // true correct, false wrong, null self-check
  useEffect(() => {
    started.current = Date.now();
    setDone({});
  }, [exercises]);
  const finish = () => {
    const seconds = Math.round((Date.now() - started.current) / 1000);
    const graded = Object.values(done).filter((v) => v !== null);
    if (seconds >= 10)
      api("/api/activity", { body: { type: "grammar", seconds, meta: { grammarId: g.id, answered: Object.keys(done).length, correct: graded.filter(Boolean).length } } }).catch(() => {});
    onClose();
  };
  const correct = Object.values(done).filter((v) => v === true).length;
  const graded = Object.values(done).filter((v) => v !== null).length;
  return (
    <Card className="mb-4 border-rose">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-[13px] text-muted">연습 문제 · AI 생성</div>
          <div className="zh text-lg font-medium">{g.pattern}</div>
        </div>
        <div className="flex items-center gap-2">
          {graded > 0 && <Badge tone="rose">자동 채점 {correct}/{graded}</Badge>}
          <Button size="sm" loading={busy} onClick={onRegenerate}><RotateCcw className="size-4" />새 문제</Button>
          <Button size="sm" variant="primary" onClick={finish}><Check className="size-4" />연습 끝내기</Button>
        </div>
      </div>
      <ol className="space-y-3">
        {exercises.map((ex, i) => (
          <li key={i} className="rounded-xl border border-line p-3">
            <ExerciseView ex={ex} n={i + 1} onResult={(r) => setDone((d) => ({ ...d, [i]: r }))} />
          </li>
        ))}
      </ol>
    </Card>
  );
}

function ExerciseView({ ex, n, onResult }: { ex: Exercise; n: number; onResult: (r: boolean | null) => void }) {
  const [input, setInput] = useState("");
  const [picked, setPicked] = useState<number[]>([]);
  const [shown, setShown] = useState(false);
  const tokens = ex.type === "reorder" ? ex.question.split(/\s*\/\s*/).filter(Boolean) : [];
  const userAns = ex.type === "reorder" ? picked.map((i) => tokens[i]).join("") : input;
  const ok = norm(userAns) === norm(ex.answer);
  const check = (ans?: string) => {
    setShown(true);
    if (ex.type === "translate" || ex.type === "speak") onResult(null);
    else onResult(norm(ans ?? userAns) === norm(ex.answer));
  };
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[13px] font-semibold text-muted">{n}</span>
        <Badge>{TYPE_KO[ex.type] || ex.type}</Badge>
        <span className="text-sm">{ex.prompt_ko}</span>
      </div>
      {ex.type !== "reorder" && <p className="zh text-[16px]" lang="zh-CN">{ex.question}</p>}

      {ex.type === "reorder" && (
        <div className="space-y-2">
          <div className="zh min-h-11 rounded-xl border border-dashed border-line px-3 py-2 text-[16px]">{userAns || <span className="text-[13px] text-muted">아래 조각을 순서대로 누르세요</span>}</div>
          <div className="flex flex-wrap gap-1.5">
            {tokens.map((t, i) => (
              <button key={i} disabled={picked.includes(i) || shown} onClick={() => setPicked([...picked, i])} className="zh rounded-lg border border-line bg-surface px-2.5 py-1 text-[15px] disabled:opacity-30">{t}</button>
            ))}
            {picked.length > 0 && !shown && <Button size="sm" variant="ghost" onClick={() => setPicked([])}>다시</Button>}
          </div>
        </div>
      )}
      {ex.type === "choose" && ex.options.length > 0 && (
        <div className="grid gap-1.5 sm:grid-cols-2">
          {ex.options.map((o) => (
            <button key={o} disabled={shown} onClick={() => { setInput(o); check(o); }}
              className={cx("zh rounded-xl border px-3 py-2 text-left text-[15px]", shown && norm(o) === norm(ex.answer) ? "border-ok bg-[#e9f3ed]" : shown && input === o ? "border-bad bg-[#fbeceb]" : "border-line hover:bg-blush-2")}
            >{o}</button>
          ))}
        </div>
      )}
      {(ex.type === "cloze" || ex.type === "translate" || ex.type === "error_correction" || (ex.type === "choose" && !ex.options.length)) && (
        <Input className="zh" value={input} onChange={(e) => setInput(e.target.value)} disabled={shown} placeholder={ex.type === "cloze" ? "빈칸에 들어갈 말" : "중국어로 입력"} onKeyDown={(e) => e.key === "Enter" && !shown && check()} />
      )}
      {ex.type === "speak" && <p className="text-[13px] text-muted">소리 내어 답해 본 뒤 모범 답안을 확인하세요. (발음 평가는 말하기·발음 메뉴에서)</p>}

      {!shown && ex.type !== "choose" && (
        <Button size="sm" variant="soft" onClick={() => check()}>{ex.type === "speak" || ex.type === "translate" ? "모범 답안 보기" : "확인"}</Button>
      )}
      {shown && (
        <div className="rounded-xl bg-blush-2 p-3 text-sm">
          {ex.type !== "translate" && ex.type !== "speak" && <div className={cx("font-medium", ok ? "text-ok" : "text-bad")}>{ok ? "정답" : "다시 확인해 보세요"}</div>}
          <div className="flex items-center gap-1"><span className="text-muted">정답</span> <span className="zh text-[15px]">{ex.answer}</span><SpeakButton text={ex.answer} /></div>
          {ex.explanation_ko && <p className="mt-1 text-muted">{ex.explanation_ko}</p>}
        </div>
      )}
    </div>
  );
}
