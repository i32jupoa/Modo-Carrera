/*
 * Caché de fotos de jugadores (fase I-C).
 *
 * Las fotos reales viven en CDN externos (el 54% en
 * generacion-fut.ams3.cdn.digitaloceanspaces.com, resto EA/FotMob/
 * Wikimedia...). Sin caché, cada pantalla volvía a descargarlas.
 *
 * Estrategia: cache-first solo para peticiones de imagen cross-origin.
 * No se intercepta nada same-origin (app, escudos, banderas) para no
 * servir nunca una versión vieja del juego. Si la red falla y no hay
 * copia, se devuelve error y PlayerFace pinta las iniciales como antes.
 */
const CACHE_NAME = "modo-carrera-fotos-v1";
const MAX_ENTRIES = 1500;
let insertsSinceTrim = 0;

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names
          .filter((name) => name.startsWith("modo-carrera-fotos-") && name !== CACHE_NAME)
          .map((name) => caches.delete(name)),
      );
      await self.clients.claim();
    })(),
  );
});

async function trimCache(cache) {
  const keys = await cache.keys();
  if (keys.length <= MAX_ENTRIES) return;
  // FIFO: las claves se devuelven en orden de inserción.
  await Promise.all(keys.slice(0, keys.length - MAX_ENTRIES).map((key) => cache.delete(key)));
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  // Solo imágenes de CDN externos (fotos de jugadores).
  if (url.origin === self.location.origin) return;
  if (request.destination !== "image" && !/\.(?:jpe?g|png|webp|avif|gif)$/i.test(url.pathname)) {
    return;
  }
  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = await cache.match(request, { ignoreVary: true });
      if (cached) return cached;
      const response = await fetch(request);
      // 200 o respuesta opaca (no-cors): ambas sirven como <img>.
      if (response && (response.status === 200 || response.type === "opaque")) {
        // Carga rápida: la foto se devuelve ya; guardar y podar la caché
        // va en segundo plano (antes cada foto nueva esperaba a enumerar
        // hasta 1.500 claves).
        const copy = response.clone();
        event.waitUntil(
          (async () => {
            try {
              await cache.put(request, copy);
              insertsSinceTrim += 1;
              if (insertsSinceTrim >= 50) {
                insertsSinceTrim = 0;
                await trimCache(cache);
              }
            } catch {
              // Cuota llena o respuesta no cacheable: la foto se sirve igual.
            }
          })(),
        );
      }
      return response;
    })(),
  );
});
