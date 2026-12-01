"use client";
import Link from "next/link";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Upload, MessagesSquare, Headphones, AudioLines, BookOpen, FileText, Lock, Search } from "lucide-react";
import { api, useApi, fmtDate } from "@/lib/client";
import { Badge, Button, Card, Checkbox, Empty, ErrorBox, Field, Input, Modal, PageHeader, Select, Spinner, Textarea, Segmented, Notice, useToast, cx } from "@/components/ui";
import { CATEGORY_KO, DEFAULT_CATEGORIES, STATUS_KO, catLabel, type MaterialRow } from "./_shared";

type ListRes = { materials: MaterialRow[]; categories: string[] };

export default function Page() {
  return (
    <Suspense fallback={<Spinner />}>
      <Materials />
    </Suspense>
  );
}

function Materials() {
  const sp = useSearchParams();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [qDebounced, setQDebounced] = useState("");
  const [category, setCategory] = useState("");
  const [status, setStatus] = useState("");
  const [sort, setSort] = useState("date");
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (sp.get("new") === "1") setOpen(true);
  }, [sp]);
  useEffect(() => {
    const t = setTimeout(() => setQDebounced(q), 250);
    return () => clearTimeout(t);
  }, [q]);

  const url = useMemo(() => {
    const p = new URLSearchParams();
    if (qDebounced) p.set("q", qDebounced);
    if (category) p.set("category", category);
    if (status) p.set("status", status);
    p.set("sort", sort);
    return `/api/materials?${p}`;
  }, [qDebounced, category, status, sort]);
  const { data, error, loading, reload } = useApi<ListRes>(url);
  const mats = data?.materials || [];
  const categories = data?.categories || DEFAULT_CATEGORIES;

  const toggle = (id: string) =>
    setSel((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const ids = [...sel];

  return (
    <div>
      <PageHeader
        title="내 자료"
        sub="수업 노트·인터뷰 스크립트·문서를 올리면 단어, 표현, 문법, 연습 문제로 바꿔 드립니다."
        action={
          <Button variant="primary" onClick={() => setOpen(true)}>
            <Upload className="size-4" />자료 추가
          </Button>
        }
      />

      <Card className="mb-4 space-y-3">
        <div className="relative">
          <Search className="absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="제목·주제·태그 검색" className="pl-9" aria-label="자료 검색" />
        </div>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          <Select value={category} onChange={(e) => setCategory(e.target.value)} aria-label="카테고리">
            <option value="">모든 카테고리</option>
            {categories.map((c) => (
              <option key={c} value={c}>{catLabel(c)}</option>
            ))}
          </Select>
          <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="학습 상태">
            <option value="">모든 상태</option>
            {Object.entries(STATUS_KO).map(([k, v]) => (
              <option key={k} value={k}>{v}</option>
            ))}
          </Select>
          <Select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="정렬">
            <option value="date">업로드 날짜순</option>
            <option value="lesson">수업 날짜순</option>
            <option value="title">제목순</option>
            <option value="difficulty">난이도순</option>
          </Select>
        </div>
      </Card>

      {sel.size > 0 && (
        <div className="sticky top-2 z-20 mb-4 flex flex-wrap items-center gap-2 rounded-2xl border border-line bg-surface/95 p-3 backdrop-blur">
          <span className="mr-1 text-sm font-medium">{sel.size}개 선택 · 이 자료로 학습</span>
          <Button size="sm" variant="primary" onClick={() => router.push(`/conversation?materials=${ids.join(",")}`)}>
            <MessagesSquare className="size-4" />AI 회화
          </Button>
          <Button size="sm" onClick={() => router.push(`/listening?${ids.map((i) => `material=${i}`).join("&")}`)}>
            <Headphones className="size-4" />듣기
          </Button>
          <Button size="sm" onClick={() => router.push(`/audio?materials=${ids.join(",")}`)}>
            <AudioLines className="size-4" />오디오
          </Button>
          {sel.size === 1 && (
            <Button size="sm" onClick={() => router.push(`/vocabulary?material=${ids[0]}`)}>
              <BookOpen className="size-4" />단어장
            </Button>
          )}
          <Button size="sm" variant="ghost" onClick={() => setSel(new Set())}>선택 해제</Button>
        </div>
      )}

      {category && mats.length > 0 && (
        <div className="mb-3 flex justify-end">
          <Button size="sm" variant="soft" onClick={() => setSel(new Set(mats.map((m) => m.id)))}>
            &lsquo;{catLabel(category)}&rsquo; 전체 선택
          </Button>
        </div>
      )}

      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data ? (
        <Spinner />
      ) : mats.length === 0 ? (
        <Empty
          title={qDebounced || category || status ? "조건에 맞는 자료가 없습니다" : "아직 자료가 없습니다"}
          action={<Button variant="primary" onClick={() => setOpen(true)}>첫 자료 올리기</Button>}
        >
          PDF, Word, PowerPoint, 텍스트, 이미지(OCR), 녹음 파일(받아쓰기) 또는 붙여넣은 텍스트를 지원합니다.
        </Empty>
      ) : (
        <ul className="space-y-2">
          {mats.map((m) => (
            <li key={m.id}>
              <Card className={cx("flex items-start gap-3 !p-3 sm:!p-4", sel.has(m.id) && "border-rose")}>
                <div className="pt-1">
                  <Checkbox checked={sel.has(m.id)} onChange={() => toggle(m.id)} />
                </div>
                <Link href={`/materials/${m.id}`} className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <FileText className="size-4 shrink-0 text-muted" />
                    <span className="truncate font-medium">{m.title}</span>
                    {m.sensitive ? <Badge tone="warn"><Lock className="size-3" />민감</Badge> : null}
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[12.5px] text-muted">
                    <Badge tone="rose">{catLabel(m.category)}</Badge>
                    <Badge tone={m.status === "analyzed" ? "ok" : m.status === "error" ? "bad" : "neutral"}>{STATUS_KO[m.status] || m.status}</Badge>
                    {m.difficulty && <Badge>{m.difficulty}</Badge>}
                    {m.topic && <span>{m.topic}</span>}
                    <span>· 업로드 {fmtDate(m.created_at)}</span>
                    {m.lesson_date && <span>· 수업 {fmtDate(m.lesson_date)}</span>}
                    {m.counts && <span>· 단어 {m.counts.vocab} · 생성 항목 {m.counts.items}</span>}
                  </div>
                  {m.tags.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1">
                      {m.tags.map((t) => (
                        <span key={t} className="text-[12px] text-rose-dark">#{t}</span>
                      ))}
                    </div>
                  )}
                </Link>
              </Card>
            </li>
          ))}
        </ul>
      )}

      <UploadModal
        open={open}
        categories={categories}
        onClose={() => {
          setOpen(false);
          if (sp.get("new")) router.replace("/materials");
        }}
        onDone={reload}
      />
    </div>
  );
}

type UploadResult = { id: string; duplicate: boolean; filename?: string; chars: number; note?: string };

function UploadModal({ open, onClose, onDone, categories }: { open: boolean; onClose: () => void; onDone: () => void; categories: string[] }) {
  const toast = useToast();
  const [mode, setMode] = useState<"file" | "text">("file");
  const [files, setFiles] = useState<File[]>([]);
  const [text, setText] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Private Chinese Lessons");
  const [customCat, setCustomCat] = useState("");
  const [topic, setTopic] = useState("");
  const [tags, setTags] = useState("");
  const [lessonDate, setLessonDate] = useState("");
  const [sensitive, setSensitive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [results, setResults] = useState<UploadResult[] | null>(null);

  const reset = () => {
    setFiles([]);
    setText("");
    setTitle("");
    setTopic("");
    setTags("");
    setLessonDate("");
    setSensitive(false);
    setResults(null);
    setErr(null);
  };
  const cat = category === "__custom" ? customCat.trim() : category;

  const submit = async () => {
    setErr(null);
    if (!cat) return setErr("카테고리를 입력하세요.");
    setBusy(true);
    try {
      let r: { results: UploadResult[] };
      if (mode === "file") {
        if (!files.length) throw new Error("파일을 선택하세요.");
        const fd = new FormData();
        files.forEach((f) => fd.append("files", f));
        fd.set("title", title);
        fd.set("category", cat);
        fd.set("topic", topic);
        fd.set("tags", tags);
        fd.set("lessonDate", lessonDate);
        fd.set("sensitive", String(sensitive));
        r = await api<{ results: UploadResult[] }>("/api/materials", { form: fd });
      } else {
        if (!text.trim()) throw new Error("텍스트를 입력하세요.");
        r = await api<{ results: UploadResult[] }>("/api/materials", {
          body: {
            title: title || text.trim().slice(0, 24),
            text,
            category: cat,
            topic,
            tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
            lessonDate: lessonDate || undefined,
            sensitive,
          },
        });
      }
      setResults(r.results);
      toast(r.results.every((x) => x.duplicate) ? "이미 있는 자료입니다." : "자료를 저장했습니다.");
      onDone();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={() => { reset(); onClose(); }} title="자료 추가" wide>
      {results ? (
        <div className="space-y-3">
          <ul className="space-y-2">
            {results.map((r) => (
              <li key={r.id} className="rounded-xl border border-line p-3 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{r.filename || "붙여넣은 텍스트"}</span>
                  {r.duplicate ? <Badge tone="warn">이미 저장된 자료 (중복 저장 안 함)</Badge> : <Badge tone="ok">저장됨</Badge>}
                  <span className="text-muted">추출 {r.chars.toLocaleString()}자</span>
                </div>
                {r.note && <p className="mt-1 text-[13px] text-muted">{r.note}</p>}
                <Link href={`/materials/${r.id}`} className="mt-2 inline-block text-[13px] font-medium text-rose">자료 열기 · 분석하기 →</Link>
              </li>
            ))}
          </ul>
          <div className="flex justify-end gap-2">
            <Button onClick={reset}>더 추가하기</Button>
            <Button variant="primary" onClick={() => { reset(); onClose(); }}>닫기</Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <Segmented value={mode} onChange={setMode} options={[{ value: "file", label: "파일 업로드" }, { value: "text", label: "텍스트 붙여넣기" }]} />
          {mode === "file" ? (
            <div>
              <label className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border border-dashed border-line px-4 py-8 text-center hover:bg-blush-2">
                <Upload className="mb-2 size-6 text-rose" />
                <span className="text-sm font-medium">파일 선택 (여러 개 가능)</span>
                <span className="mt-1 text-[12.5px] text-muted">PDF · DOCX · PPTX · TXT · MD · CSV · 이미지(OCR) · 오디오(받아쓰기) · 최대 40MB</span>
                <input
                  type="file"
                  multiple
                  className="sr-only"
                  accept=".pdf,.docx,.pptx,.txt,.md,.csv,.tsv,.png,.jpg,.jpeg,.webp,.gif,.mp3,.m4a,.wav,.webm,.ogg,.aac,.mp4,image/*,audio/*"
                  onChange={(e) => setFiles([...(e.target.files || [])])}
                />
              </label>
              {files.length > 0 && (
                <ul className="mt-2 space-y-1 text-[13px]">
                  {files.map((f) => (
                    <li key={f.name} className="flex justify-between"><span className="truncate">{f.name}</span><span className="text-muted">{(f.size / 1024).toFixed(0)} KB</span></li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-[12.5px] text-muted">이미지 OCR과 오디오 받아쓰기는 외부 AI를 사용하며, 설정에서 동의가 켜져 있어야 실행됩니다. 실행되지 않으면 파일만 저장되고 사유가 표시됩니다.</p>
            </div>
          ) : (
            <Field label="텍스트" hint="중국어·한국어·영어 모두 가능">
              <Textarea rows={8} value={text} onChange={(e) => setText(e.target.value)} placeholder="수업 노트, 인터뷰 질문, 단어 목록, 대화 스크립트 등을 붙여넣으세요." />
            </Field>
          )}
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="제목" hint={mode === "file" ? "비우면 파일 이름" : "비우면 첫 줄"}>
              <Input value={title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <Field label="카테고리">
              <Select value={category} onChange={(e) => setCategory(e.target.value)}>
                {[...new Set([...DEFAULT_CATEGORIES, ...categories])].map((c) => (
                  <option key={c} value={c}>{CATEGORY_KO[c] || c}</option>
                ))}
                <option value="__custom">+ 새 카테고리…</option>
              </Select>
            </Field>
            {category === "__custom" && (
              <Field label="새 카테고리 이름">
                <Input value={customCat} onChange={(e) => setCustomCat(e.target.value)} placeholder="예: 상하이 생활" />
              </Field>
            )}
            <Field label="주제">
              <Input value={topic} onChange={(e) => setTopic(e.target.value)} placeholder="예: 비전 엔지니어 인터뷰 질문" />
            </Field>
            <Field label="태그" hint="쉼표로 구분">
              <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="면접, 연봉" />
            </Field>
            <Field label="수업 날짜">
              <Input type="date" value={lessonDate} onChange={(e) => setLessonDate(e.target.value)} />
            </Field>
          </div>
          <Checkbox checked={sensitive} onChange={setSensitive} label={<span>민감 자료 <span className="text-muted">(후보자 이력서·회사 내부 문서 등 — 외부 AI로 전송하지 않음)</span></span>} />
          {sensitive && <Notice tone="warn">민감 자료는 로컬 파서로만 텍스트를 추출하고, AI 분석·OCR·받아쓰기·회화 컨텍스트에 사용하지 않습니다. 기본 분석(AI 없이)은 가능합니다.</Notice>}
          {err && <ErrorBox error={err} />}
          <div className="flex justify-end gap-2">
            <Button onClick={() => { reset(); onClose(); }}>취소</Button>
            <Button variant="primary" loading={busy} onClick={submit}>{busy ? "추출 중…" : "저장"}</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
