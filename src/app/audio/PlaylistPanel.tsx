"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Play, Pause, Download, Car, Trash2, CloudDownload, CheckCircle2, SkipBack, SkipForward } from "lucide-react";
import { api, fmtClock, fmtDate, fmtMin, useApi } from "@/lib/client";
import { Button, Card, SectionTitle, Spinner, ErrorBox, Empty, Badge, useToast, cx } from "@/components/ui";
import { useAudioPlayer, saveOffline, isOffline, type PlaylistLite } from "@/components/player";

export type PlaylistRow = PlaylistLite & { kind: string; format: string; bytes: number | null; created_at: string; play_count: number; script_id: string | null };

export function PlaylistPanel({ refreshKey }: { refreshKey: number }) {
  const toast = useToast();
  const { data, error, loading, reload } = useApi<{ playlists: PlaylistRow[] }>("/api/playlists");
  const player = useAudioPlayer("audio");
  const [offline, setOffline] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    if (refreshKey) reload();
  }, [refreshKey, reload]);
  useEffect(() => {
    (async () => {
      const m: Record<string, boolean> = {};
      for (const p of data?.playlists || []) if (p.audio_file_id) m[p.id] = await isOffline(p.audio_file_id).catch(() => false);
      setOffline(m);
    })();
  }, [data]);
  const lists = (data?.playlists || []).filter((p) => p.audio_file_id);

  const del = async (p: PlaylistRow) => {
    if (!confirm(`'${p.title}' 플레이리스트와 MP3 파일을 삭제할까요?`)) return;
    try {
      await api("/api/playlists", { method: "DELETE", body: { id: p.id } });
      if (p.audio_file_id && "caches" in window) await (await caches.open("ml-audio")).delete(`/api/audio/file/${p.audio_file_id}`);
      toast("삭제했습니다");
      reload();
    } catch (e) {
      toast((e as Error).message, "bad");
    }
  };
  const off = async (p: PlaylistRow) => {
    setBusy(p.id);
    try {
      await saveOffline(p.audio_file_id!);
      setOffline((o) => ({ ...o, [p.id]: true }));
      toast("오프라인 재생용으로 저장했습니다");
    } catch (e) {
      toast((e as Error).message, "bad");
    } finally {
      setBusy(null);
    }
  };

  return (
    <Card>
      <SectionTitle sub="생성된 MP3는 다시 생성하지 않고 재사용됩니다">저장된 오디오</SectionTitle>
      {error && <ErrorBox error={error} onRetry={reload} />}
      {loading && !data && <Spinner />}
      {data && !lists.length && <Empty title="아직 생성된 오디오가 없습니다">스크립트를 만든 뒤 'MP3 생성'을 누르면 여기에 저장됩니다.</Empty>}

      {player.pl && (
        <div className="sticky top-2 z-10 mb-3 rounded-2xl border border-line bg-blush-2 p-3">
          <div className="flex items-center gap-2">
            <button onClick={player.prev} aria-label="이전" className="p-2 text-muted"><SkipBack className="size-5" /></button>
            <button onClick={player.toggle} aria-label={player.playing ? "일시정지" : "재생"} className="flex size-12 items-center justify-center rounded-full bg-rose text-white">
              {player.playing ? <Pause className="size-6" /> : <Play className="size-6" />}
            </button>
            <button onClick={player.next} aria-label="다음" className="p-2 text-muted"><SkipForward className="size-5" /></button>
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium">{player.pl.title}</div>
              <div className="zh truncate text-[13px] text-muted">{player.currentCue?.label}</div>
            </div>
            <select value={player.rate} onChange={(e) => player.setRate(Number(e.target.value))} aria-label="재생 속도" className="h-8 rounded-lg border border-line bg-surface px-1 text-[13px]">
              {[0.5, 0.75, 0.9, 1, 1.1, 1.25, 1.5].map((r) => <option key={r} value={r}>{r}x</option>)}
            </select>
          </div>
          <input type="range" min={0} max={player.duration || 0} step={0.5} value={player.time} onChange={(e) => player.seek(Number(e.target.value))} className="mt-2 w-full accent-[#b4636f]" aria-label="재생 위치" />
          <div className="flex justify-between text-[12px] tabular-nums text-muted"><span>{fmtClock(player.time)}</span><span>{fmtClock(player.duration)}</span></div>
          {player.error && <p className="mt-1 text-[13px] text-bad">{player.error}</p>}
        </div>
      )}

      <ul className="divide-y divide-line">
        {lists.map((p) => (
          <li key={p.id} className="flex flex-wrap items-center gap-2 py-3">
            <button onClick={() => (player.pl?.id === p.id ? player.toggle() : player.load(p))} aria-label="재생" className={cx("flex size-10 shrink-0 items-center justify-center rounded-full", player.pl?.id === p.id && player.playing ? "bg-rose text-white" : "bg-blush text-rose-dark")}>
              {player.pl?.id === p.id && player.playing ? <Pause className="size-4" /> : <Play className="size-4" />}
            </button>
            <div className="min-w-0 flex-1">
              <div className="truncate font-medium">{p.title}</div>
              <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-muted">
                {p.duration_sec ? fmtMin(p.duration_sec) : ""} · {fmtDate(p.created_at)} · {p.bytes ? `${(p.bytes / 1048576).toFixed(1)}MB` : ""}
                {p.last_position_sec > 5 && <span>· {fmtClock(p.last_position_sec)}부터 이어 듣기</span>}
                <Badge>{p.kind === "driving" ? "드라이빙" : p.format === "podcast" ? "팟캐스트" : "스튜디오"}</Badge>
                {offline[p.id] && <Badge tone="ok"><CheckCircle2 className="size-3" />오프라인</Badge>}
              </div>
            </div>
            <div className="flex gap-1">
              <a href={`/api/audio/file/${p.audio_file_id}?download=1`} aria-label="MP3 다운로드" title="MP3 다운로드" className="rounded-lg p-2 text-muted hover:bg-blush-2"><Download className="size-4" /></a>
              {!offline[p.id] && (
                <button onClick={() => off(p)} disabled={busy === p.id} aria-label="오프라인 저장" title="오프라인 저장" className="rounded-lg p-2 text-muted hover:bg-blush-2"><CloudDownload className={cx("size-4", busy === p.id && "animate-pulse")} /></button>
              )}
              <Link href={`/driving?playlist=${p.id}`} aria-label="드라이빙 모드로 열기" title="드라이빙 모드로 열기" className="rounded-lg p-2 text-muted hover:bg-blush-2"><Car className="size-4" /></Link>
              <button onClick={() => del(p)} aria-label="삭제" title="삭제" className="rounded-lg p-2 text-muted hover:bg-blush-2 hover:text-bad"><Trash2 className="size-4" /></button>
            </div>
          </li>
        ))}
      </ul>
      {lists.length > 0 && <Button variant="ghost" size="sm" onClick={reload}>새로고침</Button>}
    </Card>
  );
}
