"use client";
import { useEffect, useState, type ReactNode } from "react";
import { CheckCircle2, CircleDashed, Download } from "lucide-react";
import { api, useApi, relTime } from "@/lib/client";
import { Button, Card, PageHeader, SectionTitle, Field, Input, Textarea, Select, Toggle, Segmented, Spinner, ErrorBox, Notice, Badge, Modal, useToast } from "@/components/ui";
import { ShowToggles } from "@/components/zh";

type Profile = {
  displayName: string;
  background: string;
  proficiency: string;
  goals: string[];
  professionalDomains: string[];
  prefs: {
    uiLang: "ko" | "en";
    show: { hanzi: boolean; pinyin: boolean; ko: boolean; en: boolean };
    speakingSpeed: number;
    aiVoice: string;
    zhVoice: string;
    koVoice: string;
    feedbackTiming: "immediate" | "end";
    correctionFrequency: "low" | "medium" | "high";
    guidance: "low" | "medium" | "high";
    sessionMinutes: number;
    pauseMs: number;
    repeatCount: number;
  };
  privacy: { allowExternalAI: boolean; allowExternalSpeech: boolean };
  limits: { monthlyBudgetUsd: number; dailyLlmCalls: number; dailyTtsChars: number };
};
type Status = {
  providers: Record<string, { ok: boolean; name: string }>;
  usage: { monthCostUsd: number; llmCallsToday: number; ttsCharsToday: number };
  limits: Profile["limits"];
  recentUsage: { provider: string; operation: string; units: number; unit_type: string; est_cost_usd: number; ok: number; error: string | null; created_at: string }[];
};

const ZH_VOICES = ["zh-CN-XiaoxiaoNeural", "zh-CN-YunxiNeural", "zh-CN-XiaoyiNeural", "zh-CN-YunjianNeural", "zh-CN-XiaochenNeural", "zh-CN-YunyangNeural"];
const KO_VOICES = ["ko-KR-SunHiNeural", "ko-KR-InJoonNeural"];
const AI_VOICES = ["marin", "cedar", "coral", "sage", "ash", "alloy", "ballad", "verse", "shimmer", "echo"];
const LMH = [{ value: "low", label: "적게" }, { value: "medium", label: "보통" }, { value: "high", label: "많이" }] as const;

const PROVIDER_INFO: Record<string, { label: string; env: string; help: string }> = {
  llm: { label: "AI 언어 모델 (자료 분석·회화 리포트·문법 연습)", env: "ANTHROPIC_API_KEY=sk-ant-...", help: "중국 본토에서는 LLM_PROVIDER=openai_compatible 와 OPENAI_COMPAT_BASE_URL(예: https://dashscope.aliyuncs.com/compatible-mode/v1), OPENAI_COMPAT_API_KEY, OPENAI_COMPAT_MODEL(예: qwen-plus)로 알리바바 DashScope(Qwen) 등을 사용할 수 있습니다." },
  realtime: { label: "실시간 음성 회화", env: "OPENAI_API_KEY=sk-...", help: "OpenAI Realtime API를 사용합니다. 중국 본토에서는 VPN 없이 접속되지 않을 수 있습니다. 미설정 시 텍스트 회화로 대체됩니다." },
  tts: { label: "음성 합성 (원어민 음성·MP3)", env: "AZURE_SPEECH_KEY=...\nAZURE_SPEECH_REGION=eastasia", help: "Azure Neural TTS 권장 (중국 본토: Azure China 사용 시 AZURE_SPEECH_DOMAIN=speech.azure.cn). OPENAI_API_KEY만 있어도 OpenAI TTS로 동작합니다. 미설정 시 브라우저 음성으로 미리듣기만 가능합니다." },
  transcription: { label: "녹음 파일 받아쓰기", env: "OPENAI_API_KEY=sk-...", help: "업로드한 오디오(수업 녹음 등)를 텍스트로 변환합니다." },
  pronunciation: { label: "발음·성조 평가", env: "AZURE_SPEECH_KEY=...\nAZURE_SPEECH_REGION=eastasia", help: "Azure 발음 평가(zh-CN)를 사용합니다. 미설정 시 점수 없이 녹음·비교 도구만 제공합니다." },
  ocr: { label: "이미지 글자 인식(OCR)", env: "ANTHROPIC_API_KEY=sk-ant-...", help: "사진·스크린샷 속 글자를 Claude Vision으로 읽습니다." },
};

export default function SettingsPage() {
  const toast = useToast();
  const prof = useApi<Profile>("/api/profile");
  const status = useApi<Status>("/api/status");
  const [p, setP] = useState<Profile | null>(null);
  const [saving, setSaving] = useState(false);
  const [lang, setLang] = useState<"ko" | "en">("ko");
  useEffect(() => {
    if (prof.data) setP(prof.data);
  }, [prof.data]);
  useEffect(() => {
    try {
      setLang(localStorage.getItem("ml-lang") === "en" ? "en" : "ko");
    } catch {}
  }, []);

  const save = async (patch?: Partial<Profile>) => {
    if (!p) return;
    setSaving(true);
    try {
      const r = await api<Profile>("/api/profile", { method: "PUT", body: patch ?? p });
      setP(r);
      toast("저장했습니다.");
      status.reload();
    } catch (e) {
      toast((e as Error).message, "bad");
    } finally {
      setSaving(false);
    }
  };
  const setPrefs = (k: keyof Profile["prefs"], v: unknown) => p && setP({ ...p, prefs: { ...p.prefs, [k]: v } });
  const setLimits = (k: keyof Profile["limits"], v: number) => p && setP({ ...p, limits: { ...p.limits, [k]: v } });

  if (prof.error) return <ErrorBox error={prof.error} onRetry={prof.reload} />;
  if (!p) return <Spinner />;

  const saveBar = (
    <div className="flex justify-end pt-2">
      <Button variant="primary" loading={saving} onClick={() => save()}>저장</Button>
    </div>
  );

  return (
    <div className="space-y-5">
      <PageHeader title="설정" sub="한 번 설정하면 모든 학습에 자동으로 반영됩니다." />

      <Section title="학습자 프로필" sub="AI가 자료 분석·회화·피드백 때 매번 참고합니다. 다시 설명할 필요가 없습니다.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="이름(표시용)"><Input value={p.displayName} onChange={(e) => setP({ ...p, displayName: e.target.value })} /></Field>
          <Field label="현재 수준"><Input value={p.proficiency} onChange={(e) => setP({ ...p, proficiency: e.target.value })} placeholder="예: HSK 4-5" /></Field>
        </div>
        <Field label="배경 설명" className="mt-4"><Textarea rows={4} value={p.background} onChange={(e) => setP({ ...p, background: e.target.value })} /></Field>
        <div className="mt-4 grid gap-4 sm:grid-cols-2">
          <Field label="학습 목표" hint="한 줄에 하나"><Textarea rows={4} value={p.goals.join("\n")} onChange={(e) => setP({ ...p, goals: e.target.value.split("\n") })} onBlur={() => setP({ ...p, goals: p.goals.map((g) => g.trim()).filter(Boolean) })} /></Field>
          <Field label="전문 분야" hint="한 줄에 하나"><Textarea rows={4} value={p.professionalDomains.join("\n")} onChange={(e) => setP({ ...p, professionalDomains: e.target.value.split("\n") })} onBlur={() => setP({ ...p, professionalDomains: p.professionalDomains.map((g) => g.trim()).filter(Boolean) })} /></Field>
        </div>
        {saveBar}
      </Section>

      <Section title="학습 환경설정">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="말하기·재생 속도" hint={`${p.prefs.speakingSpeed.toFixed(2)}x`}>
            <input type="range" min={0.5} max={1.5} step={0.05} value={p.prefs.speakingSpeed} onChange={(e) => setPrefs("speakingSpeed", Number(e.target.value))} className="w-full accent-[#b4636f]" aria-label="말하기 속도" />
          </Field>
          <Field label="AI 회화 음성"><Select value={p.prefs.aiVoice} onChange={(e) => setPrefs("aiVoice", e.target.value)}>{AI_VOICES.map((v) => <option key={v}>{v}</option>)}</Select></Field>
          <Field label="중국어 TTS 음성" hint="Azure"><Select value={p.prefs.zhVoice} onChange={(e) => setPrefs("zhVoice", e.target.value)}>{ZH_VOICES.map((v) => <option key={v}>{v}</option>)}</Select></Field>
          <Field label="한국어 TTS 음성" hint="Azure"><Select value={p.prefs.koVoice} onChange={(e) => setPrefs("koVoice", e.target.value)}>{KO_VOICES.map((v) => <option key={v}>{v}</option>)}</Select></Field>
          <Field label="피드백 시점">
            <Segmented value={p.prefs.feedbackTiming} onChange={(v) => setPrefs("feedbackTiming", v)} options={[{ value: "immediate", label: "바로바로" }, { value: "end", label: "끝나고 한 번에" }]} />
          </Field>
          <Field label="교정 빈도"><Segmented value={p.prefs.correctionFrequency} onChange={(v) => setPrefs("correctionFrequency", v)} options={[...LMH]} /></Field>
          <Field label="AI 도움(힌트) 정도"><Segmented value={p.prefs.guidance} onChange={(v) => setPrefs("guidance", v)} options={[...LMH]} /></Field>
          <Field label="기본 세션 시간">
            <Segmented value={p.prefs.sessionMinutes} onChange={(v) => setPrefs("sessionMinutes", v)} options={[5, 10, 15, 20, 30, 60].map((m) => ({ value: m, label: `${m}분` }))} />
          </Field>
          <Field label="오디오 쉼 길이" hint="밀리초"><Input type="number" min={0} max={10000} step={250} value={p.prefs.pauseMs} onChange={(e) => setPrefs("pauseMs", Number(e.target.value))} /></Field>
          <Field label="반복 횟수"><Input type="number" min={1} max={5} value={p.prefs.repeatCount} onChange={(e) => setPrefs("repeatCount", Number(e.target.value))} /></Field>
        </div>
        {saveBar}
      </Section>

      <Section title="표시">
        <div className="space-y-4">
          <div><div className="mb-1 text-[13px] font-medium text-muted">학습 내용에 표시할 항목</div><ShowToggles /></div>
          <div>
            <div className="mb-1 text-[13px] font-medium text-muted">화면 언어</div>
            <Segmented
              value={lang}
              onChange={async (v) => {
                setLang(v);
                try {
                  localStorage.setItem("ml-lang", v);
                } catch {}
                await save({ prefs: { ...p.prefs, uiLang: v } });
                location.reload();
              }}
              options={[{ value: "ko", label: "한국어" }, { value: "en", label: "English" }]}
            />
            <p className="mt-1 text-[12.5px] text-muted">English는 메뉴 이름에만 적용됩니다. 학습 설명은 한국어로 제공됩니다.</p>
          </div>
        </div>
      </Section>

      <Section title="개인정보" sub="자료와 학습 기록은 이 기기(서버)의 데이터베이스에만 저장됩니다.">
        <div className="space-y-4">
          <div>
            <Toggle checked={p.privacy.allowExternalAI} onChange={(v) => save({ privacy: { ...p.privacy, allowExternalAI: v } })} label={<span className="font-medium">AI 분석에 텍스트 전송 허용</span>} />
            <p className="mt-1 pl-12 text-[13px] text-muted">켜면 &lsquo;AI 분석&rsquo;, 회화 리포트, 문법 연습, 이미지 OCR을 실행할 때 해당 텍스트(또는 이미지)를 설정된 AI 제공자(기본 Anthropic Claude)로 보냅니다. 버튼을 누를 때만 전송되며 자동 전송은 없습니다.</p>
          </div>
          <div>
            <Toggle checked={p.privacy.allowExternalSpeech} onChange={(v) => save({ privacy: { ...p.privacy, allowExternalSpeech: v } })} label={<span className="font-medium">음성 서비스로 녹음 전송 허용</span>} />
            <p className="mt-1 pl-12 text-[13px] text-muted">켜면 발음 평가(Azure)와 녹음 파일 받아쓰기(OpenAI)에 내 녹음을 보냅니다. 실시간 음성 회화는 &lsquo;회화 시작&rsquo;을 누른 동안에만 마이크가 켜지고 OpenAI로 음성이 전송됩니다.</p>
          </div>
          <Notice>&lsquo;민감 자료&rsquo;로 표시한 자료(후보자 이력서, 인터뷰 녹음, 회사 내부 문서 등)는 위 설정과 관계없이 외부 AI로 절대 전송되지 않으며 회화 맥락에도 포함되지 않습니다.</Notice>
        </div>
      </Section>

      <Section title="사용량·비용 한도" sub="비용은 공개 단가 기반의 추정치입니다. 실제 청구액은 각 제공자 콘솔에서 확인하세요.">
        {status.data && (
          <div className="mb-4 grid grid-cols-3 gap-3">
            <Mini label="이번 달 예상 비용" value={`$${status.data.usage.monthCostUsd.toFixed(2)}`} sub={`한도 $${status.data.limits.monthlyBudgetUsd}`} />
            <Mini label="오늘 AI 호출" value={`${status.data.usage.llmCallsToday}회`} sub={`한도 ${status.data.limits.dailyLlmCalls}회`} />
            <Mini label="오늘 음성 생성" value={`${status.data.usage.ttsCharsToday.toLocaleString()}자`} sub={`한도 ${status.data.limits.dailyTtsChars.toLocaleString()}자`} />
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="월 예산 (USD)"><Input type="number" min={0} value={p.limits.monthlyBudgetUsd} onChange={(e) => setLimits("monthlyBudgetUsd", Number(e.target.value))} /></Field>
          <Field label="하루 AI 호출 수"><Input type="number" min={0} value={p.limits.dailyLlmCalls} onChange={(e) => setLimits("dailyLlmCalls", Number(e.target.value))} /></Field>
          <Field label="하루 음성 생성 글자 수"><Input type="number" min={0} step={1000} value={p.limits.dailyTtsChars} onChange={(e) => setLimits("dailyTtsChars", Number(e.target.value))} /></Field>
        </div>
        {saveBar}
        {status.data && status.data.recentUsage.length > 0 && (
          <details className="mt-3">
            <summary className="cursor-pointer text-sm text-muted">최근 API 사용 기록 ({status.data.recentUsage.length})</summary>
            <div className="mt-2 overflow-x-auto">
              <table className="w-full min-w-[520px] text-[12.5px]">
                <thead className="text-left text-muted"><tr><th className="py-1">시간</th><th>제공자</th><th>작업</th><th className="text-right">사용량</th><th className="text-right">추정 비용</th><th>상태</th></tr></thead>
                <tbody>
                  {status.data.recentUsage.map((u, i) => (
                    <tr key={i} className="border-t border-line">
                      <td className="py-1">{relTime(u.created_at)}</td>
                      <td>{u.provider}</td>
                      <td>{u.operation}</td>
                      <td className="text-right tabular-nums">{Math.round(u.units).toLocaleString()} {u.unit_type}</td>
                      <td className="text-right tabular-nums">${u.est_cost_usd.toFixed(4)}</td>
                      <td>{u.ok ? <Badge tone="ok">성공</Badge> : <span title={u.error || ""}><Badge tone="bad">실패</Badge></span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        )}
      </Section>

      <Section title="연결 상태" sub="API 키는 서버의 .env.local 파일에만 저장되며 브라우저로 전달되지 않습니다.">
        {status.error && <ErrorBox error={status.error} onRetry={status.reload} />}
        {!status.data ? <Spinner /> : (
          <ul className="divide-y divide-line">
            {Object.entries(status.data.providers).map(([k, v]) => {
              const info = PROVIDER_INFO[k];
              return (
                <li key={k} className="py-3">
                  <div className="flex items-center gap-2">
                    {v.ok ? <CheckCircle2 className="size-4 text-ok" /> : <CircleDashed className="size-4 text-muted" />}
                    <span className="font-medium">{info?.label || k}</span>
                    {v.ok ? <Badge tone="ok">연결됨</Badge> : <Badge>미설정</Badge>}
                  </div>
                  <div className="mt-0.5 pl-6 text-[12.5px] text-muted">{v.name}</div>
                  {!v.ok && info && (
                    <div className="mt-2 pl-6 text-[13px]">
                      <pre className="mb-1 overflow-x-auto rounded-lg bg-[#f6f1ef] px-3 py-2 text-[12px]">{info.env}</pre>
                      <p className="text-muted">{info.help}</p>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <Notice>설정 방법: 프로젝트 폴더의 <code>.env.local</code> 파일(없으면 <code>.env.example</code>을 복사)에 위 값을 넣고 앱을 다시 시작하세요. 접속 암호를 걸려면 <code>APP_PASSCODE=원하는암호</code>를 추가합니다.</Notice>
      </Section>

      <Section title="데이터 내보내기">
        <div className="flex flex-wrap gap-2">
          <a href="/api/export?what=vocab"><Button><Download className="size-4" />단어장 CSV</Button></a>
          <a href="/api/export?what=all"><Button><Download className="size-4" />전체 백업 (JSON)</Button></a>
        </div>
        <p className="mt-2 text-[13px] text-muted">생성된 오디오 MP3는 오디오 스튜디오·드라이빙 모드의 다운로드 버튼으로 받을 수 있습니다.</p>
      </Section>

      <DangerZone />
    </div>
  );
}

function Section({ title, sub, children }: { title: string; sub?: string; children: ReactNode }) {
  return (
    <Card>
      <SectionTitle sub={sub}>{title}</SectionTitle>
      {children}
    </Card>
  );
}
function Mini({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-xl bg-blush-2 p-3">
      <div className="text-[12px] text-muted">{label}</div>
      <div className="text-lg font-semibold tabular-nums">{value}</div>
      <div className="text-[11.5px] text-muted">{sub}</div>
    </div>
  );
}

const RESETS: { what: "history" | "audio" | "cache" | "all"; label: string; desc: string }[] = [
  { what: "history", label: "학습 기록 초기화", desc: "학습 시간, 복습 기록, 숙련도, 발음 평가 기록을 지웁니다. 자료·단어·회화는 남습니다." },
  { what: "audio", label: "생성된 오디오 삭제", desc: "모든 플레이리스트와 MP3 파일을 지웁니다. 스크립트는 남아 다시 생성할 수 있습니다." },
  { what: "cache", label: "음성 캐시 삭제", desc: "재사용하던 음성 조각을 지웁니다. 다음 생성 때 다시 비용이 발생합니다." },
  { what: "all", label: "모든 데이터 삭제", desc: "자료, 업로드 파일, 단어, 회화, 녹음, 오디오, 설정을 포함한 모든 데이터를 영구 삭제합니다." },
];

function DangerZone() {
  const toast = useToast();
  const [target, setTarget] = useState<(typeof RESETS)[number] | null>(null);
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const run = async () => {
    if (!target) return;
    setBusy(true);
    try {
      await api("/api/reset", { body: { what: target.what, confirm } });
      toast(`${target.label} 완료`);
      setTarget(null);
      if (target.what === "all") location.href = "/";
    } catch (e) {
      toast((e as Error).message, "bad");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card className="border-[#f0d3d0]">
      <SectionTitle sub="되돌릴 수 없습니다. 먼저 전체 백업을 받아두세요.">데이터 삭제</SectionTitle>
      <ul className="divide-y divide-line">
        {RESETS.map((r) => (
          <li key={r.what} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium">{r.label}</div>
              <div className="text-[13px] text-muted">{r.desc}</div>
            </div>
            <Button size="sm" variant="danger" onClick={() => { setTarget(r); setConfirm(""); }}>{r.label}</Button>
          </li>
        ))}
      </ul>
      <Modal open={!!target} onClose={() => setTarget(null)} title={target?.label || ""}>
        <p className="text-sm">{target?.desc}</p>
        <Field label="확인을 위해 '삭제'를 입력하세요" className="mt-4"><Input value={confirm} onChange={(e) => setConfirm(e.target.value)} autoFocus /></Field>
        <div className="mt-4 flex justify-end gap-2">
          <Button onClick={() => setTarget(null)}>취소</Button>
          <Button variant="danger" disabled={confirm !== "삭제"} loading={busy} onClick={run}>삭제</Button>
        </div>
      </Modal>
    </Card>
  );
}
