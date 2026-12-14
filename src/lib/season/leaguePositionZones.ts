import {
  getPrimaryLeagueForCountry,
  getTeamLeagueId,
  LEAGUES,
} from "@/data/teams";
import type { SaveGame } from "@/lib/store";
import { selectEuropeanParticipants } from "./europeanQualification";
import { DEFAULT_PROMOTION_PYRAMIDS } from "./promotionRelegationCore";
import { getPlayedPromotionPlayoffWinners } from "./promotionPlayoffs";
import { LIBERTADORES_QUOTAS, SUDAMERICANA_QUOTAS } from "@/lib/southAmerica";
import { AFC_QUOTAS } from "@/lib/afc";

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
  | "conference-qualifier";

export const LEAGUE_ZONE_PRESENTATION: Record<LeagueZoneKind, {
  label: string;
  shortLabel: string;
  borderClass: string;
  badgeClass: string;
  dotClass: string;
}> = {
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
};

const ZONE_ORDER: LeagueZoneKind[] = [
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

type StandingTeam = { teamId: string };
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
    let position = 0;
    const libCount = LIBERTADORES_QUOTAS[leagueId] ?? 0;
    const sudCount = SUDAMERICANA_QUOTAS[leagueId] ?? 0;
    for (let i = 0; i < Math.min(libCount, rankedIds.length); i += 1) {
      addZone(zones, rankedIds[position++], "libertadores");
    }
    for (let i = 0; i < Math.min(sudCount, rankedIds.length - position); i += 1) {
      addZone(zones, rankedIds[position++], "sudamericana");
    }
  } else if (league && primaryLeague === leagueId && AFC_QUOTAS[leagueId]) {
    const afcCount = AFC_QUOTAS[leagueId] ?? 0;
    for (let i = 0; i < Math.min(afcCount, rankedIds.length); i += 1) {
      addZone(zones, rankedIds[i], "afc");
    }
  } else if (league && primaryLeague === leagueId) {
    try {
      const european = selectEuropeanParticipants(save);
      // Colorear rangos de puestos, no los clubes que casualmente aparecen en
      // las listas europeas actuales. El número de plazas por competición se
      // calcula para esta liga y luego se aplica a las posiciones de la tabla.
      const participantsForLeague = (ids: readonly string[]) => ids.filter((teamId) => {
        const override = save.teamLeagueOverrides?.[teamId];
        if (override) return override === leagueId;
        // Los participantes de primera división se identifican por su liga
        // base; los cambios de categoría se resuelven mediante overrides.
        return getTeamLeagueId(teamId, save) === leagueId;
      }).length;
      // Plazas por tipo de entrada (directa/clasificatorio) según la lista
      // de acceso; si no hay entrants (snapshot antiguo), contar listas.
      const entrantCount = (competition: string, entry: string) =>
        (european.entrants ?? []).filter((e) =>
          e.competition === competition && e.entry === entry
          && getTeamLeagueId(e.teamId, save) === leagueId).length;
      const hasEntrants = (european.entrants ?? []).length > 0;
      const counts: Array<[LeagueZoneKind, number]> = hasEntrants ? [
        ["champions", entrantCount("ucl", "direct")],
        ["champions-qualifier", entrantCount("ucl", "qualifying")],
        ["europa", entrantCount("uel", "direct")],
        ["europa-qualifier", entrantCount("uel", "qualifying")],
        ["conference", entrantCount("uecl", "direct")],
        ["conference-qualifier", entrantCount("uecl", "qualifying")],
      ] : [
        ["champions", participantsForLeague(european.ucl)],
        ["europa", participantsForLeague(european.uel)],
        ["conference", participantsForLeague(european.uecl)],
      ];
      let position = 0;
      for (const [kind, count] of counts) {
        for (let i = 0; i < Math.min(count, rankedIds.length - position); i += 1) {
          addZone(zones, rankedIds[position++], kind);
        }
      }
    } catch (error) {
      console.warn("No se pudieron calcular las plazas europeas de la tabla:", error);
    }
  }

  const pyramid = DEFAULT_PROMOTION_PYRAMIDS.find((entry) => entry.leagueIds.includes(leagueId));
  if (!pyramid || rankedIds.length === 0) return zones;

  const pyramidIndex = pyramid.leagueIds.indexOf(leagueId);
  // In a lower tier, the first two go up directly. The following places are
  // playoff positions; Germany/France use 3rd place against the upper-tier
  // survival-playoff club instead of a four-team promotion playoff.
  if (pyramidIndex > 0) {
    const directPromotionCount = Math.min(2, rankedIds.length);
    for (let index = 0; index < directPromotionCount; index += 1) {
      addZone(zones, rankedIds[index], "promotion");
    }

    const playoffCount = pyramid.mode === "promotion-playoff"
      ? Math.min(pyramid.playoffCandidates ?? 4, Math.max(0, rankedIds.length - directPromotionCount))
      : Math.min(1, Math.max(0, rankedIds.length - directPromotionCount));
    for (let index = directPromotionCount; index < directPromotionCount + playoffCount; index += 1) {
      addZone(zones, rankedIds[index], "promotion-playoff");
    }

    // A played promotion/survival playoff overrides the projected zone: the
    // team that actually won the tie must remain visibly promoted in the
    // final league table, even though it finished outside the top two.
    const playoffCountryByLowerLeague: Record<string, "España" | "Inglaterra" | "Francia" | "Alemania"> = {
      laliga2: "España",
      championship: "Inglaterra",
      ligue2: "Francia",
      bundesliga2: "Alemania",
    };
    const playoffCountry = playoffCountryByLowerLeague[leagueId];
    if (playoffCountry) {
      const playoffWinnerId = getPlayedPromotionPlayoffWinners(save)[playoffCountry];
      if (playoffWinnerId && rankedIds.includes(playoffWinnerId)) {
        addZone(zones, playoffWinnerId, "promotion-playoff-winner");
      }
    }
  }

  // For divisions that feed a lower tier, mirror the configured actual movement
  // rules: three automatic relegations in Spain/England/Italy, and two plus a
  // survival playoff in Germany/France.
  if (pyramidIndex < pyramid.leagueIds.length - 1) {
    const directRelegationCount = pyramid.mode === "promotion-playoff" ? 3 : 2;
    const relegationStart = Math.max(0, rankedIds.length - directRelegationCount);
    for (let index = relegationStart; index < rankedIds.length; index += 1) {
      addZone(zones, rankedIds[index], "relegation");
    }
    if (pyramid.mode === "relegation-playoff" && rankedIds.length >= 3) {
      addZone(zones, rankedIds[rankedIds.length - 3], "relegation-playoff");
    }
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
    "relegation",
    "relegation-playoff",
    "promotion-playoff-winner",
    "promotion",
    "promotion-playoff",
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
