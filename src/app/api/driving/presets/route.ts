import { handle, body } from "@/lib/api";
import { all, run, newId, now, USER_ID, parseJSON } from "@/lib/db";
export const dynamic = "force-dynamic";
export const GET = handle(() => ({
  presets: all<{ id: string; name: string; config: string }>("SELECT id,name,config FROM driving_presets WHERE user_id=? ORDER BY created_at", USER_ID).map((p) => ({ ...p, config: parseJSON(p.config, {}) })),
}));
export const POST = handle(async (req: Request) => {
  const b = await body<{ name: string; config: unknown }>(req);
  if (!b.name?.trim()) throw Object.assign(new Error("프리셋 이름을 입력하세요."), { status: 400 });
  const id = newId("dp_");
  run("INSERT INTO driving_presets (id,user_id,name,config,created_at) VALUES (?,?,?,?,?)", id, USER_ID, b.name.trim(), JSON.stringify(b.config), now());
  return { id };
});
export const DELETE = handle(async (req: Request) => {
  run("DELETE FROM driving_presets WHERE id=? AND user_id=?", (await body<{ id: string }>(req)).id, USER_ID);
  return { ok: true };
});
