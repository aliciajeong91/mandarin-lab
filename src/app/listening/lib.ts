"use client";
import { browserSpeak, stopSpeaking, ttsUrl } from "@/components/zh";

/** Strip punctuation / whitespace for dictation comparison. */
export function normalize(s: string) {
  return s.replace(/[\s\p{P}\p{S}]/gu, "");
}

export type DiffPart = { ch: string; ok: boolean };

/** LCS-based character diff. Returns target chars marked matched/missed, extra typed chars, and score. */
export function charDiff(target: string, typed: string) {
  const a = [...normalize(target)];
  const b = [...normalize(typed)];
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const target_: DiffPart[] = [];
  const extra: string[] = [];
  let i = 0, j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      target_.push({ ch: a[i], ok: true });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      target_.push({ ch: a[i], ok: false });
      i++;
    } else {
      extra.push(b[j]);
      j++;
    }
  }
  while (i < a.length) target_.push({ ch: a[i++], ok: false });
  while (j < b.length) extra.push(b[j++]);
  return { parts: target_, extra, score: a.length ? dp[0][0] / a.length : 0 };
}

export function segmentZh(text: string): string[] {
  const seg = new Intl.Segmenter("zh-Hans", { granularity: "word" });
  return [...seg.segment(text)].filter((s) => s.isWordLike).map((s) => s.segment);
}

export function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

let serverTts: boolean | null = null;
async function ttsAvailable() {
  if (serverTts !== null) return serverTts;
  try {
    const r = await fetch("/api/status");
    const j = await r.json();
    serverTts = !!j?.providers?.tts?.ok;
  } catch {
    serverTts = false;
  }
  return serverTts;
}

let cur: HTMLAudioElement | null = null;
let cancelled = false;
export function stopAll() {
  cancelled = true;
  cur?.pause();
  cur = null;
  stopSpeaking();
}

/** Play Chinese with an optional speaker voice (dialogues). Server TTS when configured, else browser voice. */
export async function playZh(text: string, rate = 1, speaker?: number): Promise<void> {
  cancelled = false;
  cur?.pause();
  if (await ttsAvailable()) {
    const url = ttsUrl(text, "zh", Math.round(rate * 100) / 100) + (speaker !== undefined ? `&speaker=${speaker}` : "");
    const a = new Audio(url);
    cur = a;
    try {
      await new Promise<void>((resolve, reject) => {
        a.onended = () => resolve();
        a.onerror = () => reject(new Error("tts"));
        a.play().catch(reject);
      });
      return;
    } catch {
      if (cancelled) return;
      // fall through to browser voice
    }
  }
  if (cancelled) return;
  await browserSpeak(text, "zh", rate);
}

export const wasCancelled = () => cancelled;
export const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
