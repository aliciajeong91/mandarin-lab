"use client";
import { pinyin } from "pinyin-pro";

export type ConvSettings = {
  level: string;
  speed: number;
  voice: string;
  durationMin: number;
  correction: "low" | "medium" | "high";
  feedbackTiming: "immediate" | "end";
  guidance: "low" | "medium" | "high";
  showPinyin: boolean;
  showKo: boolean;
  targetExpressions: string[];
};

export type StartConfig = {
  mode: "guided" | "free" | "roleplay";
  scenarioId?: string;
  materialIds: string[];
  settings: ConvSettings;
};

export const VOICES = ["marin", "cedar", "coral", "sage", "ash", "alloy", "ballad", "verse", "shimmer", "echo"];

export function toPy(text: string) {
  if (!/\p{Script=Han}/u.test(text)) return "";
  return pinyin(text, { toneSandhi: true, nonZh: "consecutive" })
    .replace(/\s+([，。！？、；：,.!?;:])/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

export async function endConversation(id: string, durationSec: number, transport: "voice" | "text", keepalive = false) {
  await fetch(`/api/conversation/${id}/end`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ durationSec: Math.round(durationSec), transport }),
    keepalive,
  }).catch(() => {});
}
