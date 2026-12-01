import { z } from "zod";
import { handle, body } from "@/lib/api";
import { generateJSON } from "@/lib/providers/llm";
import { dedupe } from "@/lib/usage";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const Schema = z.object({ items: z.array(z.object({ ko: z.string() })) });

/** Translate Chinese lines to natural Korean (only called when the user enables translation). */
export const POST = handle(async (req: Request) => {
  const b = await body<{ texts: string[] }>(req);
  const texts = (b.texts || []).map((t) => String(t).slice(0, 500)).filter(Boolean).slice(0, 20);
  if (!texts.length) return { items: [] };
  return dedupe("translate:" + texts.join("\u0001"), async () => {
    const r = await generateJSON({
      operation: "translate",
      system: "You translate Mainland Mandarin into natural Korean. Return one item per input line, in order. No explanations.",
      prompt: texts.map((t, i) => `${i + 1}. ${t}`).join("\n"),
      schema: Schema,
      effort: "low",
      maxTokens: 4000,
    });
    return { items: texts.map((_, i) => ({ ko: r.items[i]?.ko ?? "" })) };
  });
});
