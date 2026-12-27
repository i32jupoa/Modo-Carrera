/**
 * Competiciones continentales y supercopas jugables:
 *  - 13 supercopas con formato real adaptado a fechas ago-may.
 *  - Concacaf Champions Cup (16 clubes MLS + Liga MX).
 *  - Copa Intercontinental: 6 campeones de confederación con cuadro
 *    escalonado real (UEFA espera en la final).
 *  - Rondas clasificatorias europeas jugables dentro de Champions,
 *    Europa League y Conference League.
 *
 * Primera temporada (2026/27): supercopas e Intercontinental con los
 * participantes reales conocidos el 16-12-2026. Desde el primer
 * rollover, cada plaza sale del procedimiento real aplicado a los
 * campeones/tablas de la temporada anterior en la partida. La plaza CAF
 * la ocupa Mamelodi Sundowns como club invitado: no hay liga sudafricana
 * ni Champions africana jugable en la app.
 *
 * Todo vive en `save.faseL`. Los fixtures usan `competition: "cup"` con
 * fecha propia y detalle clicable como Champions/Libertadores.
 */
import { getAllTeams, LEAGUES, teamById, type Team } from "@/data/teams";
import type { Fixture, Standing } from "@/lib/season";
import type { SimResult } from "@/lib/simulation";
import {
  computeMlsStandings,
  getMlsChampions,
  mlsConcacafMeritOrder,
} from "@/lib/leagueFormats/mlsFormat";
import {
  computeAccumulatedStandings,
  getShortLeagueFormat,
  getShortTournamentChampions,
} from "@/lib/leagueFormats/shortTournaments";
import {
  europeanQualifyingWindow,
  GROUP_DRAW_DATES,
  SUPERCUP_DRAW_DATES,
} from "@/lib/drawChronology";
import { addIsoDays } from "@/lib/season/calendarFactory";

export type FaseLKind = "supercup" | "concacaf" | "clubworld" | "qualifying";

export type FaseLCompetitionState = {
  id: string;
  name: string;
  kind: FaseLKind;
  leagueId?: string;
  participants: string[];
  champion: string | null;
  phase: string;
  /** Solo rondas clasificatorias: competición europea a la que dan acceso. */
  europeanCompetition?: "ucl" | "uel" | "uecl";
  /** Variante de procedimiento (Trofeo argentino / Supercopa Liga MX). */
  variant?: "trofeo-de-campeones" | "supercopa-liga-mx";
  /** Plazas por confederación de la Intercontinental, en orden de cuadro. */
  intercontinentalSlots?: {
    uefa: string;
    conmebol: string;
    concacaf: string;
    caf: string;
    afc: string;
    ofc: string;
  };
};

export type FaseLQualification = {
  seasonStartYear: number;
  supercups: Record<string, string[]>;
  supercupVariants?: Record<string, FaseLCompetitionState["variant"]>;
  concacaf: string[];
  clubWorld: string[];
  /** Compatibilidad: ya no se siembra por fuerza en la primera temporada. */
  seeded?: boolean;
  /** true si son los participantes reales de la primera temporada. */
  realFirstYear?: boolean;
};

export type FaseLState = {
  seasonStartYear: number;
  competitions: Record<string, FaseLCompetitionState>;
  fixtures: Fixture[];
  prizesAwarded: string[];
  /** Rondas clasificatorias ya resueltas y plazas finales aplicadas. */
  qualifyingFinalized?: boolean;
};

export type FaseLSaveLike = {
  season?: string;
  standings?: Record<string, Standing[] | undefined>;
  fixtures?: Record<string, Fixture[] | undefined>;
  cupFixtures?: Record<string, unknown>;
  cupChampion?: Record<string, string | null | undefined>;
  teamLeagueOverrides?: Record<string, string>;
  uclChampion?: string | null;
  uelChampion?: string | null;
  ueclChampion?: string | null;
  libertadoresChampion?: string | null;
  sudamericanaChampion?: string | null;
  afcChampion?: string | null;
  libertadores?: { champion?: string | null; participants?: string[] } | null;
  sudamericana?: { champion?: string | null; participants?: string[] } | null;
  afc?: { champion?: string | null; participants?: string[] } | null;
  ucl?: { participants?: string[] } | null;
  uel?: { participants?: string[] } | null;
  uecl?: { participants?: string[] } | null;
  faseL?: FaseLState | null;
  faseLQualification?: FaseLQualification;
  europeanQualification?: {
    seasonStartYear: number;
    ucl: string[];
    uel: string[];
    uecl: string[];
    entrants?: Array<{
      teamId: string;
      competition: "ucl" | "uel" | "uecl";
      entry: "direct" | "qualifying";
    }>;
    qualifying?: Array<{
      competition: "ucl" | "uel" | "uecl";
      homeId: string;
      awayId: string;
      loserDestination: "uel" | "uecl" | "out";
    }>;
  };
};

export type SupercupDefinition = {
  id: string;
  name: string;
  leagueId: string;
  teams: 2 | 4;
  /** [mes, día] nominales de semifinales (4) y final, en calendario ago-may. */
  semiDates?: Array<[number, number]>;
  finalDate: [number, number];
  /** Rival si el campeón de liga también gana la copa. */
  doubleWinnerRival?: "leagueRunnerUp" | "cupRunnerUp";
  /** Semifinales por sorteo (España y Arabia Saudí), no por cruce fijo. */
  drawSemis?: boolean;
};

export const SUPERCUPS: SupercupDefinition[] = [
  // España: final four (campeón y subcampeón de liga + campeón y
  // subcampeón de copa) con semifinales por sorteo, como la saudí.
  // La edición 2027 se juega en febrero.
  {
    id: "supercopa-es",
    name: "Supercopa de España",
    leagueId: "laliga",
    teams: 4,
    semiDates: [
      [2, 2],
      [2, 3],
    ],
    finalDate: [2, 6],
    drawSemis: true,
  },
  {
    id: "community-shield",
    name: "Community Shield",
    leagueId: "premier",
    teams: 2,
    finalDate: [8, 9],
  },
  // Italia: vuelve al partido único; si hay doblete entra el finalista
  // de Coppa Italia.
  {
    id: "supercoppa-it",
    name: "Supercoppa Italiana",
    leagueId: "seriea",
    teams: 2,
    finalDate: [12, 22],
    doubleWinnerRival: "cupRunnerUp",
  },
  {
    id: "dfl-supercup",
    name: "Supercopa de Alemania",
    leagueId: "bundesliga",
    teams: 2,
    finalDate: [8, 8],
  },
  {
    id: "trophee-fr",
    name: "Trophée des Champions",
    leagueId: "ligue1",
    teams: 2,
    finalDate: [8, 6],
  },
  {
    id: "supertaca-pt",
    name: "Supertaça de Portugal",
    leagueId: "ligaportugal",
    teams: 2,
    finalDate: [7, 30],
    doubleWinnerRival: "cupRunnerUp",
  },
  {
    id: "johan-cruijff",
    name: "Johan Cruijff Schaal",
    leagueId: "eredivisie",
    teams: 2,
    finalDate: [8, 2],
  },
  {
    id: "supercoupe-be",
    name: "Supercopa de Bélgica",
    leagueId: "1aproleague",
    teams: 2,
    finalDate: [7, 25],
    doubleWinnerRival: "cupRunnerUp",
  },
  // Turquía: la edición de ene-2027 es la última a 4; después se aplica
  // el clásico campeón de liga vs campeón de copa (supuesto documentado).
  {
    id: "super-kupa-tr",
    name: "Supercopa de Turquía",
    leagueId: "trendyolsperlig",
    teams: 4,
    doubleWinnerRival: "cupRunnerUp",
    semiDates: [
      [1, 5],
      [1, 6],
    ],
    finalDate: [1, 10],
  },
  {
    id: "supercopa-br",
    name: "Supercopa de Brasil",
    leagueId: "brasileirao",
    teams: 2,
    finalDate: [2, 1],
  },
  {
    id: "supercopa-ar",
    name: "Supercopa Argentina",
    leagueId: "lpf",
    teams: 2,
    finalDate: [3, 11],
  },
  {
    id: "saudi-super",
    name: "Supercopa de Arabia Saudí",
    leagueId: "roshnsaudileague",
    teams: 4,
    semiDates: [
      [12, 19],
      [12, 20],
    ],
    finalDate: [12, 23],
    drawSemis: true,
  },
  // México: Campeón de Campeones = campeón Apertura vs campeón Clausura.
  {
    id: "campeon-de-campeones",
    name: "Campeón de Campeones",
    leagueId: "ligabbvamx",
    teams: 2,
    finalDate: [7, 19],
  },
];

export const CONCACAF_ID = "concacaf";
export const CLUB_WORLD_ID = "clubworld";
export const CONCACAF_NAME = "Concacaf Champions Cup";
export const CLUB_WORLD_NAME = "Intercontinental";
export const INTERCONTINENTAL_NAME = CLUB_WORLD_NAME;
export const MAMELODI_SUNDOWNS_ID = "mamelodisundowns";

/**
 * Participantes reales de la primera temporada (2026/27), en orden de
 * cuadro. Corte: 16-12-2026. Brasil usa la edición que cae dentro de la
 * temporada (Flamengo–Palmeiras, ene-2027); Argentina y México, la
 * última edición completa conocida (la siguiente aún no tenía ambos
 * finalistas). Arabia excluye a Al-Hilal por sanción en la edición real.
 */
export const REAL_FIRST_YEAR_SUPERCUPS: Record<string, string[]> = {
  "supercopa-es": ["bar", "atm", "rso", "rma"],
  "community-shield": ["ars", "mci"],
  "supercoppa-it": ["int", "laz"],
  "dfl-supercup": ["bay", "bvb"],
  "trophee-fr": ["psg", "rcl"],
  "supertaca-pt": ["fcporto", "torreense"],
  "johan-cruijff": ["psv", "az"],
  "supercoupe-be": ["clubbrugge", "runionstg"],
  "super-kupa-tr": ["galatasaray", "konyaspor", "trabzonspor", "fenerbahe"],
  "supercopa-br": ["flamengo", "palmeiras"],
  "supercopa-ar": ["estudiantes", "indrivadavia"],
  "saudi-super": ["alqadsiah", "alahli", "alnassr", "alkholood"],
  "campeon-de-campeones": ["toluca", "cruzazul"],
};

/** Intercontinental 2026 real: UEFA, CONMEBOL, CONCACAF, CAF, AFC, OFC. */
export const REAL_FIRST_YEAR_INTERCONTINENTAL = [
  "psg",
  "palmeiras",
  "toluca",
  MAMELODI_SUNDOWNS_ID,
  "alahli",
  "aucklandfc",
];

/** Turquía solo es a 4 en la primera temporada; después, final a 2. */
export function supercupTeamCount(definition: SupercupDefinition, seasonStartYear: number): 2 | 4 {
  if (definition.id === "super-kupa-tr" && seasonStartYear > 2026) return 2;
  return definition.teams;
}

export const FASE_L_PRIZES: Record<
  string,
  { participation: number; win: number; champion: number }
> = {
  supercup: { participation: 250_000, win: 150_000, champion: 1_000_000 },
  concacaf: { participation: 600_000, win: 120_000, champion: 3_000_000 },
  clubworld: { participation: 1_500_000, win: 500_000, champion: 8_000_000 },
  qualifying: { participation: 400_000, win: 200_000, champion: 0 },
};

function strength(team: Team): number {
  return (team.att || 0) + (team.mid || 0) + (team.def || 0);
}

function byStrength(ids: string[]): string[] {
  return [...ids].sort((a, b) => {
    try {
      return strength(teamById(b)) - strength(teamById(a)) || a.localeCompare(b);
    } catch {
      return a.localeCompare(b);
    }
  });
}

function unique(ids: Array<string | null | undefined>): string[] {
  const out: string[] = [];
  for (const id of ids) {
    if (id && !out.includes(id)) out.push(id);
  }
  return out;
}

/** Fecha civil dentro de la temporada ago-may (jul-dic = año inicial). */
export function faseLDate(seasonStartYear: number, month: number, day: number): string {
  const year = month >= 7 ? seasonStartYear : seasonStartYear + 1;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function addDays(iso: string, days: number): string {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

/** Orden de mérito de una liga: tabla final si se jugó; si no, fuerza. */
export function faseLLeagueMerit(save: FaseLSaveLike, leagueId: string): string[] {
  const teams = getAllTeams({ teamLeagueOverrides: save.teamLeagueOverrides ?? {} }).filter(
    (team) => String(team.league) === leagueId,
  );
  const ids = new Set(teams.map((team) => team.id));
  const table = save.standings?.[leagueId] ?? [];
  const played = table.some((row) => (row.played ?? 0) > 0);
  if (!played) return byStrength(teams.map((team) => team.id));
  const ordered = [...table]
    .sort(
      (a, b) =>
        (a.position != null && b.position != null ? a.position - b.position : 0) ||
        b.points - a.points ||
        b.gd - a.gd ||
        b.gf - a.gf,
    )
    .map((row) => row.teamId)
    .filter((id) => ids.has(id));
  return unique([...ordered, ...byStrength(teams.map((team) => team.id))]);
}

function cupFinalists(
  save: FaseLSaveLike,
  leagueId: string,
): { champion: string | null; runnerUp: string | null } {
  const champion = save.cupChampion?.[leagueId] ?? null;
  const list = save.cupFixtures?.[leagueId];
  let runnerUp: string | null = null;
  if (Array.isArray(list)) {
    const finals = (list as Fixture[]).filter(
      (fixture) =>
        fixture?.result &&
        /final/i.test(String(fixture.round ?? "")) &&
        !/semi|cuartos|octavos/i.test(String(fixture.round ?? "")),
    );
    const final = finals[finals.length - 1];
    if (final) {
      const winner =
        champion ??
        (final.result!.homeGoals > final.result!.awayGoals
          ? final.homeId
          : final.result!.awayGoals > final.result!.homeGoals
            ? final.awayId
            : null);
      runnerUp =
        winner === final.homeId ? final.awayId : winner === final.awayId ? final.homeId : null;
      return { champion: winner, runnerUp };
    }
  }
  return { champion, runnerUp };
}

function shortChampions(save: FaseLSaveLike, leagueId: string): string[] {
  const fixtures = save.fixtures?.[leagueId] ?? [];
  const teamIds = faseLLeagueMerit(save, leagueId);
  const format = getShortLeagueFormat(leagueId, teamIds.length);
  if (!format || fixtures.length === 0) return [];
  try {
    return unique(
      getShortTournamentChampions(format, fixtures as never, teamIds).map(
        (champion) => champion.championId,
      ),
    );
  } catch {
    return [];
  }
}

function shortChampionDetails(
  save: FaseLSaveLike,
  leagueId: string,
): Array<{ tournamentId: string; championId: string | null }> {
  const fixtures = save.fixtures?.[leagueId] ?? [];
  const teamIds = faseLLeagueMerit(save, leagueId);
  const format = getShortLeagueFormat(leagueId, teamIds.length);
  if (!format || fixtures.length === 0) return [];
  try {
    return getShortTournamentChampions(format, fixtures as never, teamIds).map((champion) => ({
      tournamentId: champion.tournamentId,
      championId: champion.championId,
    }));
  } catch {
    return [];
  }
}

function supercupParticipants(
  save: FaseLSaveLike,
  definition: SupercupDefinition,
  seasonStartYear: number,
): { participants: string[]; variant?: FaseLCompetitionState["variant"] } {
  const merit = faseLLeagueMerit(save, definition.leagueId);
  const teamCount = supercupTeamCount(definition, seasonStartYear);

  if (definition.id === "campeon-de-campeones") {
    const details = shortChampionDetails(save, definition.leagueId);
    const apertura = details.find((item) => item.tournamentId === "apertura")?.championId;
    const clausura = details.find((item) => item.tournamentId === "clausura")?.championId;
    if (apertura && clausura && apertura === clausura) {
      // Mismo campeón de Apertura y Clausura: Campeón de Campeones
      // automático y Supercopa de la Liga MX contra el anterior ganador.
      const previousChampion =
        save.faseL?.competitions?.[definition.id]?.champion ?? merit.find((id) => id !== apertura);
      return {
        participants: unique([apertura, previousChampion, ...merit]).slice(0, 2),
        variant: "supercopa-liga-mx",
      };
    }
    return { participants: unique([apertura, clausura, ...merit]).slice(0, 2) };
  }

  if (definition.id === "supercopa-ar") {
    // Trofeo de Campeones (Apertura vs Clausura) y después Supercopa
    // contra el campeón de Copa Argentina. Si el ganador del Trofeo es
    // también campeón de Copa, la final la juega el perdedor del Trofeo.
    const details = shortChampionDetails(save, definition.leagueId);
    const apertura = details.find((item) => item.tournamentId === "apertura")?.championId;
    const clausura = details.find((item) => item.tournamentId === "clausura")?.championId;
    const { champion: cupChampion } = cupFinalists(save, definition.leagueId);
    const trofeoRival =
      apertura && clausura && apertura !== clausura
        ? clausura
        : merit.find((id) => id !== apertura);
    return {
      participants: unique([apertura, trofeoRival, cupChampion, ...merit]).slice(0, 3),
      variant: "trofeo-de-campeones",
    };
  }

  const leagueChampion = merit[0];
  const leagueRunnerUp = merit[1];
  const { champion: cupChampion, runnerUp: cupRunnerUp } = cupFinalists(save, definition.leagueId);

  if (definition.id === "saudi-super") {
    // Campeón y subcampeón de liga + campeón y subcampeón de King's Cup;
    // duplicados se rellenan por clasificación de liga. Semis por sorteo.
    return {
      participants: unique([
        leagueChampion,
        leagueRunnerUp,
        cupChampion,
        cupRunnerUp,
        ...merit,
      ]).slice(0, 4),
    };
  }

  if (teamCount === 2) {
    const doubleWinnerRival =
      definition.doubleWinnerRival === "cupRunnerUp" ? cupRunnerUp : leagueRunnerUp;
    const rival = cupChampion && cupChampion !== leagueChampion ? cupChampion : doubleWinnerRival;
    return { participants: unique([leagueChampion, rival, ...merit]).slice(0, 2) };
  }

  // Final four España/Turquía: campeón liga vs subcampeón copa y campeón
  // copa vs subcampeón liga. Duplicados/huecos se cubren con el siguiente
  // clasificado de liga.
  const wanted = [leagueChampion, cupRunnerUp, cupChampion, leagueRunnerUp];
  const filled: string[] = [];
  for (const id of wanted) {
    if (id && !filled.includes(id)) filled.push(id);
    else {
      const next =
        merit.find((candidate) => !filled.includes(candidate) && !wanted.includes(candidate)) ??
        merit.find((candidate) => !filled.includes(candidate));
      if (next) filled.push(next);
    }
  }
  return { participants: filled.slice(0, 4) };
}

/**
 * Mérito Concacaf MLS: cascada documentada en F5 (MLS Cup, Supporters'
 * Shield, ganadores de conferencia y tabla general).
 */
export function concacafMlsMerit(save: FaseLSaveLike): string[] {
  const fixtures = save.fixtures?.mls ?? [];
  const teamIds = faseLLeagueMerit(save, "mls");
  if (fixtures.length === 0 || !fixtures.some((fixture) => fixture.result)) return teamIds;
  try {
    const champions = getMlsChampions(fixtures as never, teamIds);
    const east = computeMlsStandings(fixtures as never, teamIds, "east");
    const west = computeMlsStandings(fixtures as never, teamIds, "west");
    const overall = computeMlsStandings(fixtures as never, teamIds, "overall");
    return unique([
      ...mlsConcacafMeritOrder({
        mlsCupChampionId: champions[1]?.championId ?? null,
        shieldChampionId: champions[0]?.championId ?? null,
        eastWinnerId: east[0]?.teamId ?? null,
        westWinnerId: west[0]?.teamId ?? null,
        overallTeamIds: overall.map((row) => row.teamId),
      }),
      ...teamIds,
    ]);
  } catch {
    return teamIds;
  }
}

/** Mérito Concacaf Liga MX: campeones Apertura/Clausura y acumulada. */
export function concacafMxMerit(save: FaseLSaveLike): string[] {
  const merit = faseLLeagueMerit(save, "ligabbvamx");
  const fixtures = save.fixtures?.ligabbvamx ?? [];
  const format = getShortLeagueFormat("ligabbvamx", merit.length);
  let accumulated: string[] = [];
  if (format && fixtures.length > 0) {
    try {
      accumulated = computeAccumulatedStandings(format, fixtures as never, merit).map(
        (row) => row.teamId,
      );
    } catch {
      accumulated = [];
    }
  }
  return unique([...shortChampions(save, "ligabbvamx"), ...accumulated, ...merit]);
}

export function concacafParticipants(save: FaseLSaveLike): string[] {
  const mls = concacafMlsMerit(save).slice(0, 8);
  const mx = concacafMxMerit(save).slice(0, 8);
  // Cuadro cruzado: MLS1 vs MX8, MX1 vs MLS8, MLS2 vs MX7... (adyacentes).
  const bracket: string[] = [];
  for (let i = 0; i < 4; i++) {
    bracket.push(mls[i], mx[7 - i], mx[i], mls[7 - i]);
  }
  return unique(bracket).slice(0, 16);
}

/**
 * Intercontinental por procedimiento real: campeones UEFA, CONMEBOL,
 * CONCACAF, CAF, AFC y OFC. En la app, OFC sale del mejor club neozelandés
 * de la A-League y CAF lo representa Mamelodi Sundowns como invitado
 * (no hay Champions africana jugable).
 */
export function intercontinentalParticipants(save: FaseLSaveLike): string[] {
  const concacafChampion = save.faseL?.competitions?.[CONCACAF_ID]?.champion ?? null;
  const aleagueMerit = faseLLeagueMerit(save, "aleague");
  const ofc =
    aleagueMerit.find((id) => id === "aucklandfc" || id === "wellingtonphoenix") ?? "aucklandfc";
  return [
    save.uclChampion ?? faseLLeagueMerit(save, "premier")[0],
    save.libertadoresChampion ??
      save.libertadores?.champion ??
      faseLLeagueMerit(save, "brasileirao")[0],
    concacafChampion ?? concacafParticipants(save)[0],
    MAMELODI_SUNDOWNS_ID,
    save.afcChampion ?? save.afc?.champion ?? faseLLeagueMerit(save, "roshnsaudileague")[0],
    ofc,
  ].filter(Boolean) as string[];
}

/** Alias histórico interno; el nombre visible es Intercontinental. */
export const clubWorldParticipants = intercontinentalParticipants;

/**
 * Clasificados de la próxima temporada desde la temporada que termina.
 * En 2026/27, sin partidos jugados, son los participantes reales.
 */
export function prepareFaseLQualification(
  save: FaseLSaveLike,
  seasonStartYear: number,
): FaseLQualification {
  const anyPlayed = Object.values(save.standings ?? {}).some((table) =>
    table?.some((row) => (row.played ?? 0) > 0),
  );
  if (seasonStartYear === 2026 && !anyPlayed) {
    return {
      seasonStartYear,
      supercups: Object.fromEntries(
        Object.entries(REAL_FIRST_YEAR_SUPERCUPS).map(([id, ids]) => [id, [...ids]]),
      ),
      supercupVariants: {},
      concacaf: concacafParticipants(save),
      clubWorld: [...REAL_FIRST_YEAR_INTERCONTINENTAL],
      seeded: false,
      realFirstYear: true,
    };
  }
  const supercups: Record<string, string[]> = {};
  const supercupVariants: Record<string, FaseLCompetitionState["variant"]> = {};
  for (const definition of SUPERCUPS) {
    const result = supercupParticipants(save, definition, seasonStartYear);
    supercups[definition.id] = result.participants;
    if (result.variant) supercupVariants[definition.id] = result.variant;
  }
  return {
    seasonStartYear,
    supercups,
    supercupVariants,
    concacaf: concacafParticipants(save),
    clubWorld: intercontinentalParticipants(save),
    seeded: false,
    realFirstYear: false,
  };
}

/* ------------------------------------------------------------------ */
/* Cuadro eliminatorio genérico                                        */
/* ------------------------------------------------------------------ */

type StageConfig = {
  stage: string;
  label: string;
  legs: 1 | 2;
  dates: string[];
  /**
   * Ventana dura de cronología de sorteos: el desplazamiento por descanso
   * nunca puede sacar el partido de ella (previas antes del sorteo de
   * fase liga; cruces sorteados después de su sorteo).
   */
  notBefore?: string;
  notAfter?: string;
};

function stageConfigs(comp: FaseLCompetitionState, seasonStartYear: number): StageConfig[] {
  const y = seasonStartYear;
  const d = (month: number, day: number) => faseLDate(y, month, day);
  if (comp.kind === "supercup") {
    const definition = SUPERCUPS.find((item) => item.id === comp.id);
    if (!definition) return [];
    if (comp.variant === "trofeo-de-campeones") {
      return [
        { stage: "trofeo", label: "Trofeo de Campeones", legs: 1, dates: [d(2, 18)] },
        { stage: "final", label: "Final", legs: 1, dates: [d(...definition.finalDate)] },
      ];
    }
    if (supercupTeamCount(definition, seasonStartYear) === 2 && comp.participants.length <= 2) {
      return [
        {
          stage: "final",
          label: comp.variant === "supercopa-liga-mx" ? "Supercopa de la Liga MX" : "Final",
          legs: 1,
          dates: [d(...definition.finalDate)],
        },
      ];
    }
    const supercupDraw =
      definition.id === "supercopa-es" || definition.id === "saudi-super"
        ? SUPERCUP_DRAW_DATES[definition.id](seasonStartYear)
        : null;
    return [
      {
        stage: "sf",
        label: "Semifinales",
        legs: 1,
        dates: (
          definition.semiDates ?? [
            [1, 7],
            [1, 8],
          ]
        ).map(([m, day]) => d(m, day)),
        // Semis sorteadas (España/Arabia): nunca antes de su sorteo.
        ...(supercupDraw ? { notBefore: addIsoDays(supercupDraw, 1) } : {}),
      },
      { stage: "final", label: "Final", legs: 1, dates: [d(...definition.finalDate)] },
    ];
  }
  if (comp.kind === "concacaf") {
    // Miércoles entre semana, separados de Libertadores (mar/mié de sus
    // semanas), AFC (jueves) y Champions (mar/mié de las suyas).
    return [
      {
        stage: "r16",
        label: "Octavos",
        legs: 2,
        dates: [d(9, 23), d(10, 14)],
        // Los octavos nacen del sorteo del 27 de agosto: nunca antes.
        notBefore: addIsoDays(GROUP_DRAW_DATES.concacaf(seasonStartYear), 1),
      },
      { stage: "qf", label: "Cuartos", legs: 2, dates: [d(11, 18), d(12, 2)] },
      { stage: "sf", label: "Semifinales", legs: 2, dates: [d(3, 10), d(3, 24)] },
      { stage: "final", label: "Final", legs: 1, dates: [d(4, 21)] },
    ];
  }
  if (comp.kind === "clubworld") {
    if (comp.participants.length > 6) {
      // Save antiguo con el cuadro de 8: se termina como empezó.
      return [
        { stage: "qf", label: "Cuartos", legs: 1, dates: [d(12, 1), d(12, 2)] },
        { stage: "sf", label: "Semifinales", legs: 1, dates: [d(12, 15), d(12, 16)] },
        { stage: "final", label: "Final", legs: 1, dates: [d(12, 22)] },
      ];
    }
    // Cuadro escalonado real: play-off African-Asian-Pacific, segunda
    // ronda + Derby of the Americas, Challenger Cup y final con UEFA.
    return [
      { stage: "aap", label: "Play-off African-Asian-Pacific", legs: 1, dates: [d(9, 17)] },
      { stage: "second", label: "Segunda ronda", legs: 1, dates: [d(10, 15), d(12, 9)] },
      { stage: "challenger", label: "Challenger Cup", legs: 1, dates: [d(12, 15)] },
      { stage: "final", label: "Final", legs: 1, dates: [d(12, 22)] },
    ];
  }
  // Rondas clasificatorias: agosto, antes del sorteo de fase liga y sin
  // pisar el arranque de liga: UCL martes, UEL/UECL jueves. Ventana dura
  // (cronología 17-12-2026): después del sorteo de previas (28 jul) y
  // siempre antes del sorteo de fase liga, aunque el descanso empuje.
  const window = europeanQualifyingWindow(comp.europeanCompetition ?? "ucl", seasonStartYear);
  return [
    {
      stage: "qualifying",
      label: "Ronda clasificatoria",
      legs: 2,
      dates: [window.nominalLeg1, window.nominalLeg2],
      notBefore: window.notBefore,
      notAfter: window.deadline,
    },
  ];
}

/** Una llave del cuadro tal como se conoce antes de generarse el fixture. */
export type FaseLBracketTie = {
  homeId?: string;
  awayId?: string;
  /** Plaza aún sin club: «Ganador del Derby of the Americas», etc. */
  homeLabel?: string;
  awayLabel?: string;
  /** Nombre propio de la llave cuando difiere del de la ronda. */
  roundLabel?: string;
};

export type FaseLBracketRound = {
  stage: string;
  label: string;
  legs: 1 | 2;
  /** Fechas nominales de la ronda (el fixture real puede desplazarse). */
  dates: string[];
  ties: FaseLBracketTie[];
};

/**
 * Cuadro completo de una competición fase L para pintarlo entero, también
 * las rondas cuyo fixture aún no existe (nace al resolverse la anterior).
 * La Intercontinental tiene cuadro fijo, así que sus plazas conocidas
 * (UEFA en la final, Derby CONMEBOL-CONCACAF…) se exponen desde el inicio
 * y el resto como «Ganador de…», sin revelar ningún resultado futuro.
 * Saves antiguos de 8 mantienen cuartos/semifinales/final. Para el resto
 * de competiciones devuelve las rondas sin llaves (la página pinta sus
 * fixtures tal cual).
 */
export function faseLBracketRounds(
  comp: FaseLCompetitionState,
  seasonStartYear: number,
): FaseLBracketRound[] {
  const stages = stageConfigs(comp, seasonStartYear);
  const rounds: FaseLBracketRound[] = stages.map((stage) => ({ ...stage, ties: [] }));
  if (comp.kind !== "clubworld") return rounds;
  const byStage = new Map(rounds.map((round) => [round.stage, round]));
  const participants = comp.participants ?? [];
  if (participants.length > 6) {
    // Save antiguo con el cuadro de 8: cuartos por orden de participantes.
    const qf = byStage.get("qf");
    if (qf) {
      for (let i = 0; i + 1 < participants.length; i += 2) {
        qf.ties.push({ homeId: participants[i], awayId: participants[i + 1] });
      }
    }
    const sf = byStage.get("sf");
    if (sf) {
      sf.ties.push(
        { homeLabel: "Ganador cuartos 1", awayLabel: "Ganador cuartos 2" },
        { homeLabel: "Ganador cuartos 3", awayLabel: "Ganador cuartos 4" },
      );
    }
    const final = byStage.get("final");
    if (final) {
      final.ties.push({
        homeLabel: "Ganador semifinal 1",
        awayLabel: "Ganador semifinal 2",
      });
    }
    return rounds;
  }
  // Formato real de 6. Sin slots guardados (save antiguo), el orden de
  // participantes es el de clasificación: UEFA, CONMEBOL, CONCACAF, CAF,
  // AFC, OFC.
  const slots =
    comp.intercontinentalSlots ??
    (participants.length >= 6
      ? {
          uefa: participants[0],
          conmebol: participants[1],
          concacaf: participants[2],
          caf: participants[3],
          afc: participants[4],
          ofc: participants[5],
        }
      : null);
  if (!slots) return rounds;
  // Mismo reparto que createFaseLState/advanceFaseL: en año par el
  // play-off es AFC-OFC y espera CAF; en impar, CAF-OFC y espera AFC.
  const even = seasonStartYear % 2 === 0;
  const aap = byStage.get("aap");
  if (aap) aap.ties.push({ homeId: even ? slots.afc : slots.caf, awayId: slots.ofc });
  const second = byStage.get("second");
  if (second) {
    second.ties.push(
      {
        homeId: even ? slots.caf : slots.afc,
        awayLabel: "Ganador del play-off African-Asian-Pacific",
        roundLabel: "Segunda ronda African-Asian-Pacific",
      },
      { homeId: slots.conmebol, awayId: slots.concacaf, roundLabel: "Derby of the Americas" },
    );
  }
  const challenger = byStage.get("challenger");
  if (challenger) {
    challenger.ties.push({
      homeLabel: "Ganador segunda ronda African-Asian-Pacific",
      awayLabel: "Ganador del Derby of the Americas",
    });
  }
  const final = byStage.get("final");
  if (final) final.ties.push({ homeId: slots.uefa, awayLabel: "Ganador de la Challenger Cup" });
  return rounds;
}

/**
 * País de una supercopa para el filtro por país de su página. Sale de la
 * liga de la competición; en saves antiguos sin `leagueId` se recupera de
 * la definición de la supercopa y, en último caso, de un participante.
 */
export function supercupCountry(comp: FaseLCompetitionState): string | null {
  const leagueId =
    comp.leagueId ?? SUPERCUPS.find((definition) => definition.id === comp.id)?.leagueId;
  const fromLeague = leagueId ? LEAGUES[leagueId]?.country : undefined;
  if (fromLeague) return fromLeague;
  for (const id of comp.participants ?? []) {
    try {
      const country = LEAGUES[String(teamById(id).league)]?.country;
      if (country) return country;
    } catch {
      // Participante desconocido en el catálogo: probar el siguiente.
    }
  }
  return null;
}

/**
 * Fechas nominales fase L por club participante, para reservarlas al
 * generar el calendario de liga: sin esto la liga podía caer el mismo
 * martes de una semifinal de supercopa y la supercopa ya no tenía hueco
 * con 2 días libres alrededor.
 */
export function faseLProtectedDates(
  qualification: FaseLQualification | null | undefined,
  seasonStartYear: number,
): Map<string, Set<string>> {
  const result = new Map<string, Set<string>>();
  if (!qualification) return result;
  const add = (teamIds: string[], dates: string[]) => {
    for (const teamId of teamIds) {
      const set = result.get(teamId) ?? new Set<string>();
      for (const date of dates) set.add(date);
      result.set(teamId, set);
    }
  };
  for (const definition of SUPERCUPS) {
    const participants = qualification.supercups[definition.id] ?? [];
    if (participants.length === 0) continue;
    const comp: FaseLCompetitionState = {
      id: definition.id,
      name: definition.name,
      kind: "supercup",
      leagueId: definition.leagueId,
      participants,
      champion: null,
      phase: "sf",
      variant: qualification.supercupVariants?.[definition.id],
    };
    add(
      participants,
      stageConfigs(comp, seasonStartYear).flatMap((stage) => stage.dates),
    );
  }
  const concacaf: FaseLCompetitionState = {
    id: "concacaf",
    name: "Concacaf Champions Cup",
    kind: "concacaf",
    participants: qualification.concacaf ?? [],
    champion: null,
    phase: "r16",
  };
  add(
    concacaf.participants,
    stageConfigs(concacaf, seasonStartYear).flatMap((st) => st.dates),
  );
  const intercontinental: FaseLCompetitionState = {
    id: "clubworld",
    name: INTERCONTINENTAL_NAME,
    kind: "clubworld",
    participants: qualification.clubWorld ?? [],
    champion: null,
    phase: "aap",
  };
  add(
    intercontinental.participants,
    stageConfigs(intercontinental, seasonStartYear).flatMap((st) => st.dates),
  );
  return result;
}

export type BusyDates = Map<string, Set<string>>;

export function addBusy(busy: BusyDates, teamId: string, date: string): void {
  const set = busy.get(teamId) ?? new Set<string>();
  set.add(date);
  busy.set(teamId, set);
}

export const MIN_FREE_DAYS_BETWEEN_MATCHES = 2;

function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000);
}

/** true si la fecha deja al menos 2 días libres respecto a todo lo ocupado. */
export function hasMinimumRest(candidate: string, teamIds: string[], busy: BusyDates): boolean {
  for (const teamId of teamIds) {
    for (const occupied of busy.get(teamId) ?? []) {
      if (Math.abs(daysBetween(candidate, occupied)) <= MIN_FREE_DAYS_BETWEEN_MATCHES) {
        return false;
      }
    }
  }
  return true;
}

function deconflictDate(
  nominal: string,
  homeId: string,
  awayId: string,
  busy: BusyDates,
  notBefore?: string,
  notAfter?: string,
): string {
  const inWindow = (candidate: string) =>
    (!notBefore || candidate >= notBefore) && (!notAfter || candidate <= notAfter);
  const offsets = [0];
  for (let i = 1; i <= 35; i++) offsets.push(i, -i);
  for (const offset of offsets) {
    const candidate = addDays(nominal, offset);
    if (!inWindow(candidate)) continue;
    if (hasMinimumRest(candidate, [homeId, awayId], busy)) return candidate;
  }
  if (notAfter) {
    // Ventana dura de cronología (previas): la fecha nunca sale de la
    // ventana aunque no exista hueco con 2 días libres para ambos; se
    // elige el día de la ventana con mejor descanso mínimo (y sin
    // partido el mismo día si es posible), el más cercano al nominal.
    let best: string | null = null;
    let bestScore = Number.NEGATIVE_INFINITY;
    for (const offset of offsets) {
      const candidate = addDays(nominal, offset);
      if (!inWindow(candidate)) continue;
      let minGap = Number.POSITIVE_INFINITY;
      for (const teamId of [homeId, awayId]) {
        for (const occupied of busy.get(teamId) ?? []) {
          minGap = Math.min(minGap, Math.abs(daysBetween(candidate, occupied)));
        }
      }
      const score = (Number.isFinite(minGap) ? minGap : 99) * 100 - Math.abs(offset);
      if (score > bestScore) {
        bestScore = score;
        best = candidate;
      }
    }
    if (best) return best;
  }
  // Imposibilidad documentada: si en ±35 días no hay hueco con 2 días
  // libres para ambos, se usa la primera fecha sin partido el mismo día.
  for (const offset of offsets) {
    const candidate = addDays(nominal, offset);
    if (!inWindow(candidate)) continue;
    if (!busy.get(homeId)?.has(candidate) && !busy.get(awayId)?.has(candidate)) {
      return candidate;
    }
  }
  if (notAfter && nominal > notAfter) return notAfter;
  return notBefore && nominal < notBefore ? notBefore : nominal;
}

/**
 * Descanso libre mínimo medido en una lista de partidos: días sin jugar
 * entre dos partidos consecutivos del mismo club. 2 = lunes y jueves.
 */
export function minimumFreeRestDays(
  fixtures: Array<{ date?: string | null; homeId: string; awayId: string }>,
): number {
  const byTeam = new Map<string, string[]>();
  for (const fixture of fixtures) {
    if (!fixture.date) continue;
    for (const teamId of [fixture.homeId, fixture.awayId]) {
      const dates = byTeam.get(teamId) ?? [];
      dates.push(fixture.date);
      byTeam.set(teamId, dates);
    }
  }
  let minimum = Number.POSITIVE_INFINITY;
  for (const dates of byTeam.values()) {
    const ordered = [...new Set(dates)].sort();
    for (let i = 1; i < ordered.length; i++) {
      minimum = Math.min(minimum, daysBetween(ordered[i], ordered[i - 1]) - 1);
    }
  }
  return Number.isFinite(minimum) ? minimum : MIN_FREE_DAYS_BETWEEN_MATCHES;
}

function makeFixture(
  comp: FaseLCompetitionState,
  stage: StageConfig,
  tieIndex: number,
  leg: 1 | 2,
  homeId: string,
  awayId: string,
  busy: BusyDates,
  notBefore?: string,
  roundLabel?: string,
): Fixture {
  const nominal =
    stage.dates[Math.min(leg - 1, stage.dates.length - 1)] ??
    stage.dates[tieIndex % stage.dates.length];
  // En rondas a partido único con dos fechas (Intercontinental,
  // semis supercopa) cada llave usa su fecha nominal.
  const base =
    stage.legs === 1 && stage.dates.length > 1
      ? stage.dates[tieIndex % stage.dates.length]
      : nominal;
  const windowNotBefore =
    notBefore && stage.notBefore
      ? notBefore > stage.notBefore
        ? notBefore
        : stage.notBefore
      : (notBefore ?? stage.notBefore);
  const date = deconflictDate(base, homeId, awayId, busy, windowNotBefore, stage.notAfter);
  addBusy(busy, homeId, date);
  addBusy(busy, awayId, date);
  const id =
    stage.stage === "final" && stage.legs === 1
      ? `${comp.id}-final`
      : `${comp.id}-${stage.stage}-${tieIndex + 1}${stage.legs === 2 ? `-l${leg}` : ""}`;
  return {
    id,
    competition: "cup",
    league: comp.id as never,
    matchday: tieIndex + 1,
    round:
      roundLabel ??
      (stage.legs === 2 ? `${stage.label} · ${leg === 1 ? "Ida" : "Vuelta"}` : stage.label),
    date,
    homeId,
    awayId,
    faseLCompetition: comp.id,
    faseLName: comp.name,
    faseLKind: comp.kind,
    faseLStage: stage.stage,
    // Partido único eliminatorio: en vivo va a prórroga/penaltis si empata.
    liveKnockout: stage.legs === 1,
    europeanCompetition: comp.kind === "qualifying" ? comp.europeanCompetition : undefined,
  } as Fixture;
}

function firstRoundFixtures(
  comp: FaseLCompetitionState,
  seasonStartYear: number,
  busy: BusyDates,
  pairings?: Array<[string, string]>,
): Fixture[] {
  const stages = stageConfigs(comp, seasonStartYear);
  const stage = stages[0];
  if (!stage) return [];
  const pairs: Array<[string, string]> = pairings ?? [];
  if (!pairings) {
    const participants = comp.participants;
    for (let i = 0; i + 1 < participants.length; i += 2) {
      pairs.push([participants[i], participants[i + 1]]);
    }
  }
  const fixtures: Fixture[] = [];
  pairs.forEach(([homeId, awayId], tieIndex) => {
    const firstLeg = makeFixture(comp, stage, tieIndex, 1, homeId, awayId, busy);
    fixtures.push(firstLeg);
    if (stage.legs === 2) {
      fixtures.push(
        makeFixture(
          comp,
          stage,
          tieIndex,
          2,
          awayId,
          homeId,
          busy,
          firstLeg.date ? addDays(firstLeg.date, MIN_FREE_DAYS_BETWEEN_MATCHES + 1) : undefined,
        ),
      );
    }
  });
  return fixtures;
}

/**
 * Crea el estado de la temporada: supercopas, Concacaf, Intercontinental
 * y rondas clasificatorias europeas si hay snapshot de clasificación.
 */
export function createFaseLState(
  save: FaseLSaveLike,
  seasonStartYear: number,
  busy: BusyDates = new Map(),
): FaseLState {
  const qualification =
    save.faseLQualification?.seasonStartYear === seasonStartYear
      ? save.faseLQualification
      : prepareFaseLQualification(save, seasonStartYear);
  const competitions: Record<string, FaseLCompetitionState> = {};
  const fixtures: Fixture[] = [];
  const addCompetition = (comp: FaseLCompetitionState, pairings?: Array<[string, string]>) => {
    if (comp.participants.length < 2) return;
    competitions[comp.id] = comp;
    fixtures.push(...firstRoundFixtures(comp, seasonStartYear, busy, pairings));
  };
  for (const definition of SUPERCUPS) {
    const participants = qualification.supercups[definition.id] ?? [];
    const variant = qualification.supercupVariants?.[definition.id];
    let pairings: Array<[string, string]> | undefined;
    if (definition.drawSemis && participants.length === 4) {
      // Sorteo de semifinales determinista por temporada (España y Arabia
      // Saudí): el cuadro nace sorteado y la ceremonia/calendario lo
      // revelan en su fecha, sin spoilers antes.
      const shuffled = [...participants];
      const rand = seededRandom(
        `${definition.id}-draw:${seasonStartYear}:${participants.join(",")}`,
      );
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
      }
      pairings = [
        [shuffled[0], shuffled[1]],
        [shuffled[2], shuffled[3]],
      ];
    } else if (variant === "trofeo-de-campeones" && participants.length >= 2) {
      pairings = [[participants[0], participants[1]]];
    }
    addCompetition(
      {
        id: definition.id,
        name: definition.name,
        kind: "supercup",
        leagueId: definition.leagueId,
        participants,
        champion: null,
        phase:
          variant === "trofeo-de-campeones"
            ? "trofeo"
            : supercupTeamCount(definition, seasonStartYear) === 4
              ? "sf"
              : "final",
        variant,
      },
      pairings,
    );
  }
  addCompetition({
    id: CONCACAF_ID,
    name: CONCACAF_NAME,
    kind: "concacaf",
    participants: qualification.concacaf,
    champion: null,
    phase: "r16",
  });
  const intercontinental = qualification.clubWorld;
  const slots =
    intercontinental.length >= 6
      ? {
          uefa: intercontinental[0],
          conmebol: intercontinental[1],
          concacaf: intercontinental[2],
          caf: intercontinental[3],
          afc: intercontinental[4],
          ofc: intercontinental[5],
        }
      : undefined;
  addCompetition(
    {
      id: CLUB_WORLD_ID,
      name: CLUB_WORLD_NAME,
      kind: "clubworld",
      participants: intercontinental,
      champion: null,
      phase: slots ? "aap" : "qf",
      intercontinentalSlots: slots,
    },
    slots
      ? [seasonStartYear % 2 === 0 ? [slots.afc, slots.ofc] : [slots.caf, slots.ofc]]
      : undefined,
  );
  // Rondas clasificatorias desde el snapshot (solo temporadas
  // calculadas; la primera, con participantes reales, ya viene resuelta).
  const european = save.europeanQualification;
  if (european?.seasonStartYear === seasonStartYear && european.qualifying?.length) {
    for (const compKey of ["ucl", "uel", "uecl"] as const) {
      const ties = european.qualifying.filter((tie) => tie.competition === compKey);
      if (ties.length === 0) continue;
      const name =
        compKey === "ucl"
          ? "Champions League · Rondas clasificatorias"
          : compKey === "uel"
            ? "Europa League · Rondas clasificatorias"
            : "Conference League · Rondas clasificatorias";
      addCompetition(
        {
          id: `qualifying-${compKey}`,
          name,
          kind: "qualifying",
          participants: unique(ties.flatMap((tie) => [tie.homeId, tie.awayId])),
          champion: null,
          phase: "qualifying",
          europeanCompetition: compKey,
        },
        ties.map((tie) => [tie.homeId, tie.awayId] as [string, string]),
      );
    }
  }
  return {
    seasonStartYear,
    competitions,
    fixtures,
    prizesAwarded: [],
    qualifyingFinalized: false,
  };
}

/** Renombra en saves antiguos Mundial/Previas sin tocar resultados. */
export function normalizeFaseLNames(state: FaseLState | null | undefined): void {
  if (!state) return;
  for (const comp of Object.values(state.competitions ?? {})) {
    if (comp.kind === "clubworld") comp.name = CLUB_WORLD_NAME;
    if (comp.kind === "qualifying") {
      comp.name = comp.name.replace(/Previas/g, "Rondas clasificatorias");
    }
  }
  for (const fixture of state.fixtures ?? []) {
    if (fixture.faseLKind === "clubworld") fixture.faseLName = CLUB_WORLD_NAME;
    if (fixture.faseLKind === "qualifying" && fixture.faseLName) {
      fixture.faseLName = fixture.faseLName.replace(/Previas/g, "Rondas clasificatorias");
    }
    if (fixture.round === "Playoff clasificatorio") fixture.round = "Ronda clasificatoria";
  }
}

function seededRandom(seed: string): () => number {
  let s = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    s ^= seed.charCodeAt(i);
    s = Math.imul(s, 16777619);
  }
  return () => {
    s = Math.imul(s ^ (s >>> 15), 2246822507);
    s ^= s >>> 13;
    return ((s >>> 0) % 100000) / 100000;
  };
}

function poisson(rand: () => number, lambda: number): number {
  const limit = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rand();
  } while (p > limit && k < 9);
  return k - 1;
}

/** Simulación rápida determinista (respaldo si no hay onces legales). */
export function simulateFaseLFixture(fixture: Fixture): SimResult {
  const home = teamById(fixture.homeId);
  const away = teamById(fixture.awayId);
  const rand = seededRandom(fixture.id);
  const homeXg = Math.max(0.25, 1.35 + (home.att - away.def) * 0.055 + 0.25);
  const awayXg = Math.max(0.2, 1.1 + (away.att - home.def) * 0.055);
  const homeGoals = poisson(rand, homeXg);
  const awayGoals = poisson(rand, awayXg);
  const events: SimResult["events"] = [];
  const minutes = new Set<number>();
  const addGoals = (team: "home" | "away", count: number) => {
    for (let i = 0; i < count; i++) {
      let minute = 3 + Math.floor(rand() * 88);
      while (minutes.has(minute)) minute = 3 + Math.floor(rand() * 88);
      minutes.add(minute);
      events.push({ minute, type: "goal", team, scorerId: "", scorerName: "" });
    }
  };
  addGoals("home", homeGoals);
  addGoals("away", awayGoals);
  events.sort((a, b) => a.minute - b.minute);
  return {
    homeGoals,
    awayGoals,
    events,
    cards: [],
    injuries: [],
    xgHome: Math.round(homeXg * 100) / 100,
    xgAway: Math.round(awayXg * 100) / 100,
    highlights: [],
    ratings: [],
    mvp: null,
  } as SimResult;
}

function ensurePenalties(fixture: Fixture, throughDateIso?: string): string | null {
  const existing = (fixture.result as { penalties?: { homeGoals: number; awayGoals: number } })
    ?.penalties;
  if (existing) return existing.homeGoals > existing.awayGoals ? fixture.homeId : fixture.awayId;
  // Vuelta/partido único jugado en vivo por el usuario y empatado en el
  // global: la tanda la juega él en la cabina. Inventar aquí unos
  // penaltis deterministas clasificaba a un equipo antes de la tanda y
  // generaba la siguiente ronda con ese ganador falso (auditoría vuelta
  // 21-12-2026). Solo se resuelve así si el calendario ya pasó de su
  // fecha (salto sin jugar la tanda) o si el resultado no es en vivo
  // (CPU/legado), para que la competición nunca quede bloqueada.
  const liveCommitted = Boolean((fixture.result as { liveCommitted?: boolean })?.liveCommitted);
  if (liveCommitted && (!throughDateIso || !fixture.date || throughDateIso <= fixture.date)) {
    return null;
  }
  const rand = seededRandom(`${fixture.id}-pens`);
  const homePens = 3 + Math.floor(rand() * 3);
  let awayPens = 3 + Math.floor(rand() * 3);
  if (awayPens === homePens) awayPens = homePens > 3 ? homePens - 1 : homePens + 1;
  (fixture.result as { penalties?: unknown }).penalties = {
    homeGoals: homePens,
    awayGoals: awayPens,
    shootout: [],
  };
  return homePens > awayPens ? fixture.homeId : fixture.awayId;
}

/** Ganador de una llave (ida/vuelta o partido único); null si incompleta. */
export function faseLTieWinner(
  fixtures: Fixture[],
  compId: string,
  stage: StageConfig,
  tieIndex: number,
  throughDateIso?: string,
): string | null {
  if (stage.legs === 1) {
    const id =
      stage.stage === "final" ? `${compId}-final` : `${compId}-${stage.stage}-${tieIndex + 1}`;
    const fixture = fixtures.find((item) => item.id === id);
    if (!fixture?.result) return null;
    // La prórroga en vivo cuenta: un 0-0 con gol en la prórroga no va a
    // una tanda inventada.
    const totalHome =
      fixture.result.homeGoals + Number((fixture.result as any).extraTime?.homeGoals ?? 0);
    const totalAway =
      fixture.result.awayGoals + Number((fixture.result as any).extraTime?.awayGoals ?? 0);
    if (totalHome !== totalAway) {
      return totalHome > totalAway ? fixture.homeId : fixture.awayId;
    }
    return ensurePenalties(fixture, throughDateIso);
  }
  const leg1 = fixtures.find((item) => item.id === `${compId}-${stage.stage}-${tieIndex + 1}-l1`);
  const leg2 = fixtures.find((item) => item.id === `${compId}-${stage.stage}-${tieIndex + 1}-l2`);
  if (!leg1?.result || !leg2?.result) return null;
  const goalsHome =
    leg1.result.homeGoals +
    leg2.result.awayGoals +
    Number((leg2.result as any).extraTime?.awayGoals ?? 0);
  const goalsAway =
    leg1.result.awayGoals +
    leg2.result.homeGoals +
    Number((leg2.result as any).extraTime?.homeGoals ?? 0);
  if (goalsHome !== goalsAway) return goalsHome > goalsAway ? leg1.homeId : leg1.awayId;
  // Global empatado: penaltis directos. Si la vuelta la jugó el usuario
  // en vivo, la tanda es suya y esto devuelve null hasta que la juegue.
  return ensurePenalties(leg2, throughDateIso);
}

export type AdvanceFaseLOptions = {
  /** No simular el partido del usuario de esta fecha (se juega en vivo). */
  keepUserFixtureDate?: string;
  userTeamId?: string;
  busy?: BusyDates;
  simulate?: (fixture: Fixture) => SimResult;
};

/**
 * Simula fixtures vencidos, genera rondas siguientes y corona campeones.
 * Idempotente y recursivo como Libertadores/AFC.
 */
export function advanceFaseL(
  state: FaseLState,
  throughDateIso: string,
  options: AdvanceFaseLOptions = {},
): boolean {
  normalizeFaseLNames(state);
  const simulate = options.simulate ?? simulateFaseLFixture;
  const busy = options.busy ?? new Map();
  // Las rondas que nacen al avanzar no pueden pisar el mismo día a un club
  // que ya juega otra competición (p. ej. Concacaf e Intercontinental).
  for (const fixture of state.fixtures) {
    if (!fixture.date) continue;
    addBusy(busy, fixture.homeId, fixture.date);
    addBusy(busy, fixture.awayId, fixture.date);
  }
  let changed = false;
  for (const fixture of state.fixtures) {
    if (fixture.result || !fixture.date || fixture.date > throughDateIso) continue;
    if (
      options.keepUserFixtureDate &&
      fixture.date === options.keepUserFixtureDate &&
      options.userTeamId &&
      (fixture.homeId === options.userTeamId || fixture.awayId === options.userTeamId)
    )
      continue;
    fixture.result = simulate(fixture);
    changed = true;
  }
  for (const comp of Object.values(state.competitions)) {
    const stages = stageConfigs(comp, state.seasonStartYear);
    for (let stageIndex = 0; stageIndex < stages.length; stageIndex++) {
      const stage = stages[stageIndex];
      const tieCount = state.fixtures.filter(
        (fixture) =>
          fixture.faseLCompetition === comp.id &&
          fixture.faseLStage === stage.stage &&
          (stage.legs === 1 || fixture.id.endsWith("-l1")),
      ).length;
      if (tieCount === 0) continue;
      const winners: string[] = [];
      let complete = true;
      for (let tie = 0; tie < tieCount; tie++) {
        const winner = faseLTieWinner(state.fixtures, comp.id, stage, tie, throughDateIso);
        if (!winner) {
          complete = false;
          break;
        }
        winners.push(winner);
      }
      if (!complete) break;
      const nextStage = stages[stageIndex + 1];
      if (!nextStage) {
        if (comp.kind !== "qualifying" && !comp.champion && winners[0]) {
          comp.champion = winners[0];
          comp.phase = "done";
          changed = true;
        } else if (comp.kind === "qualifying" && comp.phase !== "done") {
          comp.phase = "done";
          changed = true;
        }
        continue;
      }
      const nextExists = state.fixtures.some(
        (fixture) => fixture.faseLCompetition === comp.id && fixture.faseLStage === nextStage.stage,
      );
      if (nextExists) continue;
      comp.phase = nextStage.stage;
      const stageDates = state.fixtures
        .filter(
          (fixture) => fixture.faseLCompetition === comp.id && fixture.faseLStage === stage.stage,
        )
        .map((fixture) => fixture.date)
        .filter(Boolean)
        .sort() as string[];
      const notBefore = stageDates.length
        ? addDays(stageDates[stageDates.length - 1], MIN_FREE_DAYS_BETWEEN_MATCHES + 1)
        : undefined;
      let pairings: Array<[string, string]> = [];
      let roundLabels: Array<string | undefined> = [];
      if (comp.kind === "clubworld" && comp.intercontinentalSlots) {
        const slots = comp.intercontinentalSlots;
        if (stage.stage === "aap") {
          const bye = state.seasonStartYear % 2 === 0 ? slots.caf : slots.afc;
          pairings = [
            [bye, winners[0]],
            [slots.conmebol, slots.concacaf],
          ];
          roundLabels = ["Segunda ronda African-Asian-Pacific", "Derby of the Americas"];
        } else if (stage.stage === "second") {
          pairings = [[winners[0], winners[1]]];
        } else if (stage.stage === "challenger") {
          pairings = [[slots.uefa, winners[0]]];
        }
      } else if (comp.variant === "trofeo-de-campeones" && stage.stage === "trofeo") {
        const copaChampion = comp.participants[2];
        const trofeoFixture = state.fixtures.find(
          (fixture) => fixture.faseLCompetition === comp.id && fixture.faseLStage === "trofeo",
        );
        const loser =
          trofeoFixture && winners[0] === trofeoFixture.homeId
            ? trofeoFixture.awayId
            : trofeoFixture?.homeId;
        const finalist = winners[0] === copaChampion ? loser : winners[0];
        if (finalist && copaChampion) pairings = [[finalist, copaChampion]];
      } else {
        for (let tie = 0; tie + 1 < winners.length; tie += 2) {
          pairings.push([winners[tie], winners[tie + 1]]);
        }
      }
      pairings.forEach(([homeId, awayId], tieIndex) => {
        const firstLeg = makeFixture(
          comp,
          nextStage,
          tieIndex,
          1,
          homeId,
          awayId,
          busy,
          notBefore,
          roundLabels[tieIndex],
        );
        state.fixtures.push(firstLeg);
        if (nextStage.legs === 2) {
          state.fixtures.push(
            makeFixture(
              comp,
              nextStage,
              tieIndex,
              2,
              awayId,
              homeId,
              busy,
              firstLeg.date ? addDays(firstLeg.date, MIN_FREE_DAYS_BETWEEN_MATCHES + 1) : notBefore,
              roundLabels[tieIndex] ? `${roundLabels[tieIndex]} · Vuelta` : undefined,
            ),
          );
        }
      });
      changed = true;
      // La ronda recién creada puede estar ya vencida en un salto largo.
      return advanceFaseL(state, throughDateIso, options) || changed;
    }
  }
  return changed;
}

/**
 * Al cerrar las rondas clasificatorias: plazas finales de fase liga
 * desde los resultados reales (ganadores entran, perdedores caen a la
 * inferior). Devuelve las listas finales o null si aún no están completas.
 */
export function finalizeEuropeanQualifying(
  save: FaseLSaveLike,
): { ucl: string[]; uel: string[]; uecl: string[] } | null {
  const state = save.faseL;
  const european = save.europeanQualification;
  if (!state || !european?.entrants?.length || !european.qualifying?.length) return null;
  if (state.qualifyingFinalized) {
    return { ucl: [...european.ucl], uel: [...european.uel], uecl: [...european.uecl] };
  }
  const winners: Record<string, string[]> = { ucl: [], uel: [], uecl: [] };
  const losers: Record<string, string[]> = { ucl: [], uel: [], uecl: [] };
  for (const compKey of ["ucl", "uel", "uecl"] as const) {
    const comp = state.competitions[`qualifying-${compKey}`];
    if (!comp) return null;
    const stage = stageConfigs(comp, state.seasonStartYear)[0];
    const ties = european.qualifying.filter((tie) => tie.competition === compKey);
    for (let tie = 0; tie < ties.length; tie++) {
      const winner = faseLTieWinner(state.fixtures, comp.id, stage, tie);
      if (!winner) return null;
      winners[compKey].push(winner);
      losers[compKey].push(winner === ties[tie].homeId ? ties[tie].awayId : ties[tie].homeId);
    }
  }
  const direct = (compKey: "ucl" | "uel" | "uecl") =>
    european
      .entrants!.filter((entrant) => entrant.competition === compKey && entrant.entry === "direct")
      .map((entrant) => entrant.teamId);
  const lists = {
    ucl: unique([...direct("ucl"), ...winners.ucl]),
    uel: unique([...direct("uel"), ...losers.ucl, ...winners.uel]),
    uecl: unique([...direct("uecl"), ...losers.uel, ...winners.uecl]),
  };
  // Relleno defensivo a 36 con las listas provisionales del snapshot si
  // alguna plaza quedó vacía (pool impar / bye).
  for (const compKey of ["ucl", "uel", "uecl"] as const) {
    for (const id of european[compKey]) {
      if (lists[compKey].length >= 36) break;
      if (!lists.ucl.includes(id) && !lists.uel.includes(id) && !lists.uecl.includes(id)) {
        lists[compKey].push(id);
      }
    }
    lists[compKey] = lists[compKey].slice(0, 36);
  }
  return lists;
}

/** Nombre visible de una competición fase L / continental para detalle y live. */
export function faseLFixtureLabel(fixture: Fixture): string | null {
  if (fixture.faseLName) return `${fixture.faseLName} · ${fixture.round || "Eliminatoria"}`;
  if (fixture.league === ("libertadores" as never))
    return `Copa Libertadores · ${fixture.round || "Eliminatoria"}`;
  if (fixture.league === ("sudamericana" as never))
    return `Copa Sudamericana · ${fixture.round || "Eliminatoria"}`;
  if (fixture.league === ("afc" as never))
    return `AFC Champions League Elite · ${fixture.round || "Eliminatoria"}`;
  return null;
}

/** Cubo de estadísticas del partido en vivo. */
export function liveStatsCompetition(fixture: Fixture): string {
  const league = String(fixture.league ?? "");
  if (league === "libertadores" || league === "sudamericana" || league === "afc") return league;
  if (fixture.faseLCompetition) return "cup";
  return fixture.europeanCompetition ?? fixture.competition;
}

export function isContinentalOrFaseLFixture(fixture: Fixture): boolean {
  const league = String(fixture.league ?? "");
  return (
    league === "libertadores" ||
    league === "sudamericana" ||
    league === "afc" ||
    Boolean(fixture.faseLCompetition)
  );
}
