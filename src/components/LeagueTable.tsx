import { Fragment, useEffect, useMemo, useState } from "react";
import { Trophy } from "lucide-react";
import { usePlayersStore } from "@/store/playersStore";
import { LEAGUES, leagueDisplayName, teamById, teamsByLeague, type LeagueId } from "@/data/teams";
import { DIVISION_BOUNDARIES } from "@/lib/leagueFormats/playoffFormats";
import { resolvePlayoffTieWinner } from "@/lib/season/promotionPlayoffs";
import {
  computeLeagueStandings,
  getLeaguePhaseTables,
  type LeagueStandingRow,
} from "@/lib/standings";
import { getSplitLeagueFormat } from "@/lib/leagueFormats/splitFormats";
import {
  getShortLeagueFormat,
  hasShortTournamentFixtures,
  resolveLiguillaTieWinner,
} from "@/lib/leagueFormats/shortTournaments";
import {
  getMlsFormat,
  hasMlsFixtures,
  resolveMlsSeriesWinner,
} from "@/lib/leagueFormats/mlsFormat";
import { TeamLogo } from "@/components/TeamLogo";
import { LeaguePlayoffBracket } from "@/components/LeaguePlayoffBracket";
import { TeamForm } from "@/components/TeamForm";
import { loadSave, type SaveGame } from "@/lib/store";
import type { ScheduleFixture } from "@/lib/leagueSchedule";
import type { TeamFormResult } from "@/lib/teamForm";
import {
  getLeaguePositionZones,
  orderedLeagueZoneKinds,
  primaryLeagueZone,
  LEAGUE_ZONE_PRESENTATION,
  type LeagueZoneKind,
} from "@/lib/season/leaguePositionZones";

/**
 * Clasificación de liga con soporte de formatos con split (bloque F1:
 * Escocia, Suiza, Austria, Dinamarca, Chequia, Rumanía, Grecia, Chipre,
 * K League).
 *
 * - Sin split: tabla única, como siempre.
 * - Liga con split antes del corte: fase regular con separadores
 *   etiquetados por grupo destino (la línea de corte se ve de un vistazo).
 * - Tras el corte: pestañas «Clasificación final» + cada grupo del split +
 *   «Fase regular», con posiciones globales bloqueadas por grupo
 *   (`row.position`), zonas de campeón/Europa/playoff/descenso y leyenda.
 *
 * Los datos vienen de `getLeaguePhaseTables` / `computeLeagueStandings`
 * (src/lib/standings.ts) y la definición del formato de
 * `getSplitLeagueFormat` (src/lib/leagueFormats/splitFormats.ts). Todo se
 * lee de forma defensiva: si la API devuelve una sola tabla o el formato no
 * existe, se pinta la clasificación corrida de siempre.
 */

type RowExt = LeagueStandingRow & {
  position?: number | null;
  phaseGroupId?: string | null;
  phaseGroupLabel?: string | null;
  regularPosition?: number | null;
  carryPoints?: number | null;
  roundingBonus?: boolean;
  average?: number | null;
  seasonsCounted?: number;
};

type PhaseTable = {
  id: string;
  label: string;
  kind: "regular" | "group" | "final" | "tournament" | "parallel";
  rows: RowExt[];
  championId?: string | null;
  note?: string;
};

type FixtureExt = ScheduleFixture & {
  phaseId?: string;
  phaseLabel?: string;
  groupId?: string;
  groupLabel?: string;
  countsForStandings?: boolean;
};

type GroupDef = {
  id: string;
  label: string;
  from: number;
  to: number;
  kind?: string;
  pointsCarry?: string;
};

type LeagueTableProps = {
  league?: LeagueId;
  className?: string;
  /** Fixtures de liga ya adaptados (ruta /standings); por defecto, los del store del jugador. */
  fixtures?: ScheduleFixture[];
  /** Equipos de la tabla; por defecto, los de la liga según catálogo/overrides. */
  teamIds?: string[];
  myTeamId?: string;
  highlightTeamId?: string;
  formsByTeam?: Map<string, TeamFormResult[]>;
  save?: SaveGame | null;
  /**
   * Filas de respaldo (save.standings) para saves donde los fixtures no
   * traen resultados: si el cálculo desde fixtures sale a cero y el
   * respaldo tiene partidos, se pinta el respaldo como tabla única.
   */
  fallbackRows?: LeagueStandingRow[];
};

const GROUP_TONES: Record<string, { separator: string; dot: string; chip: string }> = {
  championship: {
    separator: "border-emerald-500/60 bg-emerald-500/10 text-emerald-300",
    dot: "bg-emerald-400",
    chip: "bg-emerald-500/15 text-emerald-300",
  },
  europe: {
    separator: "border-sky-500/60 bg-sky-500/10 text-sky-300",
    dot: "bg-sky-400",
    chip: "bg-sky-500/15 text-sky-300",
  },
  placement: {
    separator: "border-amber-500/60 bg-amber-500/10 text-amber-300",
    dot: "bg-amber-400",
    chip: "bg-amber-500/15 text-amber-300",
  },
  relegation: {
    separator: "border-destructive/60 bg-destructive/10 text-destructive",
    dot: "bg-destructive",
    chip: "bg-destructive/15 text-destructive",
  },
};
const GROUP_TONE_FALLBACK = [
  GROUP_TONES.championship,
  GROUP_TONES.europe,
  GROUP_TONES.placement,
  GROUP_TONES.relegation,
];

function groupTone(group: GroupDef | undefined, index: number) {
  return (group?.kind && GROUP_TONES[group.kind]) || GROUP_TONE_FALLBACK[Math.min(index, 3)];
}

type RowPresentation = {
  badgeClass: string;
  borderClass: string;
  dotClass: string;
  label: string;
};

const CHAMPION_PRESENTATION: RowPresentation = {
  badgeClass: "bg-amber-400/25 text-amber-200 ring-1 ring-amber-400/60",
  borderClass: "border-l-amber-400",
  dotClass: "bg-amber-400",
  label: "Campeón",
};
const RELEGATION_PRESENTATION: RowPresentation = {
  badgeClass: "bg-destructive/15 text-destructive",
  borderClass: "border-l-destructive",
  dotClass: "bg-destructive",
  label: "Descenso",
};
const RELEGATION_PLAYOFF_PRESENTATION: RowPresentation = {
  badgeClass: "bg-orange-500/15 text-orange-300",
  borderClass: "border-l-orange-500",
  dotClass: "bg-orange-500",
  label: "Playoff de descenso",
};
const EUROPEAN_PLAYOFF_PRESENTATION: RowPresentation = {
  badgeClass: "bg-violet-500/15 text-violet-300",
  borderClass: "border-l-violet-500",
  dotClass: "bg-violet-500",
  label: "Playoff europeo",
};

function asPositionSet(value: unknown): Set<number> {
  if (Array.isArray(value)) {
    return new Set(value.filter((v): v is number => typeof v === "number" && v > 0));
  }
  return new Set();
}

export function LeagueTable({
  league,
  className = "",
  fixtures: fixturesProp,
  teamIds: teamIdsProp,
  myTeamId: myTeamIdProp,
  highlightTeamId,
  formsByTeam,
  save: saveProp,
  fallbackRows,
}: LeagueTableProps) {
  const storeFixtures = usePlayersStore((s) => s.fixtures);
  const storeMyTeamId = usePlayersStore((s) => s.myTeamId);
  const myTeamId = myTeamIdProp ?? storeMyTeamId;

  const resolvedLeague: LeagueId = useMemo(() => {
    if (league) return league;
    if (myTeamId) return teamById(myTeamId).league;
    return "laliga";
  }, [league, myTeamId]);

  const teamIds = useMemo(
    () =>
      teamIdsProp && teamIdsProp.length > 0
        ? teamIdsProp
        : teamsByLeague(resolvedLeague).map((t) => t.id),
    [teamIdsProp, resolvedLeague],
  );

  // Solo fixtures de liga que suman a la clasificación: fuera copa, Europa
  // y el playoff europeo posterior al split (countsForStandings === false).
  const fixtures = useMemo<FixtureExt[]>(() => {
    const source = (fixturesProp ?? storeFixtures) as FixtureExt[];
    const leagueOnly = source.filter(
      (f) =>
        f.competition === "Liga" &&
        (f.countsForStandings !== false ||
          f.phaseId?.includes("liguilla") ||
          f.leaguePlayoff?.kind === "short-playoff" ||
          f.leaguePlayoff?.kind === "mls-playoff"),
    );
    return leagueOnly.length > 0 ? leagueOnly : source;
  }, [fixturesProp, storeFixtures]);

  const save = useMemo(
    () => saveProp ?? loadSave(),
    // Recargar el save cuando cambian los fixtures (resultados nuevos).
    [saveProp, fixtures],
  );

  const splitFormat = useMemo(() => {
    try {
      return getSplitLeagueFormat(resolvedLeague, teamIds.length);
    } catch {
      return undefined;
    }
  }, [resolvedLeague, teamIds.length]);

  const shortFormat = useMemo(() => {
    try {
      return getShortLeagueFormat(resolvedLeague, teamIds.length);
    } catch {
      return undefined;
    }
  }, [resolvedLeague, teamIds.length]);

  const mlsFormat = useMemo(() => {
    try {
      return getMlsFormat(resolvedLeague, teamIds.length);
    } catch {
      return undefined;
    }
  }, [resolvedLeague, teamIds.length]);

  const groups = useMemo<GroupDef[]>(() => {
    const raw = (splitFormat as { groups?: unknown } | undefined)?.groups;
    const list = Array.isArray(raw)
      ? raw
      : raw && typeof raw === "object"
        ? Object.values(raw)
        : [];
    return (list as Array<Record<string, unknown>>)
      .map((g, i) => ({
        id: typeof g.id === "string" ? g.id : `group-${i}`,
        label: typeof g.label === "string" ? g.label : `Grupo ${i + 1}`,
        from: typeof g.from === "number" ? g.from : typeof g.start === "number" ? g.start : 0,
        to: typeof g.to === "number" ? g.to : typeof g.end === "number" ? g.end : 0,
        kind: typeof g.kind === "string" ? g.kind : undefined,
        pointsCarry: typeof g.pointsCarry === "string" ? g.pointsCarry : undefined,
      }))
      .filter((g) => g.from > 0 && g.to >= g.from)
      .sort((a, b) => a.from - b.from);
  }, [splitFormat]);

  const relegationPositions = useMemo(
    () =>
      asPositionSet(
        (splitFormat as { relegationPositions?: unknown } | undefined)?.relegationPositions,
      ),
    [splitFormat],
  );
  const relegationPlayoffPositions = useMemo(() => {
    const format = splitFormat as
      { relegationPlayoffPositions?: unknown; playoffPositions?: unknown } | undefined;
    const set = asPositionSet(format?.relegationPlayoffPositions);
    for (const pos of asPositionSet(format?.playoffPositions)) set.add(pos);
    return set;
  }, [splitFormat]);

  const finalRows = useMemo<RowExt[]>(() => {
    try {
      return computeLeagueStandings(fixtures, teamIds, resolvedLeague) as RowExt[];
    } catch {
      return [];
    }
  }, [fixtures, teamIds, resolvedLeague]);

  const useFallback =
    finalRows.every((r) => r.played === 0) && Boolean(fallbackRows?.some((r) => r.played > 0));

  const phaseTables = useMemo<PhaseTable[]>(() => {
    if (useFallback && fallbackRows) {
      return [
        { id: "final", label: "Clasificación", kind: "final", rows: fallbackRows as RowExt[] },
      ];
    }
    try {
      const tables = getLeaguePhaseTables(fixtures, teamIds, resolvedLeague, {
        parallelHistory: save?.leagueParallelTables?.[resolvedLeague],
      }) as PhaseTable[];
      if (Array.isArray(tables) && tables.length > 0 && tables.some((t) => t.rows?.length)) {
        return tables;
      }
    } catch {
      // API aún no disponible o formato inesperado: tabla corrida.
    }
    return [{ id: "final", label: "Clasificación", kind: "final", rows: finalRows }];
  }, [useFallback, fallbackRows, fixtures, teamIds, resolvedLeague, finalRows, save]);

  // ¿El split ya se ha formado? Evidencia: fixtures de split/grupo o más
  // partidos jugados que jornadas de fase regular. Si la API devolviera
  // grupos proyectados antes del corte, se ignoran y se pinta la regular
  // con su línea de corte.
  const splitStarted = useMemo(() => {
    if (useFallback || !splitFormat) return phaseTables.some((t) => t.kind === "group");
    const hasSplitFixtures = fixtures.some(
      (f) => f.phaseId === "split" || f.phaseId === "placement" || Boolean(f.groupId),
    );
    const beyondRegular = finalRows.some(
      (r) => r.played > (splitFormat.regularRounds ?? Number.POSITIVE_INFINITY),
    );
    return hasSplitFixtures || beyondRegular;
  }, [useFallback, splitFormat, phaseTables, fixtures, finalRows]);

  // Solo hay split si el calendario nació con metadatos de fase: un save
  // antiguo de una liga con split conserva su liga corrida esta temporada
  // y debe verse como una clasificación normal.
  const hasPhaseFixtures = fixtures.some((f) => Boolean(f.phaseId));
  const isSplitLeague = Boolean(splitFormat) && hasPhaseFixtures && !useFallback;
  const isShortLeague =
    Boolean(shortFormat) &&
    hasShortTournamentFixtures(
      fixtures.map((f) => ({ ...f, homeId: f.homeTeam, awayId: f.awayTeam })),
    ) &&
    !useFallback;
  const isMlsLeague =
    Boolean(mlsFormat) &&
    hasMlsFixtures(fixtures.map((f) => ({ ...f, homeId: f.homeTeam, awayId: f.awayTeam }))) &&
    !useFallback;

  const tabs = useMemo<PhaseTable[]>(() => {
    if (isShortLeague || isMlsLeague) return phaseTables;
    if (!splitStarted) {
      const regular = phaseTables.find((t) => t.kind === "regular");
      const only = regular ?? phaseTables[0];
      return only ? [only] : [];
    }
    const ordered = [
      ...phaseTables.filter((t) => t.kind === "final"),
      ...phaseTables.filter((t) => t.kind === "group"),
      ...phaseTables.filter((t) => t.kind === "regular"),
    ];
    return ordered.length > 0 ? ordered : phaseTables;
  }, [phaseTables, splitStarted, isShortLeague, isMlsLeague]);

  const [selectedTabId, setSelectedTabId] = useState<string | null>(null);
  useEffect(() => {
    setSelectedTabId(null);
  }, [resolvedLeague]);
  const clausuraStarted = fixtures.some(
    (f) => f.phaseId === "clausura" && (f.isPlayed || f.homeScore != null),
  );
  const defaultTab =
    (isShortLeague && clausuraStarted
      ? tabs.find((t) => t.id === "clausura" || t.id.startsWith("clausura-"))
      : isMlsLeague
        ? tabs.find((t) => t.kind === "group" && t.rows.some((row) => row.teamId === myTeamId))
        : undefined) ?? tabs[0];
  const activeTab = tabs.find((t) => t.id === selectedTabId) ?? defaultTab;
  const showTabs = (splitStarted || isShortLeague || isMlsLeague) && tabs.length > 1;

  // Zonas Europa/ascenso/descenso según el orden global final (posiciones
  // bloqueadas tras el split), aplicadas por equipo en cualquier pestaña.
  const zones = useMemo(
    () =>
      save
        ? getLeaguePositionZones(
            save,
            resolvedLeague,
            useFallback && fallbackRows ? fallbackRows : finalRows,
          )
        : new Map<string, LeagueZoneKind[]>(),
    [save, resolvedLeague, finalRows, useFallback, fallbackRows],
  );

  const seasonComplete =
    fixtures.length > 0 && fixtures.every((f) => f.isPlayed || f.homeScore != null);
  const splitFixtures = fixtures.filter(
    (f) => f.phaseId === "split" || f.phaseId === "placement" || f.groupId,
  );
  const splitPlayed = splitFixtures.some((f) => f.isPlayed || f.homeScore != null);

  const europeanPlayoffKind = (splitFormat as { europeanPlayoff?: unknown } | undefined)
    ?.europeanPlayoff;
  const europeanPlayoffPositions = useMemo(() => {
    if (!isSplitLeague || !europeanPlayoffKind) return new Set<number>();
    if (europeanPlayoffKind === "denmark") return new Set([7]);
    if (europeanPlayoffKind === "austria" || europeanPlayoffKind === "romania") {
      return new Set([7, 8]);
    }
    return new Set<number>();
  }, [isSplitLeague, europeanPlayoffKind]);

  const groupDefForTab = (tab: PhaseTable): { group?: GroupDef; index: number } => {
    const index = groups.findIndex((g) => g.id === tab.id || g.label === tab.label);
    return { group: index >= 0 ? groups[index] : undefined, index: Math.max(index, 0) };
  };

  const rowPosition = (row: RowExt, index: number, tab: PhaseTable): number => {
    if (tab.kind === "regular") return row.regularPosition ?? row.position ?? index + 1;
    if (row.position) return row.position;
    if (tab.kind === "group") {
      const { group } = groupDefForTab(tab);
      if (group) return group.from + index;
    }
    return index + 1;
  };

  /**
   * Zona de color de una fila. En la pestaña de fase regular tras el split
   * no se colorea (es histórico; mandan los separadores de grupo). Antes
   * del corte sí: es la proyección viva, como en el resto de ligas.
   */
  const rowPresentation = (row: RowExt, pos: number, tab: PhaseTable): RowPresentation | null => {
    if (tab.kind === "regular" && splitStarted) return null;
    if (isMlsLeague && tab.kind === "group") {
      if (pos <= 7) {
        return { ...LEAGUE_ZONE_PRESENTATION.finals, label: "Playoffs · primera ronda" };
      }
      if (pos <= 9) {
        return { ...LEAGUE_ZONE_PRESENTATION.liguilla, label: "Wild Card" };
      }
      return null;
    }
    if (isMlsLeague && tab.kind === "final") {
      if (tab.championId === row.teamId) {
        return { ...CHAMPION_PRESENTATION, label: "Supporters' Shield" };
      }
      const primary = primaryLeagueZone(zones.get(row.teamId) ?? []);
      if (primary === "shield") {
        return { ...LEAGUE_ZONE_PRESENTATION.shield, label: "Supporters' Shield" };
      }
      if (primary === "finals") {
        return { ...LEAGUE_ZONE_PRESENTATION.finals, label: "Playoffs" };
      }
      return null;
    }
    if (isShortLeague && tab.kind === "tournament") {
      if (tab.championId === row.teamId) {
        return { ...CHAMPION_PRESENTATION, label: `Campeón ${tab.label}` };
      }
      if (shortFormat?.kind === "colombia" && pos <= 8) {
        return { ...LEAGUE_ZONE_PRESENTATION.liguilla, label: "Cuadrangulares" };
      }
      // México: zona de Liguilla en la tabla del torneo en curso.
      const primary = primaryLeagueZone(zones.get(row.teamId) ?? []);
      if (primary === "liguilla") return LEAGUE_ZONE_PRESENTATION.liguilla;
      return null;
    }
    if (isShortLeague && tab.kind === "group") {
      if (tab.championId === row.teamId) {
        return { ...CHAMPION_PRESENTATION, label: `Campeón ${tab.label}` };
      }
      if (shortFormat?.kind === "argentina" && pos <= 8) {
        return { ...LEAGUE_ZONE_PRESENTATION.liguilla, label: "Playoffs" };
      }
      if (shortFormat?.kind === "colombia" && pos === 1) {
        return { ...LEAGUE_ZONE_PRESENTATION.liguilla, label: "Final" };
      }
      if (shortFormat?.kind === "uruguay" && pos === 1) {
        return { ...LEAGUE_ZONE_PRESENTATION.liguilla, label: "Final Intermedio" };
      }
      return null;
    }
    if (isShortLeague && tab.kind === "parallel") {
      const size = tab.rows.length;
      const promediosDown =
        shortFormat?.kind === "argentina" ? 1 : (shortFormat?.relegationCount ?? 2);
      if (shortFormat?.parallelTable.kind === "promedios" && pos > size - promediosDown) {
        return { ...RELEGATION_PRESENTATION, label: "Descenso por promedios" };
      }
      if (shortFormat?.parallelTable.kind === "cociente" && pos > size - 3) {
        return pos === size
          ? { ...RELEGATION_PRESENTATION, label: "Multa + sin Liguilla" }
          : { ...RELEGATION_PLAYOFF_PRESENTATION, label: "Multa del cociente" };
      }
      return null;
    }
    if (isSplitLeague && pos === 1 && tab.kind !== "regular") {
      return { ...CHAMPION_PRESENTATION, label: seasonComplete ? "Campeón" : "Líder · campeón" };
    }
    if (isSplitLeague && relegationPositions.has(pos)) return RELEGATION_PRESENTATION;
    if (isSplitLeague && relegationPlayoffPositions.has(pos)) {
      return RELEGATION_PLAYOFF_PRESENTATION;
    }
    const primary = primaryLeagueZone(zones.get(row.teamId) ?? []);
    if (primary) return LEAGUE_ZONE_PRESENTATION[primary];
    if (europeanPlayoffPositions.has(pos)) return EUROPEAN_PLAYOFF_PRESENTATION;
    return null;
  };

  const legend = useMemo(() => {
    if (!activeTab) return [] as Array<{ label: string; dotClass: string }>;
    const items = new Map<string, string>();
    const add = (label: string, dotClass: string) => {
      if (!items.has(label)) items.set(label, dotClass);
    };
    if (activeTab.kind === "regular" && splitStarted) {
      groups.forEach((g, i) => add(g.label, groupTone(g, i).dot));
    } else {
      activeTab.rows.forEach((row, i) => {
        const pos = rowPosition(row, i, activeTab);
        const presentation = rowPresentation(row, pos, activeTab);
        if (presentation) add(presentation.label, presentation.dotClass);
        // Plazas europeas que quedan tapadas por el dorado del campeón.
        for (const kind of orderedLeagueZoneKinds(
          new Map([[row.teamId, zones.get(row.teamId) ?? []]]),
        )) {
          add(LEAGUE_ZONE_PRESENTATION[kind].label, LEAGUE_ZONE_PRESENTATION[kind].dotClass);
        }
      });
    }
    if (activeTab.rows.some((r) => r.teamId === myTeamId)) add("Tu equipo", "bg-primary");
    return [...items.entries()].map(([label, dotClass]) => ({ label, dotClass }));
    // rowPosition/rowPresentation son funciones puras de los datos de arriba.
  }, [
    activeTab,
    splitStarted,
    groups,
    zones,
    myTeamId,
    isSplitLeague,
    isShortLeague,
    isMlsLeague,
    seasonComplete,
  ]);

  // Playoffs F2 de esta liga (ascenso, barrage, Finals, ISL Cup, europeo):
  // lista de eliminatorias coherente con las pestañas del split F1.
  const playoffTies = useMemo(() => {
    if (!save) return [];
    // Liguilla mexicana: eliminatorias en fixtures de liga por fases.
    const liguillaFixtures = (save.fixtures?.[resolvedLeague] ?? []).filter(
      (fixture) =>
        (fixture.leaguePlayoff?.kind === "liguilla" ||
          fixture.leaguePlayoff?.kind === "short-playoff" ||
          fixture.leaguePlayoff?.kind === "mls-playoff") &&
        !fixture.phaseId?.includes("cuadrangular"),
    );
    if (liguillaFixtures.length > 0) {
      const byTie = new Map<string, typeof liguillaFixtures>();
      for (const fixture of liguillaFixtures) {
        const tieId = fixture.leaguePlayoff!.tieId;
        byTie.set(tieId, [...(byTie.get(tieId) ?? []), fixture]);
      }
      return [...byTie.entries()]
        .map(([tieId, tieFixtures]) => ({
          tieId,
          fixtures: tieFixtures
            .slice()
            .sort((a, b) => (a.leaguePlayoff?.leg ?? 1) - (b.leaguePlayoff?.leg ?? 1)),
          winnerId:
            tieFixtures[0]?.leaguePlayoff?.kind === "mls-playoff"
              ? resolveMlsSeriesWinner(tieFixtures)
              : resolveLiguillaTieWinner(tieFixtures),
          label: tieFixtures[0]?.phaseLabel ?? "Liguilla",
          date: tieFixtures[0]?.date ?? "",
        }))
        .sort((a, b) => a.date.localeCompare(b.date) || a.tieId.localeCompare(b.tieId));
    }
    const boundaryIds = new Set(
      DIVISION_BOUNDARIES.filter(
        (boundary) =>
          boundary.upperLeague === resolvedLeague || boundary.lowerLeague === resolvedLeague,
      ).map((boundary) => boundary.id),
    );
    const fixtures = Object.values(save.cupFixtures ?? {})
      .filter(Array.isArray)
      .flat()
      .filter((fixture) => {
        const meta = fixture.promotionPlayoff;
        if (!meta) return false;
        if (meta.boundaryId) return boundaryIds.has(meta.boundaryId);
        if (meta.leaguePlayoffKind) return meta.hostLeague === resolvedLeague;
        return meta.hostLeague === resolvedLeague || fixture.league === resolvedLeague;
      });
    const byTie = new Map<string, typeof fixtures>();
    for (const fixture of fixtures) {
      const tieId = fixture.promotionPlayoff!.tieId;
      byTie.set(tieId, [...(byTie.get(tieId) ?? []), fixture]);
    }
    return [...byTie.entries()]
      .map(([tieId, tieFixtures]) => ({
        tieId,
        fixtures: tieFixtures
          .slice()
          .sort((a, b) => (a.promotionPlayoff?.leg ?? 1) - (b.promotionPlayoff?.leg ?? 1)),
        winnerId: resolvePlayoffTieWinner(tieFixtures as never),
        label: tieFixtures[0]?.round?.replace(/ · (Ida|Vuelta)$/, "") ?? "Playoff",
        date: tieFixtures[0]?.date ?? "",
      }))
      .sort((a, b) => a.date.localeCompare(b.date) || a.tieId.localeCompare(b.tieId));
  }, [save, resolvedLeague]);
  // Forma reciente para la previa de playoff: partidos de liga de todas las
  // divisiones (el rival puede venir de otra) + eliminatorias de copa/playoff.
  const playoffFormFixtures = useMemo(() => {
    if (!save) return [];
    return [
      ...Object.values(save.fixtures ?? {})
        .filter(Array.isArray)
        .flat(),
      ...Object.values(save.cupFixtures ?? {})
        .filter(Array.isArray)
        .flat(),
    ];
  }, [save]);
  const [showPlayoffs, setShowPlayoffs] = useState(false);
  useEffect(() => {
    setShowPlayoffs(false);
  }, [resolvedLeague]);

  const halvedGroups = groups.filter((g) => g.pointsCarry === "halved-up");
  const statusText = isMlsLeague
    ? playoffTies.length > 0
      ? "Playoffs MLS en juego · Shield y MLS Cup, títulos separados"
      : "Temporada regular · Shield al líder general, playoffs top-9 por conferencia"
    : isShortLeague
      ? clausuraStarted
        ? shortFormat?.kind === "colombia"
          ? "Torneo Finalización en juego · títulos por torneo"
          : "Torneo Clausura en juego · títulos por torneo"
        : "Torneo Apertura en juego · títulos por torneo"
      : !isSplitLeague
        ? null
        : !splitStarted
          ? `Fase regular · el corte llega tras la jornada ${splitFormat?.regularRounds ?? ""}`.trim()
          : seasonComplete
            ? "Liga completa · posiciones finales por grupo"
            : splitPlayed
              ? "Grupos del split en juego · posiciones bloqueadas por grupo"
              : "Grupos formados · aún sin jugar el split";

  const showForm = Boolean(formsByTeam);
  const colCount = showForm ? 11 : 10;

  return (
    <section
      className={`overflow-hidden rounded-xl border border-border/80 bg-gradient-to-b from-card/90 to-background shadow-lg ${className}`}
    >
      <header className="border-b border-border/60 bg-muted/20 px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <h2 className="text-sm font-black uppercase tracking-wider text-foreground">
            Clasificación
          </h2>
          <span className="text-[0.65rem] uppercase tracking-widest text-muted-foreground">
            {isMlsLeague && mlsFormat?.label
              ? mlsFormat.label
              : isShortLeague && shortFormat?.label
                ? shortFormat.label
                : isSplitLeague && splitFormat?.label
                  ? splitFormat.label
                  : resolvedLeague === "championship"
                    ? "46 jornadas · playoff 3º-8º"
                    : resolvedLeague === "aleague"
                      ? "26 jornadas · Premiers + Finals"
                      : resolvedLeague === "isl"
                        ? "24 partidos · Shield + ISL Cup"
                        : "Temporada 25/26"}
          </span>
        </div>
        {statusText && (
          <p className="mt-1 text-[0.68rem] font-semibold text-muted-foreground">{statusText}</p>
        )}
      </header>

      {(showTabs || playoffTies.length > 0) && (
        <nav
          aria-label="Fases de la clasificación"
          className="overflow-x-auto border-b border-border/60 px-3 py-2"
        >
          <div
            role="tablist"
            className="flex min-w-max gap-1 rounded-xl border border-border/70 bg-card/50 p-1"
          >
            {tabs.map((tab) => {
              const active = !showPlayoffs && activeTab?.id === tab.id;
              const containsMine = tab.rows.some((r) => r.teamId === myTeamId);
              const { group, index } = groupDefForTab(tab);
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => {
                    setShowPlayoffs(false);
                    setSelectedTabId(tab.id);
                  }}
                  className={`relative shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-bold transition sm:text-sm ${
                    active
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                  }`}
                >
                  {tab.kind === "group" && (
                    <span
                      aria-hidden
                      className={`mr-1.5 inline-block h-2 w-2 rounded-full align-middle ${groupTone(group, index).dot}`}
                    />
                  )}
                  {tab.label}
                  {containsMine && tab.kind !== "final" && (
                    <span
                      aria-label="Tu equipo está en este grupo"
                      title="Tu equipo está en este grupo"
                      className={`absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full ${active ? "bg-primary-foreground" : "bg-primary"}`}
                    />
                  )}
                </button>
              );
            })}
            {playoffTies.length > 0 && (
              <button
                type="button"
                role="tab"
                aria-selected={showPlayoffs}
                onClick={() => setShowPlayoffs(true)}
                className={`shrink-0 rounded-lg px-3.5 py-1.5 text-xs font-bold transition sm:text-sm ${
                  showPlayoffs
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                }`}
              >
                {isMlsLeague
                  ? "Playoffs MLS"
                  : shortFormat?.kind === "mexico"
                    ? "Liguilla"
                    : shortFormat?.kind === "uruguay"
                      ? "Finales"
                      : "Playoffs"}
              </button>
            )}
          </div>
        </nav>
      )}

      {showPlayoffs && playoffTies.length > 0 ? (
        <div className="px-4 py-3">
          <LeaguePlayoffBracket
            ties={playoffTies}
            myTeamId={myTeamId ?? undefined}
            formFixtures={playoffFormFixtures}
          />
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table
            className={`w-full border-collapse text-xs ${showForm ? "min-w-[34rem]" : "min-w-[28rem]"}`}
            aria-label={activeTab ? `Clasificación · ${activeTab.label}` : "Clasificación"}
          >
            <thead>
              <tr className="bg-muted/30 uppercase tracking-wider text-muted-foreground">
                <th className="w-10 py-2.5 pl-4 pr-1 text-left font-bold">#</th>
                <th className="min-w-[9rem] py-2.5 px-1 text-left font-bold">Equipo</th>
                <th className="w-9 py-2.5 px-1 text-center font-bold">PJ</th>
                <th className="w-9 py-2.5 px-1 text-center font-bold">V</th>
                <th className="w-9 py-2.5 px-1 text-center font-bold">E</th>
                <th className="w-9 py-2.5 px-1 text-center font-bold">D</th>
                <th className="hidden w-9 py-2.5 px-1 text-center font-bold sm:table-cell">GF</th>
                <th className="hidden w-9 py-2.5 px-1 text-center font-bold sm:table-cell">GC</th>
                <th className="w-10 py-2.5 px-1 text-center font-bold">DG</th>
                <th className="w-11 py-2.5 px-1 text-center font-bold text-primary">
                  {activeTab?.kind === "parallel" ? "PROM" : "PTS"}
                </th>
                {showForm && (
                  <th className="w-[4.75rem] py-2.5 px-1 text-center font-bold">Forma</th>
                )}
              </tr>
            </thead>
            <tbody>
              {activeTab?.rows.map((row, i) => {
                const team = teamById(row.teamId, {
                  teamLeagueOverrides: save?.teamLeagueOverrides ?? {},
                });
                const isMe = row.teamId === myTeamId;
                const isHighlighted =
                  Boolean(highlightTeamId) && row.teamId === highlightTeamId && !isMe;
                const pos = rowPosition(row, i, activeTab);
                const rowZones = zones.get(row.teamId) ?? [];
                const presentation = rowPresentation(row, pos, activeTab);
                const promotedByPlayoff = rowZones.includes("promotion-playoff-winner");
                const zoneTitle = [
                  presentation?.label,
                  ...rowZones.map((kind) => LEAGUE_ZONE_PRESENTATION[kind].label),
                ]
                  .filter((label, idx, all) => label && all.indexOf(label) === idx)
                  .join(" · ");

                // Separador de corte en la fase regular: cada grupo destino
                // abre su bloque con etiqueta y línea marcada.
                const separatorGroup =
                  isSplitLeague && activeTab.kind === "regular"
                    ? groups.find((g) => g.from === pos)
                    : undefined;
                const separatorIndex = separatorGroup ? groups.indexOf(separatorGroup) : -1;

                return (
                  <Fragment key={row.teamId}>
                    {separatorGroup && (
                      <tr aria-hidden={false}>
                        <td colSpan={colCount} className="p-0">
                          <div
                            className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t-2 px-4 py-1.5 text-[0.62rem] font-black uppercase tracking-wider ${groupTone(separatorGroup, separatorIndex).separator}`}
                          >
                            <span
                              className={`h-2 w-2 shrink-0 rounded-full ${groupTone(separatorGroup, separatorIndex).dot}`}
                            />
                            <span>{separatorGroup.label}</span>
                            <span className="font-semibold normal-case tracking-normal opacity-80">
                              puestos {separatorGroup.from}–{separatorGroup.to}
                              {separatorIndex > 0 ? " · línea de corte" : ""}
                            </span>
                          </div>
                        </td>
                      </tr>
                    )}
                    <tr
                      title={zoneTitle || undefined}
                      className={[
                        "border-t border-border/40 transition-colors",
                        isMe
                          ? "bg-primary/15 hover:bg-primary/20"
                          : isHighlighted
                            ? "bg-accent/10 ring-1 ring-inset ring-accent/50"
                            : i % 2 === 0
                              ? "bg-background/40 hover:bg-muted/20"
                              : "bg-muted/5 hover:bg-muted/15",
                      ].join(" ")}
                    >
                      <td
                        className={`border-l-4 py-2.5 pl-3 pr-1 font-bold tabular-nums ${presentation?.borderClass ?? "border-l-transparent"}`}
                      >
                        <span
                          className={[
                            "inline-flex h-6 min-w-6 items-center justify-center rounded px-0.5 text-[0.65rem]",
                            presentation ? presentation.badgeClass : "text-muted-foreground",
                          ].join(" ")}
                        >
                          {pos}
                        </span>
                      </td>
                      <td className="min-w-0 py-2 pr-3">
                        <div className="flex min-w-0 items-center gap-2">
                          <TeamLogo
                            teamName={team.name}
                            leagueName={
                              LEAGUES[String(team.league)]?.name ??
                              LEAGUES[resolvedLeague]?.name ??
                              ""
                            }
                            size={24}
                            className="shrink-0"
                          />
                          <span className={`truncate font-semibold ${isMe ? "text-primary" : ""}`}>
                            {team.name}
                          </span>
                          {((isSplitLeague &&
                            pos === 1 &&
                            activeTab.kind !== "regular" &&
                            seasonComplete) ||
                            ((isShortLeague || isMlsLeague) &&
                              activeTab.championId === row.teamId)) && (
                            <Trophy
                              className="h-3.5 w-3.5 shrink-0 text-amber-300"
                              aria-label="Campeón"
                            />
                          )}
                          {activeTab.kind === "final" && row.phaseGroupLabel && (
                            <span className="hidden shrink-0 rounded-full bg-muted/60 px-1.5 py-0.5 text-[0.52rem] font-black uppercase tracking-wide text-muted-foreground md:inline-flex">
                              {row.phaseGroupLabel}
                            </span>
                          )}
                          {activeTab.kind !== "regular" &&
                            row.regularPosition != null &&
                            row.regularPosition !== pos && (
                              <span
                                title={`Acabó ${row.regularPosition}.º la fase regular`}
                                className="hidden shrink-0 text-[0.58rem] font-semibold text-muted-foreground lg:inline"
                              >
                                Reg. {row.regularPosition}.º
                              </span>
                            )}
                          {promotedByPlayoff && (
                            <span
                              title="Ascendido a la división superior tras ganar el playoff"
                              className="shrink-0 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[0.55rem] font-black uppercase tracking-wide text-emerald-300"
                            >
                              Ascendido · playoff
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2 text-center tabular-nums text-muted-foreground">
                        {row.played}
                      </td>
                      <td className="py-2 text-center tabular-nums">{row.won}</td>
                      <td className="py-2 text-center tabular-nums">{row.drawn}</td>
                      <td className="py-2 text-center tabular-nums">{row.lost}</td>
                      <td className="hidden py-2 text-center tabular-nums sm:table-cell">
                        {row.gf}
                      </td>
                      <td className="hidden py-2 text-center tabular-nums sm:table-cell">
                        {row.ga}
                      </td>
                      <td
                        className={`py-2 text-center font-semibold tabular-nums ${
                          row.gd > 0 ? "text-emerald-400" : row.gd < 0 ? "text-destructive" : ""
                        }`}
                      >
                        {row.gd > 0 ? `+${row.gd}` : row.gd}
                      </td>
                      <td
                        className="py-2 pr-1 text-center text-sm font-black tabular-nums text-primary"
                        title={
                          row.carryPoints != null && activeTab.kind !== "regular"
                            ? `Entró al split con ${row.carryPoints} pts${row.roundingBonus ? " (medio punto de redondeo a su favor)" : ""}`
                            : undefined
                        }
                      >
                        {activeTab.kind === "parallel" && row.average != null
                          ? row.average.toFixed(3)
                          : row.points}
                      </td>
                      {showForm && (
                        <td className="py-2 pr-3">
                          <TeamForm results={formsByTeam?.get(row.teamId) ?? []} />
                        </td>
                      )}
                    </tr>
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {(legend.length > 0 || isSplitLeague || isShortLeague || isMlsLeague) && (
        <footer className="border-t border-border/40 px-4 py-2.5">
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[0.6rem] uppercase tracking-wider text-muted-foreground">
            {legend.map((item) => (
              <span key={item.label} className="inline-flex items-center gap-1.5">
                <span className={`h-2 w-2 shrink-0 rounded-full ${item.dotClass}`} />
                {item.label}
              </span>
            ))}
          </div>
          {(isShortLeague || isMlsLeague) && activeTab?.note && (
            <p className="mt-1.5 text-[0.65rem] leading-snug text-muted-foreground">
              {activeTab.note}
            </p>
          )}
          {isSplitLeague && (
            <div className="mt-1.5 space-y-0.5 text-[0.65rem] leading-snug text-muted-foreground">
              {!splitStarted && (
                <p>
                  Tras la jornada {splitFormat?.regularRounds} la liga se parte en{" "}
                  {groups.map((g) => `${g.label} (${g.from}–${g.to})`).join(", ")} y las posiciones
                  quedan bloqueadas por grupo.
                </p>
              )}
              {splitStarted && activeTab?.kind !== "regular" && (
                <p>
                  Posiciones globales bloqueadas por grupo: nadie del grupo bajo adelanta a nadie
                  del alto aunque sume más puntos.
                </p>
              )}
              {halvedGroups.length > 0 && splitStarted && activeTab?.kind !== "regular" && (
                <p>
                  En {halvedGroups.map((g) => g.label).join(" y ")} los puntos de la fase regular
                  cuentan a la mitad, con redondeo al alza.
                </p>
              )}
              {Boolean(europeanPlayoffKind) && (
                <p>Hay playoff europeo tras el split; no suma a la clasificación de liga.</p>
              )}
            </div>
          )}
        </footer>
      )}
    </section>
  );
}
