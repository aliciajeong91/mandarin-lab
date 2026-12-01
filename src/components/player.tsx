"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { browserSpeak, stopSpeaking } from "./zh";

export type Cue = { t: number; label: string };
export type PlaylistLite = { id: string; title: string; audio_file_id: string | null; duration_sec: number | null; last_position_sec: number; cues: Cue[] };
export type Seg = { type: "speech"; lang: "zh" | "ko" | "en"; text: string; rate: number; speaker?: number; item: number } | { type: "pause"; ms: number; item: number };

export const audioFileUrl = (id: string) => `/api/audio/file/${id}`;

/**
 * Continuous MP3 player with resume, cue-based prev/next, playback speed, repeat,
 * and Media Session (lock screen / Bluetooth / car controls).
 */
export function useAudioPlayer(mode: "audio" | "driving" = "audio") {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [pl, setPl] = useState<PlaylistLite | null>(null);
  const [playing, setPlaying] = useState(false);
  const [time, setTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRateState] = useState(1);
  const [loop, setLoop] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const listened = useRef(0);
  const lastTick = useRef<number | null>(null);
  const plRef = useRef<PlaylistLite | null>(null);
  plRef.current = pl;

  // keepalive lets the final save complete even while the page is being hidden / closed.
  const save = useCallback((_final = false) => {
    const a = audioRef.current;
    const p = plRef.current;
    if (!a || !p) return;
    const body = JSON.stringify({ id: p.id, position: a.currentTime, listenedSec: Math.round(listened.current), mode });
    listened.current = 0;
    fetch("/api/playlists", { method: "PATCH", headers: { "Content-Type": "application/json" }, body, keepalive: true }).catch(() => {});
  }, [mode]);

  useEffect(() => {
    const a = new Audio();
    a.preload = "auto";
    audioRef.current = a;
    const onTime = () => {
      setTime(a.currentTime);
      const now = performance.now();
      if (lastTick.current !== null && !a.paused) listened.current += Math.min(2, (now - lastTick.current) / 1000);
      lastTick.current = now;
      if ("mediaSession" in navigator && a.duration && isFinite(a.duration)) {
        try {
          navigator.mediaSession.setPositionState({ duration: a.duration, position: a.currentTime, playbackRate: a.playbackRate });
        } catch {}
      }
    };
    const onPlay = () => {
      setPlaying(true);
      lastTick.current = performance.now();
      if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "playing";
    };
    const onPause = () => {
      setPlaying(false);
      lastTick.current = null;
      if ("mediaSession" in navigator) navigator.mediaSession.playbackState = "paused";
      save();
    };
    const onMeta = () => setDuration(a.duration);
    const onErr = () => setError("오디오를 재생할 수 없습니다. 네트워크 또는 오프라인 저장 상태를 확인하세요.");
    a.addEventListener("timeupdate", onTime);
    a.addEventListener("play", onPlay);
    a.addEventListener("pause", onPause);
    a.addEventListener("loadedmetadata", onMeta);
    a.addEventListener("error", onErr);
    const iv = setInterval(() => !a.paused && save(), 15000);
    const onHide = () => document.visibilityState === "hidden" && save(true);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      clearInterval(iv);
      document.removeEventListener("visibilitychange", onHide);
      save(true);
      a.pause();
      a.src = "";
    };
  }, [save]);

  const cueIndex = useCallback((t: number) => {
    const cues = plRef.current?.cues || [];
    let i = 0;
    for (let k = 0; k < cues.length; k++) if (cues[k].t <= t + 0.05) i = k;
    return i;
  }, []);
  const next = useCallback(() => {
    const a = audioRef.current, cues = plRef.current?.cues || [];
    if (!a || !cues.length) return;
    const i = cueIndex(a.currentTime);
    if (i + 1 < cues.length) a.currentTime = cues[i + 1].t;
  }, [cueIndex]);
  const prev = useCallback(() => {
    const a = audioRef.current, cues = plRef.current?.cues || [];
    if (!a) return;
    if (!cues.length) return void (a.currentTime = Math.max(0, a.currentTime - 10));
    const i = cueIndex(a.currentTime);
    a.currentTime = a.currentTime - cues[i].t > 2 || i === 0 ? cues[i].t : cues[i - 1].t;
  }, [cueIndex]);

  const load = useCallback((p: PlaylistLite, autoplay = true, resume = true) => {
    const a = audioRef.current;
    if (!a || !p.audio_file_id) return;
    setError(null);
    setPl(p);
    a.src = audioFileUrl(p.audio_file_id);
    a.playbackRate = rate;
    a.loop = loop;
    const start = resume && p.last_position_sec > 3 && (!p.duration_sec || p.last_position_sec < p.duration_sec - 3) ? p.last_position_sec : 0;
    a.currentTime = start;
    a.addEventListener("loadedmetadata", () => { if (start) a.currentTime = start; }, { once: true });
    fetch("/api/playlists", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: p.id, started: true }) }).catch(() => {});
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: p.title, artist: "Mandarin Lab", album: mode === "driving" ? "드라이빙 모드" : "오디오 스튜디오", artwork: [{ src: "/icon-512.png", sizes: "512x512", type: "image/png" }] });
      navigator.mediaSession.setActionHandler("play", () => a.play());
      navigator.mediaSession.setActionHandler("pause", () => a.pause());
      navigator.mediaSession.setActionHandler("nexttrack", () => next());
      navigator.mediaSession.setActionHandler("previoustrack", () => prev());
      navigator.mediaSession.setActionHandler("seekforward", () => (a.currentTime = Math.min(a.duration || 0, a.currentTime + 10)));
      navigator.mediaSession.setActionHandler("seekbackward", () => (a.currentTime = Math.max(0, a.currentTime - 10)));
      try {
        navigator.mediaSession.setActionHandler("seekto", (d) => d.seekTime !== undefined && (a.currentTime = d.seekTime));
      } catch {}
    }
    if (autoplay) a.play().catch(() => setError("자동 재생이 차단되었습니다. 재생 버튼을 눌러주세요."));
  }, [rate, loop, mode, next, prev]);

  const toggle = useCallback(() => {
    const a = audioRef.current;
    if (!a || !a.src) return;
    if (a.paused) a.play().catch(() => {});
    else a.pause();
  }, []);
  const seek = (t: number) => audioRef.current && (audioRef.current.currentTime = t);
  const setRate = (r: number) => {
    setRateState(r);
    if (audioRef.current) audioRef.current.playbackRate = r;
  };
  const setRepeat = (v: boolean) => {
    setLoop(v);
    if (audioRef.current) audioRef.current.loop = v;
  };
  const currentCue = pl?.cues?.length ? pl.cues[cueIndex(time)] : null;
  return { pl, load, toggle, next, prev, seek, playing, time, duration, rate, setRate, loop, setRepeat, error, currentCue, audioRef };
}

/**
 * Browser-voice fallback for scripts that have not been rendered to MP3 (no TTS provider configured).
 * Works in the foreground only; background / lock-screen playback needs a rendered MP3.
 */
export function useSegmentPlayer() {
  const [playing, setPlaying] = useState(false);
  const [index, setIndex] = useState(0);
  const stopRef = useRef(false);
  const play = useCallback(async (segs: Seg[], from = 0, rateMul = 1) => {
    stopRef.current = false;
    setPlaying(true);
    for (let i = from; i < segs.length; i++) {
      if (stopRef.current) break;
      setIndex(i);
      const g = segs[i];
      if (g.type === "pause") await new Promise((r) => setTimeout(r, g.ms));
      else await browserSpeak(g.text, g.lang, g.rate * rateMul);
    }
    setPlaying(false);
  }, []);
  const stop = useCallback(() => {
    stopRef.current = true;
    stopSpeaking();
    setPlaying(false);
  }, []);
  useEffect(() => () => stop(), [stop]);
  return { play, stop, playing, index };
}

/** Save an MP3 into the service-worker cache for offline playback. */
export async function saveOffline(audioFileId: string) {
  if (!("caches" in window)) throw new Error("이 브라우저는 오프라인 저장을 지원하지 않습니다.");
  const c = await caches.open("ml-audio");
  const url = audioFileUrl(audioFileId);
  const res = await fetch(url);
  if (!res.ok) throw new Error("오디오를 내려받지 못했습니다.");
  await c.put(url, res);
}
export async function isOffline(audioFileId: string) {
  if (!("caches" in window)) return false;
  return !!(await (await caches.open("ml-audio")).match(audioFileUrl(audioFileId)));
}
