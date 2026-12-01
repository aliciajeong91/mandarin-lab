import { handle, body } from "@/lib/api";
import { mergeVocab } from "@/lib/vocab";
export const dynamic = "force-dynamic";
export const POST = handle(async (req: Request) => {
  const b = await body<{ keepId: string; mergeIds: string[] }>(req);
  mergeVocab(b.keepId, b.mergeIds);
  return { ok: true };
});
