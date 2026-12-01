/**
 * Provider configuration. Every external service is optional and replaceable;
 * keys are read only on the server (never NEXT_PUBLIC_*).
 */
export const env = {
  llmProvider: (process.env.LLM_PROVIDER || "anthropic") as "anthropic" | "openai_compatible",
  anthropicKey: process.env.ANTHROPIC_API_KEY || "",
  // Deliberately NOT reading ANTHROPIC_BASE_URL so tooling env vars can't silently reroute traffic.
  anthropicBaseUrl: process.env.MANDARIN_ANTHROPIC_BASE_URL || "https://api.anthropic.com",
  anthropicModel: process.env.ANTHROPIC_MODEL || "claude-opus-5-5",
  compatBaseUrl: process.env.OPENAI_COMPAT_BASE_URL || "", // e.g. https://dashscope.aliyuncs.com/compatible-mode/v1
  compatKey: process.env.OPENAI_COMPAT_API_KEY || "",
  compatModel: process.env.OPENAI_COMPAT_MODEL || "qwen-plus",
  openaiKey: process.env.OPENAI_API_KEY || "",
  openaiBaseUrl: process.env.OPENAI_BASE_URL || "https://api.openai.com/v1",
  realtimeModel: process.env.REALTIME_MODEL || "gpt-realtime",
  transcribeModel: process.env.TRANSCRIBE_MODEL || "gpt-4o-transcribe",
  openaiTtsModel: process.env.OPENAI_TTS_MODEL || "gpt-4o-mini-tts",
  azureKey: process.env.AZURE_SPEECH_KEY || "",
  azureRegion: process.env.AZURE_SPEECH_REGION || "",
  // speech.microsoft.com (global) or speech.azure.cn (Azure China / 21Vianet)
  azureDomain: process.env.AZURE_SPEECH_DOMAIN || "speech.microsoft.com",
  ttsProvider: (process.env.TTS_PROVIDER || "auto") as "auto" | "azure" | "openai",
};

export function llmConfigured() {
  return env.llmProvider === "anthropic" ? !!env.anthropicKey : !!(env.compatBaseUrl && env.compatKey);
}
export const azureConfigured = () => !!(env.azureKey && env.azureRegion);
export const openaiConfigured = () => !!env.openaiKey;

export function ttsProvider(): "azure" | "openai" | null {
  if (env.ttsProvider === "azure") return azureConfigured() ? "azure" : null;
  if (env.ttsProvider === "openai") return openaiConfigured() ? "openai" : null;
  if (azureConfigured()) return "azure";
  if (openaiConfigured()) return "openai";
  return null;
}

export type ProviderStatus = {
  llm: { ok: boolean; name: string };
  realtime: { ok: boolean; name: string };
  tts: { ok: boolean; name: string };
  transcription: { ok: boolean; name: string };
  pronunciation: { ok: boolean; name: string };
  ocr: { ok: boolean; name: string };
};

export function providerStatus(): ProviderStatus {
  const llmName = env.llmProvider === "anthropic" ? `Claude (${env.anthropicModel})` : `OpenAI 호환 (${env.compatModel})`;
  const tts = ttsProvider();
  return {
    llm: { ok: llmConfigured(), name: llmName },
    realtime: { ok: openaiConfigured(), name: `OpenAI Realtime (${env.realtimeModel})` },
    tts: { ok: !!tts, name: tts === "azure" ? "Azure Neural TTS" : tts === "openai" ? `OpenAI TTS (${env.openaiTtsModel})` : "미설정" },
    transcription: { ok: openaiConfigured(), name: `OpenAI (${env.transcribeModel})` },
    pronunciation: { ok: azureConfigured(), name: "Azure Pronunciation Assessment (zh-CN)" },
    ocr: { ok: llmConfigured() && env.llmProvider === "anthropic", name: "Claude Vision" },
  };
}

export class ProviderMissingError extends Error {
  status = 503;
  constructor(what: string, envVars: string) {
    super(`${what}이(가) 설정되지 않았습니다. 서버의 .env.local에 ${envVars}를 추가한 뒤 다시 시작하세요. (설정 > 연결 상태 참고)`);
  }
}
export class ConsentError extends Error {
  status = 403;
}
