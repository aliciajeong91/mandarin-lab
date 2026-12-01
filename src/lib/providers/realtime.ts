import { env, openaiConfigured, ProviderMissingError } from "./config";
import { assertWithinLimits } from "../usage";

/**
 * Real-time voice via OpenAI Realtime API over WebRTC.
 * The server mints a short-lived client secret (the real API key never reaches the browser);
 * the browser then exchanges SDP directly with POST {base}/realtime/calls.
 * Server-side semantic VAD handles automatic turn-taking and barge-in (interrupting the AI).
 */
export async function createRealtimeSecret(o: { instructions: string; voice: string; speed: number }) {
  if (!openaiConfigured()) throw new ProviderMissingError("실시간 음성 대화", "OPENAI_API_KEY");
  assertWithinLimits("any");
  const body = {
    expires_after: { anchor: "created_at", seconds: 600 },
    session: {
      type: "realtime",
      model: env.realtimeModel,
      instructions: o.instructions,
      output_modalities: ["audio"],
      audio: {
        input: {
          noise_reduction: { type: "near_field" },
          transcription: { model: "gpt-4o-mini-transcribe", language: "zh" },
          turn_detection: { type: "semantic_vad", eagerness: "low", create_response: true, interrupt_response: true },
        },
        output: { voice: o.voice || "marin", speed: Math.min(1.5, Math.max(0.25, o.speed || 1)) },
      },
    },
  };
  const res = await fetch(`${env.openaiBaseUrl}/realtime/client_secrets`, {
    method: "POST",
    headers: { Authorization: `Bearer ${env.openaiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    const t = await res.text();
    throw Object.assign(new Error(`실시간 음성 세션 생성 실패 (${res.status}): ${t.slice(0, 300)}`), { status: res.status === 401 ? 401 : 502 });
  }
  const j = (await res.json()) as { value: string; expires_at: number };
  return { clientSecret: j.value, expiresAt: j.expires_at, callsUrl: `${env.openaiBaseUrl}/realtime/calls`, model: env.realtimeModel };
}

export const REALTIME_VOICES = ["marin", "cedar", "coral", "sage", "ash", "alloy", "ballad", "verse", "shimmer", "echo"];
