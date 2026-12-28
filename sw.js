const CACHE = "asv-dachau-v111";
// Letzter Stand der Spieldaten fuer den Offline-Fall: genau eine Kopie,
// bleibt bei App-Updates erhalten.
const DATEN = "asv-dachau-daten";
const INDEX_KEY = "./ticker-index.json";
const INDEX_TIMEOUT_MS = 8000;
const APP_SHELL = ["./", "./index.html", "./manifest.webmanifest", "./logo_c.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.addAll(APP_SHELL)));
});

self.addEventListener("message", (event) => {
  if (event.data && event.data.type === "SKIP_WAITING") self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE && k !== DATEN).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

// Spieldaten: erst Netz, bei fehlender oder zu langsamer Verbindung die
// gespeicherte Kopie (mit X-Asv-Offline, damit die App den Stand anzeigt).
async function ladeIndex(event) {
  const netz = fetch(event.request).then(async (response) => {
    if (response.ok) await (await caches.open(DATEN)).put(INDEX_KEY, response.clone());
    return response;
  });
  event.waitUntil(netz.catch(() => {}));
  const zuLangsam = new Promise((_, reject) => setTimeout(() => reject(new Error("Timeout")), INDEX_TIMEOUT_MS));
  try {
    const response = await Promise.race([netz, zuLangsam]);
    if (response.ok) return response;
  } catch (e) { /* weiter mit der Kopie */ }
  const kopie = await (await caches.open(DATEN)).match(INDEX_KEY);
  if (!kopie) return netz;
  const headers = new Headers(kopie.headers);
  headers.set("X-Asv-Offline", "1");
  return new Response(kopie.body, { status: 200, headers });
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (url.hostname.includes("volleyball-bayern.de") || url.hostname.includes("sams-ticker.de")) {
    return;
  }
  if (url.origin === self.location.origin && url.pathname.endsWith("/ticker-index.json")) {
    event.respondWith(ladeIndex(event));
    return;
  }
  // Seitenaufrufe ohne ?team=/?q=/... ablegen, sonst entsteht je geteiltem
  // Link eine eigene Kopie der App
  const key = event.request.mode === "navigate" ? url.origin + url.pathname : event.request;
  event.respondWith(
    caches.match(key).then((cached) => {
      const fetchPromise = fetch(event.request).then((response) => {
        if (response && response.ok) {
          const copy = response.clone();
          caches.open(CACHE).then((c) => c.put(key, copy));
        }
        return response;
      }).catch(() => cached);
      return cached || fetchPromise;
    })
  );
});
