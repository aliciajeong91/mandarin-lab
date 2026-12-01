-- Mandarin Lab schema (SQLite dialect, written to be portable to PostgreSQL).
-- All user-owned rows carry user_id so the same schema works multi-user (Supabase RLS) later.

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

-- Persistent learner profile + preferences (JSON blob, edited in Settings).
CREATE TABLE IF NOT EXISTS learner_profiles (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  data TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS materials (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  category TEXT NOT NULL,
  topic TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  difficulty TEXT,
  status TEXT NOT NULL DEFAULT 'new',          -- new | analyzing | analyzed | learning | done | error
  lesson_date TEXT,
  source_type TEXT NOT NULL,                   -- text | pdf | docx | pptx | txt | image | audio
  filename TEXT,
  file_path TEXT,
  content_hash TEXT,
  text TEXT NOT NULL DEFAULT '',
  extraction_note TEXT,
  analysis_mode TEXT,                          -- ai | basic
  analysis_summary TEXT,
  sensitive INTEGER NOT NULL DEFAULT 0,        -- 1 = never send to external AI
  created_at TEXT NOT NULL,
  analyzed_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_materials_user ON materials(user_id, created_at);

-- Generated learning content derived from a material (phrases, dialogues, exercises, ...).
CREATE TABLE IF NOT EXISTS material_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  material_id TEXT NOT NULL REFERENCES materials(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,       -- phrase | grammar | expression | term | sentence | dialogue | listening | speaking | roleplay | quiz | audio_script
  data TEXT NOT NULL,       -- JSON
  origin TEXT NOT NULL,     -- source (taken verbatim from material) | ai (AI-generated example)
  status TEXT NOT NULL DEFAULT 'draft', -- draft | approved
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_items_material ON material_items(material_id, kind);

CREATE TABLE IF NOT EXISTS vocab (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  hanzi TEXT NOT NULL,
  pinyin TEXT NOT NULL DEFAULT '',
  ko TEXT NOT NULL DEFAULT '',
  en TEXT NOT NULL DEFAULT '',
  pos TEXT,
  example TEXT,
  example_pinyin TEXT,
  example_ko TEXT,
  topic TEXT,
  category TEXT,
  tags TEXT NOT NULL DEFAULT '[]',
  hsk TEXT,
  register TEXT,            -- spoken | business | formal | casual
  notes TEXT,
  origin TEXT NOT NULL DEFAULT 'manual', -- manual | source | ai | conversation
  mastery TEXT NOT NULL DEFAULT 'new',   -- new | learning | familiar | confident | mastered
  skill_recognition INTEGER NOT NULL DEFAULT 0, -- 0-4 derived from review history
  skill_listening INTEGER NOT NULL DEFAULT 0,
  skill_speaking INTEGER NOT NULL DEFAULT 0,
  weak INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(user_id, hanzi)
);

CREATE TABLE IF NOT EXISTS vocab_sources (
  vocab_id TEXT NOT NULL REFERENCES vocab(id) ON DELETE CASCADE,
  source_type TEXT NOT NULL,  -- material | conversation
  source_id TEXT NOT NULL,
  PRIMARY KEY (vocab_id, source_type, source_id)
);

CREATE TABLE IF NOT EXISTS grammar (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  pattern TEXT NOT NULL,
  explanation_ko TEXT NOT NULL DEFAULT '',
  examples TEXT NOT NULL DEFAULT '[]',   -- [{zh, pinyin, ko}]
  common_mistakes TEXT,
  similar TEXT,
  professional_usage TEXT,
  variants TEXT,                         -- formal / informal variations
  source_material_id TEXT,
  origin TEXT NOT NULL DEFAULT 'manual',
  notes TEXT,
  weak INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE(user_id, pattern)
);

CREATE TABLE IF NOT EXISTS collections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE(user_id, name)
);
CREATE TABLE IF NOT EXISTS collection_items (
  collection_id TEXT NOT NULL REFERENCES collections(id) ON DELETE CASCADE,
  vocab_id TEXT NOT NULL REFERENCES vocab(id) ON DELETE CASCADE,
  PRIMARY KEY (collection_id, vocab_id)
);

CREATE TABLE IF NOT EXISTS scenarios (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  user_role TEXT NOT NULL,
  ai_role TEXT NOT NULL,
  objective TEXT NOT NULL,
  background TEXT,
  material_ids TEXT NOT NULL DEFAULT '[]',
  target_vocab TEXT NOT NULL DEFAULT '[]',
  difficulty TEXT,
  duration_min INTEGER,
  builtin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  mode TEXT NOT NULL,              -- guided | free | roleplay
  scenario_id TEXT,
  material_ids TEXT NOT NULL DEFAULT '[]',
  settings TEXT NOT NULL DEFAULT '{}',
  provider TEXT,
  status TEXT NOT NULL DEFAULT 'active', -- active | ended | reported
  started_at TEXT NOT NULL,
  ended_at TEXT,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  report TEXT                      -- JSON learning report
);

CREATE TABLE IF NOT EXISTS conversation_messages (
  id TEXT PRIMARY KEY,
  conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL,              -- user | assistant
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_msgs_conv ON conversation_messages(conversation_id, created_at);

CREATE TABLE IF NOT EXISTS corrections (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  conversation_id TEXT REFERENCES conversations(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,              -- grammar | word_order | vocabulary | unnatural | style | recall
  is_error INTEGER NOT NULL DEFAULT 1, -- 1 = real error, 0 = stylistic suggestion
  original TEXT NOT NULL,
  corrected TEXT NOT NULL,
  natural TEXT,
  pinyin TEXT,
  ko TEXT,
  explanation_ko TEXT,
  rule TEXT,
  example TEXT,
  pattern_key TEXT,               -- normalized key for detecting recurring mistakes
  saved INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_corr_pattern ON corrections(user_id, pattern_key);

CREATE TABLE IF NOT EXISTS pronunciation_attempts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  text TEXT NOT NULL,
  provider TEXT,                   -- azure | none
  result TEXT,                     -- raw provider JSON (only real results)
  accuracy REAL, fluency REAL, completeness REAL, pron_score REAL,
  created_at TEXT NOT NULL
);

-- Spaced repetition (FSRS) state per reviewable item.
CREATE TABLE IF NOT EXISTS review_items (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  item_type TEXT NOT NULL,         -- vocab | grammar | correction
  ref_id TEXT NOT NULL,
  source TEXT NOT NULL,            -- material | manual | conversation | quiz | listening | pronunciation | recall
  due TEXT NOT NULL,
  stability REAL NOT NULL DEFAULT 0,
  difficulty REAL NOT NULL DEFAULT 0,
  elapsed_days REAL NOT NULL DEFAULT 0,
  scheduled_days REAL NOT NULL DEFAULT 0,
  learning_steps INTEGER NOT NULL DEFAULT 0,
  reps INTEGER NOT NULL DEFAULT 0,
  lapses INTEGER NOT NULL DEFAULT 0,
  state INTEGER NOT NULL DEFAULT 0,
  last_review TEXT,
  priority INTEGER NOT NULL DEFAULT 0, -- boosted for weak expressions
  suspended INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  UNIQUE(user_id, item_type, ref_id)
);
CREATE INDEX IF NOT EXISTS idx_review_due ON review_items(user_id, suspended, due);

CREATE TABLE IF NOT EXISTS review_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  review_item_id TEXT NOT NULL REFERENCES review_items(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL,         -- 1 Again 2 Hard 3 Good 4 Easy
  format TEXT NOT NULL,            -- zh_ko | ko_zh | audio_meaning | meaning_speak | cloze | listening_recall
  duration_ms INTEGER,
  state_before INTEGER,
  reviewed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_reviewlogs_user ON review_logs(user_id, reviewed_at);

CREATE TABLE IF NOT EXISTS audio_scripts (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  format TEXT NOT NULL,            -- vocab_repeat | sentence_repeat | immersion | recall | dialogue | podcast | custom
  settings TEXT NOT NULL DEFAULT '{}',
  segments TEXT NOT NULL DEFAULT '[]', -- [{type:'speech',lang,text,rate,voice}|{type:'pause',ms}]
  source TEXT,                     -- description of selection
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS audio_files (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  script_id TEXT REFERENCES audio_scripts(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  duration_sec REAL,
  bytes INTEGER,
  chars_synthesized INTEGER NOT NULL DEFAULT 0,
  cues TEXT NOT NULL DEFAULT '[]',          -- [{t: seconds, label}] for prev/next in Driving Mode
  cache_hits INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tts_cache (
  hash TEXT PRIMARY KEY,
  provider TEXT NOT NULL,
  voice TEXT NOT NULL,
  lang TEXT NOT NULL,
  rate REAL NOT NULL,
  text TEXT NOT NULL,
  path TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS playlists (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  title TEXT NOT NULL,
  kind TEXT NOT NULL,              -- studio | driving | podcast
  script_id TEXT REFERENCES audio_scripts(id) ON DELETE SET NULL,
  audio_file_id TEXT REFERENCES audio_files(id) ON DELETE SET NULL,
  last_position_sec REAL NOT NULL DEFAULT 0,
  play_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  last_played_at TEXT
);

CREATE TABLE IF NOT EXISTS driving_presets (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  name TEXT NOT NULL,
  config TEXT NOT NULL,            -- JSON: sources, duration, sequence
  created_at TEXT NOT NULL
);

-- Real learning activity, the only basis for statistics.
CREATE TABLE IF NOT EXISTS activities (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL,              -- review | conversation | listening | speaking | audio | driving | material | grammar
  seconds INTEGER NOT NULL DEFAULT 0,
  meta TEXT NOT NULL DEFAULT '{}',
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_activities_user ON activities(user_id, created_at);

CREATE TABLE IF NOT EXISTS api_usage (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  provider TEXT NOT NULL,
  operation TEXT NOT NULL,
  units REAL NOT NULL DEFAULT 0,   -- tokens / characters / seconds
  unit_type TEXT NOT NULL,
  est_cost_usd REAL NOT NULL DEFAULT 0,
  ok INTEGER NOT NULL DEFAULT 1,
  error TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_usage_user ON api_usage(user_id, created_at);
