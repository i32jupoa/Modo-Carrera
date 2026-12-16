/**
 * Registro de la caché de fotos de jugadores (fase I-C).
 *
 * El service worker (`public/sw-photos.js`) guarda las fotos remotas
 * (CDN externos) con Cache API en modo cache-first, así que revisitar
 * plantilla/mercado/ojeador no vuelve a descargarlas. Solo intercepta
 * imágenes cross-origin: la app y los escudos locales nunca se sirven
 * desde esta caché.
 *
 * Se registra de forma perezosa desde PlayerFace (primera cara que se
 * pinta) para no tocar el arranque ni el guardado. Si el navegador no
 * soporta service workers o el contexto no es seguro, no pasa nada:
 * las fotos cargan por red y el fallback a iniciales sigue igual.
 */

export const PHOTO_CACHE_SW_URL = "/sw-photos.js";
export const PHOTO_CACHE_NAME = "modo-carrera-fotos-v1";

let registrationStarted = false;

/** Registra el SW una sola vez; devuelve si quedó registrado/en curso. */
export function ensurePhotoCacheRegistered(
  nav: Navigator | undefined = typeof navigator !== "undefined" ? navigator : undefined,
): boolean {
  if (registrationStarted) return true;
  if (!nav || !("serviceWorker" in nav)) return false;
  registrationStarted = true;
  try {
    void nav.serviceWorker.register(PHOTO_CACHE_SW_URL, { scope: "/" }).catch(() => {
      // Sin caché (p. ej. iframe sin permisos): la app sigue igual.
      registrationStarted = false;
    });
  } catch {
    registrationStarted = false;
    return false;
  }
  return true;
}

/** Solo para tests: olvida que ya se intentó registrar. */
export function resetPhotoCacheRegistrationForTests(): void {
  registrationStarted = false;
}

/**
 * Registro de URLs de foto fallidas (p. ej. 403 de
 * ratings-images-prod.pulse.ea.com). Sin él, cada remontaje de la cara
 * volvía a pedir la URL muerta: spam de red/consola y parpadeo. Una URL
 * marcada no se reintenta en esta sesión; la UI pinta iniciales.
 */
const failedFaceUrls = new Set<string>();

export function markFaceUrlFailed(url: string | undefined | null): void {
  if (url) failedFaceUrls.add(url);
}

export function isFaceUrlFailed(url: string | undefined | null): boolean {
  return Boolean(url) && failedFaceUrls.has(url as string);
}

/** Solo para tests. */
export function clearFailedFaceUrlsForTests(): void {
  failedFaceUrls.clear();
}
