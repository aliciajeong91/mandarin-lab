import { handle, body } from "@/lib/api";
import { listMaterials, createMaterial, DEFAULT_CATEGORIES } from "@/lib/materials";
import { extractText } from "@/lib/parse";
import { all, USER_ID } from "@/lib/db";
import { logActivity } from "@/lib/activity";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export const GET = handle((req: Request) => {
  const u = new URL(req.url);
  const custom = all<{ category: string }>("SELECT DISTINCT category FROM materials WHERE user_id=?", USER_ID).map((r) => r.category);
  return {
    materials: listMaterials({ q: u.searchParams.get("q") || undefined, category: u.searchParams.get("category") || undefined, status: u.searchParams.get("status") || undefined, sort: u.searchParams.get("sort") || undefined }),
    categories: [...new Set([...DEFAULT_CATEGORIES, ...custom])],
  };
});

const MAX_BYTES = 40 * 1024 * 1024;

export const POST = handle(async (req: Request) => {
  const ct = req.headers.get("content-type") || "";
  if (ct.includes("multipart/form-data")) {
    const fd = await req.formData();
    const meta = {
      category: String(fd.get("category") || "Private Chinese Lessons"),
      topic: String(fd.get("topic") || ""),
      tags: String(fd.get("tags") || "").split(",").map((t) => t.trim()).filter(Boolean),
      lessonDate: String(fd.get("lessonDate") || "") || undefined,
      sensitive: fd.get("sensitive") === "true",
    };
    const results = [];
    for (const f of fd.getAll("files")) {
      if (!(f instanceof File)) continue;
      if (f.size > MAX_BYTES) throw Object.assign(new Error(`${f.name}: 40MB를 초과합니다.`), { status: 413 });
      const buf = Buffer.from(await f.arrayBuffer());
      // Sensitive files are parsed locally only; OCR/transcription (external) are skipped.
      const ext = await (meta.sensitive && /^(image|audio)\//.test(f.type)
        ? Promise.resolve({ text: "", sourceType: f.type.startsWith("image") ? "image" : "audio", note: "민감 자료로 표시되어 외부 OCR/받아쓰기를 실행하지 않았습니다." })
        : extractText(buf, f.name, f.type));
      const title = String(fd.get("title") || "") || f.name.replace(/\.[^.]+$/, "");
      const r = createMaterial({ ...meta, title: fd.getAll("files").length > 1 ? f.name.replace(/\.[^.]+$/, "") : title, sourceType: ext.sourceType, text: ext.text, filename: f.name, file: buf, extractionNote: ext.note });
      results.push({ ...r, filename: f.name, chars: ext.text.length, note: ext.note });
    }
    if (!results.length) throw Object.assign(new Error("업로드된 파일이 없습니다."), { status: 400 });
    logActivity("material", 0, { action: "upload", count: results.length });
    return { results };
  }
  const b = await body<{ title: string; text: string; category: string; topic?: string; tags?: string[]; lessonDate?: string; sensitive?: boolean }>(req);
  if (!b.text?.trim()) throw Object.assign(new Error("텍스트를 입력하세요."), { status: 400 });
  const r = createMaterial({ ...b, sourceType: "text", text: b.text });
  return { results: [{ ...r, chars: b.text.length }] };
});
