"use client";

/** A measured F0 track: one value per 10 ms hop, null when unvoiced/silent. */
export type PitchTrack = { hop: number; f0: (number | null)[] };

/**
 * Fundamental-frequency extraction with a compact YIN implementation
 * (cumulative mean normalized difference, absolute threshold 0.15), 40 ms frames, 10 ms hop,
 * 70–500 Hz search range, RMS gate for silence, 3-point median smoothing.
 * This MEASURES pitch; it does not judge tone correctness.
 */
export function extractPitch(buf: AudioBuffer): PitchTrack {
  // Mix to mono and decimate to ~16 kHz for speed.
  const ch = buf.numberOfChannels;
  const src = buf.getChannelData(0);
  const mono = new Float32Array(src.length);
  for (let c = 0; c < ch; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < d.length; i++) mono[i] += d[i] / ch;
  }
  const factor = Math.max(1, Math.floor(buf.sampleRate / 16000));
  const sr = buf.sampleRate / factor;
  const x = new Float32Array(Math.floor(mono.length / factor));
  for (let i = 0; i < x.length; i++) {
    let s = 0;
    for (let k = 0; k < factor; k++) s += mono[i * factor + k];
    x[i] = s / factor;
  }

  const frame = Math.round(sr * 0.04);
  const hop = Math.round(sr * 0.01);
  const tauMin = Math.floor(sr / 500);
  const tauMax = Math.min(Math.floor(sr / 70), frame - 1);
  // Global RMS reference for the silence gate.
  let peak = 0;
  const rmsList: number[] = [];
  for (let s = 0; s + frame < x.length; s += hop) {
    let e = 0;
    for (let i = 0; i < frame; i++) e += x[s + i] * x[s + i];
    const r = Math.sqrt(e / frame);
    rmsList.push(r);
    if (r > peak) peak = r;
  }
  const gate = peak * 0.12;
  const d = new Float32Array(tauMax + 1);
  const cm = new Float32Array(tauMax + 1);
  const out: (number | null)[] = [];
  let fi = 0;
  for (let s = 0; s + frame < x.length; s += hop, fi++) {
    if (rmsList[fi] < gate) {
      out.push(null);
      continue;
    }
    const W = frame - tauMax;
    for (let tau = 1; tau <= tauMax; tau++) {
      let sum = 0;
      for (let i = 0; i < W; i++) {
        const diff = x[s + i] - x[s + i + tau];
        sum += diff * diff;
      }
      d[tau] = sum;
    }
    let running = 0;
    cm[0] = 1;
    for (let tau = 1; tau <= tauMax; tau++) {
      running += d[tau];
      cm[tau] = running > 0 ? (d[tau] * tau) / running : 1;
    }
    let best = -1;
    for (let tau = tauMin; tau <= tauMax; tau++) {
      if (cm[tau] < 0.15) {
        let t = tau;
        while (t + 1 <= tauMax && cm[t + 1] < cm[t]) t++;
        best = t;
        break;
      }
    }
    out.push(best > 0 ? sr / best : null);
  }
  // 3-point median smoothing on voiced runs.
  const sm = out.map((v, i) => {
    if (v === null) return null;
    const a = [out[i - 1], v, out[i + 1]].filter((z): z is number => z !== null && z !== undefined).sort((p, q) => p - q);
    return a[Math.floor(a.length / 2)];
  });
  return { hop: 0.01, f0: sm };
}

/** Semitones relative to the speaker's own median F0, trimmed to the voiced span. */
export function normalize(track: PitchTrack): { t: number; st: number | null }[] {
  const f = track.f0;
  const first = f.findIndex((v) => v !== null);
  let last = f.length - 1;
  while (last >= 0 && f[last] === null) last--;
  if (first < 0 || last <= first) return [];
  const voiced = f.slice(first, last + 1).filter((v): v is number => v !== null).sort((a, b) => a - b);
  const med = voiced[Math.floor(voiced.length / 2)];
  const span = last - first;
  return f.slice(first, last + 1).map((v, i) => ({ t: i / span, st: v === null ? null : Math.max(-12, Math.min(12, 12 * Math.log2(v / med))) }));
}

export async function decode(data: ArrayBuffer): Promise<AudioBuffer> {
  const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ctx = new Ctx();
  try {
    return await ctx.decodeAudioData(data.slice(0));
  } finally {
    ctx.close().catch(() => {});
  }
}
