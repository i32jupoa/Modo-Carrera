import { SPLIT_LEAGUE_IDS } from "../leagueFormats/splitFormats.ts";
import {
  getAllTeamsIncludingPool,
  getPrimaryLeagueForCountry,
  getTeamLeagueId,
  LEAGUES,
  type LeagueId,
  type TeamLeagueContext,
} from "@/data/teams";
import { initCup } from "@/lib/cups";
import {
  emptyStandings,
  generateLeagueFixtures,
  sortStandings,
  type Fixture,
  type Standing,
} from "@/lib/season";
import { getSeasonStartYear } from "@/lib/season/calendarFactory";
import { assignFixtureDates } from "@/lib/fixtureScheduler";
import { warnOnce } from "@/lib/fixtureFallback";
import { getLeagueProtectedDates } from "@/lib/leagueSchedule";
import { faseLProtectedDates, type FaseLQualification } from "@/lib/faseL";
import type { SaveGame } from "@/lib/store";
import {
  calculatePromotionRelegation,
  type PromotionRelegationResult,
} from "./promotionRelegationCore";
import { getLeaguePlayoffWinner, getPlayedTieWinners } from "./promotionPlayoffs";
import { isPoolLeagueId } from "@/lib/leagueFormats/playoffFormats";
import {
  argentinaRelegatedTeamIds,
  computeAccumulatedStandings,
  computeParallelCurrentRows,
  computeParallelTable,
  getPlannedLeagueTotalRounds,
  getShortLeagueFormat,
  hasShortTournamentFixtures,
  parallelRelegatedTeamIds,
  seedParallelHistory,
} from "@/lib/leagueFormats/shortTournaments";

export type PromotionRelegationSaveView = Pick<
  SaveGame,
  "season" | "calendarSeed" | "standings" | "teamLeagueOverrides"
> &
  Partial<Pick<SaveGame, "cupFixtures" | "fixtures" | "leagueParallelTables">>;

/**
 * ¿Este save ya juega con formato F2? Los calendarios generados tras F2
 * llevan metadatos de fase también en ligas sin split; un save anterior
 * conserva el formato legacy hasta el rollover que genera el calendario F2.
 */
export function saveUsesF2Format(save: Partial<Pick<SaveGame, "fixtures">>): boolean {
  const fixtures = save.fixtures ?? {};
  for (const leagueId of ["championship", "premier", "laliga", "eredivisie"]) {
    const list = fixtures[leagueId as LeagueId];
    if (Array.isArray(list) && list.length > 0) {
      return list.some((fixture) => Boolean(fixture.phaseId));
    }
  }
  for (const [leagueId, list] of Object.entries(fixtures)) {
    if (SPLIT_LEAGUE_IDS.includes(leagueId) || !Array.isArray(list) || list.length === 0) continue;
    return list.some((fixture) => Boolean(fixture.phaseId));
  }
  // Sin fixtures (tests/rollover parcial): asumir formato vigente.
  return true;
}

/**
 * Reordena las clasificaciones guardadas con la cadena de desempates de cada
 * liga y asigna posición final. Lo leen movimientos, plazas continentales,
 * premios e historial en el rollover. El spareggio por el título y la
 * definición chilena intercambian 1º/2º según el ganador del partido.
 */
export function refreshSaveStandingsOrder(
  save: Pick<SaveGame, "standings"> & Partial<Pick<SaveGame, "fixtures" | "cupFixtures">>,
): void {
  for (const [leagueId, rows] of Object.entries(save.standings ?? {})) {
    if (!Array.isArray(rows) || rows.length === 0) continue;
    const fixtures = save.fixtures?.[leagueId as LeagueId] ?? [];
    const sorted = sortStandings(
      rows.map((row) => ({ ...row, position: undefined })),
      leagueId,
      fixtures,
    );
    // Split F1: la posición bloqueada ya viene en las filas originales.
    const hadBlockedPositions = rows.every((row) => row.position != null);
    const ordered = hadBlockedPositions
      ? [...rows].sort((a, b) => (a.position ?? 0) - (b.position ?? 0))
      : sorted;
    save.standings[leagueId as LeagueId] = ordered.map((row, index) => ({
      ...row,
      position: index + 1,
    }));
  }
  const swapTopTwo = (leagueId: string, winnerId: string | null) => {
    if (!winnerId) return;
    const rows = save.standings?.[leagueId as LeagueId];
    if (!rows || rows.length < 2) return;
    if (rows[1]?.teamId === winnerId && rows[0]?.teamId !== winnerId) {
      const [first, second, ...rest] = rows;
      save.standings[leagueId as LeagueId] = [
        { ...second, position: 1 },
        { ...first, position: 2 },
        ...rest,
      ];
    }
  };
  swapTopTwo("seriea", getLeaguePlayoffWinner(save as never, "seriea-title-spareggio"));
  swapTopTwo("chileprimera", getLeaguePlayoffWinner(save as never, "chile-definition"));
}

/** Calculate the next tier movements from one career's final league tables. */
export function calculateSavePromotionRelegation(
  save: PromotionRelegationSaveView,
): PromotionRelegationResult {
  const seasonStartYear = getSeasonStartYear(save.season);
  const overrides = save.teamLeagueOverrides ?? {};
  const teams = getAllTeamsIncludingPool({ teamLeagueOverrides: {} }).map((team) => ({
    id: team.id,
    name: team.name,
    leagueId: overrides[team.id] ?? team.league,
    att: team.att,
    mid: team.mid,
    def: team.def,
  }));
  // F3/F4: descienden por promedios (Paraguay, Colombia, Uruguay) y en
  // Argentina último de promedios + último de la anual. Solo con calendario
  // de torneos cortos; un save antiguo conserva el descenso por posición
  // hasta el rollover que estrena el formato.
  const relegationOverrides: Record<string, string[]> = {};
  const ratingOf = new Map(
    teams.map((team) => [team.id, (team.att + team.mid + team.def) / 3] as const),
  );
  for (const leagueId of ["paraguayprimera", "lpf", "ligabetplay", "uruguayprimera"]) {
    const fixtures = save.fixtures?.[leagueId as LeagueId] ?? [];
    const rows = save.standings?.[leagueId as LeagueId] ?? [];
    const format = getShortLeagueFormat(leagueId, rows.length);
    if (!format || !hasShortTournamentFixtures(fixtures)) continue;
    if (!rows.some((row) => row.played > 0)) continue;
    const teamIds = rows.map((row) => row.teamId);
    const history = seedParallelHistory(
      format,
      teamIds.map((id) => ({ id, rating: ratingOf.get(id) ?? 65 })),
      save.leagueParallelTables?.[leagueId],
    );
    const parallel = computeParallelTable(
      format,
      history,
      computeParallelCurrentRows(format, fixtures, teamIds),
    );
    relegationOverrides[`${leagueId}-pool`] =
      format.kind === "argentina"
        ? argentinaRelegatedTeamIds(
            computeAccumulatedStandings(format, fixtures, teamIds),
            parallel,
          )
        : parallelRelegatedTeamIds(format, parallel);
  }
  return calculatePromotionRelegation({
    seasonStartYear,
    seed:
      Number.isSafeInteger(save.calendarSeed) && Number(save.calendarSeed) >= 0
        ? Number(save.calendarSeed)
        : 1,
    teams,
    standings: save.standings ?? {},
    tieWinners: save.cupFixtures ? getPlayedTieWinners(save as never) : {},
    relegationOverrides,
    formatVersion: saveUsesF2Format(save) ? "f2" : "legacy",
  });
}


/**
 * Movimiento vacío de emergencia: si el cálculo de ascensos/descensos
 * fallara, la temporada cambia igual con las mismas ligas (nunca se
 * revierte el rollover por ello).
 */
export function fallbackPromotionRelegationResult(
  save: Pick<SaveGame, "season">,
): PromotionRelegationResult {
  const seasonStartYear = getSeasonStartYear(save.season);
  return {
    seasonStartYear,
    nextSeasonStartYear: seasonStartYear + 1,
    movements: [],
    promotedByLeague: {},
    relegatedByLeague: {},
    playoffTies: [],
    skippedPyramids: [],
  };
}

/**
 * Apply only the league-assignment changes from a calculated result. This is
 * intentionally separate from the full rollover pipeline so season closing can
 * archive the previous tables before resetting fixtures/standings.
 */
export function applyPromotionRelegationAssignments(
  save: Pick<SaveGame, "teamLeagueOverrides">,
  result: PromotionRelegationResult,
): Record<string, LeagueId> {
  const overrides: Record<string, LeagueId> = { ...(save.teamLeagueOverrides ?? {}) };
  const staticLeagueByTeam = new Map(
    getAllTeamsIncludingPool({ teamLeagueOverrides: {} }).map(
      (team) => [team.id, team.league] as const,
    ),
  );
  for (const movement of result.movements) {
    const baseLeague = staticLeagueByTeam.get(movement.teamId);
    if (!baseLeague) continue;
    if (movement.toLeague === baseLeague) delete overrides[movement.teamId];
    else overrides[movement.teamId] = movement.toLeague as LeagueId;
  }
  return overrides;
}

/** Useful for callers that need to know the effective league without cloning a team. */
export function effectiveLeagueAfterMovements(
  teamId: string,
  overrides: Readonly<Record<string, string>> | undefined,
  result: PromotionRelegationResult,
): string | null {
  const movement = result.movements.find((entry) => entry.teamId === teamId);
  return movement?.toLeague ?? overrides?.[teamId] ?? null;
}

export type NextSeasonDomesticState = {
  teamLeagueOverrides: Record<string, LeagueId>;
  myLeague: LeagueId;
  fixtures: Record<LeagueId, Fixture[]>;
  standings: Record<LeagueId, Standing[]>;
  currentMatchday: Record<LeagueId, number>;
  cupFixtures: Record<LeagueId, Fixture[]>;
  cupChampion: Record<LeagueId, string | null>;
  cupDrawPending: null;
};

/**
 * Build the domestic competition state for the next season after calculating
 * promotions/relegations. This pure-ish preparation helper does not mutate the
 * incoming SaveGame and is intended for the season-rollover transaction added
 * in the next phase.
 *
 * Si el equipo del usuario desciende a una división pool sin segunda jugable,
 * la división pool se materializa como «segunda simulada» jugable esa
 * temporada: fixtures y clasificación propios contra los clubes reales del
 * pool y los demás descendidos, con ascenso de vuelta por la misma frontera.
 */
export function prepareNextSeasonDomesticState(
  save: Pick<
    SaveGame,
    "season" | "calendarSeed" | "standings" | "teamLeagueOverrides" | "myTeamId"
  >,
  movementResult?: PromotionRelegationResult,
  europeanQualification?: { ucl?: string[]; uel?: string[]; uecl?: string[] },
  faseLQualification?: FaseLQualification | null,
): NextSeasonDomesticState {
  if (!movementResult) {
    try {
      movementResult = calculateSavePromotionRelegation(save);
    } catch (error) {
      warnOnce(
        "prepare-domestic:movements",
        "[prepare-domestic] cálculo de ascensos/descensos falló; la temporada cambia con las mismas ligas.",
        error,
      );
      movementResult = fallbackPromotionRelegationResult(save);
    }
  }
  const teamLeagueOverrides = applyPromotionRelegationAssignments(save, movementResult);
  const teamContext: TeamLeagueContext = { teamLeagueOverrides };
  const seed =
    Number.isSafeInteger(save.calendarSeed) && Number(save.calendarSeed) >= 0
      ? Number(save.calendarSeed)
      : 1;
  const seasonStartYear =
    Number.isInteger(movementResult.nextSeasonStartYear) &&
    movementResult.nextSeasonStartYear >= 1900
      ? movementResult.nextSeasonStartYear
      : getSeasonStartYear(save.season) + 1;
  // Nunca bloquear el rollover por una liga inválida: se conserva la liga
  // actual del club (sin movimientos) y, en último extremo, la primera.
  let myLeague = getTeamLeagueId(save.myTeamId, teamContext) as LeagueId | null;
  if (!myLeague || (!LEAGUES[myLeague] && !isPoolLeagueId(myLeague))) {
    warnOnce(
      "prepare-domestic:my-league",
      `[prepare-domestic] liga del usuario inválida (${String(myLeague)}); se conserva su liga actual sin bloquear el cambio de temporada.`,
    );
    myLeague =
      (getTeamLeagueId(save.myTeamId, {
        teamLeagueOverrides: save.teamLeagueOverrides ?? {},
      }) as LeagueId | null) ?? (Object.keys(LEAGUES)[0] as LeagueId);
  }
  const leagueIds = Object.keys(LEAGUES) as LeagueId[];
  if (isPoolLeagueId(myLeague) && !leagueIds.includes(myLeague)) {
    leagueIds.push(myLeague);
  }

  const fixtures: Record<LeagueId, Fixture[]> = {} as Record<LeagueId, Fixture[]>;
  const standings: Record<LeagueId, Standing[]> = {} as Record<LeagueId, Standing[]>;
  const currentMatchday: Record<LeagueId, number> = {} as Record<LeagueId, number>;

  const entrantsEarly = Array.isArray((europeanQualification as any)?.entrants)
    ? ((europeanQualification as any).entrants as any[])
    : [];
  const europeanTeamIds = [
    ...new Set(
      [
        ...(Array.isArray(europeanQualification?.ucl) ? europeanQualification.ucl : []),
        ...(Array.isArray(europeanQualification?.uel) ? europeanQualification.uel : []),
        ...(Array.isArray(europeanQualification?.uecl) ? europeanQualification.uecl : []),
        ...entrantsEarly.map((entrant) => entrant?.teamId),
      ].filter((teamId): teamId is string => typeof teamId === "string" && teamId.length > 0),
    ),
  ];

  // Reservas Fase L y pools europeos: una sola vez, no por liga (47×).
  let faseLReservations = new Map<string, Set<string>>();
  try {
    faseLReservations = faseLProtectedDates(faseLQualification, seasonStartYear);
  } catch (error) {
    warnOnce(
      "prepare-domestic:fase-l-protected",
      "[prepare-domestic] reservas Fase L no aplicadas; se continúa sin ellas.",
      error,
    );
  }
  const entrants = entrantsEarly;
  const europeanPools = {
    ucl: [
      ...(Array.isArray(europeanQualification?.ucl) ? europeanQualification.ucl : []),
      ...entrants.filter((e) => e?.competition === "ucl").map((e) => e.teamId),
    ],
    uel: [
      ...(Array.isArray(europeanQualification?.uel) ? europeanQualification.uel : []),
      ...entrants.filter((e) => e?.competition === "uel").map((e) => e.teamId),
    ],
    uecl: [
      ...(Array.isArray(europeanQualification?.uecl) ? europeanQualification.uecl : []),
      ...entrants.filter((e) => e?.competition === "uecl").map((e) => e.teamId),
    ],
  };

  for (const leagueId of leagueIds) {
    // Aislamiento por liga: una liga que falle al generar/fechar no puede
    // revertir el rollover; sale con fechas ancladas y el resto intacto.
    try {
      const rawFixtures = generateLeagueFixtures(leagueId, {
        seasonStartYear,
        seed,
        teamLeagueOverrides,
      });
      let cupReservations = new Map<string, Set<string>>();
      try {
        cupReservations = getLeagueProtectedDates(
          leagueId,
          seasonStartYear,
          teamContext,
          europeanPools,
        );
      } catch (error) {
        warnOnce(
          `prepare-domestic:protected:${leagueId}`,
          `[prepare-domestic] ${leagueId}: reservas de copa/continental no aplicadas; se fecha sin ellas.`,
          error,
        );
      }
      for (const [teamId, dates] of faseLReservations) {
        const existing = cupReservations.get(teamId) ?? new Set<string>();
        for (const date of dates) existing.add(date);
        cupReservations.set(teamId, existing);
      }
      const dateMap = assignFixtureDates(rawFixtures, cupReservations, {
        seasonStartYear,
        seed,
        teamLeagueOverrides,
        europeanTeamIds,
        plannedTotalRounds: getPlannedLeagueTotalRounds(
          leagueId,
          new Set(rawFixtures.flatMap((fixture) => [fixture.homeId, fixture.awayId])).size,
        ),
      });
      fixtures[leagueId] = rawFixtures.map((fixture) => ({
        ...fixture,
        date: dateMap.get(fixture.id),
      }));
    } catch (error) {
      warnOnce(
        `prepare-domestic:league:${leagueId}`,
        `[prepare-domestic] ${leagueId}: fallo al preparar la liga; fechas ancladas sin bloquear el cambio de temporada.`,
        error,
      );
      try {
        const rawFixtures = generateLeagueFixtures(leagueId, {
          seasonStartYear,
          seed,
          teamLeagueOverrides,
        });
        const dateMap = assignFixtureDates(rawFixtures, undefined, { seasonStartYear, seed });
        fixtures[leagueId] = rawFixtures.map((fixture) => ({
          ...fixture,
          date: dateMap.get(fixture.id),
        }));
      } catch {
        fixtures[leagueId] = [];
      }
    }
    try {
      standings[leagueId] = emptyStandings(leagueId, teamContext as never);
    } catch (error) {
      warnOnce(
        `prepare-domestic:standings:${leagueId}`,
        `[prepare-domestic] ${leagueId}: clasificación inicial vacía sin bloquear.`,
        error,
      );
      standings[leagueId] = [];
    }
    currentMatchday[leagueId] = 1;
  }

  const cupFixtures: Record<LeagueId, Fixture[]> = {} as Record<LeagueId, Fixture[]>;
  const cupChampion: Record<LeagueId, string | null> = {} as Record<LeagueId, string | null>;
  const countries = new Set(
    Object.values(LEAGUES)
      .map((league) => league.country)
      .filter((country): country is string => Boolean(country)),
  );

  for (const country of countries) {
    const primaryLeague = getPrimaryLeagueForCountry(country) as LeagueId | undefined;
    if (!primaryLeague) continue;
    try {
      const cup = initCup(country, seasonStartYear, teamContext);
      (cupFixtures as Record<string, unknown>)[`${primaryLeague}_structure`] = cup.structure;
    } catch (error) {
      warnOnce(
        `prepare-domestic:cup:${country}`,
        `[prepare-domestic] copa de ${country} sin estructura inicial; se continúa el cambio de temporada.`,
        error,
      );
    }
    cupFixtures[primaryLeague] = [];
    cupChampion[primaryLeague] = null;
  }

  return {
    teamLeagueOverrides,
    myLeague,
    fixtures,
    standings,
    currentMatchday,
    cupFixtures,
    cupChampion,
    cupDrawPending: null,
  };
}
