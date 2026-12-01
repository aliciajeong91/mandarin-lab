"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Send, Mic, Square, Lightbulb, PhoneOff } from "lucide-react";
import { api, fmtClock } from "@/lib/client";
import { Button, Card, ErrorBox, Spinner, Toggle, Textarea, cx } from "@/components/ui";
import { SpeakButton, speak } from "@/components/zh";
import { toPy, endConversation, type StartConfig } from "./_shared";

type Msg = { role: "user" | "assistant"; text: string; pinyin?: string; ko?: string; hint?: string };

type SR = { lang: string; interimResults: boolean; continuous: boolean; start: () => void; stop: () => void; onresult: (e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void; onend: () => void; onerror: () => void };

export default function TextSession({ config, onCancel }: { config: StartConfig; onCancel: () => void }) {
  const router = useRouter();
  const [id, setId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [startErr, setStartErr] = useState<string | null>(null);
  const [autoPlay, setAutoPlay] = useState(true);
  const [showPy, setShowPy] = useState(config.settings.showPinyin);
  const [showKo, setShowKo] = useState(config.settings.showKo);
  const [elapsed, setElapsed] = useState(0);
  const [ending, setEnding] = useState(false);
  const [listening, setListening] = useState(false);
  const recRef = useRef<SR | null>(null);
  const startedAt = useRef(Date.now());
  const endedRef = useRef(false);
  const idRef = useRef<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const srAvailable = typeof window !== "undefined" && !!((window as unknown as { SpeechRecognition?: unknown }).SpeechRecognition || (window as unknown as { webkitSpeechRecognition?: unknown }).webkitSpeechRecognition);

  useEffect(() => {
    let cancelled = false;
    endedRef.current = false;
    api<{ id: string; title: string }>("/api/conversation/start", { body: { ...config, transport: "text" } })
      .then((r) => {
        if (cancelled) {
          fetch(`/api/conversation/${r.id}`, { method: "DELETE" }).catch(() => {});
          return;
        }
        idRef.current = r.id;
        setId(r.id);
        setTitle(r.title);
        startedAt.current = Date.now();
      })
      .catch((e) => !cancelled && setStartErr((e as Error).message));
    const iv = setInterval(() => setElapsed((Date.now() - startedAt.current) / 1000), 1000);
    return () => {
      cancelled = true;
      clearInterval(iv);
      recRef.current?.stop();
      if (!endedRef.current && idRef.current) {
        endedRef.current = true;
        endConversation(idRef.current, (Date.now() - startedAt.current) / 1000, "text", true);
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }), [msgs.length, busy]);

  const sendText = async (text: string) => {
    if (!id || !text.trim() || busy) return;
    setMsgs((m) => [...m, { role: "user", text: text.trim() }]);
    setInput("");
    setBusy(true);
    setError(null);
    try {
      const r = await api<{ reply_zh: string; pinyin: string; ko: string; hint_ko: string }>(`/api/conversation/${id}/text`, { body: { text } });
      setMsgs((m) => [...m, { role: "assistant", text: r.reply_zh, pinyin: r.pinyin, ko: r.ko, hint: r.hint_ko }]);
      if (autoPlay) speak(r.reply_zh, "zh", config.settings.speed).catch(() => {});
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const dictate = () => {
    const W = window as unknown as { SpeechRecognition?: new () => SR; webkitSpeechRecognition?: new () => SR };
    const C = W.SpeechRecognition || W.webkitSpeechRecognition;
    if (!C) return;
    if (listening) {
      recRef.current?.stop();
      return;
    }
    const rec = new C();
    rec.lang = "zh-CN";
    rec.interimResults = true;
    rec.continuous = false;
    rec.onresult = (e) => setInput(Array.from(e.results).map((r) => r[0].transcript).join(""));
    rec.onend = () => setListening(false);
    rec.onerror = () => setListening(false);
    recRef.current = rec;
    setListening(true);
    rec.start();
  };

  const end = async () => {
    setEnding(true);
    endedRef.current = true;
    recRef.current?.stop();
    if (id) {
      await endConversation(id, (Date.now() - startedAt.current) / 1000, "text");
      router.push(`/conversation/${id}`);
    } else onCancel();
  };

  if (startErr)
    return (
      <Card className="space-y-3">
        <ErrorBox error={startErr} />
        <Button onClick={onCancel}>설정으로 돌아가기</Button>
      </Card>
    );
  if (!id) return <Spinner label="대화 준비 중…" />;

  return (
    <div className="space-y-4">
      <Card className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-semibold">{title} · 텍스트 회화</div>
          <div className="text-[13px] text-muted">{fmtClock(elapsed)} / {config.settings.durationMin}:00 · AI 답변은 브라우저 또는 서버 음성으로 읽어 줍니다</div>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Toggle checked={autoPlay} onChange={setAutoPlay} label="자동 읽기" />
          <Toggle checked={showPy} onChange={setShowPy} label="병음" />
          <Toggle checked={showKo} onChange={setShowKo} label="한국어" />
          <Button variant="primary" onClick={end} loading={ending}><PhoneOff className="size-4" />종료 · 리포트</Button>
        </div>
      </Card>

      <Card>
        {!msgs.length && <p className="py-6 text-center text-sm text-muted">중국어로 먼저 말을 걸어 보세요. 모르는 단어는 한국어로 써도 됩니다.</p>}
        <ul className="space-y-3">
          {msgs.map((m, i) => (
            <li key={i} className={cx("flex", m.role === "user" ? "justify-end" : "justify-start")}>
              <div className={cx("max-w-[85%] rounded-2xl px-3.5 py-2", m.role === "user" ? "bg-blush" : "bg-[#f5f1ef]")}>
                <div className="flex items-start gap-1">
                  <div className="zh text-[16px] leading-snug" lang="zh-CN">{m.text}</div>
                  {m.role === "assistant" && <SpeakButton text={m.text} rate={config.settings.speed} />}
                </div>
                {showPy && <div className="pinyin text-[12.5px]">{m.pinyin || toPy(m.text)}</div>}
                {showKo && m.ko && <div className="text-[13px] text-muted">{m.ko}</div>}
                {m.hint && <div className="mt-1 flex items-start gap-1 text-[12.5px] text-warn"><Lightbulb className="mt-0.5 size-3.5 shrink-0" />{m.hint}</div>}
              </div>
            </li>
          ))}
          {busy && <li className="text-[13px] text-muted">AI가 답하는 중…</li>}
        </ul>
        <div ref={bottomRef} />
      </Card>
      {error && <ErrorBox error={error} />}

      <form
        className="sticky bottom-20 flex items-end gap-2 rounded-2xl border border-line bg-surface p-2 lg:bottom-4"
        onSubmit={(e) => {
          e.preventDefault();
          sendText(input);
        }}
      >
        <Textarea
          rows={2}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              sendText(input);
            }
          }}
          placeholder="中文으로 입력… (Enter 전송)"
          className="zh flex-1 resize-none border-0"
          aria-label="메시지"
        />
        {srAvailable && (
          <Button type="button" onClick={dictate} variant={listening ? "soft" : "ghost"} aria-label="음성 입력" title="음성으로 입력 (브라우저 인식)">
            {listening ? <Square className="size-4 text-bad" /> : <Mic className="size-4" />}
          </Button>
        )}
        <Button type="button" variant="ghost" onClick={() => sendText("我不知道怎么说，可以给我一个提示吗？")} disabled={busy} title="힌트 요청"><Lightbulb className="size-4" /></Button>
        <Button type="submit" variant="primary" disabled={busy || !input.trim()} aria-label="전송"><Send className="size-4" /></Button>
      </form>
    </div>
  );
}
