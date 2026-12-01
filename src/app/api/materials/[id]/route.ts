import { handle, body, type Ctx } from "@/lib/api";
import { getMaterial, updateMaterial, deleteMaterial } from "@/lib/materials";
import { listVocab } from "@/lib/vocab";

export const dynamic = "force-dynamic";
export const GET = handle(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  const m = getMaterial(id);
  if (!m) throw Object.assign(new Error("자료를 찾을 수 없습니다."), { status: 404 });
  return { material: { ...m, file_path: undefined, hasFile: !!m.file_path }, vocab: listVocab({ materialId: id }) };
});
export const PATCH = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  updateMaterial(id, await body(req));
  return { ok: true };
});
export const DELETE = handle(async (_req: Request, { params }: Ctx) => {
  const { id } = await params;
  deleteMaterial(id);
  return { ok: true };
});
