import fs from "node:fs";
import { handle, type Ctx } from "@/lib/api";
import { get, USER_ID } from "@/lib/db";

export const dynamic = "force-dynamic";
/** Stream a generated MP3 with HTTP Range support (needed for seeking / iOS Safari). */
export const GET = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const f = get<{ path: string; script_id: string }>("SELECT path, script_id FROM audio_files WHERE id=? AND user_id=?", id, USER_ID);
  if (!f || !fs.existsSync(f.path)) throw Object.assign(new Error("오디오 파일이 없습니다."), { status: 404 });
  const title = get<{ title: string }>("SELECT title FROM audio_scripts WHERE id=?", f.script_id)?.title || "mandarin-lab";
  const size = fs.statSync(f.path).size;
  const u = new URL(req.url);
  const headers: Record<string, string> = { "Content-Type": "audio/mpeg", "Accept-Ranges": "bytes", "Cache-Control": "private, max-age=31536000, immutable" };
  if (u.searchParams.get("download")) headers["Content-Disposition"] = `attachment; filename*=UTF-8''${encodeURIComponent(title)}.mp3`;
  const range = req.headers.get("range");
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    const start = m?.[1] ? Number(m[1]) : 0;
    const end = m?.[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
    if (start >= size) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
    const fd = fs.openSync(f.path, "r");
    const buf = Buffer.alloc(end - start + 1);
    fs.readSync(fd, buf, 0, buf.length, start);
    fs.closeSync(fd);
    return new Response(new Uint8Array(buf), { status: 206, headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(buf.length) } });
  }
  return new Response(new Uint8Array(fs.readFileSync(f.path)), { headers: { ...headers, "Content-Length": String(size) } });
});
