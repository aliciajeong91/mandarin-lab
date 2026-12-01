import { handle, body } from "@/lib/api";
import { listScenarios, saveScenario, deleteScenario, type Scenario } from "@/lib/conversation";
export const dynamic = "force-dynamic";
export const GET = handle(() => ({ scenarios: listScenarios() }));
export const POST = handle(async (req: Request) => {
  const b = await body<Scenario>(req);
  if (!b.title || !b.user_role || !b.ai_role || !b.objective) throw Object.assign(new Error("제목, 내 역할, AI 역할, 목표는 필수입니다."), { status: 400 });
  return { id: saveScenario(b) };
});
export const DELETE = handle(async (req: Request) => {
  deleteScenario((await body<{ id: string }>(req)).id);
  return { ok: true };
});
