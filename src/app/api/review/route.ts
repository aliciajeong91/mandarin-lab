import { handle, body } from "@/lib/api";
import { dueQueue, dueCounts, rateItem, reviewStats, type ReviewFormat } from "@/lib/review";
import { all, USER_ID } from "@/lib/db";

export const dynamic = "force-dynamic";
export const GET = handle((req: Request) => {
  const u = new URL(req.url);
  const limit = Number(u.searchParams.get("limit") || 50);
  let queue = dueQueue({ limit, newLimit: Number(u.searchParams.get("new") || 15) });
  if (u.searchParams.get("weak") === "1") queue = queue.filter((q) => q.priority > 0 || q.lapses > 0);
  const conv = u.searchParams.get("conversation");
  if (conv) {
    const ids = new Set(all<{ id: string }>("SELECT id FROM corrections WHERE conversation_id=? AND user_id=?", conv, USER_ID).map((r) => r.id));
    queue = queue.filter((q) => q.item_type === "correction" && ids.has(q.ref_id));
  }
  return { queue, counts: dueCounts(), stats: reviewStats(7) };
});
export const POST = handle(async (req: Request) => {
  const b = await body<{ id: string; rating: 1 | 2 | 3 | 4; format: ReviewFormat; durationMs?: number }>(req);
  if (![1, 2, 3, 4].includes(b.rating)) throw Object.assign(new Error("rating은 1~4여야 합니다."), { status: 400 });
  return rateItem(b.id, b.rating, b.format || "zh_ko", b.durationMs);
});
