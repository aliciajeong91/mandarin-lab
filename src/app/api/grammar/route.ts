import { handle, body } from "@/lib/api";
import { listGrammar, upsertGrammar, updateGrammar, deleteGrammar, type Grammar } from "@/lib/grammar";
import { generateJSON, learnerContext } from "@/lib/providers/llm";
import { all, USER_ID } from "@/lib/db";
import { z } from "zod";

export const dynamic = "force-dynamic";
export const maxDuration = 120;
export const GET = handle((req: Request) => ({ grammar: listGrammar(new URL(req.url).searchParams.get("q") || undefined) }));
export const POST = handle(async (req: Request) => {
  const b = await body<Partial<Grammar> & { pattern: string; action?: string; id?: string }>(req);
  if (b.action === "exercises") return { exercises: await exercises(b.id!) };
  if (!b.pattern?.trim()) throw Object.assign(new Error("문법 패턴을 입력하세요."), { status: 400 });
  return upsertGrammar({ ...b, origin: "manual" });
});
export const PATCH = handle(async (req: Request) => {
  const b = await body<{ id: string; patch: Partial<Grammar> }>(req);
  updateGrammar(b.id, b.patch);
  return { ok: true };
});
export const DELETE = handle(async (req: Request) => {
  deleteGrammar((await body<{ id: string }>(req)).id);
  return { ok: true };
});

const ExSchema = z.object({
  exercises: z.array(
    z.object({
      type: z.enum(["reorder", "cloze", "translate", "error_correction", "choose", "speak"]),
      prompt_ko: z.string(),
      question: z.string().describe("Chinese prompt; for reorder give tokens separated by ' / '"),
      options: z.array(z.string()),
      answer: z.string(),
      explanation_ko: z.string(),
    })
  ),
});

/** Grammar exercises generated from the pattern + the learner's real mistakes on it. */
async function exercises(id: string) {
  const g = listGrammar().find((x) => x.id === id);
  if (!g) throw Object.assign(new Error("문법 항목이 없습니다."), { status: 404 });
  const mistakes = all<{ original: string; corrected: string }>(
    "SELECT original, corrected FROM corrections WHERE user_id=? AND (instr(rule, ?)>0 OR instr(corrected, ?)>0) ORDER BY created_at DESC LIMIT 8",
    USER_ID, g.pattern, g.pattern
  );
  const r = await generateJSON({
    operation: "grammar_exercises",
    system: `You create Mandarin grammar exercises for one learner.\n${learnerContext()}`,
    prompt: `Pattern: ${g.pattern}\nExplanation: ${g.explanation_ko}\nExamples: ${g.examples.map((e) => e.zh).join(" / ")}
Learner's real mistakes related to it: ${mistakes.map((m) => `${m.original} → ${m.corrected}`).join(" | ") || "none"}
Create 8 exercises mixing: reorder (sentence reconstruction), cloze (fill-in-the-blank, use ＿＿), translate (Korean→Chinese), error_correction (based on the real mistakes when available), choose (contextual expression selection with options), speak (a spoken prompt the learner answers aloud). Use workplace/recruiting contexts.`,
    schema: ExSchema,
    effort: "low",
  });
  return r.exercises;
}
