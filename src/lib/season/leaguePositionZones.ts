import { getPrimaryLeagueForCountry, getTeamLeagueId, LEAGUES } from "@/data/teams";
import type { SaveGame } from "@/lib/store";
import { selectEuropeanParticipants } from "./europeanQualification";
import {
  boundariesForLowerLeague,
  boundariesForUpperLeague,
  AFC_INELIGIBLE_TEAM_IDS,
} from "@/lib/leagueFormats/playoffFormats";
import { getLeaguePlayoffWinner, getPlayedTieWinners } from "./promotionPlayoffs";
import { LIBERTADORES_QUOTAS, SUDAMERICANA_QUOTAS } from "@/lib/southAmerica";
import { AFC_QUOTAS } from "@/lib/afc";
import { getEuropeanPlayoffWinner, getSplitLeagueFormat } from "@/lib/leagueFormats/splitFormats";
import {
  argentinaContinentalMeritOrder,
  argentinaRelegatedTeamIds,
  colombiaContinentalMeritOrder,
  computeAccumulatedStandings,
  computeParallelCurrentRows,
  computeReclassificationStandings,
  computeParallelTable,
  computeTournamentStandings,
  ecuadorContinentalMeritOrder,
  getShortLeagueFormat,
  getShortTournamentChampions,
  hasShortTournamentFixtures,
  paraguayContinentalMeritOrder,
  seedParallelHistory,
  uruguayChampionAndRunnerUp,
  uruguayContinentalMeritOrder,
} from "@/lib/leagueFormats/shortTournaments";
import { teamById } from "@/data/teams";
import { computeMlsStandings, getMlsFormat, hasMlsFixtures } from "@/lib/leagueFormats/mlsFormat";

export type LeagueZoneKind =
  | "champions"
  | "europa"
  | "conference"
  | "promotion"
  | "promotion-playoff"
  | "promotion-playoff-winner"
  | "relegation"
  | "relegation-playoff"
  | "libertadores"
  | "sudamericana"
  | "afc"
  | "champions-qualifier"
  | "europa-qualifier"
  | "conference-qualifier"
  | "premiers"
  | "finals"
  | "shield"
  | "liguilla"
  | "european-playoff";

export const LEAGUE_ZONE_PRESENTATION: Record<
  LeagueZoneKind,
  {
    label: string;
    shortLabel: string;
    borderClass: string;
    badgeClass: string;
    dotClass: string;
  }
> = {
  champions: {
    label: "Champions League",
    shortLabel: "UCL",
    borderClass: "border-l-sky-500",
    badgeClass: "bg-sky-500/15 text-sky-300",
    dotClass: "bg-sky-500",
  },
  europa: {
    label: "Europa League",
    shortLabel: "UEL",
    borderClass: "border-l-amber-500",
    badgeClass: "bg-amber-500/15 text-amber-300",
    dotClass: "bg-amber-500",
  },
  conference: {
    label: "Conference League",
    shortLabel: "UECL",
    borderClass: "border-l-emerald-500",
    badgeClass: "bg-emerald-500/15 text-emerald-300",
    dotClass: "bg-emerald-500",
  },
  promotion: {
    label: "Ascenso directo",
    shortLabel: "↑",
    borderClass: "border-l-emerald-500",
    badgeClass: "bg-emerald-500/15 text-emerald-300",
    dotClass: "bg-emerald-500",
  },
  "promotion-playoff": {
    label: "Playoff de ascenso",
    shortLabel: "PO↑",
    borderClass: "border-l-lime-500",
    badgeClass: "bg-lime-500/15 text-lime-300",
    dotClass: "bg-lime-500",
  },
  "promotion-playoff-winner": {
    label: "Ascendido por playoff",
    shortLabel: "↑ PO",
    borderClass: "border-l-emerald-400",
    badgeClass: "bg-emerald-500/20 text-emerald-300",
    dotClass: "bg-emerald-400",
  },
  relegation: {
    label: "Descenso directo",
    shortLabel: "↓",
    borderClass: "border-l-destructive",
    badgeClass: "bg-destructive/15 text-destructive",
    dotClass: "bg-destructive",
  },
  "relegation-playoff": {
    label: "Playoff de permanencia",
    shortLabel: "PO↓",
    borderClass: "border-l-orange-500",
    badgeClass: "bg-orange-500/15 text-orange-300",
    dotClass: "bg-orange-500",
  },
  libertadores: {
    label: "Copa Libertadores",
    shortLabel: "LIB",
    borderClass: "border-l-amber-400",
    badgeClass: "bg-amber-400/15 text-amber-300",
    dotClass: "bg-amber-400",
  },
  sudamericana: {
    label: "Copa Sudamericana",
    shortLabel: "SUD",
    borderClass: "border-l-cyan-500",
    badgeClass: "bg-cyan-500/15 text-cyan-300",
    dotClass: "bg-cyan-500",
  },
  afc: {
    label: "AFC Champions League Elite",
    shortLabel: "AFC",
    borderClass: "border-l-red-500",
    badgeClass: "bg-red-500/15 text-red-300",
    dotClass: "bg-red-500",
  },
  "champions-qualifier": {
    label: "Clasificatorio Champions League",
    shortLabel: "UCL Q",
    borderClass: "border-l-sky-300",
    badgeClass: "bg-sky-300/15 text-sky-200",
    dotClass: "bg-sky-300",
  },
  "europa-qualifier": {
    label: "Clasificatorio Europa League",
    shortLabel: "UEL Q",
    borderClass: "border-l-amber-300",
    badgeClass: "bg-amber-300/15 text-amber-200",
    dotClass: "bg-amber-300",
  },
  "conference-qualifier": {
    label: "Clasificatorio Conference League",
    shortLabel: "UECL Q",
    borderClass: "border-l-emerald-300",
    badgeClass: "bg-emerald-300/15 text-emerald-200",
    dotClass: "bg-emerald-300",
  },
  premiers: {
    label: "Premiers Plate",
    shortLabel: "Premiers",
    borderClass: "border-l-amber-400",
    badgeClass: "bg-amber-400/15 text-amber-300",
    dotClass: "bg-amber-400",
  },
  finals: {
    label: "Finals Series / Playoffs",
    shortLabel: "Finals",
    borderClass: "border-l-violet-500",
    badgeClass: "bg-violet-500/15 text-violet-300",
    dotClass: "bg-violet-500",
  },
  shield: {
    label: "Shield",
    shortLabel: "Shield",
    borderClass: "border-l-amber-400",
    badgeClass: "bg-amber-400/15 text-amber-300",
    dotClass: "bg-amber-400",
  },
  liguilla: {
    label: "Liguilla",
    shortLabel: "Liguilla",
    borderClass: "border-l-violet-500",
    badgeClass: "bg-violet-500/15 text-violet-300",
    dotClass: "bg-violet-500",
  },
  "european-playoff": {
    label: "Playoff europeo (plaza UECL)",
    shortLabel: "PO UECL",
    borderClass: "border-l-violet-500",
    badgeClass: "bg-violet-500/15 text-violet-300",
    dotClass: "bg-violet-500",
  },
};

const ZONE_ORDER: LeagueZoneKind[] = [
  "premiers",
  "shield",
  "finals",
  "liguilla",
  "european-playoff",
  "champions",
  "champions-qualifier",
  "libertadores",
  "afc",
  "europa",
  "europa-qualifier",
  "sudamericana",
  "conference",
  "conference-qualifier",
  "promotion",
  "promotion-playoff",
  "promotion-playoff-winner",
  "relegation-playoff",
  "relegation",
];

type StandingTeam = { teamId: string; position?: number };
export type LeaguePositionZoneMap = Map<string, LeagueZoneKind[]>;

function addZone(zones: LeaguePositionZoneMap, teamId: string, kind: LeagueZoneKind): void {
  const existing = zones.get(teamId) ?? [];
  if (!existing.includes(kind)) zones.set(teamId, [...existing, kind]);
}

/**
 * Calculates the current projected qualification/movement zones for one table.
 * European places are sourced from the same qualification engine as the
 * season rollover; promotions/relegations come from the configured pyramids.
 * A team can carry more than one status (e.g. a cup winner sitting in a drop
 * zone), so callers should not collapse this map to a single category.
 */
export function getLeaguePositionZones(
  save: SaveGame,
  leagueId: string,
  standings: readonly StandingTeam[],
): LeaguePositionZoneMap {
  const zones: LeaguePositionZoneMap = new Map();
  const rankedIds = standings.map((row) => row.teamId);

  const league = LEAGUES[leagueId];
  const primaryLeague = league?.country ? getPrimaryLeagueForCountry(league.country) : undefined;
  // Ligas sudamericanas: plazas Libertadores/Sudamericana por cuota de la liga.
  if (league && primaryLeague === leagueId && LIBERTADORES_QUOTAS[leagueId]) {
    const libCount = LIBERTADORES_QUOTAS[leagueId] ?? 0;
    const sudCount = SUDAMERICANA_QUOTAS[leagueId] ?? 0;
    // F3: cascada real paraguaya (campeones + copa + acumulativa) y cupos
    // ecuatorianos solo desde la fase final 6/4/6.
    let meritOrder = rankedIds;
    const leagueFixtures = save.fixtures?.[leagueId as never] ?? [];
    const shortFormat = getShortLeagueFormat(leagueId, rankedIds.length);
    if (shortFormat && hasShortTournamentFixtures(leagueFixtures)) {
      const champions = getShortTournamentChampions(shortFormat, leagueFixtures, rankedIds);
      const championOf = (id: string) =>
        champions.find((c) => c.tournamentId === id)?.championId ?? null;
      const cupChampionId = save.cupChampion?.[leagueId as never] ?? null;
      const accumulatedIds = computeAccumulatedStandings(
        shortFormat,
        leagueFixtures,
        rankedIds,
      ).map((row) => row.teamId);
      meritOrder =
        shortFormat.kind === "argentina"
          ? argentinaContinentalMeritOrder({
              aperturaChampionId: championOf("apertura"),
              clausuraChampionId: championOf("clausura"),
              cupChampionId,
              annualTeamIds: accumulatedIds,
            })
          : shortFormat.kind === "colombia"
            ? colombiaContinentalMeritOrder({
                aperturaChampionId: championOf("apertura"),
                clausuraChampionId: championOf("clausura"),
                cupChampionId,
                reclassificationTeamIds: computeReclassificationStandings(
                  shortFormat,
                  leagueFixtures,
                  rankedIds,
                ).map((row) => row.teamId),
              })
            : shortFormat.kind === "uruguay"
              ? uruguayContinentalMeritOrder({
                  ...uruguayChampionAndRunnerUp(shortFormat, leagueFixtures, rankedIds),
                  intermedioChampionId: championOf("intermedio"),
                  aperturaChampionId: championOf("apertura"),
                  clausuraChampionId: championOf("clausura"),
                  cupChampionId,
                  annualTeamIds: accumulatedIds,
                })
              : paraguayContinentalMeritOrder({
                  aperturaChampionId: championOf("apertura"),
                  clausuraChampionId: championOf("clausura"),
                  cupChampionId,
                  accumulatedTeamIds: accumulatedIds,
                });
    } else if (leagueId === "ligaproecuador") {
      meritOrder = ecuadorContinentalMeritOrder({
        finalTeamIds: rankedIds,
        cupChampionId: save.cupChampion?.[leagueId as never] ?? null,
      });
    }
    let position = 0;
    for (let i = 0; i < Math.min(libCount, meritOrder.length); i += 1) {
      addZone(zones, meritOrder[position++], "libertadores");
    }
    for (let i = 0; i < Math.min(sudCount, meritOrder.length - position); i += 1) {
      addZone(zones, meritOrder[position++], "sudamericana");
    }
  } else if (league && primaryLeague === leagueId && AFC_QUOTAS[leagueId]) {
    const afcCount = AFC_QUOTAS[leagueId] ?? 0;
    let assigned = 0;
    for (const teamId of rankedIds) {
      if (assigned >= afcCount) break;
      // Auckland/Wellington inelegibles AFC: la plaza corre al siguiente.
      if (leagueId === "aleague" && AFC_INELIGIBLE_TEAM_IDS.has(teamId)) continue;
      addZone(zones, teamId, "afc");
      assigned += 1;
    }
  } else if (league && primaryLeague === leagueId) {
    try {
      const european = selectEuropeanParticipants(save);
      // Colorear rangos de puestos, no los clubes que casualmente aparecen en
      // las listas europeas actuales. El número de plazas por competición se
      // calcula para esta liga y luego se aplica a las posiciones de la tabla.
      const participantsForLeague = (ids: readonly string[]) =>
        ids.filter((teamId) => {
          const override = save.teamLeagueOverrides?.[teamId];
          if (override) return override === leagueId;
          // Los participantes de primera división se identifican por su liga
          // base; los cambios de categoría se resuelven mediante overrides.
          return getTeamLeagueId(teamId, save) === leagueId;
        }).length;
      // Plazas por tipo de entrada (directa/clasificatorio) según la lista
      // de acceso; si no hay entrants (snapshot antiguo), contar listas.
      const entrantCount = (competition: string, entry: string) =>
        (european.entrants ?? []).filter(
          (e) =>
            e.competition === competition &&
            e.entry === entry &&
            getTeamLeagueId(e.teamId, save) === leagueId,
        ).length;
      const hasEntrants = (european.entrants ?? []).length > 0;
      const counts: Array<[LeagueZoneKind, number]> = hasEntrants
        ? [
            ["champions", entrantCount("ucl", "direct")],
            ["champions-qualifier", entrantCount("ucl", "qualifying")],
            ["europa", entrantCount("uel", "direct")],
            ["europa-qualifier", entrantCount("uel", "qualifying")],
            ["conference", entrantCount("uecl", "direct")],
            ["conference-qualifier", entrantCount("uecl", "qualifying")],
          ]
        : [
            ["champions", participantsForLeague(european.ucl)],
            ["europa", participantsForLeague(european.uel)],
            ["conference", participantsForLeague(european.uecl)],
          ];
      let position = 0;
      const totalEuropeanSlots = counts.reduce((sum, [, count]) => sum + count, 0);
      const splitFormat = getSplitLeagueFormat(leagueId);
      const playoffWinner = splitFormat?.europeanPlayoff
        ? getEuropeanPlayoffWinner(
            splitFormat,
            save.fixtures?.[leagueId] ?? [],
            rankedIds,
            save.cupChampion?.[leagueId] ?? null,
          )
        : leagueId === "eredivisie"
          ? getLeaguePlayoffWinner(save, "eredivisie-europe")
          : null;
      for (const [kind, count] of counts) {
        for (let i = 0; i < Math.min(count, rankedIds.length - position); i += 1) {
          const isLastEuropeanSlot = position === totalEuropeanSlots - 1;
          const teamId =
            isLastEuropeanSlot &&
            playoffWinner &&
            !rankedIds.slice(0, position).includes(playoffWinner)
              ? playoffWinner
              : rankedIds[position];
          addZone(zones, teamId, kind);
          position += 1;
        }
      }
    } catch (error) {
      console.warn("No se pudieron calcular las plazas europeas de la tabla:", error);
    }
  }

  // Ligas con split (F1): zonas de descenso y playoff de permanencia reales.
  const splitFormat = getSplitLeagueFormat(leagueId);
  if (splitFormat) {
    standings.forEach((row, index) => {
      const position = row.position ?? index + 1;
      if (splitFormat.relegationPositions.includes(position))
        addZone(zones, row.teamId, "relegation");
      if (splitFormat.relegationPlayoffPositions.includes(position)) {
        addZone(zones, row.teamId, "relegation-playoff");
      }
    });
  }

  // Fronteras F2: ascensos, playoffs y descensos reales de cada liga
  // (incluida la división pool simulada si el usuario juega en ella).
  const tieWinners = getPlayedTieWinners(save);
  for (const boundary of boundariesForLowerLeague(leagueId)) {
    for (let position = 1; position <= boundary.directUp; position += 1) {
      if (rankedIds[position - 1]) addZone(zones, rankedIds[position - 1], "promotion");
    }
    for (const position of boundary.promotionPlayoff?.candidatePositions ?? []) {
      if (rankedIds[position - 1]) addZone(zones, rankedIds[position - 1], "promotion-playoff");
    }
    for (const tie of boundary.survivalTies ?? []) {
      if (tie.lowerPosition && rankedIds[tie.lowerPosition - 1]) {
        addZone(zones, rankedIds[tie.lowerPosition - 1], "promotion-playoff");
      }
    }
    const winnerId = tieWinners[`${boundary.id}:promotion`];
    if (winnerId && rankedIds.includes(winnerId)) {
      addZone(zones, winnerId, "promotion-playoff-winner");
    }
    // Ganador del playoff de permanencia: si es el club de la división
    // inferior (está en esta tabla), asciende y se marca como tal.
    for (const tie of boundary.survivalTies ?? []) {
      const survivalWinnerId = tieWinners[`${boundary.id}:survival:${tie.upperPosition}`];
      if (survivalWinnerId && rankedIds.includes(survivalWinnerId)) {
        addZone(zones, survivalWinnerId, "promotion-playoff-winner");
      }
    }
  }
  for (const boundary of boundariesForUpperLeague(leagueId)) {
    // Paraguay F3: la zona de descenso es la de promedios, no la acumulativa.
    if (
      !["paraguayprimera-pool", "lpf-pool", "ligabetplay-pool", "uruguayprimera-pool"].includes(
        boundary.id,
      )
    ) {
      for (let index = 0; index < boundary.directDown; index += 1) {
        const teamId = rankedIds[rankedIds.length - 1 - index];
        if (teamId) addZone(zones, teamId, "relegation");
      }
    }
    for (const tie of boundary.survivalTies ?? []) {
      const teamId = rankedIds[tie.upperPosition - 1];
      if (teamId) addZone(zones, teamId, "relegation-playoff");
    }
    if (
      boundary.internalRelegationPlayoff &&
      !boundary.internalRelegationPlayoff.onlyIfLevelOnPoints
    ) {
      for (const position of boundary.internalRelegationPlayoff.positions) {
        const teamId = rankedIds[position - 1];
        if (teamId) addZone(zones, teamId, "relegation-playoff");
      }
    }
  }

  // Playoffs internos de liga.
  if (leagueId === "aleague" && rankedIds.length >= 6) {
    addZone(zones, rankedIds[0], "premiers");
    for (let position = 1; position <= 6; position += 1) {
      addZone(zones, rankedIds[position - 1], "finals");
    }
  }
  if (leagueId === "isl" && rankedIds.length >= 6) {
    addZone(zones, rankedIds[0], "shield");
    for (let position = 1; position <= 6; position += 1) {
      addZone(zones, rankedIds[position - 1], "finals");
    }
  }
  // Torneos cortos F3: descenso por promedios (Paraguay) y Liguilla (México).
  const shortLeagueFixtures = save.fixtures?.[leagueId as never] ?? [];
  const shortLeagueFormat = getShortLeagueFormat(leagueId, rankedIds.length);
  if (shortLeagueFormat && hasShortTournamentFixtures(shortLeagueFixtures)) {
    const accumulated = computeAccumulatedStandings(
      shortLeagueFormat,
      shortLeagueFixtures,
      rankedIds,
    );
    const history = seedParallelHistory(
      shortLeagueFormat,
      rankedIds.map((teamId) => {
        const team = teamById(teamId, {
          teamLeagueOverrides: save.teamLeagueOverrides ?? {},
        } as never);
        return {
          id: teamId,
          rating: ((team.att || 0) + (team.mid || 0) + (team.def || 0)) / 3,
        };
      }),
      save.leagueParallelTables?.[leagueId],
    );
    const parallel = computeParallelTable(
      shortLeagueFormat,
      history,
      computeParallelCurrentRows(shortLeagueFormat, shortLeagueFixtures, rankedIds),
    );
    if (shortLeagueFormat.parallelTable.kind === "promedios") {
      const relegated =
        shortLeagueFormat.kind === "argentina"
          ? argentinaRelegatedTeamIds(accumulated, parallel)
          : parallel.slice(-shortLeagueFormat.relegationCount).map((row) => row.teamId);
      for (const teamId of relegated) addZone(zones, teamId, "relegation");
    } else {
      // Liguilla del torneo en curso: ocho primeros sin el último del
      // cociente (su plaza corre al siguiente).
      const excludedId = parallel[parallel.length - 1]?.teamId;
      const clausuraStarted = shortLeagueFixtures.some(
        (fixture) => fixture.phaseId === "clausura" && fixture.result,
      );
      const table = computeTournamentStandings(
        shortLeagueFormat,
        shortLeagueFixtures,
        rankedIds,
        clausuraStarted ? "clausura" : "apertura",
      );
      for (const row of table.filter((entry) => entry.teamId !== excludedId).slice(0, 8)) {
        addZone(zones, row.teamId, "liguilla");
      }
    }
  }
  // MLS F5: Shield al líder general y playoffs al top-9 de cada
  // conferencia (no al top-18 general). Sin descenso.
  const mlsFixtures = save.fixtures?.[leagueId as never] ?? [];
  if (getMlsFormat(leagueId, rankedIds.length) && hasMlsFixtures(mlsFixtures)) {
    if (rankedIds[0]) addZone(zones, rankedIds[0], "shield");
    for (const conference of ["east", "west"] as const) {
      for (const row of computeMlsStandings(mlsFixtures, rankedIds, conference).slice(0, 9)) {
        addZone(zones, row.teamId, "finals");
      }
    }
  }
  if (leagueId === "eredivisie" && rankedIds.length >= 8) {
    const cupChampion = save.cupChampion?.eredivisie ?? null;
    const candidates = rankedIds
      .slice(4)
      .filter((teamId) => teamId !== cupChampion)
      .slice(0, 4);
    for (const teamId of candidates) addZone(zones, teamId, "european-playoff");
  }

  return zones;
}

export function orderedLeagueZoneKinds(zones: LeaguePositionZoneMap): LeagueZoneKind[] {
  const present = new Set<LeagueZoneKind>();
  for (const kinds of zones.values()) for (const kind of kinds) present.add(kind);
  return ZONE_ORDER.filter((kind) => present.has(kind));
}

/** The most important row edge when a team qualifies for one place but is also in a movement zone. */
export function primaryLeagueZone(kinds: readonly LeagueZoneKind[]): LeagueZoneKind | null {
  const priority: LeagueZoneKind[] = [
    "premiers",
    "shield",
    "relegation",
    "relegation-playoff",
    "promotion-playoff-winner",
    "promotion",
    "promotion-playoff",
    "finals",
    "liguilla",
    "european-playoff",
    "champions",
    "champions-qualifier",
    "libertadores",
    "afc",
    "europa",
    "europa-qualifier",
    "sudamericana",
    "conference",
    "conference-qualifier",
  ];
  return priority.find((kind) => kinds.includes(kind)) ?? null;
}
