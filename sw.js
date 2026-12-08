// Cache for this published copy. Bump APP_VERSION when the site changes.
const VERSION = "20261208d";
const CACHE = "work-order-20261208d";
const ASSETS = [
  "./",
  "./index.html",
  "./styles.css?v=" + VERSION,
  "./config.js?v=" + VERSION,
  "./logic.js?v=" + VERSION,
  "./app.js?v=" + VERSION,
  "./sw-register.js?v=" + VERSION,
  "./manifest.webmanifest?v=" + VERSION,
  "./icon.svg?v=" + VERSION
];

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(ASSETS)));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(caches.keys().then((keys) => {
    return Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key)));
  }).then(() => self.clients.claim()));
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const navigation = request.mode === "navigate" || url.pathname.endsWith("/") || url.pathname.endsWith("/index.html");
  if (navigation) {
    event.respondWith(fetch(request).then((response) => {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put("./index.html", copy));
      return response;
    }).catch(() => caches.match("./index.html")));
    return;
  }
  event.respondWith(caches.match(request).then((cached) => {
    if (cached) return cached;
    return fetch(request).then((response) => {
      const copy = response.clone();
      caches.open(CACHE).then((cache) => cache.put(request, copy));
      return response;
    });
  }));
});
