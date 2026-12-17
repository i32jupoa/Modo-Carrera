import type { Fixture, Standing } from "@/lib/season";
import { teamById } from "@/data/teams";
import { assignFixtureDates, getLeagueRoundTargetDates } from "@/lib/fixtureScheduler";
import { getLeagueProtectedDates } from "@/lib/leagueSchedule";
import { getDomesticSeasonEndDate } from "@/lib/season/calendarFactory";
import {
  computeSplitStandings,
  getNextPhaseFixtures,
  getSplitLeagueFormat,
  hasPhaseFixtures,
  type GeneratedPhaseFixture,
} from "@/lib/leagueFormats/splitFormats";
import {
  computeAccumulatedStandings,
  computeParallelTable,
  computeShortLeagueStandings,
  getNextShortPhaseFixtures,
  getPlannedLeagueTotalRounds,
  getShortLeagueFormat,
  hasShortTournamentFixtures,
  seedParallelHistory,
  SHORT_LEAGUE_IDS,
  type ParallelHistoryState,
} from "@/lib/leagueFormats/shortTournaments";
import {
  computeMlsLeagueStandings,
  getMlsFormat,
  getNextMlsPhaseFixtures,
  hasMlsFixtures,
} from "@/lib/leagueFormats/mlsFormat";

export type PhaseSaveLike = {
  fixtures: Record<string, Fixture[]>;
  standings: Record<string, Standing[]>;
  cupChampion?: Record<string, string | null>;
  cupFixtures?: Record<string, Fixture[]>;
  season?: string;
  calendarSeed?: number;
  teamLeagueOverrides?: Record<string, string>;
  /** Historial de tablas paralelas F3 (promedios/cociente) por liga. */
  leagueParallelTables?: Record<string, ParallelHistoryState>;
};

function seasonStartYear(save: PhaseSaveLike): number {
  const match = save.season?.match(/(\d{4})/);
  return match ? Number(match[1]) : 2026;
}

function teamIdsOf(fixtures: readonly Fixture[]): string[] {
  return [...new Set(fixtures.flatMap((fixture) => [fixture.homeId, fixture.awayId]))];
}

function teamRating(save: PhaseSaveLike, teamId: string): number {
  const team = teamById(teamId, {
    teamLeagueOverrides: save.teamLeagueOverrides ?? {},
  } as never);
  return ((team.att || 0) + (team.mid || 0) + (team.def || 0)) / 3;
}

/**
 * Siembra (por fuerza) el historial paralelo de Paraguay/México si falta o
 * si un club nuevo (ascendido del pool) aún no tiene historial. Solo en
 * calendarios que ya nacieron con formato F3; un save antiguo no se toca
 * hasta el rollover. Devuelve true si cambió algo.
 */
export function ensureParallelTables(save: PhaseSaveLike): boolean {
  let changed = false;
  for (const leagueId of SHORT_LEAGUE_IDS) {
    const fixtures = save.fixtures[leagueId] ?? [];
    if (!hasShortTournamentFixtures(fixtures)) continue;
    const teamIds = teamIdsOf(fixtures);
    const format = getShortLeagueFormat(leagueId, teamIds.length);
    if (!format) continue;
    const existing = save.leagueParallelTables?.[leagueId];
    const seeded = seedParallelHistory(
      format,
      teamIds.map((teamId) => ({ id: teamId, rating: teamRating(save, teamId) })),
      existing,
    );
    const missing = teamIds.some((teamId) => !existing?.entriesByTeam[teamId]?.length);
    if (missing) {
      save.leagueParallelTables = {
        ...(save.leagueParallelTables ?? {}),
        [leagueId]: seeded,
      };
      changed = true;
    }
  }
  return changed;
}

/** Último del cociente mexicano en este momento (excluido de la Liguilla). */
export function cocienteExcludedTeamId(save: PhaseSaveLike, leagueId: string): string | null {
  const fixtures = save.fixtures[leagueId] ?? [];
  const teamIds = teamIdsOf(fixtures);
  const format = getShortLeagueFormat(leagueId, teamIds.length);
  if (!format || format.parallelTable.kind !== "cociente") return null;
  ensureParallelTables(save);
  const accumulated = computeAccumulatedStandings(format, fixtures, teamIds);
  const parallel = computeParallelTable(format, save.leagueParallelTables?.[leagueId], accumulated);
  return parallel[parallel.length - 1]?.teamId ?? null;
}

export function refreshSplitStandings(save: PhaseSaveLike, leagueId: string): boolean {
  const fixtures = save.fixtures[leagueId] ?? [];
  const teamIds = teamIdsOf(fixtures);
  const format = getSplitLeagueFormat(leagueId, teamIds.length);
  if (format && hasPhaseFixtures(fixtures)) {
    save.standings[leagueId] = computeSplitStandings(format, fixtures, teamIds);
    return true;
  }
  const shortFormat = getShortLeagueFormat(leagueId, teamIds.length);
  if (shortFormat && hasShortTournamentFixtures(fixtures)) {
    save.standings[leagueId] = computeShortLeagueStandings(shortFormat, fixtures, teamIds);
    return true;
  }
  // F5 MLS: la clasificación guardada es la tabla general (Shield).
  if (getMlsFormat(leagueId, teamIds.length) && hasMlsFixtures(fixtures)) {
    save.standings[leagueId] = computeMlsLeagueStandings(fixtures, teamIds);
    return true;
  }
  return false;
}

function protectedDatesFor(
  save: PhaseSaveLike,
  leagueId: string,
  generated: readonly GeneratedPhaseFixture[],
): Map<string, Set<string>> {
  const year = seasonStartYear(save);
  const context = save.teamLeagueOverrides
    ? { teamLeagueOverrides: save.teamLeagueOverrides as never }
    : undefined;
  const protectedDates = getLeagueProtectedDates(leagueId as never, year, context);
  const involved = new Set(generated.flatMap((fixture) => [fixture.homeId, fixture.awayId]));
  const add = (teamId: string, date?: string) => {
    if (!date || !involved.has(teamId)) return;
    const dates = protectedDates.get(teamId) ?? new Set<string>();
    dates.add(date);
    protectedDates.set(teamId, dates);
  };
  // De la liga solo protege el último partido de cada equipo: la fase nueva
  // va después de todo lo existente (notBeforeDate) y proteger el historial
  // completo deja sin fechas seguras a fases densas (cuadrangulares F4).
  const lastLeagueDate = new Map<string, string>();
  for (const fixture of save.fixtures[leagueId] ?? []) {
    if (!fixture.date) continue;
    for (const teamId of [fixture.homeId, fixture.awayId]) {
      if (!involved.has(teamId)) continue;
      const current = lastLeagueDate.get(teamId);
      if (!current || fixture.date > current) lastLeagueDate.set(teamId, fixture.date);
    }
  }
  for (const [teamId, date] of lastLeagueDate) add(teamId, date);
  for (const fixture of save.cupFixtures?.[leagueId] ?? []) {
    add(fixture.homeId, fixture.date);
    add(fixture.awayId, fixture.date);
  }
  return protectedDates;
}

function dateGeneratedFixtures(
  save: PhaseSaveLike,
  leagueId: string,
  generated: GeneratedPhaseFixture[],
  existing: readonly Fixture[],
): Fixture[] {
  const firstMatchday = Math.min(...generated.map((fixture) => fixture.matchday));
  const previousDates = existing
    .filter((fixture) => fixture.matchday < firstMatchday && fixture.date)
    .map((fixture) => fixture.date!)
    .sort();
  const lastPrevious = previousDates[previousDates.length - 1];
  const notBeforeDate = lastPrevious
    ? new Date(`${lastPrevious}T00:00:00Z`).getTime() + 86_400_000
    : undefined;
  let dates: Map<string, string>;
  const protectedDates = protectedDatesFor(save, leagueId, generated);
  try {
    // Semifinales/finales a partido único: misma fecha para todas las
    // llaves (el reparto general las desparrama y la final queda sin
    // descanso); van directas al fallback anclado de abajo.
    if (generated.length <= 8 && new Set(generated.map((f) => f.matchday)).size === 1) {
      throw new Error("single-matchday playoff");
    }
    // Fases playoff (cuadrangulares/finales F3/F4, ≤4 partidos por
    // jornada): el reparto semanal las desparramaba hasta el deadline y
    // la final caía en junio; el ancla compacta (+3 días/jornada) es el
    // ritmo real de estas fases. Las fases regulares (>4/jornada, p. ej.
    // Clausura o grupo de campeonato) sí usan el programador semanal.
    const generatedMatchdays = new Set(generated.map((f) => f.matchday)).size;
    if (generated.length / Math.max(1, generatedMatchdays) <= 4) {
      throw new Error("compact playoff phase");
    }
    dates = assignFixtureDates(generated, protectedDates, {
      seasonStartYear: seasonStartYear(save),
      seed: save.calendarSeed,
      plannedTotalRounds: getPlannedLeagueTotalRounds(leagueId, teamIdsOf(existing).length),
      notBeforeDate: notBeforeDate ? new Date(notBeforeDate).toISOString().slice(0, 10) : undefined,
      disableForwardFallback: true,
    });
    // assignFixtureDates ya no lanza: si su mejor fecha derrama tras el
    // cierre doméstico (finales F3/F4 a junio), el ancla de abajo fecha
    // la fase densa dentro de mayo relajando solo la reserva genérica.
    const domesticEnd = getDomesticSeasonEndDate(seasonStartYear(save));
    if ([...dates.values()].some((date) => date > domesticEnd)) {
      throw new Error("phase dates beyond domestic end");
    }
  } catch {
    // Fase densa sin hueco en el reparto por jornadas objetivo (p. ej.
    // cuadrangulares colombianos contra fechas protegidas de copa/
    // continental): fechar jornada a jornada cerca de su fecha objetivo,
    // sin caer en fecha protegida y con descanso 72h entre partidos de liga.
    dates = new Map();
    const dayMs = 86_400_000;
    const iso = (time: number) => new Date(time).toISOString().slice(0, 10);
    const diffDays = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / dayMs);
    const plannedTotal = getPlannedLeagueTotalRounds(leagueId, teamIdsOf(existing).length);
    let targets: string[] = [];
    try {
      targets = plannedTotal
        ? getLeagueRoundTargetDates(leagueId, plannedTotal, seasonStartYear(save))
        : [];
    } catch {
      targets = [];
    }
    // Fechas reales ya ocupadas por cada equipo (último partido de liga y
    // copa): contra estas sí manda el descanso de 72h. Las protegidas
    // genéricas solo vetan el día exacto en este fallback.
    const actualDates = new Map<string, Set<string>>();
    const addActual = (teamId: string, date?: string) => {
      if (!date) return;
      const set = actualDates.get(teamId) ?? new Set<string>();
      set.add(date);
      actualDates.set(teamId, set);
    };
    const lastByTeam = new Map<string, string>();
    for (const fixture of existing) {
      if (!fixture.date) continue;
      for (const teamId of [fixture.homeId, fixture.awayId]) {
        const current = lastByTeam.get(teamId);
        if (!current || fixture.date > current) lastByTeam.set(teamId, fixture.date);
      }
    }
    for (const [teamId, date] of lastByTeam) addActual(teamId, date);
    for (const fixture of save.cupFixtures?.[leagueId] ?? []) {
      addActual(fixture.homeId, fixture.date);
      addActual(fixture.awayId, fixture.date);
    }
    let cursor = (notBeforeDate ?? Date.UTC(seasonStartYear(save), 7, 15)) + 2 * dayMs;
    const matchdays = [...new Set(generated.map((f) => f.matchday))].sort((a, b) => a - b);
    for (const matchday of matchdays) {
      const target = targets[matchday - 1];
      if (target) {
        cursor = Math.max(cursor, Date.parse(`${target}T00:00:00Z`) - 2 * dayMs);
      }
      const fixtures = generated.filter((f) => f.matchday === matchday);
      const involved = new Set(fixtures.flatMap((f) => [f.homeId, f.awayId]));
      let candidate = cursor;
      for (;;) {
        const date = iso(candidate);
        const weekday = new Date(candidate).getUTCDay();
        const safe =
          [0, 1, 2, 3, 5, 6].includes(weekday) &&
          [...involved].every(
            (teamId) =>
              !(
                protectedDates.get(teamId)?.has(date) &&
                ![...(actualDates.get(teamId) ?? [])].includes(date)
              ) &&
              [...(actualDates.get(teamId) ?? [])].every(
                (actualDate) => Math.abs(diffDays(date, actualDate)) >= 3,
              ),
          );
        if (safe) break;
        candidate += dayMs;
      }
      for (const fixture of fixtures) {
        dates.set(fixture.id, iso(candidate));
        addActual(fixture.homeId, iso(candidate));
        addActual(fixture.awayId, iso(candidate));
      }
      cursor = candidate + 3 * dayMs;
    }
  }
  return generated.map((fixture) => ({
    ...fixture,
    league: leagueId as Fixture["league"],
    date: dates.get(fixture.id),
  })) as Fixture[];
}

/**
 * Genera la siguiente fase de una liga con split o torneos cortos si la
 * previa ya terminó y refresca su clasificación. Idempotente y seguro en
 * saves antiguos sin metadatos de fase (no toca nada). Devuelve los
 * fixtures creados.
 */
export function ensureLeaguePhaseFixtures(save: PhaseSaveLike, leagueId: string): Fixture[] {
  const fixtures = save.fixtures[leagueId] ?? [];
  const teamIds = teamIdsOf(fixtures);
  const splitFormat = getSplitLeagueFormat(leagueId, teamIds.length);
  const shortFormat = getShortLeagueFormat(leagueId, teamIds.length);
  if (splitFormat && hasPhaseFixtures(fixtures)) {
    const created: Fixture[] = [];
    // Bucle acotado: split -> final grupo medio -> playoff europeo. Cada paso
    // exige resultados de la fase previa, así que en la práctica crea una fase.
    for (let step = 0; step < 4; step += 1) {
      const current = save.fixtures[leagueId];
      const next = getNextPhaseFixtures(splitFormat, current, teamIds, {
        cupChampionId: save.cupChampion?.[leagueId] ?? null,
      });
      if (next.length === 0) break;
      const dated = dateGeneratedFixtures(save, leagueId, next, current);
      save.fixtures[leagueId] = [...current, ...dated];
      created.push(...dated);
    }
    refreshSplitStandings(save, leagueId);
    return created;
  }
  // F5 MLS: Wild Card -> primera ronda (mejor de 3) -> semifinales ->
  // finales de conferencia -> MLS Cup. Cada paso exige resultados previos.
  if (getMlsFormat(leagueId, teamIds.length) && hasMlsFixtures(fixtures)) {
    const created: Fixture[] = [];
    for (let step = 0; step < 8; step += 1) {
      const current = save.fixtures[leagueId];
      const next = getNextMlsPhaseFixtures(current, teamIds);
      if (next.length === 0) break;
      const dated = dateGeneratedFixtures(save, leagueId, next, current);
      save.fixtures[leagueId] = [...current, ...dated];
      created.push(...dated);
    }
    refreshSplitStandings(save, leagueId);
    return created;
  }
  if (shortFormat && hasShortTournamentFixtures(fixtures)) {
    ensureParallelTables(save);
    const created: Fixture[] = [];
    // Apertura -> Liguilla (cuartos/semis/final) -> Clausura -> Liguilla.
    // Cada paso exige resultados de la fase previa.
    for (let step = 0; step < 16; step += 1) {
      const current = save.fixtures[leagueId];
      const next = getNextShortPhaseFixtures(shortFormat, current, teamIds, {
        excludedTeamId: cocienteExcludedTeamId(save, leagueId),
      });
      if (next.length === 0) break;
      const dated = dateGeneratedFixtures(save, leagueId, next, current);
      save.fixtures[leagueId] = [...current, ...dated];
      created.push(...dated);
    }
    refreshSplitStandings(save, leagueId);
    return created;
  }
  return [];
}

export function ensureAllLeaguePhaseFixtures(
  save: PhaseSaveLike,
  onlyLeagues?: Iterable<string>,
): Fixture[] {
  ensureParallelTables(save);
  const created: Fixture[] = [];
  // En el avance diario solo pueden cambiar de fase las ligas que acaban de
  // jugar (o cuyo campeón de copa se acaba de decidir): recorrer todas las
  // ligas con formato varias veces al día recomputaba clasificaciones
  // enteras sin cambios. Sin filtro (carga, rollover) se procesan todas.
  const leagueIds = onlyLeagues ? [...new Set(onlyLeagues)] : Object.keys(save.fixtures ?? {});
  for (const leagueId of leagueIds) {
    // Fase M (P2): solo las ligas con formato de fases (split F1, torneos
    // cortos F3/F4 o MLS F5) pueden generar fixtures aquí; el resto de
    // ramas de ensureLeaguePhaseFixtures están gateadas por esos formatos
    // y devuelven [] sin efectos. Saltarlas evita recorrer los fixtures de
    // las ~47 ligas en cada carga/jornada. Sin teamCount, los getters solo
    // comprueban si la liga tiene formato, que es el filtro exacto.
    if (
      !getSplitLeagueFormat(leagueId) &&
      !getShortLeagueFormat(leagueId) &&
      !getMlsFormat(leagueId)
    ) {
      continue;
    }
    created.push(...ensureLeaguePhaseFixtures(save, leagueId));
  }
  return created;
}
