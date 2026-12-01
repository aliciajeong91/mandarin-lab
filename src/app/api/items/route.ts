import { handle, body } from "@/lib/api";
import { updateItem, deleteItems, approveItems } from "@/lib/materials";

export const dynamic = "force-dynamic";
export const PATCH = handle(async (req: Request) => {
  const b = await body<{ id: string; data: Record<string, unknown> }>(req);
  updateItem(b.id, b.data);
  return { ok: true };
});
export const DELETE = handle(async (req: Request) => {
  deleteItems((await body<{ ids: string[] }>(req)).ids);
  return { ok: true };
});
/** Approve items → vocabulary / grammar libraries + Smart Review. */
export const POST = handle(async (req: Request) => approveItems((await body<{ ids: string[] }>(req)).ids));
