import { handle, body } from "@/lib/api";
import { collections, addToCollection } from "@/lib/vocab";
import { run, USER_ID } from "@/lib/db";
export const dynamic = "force-dynamic";
export const GET = handle(() => ({ collections: collections() }));
export const POST = handle(async (req: Request) => {
  const b = await body<{ name: string; vocabIds: string[] }>(req);
  if (!b.name?.trim()) throw Object.assign(new Error("컬렉션 이름을 입력하세요."), { status: 400 });
  return { id: addToCollection(b.name.trim(), b.vocabIds || []) };
});
export const DELETE = handle(async (req: Request) => {
  const b = await body<{ id: string }>(req);
  run("DELETE FROM collections WHERE id=? AND user_id=?", b.id, USER_ID);
  return { ok: true };
});
