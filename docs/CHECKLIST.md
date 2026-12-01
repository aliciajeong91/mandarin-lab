# Development checklist

Legend: ✅ implemented **and verified here** · 🟡 implemented, **not verifiable here** (needs API key / real device) · ⬜ not done

Verification environment: Linux container, no API keys, headless Chromium (desktop 1280px + iPhone 13 emulation), `tests/e2e-api.mjs` (20/20 pass), `npm test` (5/5 pass), `next build` passes, data survives server restart.

## Phase 1 — Functional foundation
- ✅ Responsive shell: collapsible desktop sidebar, mobile bottom nav + full menu sheet, 12 sections
- ✅ Persistence (SQLite + migrations), survives restart (Workflow E, API level)
- ✅ Optional passcode protection (`APP_PASSCODE`) — 🟡 login flow not clicked through
- ✅ Upload: text paste, TXT; PDF/DOCX/PPTX local parsers (🟡 not exercised with real files in this run)
- 🟡 Image OCR (Claude Vision) · audio transcription (OpenAI) — need keys + consent
- ✅ Content-hash duplicate prevention for materials; UNIQUE vocab per hanzi with merge-on-approve
- ✅ Basic analysis without AI (segmentation + context-aware pinyin + source sentences)
- 🟡 AI analysis (vocab, phrases, grammar, dialogues, listening, speaking, roleplays, quizzes) — returns clear error without key
- ✅ Preview / edit / approve / delete generated items; 🟡 per-kind regenerate (AI)
- ✅ Source vs AI-generated distinction (server checks if text appears in the material)
- ✅ Vocabulary DB: search, filters, edit, merge, collections, bulk actions, CSV export
- ✅ Grammar library CRUD; 🟡 AI exercises
- ✅ Smart Review with FSRS (ts-fsrs), Again/Hard/Good/Easy, interval previews, 6 formats, weak priority, time-limited sessions
- ✅ Dashboard with time-based plan computed from real data only

## Phase 2 — Audio learning
- ✅ Sentence playback: server TTS when configured, browser voice fallback
- ✅ Listening Lab: sentence, dialogue, dictation, comprehension, cloze, keywords, shadowing, adaptive speed suggestion
- ✅ Audio Studio script builder (7 formats incl. custom block sequences, templates) + editable script + browser preview
- 🟡 MP3 rendering (TTS → ffmpeg, one file + cue points, per-utterance cache) — needs Azure or OpenAI key
- ✅ Driving Mode UI, presets, auto playlist from review priorities, resume position, cue-based prev/next (tested with a test MP3)
- 🟡 Lock-screen / Bluetooth / background playback (Media Session) — needs a real iPhone
- 🟡 Offline playback via service worker cache — needs HTTPS deployment to test

## Phase 3 — Real-time voice
- 🟡 OpenAI Realtime over WebRTC: ephemeral key, continuous mic, semantic VAD turn-taking, barge-in, live transcripts, mute, end — **needs OPENAI_API_KEY + microphone; not tested**
- ✅ Text-mode conversation fallback UI (🟡 replies need an LLM key)
- ✅ Material-grounded instructions, weak expressions injected, scenarios (14 built-in + custom)
- 🟡 Feedback report generation (AI); ✅ report UI, save corrections (single/bulk), struggled → weak vocab, recurring-mistake detection, convert to flashcards/listening/speaking/follow-up/quiz/driving

## Phase 4 — Pronunciation
- ✅ Recording, playback, A/B compare, shadowing, measured pitch contours (YIN; verified on a synthetic tone)
- 🟡 Azure Pronunciation Assessment (accuracy/fluency/completeness/prosody, word & syllable) — shows "사용 불가" without key; never fabricates scores

## Phase 5 — Personalization & production
- ✅ Learner profile, preferences, privacy consent (default off), sensitive-material flag
- ✅ Analytics & Korean weekly summary from real data; skills comparison shows "측정 데이터 없음" when unmeasured
- ✅ Usage/cost tracking, budget/daily limits, rate limiting, dedupe, retries
- ✅ PWA manifest + icons + service worker
- 🟡 English UI: navigation only (page content remains Korean)
- ⬜ Cloud DB / multi-user auth (Supabase migration path documented)
- ⬜ Regional testing from Mainland China
- ⬜ Deployment (requires the user's hosting account)

## Next steps for the user
1. Add keys to `.env.local` (Anthropic, OpenAI, Azure Speech) and enable consent in Settings.
2. Run Workflow B (voice conversation) and C (MP3 + offline) on a real iPhone over HTTPS; report issues.
3. Choose hosting (persistent disk) and test latency from Shanghai.
