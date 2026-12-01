import { handle } from "@/lib/api";
import { listConversations } from "@/lib/conversation";
export const dynamic = "force-dynamic";
export const GET = handle(() => ({ conversations: listConversations() }));
