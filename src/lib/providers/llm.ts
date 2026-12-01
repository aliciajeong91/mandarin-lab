import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import OpenAI from "openai";
import { z } from "zod";
import { env, llmConfigured, ProviderMissingError, ConsentError } from "./config";
import { assertWithinLimits, recordUsage, PRICES, withRetry, rateLimit } from "../usage";
import { getProfile } from "../profile";

export type LlmImage = { mediaType: "image/png" | "image/jpeg" | "image/webp" | "image/gif"; base64: string };

let anthropic: Anthropic | null = null;
function claude() {
  if (!anthropic) anthropic = new Anthropic({ apiKey: env.anthropicKey, baseURL: env.anthropicBaseUrl, maxRetries: 2 });
  return anthropic;
}

export function requireLlm(opts: { requireConsent?: boolean } = { requireConsent: true }) {
  if (!llmConfigured())
    throw new ProviderMissingError(
      "AI 언어 모델",
      env.llmProvider === "anthropic" ? "ANTHROPIC_API_KEY" : "OPENAI_COMPAT_BASE_URL / OPENAI_COMPAT_API_KEY"
    );
  if (opts.requireConsent && !getProfile().privacy.allowExternalAI)
    throw new ConsentError("외부 AI 전송 동의가 꺼져 있습니다. 설정 > 개인정보에서 'AI 분석에 텍스트 전송 허용'을 켜야 합니다.");
}

/**
 * Structured JSON generation. Validates against the zod schema; never returns unvalidated content.
 */
export async function generateJSON<S extends z.ZodType>(o: {
  operation: string;
  system: string;
  prompt: string;
  schema: S;
  images?: LlmImage[];
  maxTokens?: number;
  effort?: "low" | "medium" | "high";
}): Promise<z.infer<S>> {
  requireLlm();
  assertWithinLimits("llm");
  rateLimit("llm", 20);

  if (env.llmProvider === "openai_compatible") return compatJSON(o);

  const content: Anthropic.Beta.BetaContentBlockParam[] = [
    ...(o.images || []).map(
      (im) => ({ type: "image", source: { type: "base64", media_type: im.mediaType, data: im.base64 } }) as const
    ),
    { type: "text", text: o.prompt },
  ];
  try {
    const stream = claude().beta.messages.stream({
      model: env.anthropicModel,
      max_tokens: o.maxTokens ?? 32000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      system: [{ type: "text", text: o.system, cache_control: { type: "ephemeral" } }],
      messages: [{ role: "user", content }],
      thinking: { type: "adaptive" },
      output_config: { effort: o.effort ?? "medium", format: betaZodOutputFormat(o.schema) },
    } as Parameters<Anthropic["beta"]["messages"]["stream"]>[0]);
    const msg = await stream.finalMessage();
    const u = msg.usage;
    recordUsage({
      provider: "anthropic",
      operation: o.operation,
      units: u.input_tokens + u.output_tokens,
      unitType: "tokens",
      cost:
        ((u.input_tokens + (u.cache_creation_input_tokens ?? 0)) * PRICES.claude_input_per_mtok +
          u.output_tokens * PRICES.claude_output_per_mtok) /
        1e6,
    });
    if (msg.stop_reason === "refusal") throw Object.assign(new Error("AI가 이 요청을 처리하지 않았습니다(refusal)."), { status: 422 });
    if (msg.stop_reason === "max_tokens") throw Object.assign(new Error("AI 응답이 너무 길어 잘렸습니다. 자료를 나눠서 시도하세요."), { status: 422 });
    const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("");
    return o.schema.parse(JSON.parse(text));
  } catch (e) {
    recordUsage({ provider: "anthropic", operation: o.operation, units: 0, unitType: "tokens", cost: 0, ok: false, error: String(e).slice(0, 300) });
    throw friendly(e);
  }
}

async function compatJSON<S extends z.ZodType>(o: { operation: string; system: string; prompt: string; schema: S; maxTokens?: number }) {
  const client = new OpenAI({ apiKey: env.compatKey, baseURL: env.compatBaseUrl });
  const schemaText = JSON.stringify(z.toJSONSchema(o.schema));
  const res = await withRetry(() =>
    client.chat.completions.create({
      model: env.compatModel,
      response_format: { type: "json_object" },
      max_tokens: Math.min(o.maxTokens ?? 8000, 8000),
      messages: [
        { role: "system", content: `${o.system}\n\nReturn ONLY a JSON object matching this JSON Schema:\n${schemaText}` },
        { role: "user", content: o.prompt },
      ],
    })
  );
  const usage = res.usage;
  recordUsage({ provider: "openai_compatible", operation: o.operation, units: usage?.total_tokens ?? 0, unitType: "tokens", cost: 0 });
  return o.schema.parse(JSON.parse(res.choices[0]?.message?.content || "{}"));
}

function friendly(e: unknown): Error {
  if (e instanceof Anthropic.AuthenticationError) return Object.assign(new Error("Anthropic API 키가 유효하지 않습니다."), { status: 401 });
  if (e instanceof Anthropic.RateLimitError) return Object.assign(new Error("AI 요청 한도에 걸렸습니다. 잠시 후 다시 시도하세요."), { status: 429 });
  if (e instanceof Anthropic.APIConnectionError)
    return Object.assign(new Error("AI 서버에 연결할 수 없습니다. 네트워크(중국 본토에서는 VPN/대체 제공자)를 확인하세요."), { status: 503 });
  if (e instanceof z.ZodError) return Object.assign(new Error("AI 응답 형식이 올바르지 않습니다. 다시 시도하세요."), { status: 502 });
  return e instanceof Error ? e : new Error(String(e));
}

/** Shared system prompt fragment: learner profile so the user never has to re-explain. */
export function learnerContext(): string {
  const p = getProfile();
  return [
    `Learner profile: ${p.background}`,
    `Proficiency: ${p.proficiency}. Goals: ${p.goals.join("; ")}. Domains: ${p.professionalDomains.join(", ")}.`,
    "Language rules: Simplified Chinese, natural Mainland Mandarin (Shanghai workplace). Pinyin with tone marks, using context-correct readings for polyphonic characters and 一/不 tone sandhi; keep dictionary tones for 3rd-tone sandhi and neutral tones as spoken (e.g. 我们 wǒmen).",
    "Explanations in Korean. Prefer natural spoken expressions over stiff textbook ones; when a simpler natural alternative exists, prefer it. Distinguish registers: formal written, natural spoken, professional business, casual.",
  ].join("\n");
}
