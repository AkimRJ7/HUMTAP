/**
 * Service Worker de HUMTAP (Paso 5).
 * Cachea los recursos estáticos de la app para funcionar sin conexión tras la primera visita
 * y limpia automáticamente las cachés de versiones anteriores al activarse.
 */
const CACHE_NAME = "humtap-v18";

const APP_SHELL_FILES = [
  "./",
  "./index.html",
  "./styles.css?v=17",
  "./track-store.js?v=17",
  "./session-store.js?v=17",
  "./metronome.js?v=17",
  "./audio-recorder.js?v=17",
  "./latency-calibrator.js?v=17",
  "./capture-worklet.js?v=17",
  "./waveform.js?v=17",
  "./wav-export.js?v=17",
  "./buzon-client.js?v=17",
  "./app.js?v=17",
  "./manifest.webmanifest",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
  "./icons/icon-maskable-512.png"
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => Promise.all(APP_SHELL_FILES.map((file) => cache.add(new Request(file, { cache: "reload" })))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CACHE_NAME)
            .map((oldKey) => caches.delete(oldKey))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") {
    return;
  }

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) {
    return;
  }

  event.respondWith(
    caches.match(request, { ignoreSearch: true }).then((cachedResponse) => {
      if (cachedResponse) {
        return cachedResponse;
      }

      return fetch(request).catch(() => {
        if (request.mode === "navigate") {
          return caches.match("./index.html");
        }
        return undefined;
      });
    })
  );
});
