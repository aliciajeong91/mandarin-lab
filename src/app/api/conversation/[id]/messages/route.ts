import { handle, body, type Ctx } from "@/lib/api";
import { addMessage } from "@/lib/conversation";
export const dynamic = "force-dynamic";
/** Persist finalized transcript turns as they arrive from the realtime session. */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const b = await body<{ role: "user" | "assistant"; text: string }>(req);
  if (b.role !== "user" && b.role !== "assistant") throw Object.assign(new Error("role이 올바르지 않습니다."), { status: 400 });
  addMessage(id, b.role, String(b.text || ""));
  return { ok: true };
});
