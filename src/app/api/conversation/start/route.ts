import { handle, body } from "@/lib/api";
import { startConversation, defaultConvSettings, type Mode, type ConvSettings } from "@/lib/conversation";
import { createRealtimeSecret } from "@/lib/providers/realtime";
import { requireLlm } from "@/lib/providers/llm";
import { rateLimit } from "@/lib/usage";
import { run } from "@/lib/db";

export const dynamic = "force-dynamic";
/**
 * Start a conversation. transport "voice" mints a short-lived Realtime client secret
 * (the API key never leaves the server); "text" uses the LLM text fallback.
 */
export const POST = handle(async (req: Request) => {
  rateLimit("conv-start", 10);
  const b = await body<{ mode: Mode; scenarioId?: string; materialIds?: string[]; settings?: Partial<ConvSettings>; transport: "voice" | "text" }>(req);
  const settings = { ...defaultConvSettings(), ...(b.settings || {}) };
  if (b.transport === "text") requireLlm();
  const conv = startConversation({ mode: b.mode || "guided", scenarioId: b.scenarioId, materialIds: b.materialIds || [], settings, provider: b.transport === "voice" ? "openai-realtime" : "text-llm" });
  if (b.transport === "voice") {
    try {
      const rt = await createRealtimeSecret({ instructions: conv.instructions, voice: settings.voice, speed: settings.speed });
      return { id: conv.id, title: conv.title, realtime: rt };
    } catch (e) {
      run("DELETE FROM conversations WHERE id=?", conv.id);
      throw e;
    }
  }
  return { id: conv.id, title: conv.title };
});
