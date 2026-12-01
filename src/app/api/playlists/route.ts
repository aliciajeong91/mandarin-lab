import { handle, body } from "@/lib/api";
import { listPlaylists, deletePlaylist } from "@/lib/audio";
import { run, now, USER_ID } from "@/lib/db";
import { logActivity } from "@/lib/activity";
export const dynamic = "force-dynamic";
export const GET = handle((req: Request) => ({ playlists: listPlaylists(new URL(req.url).searchParams.get("kind") || undefined) }));
/** Save resume position; listenedSec is logged as real listening time. */
export const PATCH = handle(async (req: Request) => {
  const b = await body<{ id: string; position?: number; listenedSec?: number; started?: boolean; mode?: "audio" | "driving" }>(req);
  if (typeof b.position === "number") run("UPDATE playlists SET last_position_sec=?, last_played_at=? WHERE id=? AND user_id=?", b.position, now(), b.id, USER_ID);
  if (b.started) run("UPDATE playlists SET play_count=play_count+1, last_played_at=? WHERE id=? AND user_id=?", now(), b.id, USER_ID);
  if (b.listenedSec && b.listenedSec > 0) logActivity(b.mode === "driving" ? "driving" : "audio", Math.min(b.listenedSec, 3600), { playlistId: b.id });
  return { ok: true };
});
export const DELETE = handle(async (req: Request) => {
  deletePlaylist((await body<{ id: string }>(req)).id);
  return { ok: true };
});
