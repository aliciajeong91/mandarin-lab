import { handle, type Ctx } from "@/lib/api";
import { getConversation, deleteConversation } from "@/lib/conversation";
export const dynamic = "force-dynamic";
export const GET = handle(async (_r: Request, { params }: Ctx) => {
  const c = getConversation((await params).id);
  if (!c) throw Object.assign(new Error("대화를 찾을 수 없습니다."), { status: 404 });
  return { conversation: c };
});
export const DELETE = handle(async (_r: Request, { params }: Ctx) => {
  deleteConversation((await params).id);
  return { ok: true };
});
