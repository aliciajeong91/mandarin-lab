import { get, run, newId, now, USER_ID } from "./db";
import { getProfile } from "./profile";

/**
 * API usage + cost tracking. Prices are list-price ESTIMATES (USD) used only for budgeting;
 * verify against each provider's pricing page. Edit here if prices change.
 */
export const PRICES = {
  claude_input_per_mtok: 4, // claude-opus-5-5
  claude_output_per_mtok: 20,
  openai_tts_per_mchar: 15, // gpt-4o-mini-tts (approx.)
  azure_tts_per_mchar: 16, // Azure neural TTS standard
  openai_transcribe_per_min: 0.006,
  realtime_per_min: 0.3, // gpt-realtime, rough blended estimate per conversation minute
  azure_pron_per_hour: 1.32, // Azure STT + pronunciation assessment (approx.)
};

export class UsageLimitError extends Error {
  status = 429;
}

export function recordUsage(o: {
  provider: string;
  operation: string;
  units: number;
  unitType: string;
  cost: number;
  ok?: boolean;
  error?: string;
}) {
  run(
    `INSERT INTO api_usage (id, user_id, provider, operation, units, unit_type, est_cost_usd, ok, error, created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?)`,
    newId(),
    USER_ID,
    o.provider,
    o.operation,
    o.units,
    o.unitType,
    o.cost,
    o.ok === false ? 0 : 1,
    o.error ?? null,
    now()
  );
}

function startOfDay() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString();
}
function startOfMonth() {
  const d = new Date();
  return new Date(d.getFullYear(), d.getMonth(), 1).toISOString();
}

export function usageSummary() {
  const month = get<{ c: number }>(
    "SELECT COALESCE(SUM(est_cost_usd),0) c FROM api_usage WHERE user_id=? AND created_at>=?",
    USER_ID,
    startOfMonth()
  )!.c;
  const llmToday = get<{ n: number }>(
    "SELECT COUNT(*) n FROM api_usage WHERE user_id=? AND unit_type='tokens' AND created_at>=?",
    USER_ID,
    startOfDay()
  )!.n;
  const ttsToday = get<{ n: number }>(
    "SELECT COALESCE(SUM(units),0) n FROM api_usage WHERE user_id=? AND unit_type='chars' AND created_at>=?",
    USER_ID,
    startOfDay()
  )!.n;
  return { monthCostUsd: month, llmCallsToday: llmToday, ttsCharsToday: ttsToday };
}

export function assertWithinLimits(kind: "llm" | "tts" | "any", extraChars = 0) {
  const p = getProfile().limits;
  const u = usageSummary();
  if (u.monthCostUsd >= p.monthlyBudgetUsd)
    throw new UsageLimitError(`이번 달 예상 비용 한도($${p.monthlyBudgetUsd})에 도달했습니다. 설정에서 한도를 조정할 수 있습니다.`);
  if (kind === "llm" && u.llmCallsToday >= p.dailyLlmCalls)
    throw new UsageLimitError(`오늘 AI 호출 한도(${p.dailyLlmCalls}회)에 도달했습니다.`);
  if (kind === "tts" && u.ttsCharsToday + extraChars > p.dailyTtsChars)
    throw new UsageLimitError(`오늘 음성 생성 한도(${p.dailyTtsChars.toLocaleString()}자)를 초과합니다.`);
}

// Simple in-process rate limiting + duplicate-request suppression.
const inflight = new Map<string, Promise<unknown>>();
export function dedupe<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const existing = inflight.get(key);
  if (existing) return existing as Promise<T>;
  const p = fn().finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

const hits = new Map<string, number[]>();
export function rateLimit(bucket: string, maxPerMinute: number) {
  const t = Date.now();
  const arr = (hits.get(bucket) || []).filter((x) => t - x < 60_000);
  if (arr.length >= maxPerMinute) throw new UsageLimitError("요청이 너무 많습니다. 잠시 후 다시 시도하세요.");
  arr.push(t);
  hits.set(bucket, arr);
}

export async function withRetry<T>(fn: () => Promise<T>, tries = 3): Promise<T> {
  let last: unknown;
  for (let i = 0; i < tries; i++) {
    try {
      return await fn();
    } catch (e) {
      last = e;
      const status = (e as { status?: number }).status;
      if (status && status < 500 && status !== 429 && status !== 408) throw e;
      await new Promise((r) => setTimeout(r, 500 * 2 ** i));
    }
  }
  throw last;
}
