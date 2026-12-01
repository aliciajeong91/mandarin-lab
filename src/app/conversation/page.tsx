"use client";
import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Mic, Keyboard, Plus, Pencil, Trash2, MessagesSquare, Check } from "lucide-react";
import { api, useApi, relTime, fmtMin } from "@/lib/client";
import { Button, Card, PageHeader, SectionTitle, Segmented, Field, Input, Select, Textarea, Toggle, Modal, Badge, Spinner, ErrorBox, Notice, Empty, useToast, cx } from "@/components/ui";
import LiveVoice from "./_live";
import TextSession from "./_text";
import { VOICES, type ConvSettings, type StartConfig } from "./_shared";

type Scenario = { id: string; title: string; user_role: string; ai_role: string; objective: string; background: string | null; material_ids: string[]; target_vocab: string[]; difficulty: string | null; duration_min: number | null; builtin: number };
type MaterialLite = { id: string; title: string; category: string; status: string; sensitive: number };
type Profile = { prefs: { speakingSpeed: number; aiVoice: string; sessionMinutes: number; correctionFrequency: "low" | "medium" | "high"; feedbackTiming: "immediate" | "end"; guidance: "low" | "medium" | "high"; show: { pinyin: boolean; ko: boolean } } };

const MODES = [
  { value: "guided" as const, label: "가이드 학습", desc: "선생님처럼 표현을 알려주고 질문·힌트·교정을 해 줍니다." },
  { value: "free" as const, label: "자유 회화", desc: "자연스러운 대화 상대. 교정은 최소화하고 유창성 위주." },
  { value: "roleplay" as const, label: "롤플레이", desc: "실제 업무 상황의 역할을 맡아 실감 나게 반응합니다." },
];

export default function Page() {
  return (
    <Suspense fallback={<Spinner />}>
      <ConversationPage />
    </Suspense>
  );
}

function ConversationPage() {
  const sp = useSearchParams();
  const toast = useToast();
  const scen = useApi<{ scenarios: Scenario[] }>("/api/conversation/scenarios");
  const mats = useApi<{ materials: MaterialLite[] }>("/api/materials");
  const convs = useApi<{ conversations: { id: string; title: string; mode: string; status: string; started_at: string; duration_sec: number; n: number }[] }>("/api/conversations");
  const status = useApi<{ providers: Record<string, { ok: boolean; name: string }> }>("/api/status");

  const [mode, setMode] = useState<StartConfig["mode"]>("guided");
  const [scenarioId, setScenarioId] = useState<string>("");
  const [materialIds, setMaterialIds] = useState<string[]>([]);
  const [targets, setTargets] = useState("");
  const [settings, setSettings] = useState<ConvSettings>({
    level: "HSK 5", speed: 1, voice: "marin", durationMin: 10, correction: "medium", feedbackTiming: "end", guidance: "medium", showPinyin: true, showKo: true, targetExpressions: [],
  });
  const [customLevel, setCustomLevel] = useState(false);
  const [transport, setTransport] = useState<"voice" | "text">("voice");
  const [session, setSession] = useState<{ cfg: StartConfig; transport: "voice" | "text"; key: number } | null>(null);
  const [editing, setEditing] = useState<Partial<Scenario> | null>(null);
  const [followupNote, setFollowupNote] = useState<string | null>(null);

  // Defaults from the learner profile.
  useEffect(() => {
    api<Profile>("/api/profile")
      .then((p) =>
        setSettings((s) => ({
          ...s,
          speed: p.prefs.speakingSpeed,
          voice: p.prefs.aiVoice,
          durationMin: [5, 10, 15, 20, 30].includes(p.prefs.sessionMinutes) ? p.prefs.sessionMinutes : 10,
          correction: p.prefs.correctionFrequency,
          feedbackTiming: p.prefs.feedbackTiming,
          guidance: p.prefs.guidance,
          showPinyin: p.prefs.show.pinyin,
          showKo: p.prefs.show.ko,
        }))
      )
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (status.data && !status.data.providers.realtime.ok) setTransport("text");
  }, [status.data]);

  // URL prefills: ?materials=a,b  ?targets=a,b  ?followup=<conversationId>  ?roleplay=<materialItemId>
  useEffect(() => {
    const m = sp.get("materials");
    if (m) setMaterialIds(m.split(",").filter(Boolean));
    const t = sp.get("targets");
    if (t) setTargets(t.split(",").filter(Boolean).join(", "));
    const f = sp.get("followup");
    if (f)
      api<{ conversation: { title: string; mode: StartConfig["mode"]; scenario_id: string | null; material_ids: string[]; corrections: { natural: string | null; corrected: string }[] } }>(`/api/conversation/${f}`)
        .then(({ conversation: c }) => {
          const exprs = [...new Set(c.corrections.map((x) => x.natural || x.corrected).filter(Boolean))];
          setTargets(exprs.join(", "));
          setMode(c.mode);
          if (c.scenario_id) setScenarioId(c.scenario_id);
          if (c.material_ids?.length) setMaterialIds(c.material_ids);
          setFollowupNote(`'${c.title}'의 교정 표현 ${exprs.length}개를 이번 대화에서 다시 써 보도록 유도합니다.`);
        })
        .catch((e) => toast((e as Error).message, "bad"));
    const rp = sp.get("roleplay");
    if (rp) {
      (async () => {
        const ids = m ? m.split(",") : (await api<{ materials: MaterialLite[] }>("/api/materials")).materials.slice(0, 20).map((x) => x.id);
        for (const mid of ids) {
          const r = await api<{ material: { id: string; title: string; items: { id: string; kind: string; data: Record<string, string> }[] } }>(`/api/materials/${mid}`).catch(() => null);
          const it = r?.material.items.find((i) => i.id === rp);
          if (it) {
            setMode("roleplay");
            setMaterialIds((prev) => [...new Set([...prev, mid])]);
            setEditing({ title: it.data.title, user_role: it.data.user_role, ai_role: it.data.ai_role, objective: it.data.objective, background: it.data.background, material_ids: [mid], target_vocab: [], difficulty: "HSK 5", duration_min: 10 });
            return;
          }
        }
        toast("롤플레이 항목을 찾지 못했습니다.", "bad");
      })();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const scenarios = scen.data?.scenarios || [];
  const selectedScenario = scenarios.find((s) => s.id === scenarioId);
  const builtins = scenarios.filter((s) => s.builtin);
  const customs = scenarios.filter((s) => !s.builtin);

  const pickScenario = (s: Scenario | null) => {
    setScenarioId(s?.id || "");
    if (s) {
      setMode((m) => (m === "free" ? "roleplay" : m === "guided" ? m : "roleplay"));
      if (s.material_ids.length) setMaterialIds((prev) => [...new Set([...prev, ...s.material_ids])]);
      if (s.duration_min && [5, 10, 15, 20, 30].includes(s.duration_min)) setSettings((x) => ({ ...x, durationMin: s.duration_min! }));
      if (s.difficulty && /^HSK [3-6]$/.test(s.difficulty)) setSettings((x) => ({ ...x, level: s.difficulty! }));
    }
  };

  const start = (t: "voice" | "text") => {
    const cfg: StartConfig = {
      mode,
      scenarioId: scenarioId || undefined,
      materialIds,
      settings: { ...settings, targetExpressions: targets.split(/[,，、\n]/).map((x) => x.trim()).filter(Boolean) },
    };
    setSession({ cfg, transport: t, key: Date.now() });
    window.scrollTo({ top: 0 });
  };

  const deleteScenario = async (id: string) => {
    if (!confirm("이 시나리오를 삭제할까요?")) return;
    try {
      await api("/api/conversation/scenarios", { method: "DELETE", body: { id } });
      if (scenarioId === id) setScenarioId("");
      scen.reload();
    } catch (e) {
      toast((e as Error).message, "bad");
    }
  };

  if (session)
    return (
      <div>
        <PageHeader title="AI 회화" sub={MODES.find((m) => m.value === session.cfg.mode)?.label + (selectedScenario ? ` · ${selectedScenario.title}` : "")} />
        {session.transport === "voice" ? (
          <LiveVoice key={session.key} config={session.cfg} onCancel={() => setSession(null)} onFallbackText={() => setSession({ ...session, transport: "text", key: Date.now() })} />
        ) : (
          <TextSession key={session.key} config={session.cfg} onCancel={() => setSession(null)} />
        )}
      </div>
    );

  const realtimeOk = status.data?.providers.realtime.ok;
  const llmOk = status.data?.providers.llm.ok;

  return (
    <div className="space-y-5">
      <PageHeader title="AI 회화" sub="전화하듯 실시간으로 말하고, 끝나면 맞춤 피드백 리포트를 받습니다." />
      {followupNote && <Notice>{followupNote}</Notice>}

      <Card>
        <SectionTitle>1. 회화 모드</SectionTitle>
        <div className="grid gap-2 sm:grid-cols-3">
          {MODES.map((m) => (
            <button key={m.value} type="button" onClick={() => setMode(m.value)} aria-pressed={mode === m.value}
              className={cx("rounded-xl border p-3 text-left transition-colors", mode === m.value ? "border-rose bg-blush-2" : "border-line hover:bg-blush-2")}>
              <div className="font-medium">{m.label}</div>
              <div className="text-[13px] text-muted">{m.desc}</div>
            </button>
          ))}
        </div>
      </Card>

      <Card>
        <SectionTitle sub="선택하지 않으면 자유 주제로 진행합니다." action={<Button size="sm" variant="soft" onClick={() => setEditing({ material_ids: materialIds, target_vocab: [], difficulty: "HSK 5", duration_min: 10 })}><Plus className="size-4" />새 시나리오</Button>}>2. 시나리오</SectionTitle>
        {scen.loading && !scen.data ? <Spinner /> : scen.error ? <ErrorBox error={scen.error} onRetry={scen.reload} /> : (
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <ScenarioChip active={!scenarioId} onClick={() => pickScenario(null)} label="자유 주제" />
              {builtins.map((s) => <ScenarioChip key={s.id} active={scenarioId === s.id} onClick={() => pickScenario(s)} label={s.title} />)}
            </div>
            {customs.length > 0 && (
              <div>
                <div className="mb-1.5 text-[12.5px] text-muted">내가 만든 시나리오</div>
                <div className="flex flex-wrap gap-2">
                  {customs.map((s) => (
                    <span key={s.id} className="inline-flex items-center">
                      <ScenarioChip active={scenarioId === s.id} onClick={() => pickScenario(s)} label={s.title} />
                      <button onClick={() => setEditing(s)} className="ml-0.5 rounded p-1 text-muted hover:text-ink" aria-label="수정"><Pencil className="size-3.5" /></button>
                      <button onClick={() => deleteScenario(s.id)} className="rounded p-1 text-muted hover:text-bad" aria-label="삭제"><Trash2 className="size-3.5" /></button>
                    </span>
                  ))}
                </div>
              </div>
            )}
            {selectedScenario && (
              <div className="rounded-xl bg-blush-2 p-3 text-[13.5px]">
                <div><span className="text-muted">내 역할</span> · {selectedScenario.user_role}</div>
                <div><span className="text-muted">AI 역할</span> · {selectedScenario.ai_role}</div>
                <div><span className="text-muted">목표</span> · {selectedScenario.objective}</div>
                {selectedScenario.background && <div><span className="text-muted">배경</span> · {selectedScenario.background}</div>}
              </div>
            )}
          </div>
        )}
      </Card>

      <Card>
        <SectionTitle sub="선택한 자료의 내용과 용어를 대화에 반영합니다. '민감 자료'는 AI에 보내지 않습니다.">3. 학습 자료 · 목표 표현</SectionTitle>
        <MaterialPicker materials={mats.data?.materials} loading={mats.loading} error={mats.error} selected={materialIds} onChange={setMaterialIds} />
        <Field label="목표 표현" hint="쉼표로 구분. 약한 표현·최근 단어는 자동으로 포함됩니다" className="mt-4">
          <Textarea rows={2} value={targets} onChange={(e) => setTargets(e.target.value)} placeholder="예: 期望薪资, 到岗时间, 项目经验" className="zh" />
        </Field>
      </Card>

      <Card>
        <SectionTitle>4. 설정</SectionTitle>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Field label="난이도">
            <div className="flex gap-2">
              {customLevel ? (
                <Input value={settings.level} onChange={(e) => setSettings({ ...settings, level: e.target.value })} placeholder="예: 비즈니스 고급" />
              ) : (
                <Select value={settings.level} onChange={(e) => (e.target.value === "custom" ? setCustomLevel(true) : setSettings({ ...settings, level: e.target.value }))}>
                  {["HSK 3", "HSK 4", "HSK 5", "HSK 6"].map((l) => <option key={l}>{l}</option>)}
                  <option value="custom">직접 입력…</option>
                </Select>
              )}
            </div>
          </Field>
          <Field label={`말하기 속도 ${settings.speed.toFixed(2)}x`}>
            <input type="range" min={0.5} max={1.5} step={0.05} value={settings.speed} onChange={(e) => setSettings({ ...settings, speed: Number(e.target.value) })} className="h-10 w-full accent-[#b4636f]" />
          </Field>
          <Field label="AI 목소리">
            <Select value={settings.voice} onChange={(e) => setSettings({ ...settings, voice: e.target.value })}>
              {VOICES.map((v) => <option key={v}>{v}</option>)}
            </Select>
          </Field>
          <Field label="대화 시간">
            <Select value={settings.durationMin} onChange={(e) => setSettings({ ...settings, durationMin: Number(e.target.value) })}>
              {[5, 10, 15, 20, 30].map((d) => <option key={d} value={d}>{d}분</option>)}
            </Select>
          </Field>
          <Field label="교정 빈도">
            <Select value={settings.correction} onChange={(e) => setSettings({ ...settings, correction: e.target.value as ConvSettings["correction"] })}>
              <option value="low">적게</option><option value="medium">보통</option><option value="high">자주</option>
            </Select>
          </Field>
          <Field label="피드백 시점">
            <Select value={settings.feedbackTiming} onChange={(e) => setSettings({ ...settings, feedbackTiming: e.target.value as ConvSettings["feedbackTiming"] })}>
              <option value="end">끝나고 리포트로</option><option value="immediate">대화 중 바로</option>
            </Select>
          </Field>
          <Field label="AI 가이드 수준">
            <Select value={settings.guidance} onChange={(e) => setSettings({ ...settings, guidance: e.target.value as ConvSettings["guidance"] })}>
              <option value="low">최소</option><option value="medium">보통</option><option value="high">많이 (힌트·쉬운 표현 적극 제시)</option>
            </Select>
          </Field>
          <div className="flex flex-col justify-end gap-2">
            <Toggle checked={settings.showPinyin} onChange={(v) => setSettings({ ...settings, showPinyin: v })} label="병음 표시" />
            <Toggle checked={settings.showKo} onChange={(v) => setSettings({ ...settings, showKo: v })} label="한국어 표시" />
          </div>
        </div>
      </Card>

      <Card className="space-y-3">
        <SectionTitle>5. 시작</SectionTitle>
        <Segmented value={transport} onChange={setTransport} options={[{ value: "voice", label: "음성 (실시간)" }, { value: "text", label: "텍스트" }]} />
        {transport === "voice" && status.data && !realtimeOk && (
          <Notice tone="warn">실시간 음성 대화에는 서버에 OPENAI_API_KEY 설정이 필요합니다(설정 → 연결 상태). 지금은 텍스트 회화를 사용할 수 있습니다.</Notice>
        )}
        {transport === "text" && status.data && !llmOk && <Notice tone="warn">텍스트 회화에는 AI 언어 모델 연결과 설정 → 개인정보의 &lsquo;AI 전송 허용&rsquo;이 필요합니다.</Notice>}
        {transport === "voice" && (
          <p className="text-[13px] text-muted">
            시작을 누르면 마이크 권한을 요청합니다. 대화 중에만 마이크가 켜지고, 종료하면 즉시 꺼집니다. 버튼 없이 말하면 자동으로 차례가 넘어가고, AI가 말하는 중에도 끼어들 수 있습니다.
          </p>
        )}
        <Button size="xl" variant="primary" className="w-full sm:w-auto" onClick={() => start(transport)} disabled={transport === "voice" ? realtimeOk === false : llmOk === false}>
          {transport === "voice" ? <Mic className="size-5" /> : <Keyboard className="size-5" />}
          {transport === "voice" ? "음성 회화 시작" : "텍스트 회화 시작"}
        </Button>
      </Card>

      <Card>
        <SectionTitle>최근 회화</SectionTitle>
        {convs.loading && !convs.data ? <Spinner /> : convs.error ? <ErrorBox error={convs.error} onRetry={convs.reload} /> : !convs.data?.conversations.length ? (
          <Empty title="아직 회화 기록이 없습니다">첫 대화를 마치면 여기에서 리포트를 다시 볼 수 있습니다.</Empty>
        ) : (
          <ul className="divide-y divide-line">
            {convs.data.conversations.map((c) => (
              <li key={c.id}>
                <Link href={`/conversation/${c.id}`} className="-mx-2 flex items-center gap-3 rounded-xl px-2 py-2.5 hover:bg-blush-2">
                  <MessagesSquare className="size-5 shrink-0 text-rose" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium">{c.title}</div>
                    <div className="text-[12.5px] text-muted">{relTime(c.started_at)} · {fmtMin(c.duration_sec)} · 발화 {c.n}개</div>
                  </div>
                  {c.status === "reported" ? <Badge tone="ok">리포트</Badge> : c.status === "active" ? <Badge tone="warn">진행 중</Badge> : <Badge>리포트 전</Badge>}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <ScenarioEditor
        value={editing}
        materials={mats.data?.materials || []}
        onClose={() => setEditing(null)}
        onSaved={(id) => {
          setEditing(null);
          scen.reload();
          setScenarioId(id);
          toast("시나리오를 저장했습니다.");
        }}
      />
    </div>
  );
}

function ScenarioChip({ active, onClick, label }: { active: boolean; onClick: () => void; label: string }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={active}
      className={cx("inline-flex h-9 items-center gap-1 rounded-full border px-3.5 text-[13.5px]", active ? "border-rose bg-blush text-rose-dark" : "border-line bg-surface hover:bg-blush-2")}>
      {active && <Check className="size-3.5" />}{label}
    </button>
  );
}

function MaterialPicker({ materials, loading, error, selected, onChange }: { materials?: MaterialLite[]; loading: boolean; error: string | null; selected: string[]; onChange: (ids: string[]) => void }) {
  const [cat, setCat] = useState("");
  const cats = useMemo(() => [...new Set((materials || []).map((m) => m.category))], [materials]);
  if (loading && !materials) return <Spinner />;
  if (error) return <ErrorBox error={error} />;
  if (!materials?.length) return <p className="text-sm text-muted">아직 자료가 없습니다. <Link href="/materials?new=1" className="text-rose underline">자료 올리기</Link></p>;
  const list = materials.filter((m) => !cat || m.category === cat);
  const toggle = (id: string) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <Select value={cat} onChange={(e) => setCat(e.target.value)} className="w-auto">
          <option value="">전체 카테고리</option>
          {cats.map((c) => <option key={c}>{c}</option>)}
        </Select>
        {cat && <Button size="sm" variant="ghost" onClick={() => onChange([...new Set([...selected, ...list.map((m) => m.id)])])}>카테고리 전체 선택</Button>}
        {selected.length > 0 && <Button size="sm" variant="ghost" onClick={() => onChange([])}>선택 해제 ({selected.length})</Button>}
      </div>
      <div className="max-h-56 space-y-1 overflow-y-auto pr-1">
        {list.map((m) => (
          <label key={m.id} className={cx("flex cursor-pointer items-center gap-2 rounded-lg px-2 py-1.5 text-sm", selected.includes(m.id) ? "bg-blush-2" : "hover:bg-blush-2")}>
            <input type="checkbox" className="size-4 accent-[#b4636f]" checked={selected.includes(m.id)} onChange={() => toggle(m.id)} />
            <span className="min-w-0 flex-1 truncate">{m.title}</span>
            {m.sensitive ? <Badge tone="warn">민감</Badge> : null}
            <span className="text-[12px] text-muted">{m.category}</span>
          </label>
        ))}
      </div>
    </div>
  );
}

function ScenarioEditor({ value, materials, onClose, onSaved }: { value: Partial<Scenario> | null; materials: MaterialLite[]; onClose: () => void; onSaved: (id: string) => void }) {
  const [s, setS] = useState<Partial<Scenario>>({});
  const [vocab, setVocab] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (value) {
      setS(value);
      setVocab((value.target_vocab || []).join(", "));
      setErr(null);
    }
  }, [value]);
  const save = async () => {
    setSaving(true);
    setErr(null);
    try {
      const r = await api<{ id: string }>("/api/conversation/scenarios", {
        body: { ...s, id: s.builtin ? undefined : s.id, target_vocab: vocab.split(/[,，、\n]/).map((x) => x.trim()).filter(Boolean) },
      });
      onSaved(r.id);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setSaving(false);
    }
  };
  return (
    <Modal open={!!value} onClose={onClose} title={s.id ? "시나리오 수정" : "새 시나리오"} wide>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="시나리오 제목" className="sm:col-span-2"><Input value={s.title || ""} onChange={(e) => setS({ ...s, title: e.target.value })} placeholder="예: 비전 엔지니어 2차 기술 면접" /></Field>
        <Field label="내 역할"><Input value={s.user_role || ""} onChange={(e) => setS({ ...s, user_role: e.target.value })} /></Field>
        <Field label="AI 역할"><Input value={s.ai_role || ""} onChange={(e) => setS({ ...s, ai_role: e.target.value })} /></Field>
        <Field label="대화 목표" className="sm:col-span-2"><Textarea rows={2} value={s.objective || ""} onChange={(e) => setS({ ...s, objective: e.target.value })} /></Field>
        <Field label="배경 정보" className="sm:col-span-2"><Textarea rows={3} value={s.background || ""} onChange={(e) => setS({ ...s, background: e.target.value })} /></Field>
        <Field label="목표 단어·표현" hint="쉼표 구분" className="sm:col-span-2"><Input className="zh" value={vocab} onChange={(e) => setVocab(e.target.value)} /></Field>
        <Field label="난이도"><Select value={s.difficulty || "HSK 5"} onChange={(e) => setS({ ...s, difficulty: e.target.value })}>{["HSK 3", "HSK 4", "HSK 5", "HSK 6"].map((l) => <option key={l}>{l}</option>)}</Select></Field>
        <Field label="예상 시간"><Select value={s.duration_min || 10} onChange={(e) => setS({ ...s, duration_min: Number(e.target.value) })}>{[5, 10, 15, 20, 30].map((d) => <option key={d} value={d}>{d}분</option>)}</Select></Field>
        <div className="sm:col-span-2">
          <div className="mb-1 text-[13px] font-medium text-muted">연결할 자료</div>
          <div className="max-h-40 space-y-1 overflow-y-auto">
            {materials.length ? materials.map((m) => (
              <label key={m.id} className="flex items-center gap-2 text-sm">
                <input type="checkbox" className="size-4 accent-[#b4636f]" checked={(s.material_ids || []).includes(m.id)}
                  onChange={(e) => setS({ ...s, material_ids: e.target.checked ? [...(s.material_ids || []), m.id] : (s.material_ids || []).filter((x) => x !== m.id) })} />
                <span className="truncate">{m.title}</span>
              </label>
            )) : <p className="text-[13px] text-muted">자료 없음</p>}
          </div>
        </div>
      </div>
      {err && <div className="mt-3"><ErrorBox error={err} /></div>}
      <div className="mt-4 flex justify-end gap-2">
        <Button onClick={onClose}>취소</Button>
        <Button variant="primary" onClick={save} loading={saving}>저장</Button>
      </div>
    </Modal>
  );
}
