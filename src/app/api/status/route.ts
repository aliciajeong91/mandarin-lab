import { handle } from "@/lib/api";
import { providerStatus } from "@/lib/providers/config";
import { usageSummary } from "@/lib/usage";
import { getProfile } from "@/lib/profile";
import { all, USER_ID } from "@/lib/db";

export const dynamic = "force-dynamic";
export const GET = handle(() => ({
  providers: providerStatus(),
  usage: usageSummary(),
  limits: getProfile().limits,
  recentUsage: all("SELECT provider, operation, units, unit_type, est_cost_usd, ok, error, created_at FROM api_usage WHERE user_id=? ORDER BY created_at DESC LIMIT 30", USER_ID),
}));
