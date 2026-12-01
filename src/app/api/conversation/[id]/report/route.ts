import { handle, type Ctx } from "@/lib/api";
import { generateReport } from "@/lib/conversation";
import { dedupe } from "@/lib/usage";
export const dynamic = "force-dynamic";
export const maxDuration = 300;
export const POST = handle(async (_r: Request, { params }: Ctx) => {
  const { id } = await params;
  return { report: await dedupe("report:" + id, () => generateReport(id)) };
});
