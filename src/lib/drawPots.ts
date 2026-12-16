import { overall, teamById } from "@/data/teams";

/**
 * Bombos de sorteo ordenados por la media actual del equipo.
 *
 * La media es la misma que ve el jugador en el resto del juego:
 * `overall(teamById(id))`, es decir la media de (ataque, medio, defensa),
 * que a su vez se recalcula desde la plantilla real tras cada fichaje o
 * venta (ver `computeTeamRatingFromSquad` / `applyTeamRating`). Así, el
 * bombo de un equipo y la media mostrada junto a su nombre nunca se
 * contradicen: los mejores van al Bombo 1, los siguientes al Bombo 2, etc.
 *
 * Antes, `assignUCLPots` troceaba la lista de clasificados en el orden en
 * que llegaba (orden de clasificación por ligas), así que el Bombo 1 salía
 * lleno de equipos ingleses/italianos y Real Madrid y Barça caían al
 * Bombo 2 junto a equipos mucho más flojos.
 */

/** Media mostrada de un equipo (entero). Equipos desconocidos: 0. */
export function teamMedia(teamId: string): number {
  try {
    return overall(teamById(teamId));
  } catch {
    return 0;
  }
}

/**
 * Fuerza fina para ordenar: media sin redondear de att/mid/def. Ordenar por
 * ella garantiza que la media mostrada (redondeada) también sea no creciente
 * entre bombos: ningún equipo del Bombo N+1 muestra más media que el peor
 * del Bombo N.
 */
function teamStrengthRaw(teamId: string): number {
  try {
    const team = teamById(teamId);
    return ((team.att || 0) + (team.mid || 0) + (team.def || 0)) / 3;
  } catch {
    return 0;
  }
}

function teamNameSafe(teamId: string): string {
  try {
    return teamById(teamId).name;
  } catch {
    return teamId;
  }
}

/**
 * Equipos únicos ordenados por media descendente. Los duplicados se
 * eliminan (un clasificado repetido en la lista de entrada salía dos veces
 * en los bombos) y el desempate es determinista (nombre, luego id) para que
 * la vista previa y el sorteo real repartan igual.
 */
export function sortTeamsByMedia(teamIds: readonly string[]): string[] {
  const unique = [...new Set(teamIds.filter(Boolean))];
  // Media y nombre se resuelven una sola vez por equipo: el comparador no
  // debe llamar a teamById en cada comparación (con ids desconocidos eso
  // escanea todo el catálogo y la vista previa se arrastraba).
  const strength = new Map(unique.map((id) => [id, teamStrengthRaw(id)]));
  const name = new Map(unique.map((id) => [id, teamNameSafe(id)]));
  return unique.sort(
    (a, b) =>
      (strength.get(b) ?? 0) - (strength.get(a) ?? 0) ||
      (name.get(a) ?? a).localeCompare(name.get(b) ?? b, "es") ||
      a.localeCompare(b),
  );
}

/**
 * Reparte los clasificados en `potCount` bombos de `potSize` equipos por
 * media descendente: los `potSize` mejores al Bombo 1, los siguientes al
 * Bombo 2, etc. Dentro de cada bombo también quedan ordenados por media.
 */
export function assignPotsByMedia(
  teamIds: readonly string[],
  potCount: number,
  potSize: number,
): string[][] {
  const ordered = sortTeamsByMedia(teamIds);
  return Array.from({ length: potCount }, (_, index) =>
    ordered.slice(index * potSize, (index + 1) * potSize),
  );
}

/**
 * Ordena cada bombo por media y elimina duplicados entre bombos (gana la
 * primera aparición) sin cambiar la composición de los bombos. Para
 * visualización de bombos ya fijados por un sorteo calculado antes (p. ej.
 * columnas de grupos de Libertadores/AFC): se enseña ordenado y con medias,
 * pero ningún equipo cambia de bombo respecto a su grupo real.
 */
export function normalizePotsForDisplay(pots: readonly (readonly string[])[]): string[][] {
  const seen = new Set<string>();
  return pots.map((pot) => {
    const fresh = pot.filter((id) => {
      if (!id || seen.has(id)) return false;
      seen.add(id);
      return true;
    });
    return sortTeamsByMedia(fresh);
  });
}
