/* Mandarin Lab service worker: offline app shell + offline playback of saved audio (with Range support). */
const SHELL = "ml-shell-v1";
const AUDIO = "ml-audio"; // filled explicitly by the app ("오프라인 저장")

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));

async function rangeResponse(req, cached) {
  const range = req.headers.get("range");
  if (!range) return cached;
  const buf = await cached.arrayBuffer();
  const m = /bytes=(\d*)-(\d*)/.exec(range);
  const start = m && m[1] ? Number(m[1]) : 0;
  const end = m && m[2] ? Math.min(Number(m[2]), buf.byteLength - 1) : buf.byteLength - 1;
  return new Response(buf.slice(start, end + 1), {
    status: 206,
    headers: { "Content-Type": "audio/mpeg", "Content-Range": `bytes ${start}-${end}/${buf.byteLength}`, "Content-Length": String(end - start + 1), "Accept-Ranges": "bytes" },
  });
}

self.addEventListener("fetch", (e) => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;

  // Saved audio: cache first (offline driving playback).
  if (url.pathname.startsWith("/api/audio/file/")) {
    e.respondWith(
      caches.open(AUDIO).then(async (c) => {
        const hit = await c.match(url.pathname);
        if (hit) return rangeResponse(req, hit);
        return fetch(req);
      })
    );
    return;
  }
  if (url.pathname.startsWith("/api/")) return; // live data always from network

  // Static assets: cache first. Pages: network first, fall back to cache when offline.
  if (url.pathname.startsWith("/_next/static/") || /\.(png|svg|ico|webmanifest)$/.test(url.pathname)) {
    e.respondWith(caches.open(SHELL).then(async (c) => (await c.match(req)) || fetch(req).then((r) => (r.ok && c.put(req, r.clone()), r))));
    return;
  }
  if (req.mode === "navigate") {
    e.respondWith(
      fetch(req)
        .then((r) => {
          const copy = r.clone();
          caches.open(SHELL).then((c) => c.put(req, copy));
          return r;
        })
        .catch(async () => (await caches.match(req)) || (await caches.match("/driving")) || new Response("오프라인입니다.", { headers: { "Content-Type": "text/plain; charset=utf-8" } }))
    );
  }
});
