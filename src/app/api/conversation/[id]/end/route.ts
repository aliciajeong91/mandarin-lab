import { handle, body, type Ctx } from "@/lib/api";
import { endConversation } from "@/lib/conversation";
import { recordUsage, PRICES } from "@/lib/usage";
export const dynamic = "force-dynamic";
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const b = await body<{ durationSec: number; transport?: string }>(req);
  endConversation(id, b.durationSec || 0);
  if (b.transport === "voice") recordUsage({ provider: "openai", operation: "realtime", units: (b.durationSec || 0) / 60, unitType: "minutes", cost: ((b.durationSec || 0) / 60) * PRICES.realtime_per_min });
  return { ok: true };
});
