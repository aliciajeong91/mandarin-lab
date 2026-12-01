import { handle, body } from "@/lib/api";
import { logActivity, type ActivityType } from "@/lib/activity";
export const dynamic = "force-dynamic";
const TYPES = ["review", "conversation", "listening", "speaking", "audio", "driving", "material", "grammar"];
export const POST = handle(async (req: Request) => {
  const b = await body<{ type: ActivityType; seconds: number; meta?: Record<string, unknown> }>(req);
  if (!TYPES.includes(b.type)) throw Object.assign(new Error("알 수 없는 활동 유형"), { status: 400 });
  logActivity(b.type, Math.min(Math.max(0, b.seconds || 0), 7200), b.meta || {});
  return { ok: true };
});
