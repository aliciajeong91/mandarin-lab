import { handle, body } from "@/lib/api";
import { renderScript } from "@/lib/audio";
import { dedupe } from "@/lib/usage";
import { logActivity } from "@/lib/activity";
export const dynamic = "force-dynamic";
export const maxDuration = 800;
export const POST = handle(async (req: Request) => {
  const b = await body<{ scriptId: string; kind?: "studio" | "driving" | "podcast" }>(req);
  const r = await dedupe("render:" + b.scriptId, () => renderScript(b.scriptId, b.kind || "studio"));
  logActivity("audio", 0, { action: "render", scriptId: b.scriptId, chars: r.synthChars, cacheHits: r.cacheHits });
  return r;
});
