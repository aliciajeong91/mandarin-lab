import { handle, body, type Ctx } from "@/lib/api";
import { textTurn } from "@/lib/conversation";
export const dynamic = "force-dynamic";
export const maxDuration = 120;
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const b = await body<{ text: string }>(req);
  if (!b.text?.trim()) throw Object.assign(new Error("메시지를 입력하세요."), { status: 400 });
  return textTurn(id, b.text);
});
