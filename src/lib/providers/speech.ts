import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import OpenAI, { toFile } from "openai";
import { env, ttsProvider, azureConfigured, openaiConfigured, ProviderMissingError, ConsentError } from "./config";
import { get, run, now, sha, TTS_CACHE_DIR } from "../db";
import { recordUsage, PRICES, assertWithinLimits, withRetry, dedupe } from "../usage";
import { getProfile } from "../profile";

export type Lang = "zh" | "ko" | "en";

const AZURE_LOCALE: Record<Lang, string> = { zh: "zh-CN", ko: "ko-KR", en: "en-US" };
export const AZURE_VOICES: Record<Lang, string[]> = {
  zh: ["zh-CN-XiaoxiaoNeural", "zh-CN-YunxiNeural", "zh-CN-XiaoyiNeural", "zh-CN-YunjianNeural", "zh-CN-XiaochenNeural", "zh-CN-YunyangNeural"],
  ko: ["ko-KR-SunHiNeural", "ko-KR-InJoonNeural"],
  en: ["en-US-JennyNeural", "en-US-GuyNeural"],
};
export const OPENAI_VOICES = ["coral", "marin", "cedar", "sage", "ash", "alloy", "ballad", "verse", "shimmer", "echo"];

function openai() {
  return new OpenAI({ apiKey: env.openaiKey, baseURL: env.openaiBaseUrl });
}

export function ffmpeg(args: string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const p = spawn("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args]);
    let err = "";
    p.stderr.on("data", (d) => (err += d));
    p.on("error", (e) => reject(new Error("ffmpeg 실행 실패: " + e.message)));
    p.on("close", (c) => (c === 0 ? resolve() : reject(new Error("ffmpeg 오류: " + err.slice(-400)))));
  });
}

/** Resolve the voice for a language + speaker index on the active provider. */
export function pickVoice(lang: Lang, speaker = 0, override?: string): string {
  const prov = ttsProvider();
  const prefs = getProfile().prefs;
  if (prov === "azure") {
    if (override && override.includes("Neural")) return override;
    const pref = lang === "zh" ? prefs.zhVoice : lang === "ko" ? prefs.koVoice : AZURE_VOICES.en[0];
    if (speaker === 0) return pref;
    const others = AZURE_VOICES[lang].filter((v) => v !== pref);
    return others[(speaker - 1) % others.length];
  }
  if (override && OPENAI_VOICES.includes(override)) return override;
  return speaker % 2 === 0 ? (lang === "ko" ? "sage" : "coral") : lang === "ko" ? "ash" : "cedar";
}

function xmlEscape(s: string) {
  return s.replace(/[<>&'"]/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", "'": "&apos;", '"': "&quot;" })[c]!);
}

/**
 * Synthesize one utterance to a normalized 24 kHz mono WAV file, cached by (provider, voice, lang, rate, text).
 * Returns the cached file path and whether it was a cache hit (no API cost).
 */
export async function synthesize(text: string, lang: Lang, rate = 1, voice?: string): Promise<{ wav: string; hit: boolean }> {
  const prov = ttsProvider();
  if (!prov) throw new ProviderMissingError("음성 합성(TTS)", "AZURE_SPEECH_KEY + AZURE_SPEECH_REGION 또는 OPENAI_API_KEY");
  const v = voice || pickVoice(lang);
  const r = Math.round(rate * 100) / 100;
  const hash = sha([prov, v, lang, r, text].join("|"));
  const cached = get<{ path: string }>("SELECT path FROM tts_cache WHERE hash = ?", hash);
  if (cached && fs.existsSync(cached.path)) return { wav: cached.path, hit: true };

  return dedupe("tts:" + hash, async () => {
    assertWithinLimits("tts", text.length);
    const raw = path.join(TTS_CACHE_DIR, hash + ".mp3");
    const wav = path.join(TTS_CACHE_DIR, hash + ".wav");
    try {
      if (prov === "azure") {
        const pct = Math.round((r - 1) * 100);
        const ssml = `<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="${AZURE_LOCALE[lang]}"><voice name="${v}"><prosody rate="${pct >= 0 ? "+" : ""}${pct}%">${xmlEscape(text)}</prosody></voice></speak>`;
        const res = await withRetry(() =>
          fetch(`https://${env.azureRegion}.tts.${env.azureDomain}/cognitiveservices/v1`, {
            method: "POST",
            headers: {
              "Ocp-Apim-Subscription-Key": env.azureKey,
              "Content-Type": "application/ssml+xml",
              "X-Microsoft-OutputFormat": "audio-24khz-48kbitrate-mono-mp3",
              "User-Agent": "mandarin-lab",
            },
            body: ssml,
          }).then(async (x) => {
            if (!x.ok) throw Object.assign(new Error(`Azure TTS ${x.status}: ${(await x.text()).slice(0, 200)}`), { status: x.status });
            return x;
          })
        );
        fs.writeFileSync(raw, Buffer.from(await res.arrayBuffer()));
        await ffmpeg(["-i", raw, "-ar", "24000", "-ac", "1", "-c:a", "pcm_s16le", wav]);
        recordUsage({ provider: "azure", operation: "tts", units: text.length, unitType: "chars", cost: (text.length * PRICES.azure_tts_per_mchar) / 1e6 });
      } else {
        const instructions =
          lang === "zh"
            ? "用自然、清晰的中国大陆普通话朗读，语气亲切专业。不要添加任何内容。"
            : lang === "ko"
              ? "자연스럽고 또렷한 표준 한국어로 읽어 주세요. 내용을 추가하지 마세요."
              : "Read clearly in natural American English.";
        const res = await withRetry(() =>
          openai().audio.speech.create({ model: env.openaiTtsModel, voice: v, input: text, instructions, response_format: "mp3" })
        );
        fs.writeFileSync(raw, Buffer.from(await res.arrayBuffer()));
        // Apply speed locally (atempo keeps pitch) so slow/fast versions are consistent across providers.
        const filt = r !== 1 ? ["-filter:a", `atempo=${Math.min(2, Math.max(0.5, r))}`] : [];
        await ffmpeg(["-i", raw, ...filt, "-ar", "24000", "-ac", "1", "-c:a", "pcm_s16le", wav]);
        recordUsage({ provider: "openai", operation: "tts", units: text.length, unitType: "chars", cost: (text.length * PRICES.openai_tts_per_mchar) / 1e6 });
      }
    } catch (e) {
      recordUsage({ provider: prov, operation: "tts", units: 0, unitType: "chars", cost: 0, ok: false, error: String(e).slice(0, 300) });
      throw e;
    } finally {
      if (fs.existsSync(raw)) fs.unlinkSync(raw);
    }
    run(
      "INSERT OR REPLACE INTO tts_cache (hash, provider, voice, lang, rate, text, path, created_at) VALUES (?,?,?,?,?,?,?,?)",
      hash, prov, v, lang, r, text, wav, now()
    );
    return { wav, hit: false };
  });
}

export function wavDuration(file: string): number {
  const size = fs.statSync(file).size;
  return Math.max(0, (size - 44) / (24000 * 2));
}

export async function silenceWav(ms: number): Promise<string> {
  const file = path.join(TTS_CACHE_DIR, `silence-${ms}.wav`);
  if (!fs.existsSync(file))
    await ffmpeg(["-f", "lavfi", "-i", `anullsrc=r=24000:cl=mono`, "-t", String(ms / 1000), "-c:a", "pcm_s16le", file]);
  return file;
}

// ---------------- Speech-to-text (uploaded audio recordings) ----------------
export async function transcribe(buf: Buffer, filename: string): Promise<string> {
  if (!openaiConfigured()) throw new ProviderMissingError("음성 받아쓰기(STT)", "OPENAI_API_KEY");
  if (!getProfile().privacy.allowExternalSpeech)
    throw new ConsentError("외부 음성 전송 동의가 꺼져 있습니다. 설정 > 개인정보에서 허용해야 녹음 파일을 받아쓸 수 있습니다.");
  assertWithinLimits("any");
  const file = await toFile(buf, filename);
  const res = await withRetry(() => openai().audio.transcriptions.create({ model: env.transcribeModel, file, language: "zh" }));
  recordUsage({ provider: "openai", operation: "transcribe", units: buf.length, unitType: "bytes", cost: 0 });
  return res.text;
}

// ---------------- Pronunciation assessment (Azure, zh-CN) ----------------
export type PronResult = {
  provider: "azure";
  recognized: string;
  accuracy: number | null;
  fluency: number | null;
  completeness: number | null;
  prosody: number | null;
  pronScore: number | null;
  words: { word: string; accuracy: number | null; errorType: string; syllables: { syllable: string; accuracy: number | null }[] }[];
  raw: unknown;
};

export async function assessPronunciation(webm: Buffer, referenceText: string): Promise<PronResult> {
  if (!azureConfigured()) throw new ProviderMissingError("발음 평가", "AZURE_SPEECH_KEY + AZURE_SPEECH_REGION");
  if (!getProfile().privacy.allowExternalSpeech) throw new ConsentError("외부 음성 전송 동의가 꺼져 있습니다. 설정 > 개인정보에서 허용하세요.");
  assertWithinLimits("any");
  const tmpIn = path.join(TTS_CACHE_DIR, `rec-${Date.now()}.input`);
  const tmpOut = tmpIn + ".wav";
  fs.writeFileSync(tmpIn, webm);
  try {
    await ffmpeg(["-i", tmpIn, "-ar", "16000", "-ac", "1", "-c:a", "pcm_s16le", tmpOut]);
    const cfg = {
      ReferenceText: referenceText,
      GradingSystem: "HundredMark",
      Granularity: "Phoneme",
      Dimension: "Comprehensive",
      EnableMiscue: true,
      EnableProsodyAssessment: true,
    };
    const res = await fetch(
      `https://${env.azureRegion}.stt.${env.azureDomain}/speech/recognition/conversation/cognitiveservices/v1?language=zh-CN&format=detailed`,
      {
        method: "POST",
        headers: {
          "Ocp-Apim-Subscription-Key": env.azureKey,
          "Content-Type": "audio/wav; codecs=audio/pcm; samplerate=16000",
          "Pronunciation-Assessment": Buffer.from(JSON.stringify(cfg)).toString("base64"),
          Accept: "application/json",
        },
        body: fs.readFileSync(tmpOut),
      }
    );
    if (!res.ok) throw Object.assign(new Error(`Azure 발음 평가 오류 ${res.status}: ${(await res.text()).slice(0, 200)}`), { status: 502 });
    const json = (await res.json()) as Record<string, unknown>;
    const secs = wavDurationAt(tmpOut, 16000);
    recordUsage({ provider: "azure", operation: "pronunciation", units: secs, unitType: "seconds", cost: (secs / 3600) * PRICES.azure_pron_per_hour });
    return normalizeAzure(json);
  } finally {
    for (const f of [tmpIn, tmpOut]) if (fs.existsSync(f)) fs.unlinkSync(f);
  }
}
function wavDurationAt(file: string, sr: number) {
  return Math.max(0, (fs.statSync(file).size - 44) / (sr * 2));
}

type AzureWord = {
  Word: string;
  PronunciationAssessment?: { AccuracyScore?: number; ErrorType?: string };
  AccuracyScore?: number;
  ErrorType?: string;
  Syllables?: { Syllable: string; PronunciationAssessment?: { AccuracyScore?: number }; AccuracyScore?: number }[];
};
export function normalizeAzure(json: Record<string, unknown>): PronResult {
  if (json.RecognitionStatus && json.RecognitionStatus !== "Success")
    throw Object.assign(new Error(`음성을 인식하지 못했습니다 (${json.RecognitionStatus}). 조용한 곳에서 다시 녹음해 보세요.`), { status: 422 });
  const best = ((json.NBest as unknown[]) || [])[0] as Record<string, unknown> | undefined;
  if (!best) throw Object.assign(new Error("발음 평가 결과가 비어 있습니다."), { status: 422 });
  const pa = (best.PronunciationAssessment as Record<string, number>) || (best as Record<string, number>);
  const n = (v: unknown) => (typeof v === "number" ? v : null);
  return {
    provider: "azure",
    recognized: String(best.Display ?? best.Lexical ?? ""),
    accuracy: n(pa.AccuracyScore),
    fluency: n(pa.FluencyScore),
    completeness: n(pa.CompletenessScore),
    prosody: n(pa.ProsodyScore),
    pronScore: n(pa.PronScore),
    words: ((best.Words as AzureWord[]) || []).map((w) => ({
      word: w.Word,
      accuracy: n(w.PronunciationAssessment?.AccuracyScore ?? w.AccuracyScore),
      errorType: w.PronunciationAssessment?.ErrorType ?? w.ErrorType ?? "None",
      syllables: (w.Syllables || []).map((s) => ({ syllable: s.Syllable, accuracy: n(s.PronunciationAssessment?.AccuracyScore ?? s.AccuracyScore) })),
    })),
    raw: json,
  };
}
