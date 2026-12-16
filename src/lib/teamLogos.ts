/**
 * Manifiesto de escudos (fase I-C).
 *
 * Antes TeamLogo probaba ~150 URL por escudo (carpeta de liga actual, base
 * y resto de ligas, .png y .svg) hasta que una cargaba: decenas de 404 por
 * pantalla y clubes como FK Bodø/Glimt sin escudo (la barra del nombre
 * creaba una subcarpeta y la URL con %2F no resolvía).
 *
 * `src/data/teamLogoManifest.json` mapea nombre normalizado -> URL pública
 * exacta del fichero que existe en `public/logos/` (generado tras el dedupe
 * de duplicados exactos y la conversión a WebP; ver
 * `~/workspace/modo-carrera-data/fase-i/convert-logos.py`). Incluye alias
 * por nombre de fichero histórico (p. ej. "ESTAC Troyes" -> escudo de
 * "ES Troyes AC") para saves antiguos. Si un nombre no está, no hay escudo:
 * la UI pinta iniciales sin pedir nada a la red.
 */
import manifest from "@/data/teamLogoManifest.json";

const TEAM_LOGO_MANIFEST = manifest as Record<string, string>;

/** Misma normalización con la que se generó el manifiesto. */
export function normalizeTeamLogoName(value: string): string {
  return value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");
}

/**
 * URL del escudo del equipo, o null si no tiene escudo en el catálogo
 * (clubes pool sin escudo, nombres desconocidos): fallback a iniciales.
 */
export function teamLogoUrl(teamName: string): string | null {
  if (!teamName) return null;
  return TEAM_LOGO_MANIFEST[normalizeTeamLogoName(teamName)] ?? null;
}

export { TEAM_LOGO_MANIFEST };
