"use client";
import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { Volume2, Loader2 } from "lucide-react";
import { cx } from "./ui";

// ---------------- Display toggles (hanzi / pinyin / Korean / English) ----------------
export type Show = { hanzi: boolean; pinyin: boolean; ko: boolean; en: boolean };
const DEFAULT_SHOW: Show = { hanzi: true, pinyin: true, ko: true, en: false };
const ShowCtx = createContext<{ show: Show; setShow: (s: Show) => void }>({ show: DEFAULT_SHOW, setShow: () => {} });
export const useShow = () => useContext(ShowCtx);

export function ShowProvider({ children }: { children: ReactNode }) {
  const [show, setShowState] = useState<Show>(DEFAULT_SHOW);
  useEffect(() => {
    try {
      const s = localStorage.getItem("ml-show");
      if (s) setShowState({ ...DEFAULT_SHOW, ...JSON.parse(s) });
    } catch {}
  }, []);
  const setShow = (s: Show) => {
    setShowState(s);
    try {
      localStorage.setItem("ml-show", JSON.stringify(s));
    } catch {}
    fetch("/api/profile", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prefs: { show: s } }) }).catch(() => {});
  };
  return <ShowCtx.Provider value={{ show, setShow }}>{children}</ShowCtx.Provider>;
}

export function ShowToggles({ className }: { className?: string }) {
  const { show, setShow } = useShow();
  const items: [keyof Show, string][] = [
    ["hanzi", "汉字"],
    ["pinyin", "Pīnyīn"],
    ["ko", "한국어"],
    ["en", "EN"],
  ];
  return (
    <div className={cx("inline-flex gap-1 rounded-xl bg-[#f3eeec] p-1", className)} role="group" aria-label="표시 항목">
      {items.map(([k, label]) => (
        <button
          key={k}
          type="button"
          aria-pressed={show[k]}
          onClick={() => setShow({ ...show, [k]: !show[k] })}
          className={cx("h-7 rounded-lg px-2.5 text-[12.5px] font-medium", show[k] ? "bg-surface text-ink shadow-sm" : "text-[#a99fa2] line-through decoration-1")}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

/** A Chinese item with optional pinyin / Korean / English lines following the global toggles. */
export function Zh({
  zh,
  pinyin,
  ko,
  en,
  size = "md",
  speak = true,
  rate,
  className,
  literal,
  forceHanzi,
}: {
  zh: string;
  pinyin?: string | null;
  ko?: string | null;
  en?: string | null;
  size?: "sm" | "md" | "lg" | "xl";
  speak?: boolean;
  rate?: number;
  className?: string;
  literal?: string | null;
  forceHanzi?: boolean;
}) {
  const { show } = useShow();
  const zs = size === "xl" ? "text-3xl sm:text-4xl" : size === "lg" ? "text-2xl" : size === "sm" ? "text-[15px]" : "text-lg";
  return (
    <div className={cx("min-w-0", className)}>
      <div className="flex items-start gap-2">
        {(show.hanzi || forceHanzi) && <div className={cx("zh font-medium leading-snug break-words", zs)} lang="zh-CN">{zh}</div>}
        {!show.hanzi && !forceHanzi && <div className={cx("leading-snug text-[#c2b8bb]", zs)}>· · ·</div>}
        {speak && <SpeakButton text={zh} rate={rate} className="mt-0.5" />}
      </div>
      {show.pinyin && pinyin && <div className={cx("pinyin", size === "xl" || size === "lg" ? "text-base" : "text-[13px]")}>{pinyin}</div>}
      {show.ko && ko && <div className={cx("text-ink/80", size === "xl" ? "text-base" : "text-[13.5px]")}>{ko}</div>}
      {show.ko && literal && <div className="text-[12.5px] text-muted">직역: {literal}</div>}
      {show.en && en && <div className="text-[13px] text-muted">{en}</div>}
    </div>
  );
}

// ---------------- Audio playback ----------------
let serverTts: boolean | null = null; // null = unknown; false after a 503 (not configured)
let current: HTMLAudioElement | null = null;

export function stopSpeaking() {
  current?.pause();
  current = null;
  if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
}

/** Browser (Web Speech) fallback voice. Quality depends on the device; Apple devices ship good zh-CN voices. */
export function browserSpeak(text: string, lang: "zh" | "ko" | "en" = "zh", rate = 1): Promise<void> {
  return new Promise((resolve) => {
    if (typeof speechSynthesis === "undefined") return resolve();
    const u = new SpeechSynthesisUtterance(text);
    const code = lang === "zh" ? "zh-CN" : lang === "ko" ? "ko-KR" : "en-US";
    u.lang = code;
    u.rate = rate;
    const v = speechSynthesis.getVoices().find((v) => v.lang.replace("_", "-") === code && /Tingting|Ting-Ting|Yu-shu|Xiaoxiao|Google/i.test(v.name)) || speechSynthesis.getVoices().find((v) => v.lang.replace("_", "-").startsWith(code));
    if (v) u.voice = v;
    u.onend = () => resolve();
    u.onerror = () => resolve();
    speechSynthesis.speak(u);
  });
}

export const ttsUrl = (text: string, lang: string, rate = 1) => `/api/tts?lang=${lang}&rate=${rate}&text=${encodeURIComponent(text)}`;

/** Play native TTS from the server (cached); falls back to the browser voice if TTS isn't configured. */
export async function speak(text: string, lang: "zh" | "ko" | "en" = "zh", rate = 1): Promise<"server" | "browser"> {
  stopSpeaking();
  if (serverTts !== false) {
    try {
      const a = new Audio(ttsUrl(text, lang, rate));
      current = a;
      await new Promise<void>((resolve, reject) => {
        a.onended = () => resolve();
        a.onerror = () => reject(new Error("tts"));
        a.play().catch(reject);
      });
      serverTts = true;
      return "server";
    } catch {
      if (serverTts === null) {
        const r = await fetch(ttsUrl(text, lang, rate), { method: "GET" }).catch(() => null);
        if (r && r.status === 503) serverTts = false;
      }
      if (current && !current.paused) return "server";
    }
  }
  await browserSpeak(text, lang, rate);
  return "browser";
}

export function SpeakButton({ text, lang = "zh", rate = 1, className, label }: { text: string; lang?: "zh" | "ko" | "en"; rate?: number; className?: string; label?: string }) {
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      aria-label={label || "듣기"}
      title={label || "듣기"}
      onClick={async (e) => {
        e.stopPropagation();
        setBusy(true);
        try {
          await speak(text, lang, rate);
        } finally {
          setBusy(false);
        }
      }}
      className={cx("inline-flex size-7 shrink-0 items-center justify-center rounded-full text-rose hover:bg-blush", className)}
    >
      {busy ? <Loader2 className="size-4 animate-spin" /> : <Volume2 className="size-4" />}
    </button>
  );
}
