import { handle, body, type Ctx } from "@/lib/api";
import { analyzeMaterial } from "@/lib/materials";
import { dedupe } from "@/lib/usage";

export const dynamic = "force-dynamic";
export const maxDuration = 300;
export const POST = handle(async (req: Request, { params }: Ctx) => {
  const { id } = await params;
  const b = await body<{ mode?: "ai" | "basic"; kind?: string }>(req);
  const mode = b.mode === "basic" ? "basic" : "ai";
  return dedupe(`analyze:${id}:${mode}:${b.kind || ""}`, () => analyzeMaterial(id, mode, b.kind));
});
