// Offline cache for the app shell. Bump VERSION whenever any file below changes,
// so phones pick up the new files on their next visit.
const VERSION = "so-v17";
const FILES = [
  "./",
  "index.html",
  "styles.css",
  "core.js",
  "seed.js",
  "app.js",
  "manifest.webmanifest",
  "icons/icon.svg",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "vendor/xlsx.full.min.js",
  "vendor/html5-qrcode.min.js",
  "vendor/qrcode.js",
];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(VERSION).then((cache) => cache.addAll(FILES.map((f) => new Request(f, { cache: "reload" })))).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Answer from the cache at once (fast on weak warehouse signal, works offline),
// and refresh the cached copy in the background so the next visit gets updates.
// Files are fetched past the browser HTTP cache, so a new version never caches old files.
self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" || url.origin !== self.location.origin) return;
  event.respondWith(
    caches.open(VERSION).then(async (cache) => {
      const hit = await cache.match(event.request, { ignoreSearch: true });
      const fresh = fetch(event.request, { cache: "no-cache" })
        .then((res) => {
          if (res.ok) cache.put(event.request, res.clone());
          return res;
        })
        .catch((err) => {
          if (hit) return hit;
          throw err;
        });
      if (hit) {
        event.waitUntil(fresh.catch(() => undefined));
        return hit;
      }
      return fresh;
    })
  );
});
