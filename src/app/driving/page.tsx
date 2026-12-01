"use client";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Play, Pause, SkipBack, SkipForward, Repeat, CloudDownload, CheckCircle2, Sparkles, Settings2, X, Car, Save, Trash2, AlertTriangle } from "lucide-react";
import { api, useApi, fmtClock, fmtMin, fmtDate } from "@/lib/client";
import { Button, Card, PageHeader, SectionTitle, Segmented, Spinner, ErrorBox, Notice, Toggle, Checkbox, Badge, useToast, cx } from "@/components/ui";
import { useAudioPlayer, useSegmentPlayer, saveOffline, isOffline, type PlaylistLite, type Seg } from "@/components/player";

type Block = "zh" | "ko" | "en" | "zh_slow" | "zh_natural" | "example" | "example_ko" | "explanation" | "pause";
type PlaylistRow = PlaylistLite & { kind: string; format: string; created_at: string; last_played_at: string | null };
type SeqPreset = { key: string; label: string; blocks: Block[]; pauseMs: number; chineseOnly?: boolean };
type DrivingConfig = { kind: "driving"; sources: string[]; materialIds: string[]; minutes: number | null; seq: string; blocks: Block[]; pauseMs: number; rate: number; chineseOnly: boolean; shuffle: boolean };

const SEQS: SeqPreset[] = [
  { key: "default", label: "중국어 → 한국어 → 중국어 ×2 → 2초 쉼", blocks: ["zh", "ko", "zh", "zh", "pause"], pauseMs: 2000 },
  { key: "recall", label: "한국어 → 3초 생각 → 중국어 ×2", blocks: ["ko", "pause", "zh", "zh"], pauseMs: 3000 },
  { key: "immersion", label: "중국어만: 문장 → 쉼 → 문장", blocks: ["zh", "pause", "zh", "pause"], pauseMs: 1500, chineseOnly: true },
  { key: "example", label: "단어 → 뜻 → 예문 → 쉼", blocks: ["zh", "ko", "example", "pause"], pauseMs: 2000 },
];
const SOURCES: { key: string; label: string }[] = [
  { key: "due", label: "오늘 복습" },
  { key: "recent", label: "최근 단어" },
  { key: "weak", label: "약한 표현" },
  { key: "corrections", label: "회화 교정" },
  { key: "materials", label: "선택한 자료" },
];
const DURATIONS: { value: number; label: string }[] = [5, 10, 15, 20, 30, 45, 60].map((m) => ({ value: m, label: `${m}분` })).concat({ value: 0, label: "연속" });

export default function DrivingPage() {
  return (
    <Suspense fallback={<Spinner />}>
      <Driving />
    </Suspense>
  );
}

function Driving() {
  const sp = useSearchParams();
  const toast = useToast();
  const pls = useApi<{ playlists: PlaylistRow[] }>("/api/playlists");
  const mats = useApi<{ materials: { id: string; title: string; status: string }[] }>("/api/materials");
  const presets = useApi<{ presets: { id: string; name: string; config: DrivingConfig | { kind?: string } }[] }>("/api/driving/presets");
  const status = useApi<{ providers: Record<string, { ok: boolean }> }>("/api/status");
  const drivingPresets = (presets.data?.presets || []).filter((p) => p.config?.kind === "driving") as { id: string; name: string; config: DrivingConfig }[];
  const player = useAudioPlayer("driving");
  const segPlayer = useSegmentPlayer();

  const [sources, setSources] = useState<string[]>(["weak", "corrections", "due", "recent"]);
  const [materialIds, setMaterialIds] = useState<string[]>([]);
  const [minutes, setMinutes] = useState(20);
  const [seq, setSeq] = useState("default");
  const [rate, setRate] = useState(1);
  const [chineseOnly, setChineseOnly] = useState(false);
  const [shuffle, setShuffle] = useState(true);
  const [building, setBuilding] = useState(false);
  const [buildStart, setBuildStart] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [error, setError] = useState<string | null>(null);
  const [fallback, setFallback] = useState<{ title: string; segments: Seg[] } | null>(null);
  const [showSetup, setShowSetup] = useState(true);
  const [offline, setOffline] = useState(false);
  const [listFilter, setListFilter] = useState<"all" | "podcast">("all");
  const handled = useRef(false);

  useEffect(() => {
    if (!building) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [building]);

  const selectPlaylist = useCallback((p: PlaylistLite) => {
    segPlayer.stop();
    setFallback(null);
    player.load(p, false);
    setShowSetup(false);
    window.scrollTo({ top: 0 });
  }, [player, segPlayer]);

  // ?playlist=<id> — preselect without autoplay. ?script=<id> — render (or fall back to browser voice).
  useEffect(() => {
    if (handled.current || !pls.data) return;
    const pid = sp.get("playlist");
    const sid = sp.get("script");
    if (pid) {
      handled.current = true;
      const p = pls.data.playlists.find((x) => x.id === pid);
      if (p?.audio_file_id) selectPlaylist(p);
      else if (p) setError("이 플레이리스트는 아직 MP3로 생성되지 않았습니다.");
      else setError("플레이리스트를 찾을 수 없습니다.");
    } else if (sid) {
      handled.current = true;
      (async () => {
        setBuilding(true);
        setBuildStart(Date.now());
        try {
          const r = await api<{ playlistId: string }>("/api/audio/render", { body: { scriptId: sid, kind: "driving" } });
          const list = await api<{ playlists: PlaylistRow[] }>("/api/playlists");
          pls.setData(list);
          const p = list.playlists.find((x) => x.id === r.playlistId);
          if (p) selectPlaylist(p);
        } catch (e) {
          const s = await api<{ script: { title: string; segments: Seg[] } | null }>(`/api/audio/script?id=${sid}`).catch(() => null);
          if (s?.script && (e as { status?: number }).status === 503) {
            setFallback(s.script);
            setShowSetup(false);
          } else setError((e as Error).message);
        } finally {
          setBuilding(false);
        }
      })();
    }
  }, [pls.data, sp, selectPlaylist, pls]);

  useEffect(() => {
    if (player.pl?.audio_file_id) isOffline(player.pl.audio_file_id).then(setOffline).catch(() => setOffline(false));
  }, [player.pl]);

  // Keep the screen on only for the browser-voice fallback (it stops when the screen locks).
  useEffect(() => {
    if (!segPlayer.playing || !("wakeLock" in navigator)) return;
    let lock: WakeLockSentinel | null = null;
    navigator.wakeLock.request("screen").then((l) => (lock = l)).catch(() => {});
    return () => {
      lock?.release().catch(() => {});
    };
  }, [segPlayer.playing]);

  const create = async (recommended = false) => {
    setBuilding(true);
    setBuildStart(Date.now());
    setError(null);
    const s = SEQS.find((x) => x.key === seq) || SEQS[0];
    const srcs = recommended ? ["weak", "corrections", "due", "recent"] : sources;
    const include = srcs.filter((x) => x !== "materials");
    const source = { include, materialIds: srcs.includes("materials") && materialIds.length ? materialIds : undefined };
    try {
      const r = await api<{ rendered: boolean; playlistId?: string; title: string; segments?: Seg[]; entries: number; synthChars?: number; cacheHits?: number }>("/api/driving/auto", {
        body: { source, minutes: minutes || 120, blocks: s.blocks, pauseMs: s.pauseMs, rate, chineseOnly: chineseOnly || !!s.chineseOnly, shuffle, title: recommended ? `추천 · ${new Date().toLocaleDateString("ko-KR")} · ${minutes ? minutes + "분" : "연속"}` : undefined },
      });
      if (r.rendered && r.playlistId) {
        const list = await api<{ playlists: PlaylistRow[] }>("/api/playlists");
        pls.setData(list);
        const p = list.playlists.find((x) => x.id === r.playlistId);
        if (p) selectPlaylist(p);
        toast(`${r.entries}개 항목 · 새로 합성 ${r.synthChars ?? 0}자, 캐시 재사용 ${r.cacheHits ?? 0}개`);
      } else if (r.segments) {
        player.audioRef.current?.pause();
        setFallback({ title: r.title, segments: r.segments });
        setShowSetup(false);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBuilding(false);
    }
  };

  const savePreset = async () => {
    const name = prompt("프리셋 이름", "출근길 20분");
    if (!name) return;
    const s = SEQS.find((x) => x.key === seq) || SEQS[0];
    const config: DrivingConfig = { kind: "driving", sources, materialIds, minutes: minutes || null, seq, blocks: s.blocks, pauseMs: s.pauseMs, rate, chineseOnly, shuffle };
    try {
      await api("/api/driving/presets", { body: { name, config } });
      toast("프리셋을 저장했습니다");
      presets.reload();
    } catch (e) {
      toast((e as Error).message, "bad");
    }
  };
  const applyPreset = (c: DrivingConfig) => {
    setSources(c.sources || []);
    setMaterialIds(c.materialIds || []);
    setMinutes(c.minutes ?? 0);
    setSeq(c.seq || "default");
    setRate(c.rate || 1);
    setChineseOnly(!!c.chineseOnly);
    setShuffle(!!c.shuffle);
    toast("프리셋을 불러왔습니다");
  };

  const playable = (pls.data?.playlists || []).filter((p) => p.audio_file_id && (listFilter === "all" || p.format === "podcast"));
  const inPlayer = !!player.pl || !!fallback;

  return (
    <div className="space-y-4">
      <PageHeader title="드라이빙 모드" sub="화면을 보지 않고 듣기만 하는 복습. 운전 전에 설정을 마치세요." />
      {status.data && !status.data.providers.tts?.ok && (
        <Notice tone="warn">TTS 키가 없어 MP3를 만들 수 없습니다. 지금은 브라우저 음성으로만 재생되며, 화면이 켜져 있을 때만 동작합니다(백그라운드·잠금화면·블루투스 제어 불가).</Notice>
      )}
      {error && <ErrorBox error={error} />}
      {building && <Notice>플레이리스트를 만드는 중… {Math.round((now - buildStart) / 1000)}초. 새 문장이 많으면 몇 분 걸릴 수 있습니다.</Notice>}

      {inPlayer && (
        <Card className="p-5 sm:p-8">
          {fallback ? (
            <FallbackPlayer fallback={fallback} seg={segPlayer} onClose={() => { segPlayer.stop(); setFallback(null); setShowSetup(true); }} />
          ) : (
            player.pl && (
              <div className="flex flex-col items-center text-center">
                <div className="mb-1 flex items-center gap-2 text-sm text-muted"><Car className="size-4" />{player.pl.title}</div>
                <div className="zh flex min-h-24 items-center justify-center px-2 text-3xl font-medium leading-snug sm:text-4xl" aria-live="off">{player.currentCue?.label || "　"}</div>
                <div className="mt-1 text-sm tabular-nums text-muted">{fmtClock(player.time)} / {fmtClock(player.duration || player.pl.duration_sec || 0)}</div>
                <input type="range" min={0} max={player.duration || 0} step={1} value={player.time} onChange={(e) => player.seek(Number(e.target.value))} className="mt-3 w-full max-w-md accent-[#b4636f]" aria-label="재생 위치" />
                <div className="mt-6 flex items-center justify-center gap-6 sm:gap-10">
                  <button onClick={player.prev} aria-label="이전 항목" className="flex size-20 items-center justify-center rounded-full bg-[#f3efed] text-ink active:bg-blush"><SkipBack className="size-9" /></button>
                  <button onClick={player.toggle} aria-label={player.playing ? "일시정지" : "재생"} className="flex size-32 items-center justify-center rounded-full bg-rose text-white shadow-sm active:bg-rose-dark">
                    {player.playing ? <Pause className="size-14" /> : <Play className="ml-1.5 size-14" />}
                  </button>
                  <button onClick={player.next} aria-label="다음 항목" className="flex size-20 items-center justify-center rounded-full bg-[#f3efed] text-ink active:bg-blush"><SkipForward className="size-9" /></button>
                </div>
                {player.error && <p className="mt-3 text-sm text-bad">{player.error}</p>}
                <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                  <Segmented value={player.rate} onChange={player.setRate} options={[0.75, 0.9, 1, 1.1, 1.25].map((r) => ({ value: r, label: `${r}x` }))} />
                  <Button variant={player.loop ? "soft" : "secondary"} onClick={() => player.setRepeat(!player.loop)} aria-pressed={player.loop}><Repeat className="size-4" />{player.loop ? "반복 켜짐" : "반복"}</Button>
                  {offline ? (
                    <Badge tone="ok"><CheckCircle2 className="size-3.5" />오프라인 저장됨</Badge>
                  ) : (
                    <Button onClick={async () => { try { await saveOffline(player.pl!.audio_file_id!); setOffline(true); toast("오프라인 재생용으로 저장했습니다"); } catch (e) { toast((e as Error).message, "bad"); } }}><CloudDownload className="size-4" />오프라인 저장</Button>
                  )}
                </div>
                <p className="mt-4 max-w-md text-[12.5px] text-muted">마지막 위치가 자동 저장되어 다음에 이어 듣습니다. 잠금화면·블루투스·차량 버튼으로 재생/일시정지/이전/다음을 제어할 수 있습니다(기기 지원 시).</p>
                {!showSetup && <Button variant="ghost" className="mt-2" onClick={() => setShowSetup(true)}><Settings2 className="size-4" />다른 플레이리스트 고르기</Button>}
              </div>
            )
          )}
        </Card>
      )}

      {(showSetup || !inPlayer) && (
        <>
          <Card className="flex flex-col items-start gap-3 sm:flex-row sm:items-center">
            <div className="flex-1">
              <div className="flex items-center gap-1.5 font-medium"><Sparkles className="size-4 text-rose" />추천 플레이리스트</div>
              <p className="text-[13px] text-muted">약한 표현·회화 교정·오늘 복습·최근 단어를 우선순위대로 {minutes ? `${minutes}분` : "연속(최대 2시간)"} 분량으로 구성합니다.</p>
            </div>
            <Button variant="primary" size="lg" onClick={() => create(true)} loading={building}>바로 만들기</Button>
          </Card>

          <Card className="space-y-4">
            <SectionTitle sub="운전 중에는 화면을 조작하지 않도록 모든 설정을 미리 해두세요.">직접 구성하기</SectionTitle>
            {drivingPresets.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {drivingPresets.map((p) => (
                  <span key={p.id} className="inline-flex items-center rounded-full bg-blush text-[13px] text-rose-dark">
                    <button onClick={() => applyPreset(p.config)} className="py-1.5 pl-3 pr-1">{p.name}</button>
                    <button onClick={async () => { await api("/api/driving/presets", { method: "DELETE", body: { id: p.id } }).catch(() => {}); presets.reload(); }} aria-label={`${p.name} 삭제`} className="py-1.5 pl-1 pr-2.5"><Trash2 className="size-3" /></button>
                  </span>
                ))}
              </div>
            )}
            <div>
              <div className="mb-1.5 text-[13px] font-medium text-muted">들을 내용</div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {SOURCES.map((s) => (
                  <label key={s.key} className={cx("flex h-12 cursor-pointer items-center gap-2 rounded-xl border px-3", sources.includes(s.key) ? "border-rose bg-blush-2" : "border-line")}>
                    <Checkbox checked={sources.includes(s.key)} onChange={(v) => setSources((x) => (v ? [...x, s.key] : x.filter((k) => k !== s.key)))} label={s.label} />
                  </label>
                ))}
              </div>
              {sources.includes("materials") && (
                <div className="mt-2 flex max-h-36 flex-wrap gap-1.5 overflow-y-auto">
                  {(mats.data?.materials || []).filter((m) => m.status !== "new").map((m) => (
                    <button key={m.id} onClick={() => setMaterialIds((ids) => (ids.includes(m.id) ? ids.filter((x) => x !== m.id) : [...ids, m.id]))} className={cx("rounded-full border px-3 py-1.5 text-[13px]", materialIds.includes(m.id) ? "border-rose bg-blush text-rose-dark" : "border-line text-muted")}>{m.title}</button>
                  ))}
                  {mats.data && !mats.data.materials.some((m) => m.status !== "new") && <span className="text-[13px] text-muted">분석된 자료가 없습니다.</span>}
                </div>
              )}
            </div>
            <div>
              <div className="mb-1.5 text-[13px] font-medium text-muted">길이</div>
              <Segmented value={minutes} onChange={setMinutes} options={DURATIONS} />
              {minutes === 0 && <p className="mt-1 text-[12px] text-muted">연속: 항목을 반복해 최대 약 2시간 분량으로 만듭니다.</p>}
            </div>
            <div>
              <div className="mb-1.5 text-[13px] font-medium text-muted">반복 순서</div>
              <div className="grid gap-2 sm:grid-cols-2">
                {SEQS.map((s) => (
                  <button key={s.key} onClick={() => setSeq(s.key)} className={cx("min-h-12 rounded-xl border px-3 py-2 text-left text-sm", seq === s.key ? "border-rose bg-blush-2" : "border-line")}>{s.label}</button>
                ))}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
              <label className="flex items-center gap-2 text-sm">중국어 속도
                <select value={rate} onChange={(e) => setRate(Number(e.target.value))} className="h-10 rounded-xl border border-line bg-surface px-2">{[0.6, 0.75, 0.9, 1, 1.1, 1.25].map((r) => <option key={r} value={r}>{r}x</option>)}</select>
              </label>
              <Toggle checked={chineseOnly} onChange={setChineseOnly} label="중국어만" />
              <Toggle checked={shuffle} onChange={setShuffle} label="섞기" />
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" size="lg" onClick={() => create(false)} loading={building} disabled={!sources.length || (sources.length === 1 && sources[0] === "materials" && !materialIds.length)}>플레이리스트 만들기</Button>
              <Button size="lg" onClick={savePreset}><Save className="size-4" />프리셋 저장</Button>
            </div>
          </Card>

          <Card>
            <SectionTitle action={<Segmented value={listFilter} onChange={setListFilter} options={[{ value: "all", label: "전체" }, { value: "podcast", label: "AI 팟캐스트" }]} />}>저장된 플레이리스트</SectionTitle>
            {pls.error && <ErrorBox error={pls.error} onRetry={pls.reload} />}
            {pls.loading && !pls.data && <Spinner />}
            {pls.data && !playable.length && <p className="text-sm text-muted">{listFilter === "podcast" ? "오디오 스튜디오에서 AI 팟캐스트를 만들면 여기에 나타납니다." : "아직 MP3로 생성된 플레이리스트가 없습니다."}</p>}
            <ul className="divide-y divide-line">
              {playable.map((p) => (
                <li key={p.id}>
                  <button onClick={() => selectPlaylist(p)} className="flex min-h-14 w-full items-center gap-3 py-2 text-left hover:bg-blush-2 -mx-2 px-2 rounded-xl">
                    <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-blush text-rose-dark"><Play className="size-4" /></span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{p.title}</span>
                      <span className="block text-[12px] text-muted">{p.duration_sec ? fmtMin(p.duration_sec) : ""} · {fmtDate(p.created_at)}{p.last_position_sec > 5 ? ` · ${fmtClock(p.last_position_sec)}부터 이어 듣기` : ""}</span>
                    </span>
                    {p.format === "podcast" && <Badge tone="ai">팟캐스트</Badge>}
                  </button>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </div>
  );
}

function FallbackPlayer({ fallback, seg, onClose }: { fallback: { title: string; segments: Seg[] }; seg: ReturnType<typeof useSegmentPlayer>; onClose: () => void }) {
  // Log real listening time for the browser-voice fallback (the MP3 player logs its own).
  const startedAt = useRef<number | null>(null);
  useEffect(() => {
    if (seg.playing) startedAt.current = Date.now();
    else if (startedAt.current) {
      const seconds = Math.round((Date.now() - startedAt.current) / 1000);
      startedAt.current = null;
      if (seconds >= 10) api("/api/activity", { body: { type: "driving", seconds, meta: { fallback: "browser-voice" } } }).catch(() => {});
    }
  }, [seg.playing]);
  const items = [...new Set(fallback.segments.map((s) => s.item))];
  const cur = fallback.segments[seg.index];
  const curItem = cur?.item ?? items[0];
  const label = (fallback.segments.find((s) => s.item === curItem && s.type === "speech" && s.lang === "zh") as Extract<Seg, { type: "speech" }> | undefined)?.text;
  const jump = (d: -1 | 1) => {
    const idx = items.indexOf(curItem) + d;
    if (idx < 0 || idx >= items.length) return;
    const start = fallback.segments.findIndex((s) => s.item === items[idx]);
    seg.stop();
    setTimeout(() => seg.play(fallback.segments, start), 50);
  };
  return (
    <div className="flex flex-col items-center text-center">
      <div className="mb-3 flex w-full items-start gap-2 rounded-xl border border-[#efe1c5] bg-[#fcf7ec] p-3 text-left text-[13px] text-[#7d5d22]">
        <AlertTriangle className="mt-0.5 size-4 shrink-0" />
        브라우저 음성은 화면이 켜져 있을 때만 재생됩니다 — 백그라운드/잠금화면 재생은 MP3 생성(TTS 키)이 필요합니다.
      </div>
      <div className="text-sm text-muted">{fallback.title} · {items.indexOf(curItem) + 1} / {items.length}</div>
      <div className="zh flex min-h-24 items-center justify-center text-3xl font-medium sm:text-4xl">{label || "　"}</div>
      <div className="mt-6 flex items-center gap-6 sm:gap-10">
        <button onClick={() => jump(-1)} aria-label="이전 항목" className="flex size-20 items-center justify-center rounded-full bg-[#f3efed]"><SkipBack className="size-9" /></button>
        <button onClick={() => (seg.playing ? seg.stop() : seg.play(fallback.segments, Math.max(0, fallback.segments.findIndex((s) => s.item === curItem))))} aria-label={seg.playing ? "정지" : "재생"} className="flex size-32 items-center justify-center rounded-full bg-rose text-white">
          {seg.playing ? <Pause className="size-14" /> : <Play className="ml-1.5 size-14" />}
        </button>
        <button onClick={() => jump(1)} aria-label="다음 항목" className="flex size-20 items-center justify-center rounded-full bg-[#f3efed]"><SkipForward className="size-9" /></button>
      </div>
      <Button variant="ghost" className="mt-6" onClick={onClose}><X className="size-4" />닫기</Button>
    </div>
  );
}
