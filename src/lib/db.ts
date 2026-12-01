import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

/**
 * Local-first persistence using Node's built-in SQLite (no native build step).
 * The schema in db/migrations is portable to PostgreSQL/Supabase; see docs/ARCHITECTURE.md.
 */
export const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(process.cwd(), "data"));
export const FILES_DIR = path.join(DATA_DIR, "files");
export const AUDIO_DIR = path.join(DATA_DIR, "audio");
export const TTS_CACHE_DIR = path.join(DATA_DIR, "tts-cache");
const MIGRATIONS_DIR = path.join(process.cwd(), "db", "migrations");

export const USER_ID = "me"; // single-user local mode; becomes auth.uid() with Supabase

type G = typeof globalThis & { __mlDb?: DatabaseSync };

function open(): DatabaseSync {
  for (const d of [DATA_DIR, FILES_DIR, AUDIO_DIR, TTS_CACHE_DIR]) fs.mkdirSync(d, { recursive: true });
  const db = new DatabaseSync(path.join(DATA_DIR, "mandarin-lab.db"));
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;");
  db.exec("CREATE TABLE IF NOT EXISTS _migrations (name TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
  const applied = new Set((db.prepare("SELECT name FROM _migrations").all() as { name: string }[]).map((r) => r.name));
  for (const f of fs.readdirSync(MIGRATIONS_DIR).filter((f) => f.endsWith(".sql")).sort()) {
    if (applied.has(f)) continue;
    db.exec("BEGIN");
    try {
      db.exec(fs.readFileSync(path.join(MIGRATIONS_DIR, f), "utf8"));
      db.prepare("INSERT INTO _migrations (name, applied_at) VALUES (?, ?)").run(f, now());
      db.exec("COMMIT");
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  const u = db.prepare("SELECT id FROM users WHERE id = ?").get(USER_ID);
  if (!u) db.prepare("INSERT INTO users (id, display_name, created_at) VALUES (?, ?, ?)").run(USER_ID, "Me", now());
  return db;
}

export function db(): DatabaseSync {
  const g = globalThis as G;
  if (!g.__mlDb) g.__mlDb = open();
  return g.__mlDb;
}

export function now() {
  return new Date().toISOString();
}
export function newId(prefix = "") {
  return prefix + crypto.randomUUID().replace(/-/g, "").slice(0, 16);
}
export function sha(s: string | Buffer) {
  return crypto.createHash("sha256").update(s).digest("hex");
}

export type Row = Record<string, unknown>;
export function all<T = Row>(sql: string, ...params: unknown[]): T[] {
  return db().prepare(sql).all(...(params as never[])) as T[];
}
export function get<T = Row>(sql: string, ...params: unknown[]): T | undefined {
  return db().prepare(sql).get(...(params as never[])) as T | undefined;
}
export function run(sql: string, ...params: unknown[]) {
  return db().prepare(sql).run(...(params as never[]));
}
let txDepth = 0;
/** Re-entrant transaction helper (nested calls join the outer transaction). Synchronous only. */
export function tx<T>(fn: () => T): T {
  const d = db();
  if (txDepth > 0) {
    txDepth++;
    try {
      return fn();
    } finally {
      txDepth--;
    }
  }
  d.exec("BEGIN");
  txDepth = 1;
  try {
    const r = fn();
    d.exec("COMMIT");
    return r;
  } catch (e) {
    d.exec("ROLLBACK");
    throw e;
  } finally {
    txDepth = 0;
  }
}
export function parseJSON<T>(s: unknown, fallback: T): T {
  if (typeof s !== "string" || !s) return fallback;
  try {
    return JSON.parse(s) as T;
  } catch {
    return fallback;
  }
}
