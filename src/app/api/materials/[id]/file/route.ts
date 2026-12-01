import fs from "node:fs";
import { handle, type Ctx } from "@/lib/api";
import { get, USER_ID } from "@/lib/db";

export const dynamic = "force-dynamic";
export const GET = handle(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const m = get<{ file_path: string | null; filename: string | null }>("SELECT file_path, filename FROM materials WHERE id=? AND user_id=?", id, USER_ID);
  if (!m?.file_path || !fs.existsSync(m.file_path)) throw Object.assign(new Error("원본 파일이 없습니다."), { status: 404 });
  return new Response(new Uint8Array(fs.readFileSync(m.file_path)), {
    headers: { "Content-Type": "application/octet-stream", "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(m.filename || "file")}` },
  });
});
