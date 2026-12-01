"use client";
import Link from "next/link";
import { use, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Sparkles, Layers, Headphones, Mic, MessagesSquare, ListChecks, Car, Trash2, Save, RotateCcw, ArrowLeft, Repeat } from "lucide-react";
import { api, useApi, fmtMin, relTime } from "@/lib/client";
import { Button, Card, PageHeader, SectionTitle, Badge, Spinner, ErrorBox, Notice, Empty, Checkbox, useToast, cx } from "@/components/ui";
import { Zh, ShowToggles, SpeakButton } from "@/components/zh";
import { toPy } from "../_shared";

type Correction = {
  id: string; kind: string; is_error: number; original: string; corrected: string; natural: string | null; pinyin: string | null; ko: string | null;
  explanation_ko: string | null; rule: string | null; example: string | null; saved: number;
};
type Report = {
  summary_ko: string;
  used_well: { zh: string; pinyin: string; ko: string; note_ko: string }[];
  professional_ko: string;
  fluency_ko: string;
  improvements_ko: string[];
  struggled: { attempt: string; zh: string; pinyin: string; ko: string }[];
  followups: { type: string; title_ko: string; detail_ko: string }[];
  generated_at: string;
  recurring: string[];
};
type Conv = {
  id: string; title: string; mode: string; status: string; provider: string | null; started_at: string; duration_sec: number;
  messages: { id: string; role: string; text: string; created_at: string }[];
  corrections: Correction[];
  report: Report | null;
};

const KIND_KO: Record<string, string> = { grammar: "문법", word_order: "어순", vocabulary: "어휘", unnatural: "부자연스러운 표현", style: "스타일" };
const MODE_KO: Record<string, string> = { guided: "가이드 학습", free: "자유 회화", roleplay: "롤플레이" };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const toast = useToast();
  const { data, error, loading, reload } = useApi<{ conversation: Conv }>(`/api/conversation/${id}`);
  const [genBusy, setGenBusy] = useState(false);
  const [genErr, setGenErr] = useState<string | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const [savedExpr, setSavedExpr] = useState<Set<string>>(new Set());
  const [showTranscript, setShowTranscript] = useState(false);

  const c = data?.conversation;
  const corrections = c?.corrections || [];
  const errors = corrections.filter((x) => x.is_error);
  const styles = corrections.filter((x) => !x.is_error);
  const recurring = useMemo(() => new Set(c?.report?.recurring || []), [c?.report]);

  const generate = async () => {
    setGenBusy(true);
    setGenErr(null);
    try {
      await api(`/api/conversation/${id}/report`, { method: "POST" });
      await reload();
      toast("피드백 리포트를 만들었습니다.");
    } catch (e) {
      setGenErr((e as Error).message);
    } finally {
      setGenBusy(false);
    }
  };

  const saveCorrections = async (ids: string[], label = "save") => {
    if (!ids.length) return 0;
    setBusy(label);
    try {
      const r = await api<{ corrections: number }>(`/api/conversation/${id}/save`, { body: { correctionIds: ids } });
      await reload();
      setSel(new Set());
      return r.corrections;
    } catch (e) {
      toast((e as Error).message, "bad");
      throw e;
    } finally {
      setBusy(null);
    }
  };

  const saveExpressions = async (kind: "struggled" | "expressions", items: { zh: string; pinyin?: string; ko?: string }[]) => {
    setBusy(kind);
    try {
      await api(`/api/conversation/${id}/save`, { body: { [kind]: items } });
      setSavedExpr((s) => new Set([...s, ...items.map((i) => kind + i.zh)]));
      toast(kind === "struggled" ? `약한 표현 ${items.length}개를 단어장과 복습에 추가했습니다.` : `표현 ${items.length}개를 단어장에 추가했습니다.`);
    } catch (e) {
      toast((e as Error).message, "bad");
    } finally {
      setBusy(null);
    }
  };

  const unsavedIds = corrections.filter((x) => !x.saved).map((x) => x.id);

  const toFlashcards = async (target: string) => {
    try {
      if (unsavedIds.length) await saveCorrections(unsavedIds, "flash");
      router.push(target);
    } catch {}
  };

  const toDriving = async () => {
    setBusy("drive");
    try {
      if (unsavedIds.length) await api(`/api/conversation/${id}/save`, { body: { correctionIds: unsavedIds } });
      const r = await api<{ rendered: boolean; playlistId?: string; scriptId: string }>("/api/driving/auto", {
        body: { source: { conversationId: id, include: ["corrections"] }, minutes: 10, title: `${c?.title} 교정 표현` },
      });
      router.push(r.rendered && r.playlistId ? `/driving?playlist=${r.playlistId}` : `/driving?script=${r.scriptId}`);
    } catch (e) {
      toast((e as Error).message, "bad");
      setBusy(null);
    }
  };

  const del = async () => {
    if (!confirm("이 대화와 리포트, 저장된 교정 복습 항목을 삭제할까요?")) return;
    try {
      await api(`/api/conversation/${id}`, { method: "DELETE" });
      router.push("/conversation");
    } catch (e) {
      toast((e as Error).message, "bad");
    }
  };

  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!c) return null;
  const r = c.report;
  const hasUser = c.messages.some((m) => m.role === "user");

  return (
    <div className="space-y-5">
      <Link href="/conversation" className="inline-flex items-center gap-1 text-[13px] text-muted hover:text-ink"><ArrowLeft className="size-4" />AI 회화</Link>
      <PageHeader
        title={c.title}
        sub={`${MODE_KO[c.mode] || c.mode} · ${relTime(c.started_at)} · ${fmtMin(c.duration_sec)} · ${c.provider === "openai-realtime" ? "음성" : "텍스트"}`}
        action={<><ShowToggles /><Button variant="danger" size="sm" onClick={del}><Trash2 className="size-4" />삭제</Button></>}
      />

      {c.status === "active" && <Notice tone="warn">이 대화는 정상 종료되지 않았습니다(창을 닫았거나 연결 끊김). 저장된 기록으로 리포트를 만들 수 있습니다.</Notice>}

      {!r && (
        <Card className="space-y-3">
          <SectionTitle sub="대화 기록을 분석해 교정·자연스러운 표현·다음 학습을 정리합니다.">피드백 리포트</SectionTitle>
          {!hasUser ? (
            <Empty title="학습자 발화가 없습니다">대화 기록에 내가 말한 내용이 없어 리포트를 만들 수 없습니다.</Empty>
          ) : (
            <>
              {genErr && <ErrorBox error={genErr} onRetry={generate} />}
              <Button variant="primary" size="lg" onClick={generate} loading={genBusy}><Sparkles className="size-5" />{genBusy ? "리포트 생성 중… (30초~1분)" : "피드백 리포트 생성"}</Button>
            </>
          )}
        </Card>
      )}

      {r && (
        <>
          <Card>
            <SectionTitle action={<Button size="sm" variant="ghost" onClick={generate} loading={genBusy}><RotateCcw className="size-3.5" />다시 생성</Button>}>요약</SectionTitle>
            <p className="whitespace-pre-line text-[14.5px] leading-relaxed">{r.summary_ko}</p>
            {genErr && <div className="mt-2"><ErrorBox error={genErr} /></div>}
          </Card>

          <Card>
            <SectionTitle sub="리포트를 다른 연습으로 바로 이어갈 수 있습니다.">이 대화로 연습하기</SectionTitle>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              <Button onClick={() => toFlashcards(`/review?conversation=${id}`)} loading={busy === "flash"}><Layers className="size-4" />플래시카드</Button>
              <Link href={`/listening?conversation=${id}`}><Button className="w-full"><Headphones className="size-4" />듣기 연습</Button></Link>
              <Link href={`/speaking?conversation=${id}`}><Button className="w-full"><Mic className="size-4" />말하기 연습</Button></Link>
              <Link href={`/conversation?followup=${id}`}><Button className="w-full"><MessagesSquare className="size-4" />후속 회화</Button></Link>
              <Button onClick={() => toFlashcards(`/review?conversation=${id}`)}><ListChecks className="size-4" />복습 퀴즈</Button>
              <Button onClick={toDriving} loading={busy === "drive"}><Car className="size-4" />드라이빙 플레이리스트</Button>
            </div>
            <p className="mt-2 text-[12.5px] text-muted">플래시카드·퀴즈·드라이빙은 교정 항목을 먼저 스마트 복습에 저장한 뒤 이동합니다.</p>
          </Card>

          {corrections.length > 0 ? (
            <Card>
              <SectionTitle
                sub="실제 오류와 표현 제안을 구분합니다. 저장하면 스마트 복습·약한 표현·이후 회화와 드라이빙 재생목록에 반영됩니다."
                action={
                  <div className="flex gap-2">
                    {sel.size > 0 && <Button size="sm" variant="soft" loading={busy === "save"} onClick={() => saveCorrections([...sel]).then((n) => toast(`${n}개 저장`)).catch(() => {})}><Save className="size-4" />선택 저장 ({sel.size})</Button>}
                    <Button size="sm" variant="primary" disabled={!unsavedIds.length} loading={busy === "all"} onClick={() => saveCorrections(unsavedIds, "all").then((n) => toast(`${n}개 저장`)).catch(() => {})}>모두 저장</Button>
                  </div>
                }
              >
                교정
              </SectionTitle>
              {errors.length > 0 && <CorrGroup title={`실제 오류 (${errors.length})`} list={errors} sel={sel} setSel={setSel} recurring={recurring} onSave={(cid) => saveCorrections([cid], cid).then(() => toast("저장했습니다")).catch(() => {})} busy={busy} />}
              {styles.length > 0 && <CorrGroup title={`표현 제안 · 스타일 (${styles.length})`} list={styles} sel={sel} setSel={setSel} recurring={recurring} onSave={(cid) => saveCorrections([cid], cid).then(() => toast("저장했습니다")).catch(() => {})} busy={busy} soft />}
            </Card>
          ) : (
            <Card><Empty title="교정할 부분이 없었습니다">이번 대화에서는 고쳐야 할 오류가 발견되지 않았습니다.</Empty></Card>
          )}

          {r.used_well.length > 0 && (
            <Card>
              <SectionTitle action={<Button size="sm" variant="soft" loading={busy === "expressions"} disabled={r.used_well.every((u) => savedExpr.has("expressions" + u.zh))} onClick={() => saveExpressions("expressions", r.used_well)}>단어장에 저장</Button>}>잘 사용한 표현</SectionTitle>
              <ul className="space-y-3">
                {r.used_well.map((u, i) => (
                  <li key={i}>
                    <Zh zh={u.zh} pinyin={u.pinyin} ko={u.ko} size="sm" />
                    {u.note_ko && <p className="text-[13px] text-muted">{u.note_ko}</p>}
                  </li>
                ))}
              </ul>
            </Card>
          )}

          {r.struggled.length > 0 && (
            <Card>
              <SectionTitle sub="저장하면 약한 표현으로 표시되어 복습과 다음 회화에서 우선 등장합니다." action={<Button size="sm" variant="soft" loading={busy === "struggled"} disabled={r.struggled.every((u) => savedExpr.has("struggled" + u.zh))} onClick={() => saveExpressions("struggled", r.struggled)}>약한 표현으로 저장</Button>}>떠올리지 못한 표현</SectionTitle>
              <ul className="space-y-3">
                {r.struggled.map((s, i) => (
                  <li key={i} className="rounded-xl bg-blush-2 p-3">
                    <div className="text-[13px] text-muted">내가 하려던 말: {s.attempt}</div>
                    <Zh zh={s.zh} pinyin={s.pinyin} ko={s.ko} size="sm" />
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <div className="grid gap-4 md:grid-cols-2">
            <Card>
              <SectionTitle>비즈니스 커뮤니케이션</SectionTitle>
              <p className="whitespace-pre-line text-[14px] leading-relaxed">{r.professional_ko || "—"}</p>
            </Card>
            <Card>
              <SectionTitle sub="발음·성조는 텍스트(받아쓰기)만으로 평가하지 않습니다. 말하기·발음 랩을 이용하세요.">유창성 관찰</SectionTitle>
              <p className="whitespace-pre-line text-[14px] leading-relaxed">{r.fluency_ko || "—"}</p>
            </Card>
          </div>

          {(r.improvements_ko.length > 0 || r.followups.length > 0) && (
            <Card>
              <SectionTitle>개선 방향 · 추천 후속 연습</SectionTitle>
              {r.improvements_ko.length > 0 && (
                <ul className="mb-3 list-disc space-y-1 pl-5 text-[14px]">{r.improvements_ko.map((t, i) => <li key={i}>{t}</li>)}</ul>
              )}
              {r.followups.length > 0 && (
                <ul className="space-y-2">
                  {r.followups.map((f, i) => (
                    <li key={i} className="flex items-start gap-2 text-[14px]">
                      <Badge tone="rose">{FOLLOW_KO[f.type] || f.type}</Badge>
                      <span><b className="font-medium">{f.title_ko}</b> — <span className="text-muted">{f.detail_ko}</span></span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </>
      )}

      <Card>
        <SectionTitle action={c.messages.length > 0 && r ? <Button size="sm" variant="ghost" onClick={() => setShowTranscript(!showTranscript)}>{showTranscript ? "접기" : "펼치기"}</Button> : undefined}>
          전체 대화 기록 ({c.messages.length})
        </SectionTitle>
        {!c.messages.length ? (
          <p className="text-sm text-muted">저장된 대화 기록이 없습니다.</p>
        ) : (showTranscript || !r) ? (
          <ul className="space-y-2.5">
            {c.messages.map((m) => (
              <li key={m.id} className={cx("flex", m.role === "user" ? "justify-end" : "justify-start")}>
                <div className={cx("max-w-[85%] rounded-2xl px-3.5 py-2", m.role === "user" ? "bg-blush" : "bg-[#f5f1ef]")}>
                  <div className="flex items-start gap-1">
                    <span className="zh text-[15.5px]" lang="zh-CN">{m.text}</span>
                    {m.role === "assistant" && <SpeakButton text={m.text} />}
                  </div>
                  <div className="pinyin text-[12px]">{toPy(m.text)}</div>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">‘펼치기’를 누르면 전체 기록을 볼 수 있습니다.</p>
        )}
      </Card>
    </div>
  );
}

const FOLLOW_KO: Record<string, string> = { vocab: "단어", listening: "듣기", speaking: "말하기", conversation: "회화", quiz: "퀴즈", audio: "오디오" };

function CorrGroup({ title, list, sel, setSel, recurring, onSave, busy, soft }: { title: string; list: Correction[]; sel: Set<string>; setSel: (s: Set<string>) => void; recurring: Set<string>; onSave: (id: string) => void; busy: string | null; soft?: boolean }) {
  return (
    <div className="mb-4 last:mb-0">
      <h3 className={cx("mb-2 text-[13px] font-semibold", soft ? "text-muted" : "text-bad")}>{title}</h3>
      <ul className="space-y-3">
        {list.map((x) => {
          const isRecurring = (x.rule && recurring.has(x.rule)) || recurring.has(x.corrected);
          return (
            <li key={x.id} className={cx("rounded-xl border p-3", soft ? "border-line" : "border-[#f0d9d6]")}>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                {!x.saved && <Checkbox checked={sel.has(x.id)} onChange={(v) => { const n = new Set(sel); if (v) n.add(x.id); else n.delete(x.id); setSel(n); }} />}
                <Badge tone={soft ? "neutral" : "bad"}>{KIND_KO[x.kind] || x.kind}</Badge>
                {x.rule && <Badge tone="rose">{x.rule}</Badge>}
                {isRecurring && <Badge tone="warn"><Repeat className="size-3" />반복되는 실수</Badge>}
                <span className="flex-1" />
                {x.saved ? <Badge tone="ok">복습에 저장됨</Badge> : <Button size="sm" variant="ghost" loading={busy === x.id} onClick={() => onSave(x.id)}><Save className="size-3.5" />저장</Button>}
              </div>
              <dl className="grid gap-1.5 text-[14px] sm:grid-cols-[110px_1fr]">
                <dt className="text-[12.5px] text-muted">내가 한 말</dt>
                <dd className="zh text-muted line-through decoration-[#d9a7a2]" lang="zh-CN">{x.original}</dd>
                <dt className="text-[12.5px] text-muted">교정 문장</dt>
                <dd className="flex items-start gap-1"><span className="zh font-medium" lang="zh-CN">{x.corrected}</span><SpeakButton text={x.corrected} /></dd>
                {x.natural && x.natural !== x.corrected && (
                  <>
                    <dt className="text-[12.5px] text-muted">자연스러운 구어</dt>
                    <dd className="flex items-start gap-1"><span className="zh font-medium text-rose-dark" lang="zh-CN">{x.natural}</span><SpeakButton text={x.natural} /></dd>
                  </>
                )}
                <dt className="text-[12.5px] text-muted">병음</dt>
                <dd className="pinyin text-[13px]">{x.pinyin || toPy(x.natural || x.corrected)}</dd>
                {x.ko && (<><dt className="text-[12.5px] text-muted">뜻</dt><dd>{x.ko}</dd></>)}
                {x.explanation_ko && (<><dt className="text-[12.5px] text-muted">설명</dt><dd className="whitespace-pre-line text-[13.5px]">{x.explanation_ko}</dd></>)}
                {x.example && (
                  <>
                    <dt className="text-[12.5px] text-muted">추가 예문</dt>
                    <dd><Zh zh={x.example} pinyin={toPy(x.example)} size="sm" /></dd>
                  </>
                )}
              </dl>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
