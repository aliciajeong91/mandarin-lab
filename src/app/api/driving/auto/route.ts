import { handle, body } from "@/lib/api";
import { collectEntries, buildSegments, saveScript, renderScript, defaultAudioSettings, estimateSeconds, type Block, type SourceSel } from "@/lib/audio";
import { ttsProvider } from "@/lib/providers/config";
import { dedupe } from "@/lib/usage";

export const dynamic = "force-dynamic";
export const maxDuration = 800;

/**
 * Build a hands-free driving playlist from review priorities (weak items, due reviews, saved corrections)
 * or a chosen selection, using the preset block sequence; renders one continuous MP3 when TTS is configured.
 */
export const POST = handle(async (req: Request) => {
  const b = await body<{ source?: SourceSel; minutes: number | null; blocks?: Block[]; rate?: number; pauseMs?: number; chineseOnly?: boolean; shuffle?: boolean; render?: boolean; title?: string }>(req);
  const source: SourceSel = b.source && Object.keys(b.source).length ? b.source : { include: ["weak", "corrections", "due", "recent"] };
  const entries = collectEntries(source);
  if (!entries.length) throw Object.assign(new Error("재생할 학습 항목이 없습니다. 단어를 추가하거나 복습·회화를 먼저 진행하세요."), { status: 400 });
  const settings = {
    ...defaultAudioSettings(),
    rate: b.rate ?? defaultAudioSettings().rate,
    pauseMs: b.pauseMs ?? 2000,
    chineseOnly: !!b.chineseOnly,
    shuffle: !!b.shuffle,
    targetMinutes: b.minutes ?? null,
    blocks: b.blocks?.length ? b.blocks : (["zh", "ko", "zh", "zh", "pause"] as Block[]),
  };
  const segments = buildSegments(entries, "custom", settings);
  const title = b.title || `드라이빙 ${new Date().toLocaleDateString("ko-KR")} · ${b.minutes ? b.minutes + "분" : "연속"}`;
  const scriptId = saveScript({ title, format: "custom", settings, segments, source: JSON.stringify(source) });
  const est = Math.round(estimateSeconds(segments));
  if (b.render !== false && ttsProvider()) {
    const r = await dedupe("render:" + scriptId, () => renderScript(scriptId, "driving"));
    return { scriptId, title, rendered: true, ...r, entries: entries.length, estSeconds: est };
  }
  return { scriptId, title, rendered: false, segments, entries: entries.length, estSeconds: est };
});
