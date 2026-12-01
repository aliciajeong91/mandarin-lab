import { handle } from "@/lib/api";
import { all, USER_ID } from "@/lib/db";
import { getProfile } from "@/lib/profile";

export const dynamic = "force-dynamic";
const csv = (rows: Record<string, unknown>[]) => {
  if (!rows.length) return "";
  const cols = Object.keys(rows[0]);
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  return "﻿" + [cols.join(","), ...rows.map((r) => cols.map((c) => esc(r[c])).join(","))].join("\n");
};
export const GET = handle((req: Request) => {
  const what = new URL(req.url).searchParams.get("what") || "vocab";
  const stamp = new Date().toISOString().slice(0, 10);
  if (what === "vocab") {
    const rows = all<Record<string, unknown>>("SELECT hanzi,pinyin,ko,en,pos,example,example_pinyin,example_ko,category,topic,tags,hsk,mastery,notes,created_at FROM vocab WHERE user_id=? ORDER BY created_at", USER_ID);
    return new Response(csv(rows), { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="mandarin-lab-vocab-${stamp}.csv"` } });
  }
  const tables = ["materials", "material_items", "vocab", "vocab_sources", "grammar", "collections", "scenarios", "conversations", "corrections", "pronunciation_attempts", "review_items", "review_logs", "audio_scripts", "playlists", "driving_presets", "activities", "api_usage"];
  const data: Record<string, unknown> = { exported_at: new Date().toISOString(), profile: getProfile() };
  for (const t of tables) {
    const hasUser = !["vocab_sources"].includes(t);
    data[t] = hasUser ? all(`SELECT * FROM ${t} WHERE user_id=?`, USER_ID) : all(`SELECT * FROM ${t}`);
  }
  data.conversation_messages = all("SELECT m.* FROM conversation_messages m JOIN conversations c ON c.id=m.conversation_id WHERE c.user_id=?", USER_ID);
  return new Response(JSON.stringify(data, null, 2), { headers: { "Content-Type": "application/json", "Content-Disposition": `attachment; filename="mandarin-lab-backup-${stamp}.json"` } });
});
