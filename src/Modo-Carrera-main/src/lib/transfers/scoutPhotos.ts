/**
 * Fotos de los ojeadores.
 *
 * Cada ojeador tiene su carpeta en `public/ojeadores/<nombre-en-minúsculas>/`.
 * El juego prueba, por este orden, `avatar.png` y `avatar.svg`. Si no hay
 * ninguna, usa un retrato genérico que depende solo del nombre, de modo que el
 * mismo ojeador conserva siempre la misma cara aunque cambie de catálogo.
 */

export type ScoutKind = "standard" | "youth";

/** "Marko Kovač" → "marko-kovac" */
export function scoutSlug(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/ø/gi, "o")
    .replace(/æ/gi, "ae")
    .replace(/ß/g, "ss")
    .toLocaleLowerCase("es")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function hashName(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

/** Retrato genérico estable para un nombre. */
export function scoutFallbackPhoto(name: string, kind: ScoutKind = "standard"): string {
  const index = (hashName(scoutSlug(name) || name) % 5) + 1;
  return kind === "youth"
    ? `/scout-avatars/scout-avatar-${index}.png`
    : `/scout-avatars/generated-${index}.png`;
}

/** Rutas a probar, en orden, para la foto de un ojeador. */
export function scoutPhotoSources(name: string, kind: ScoutKind = "standard"): string[] {
  const slug = scoutSlug(name);
  const fallback = scoutFallbackPhoto(name, kind);
  return slug
    ? [`/ojeadores/${slug}/avatar.png`, `/ojeadores/${slug}/avatar.svg`, fallback]
    : [fallback];
}
