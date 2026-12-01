# Mandarin Lab — Architecture

## 1. Environment evaluation (what was available when this was built)

| Item | Finding | Decision |
|---|---|---|
| Runtime | Node 22, ffmpeg, Chromium/Playwright, no API keys, no DB service | Local-first app that runs fully without keys; every external provider is optional and clearly marked "미설정" |
| Database | No Postgres/Supabase account available (creating one needs the user) | Built-in `node:sqlite` (no native build). Schema in `db/migrations/*.sql` is written to be portable to PostgreSQL; every row has `user_id` for RLS later |
| Network | Provider docs domains blocked from this sandbox | Realtime/TTS request shapes taken from the installed OpenAI SDK type definitions (v7.66); Claude usage from the Anthropic SDK skill docs; Azure Speech REST from its documented endpoints. **Live calls could not be tested here.** |

## 2. Stack

- **Next.js 16 (App Router) + React 19 + TypeScript + Tailwind CSS 4** — one deployable app; API in route handlers (`src/app/api/**`).
- **SQLite (`node:sqlite`)** at `data/mandarin-lab.db`, WAL mode, migrations run automatically on first request.
- **Files** in `data/files` (uploads), `data/audio` (rendered MP3), `data/tts-cache` (per-utterance WAV cache).
- **Local Chinese processing** (no API): `pinyin-pro` (context-aware polyphones, 一/不 sandhi), `Intl.Segmenter` (word segmentation), `ts-fsrs` (FSRS spaced repetition).
- **Document parsing**: `unpdf` (PDF), `mammoth` (DOCX), `jszip` XML (PPTX), UTF-8/GBK text. Images → Claude Vision OCR; audio → OpenAI transcription (both require consent).
- **Audio composition**: provider TTS → normalized 24 kHz mono WAV (cached by hash of provider/voice/lang/rate/text) → ffmpeg concat → one MP3 per playlist with cue points.

## 3. Provider modules (replaceable independently)

| Capability | Module | Default provider | Alternatives / China |
|---|---|---|---|
| Text AI (analysis, reports, OCR, scripts) | `src/lib/providers/llm.ts` | Claude (`claude-opus-5-5`, structured JSON output validated with zod, server-side refusal fallback) | `LLM_PROVIDER=openai_compatible` → Alibaba DashScope (Qwen) / any OpenAI-compatible endpoint reachable in Mainland China |
| Real-time voice | `src/lib/providers/realtime.ts` + `src/app/conversation/_live.tsx` | OpenAI Realtime over WebRTC with semantic VAD + barge-in; server mints 10-minute client secrets | Text-mode conversation fallback (any LLM). Mainland options to evaluate: Alibaba Qwen-Omni realtime, Volcengine Doubao realtime |
| TTS | `src/lib/providers/speech.ts` | Azure Neural (zh-CN Xiaoxiao/Yunxi…, ko-KR SunHi/InJoon) | OpenAI TTS; Azure China (`AZURE_SPEECH_DOMAIN=speech.azure.cn`); browser Web Speech for previews |
| Pronunciation assessment | `speech.ts#assessPronunciation` | Azure Pronunciation Assessment zh-CN (accuracy/fluency/completeness/prosody, word + syllable scores) | Azure China endpoint; iFlytek (not implemented) |
| STT for uploaded recordings | `speech.ts#transcribe` | OpenAI `gpt-4o-transcribe` | — |

## 4. Regional accessibility (Korea vs Mainland China)

- Anthropic and OpenAI APIs are **not accessible from Mainland China** without a VPN; Google Fonts is also blocked, so the app uses only system fonts (PingFang SC on Apple devices).
- Server location matters more than the client: if the app is hosted outside China (e.g. Vercel/Fly in Seoul/Tokyo), the phone in Shanghai only needs to reach *your* server — but many foreign hosts are slow or blocked from China. Options: (a) host in Hong Kong/Singapore and test latency from Shanghai; (b) inside China, run with `LLM_PROVIDER=openai_compatible` (Qwen) + Azure China speech, hosted on Alibaba Cloud (requires ICP filing for a public domain).
- Real-time voice is the most latency-sensitive: WebRTC goes **directly from the browser to OpenAI**, so it will not work in Mainland China without a VPN. This must be tested on-site before relying on it.
- Driving Mode works offline once an MP3 is saved (service worker cache), which removes network dependence in the car.

## 5. Data model (see `db/migrations/001_init.sql`)

users, learner_profiles (JSON prefs/privacy/limits), materials, material_items (generated content with `origin` = source|ai and `status` = draft|approved), vocab (+ vocab_sources, UNIQUE(user, hanzi) for dedupe, separate recognition/listening/speaking skill levels), grammar, collections, scenarios, conversations, conversation_messages, corrections (`is_error` vs style, `pattern_key` for recurring-mistake detection), pronunciation_attempts (real provider results only), review_items (FSRS state) + review_logs, audio_scripts, audio_files (cues), tts_cache, playlists (resume position), driving_presets (also audio templates), activities (the only source of time statistics), api_usage (cost tracking).

## 6. Cross-module loop

```
Material ──analyze──▶ material_items (draft) ──approve──▶ vocab / grammar ──▶ review_items (FSRS)
   │                                                            ▲                 │
   └─▶ conversation context ─▶ realtime voice ─▶ transcript ─▶ report ─▶ corrections ─┤ (saved → weak priority)
                                                                                    ▼
             weakItems() ──▶ next conversation instructions · driving playlists · listening · speaking
```

- Ratings of *Again* raise `priority`; weak items are injected into future conversation instructions and the default driving playlist.
- Mastery levels and per-skill levels are derived only from review results.

## 7. Security, privacy, cost

- Keys only in server env; realtime uses ephemeral client secrets. Optional `APP_PASSCODE` gate (cookie) via `src/proxy.ts`.
- `privacy.allowExternalAI` / `allowExternalSpeech` default **off**; materials flagged *민감* are never sent to any external AI (blocked in analysis and excluded from conversation context).
- Usage tracking in `api_usage`, monthly budget / daily call / daily TTS-character limits, in-process rate limiting, duplicate-request suppression (`dedupe`), retries with backoff for 429/5xx, per-utterance TTS cache.

## 8. Migration path to multi-device cloud

1. Create a Supabase project, run the SQL (types mostly portable; replace `TEXT` timestamps with `timestamptz` if desired) and enable RLS `user_id = auth.uid()`.
2. Replace `src/lib/db.ts` helpers with a Postgres client (the repository functions use only `all/get/run/tx`).
3. Move `data/files` and `data/audio` to Supabase Storage / S3 with signed URLs.
4. Replace `src/proxy.ts` passcode with Supabase Auth.
Until then, run it on one always-on machine/server and open it from Mac and iPhone (data is then shared across devices).
