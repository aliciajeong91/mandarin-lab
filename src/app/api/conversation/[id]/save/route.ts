import { handle, body, type Ctx } from "@/lib/api";
import { saveCorrections, saveStruggled } from "@/lib/conversation";
import { upsertVocab } from "@/lib/vocab";
export const dynamic = "force-dynamic";
/** Save corrections (→ Smart Review, weak expressions) and struggled/used expressions (→ vocabulary). */
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const b = await body<{ correctionIds?: string[]; struggled?: { zh: string; pinyin?: string; ko?: string }[]; expressions?: { zh: string; pinyin?: string; ko?: string }[] }>(req);
  const corrections = saveCorrections(b.correctionIds || []);
  const struggled = saveStruggled(id, b.struggled || []);
  let expressions = 0;
  for (const e of b.expressions || []) {
    upsertVocab({ hanzi: e.zh, pinyin: e.pinyin, ko: e.ko, origin: "conversation", pos: "phrase" }, { type: "conversation", id }, "conversation");
    expressions++;
  }
  return { corrections, struggled, expressions };
});
