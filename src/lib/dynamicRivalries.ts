import { listSeasonArchives, type SeasonArchive } from "./season/seasonHistory";

/**
 * Rivalidades que crecen con los años (2026-12-29).
 *
 * El derbi fijo (56 clásicos + derbi local + rivalidad mutua de datos)
 * vive en matchContext. Esto añade la rivalidad que nace en TU partida:
 * dos clubes que se juegan la liga, una final, un ascenso o un descenso
 * varias veces en pocos años acaban jugando con ambiente de derbi,
 * aunque no sean el clásico de siempre. Si dejan de cruzarse en
 * partidos grandes, se enfría sola.
 *
 * Todo se deriva de los archivos de temporada ya guardados
 * (SeasonArchive: tablas, copas, europeas, supercopas): no se guarda
 * nada nuevo, reentrar nunca duplica y un save antiguo con temporadas
 * cerradas estrena rivalidades ya formadas. La temporada en curso
 * cuenta al cerrarse, igual que el historial/récords.
 */

export type DynamicRivalry = {
  /** Ids ordenados de la pareja. */
  a: string;
  b: string;
  /** Puntuación con decaimiento anual ya aplicado. */
  score: number;
  /** 0-0,85: nunca supera a un clásico histórico (1). */
  intensity: number;
  /** «En crecimiento» / «Rivalidad caliente» / «Nueva rivalidad». */
  level: string;
  /** Motivo en palabras claras: «os jugasteis la liga 3 años seguidos». */
  reason: string;
  /** Duelos grandes contados (sin decaimiento), por tipo. */
  counts: { titleRaces: number; finals: number; knockouts: number; boundary: number };
  lastSeason: string;
};

/** Por debajo de esto no hay ambiente especial: un duelo suelto no crea rivalidad. */
export const RIVALRY_THRESHOLD = 2.0;
/** Cada temporada sin duelo grande, la puntuación se multiplica por esto. */
export const RIVALRY_DECAY = 0.7;
/** Ventana que se mira hacia atrás. */
const MAX_AGE_SEASONS = 8;

const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));

export function rivalryPairKey(a: string, b: string): string {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

function seasonYear(season: string): number {
  return Number.parseInt(String(season).slice(0, 4), 10) || 0;
}

type Accumulator = {
  a: string;
  b: string;
  score: number;
  counts: DynamicRivalry["counts"];
  lastSeason: string;
  /** Temporadas con duelo por el título, para el motivo. */
  titleSeasons: number[];
};

function roundWeight(round: string | null | undefined): { weight: number; kind: "final" | "knockout" } | null {
  const r = String(round ?? "").toLowerCase();
  if (!r) return null;
  if (r === "final" || r.includes("final") && !r.includes("semi") && !r.includes("cuarto")) {
    return { weight: 3.4, kind: "final" };
  }
  if (r === "sf" || r.includes("semi")) return { weight: 1.5, kind: "knockout" };
  if (r === "qf" || r.includes("cuarto")) return { weight: 0.8, kind: "knockout" };
  if (r === "octavos" || r === "r16") return { weight: 0.45, kind: "knockout" };
  return null;
}

/**
 * Deriva las rivalidades dinámicas de los archivos de temporada.
 * `currentSeason` es la temporada en curso («2029/30»): la edad de un
 * archivo es cuántas temporadas han pasado desde que se cerró.
 */
export function buildDynamicRivalries(
  archives: readonly SeasonArchive[],
  currentSeason: string,
): Map<string, DynamicRivalry> {
  const currentYear = seasonYear(currentSeason);
  const pairs = new Map<string, Accumulator>();
  const add = (
    homeId: string,
    awayId: string,
    weight: number,
    kind: keyof DynamicRivalry["counts"],
    archive: SeasonArchive,
    decay: number,
  ) => {
    if (!homeId || !awayId || homeId === awayId || weight <= 0) return;
    const key = rivalryPairKey(homeId, awayId);
    const [a, b] = homeId < awayId ? [homeId, awayId] : [awayId, homeId];
    const acc =
      pairs.get(key) ??
      ({
        a,
        b,
        score: 0,
        counts: { titleRaces: 0, finals: 0, knockouts: 0, boundary: 0 },
        lastSeason: archive.season,
        titleSeasons: [],
      } satisfies Accumulator);
    acc.score += weight * decay;
    acc.counts[kind] += 1;
    if (archive.season > acc.lastSeason) acc.lastSeason = archive.season;
    if (kind === "titleRaces") acc.titleSeasons.push(seasonYear(archive.season));
    pairs.set(key, acc);
  };

  for (const archive of archives) {
    const age = currentYear - seasonYear(archive.season);
    if (age < 1 || age > MAX_AGE_SEASONS) continue;
    const decay = Math.pow(RIVALRY_DECAY, age);

    // Duelo por la liga: campeón y segundo pegados en la tabla final.
    for (const league of archive.leagues ?? []) {
      const table = [...(league.table ?? [])].sort((x, y) => x.position - y.position);
      if (table.length >= 2 && table[0].played > 0) {
        const gap = table[0].points - table[1].points;
        const weight = gap <= 2 ? 3.2 : gap <= 5 ? 2.2 : gap <= 8 ? 1.1 : 0;
        if (weight > 0) add(table[0].teamId, table[1].teamId, weight, "titleRaces", archive, decay);
        // Tercero también en la pelea si llegó pegado al campeón.
        if (table.length >= 3 && table[0].points - table[2].points <= 3) {
          add(table[0].teamId, table[2].teamId, 1.6, "titleRaces", archive, decay);
          add(table[1].teamId, table[2].teamId, 1.6, "titleRaces", archive, decay);
        }
      }
      // Frontera de descenso: último salvado contra el mejor descendido.
      const relegatedIds = new Set(
        (archive.relegations ?? [])
          .filter((r) => r.fromLeague === league.leagueId)
          .map((r) => r.teamId),
      );
      if (relegatedIds.size && table.length > relegatedIds.size) {
        const safe = [...table].reverse().find((row) => !relegatedIds.has(row.teamId));
        const bestDown = table.find((row) => relegatedIds.has(row.teamId));
        if (safe && bestDown && Math.abs(safe.points - bestDown.points) <= 3) {
          add(safe.teamId, bestDown.teamId, 2.0, "boundary", archive, decay);
        }
      }
      // Frontera de ascenso: último ascendido contra el primero que se quedó.
      const promotedIds = new Set(
        (archive.promotions ?? [])
          .filter((p) => p.fromLeague === league.leagueId)
          .map((p) => p.teamId),
      );
      if (promotedIds.size && table.length > promotedIds.size) {
        const lastUp = [...table].reverse().find((row) => promotedIds.has(row.teamId));
        const firstOut = table.find(
          (row) => !promotedIds.has(row.teamId) && row.position > (lastUp?.position ?? 0),
        );
        if (lastUp && firstOut && Math.abs(lastUp.points - firstOut.points) <= 3) {
          add(lastUp.teamId, firstOut.teamId, 2.0, "boundary", archive, decay);
        }
      }
    }

    // Eliminatorias y finales archivadas (copa, europeas, supercopas).
    // Una pareja por competición y ronda: ida y vuelta cuentan una vez.
    const seenTie = new Set<string>();
    const addFixtures = (
      fixtures: ReadonlyArray<{
        homeId: string;
        awayId: string;
        round?: string | null;
        homeGoals?: number;
        awayGoals?: number;
        homePenalties?: number;
      }> | undefined,
      compKey: string,
      scale: number,
    ) => {
      for (const fixture of fixtures ?? []) {
        const info = roundWeight(fixture.round);
        if (!info) continue;
        const tieKey = `${compKey}|${fixture.round}|${rivalryPairKey(fixture.homeId, fixture.awayId)}`;
        if (seenTie.has(tieKey)) continue;
        seenTie.add(tieKey);
        let weight = info.weight * scale;
        const margin = Math.abs((fixture.homeGoals ?? 0) - (fixture.awayGoals ?? 0));
        if (margin >= 3) weight += 0.4; // goleada en un duelo grande se recuerda
        if (fixture.homePenalties != null) weight += 0.3; // tanda de penaltis, también
        add(
          fixture.homeId,
          fixture.awayId,
          weight,
          info.kind === "final" ? "finals" : "knockouts",
          archive,
          decay,
        );
      }
    };
    for (const cup of archive.domesticCupDetails ?? []) {
      addFixtures(cup.fixtures, `cup:${cup.leagueId}`, 1);
    }
    for (const comp of archive.europeanCompetitionDetails ?? []) {
      addFixtures(comp.fixtures, `euro:${comp.competition}`, 1.1);
    }
    for (const comp of archive.faseLChampions ?? []) {
      addFixtures(comp.fixtures, `faseL:${comp.competitionId}`, 0.7);
    }
  }

  const result = new Map<string, DynamicRivalry>();
  for (const [key, acc] of pairs) {
    if (acc.score < RIVALRY_THRESHOLD) continue;
    // Un solo duelo no crea rivalidad, aunque sea una final o una liga
    // decidida por un punto: su peso con decaimiento (3,4·0,7=2,38)
    // superaba el umbral y contradecía el diseño. Hacen falta al
    // menos dos duelos grandes contados.
    const duels =
      acc.counts.titleRaces + acc.counts.finals + acc.counts.knockouts + acc.counts.boundary;
    if (duels < 2) continue;
    const intensity = clamp(0.35 + acc.score * 0.09, 0, 0.85);
    const level =
      intensity >= 0.75 ? "Nueva rivalidad" : intensity >= 0.6 ? "Rivalidad caliente" : "Rivalidad en crecimiento";
    result.set(key, {
      a: acc.a,
      b: acc.b,
      score: Number(acc.score.toFixed(2)),
      intensity: Number(intensity.toFixed(3)),
      level,
      reason: rivalryReason(acc),
      counts: acc.counts,
      lastSeason: acc.lastSeason,
    });
  }
  return result;
}

function rivalryReason(acc: Accumulator): string {
  const parts: string[] = [];
  const { titleRaces, finals, knockouts, boundary } = acc.counts;
  if (titleRaces >= 2) {
    const years = [...acc.titleSeasons].sort((x, y) => x - y);
    const consecutive = years.every((y, i) => i === 0 || y === years[i - 1] + 1);
    parts.push(
      consecutive
        ? `se jugaron la liga ${titleRaces} años seguidos`
        : `se jugaron la liga ${titleRaces} veces en pocos años`,
    );
  } else if (titleRaces === 1) {
    parts.push("se jugaron la liga hasta el final");
  }
  if (finals >= 2) parts.push(`se cruzaron en ${finals} finales`);
  else if (finals === 1) parts.push("se cruzaron en una final");
  if (knockouts >= 2) parts.push(`${knockouts} eliminatorias entre ellos`);
  else if (knockouts === 1 && !finals) parts.push("una eliminatoria reciente entre ellos");
  if (boundary >= 1) parts.push("se jugaron el ascenso o el descenso");
  return parts.length ? parts.join(" y ") : "duelos grandes recientes entre ellos";
}

// ---------- Registro activo (como los overrides de liga del save) ----------
let activeRivalries = new Map<string, DynamicRivalry>();
let activeKey = "";

export function setDynamicRivalries(rivalries: Map<string, DynamicRivalry>): void {
  activeRivalries = rivalries;
}

export function dynamicRivalryFor(homeId: string, awayId: string): DynamicRivalry | null {
  if (!homeId || !awayId || homeId === awayId) return null;
  return activeRivalries.get(rivalryPairKey(homeId, awayId)) ?? null;
}

export function activeDynamicRivalries(): DynamicRivalry[] {
  return [...activeRivalries.values()].sort((x, y) => y.score - x.score);
}

/**
 * Refresca el registro desde los archivos del save activo. Barato si no
 * cambió nada: la clave es save + temporada + índice de historial, así
 * que en un salto largo no se parsea ningún archivo de más.
 */
export function refreshDynamicRivalries(
  saveId: string | null | undefined,
  currentSeason: string | null | undefined,
  historyIndex?: { count: number; latestSeason: string } | null,
): void {
  if (!saveId || !currentSeason) {
    activeRivalries = new Map();
    activeKey = "";
    return;
  }
  const key = `${saveId}|${currentSeason}|${historyIndex?.count ?? "?"}|${historyIndex?.latestSeason ?? "?"}`;
  if (key === activeKey) return;
  activeKey = key;
  try {
    activeRivalries = buildDynamicRivalries(listSeasonArchives(saveId), currentSeason);
  } catch {
    activeRivalries = new Map();
  }
}
