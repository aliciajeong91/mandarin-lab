import fs from "node:fs";
import { handle, body } from "@/lib/api";
import { run, tx, all, USER_ID, FILES_DIR, AUDIO_DIR, TTS_CACHE_DIR } from "@/lib/db";

export const dynamic = "force-dynamic";
/** Destructive resets; the UI requires typing a confirmation word. */
export const POST = handle(async (req: Request) => {
  const b = await body<{ what: "history" | "audio" | "cache" | "all"; confirm: string }>(req);
  if (b.confirm !== "삭제") throw Object.assign(new Error("확인 문구 '삭제'를 입력해야 합니다."), { status: 400 });
  const rmdir = (d: string) => { for (const f of fs.readdirSync(d)) fs.rmSync(`${d}/${f}`, { force: true, recursive: true }); };
  if (b.what === "history")
    tx(() => {
      run("DELETE FROM activities WHERE user_id=?", USER_ID);
      run("DELETE FROM review_logs WHERE user_id=?", USER_ID);
      run("UPDATE review_items SET reps=0, lapses=0, state=0, stability=0, difficulty=0, elapsed_days=0, scheduled_days=0, learning_steps=0, last_review=NULL, due=? WHERE user_id=?", new Date().toISOString(), USER_ID);
      run("UPDATE vocab SET mastery='new', skill_recognition=0, skill_listening=0, skill_speaking=0 WHERE user_id=?", USER_ID);
      run("DELETE FROM pronunciation_attempts WHERE user_id=?", USER_ID);
    });
  else if (b.what === "audio") {
    tx(() => { run("DELETE FROM playlists WHERE user_id=?", USER_ID); run("DELETE FROM audio_files WHERE user_id=?", USER_ID); });
    rmdir(AUDIO_DIR);
  } else if (b.what === "cache") {
    run("DELETE FROM tts_cache");
    rmdir(TTS_CACHE_DIR);
  } else if (b.what === "all") {
    const tables = all<{ name: string }>("SELECT name FROM sqlite_master WHERE type='table' AND name NOT IN ('_migrations','users','sqlite_sequence')").map((r) => r.name);
    tx(() => { run("PRAGMA defer_foreign_keys = ON"); for (const t of tables) run(`DELETE FROM ${t}`); });
    for (const d of [FILES_DIR, AUDIO_DIR, TTS_CACHE_DIR]) rmdir(d);
  } else throw Object.assign(new Error("알 수 없는 항목"), { status: 400 });
  return { ok: true };
});
