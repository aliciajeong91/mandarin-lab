"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Mic, MicOff, Hand, Lightbulb, PhoneOff, Loader2, Languages } from "lucide-react";
import { api, ApiError, fmtClock } from "@/lib/client";
import { Button, Card, ErrorBox, Notice, Toggle, Badge, cx } from "@/components/ui";
import { toPy, endConversation, type StartConfig } from "./_shared";

type Status = "starting" | "connecting" | "connected" | "listening" | "thinking" | "speaking" | "error" | "ended";
type Line = { id: string; role: "user" | "assistant"; text: string; final: boolean; ko?: string };

const STATUS_LABEL: Record<Status, string> = {
  starting: "세션 준비 중",
  connecting: "연결 중",
  connected: "연결됨 · 말씀하세요",
  listening: "듣는 중",
  thinking: "생각 중",
  speaking: "AI 말하는 중",
  error: "오류",
  ended: "종료됨",
};

export default function LiveVoice({ config, onCancel, onFallbackText }: { config: StartConfig; onCancel: () => void; onFallbackText: () => void }) {
  const router = useRouter();
  const [status, setStatus] = useState<Status>("starting");
  const [error, setError] = useState<string | null>(null);
  const [needsKey, setNeedsKey] = useState(false);
  const [convId, setConvId] = useState<string | null>(null);
  const [title, setTitle] = useState("");
  const [lines, setLines] = useState<Line[]>([]);
  const [muted, setMuted] = useState(false);
  const [micLive, setMicLive] = useState(false);
  const [perm, setPerm] = useState<string>("unknown");
  const [elapsed, setElapsed] = useState(0);
  const [showPy, setShowPy] = useState(config.settings.showPinyin);
  const [translate, setTranslate] = useState(false);
  const [ending, setEnding] = useState(false);

  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const startedAt = useRef<number | null>(null);
  const idRef = useRef<string | null>(null);
  const endedRef = useRef(false);
  const posted = useRef(new Set<string>());
  const translating = useRef(new Set<string>());
  const bottomRef = useRef<HTMLDivElement>(null);

  const upsertLine = useCallback((id: string, role: Line["role"], f: (l: Line) => Line) => {
    setLines((ls) => {
      const i = ls.findIndex((l) => l.id === id);
      if (i === -1) return [...ls, f({ id, role, text: "", final: false })];
      const copy = [...ls];
      copy[i] = f(copy[i]);
      return copy;
    });
  }, []);

  const persist = useCallback((id: string, role: Line["role"], text: string) => {
    const cid = idRef.current;
    if (!cid || !text.trim() || posted.current.has(id)) return;
    posted.current.add(id);
    fetch(`/api/conversation/${cid}/messages`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ role, text }) }).catch(() => {});
  }, []);

  const releaseMedia = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
    setMicLive(false);
    try {
      dcRef.current?.close();
    } catch {}
    try {
      pcRef.current?.getSenders().forEach((s) => s.track?.stop());
      pcRef.current?.close();
    } catch {}
    dcRef.current = null;
    pcRef.current = null;
    if (audioRef.current) audioRef.current.srcObject = null;
  }, []);

  const onEvent = useCallback(
    (ev: Record<string, unknown>) => {
      const type = ev.type as string;
      const item = (ev.item_id as string) || "";
      switch (type) {
        case "input_audio_buffer.speech_started":
          setStatus("listening");
          if (item) upsertLine(item, "user", (l) => l);
          break;
        case "input_audio_buffer.speech_stopped":
          setStatus("thinking");
          break;
        case "conversation.item.input_audio_transcription.delta":
          upsertLine(item, "user", (l) => ({ ...l, text: l.text + String(ev.delta || "") }));
          break;
        case "conversation.item.input_audio_transcription.completed": {
          const t = String(ev.transcript || "").trim();
          upsertLine(item, "user", (l) => ({ ...l, text: t, final: true }));
          persist(item, "user", t);
          break;
        }
        case "conversation.item.input_audio_transcription.failed":
          upsertLine(item, "user", (l) => ({ ...l, text: l.text || "(받아쓰기 실패)", final: true }));
          break;
        case "response.output_audio_transcript.delta":
          upsertLine(item, "assistant", (l) => ({ ...l, text: l.text + String(ev.delta || "") }));
          break;
        case "response.output_audio_transcript.done": {
          const t = String(ev.transcript || "").trim();
          upsertLine(item, "assistant", (l) => ({ ...l, text: t || l.text, final: true }));
          persist(item, "assistant", t);
          break;
        }
        case "output_audio_buffer.started":
          setStatus("speaking");
          break;
        case "output_audio_buffer.stopped":
        case "output_audio_buffer.cleared":
          setStatus("connected");
          break;
        case "response.done": {
          const resp = ev.response as { status?: string; status_details?: { error?: { message?: string } } } | undefined;
          if (resp?.status === "failed") setError("AI 응답 생성 실패: " + (resp.status_details?.error?.message || "알 수 없는 오류"));
          break;
        }
        case "error": {
          const e = ev.error as { message?: string; code?: string } | undefined;
          // Cancelling when nothing is playing is harmless; don't surface it.
          if (e?.code === "response_cancel_not_active") break;
          setError("실시간 세션 오류: " + (e?.message || "알 수 없는 오류"));
          break;
        }
      }
    },
    [upsertLine, persist]
  );

  // Start: create conversation + ephemeral key, then mic + WebRTC. Runs once after the user pressed "시작".
  useEffect(() => {
    let cancelled = false;
    endedRef.current = false;
    (async () => {
      try {
        if (navigator.permissions?.query) {
          navigator.permissions
            .query({ name: "microphone" as PermissionName })
            .then((p) => {
              setPerm(p.state);
              p.onchange = () => setPerm(p.state);
            })
            .catch(() => {});
        }
        if (!navigator.mediaDevices?.getUserMedia) throw new Error("이 브라우저는 마이크를 지원하지 않습니다. HTTPS 주소(또는 localhost)에서 열어 주세요.");
        const start = await api<{ id: string; title: string; realtime: { clientSecret: string; callsUrl: string; model: string } }>("/api/conversation/start", {
          body: { ...config, transport: "voice" },
        });
        if (cancelled) {
          // Effect was torn down before connecting (e.g. dev double-mount): discard the empty session.
          fetch(`/api/conversation/${start.id}`, { method: "DELETE" }).catch(() => {});
          return;
        }
        idRef.current = start.id;
        setConvId(start.id);
        setTitle(start.title);
        setStatus("connecting");

        let stream: MediaStream;
        try {
          stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        } catch {
          setPerm("denied");
          throw new Error("마이크 권한이 거부되었습니다. 브라우저 주소창의 권한 설정에서 마이크를 허용한 뒤 다시 시도하세요.");
        }
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        setMicLive(true);
        setPerm("granted");

        const pc = new RTCPeerConnection();
        pcRef.current = pc;
        pc.ontrack = (e) => {
          if (audioRef.current) audioRef.current.srcObject = e.streams[0];
        };
        pc.onconnectionstatechange = () => {
          if (pc.connectionState === "failed" || pc.connectionState === "disconnected") {
            if (!endedRef.current) {
              setStatus("error");
              setError("연결이 끊어졌습니다. 네트워크를 확인하고 다시 시작하세요. (지금까지의 대화는 저장되어 있습니다)");
            }
          }
        };
        stream.getAudioTracks().forEach((t) => pc.addTrack(t, stream));
        const dc = pc.createDataChannel("oai-events");
        dcRef.current = dc;
        dc.onopen = () => {
          setStatus("connected");
          startedAt.current = Date.now();
          // Ask the AI to open the conversation (instructions tell it to greet first).
          dc.send(JSON.stringify({ type: "response.create" }));
        };
        dc.onmessage = (m) => {
          try {
            onEvent(JSON.parse(m.data));
          } catch {}
        };
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        const res = await fetch(start.realtime.callsUrl, {
          method: "POST",
          body: offer.sdp,
          headers: { Authorization: `Bearer ${start.realtime.clientSecret}`, "Content-Type": "application/sdp" },
        });
        if (!res.ok) throw new Error(`음성 서버 연결 실패 (${res.status}). 중국 본토 등 일부 네트워크에서는 접속이 차단될 수 있습니다.`);
        const sdp = await res.text();
        if (cancelled) return;
        await pc.setRemoteDescription({ type: "answer", sdp });
      } catch (e) {
        if (cancelled) return;
        releaseMedia();
        setStatus("error");
        if (e instanceof ApiError && e.status === 503) setNeedsKey(true);
        setError((e as Error).message);
        const cid = idRef.current;
        if (cid) endConversation(cid, 0, "voice");
        endedRef.current = true;
      }
    })();
    return () => {
      cancelled = true;
      // Leaving the page mid-session: release the mic and close the conversation.
      if (!endedRef.current) {
        endedRef.current = true;
        const cid = idRef.current;
        const secs = startedAt.current ? (Date.now() - startedAt.current) / 1000 : 0;
        if (cid) endConversation(cid, secs, "voice", true);
      }
      releaseMedia();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Timer
  useEffect(() => {
    const iv = setInterval(() => startedAt.current && setElapsed((Date.now() - startedAt.current) / 1000), 1000);
    return () => clearInterval(iv);
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [lines.length]);

  // Optional Korean translation of finished AI lines.
  useEffect(() => {
    if (!translate) return;
    const todo = lines.filter((l) => l.role === "assistant" && l.final && l.text && !l.ko && !translating.current.has(l.id));
    if (!todo.length) return;
    todo.forEach((l) => translating.current.add(l.id));
    api<{ items: { ko: string }[] }>("/api/translate", { body: { texts: todo.map((l) => l.text) } })
      .then((r) => setLines((ls) => ls.map((l) => {
        const i = todo.findIndex((t) => t.id === l.id);
        return i >= 0 ? { ...l, ko: r.items[i]?.ko || "" } : l;
      })))
      .catch((e) => {
        todo.forEach((l) => translating.current.delete(l.id));
        setTranslate(false);
        setError("번역을 불러오지 못했습니다: " + (e as Error).message);
      });
  }, [translate, lines]);

  const send = (obj: unknown) => {
    const dc = dcRef.current;
    if (dc?.readyState === "open") dc.send(JSON.stringify(obj));
  };
  const toggleMute = () => {
    const next = !muted;
    streamRef.current?.getAudioTracks().forEach((t) => (t.enabled = !next));
    setMuted(next);
  };
  const interrupt = () => {
    send({ type: "response.cancel" });
    send({ type: "output_audio_buffer.clear" });
    setStatus("connected");
  };
  const hint = () => {
    send({ type: "conversation.item.create", item: { type: "message", role: "user", content: [{ type: "input_text", text: "(힌트를 주세요 / 请给我一个提示：我该怎么说？)" }] } });
    send({ type: "response.create" });
  };
  const end = async () => {
    setEnding(true);
    endedRef.current = true;
    const secs = startedAt.current ? (Date.now() - startedAt.current) / 1000 : 0;
    releaseMedia();
    setStatus("ended");
    // Persist any finished-but-unsent lines.
    lines.forEach((l) => l.final && persist(l.id, l.role, l.text));
    const cid = idRef.current;
    if (cid) {
      await endConversation(cid, secs, "voice");
      router.push(`/conversation/${cid}`);
    } else onCancel();
  };

  const over = elapsed >= config.settings.durationMin * 60;
  const dot =
    status === "speaking" ? "bg-rose" : status === "listening" ? "bg-ok" : status === "error" ? "bg-bad" : status === "connecting" || status === "starting" ? "bg-warn" : "bg-[#c9bfc1]";

  return (
    <div className="space-y-4">
      <Card className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="relative flex size-12 items-center justify-center rounded-full bg-blush">
              {(status === "starting" || status === "connecting") && <Loader2 className="size-6 animate-spin text-rose" />}
              {status !== "starting" && status !== "connecting" && <span className={cx("size-5 rounded-full", dot, (status === "speaking" || status === "listening") && "animate-pulse")} />}
            </span>
            <div>
              <div className="text-lg font-semibold" aria-live="polite">{STATUS_LABEL[status]}</div>
              <div className="text-[13px] text-muted">{title || "실시간 음성 회화"} · {fmtClock(elapsed)} / {config.settings.durationMin}:00</div>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 text-[12.5px]">
            {micLive && !muted && (
              <Badge tone="bad"><span className="size-2 rounded-full bg-bad animate-pulse" />마이크 녹음 중</Badge>
            )}
            {micLive && muted && <Badge tone="warn">음소거</Badge>}
            {!micLive && <Badge>마이크 꺼짐</Badge>}
            <Badge tone={perm === "granted" ? "ok" : perm === "denied" ? "bad" : "neutral"}>
              마이크 권한: {perm === "granted" ? "허용" : perm === "denied" ? "거부" : perm === "prompt" ? "요청 대기" : "확인 불가"}
            </Badge>
          </div>
        </div>

        {over && status !== "ended" && (
          <Notice>설정한 {config.settings.durationMin}분이 지났습니다. 원하면 계속 이야기해도 되고, 마무리하려면 &lsquo;종료&rsquo;를 누르세요.</Notice>
        )}
        {error && <ErrorBox error={error} />}
        {needsKey && (
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" onClick={onFallbackText}>텍스트 회화로 진행</Button>
            <Button onClick={onCancel}>설정으로 돌아가기</Button>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <Button onClick={toggleMute} disabled={!micLive} variant={muted ? "soft" : "secondary"} size="lg">
            {muted ? <MicOff className="size-5" /> : <Mic className="size-5" />}
            {muted ? "음소거 해제" : "음소거"}
          </Button>
          <Button onClick={interrupt} disabled={status !== "speaking"} size="lg">
            <Hand className="size-5" />AI 말 끊기
          </Button>
          <Button onClick={hint} disabled={!micLive} size="lg">
            <Lightbulb className="size-5" />힌트
          </Button>
          <Button onClick={end} variant="primary" size="lg" loading={ending} className="ml-auto">
            <PhoneOff className="size-5" />종료 · 리포트
          </Button>
        </div>
        <div className="flex flex-wrap gap-4 border-t border-line pt-3">
          <Toggle checked={showPy} onChange={setShowPy} label="병음" />
          <Toggle checked={translate} onChange={setTranslate} label={<span className="inline-flex items-center gap-1"><Languages className="size-4" />한국어 번역 (AI)</span>} />
          <span className="text-[12.5px] text-muted">그냥 말하면 됩니다. 버튼을 누를 필요 없이 자동으로 차례가 넘어가고, AI가 말할 때 끼어들어도 됩니다.</span>
        </div>
      </Card>

      <audio ref={audioRef} autoPlay playsInline className="hidden" />

      <Card>
        <div className="mb-2 text-[13px] font-medium text-muted">실시간 대화 기록</div>
        {!lines.length ? (
          <p className="py-6 text-center text-sm text-muted">{status === "error" ? "대화를 시작하지 못했습니다." : "연결되면 AI가 먼저 인사합니다."}</p>
        ) : (
          <ul className="space-y-3" aria-live="polite">
            {lines.filter((l) => l.text || !l.final).map((l) => (
              <li key={l.id} className={cx("flex", l.role === "user" ? "justify-end" : "justify-start")}>
                <div className={cx("max-w-[85%] rounded-2xl px-3.5 py-2", l.role === "user" ? "bg-blush text-ink" : "bg-[#f5f1ef]")}>
                  <div className="zh text-[16px] leading-snug" lang="zh-CN">{l.text || <span className="text-muted">…</span>}</div>
                  {showPy && l.text && <div className="pinyin text-[12.5px]">{toPy(l.text)}</div>}
                  {translate && l.role === "assistant" && l.final && (
                    <div className="mt-0.5 text-[13px] text-muted">{l.ko ?? <Loader2 className="inline size-3 animate-spin" />}</div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
        <div ref={bottomRef} />
      </Card>
      {convId && <p className="text-center text-[12px] text-muted">대화 내용은 자동 저장됩니다. 종료하면 피드백 리포트를 만들 수 있습니다.</p>}
    </div>
  );
}
