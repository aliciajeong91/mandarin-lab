import { handle, body } from "@/lib/api";
import { listVocab, upsertVocab, updateVocab, deleteVocab, getVocab, findDuplicateCandidates, type VocabInput, type Vocab } from "@/lib/vocab";
import { z } from "zod";

export const dynamic = "force-dynamic";
export const GET = handle((req: Request) => {
  const u = new URL(req.url);
  const id = u.searchParams.get("id");
  if (id) return { vocab: getVocab(id) };
  return {
    vocab: listVocab({
      q: u.searchParams.get("q") || undefined,
      mastery: u.searchParams.get("mastery") || undefined,
      category: u.searchParams.get("category") || undefined,
      materialId: u.searchParams.get("material") || undefined,
      collectionId: u.searchParams.get("collection") || undefined,
      weak: u.searchParams.get("weak") === "1",
    }),
    duplicates: u.searchParams.get("dups") ? findDuplicateCandidates() : undefined,
  };
});
const Add = z.object({ hanzi: z.string().min(1) }).passthrough();
export const POST = handle(async (req: Request) => {
  const b = Add.parse(await body(req)) as VocabInput;
  return upsertVocab({ ...b, origin: b.origin || "manual" });
});
export const PATCH = handle(async (req: Request) => {
  const b = await body<{ id: string; patch: Partial<Vocab> }>(req);
  updateVocab(b.id, b.patch);
  return { vocab: getVocab(b.id) };
});
export const DELETE = handle(async (req: Request) => {
  deleteVocab((await body<{ ids: string[] }>(req)).ids);
  return { ok: true };
});
