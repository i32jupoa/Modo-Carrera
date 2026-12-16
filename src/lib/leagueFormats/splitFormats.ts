/**
 * Motor genérico de fases para formatos reales con split (bloque F1).
 *
 * Una liga con split se declara como datos: fase regular (vueltas), grupos
 * del split (corte por posiciones, vueltas internas, puntos íntegros o a la
 * mitad al alza) y, cuando toca, un playoff europeo posterior. El motor
 * genera los fixtures de la siguiente fase solo cuando la previa está
 * completa (los emparejamientos dependen de la clasificación), calcula la
 * clasificación final con posiciones bloqueadas por grupo y resuelve el
 * ganador del playoff europeo.
 *
 * Reutilizable en F2-F5: `roundRobin` y `playoff` son las piezas base;
 * Apertura/Clausura repetirá fases con tabla desde cero sobre esta misma
 * maquinaria de generación por fases.
 *
 * Compatibilidad: solo se activa en calendarios generados con metadatos de
 * fase (`phaseId`). Un save antiguo C4a sin metadatos conserva su liga
 * corrida hasta el rollover, donde el calendario nuevo ya nace con split.
 */

export type PhaseFixtureLike = {
  id: string;
  matchday: number;
  homeId: string;
  awayId: string;
  result?: {
    homeGoals: number;
    awayGoals: number;
    extraTime?: { homeGoals: number; awayGoals: number } | null;
    penalties?: { homeGoals: number; awayGoals: number } | null;
  } | null;
  phaseId?: string;
  phaseLabel?: string;
  groupId?: string;
  groupLabel?: string;
  /** false = playoff europeo: no suma a la clasificación de liga. */
  countsForStandings?: boolean;
  leaguePlayoff?: {
    kind: "european" | "placement" | "liguilla" | "short-playoff" | "mls-playoff";
    stage:
      | "round16"
      | "quarterfinal"
      | "semifinal"
      | "final"
      | "wildcard"
      | "round-one"
      | "conference-semifinal"
      | "conference-final"
      | "mls-cup";
    tieId: string;
    leg: 1 | 2 | 3;
    homeSeed: number;
    awaySeed: number;
    /** Liguilla mexicana: empate global avanza el mejor salvo en la final.
     * MLS Wild Card/primera ronda: penaltis directos sin prórroga. */
    tiebreak?: "advantage" | "penalties" | "penalties-no-extra-time";
    /** Torneo corto dueño de la eliminatoria (apertura/clausura) o conferencia MLS. */
    tournamentId?: string;
  };
};

export type SplitGroupDefinition = {
  id: string;
  label: string;
  /** Posiciones de la fase regular que entran (1-based, inclusivo). */
  from: number;
  to: number;
  /** Vueltas internas del grupo (0 = grupo resuelto por playoff, Chequia medio). */
  legs: number;
  pointsCarry: "full" | "halved-up";
  /** Rumanía: goles/DG de la regular no cuentan para desempatar en el split. */
  resetGoalStats?: boolean;
  kind: "championship" | "europe" | "placement" | "relegation";
};

export type EuropeanPlayoffKind =
  | "austria"
  | "denmark"
  | "romania"
  | "greece-group"
  | null;

export type SplitLeagueFormat = {
  leagueId: string;
  label: string;
  teamCount: number;
  regularLegs: number;
  regularRounds: number;
  groups: SplitGroupDefinition[];
  /** Jornadas de liga (regular + split), sin playoff europeo. */
  leagueRounds: number;
  /** Jornadas totales reservadas en calendario, con playoff europeo. */
  totalRounds: number;
  matchesPerTeamMin: number;
  matchesPerTeamMax: number;
  relegationPositions: number[];
  relegationPlayoffPositions: number[];
  europeanPlayoff: EuropeanPlayoffKind;
  tiebreak: "goal-difference" | "goals-for" | "head-to-head";
};

function group(
  id: string,
  label: string,
  from: number,
  to: number,
  legs: number,
  kind: SplitGroupDefinition["kind"],
  extra: Partial<SplitGroupDefinition> = {},
): SplitGroupDefinition {
  return { id, label, from, to, legs, kind, pointsCarry: "full", ...extra };
}

const FORMATS: Record<string, SplitLeagueFormat> = {
  scottish: {
    leagueId: "scottish",
    label: "Triple vuelta + split 6/6 · 38 jornadas",
    teamCount: 12,
    regularLegs: 3,
    regularRounds: 33,
    groups: [
      group("championship", "Grupo Campeonato", 1, 6, 1, "championship"),
      group("relegation", "Grupo Descenso", 7, 12, 1, "relegation"),
    ],
    leagueRounds: 38,
    totalRounds: 38,
    matchesPerTeamMin: 38,
    matchesPerTeamMax: 38,
    relegationPositions: [12],
    relegationPlayoffPositions: [11],
    europeanPlayoff: null,
    tiebreak: "goal-difference",
  },
  bracksuperleague: {
    leagueId: "bracksuperleague",
    label: "Triple vuelta + split 6/6 · 38 jornadas",
    teamCount: 12,
    regularLegs: 3,
    regularRounds: 33,
    groups: [
      group("championship", "Grupo Campeonato", 1, 6, 1, "championship"),
      group("relegation", "Grupo Descenso", 7, 12, 1, "relegation"),
    ],
    leagueRounds: 38,
    totalRounds: 38,
    matchesPerTeamMin: 38,
    matchesPerTeamMax: 38,
    relegationPositions: [12],
    relegationPlayoffPositions: [11],
    europeanPlayoff: null,
    tiebreak: "goal-difference",
  },
  austrianbundesliga: {
    leagueId: "austrianbundesliga",
    label: "Doble vuelta + split 6/6 · 32 jornadas + playoff europeo",
    teamCount: 12,
    regularLegs: 2,
    regularRounds: 22,
    groups: [
      group("championship", "Grupo Campeonato", 1, 6, 2, "championship"),
      group("qualification", "Grupo Clasificación", 7, 12, 2, "relegation"),
    ],
    leagueRounds: 32,
    totalRounds: 35,
    matchesPerTeamMin: 32,
    matchesPerTeamMax: 35,
    relegationPositions: [12],
    relegationPlayoffPositions: [],
    europeanPlayoff: "austria",
    tiebreak: "goal-difference",
  },
  "3fsuperliga": {
    leagueId: "3fsuperliga",
    label: "Doble vuelta + split 6/6 · 32 jornadas + playoff europeo",
    teamCount: 12,
    regularLegs: 2,
    regularRounds: 22,
    groups: [
      group("championship", "Grupo Campeonato", 1, 6, 2, "championship"),
      group("qualification", "Grupo Clasificación", 7, 12, 2, "relegation"),
    ],
    leagueRounds: 32,
    totalRounds: 33,
    matchesPerTeamMin: 32,
    matchesPerTeamMax: 33,
    relegationPositions: [11, 12],
    relegationPlayoffPositions: [],
    europeanPlayoff: "denmark",
    tiebreak: "goal-difference",
  },
  ceskaliga: {
    leagueId: "ceskaliga",
    label: "Doble vuelta + tres grupos · 35 jornadas",
    teamCount: 16,
    regularLegs: 2,
    regularRounds: 30,
    groups: [
      group("championship", "Grupo Campeonato", 1, 6, 1, "championship"),
      group("placement", "Grupo Medio", 7, 10, 0, "placement"),
      group("relegation", "Grupo Descenso", 11, 16, 1, "relegation"),
    ],
    leagueRounds: 35,
    totalRounds: 35,
    matchesPerTeamMin: 32,
    matchesPerTeamMax: 35,
    relegationPositions: [16],
    relegationPlayoffPositions: [14, 15],
    europeanPlayoff: null,
    tiebreak: "head-to-head",
  },
  superliga: {
    leagueId: "superliga",
    label: "Doble vuelta + playoff/playout con puntos a la mitad · 40/39 jornadas",
    teamCount: 16,
    regularLegs: 2,
    regularRounds: 30,
    groups: [
      group("championship", "Playoff Campeonato", 1, 6, 2, "championship", {
        pointsCarry: "halved-up",
        resetGoalStats: true,
      }),
      group("playout", "Playout Descenso", 7, 16, 1, "relegation", {
        pointsCarry: "halved-up",
        resetGoalStats: true,
      }),
    ],
    leagueRounds: 40,
    totalRounds: 42,
    matchesPerTeamMin: 39,
    matchesPerTeamMax: 42,
    relegationPositions: [15, 16],
    relegationPlayoffPositions: [13, 14],
    europeanPlayoff: "romania",
    tiebreak: "head-to-head",
  },
  hellasliga: {
    leagueId: "hellasliga",
    label: "Doble vuelta + tres grupos · 32/36 jornadas",
    teamCount: 14,
    regularLegs: 2,
    regularRounds: 26,
    groups: [
      group("championship", "Playoff Campeonato", 1, 4, 2, "championship"),
      group("europe", "Playoff Europa", 5, 8, 2, "europe", { pointsCarry: "halved-up" }),
      group("playout", "Playout Descenso", 9, 14, 2, "relegation"),
    ],
    leagueRounds: 36,
    totalRounds: 36,
    matchesPerTeamMin: 32,
    matchesPerTeamMax: 36,
    relegationPositions: [13, 14],
    relegationPlayoffPositions: [],
    europeanPlayoff: "greece-group",
    tiebreak: "head-to-head",
  },
  ligacyprus: {
    leagueId: "ligacyprus",
    label: "Doble vuelta + split asimétrico · 36/33 jornadas",
    teamCount: 14,
    regularLegs: 2,
    regularRounds: 26,
    groups: [
      group("championship", "Grupo Campeonato", 1, 6, 2, "championship"),
      group("relegation", "Grupo Descenso", 7, 14, 1, "relegation"),
    ],
    leagueRounds: 36,
    totalRounds: 36,
    matchesPerTeamMin: 33,
    matchesPerTeamMax: 36,
    relegationPositions: [12, 13, 14],
    relegationPlayoffPositions: [],
    europeanPlayoff: null,
    tiebreak: "head-to-head",
  },
  kleague1: {
    leagueId: "kleague1",
    label: "Triple vuelta + split Final A/B · 38 jornadas",
    teamCount: 12,
    regularLegs: 3,
    regularRounds: 33,
    groups: [
      group("final-a", "Final A", 1, 6, 1, "championship"),
      group("final-b", "Final B", 7, 12, 1, "relegation"),
    ],
    leagueRounds: 38,
    totalRounds: 38,
    matchesPerTeamMin: 38,
    matchesPerTeamMax: 38,
    relegationPositions: [12],
    relegationPlayoffPositions: [10, 11],
    europeanPlayoff: null,
    tiebreak: "goals-for",
  },
  // Ecuador LigaPro, formato anunciado 2026 con cortes 6/4/6 (bloque F3):
  // fase inicial de doble vuelta (30) con puntos arrastrados íntegros a la
  // fase final; hexagonal título 1-6 a doble vuelta (+10 = 40 partidos),
  // grupo Sudamericana 7-10 a doble vuelta (+6 = 36) y hexagonal descenso
  // 11-16 a doble vuelta (+10 = 40). La interpretación 6/4/6 aplicada es la
  // anunciada por LigaPro para 2026: cada grupo final juega ida y vuelta
  // interna, los cupos continentales salen solo de la fase final (posiciones
  // bloqueadas) y bajan los dos últimos del grupo descenso (15º y 16º).
  ligaproecuador: {
    leagueId: "ligaproecuador",
    label: "Doble vuelta + fase final 6/4/6 · 40/36 jornadas",
    teamCount: 16,
    regularLegs: 2,
    regularRounds: 30,
    groups: [
      group("championship", "Hexagonal Título", 1, 6, 2, "championship"),
      group("sudamericana", "Grupo Sudamericana", 7, 10, 2, "europe"),
      group("relegation", "Hexagonal Descenso", 11, 16, 2, "relegation"),
    ],
    leagueRounds: 40,
    totalRounds: 40,
    matchesPerTeamMin: 36,
    matchesPerTeamMax: 40,
    relegationPositions: [15, 16],
    relegationPlayoffPositions: [],
    europeanPlayoff: null,
    tiebreak: "goal-difference",
  },
};

export const SPLIT_LEAGUE_IDS = Object.keys(FORMATS);

export function getSplitLeagueFormat(
  leagueId: string,
  teamCount?: number,
): SplitLeagueFormat | undefined {
  const format = FORMATS[leagueId];
  if (!format) return undefined;
  if (teamCount !== undefined && teamCount !== format.teamCount) return undefined;
  return format;
}

export function isSplitLeague(leagueId: string, teamCount?: number): boolean {
  return Boolean(getSplitLeagueFormat(leagueId, teamCount));
}

/** ¿Este calendario ya nació con formato de fases? (save nuevo / rollover) */
export function hasPhaseFixtures(fixtures: readonly PhaseFixtureLike[]): boolean {
  return fixtures.some((fixture) => Boolean(fixture.phaseId));
}

export type PhaseStandingRow = {
  teamId: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  gf: number;
  ga: number;
  gd: number;
  points: number;
  position: number;
  regularPosition: number | null;
  regularPoints: number | null;
  /** Puntos con los que entró al split tras el ajuste (halving). */
  carryPoints: number | null;
  /** Medio punto de redondeo rumano: primer desempate tras los puntos. */
  roundingBonus: boolean;
  phaseGroupId: string | null;
  phaseGroupLabel: string | null;
  /** Tabla paralela (promedios/cociente): puntos por partido de la ventana. */
  average?: number | null;
  /** Temporadas/torneos que entran en la ventana de la tabla paralela. */
  seasonsCounted?: number;
};

function emptyRow(teamId: string): PhaseStandingRow {
  return {
    teamId,
    played: 0,
    won: 0,
    drawn: 0,
    lost: 0,
    gf: 0,
    ga: 0,
    gd: 0,
    points: 0,
    position: 0,
    regularPosition: null,
    regularPoints: null,
    carryPoints: null,
    roundingBonus: false,
    phaseGroupId: null,
    phaseGroupLabel: null,
  };
}

function applyScore(row: PhaseStandingRow, goalsFor: number, goalsAgainst: number) {
  row.played += 1;
  row.gf += goalsFor;
  row.ga += goalsAgainst;
  if (goalsFor > goalsAgainst) {
    row.won += 1;
    row.points += 3;
  } else if (goalsFor < goalsAgainst) {
    row.lost += 1;
  } else {
    row.drawn += 1;
    row.points += 1;
  }
  row.gd = row.gf - row.ga;
}

type RawRow = ReturnType<typeof emptyRow> & { phaseGf: number; phaseGa: number };

function accumulate(
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
  include: (fixture: PhaseFixtureLike) => boolean,
): Map<string, RawRow> {
  const rows = new Map<string, RawRow>(
    teamIds.map((teamId) => [teamId, { ...emptyRow(teamId), phaseGf: 0, phaseGa: 0 }]),
  );
  for (const fixture of fixtures) {
    if (!fixture.result || !include(fixture)) continue;
    const home = rows.get(fixture.homeId);
    const away = rows.get(fixture.awayId);
    if (!home || !away) continue;
    applyScore(home, fixture.result.homeGoals, fixture.result.awayGoals);
    applyScore(away, fixture.result.awayGoals, fixture.result.homeGoals);
    if (fixture.phaseId === "split" || fixture.phaseId === "placement") {
      home.phaseGf += fixture.result.homeGoals;
      home.phaseGa += fixture.result.awayGoals;
      away.phaseGf += fixture.result.awayGoals;
      away.phaseGa += fixture.result.homeGoals;
    }
  }
  return rows;
}

function headToHead(
  a: RawRow,
  b: RawRow,
  fixtures: readonly PhaseFixtureLike[],
): number {
  let aPoints = 0;
  let bPoints = 0;
  let aGd = 0;
  let bGd = 0;
  let aGf = 0;
  let bGf = 0;
  for (const fixture of fixtures) {
    if (!fixture.result || fixture.countsForStandings === false) continue;
    const isAB = fixture.homeId === a.teamId && fixture.awayId === b.teamId;
    const isBA = fixture.homeId === b.teamId && fixture.awayId === a.teamId;
    if (!isAB && !isBA) continue;
    const aGoals = isAB ? fixture.result.homeGoals : fixture.result.awayGoals;
    const bGoals = isAB ? fixture.result.awayGoals : fixture.result.homeGoals;
    aGf += aGoals;
    bGf += bGoals;
    aGd += aGoals - bGoals;
    bGd += bGoals - aGoals;
    if (aGoals > bGoals) aPoints += 3;
    else if (bGoals > aGoals) bPoints += 3;
    else {
      aPoints += 1;
      bPoints += 1;
    }
  }
  return bPoints - aPoints || bGd - aGd || bGf - aGf;
}

function compareRows(
  format: SplitLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  options: { phaseStatsOnly?: boolean } = {},
) {
  return (a: RawRow, b: RawRow): number => {
    if (b.points !== a.points) return b.points - a.points;
    // Rumanía: puntos sin redondear (medio punto) y puntos de la regular
    // desempatan antes que cualquier criterio de goles.
    if (a.roundingBonus !== b.roundingBonus) return a.roundingBonus ? -1 : 1;
    if (
      format.leagueId === "superliga" &&
      (a.regularPoints ?? 0) !== (b.regularPoints ?? 0)
    ) {
      return (b.regularPoints ?? 0) - (a.regularPoints ?? 0);
    }
    if (format.tiebreak === "head-to-head") {
      const h2h = headToHead(a, b, fixtures);
      if (h2h !== 0) return h2h;
    }
    const aGd = options.phaseStatsOnly ? a.phaseGf - a.phaseGa : a.gd;
    const bGd = options.phaseStatsOnly ? b.phaseGf - b.phaseGa : b.gd;
    const aGf = options.phaseStatsOnly ? a.phaseGf : a.gf;
    const bGf = options.phaseStatsOnly ? b.phaseGf : b.gf;
    if (format.tiebreak === "goals-for") {
      if (bGf !== aGf) return bGf - aGf;
      if (bGd !== aGd) return bGd - aGd;
    } else {
      if (bGd !== aGd) return bGd - aGd;
      if (bGf !== aGf) return bGf - aGf;
    }
    if (b.won !== a.won) return b.won - a.won;
    return a.teamId.localeCompare(b.teamId);
  };
}

function stripRaw(row: RawRow): PhaseStandingRow {
  const { phaseGf: _phaseGf, phaseGa: _phaseGa, ...rest } = row;
  return rest;
}

/** Clasificación de la fase regular (o de toda la liga si aún no hay split). */
export function computeRegularStandings(
  format: SplitLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
): PhaseStandingRow[] {
  const rows = accumulate(
    fixtures,
    teamIds,
    (fixture) => fixture.phaseId === "regular" && fixture.countsForStandings !== false,
  );
  const sorted = [...rows.values()].sort(compareRows(format, fixtures));
  sorted.forEach((row, index) => {
    row.position = index + 1;
    row.regularPosition = index + 1;
    row.regularPoints = row.points;
    const destination = format.groups.find(
      (definition) => index + 1 >= definition.from && index + 1 <= definition.to,
    );
    row.phaseGroupId = destination?.id ?? null;
    row.phaseGroupLabel = destination?.label ?? null;
  });
  return sorted.map(stripRaw);
}

function tieWinner(fixtures: readonly PhaseFixtureLike[]): string | null {
  if (fixtures.length === 0 || fixtures.some((fixture) => !fixture.result)) return null;
  const goals = new Map<string, number>();
  for (const fixture of fixtures) {
    const result = fixture.result!;
    goals.set(
      fixture.homeId,
      (goals.get(fixture.homeId) ?? 0) + result.homeGoals + (result.extraTime?.homeGoals ?? 0),
    );
    goals.set(
      fixture.awayId,
      (goals.get(fixture.awayId) ?? 0) + result.awayGoals + (result.extraTime?.awayGoals ?? 0),
    );
  }
  const [first, second] = [...goals.entries()];
  if (!first || !second) return null;
  if (first[1] !== second[1]) return first[1] > second[1] ? first[0] : second[0];
  const penalties = fixtures[fixtures.length - 1].result?.penalties;
  if (penalties && penalties.homeGoals !== penalties.awayGoals) {
    const last = fixtures[fixtures.length - 1];
    return penalties.homeGoals > penalties.awayGoals ? last.homeId : last.awayId;
  }
  // Sin prórroga/penaltis registrados (partido del usuario empatado en vivo):
  // desempate determinista por id de eliminatoria, nunca aleatorio al releer.
  const seed = fixtures.map((fixture) => fixture.id).join("|");
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  return hash % 2 === 0 ? first[0] : second[0];
}

/**
 * Clasificación final (o provisional tras el corte) con posiciones bloqueadas:
 * nadie del grupo bajo puede adelantar a nadie del grupo alto aunque sume más
 * puntos, y los puntos del split ya llevan el halving aplicado donde toca.
 */
export function computeSplitStandings(
  format: SplitLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
): PhaseStandingRow[] {
  const regular = computeRegularStandings(format, fixtures, teamIds);
  const splitFixtures = fixtures.filter(
    (fixture) => fixture.phaseId === "split" || fixture.phaseId === "placement",
  );
  if (splitFixtures.length === 0) return regular;

  const regularByTeam = new Map(regular.map((row) => [row.teamId, row]));
  const totals = accumulate(
    fixtures,
    teamIds,
    (fixture) => fixture.countsForStandings !== false && fixture.phaseId !== "european-playoff",
  );

  const finalRows: PhaseStandingRow[] = [];
  for (const definition of format.groups) {
    const members = regular.filter(
      (row) =>
        (row.regularPosition ?? 0) >= definition.from &&
        (row.regularPosition ?? 0) <= definition.to,
    );
    const rows: RawRow[] = members.map((member) => {
      const total = totals.get(member.teamId)!;
      const regularPoints = member.points;
      const carryPoints =
        definition.pointsCarry === "halved-up"
          ? Math.ceil(regularPoints / 2)
          : regularPoints;
      const splitPoints = total.points - regularPoints;
      return {
        ...total,
        points: carryPoints + splitPoints,
        regularPosition: member.regularPosition,
        regularPoints,
        carryPoints,
        roundingBonus:
          definition.pointsCarry === "halved-up" && regularPoints % 2 === 1,
        phaseGroupId: definition.id,
        phaseGroupLabel: definition.label,
      };
    });

    if (definition.kind === "placement") {
      // Chequia: el grupo medio se resuelve por eliminatoria doble. Ganador
      // 7º, finalista 8º y perdedores de semifinal por posición regular.
      const semis = splitFixtures.filter(
        (fixture) => fixture.groupId === definition.id && fixture.leaguePlayoff?.stage === "semifinal",
      );
      const final = splitFixtures.filter(
        (fixture) => fixture.groupId === definition.id && fixture.leaguePlayoff?.stage === "final",
      );
      const semiTies = new Map<string, PhaseFixtureLike[]>();
      for (const fixture of semis) {
        const tieId = fixture.leaguePlayoff!.tieId;
        semiTies.set(tieId, [...(semiTies.get(tieId) ?? []), fixture]);
      }
      const semiWinners = [...semiTies.values()].map(tieWinner);
      const finalWinner = tieWinner(final);
      const order = (row: RawRow): number => {
        if (finalWinner) {
          if (row.teamId === finalWinner) return 0;
          if (semiWinners.includes(row.teamId)) return 1;
          return 2 + (row.regularPosition ?? 99);
        }
        return row.regularPosition ?? 99;
      };
      rows.sort((a, b) => order(a) - order(b));
    } else {
      rows.sort(
        compareRows(format, fixtures, { phaseStatsOnly: Boolean(definition.resetGoalStats) }),
      );
    }
    rows.forEach((row, index) => {
      row.position = definition.from + index;
      finalRows.push(stripRaw(row));
    });
  }
  return finalRows.sort((a, b) => a.position - b.position);
}

export type LeaguePhaseTable = {
  id: string;
  label: string;
  kind: "regular" | "group" | "final" | "tournament" | "parallel";
  rows: PhaseStandingRow[];
  /** Campeón del torneo corto si ya está decidido. */
  championId?: string | null;
  /** Nota explicativa de la pestaña (cascada de plazas, ventana, multa...). */
  note?: string;
};

export function getSplitPhaseTables(
  format: SplitLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
): LeaguePhaseTable[] {
  const regular = computeRegularStandings(format, fixtures, teamIds);
  const final = computeSplitStandings(format, fixtures, teamIds);
  const hasSplit = fixtures.some(
    (fixture) => fixture.phaseId === "split" || fixture.phaseId === "placement",
  );
  if (!hasSplit) {
    return [{ id: "regular", label: "Fase regular", kind: "regular", rows: regular }];
  }
  return [
    { id: "final", label: "Clasificación final", kind: "final", rows: final },
    ...format.groups.map((definition) => ({
      id: definition.id,
      label: definition.label,
      kind: "group" as const,
      rows: final.filter((row) => row.phaseGroupId === definition.id),
    })),
    { id: "regular", label: "Fase regular", kind: "regular" as const, rows: regular },
  ];
}

/** Emparejamientos de una vuelta (método del círculo) para un grupo. */
function roundRobinRounds(teamIds: readonly string[]): Array<Array<[string, string]>> {
  const ids = teamIds.slice();
  if (ids.length % 2 !== 0) ids.push("__BYE__");
  const rounds: Array<Array<[string, string]>> = [];
  let array = ids.slice();
  for (let round = 0; round < ids.length - 1; round += 1) {
    const pairings: Array<[string, string]> = [];
    for (let index = 0; index < ids.length / 2; index += 1) {
      const a = array[index];
      const b = array[ids.length - 1 - index];
      if (a !== "__BYE__" && b !== "__BYE__") pairings.push([a, b]);
    }
    rounds.push(pairings);
    array = [array[0], array[ids.length - 1], ...array.slice(1, ids.length - 1)];
  }
  return rounds;
}

function homeMeetings(
  fixtures: readonly PhaseFixtureLike[],
  homeId: string,
  awayId: string,
): number {
  return fixtures.filter(
    (fixture) => fixture.homeId === homeId && fixture.awayId === awayId,
  ).length;
}

export type GeneratedPhaseFixture = PhaseFixtureLike & {
  competition: "league";
  league: string;
  round: string;
};

function makeFixture(
  format: SplitLeagueFormat,
  matchday: number,
  homeId: string,
  awayId: string,
  phaseId: string,
  phaseLabel: string,
  groupId: string,
  groupLabel: string,
  extra: Partial<GeneratedPhaseFixture> = {},
): GeneratedPhaseFixture {
  return {
    id: `${format.leagueId}-r${matchday}-${homeId}-${awayId}`,
    competition: "league",
    league: format.leagueId,
    matchday,
    round: phaseLabel,
    homeId,
    awayId,
    phaseId,
    phaseLabel,
    groupId,
    groupLabel,
    countsForStandings: true,
    ...extra,
  };
}

function groupFixtures(
  format: SplitLeagueFormat,
  definition: SplitGroupDefinition,
  members: readonly string[],
  existing: readonly PhaseFixtureLike[],
): GeneratedPhaseFixture[] {
  if (definition.legs <= 0) return [];
  const baseRounds = roundRobinRounds(members);
  const fixtures: GeneratedPhaseFixture[] = [];
  const homeCount = new Map<string, number>(members.map((id) => [id, 0]));
  for (let leg = 1; leg <= definition.legs; leg += 1) {
    baseRounds.forEach((pairings, roundIndex) => {
      const matchday = format.regularRounds + (leg - 1) * baseRounds.length + roundIndex + 1;
      for (const [a, b] of pairings) {
        let homeId = a;
        let awayId = b;
        if (definition.legs === 1) {
          // Vuelta única del split: local quien menos veces recibió al rival
          // en la regular (Escocia/Suiza/K League quedan 2-2 por pareja y
          // 19/19 en total); si empatan, el mejor clasificado de la regular
          // en los tres primeros cruces tipo Chequia se equilibra abajo.
          const aHome = homeMeetings(existing, a, b);
          const bHome = homeMeetings(existing, b, a);
          if (bHome < aHome) {
            homeId = b;
            awayId = a;
          } else if (aHome === bHome) {
            // Equilibrar locales dentro del grupo: local quien lleve menos.
            if ((homeCount.get(b) ?? 0) < (homeCount.get(a) ?? 0)) {
              homeId = b;
              awayId = a;
            }
          }
        } else if (leg % 2 === 0) {
          homeId = b;
          awayId = a;
        }
        homeCount.set(homeId, (homeCount.get(homeId) ?? 0) + 1);
        fixtures.push(
          makeFixture(
            format,
            matchday,
            homeId,
            awayId,
            "split",
            definition.label,
            definition.id,
            definition.label,
          ),
        );
      }
    });
  }
  return fixtures;
}

function placementSemifinals(
  format: SplitLeagueFormat,
  definition: SplitGroupDefinition,
  members: readonly string[],
): GeneratedPhaseFixture[] {
  // 7º-10º y 8º-9º, ida y vuelta. La vuelta en casa del mejor clasificado.
  const ties: Array<[string, string, string]> = [
    [members[0], members[3], "placement-semi-1"],
    [members[1], members[2], "placement-semi-2"],
  ];
  const fixtures: GeneratedPhaseFixture[] = [];
  ties.forEach(([better, worse, tieId], tieIndex) => {
    const seeds = [definition.from + tieIndex, definition.to - tieIndex] as const;
    fixtures.push(
      makeFixture(
        format,
        format.regularRounds + 1,
        worse,
        better,
        "placement",
        "Grupo Medio · Semifinal ida",
        definition.id,
        definition.label,
        {
          leaguePlayoff: {
            kind: "placement",
            stage: "semifinal",
            tieId,
            leg: 1,
            homeSeed: seeds[1],
            awaySeed: seeds[0],
          },
        },
      ),
      makeFixture(
        format,
        format.regularRounds + 2,
        better,
        worse,
        "placement",
        "Grupo Medio · Semifinal vuelta",
        definition.id,
        definition.label,
        {
          leaguePlayoff: {
            kind: "placement",
            stage: "semifinal",
            tieId,
            leg: 2,
            homeSeed: seeds[0],
            awaySeed: seeds[1],
          },
        },
      ),
    );
  });
  return fixtures;
}

function placementFinal(
  format: SplitLeagueFormat,
  definition: SplitGroupDefinition,
  fixtures: readonly PhaseFixtureLike[],
  regular: readonly PhaseStandingRow[],
): GeneratedPhaseFixture[] {
  const semis = fixtures.filter(
    (fixture) => fixture.groupId === definition.id && fixture.leaguePlayoff?.stage === "semifinal",
  );
  const ties = new Map<string, PhaseFixtureLike[]>();
  for (const fixture of semis) {
    const tieId = fixture.leaguePlayoff!.tieId;
    ties.set(tieId, [...(ties.get(tieId) ?? []), fixture]);
  }
  const winners = [...ties.values()].map(tieWinner);
  if (winners.length !== 2 || winners.some((winner) => !winner)) return [];
  const seedOf = (teamId: string) =>
    regular.find((row) => row.teamId === teamId)?.regularPosition ?? 99;
  const [better, worse] = (winners as string[]).sort((a, b) => seedOf(a) - seedOf(b));
  return [
    makeFixture(
      format,
      format.regularRounds + 3,
      worse,
      better,
      "placement",
      "Grupo Medio · Final ida",
      definition.id,
      definition.label,
      {
        leaguePlayoff: {
          kind: "placement",
          stage: "final",
          tieId: "placement-final",
          leg: 1,
          homeSeed: seedOf(worse),
          awaySeed: seedOf(better),
        },
      },
    ),
    makeFixture(
      format,
      format.regularRounds + 4,
      better,
      worse,
      "placement",
      "Grupo Medio · Final vuelta",
      definition.id,
      definition.label,
      {
        leaguePlayoff: {
          kind: "placement",
          stage: "final",
          tieId: "placement-final",
          leg: 2,
          homeSeed: seedOf(better),
          awaySeed: seedOf(worse),
        },
      },
    ),
  ];
}

function europeanPlayoffFixtures(
  format: SplitLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  finalRows: readonly PhaseStandingRow[],
  cupChampionId: string | null | undefined,
): GeneratedPhaseFixture[] {
  const existing = fixtures.filter((fixture) => fixture.phaseId === "european-playoff");
  const at = (position: number) => finalRows.find((row) => row.position === position)?.teamId;
  const positionOf = (teamId: string | null | undefined) =>
    finalRows.find((row) => row.teamId === teamId)?.position ?? null;
  const label = "Playoff europeo";
  const single = (
    matchday: number,
    homeId: string,
    awayId: string,
    stage: "semifinal" | "final",
    tieId: string,
    leg: 1 | 2 = 1,
  ) =>
    makeFixture(format, matchday, homeId, awayId, "european-playoff", label, "european-playoff", label, {
      countsForStandings: false,
      leaguePlayoff: {
        kind: "european",
        stage,
        tieId,
        leg,
        homeSeed: positionOf(homeId) ?? 99,
        awaySeed: positionOf(awayId) ?? 99,
      },
    });

  if (format.europeanPlayoff === "denmark") {
    if (existing.length > 0) return [];
    // 7º visita al mejor del grupo campeonato sin plaza europea. Con las
    // plazas tipo UEFA de la app: 1º-3º y campeón de copa ya están dentro.
    const cupPosition = positionOf(cupChampionId);
    const homePosition = [4, 5, 6].find(
      (position) => position !== cupPosition,
    ) ?? 4;
    const awayPosition = cupPosition === 7 ? 8 : 7;
    const homeId = at(homePosition);
    const awayId = at(awayPosition);
    if (!homeId || !awayId) return [];
    return [single(format.leagueRounds + 1, homeId, awayId, "final", "european-final")];
  }

  if (format.europeanPlayoff === "austria" || format.europeanPlayoff === "romania") {
    const semi = existing.filter((fixture) => fixture.leaguePlayoff?.stage === "semifinal");
    const final = existing.filter((fixture) => fixture.leaguePlayoff?.stage === "final");
    if (final.length > 0) return [];
    if (semi.length === 0) {
      // Semifinal única entre 7º y 8º en casa del 7º. Si el campeón de copa
      // es uno de ellos, entra el siguiente del grupo bajo (corrimiento).
      let first = 7;
      let second = 8;
      const cupPosition = positionOf(cupChampionId);
      if (cupPosition === 7) {
        first = 8;
        second = 9;
      } else if (cupPosition === 8) {
        second = 9;
      }
      const homeId = at(first);
      const awayId = at(second);
      if (!homeId || !awayId) return [];
      return [single(format.leagueRounds + 1, homeId, awayId, "semifinal", "european-semi")];
    }
    const semiWinner = tieWinner(semi);
    if (!semiWinner) return [];
    // Final contra el mejor del grupo campeonato sin plaza europea
    // (normalmente 4º en Rumanía y 5º en Austria según plazas de la app;
    // se usa el primero desde esa posición que no sea campeón de copa).
    const startPosition = format.europeanPlayoff === "romania" ? 4 : 5;
    const cupPosition = positionOf(cupChampionId);
    const rivalPosition =
      [startPosition, startPosition + 1, 6].find(
        (position) => position <= 6 && position !== cupPosition,
      ) ?? startPosition;
    const rivalId = at(rivalPosition);
    if (!rivalId || rivalId === semiWinner) return [];
    if (format.europeanPlayoff === "romania") {
      return [
        single(format.leagueRounds + 2, rivalId, semiWinner, "final", "european-final"),
      ];
    }
    // Austria: final a doble partido, vuelta en casa del de mejor posición.
    return [
      single(format.leagueRounds + 2, semiWinner, rivalId, "final", "european-final", 1),
      single(format.leagueRounds + 3, rivalId, semiWinner, "final", "european-final", 2),
    ];
  }
  return [];
}

/**
 * Fixtures de la siguiente fase si la previa ya terminó; [] en caso contrario.
 * Idempotente: si la fase ya existe, no genera nada nuevo.
 */
export function getNextPhaseFixtures(
  format: SplitLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
  options: { cupChampionId?: string | null } = {},
): GeneratedPhaseFixture[] {
  if (!hasPhaseFixtures(fixtures)) return [];
  const regularFixtures = fixtures.filter((fixture) => fixture.phaseId === "regular");
  if (regularFixtures.length === 0 || regularFixtures.some((fixture) => !fixture.result)) {
    return [];
  }
  const regular = computeRegularStandings(format, fixtures, teamIds);
  const hasSplit = fixtures.some(
    (fixture) => fixture.phaseId === "split" || fixture.phaseId === "placement",
  );
  if (!hasSplit) {
    const generated: GeneratedPhaseFixture[] = [];
    for (const definition of format.groups) {
      const members = regular
        .filter(
          (row) =>
            (row.regularPosition ?? 0) >= definition.from &&
            (row.regularPosition ?? 0) <= definition.to,
        )
        .map((row) => row.teamId);
      if (members.length !== definition.to - definition.from + 1) return [];
      if (definition.kind === "placement") {
        generated.push(...placementSemifinals(format, definition, members));
      } else {
        generated.push(...groupFixtures(format, definition, members, fixtures));
      }
    }
    return generated;
  }

  // Final del grupo medio checo cuando acaban las semifinales.
  const placement = format.groups.find((definition) => definition.kind === "placement");
  if (placement) {
    const hasFinal = fixtures.some(
      (fixture) => fixture.groupId === placement.id && fixture.leaguePlayoff?.stage === "final",
    );
    if (!hasFinal) {
      const final = placementFinal(format, placement, fixtures, regular);
      if (final.length > 0) return final;
    }
  }

  const splitComplete = fixtures
    .filter((fixture) => fixture.phaseId === "split" || fixture.phaseId === "placement")
    .every((fixture) => Boolean(fixture.result));
  if (!splitComplete || !format.europeanPlayoff || format.europeanPlayoff === "greece-group") {
    return [];
  }
  const finalRows = computeSplitStandings(format, fixtures, teamIds);
  return europeanPlayoffFixtures(format, fixtures, finalRows, options.cupChampionId);
}

/** Ganador del playoff europeo (o del grupo Europa griego si le toca plaza). */
export function getEuropeanPlayoffWinner(
  format: SplitLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
  cupChampionId?: string | null,
): string | null {
  if (format.europeanPlayoff === "greece-group") {
    const finalRows = computeSplitStandings(format, fixtures, teamIds);
    const cupPosition = finalRows.find((row) => row.teamId === cupChampionId)?.position;
    // La plaza del grupo Europa solo existe si el campeón de copa acabó top-4.
    if (!cupChampionId || !cupPosition || cupPosition > 4) return null;
    return finalRows.find((row) => row.position === 5)?.teamId ?? null;
  }
  if (!format.europeanPlayoff) return null;
  const final = fixtures.filter(
    (fixture) =>
      fixture.phaseId === "european-playoff" && fixture.leaguePlayoff?.stage === "final",
  );
  return tieWinner(final);
}

export function isSplitSeasonComplete(
  format: SplitLeagueFormat,
  fixtures: readonly PhaseFixtureLike[],
  teamIds: readonly string[],
): boolean {
  if (!hasPhaseFixtures(fixtures)) return false;
  if (fixtures.some((fixture) => !fixture.result)) return false;
  return getNextPhaseFixtures(format, fixtures, teamIds).length === 0 &&
    fixtures.some((fixture) => fixture.phaseId === "split" || fixture.phaseId === "placement");
}
