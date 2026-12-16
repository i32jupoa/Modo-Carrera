/**
 * Fase I-C: caché de fotos de jugadores registrada y acotada a imágenes
 * cross-origin (la app y los escudos locales nunca salen de esta caché).
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PHOTO_CACHE_NAME,
  PHOTO_CACHE_SW_URL,
  ensurePhotoCacheRegistered,
  resetPhotoCacheRegistrationForTests,
} from "@/lib/photoCache";

afterEach(() => {
  resetPhotoCacheRegistrationForTests();
  vi.restoreAllMocks();
});

describe("photoCache: registro del service worker", () => {
  it("registra /sw-photos.js una sola vez", () => {
    const register = vi.fn().mockResolvedValue({});
    const nav = { serviceWorker: { register } } as unknown as Navigator;
    expect(ensurePhotoCacheRegistered(nav)).toBe(true);
    expect(ensurePhotoCacheRegistered(nav)).toBe(true);
    expect(register).toHaveBeenCalledTimes(1);
    expect(register).toHaveBeenCalledWith(PHOTO_CACHE_SW_URL, { scope: "/" });
  });

  it("sin serviceWorker no rompe (fotos por red, iniciales si fallan)", () => {
    expect(ensurePhotoCacheRegistered({} as Navigator)).toBe(false);
    expect(ensurePhotoCacheRegistered(undefined)).toBe(false);
  });

  it("si el registro rechaza, permite reintentar en la siguiente cara", async () => {
    const register = vi.fn().mockRejectedValueOnce(new Error("sin permisos")).mockResolvedValue({});
    const nav = { serviceWorker: { register } } as unknown as Navigator;
    expect(ensurePhotoCacheRegistered(nav)).toBe(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(ensurePhotoCacheRegistered(nav)).toBe(true);
    expect(register).toHaveBeenCalledTimes(2);
  });
});

describe("photoCache: service worker public/sw-photos.js", () => {
  const sw = readFileSync(join(__dirname, "..", "..", "public", "sw-photos.js"), "utf8");

  it("usa la misma caché versionada que anuncia el registro", () => {
    expect(sw).toContain(`"${PHOTO_CACHE_NAME}"`);
    expect(sw).toContain("caches.open(CACHE_NAME)");
    expect(sw).toContain("cache.match");
    expect(sw).toContain("cache.put");
  });

  it("solo intercepta imágenes cross-origin, nunca la app", () => {
    expect(sw).toContain("url.origin === self.location.origin");
    expect(sw).toContain('request.destination !== "image"');
    expect(sw).toContain('request.method !== "GET"');
  });

  it("limpia cachés viejas y limita el número de fotos guardadas", () => {
    expect(sw).toContain("modo-carrera-fotos-");
    expect(sw).toContain("MAX_ENTRIES");
    expect(sw).toContain("trimCache");
  });
});
