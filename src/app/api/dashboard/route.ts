import { handle } from "@/lib/api";
import { recommendSession } from "@/lib/recommend";
import { dueCounts, weakItems } from "@/lib/review";
import { stats, streak, vocabMastery } from "@/lib/activity";
import { listConversations } from "@/lib/conversation";
import { listPlaylists } from "@/lib/audio";
import { listMaterials } from "@/lib/materials";
import { getProfile } from "@/lib/profile";
import { providerStatus } from "@/lib/providers/config";

export const dynamic = "force-dynamic";
export const GET = handle((req: Request) => {
  const minutes = Number(new URL(req.url).searchParams.get("minutes") || getProfile().prefs.sessionMinutes);
  const playlists = listPlaylists().map((p) => ({ ...p, segments: undefined }));
  const convs = listConversations(5);
  const week = stats(7);
  return {
    minutes,
    plan: recommendSession(minutes),
    due: dueCounts(),
    weak: weakItems(8),
    materials: listMaterials().slice(0, 5),
    conversations: convs,
    playlists: playlists.slice(0, 4),
    continue: {
      playlist: playlists.find((p) => p.last_position_sec > 5 && p.duration_sec && p.last_position_sec < p.duration_sec - 5) || null,
      conversation: convs.find((c) => c.status === "ended") || null,
    },
    week: { totalSeconds: week.totalSeconds, byDay: week.byDay, byType: week.byType, sessions: week.sessions },
    vocab: vocabMastery(),
    streak: streak(),
    providers: providerStatus(),
    profileSet: getProfile().privacy.allowExternalAI,
  };
});
