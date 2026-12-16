/**
 * Formatos de playoffs y descensos reales (bloque F2): definición declarativa
 * de cada frontera entre divisiones y de los playoffs internos de liga.
 *
 * Una frontera (`DivisionBoundary`) describe el intercambio entre una
 * división superior y la inferior, que puede ser una liga jugable de la app
 * o una división pool simulada (`pool-<liga>`, clubes reales de segunda sin
 * plantilla completa; ver `poolClubs.ts`). El motor de movimientos
 * (`promotionRelegationCore.ts`), la generación de fixtures jugables
 * (`promotionPlayoffs.ts`), las zonas de la clasificación
 * (`leaguePositionZones.ts`) y la UI leen esta misma definición.
 *
 * Decisiones documentadas ante datos dudosos o anunciados:
 * - Championship: playoff de 6 (3º-8º) anunciado desde 2026-27. Estructura
 *   aplicada: eliminatorias a partido único en casa del mejor (5º-8º y
 *   6º-7º), semifinales a doble partido resembradas (3º contra el ganador
 *   peor clasificado y 4º contra el otro) y final única en Wembley (en la
 *   app, local el mejor clasificado). Prórroga y penaltis si hace falta.
 * - Serie A spareggio: partido único en campo neutral con prórroga y
 *   penaltis si el 17º y el 18º empatan a puntos (descenso) o si hay empate
 *   a puntos en la cima (título). La cláusula dudosa del plan (spareggio
 *   con finalista europeo) no está confirmada en reglamento accesible: se
 *   aplica el spareggio siempre que haya empate a puntos, sin excepción.
 * - Serie B: playoff 3º-8º solo si el 3º no supera al 4º por más de 14
 *   puntos; preliminar único 5º-8º/6º-7º en casa del mejor y empate pasa el
 *   mejor; semifinales y final dobles con empate global pasa el mejor
 *   clasificado, sin prórroga ni penaltis. Playout 16º-17º doble con la
 *   misma ventaja, salvo diferencia mayor de 5 puntos (desciende el 17º).
 * - España Hypermotion: playoff 3º-6º todo doble con ventaja deportiva:
 *   empate global tras prórroga pasa el mejor clasificado, sin penaltis.
 * - Eredivisie playoff europeo: semifinales únicas 5º-8º/6º-7º en casa del
 *   mejor y final única en casa del mejor, por la plaza UECL. Si el campeón
 *   de copa ocupa una de esas plazas, corre el siguiente clasificado.
 * - Nacompetitie y escaleras de segunda (Noruega, Suecia, Escocia, Irlanda,
 *   K League): la división pool aporta al candidato que representa al
 *   ganador de la escalera/playoff de segunda (su posición en el pool se
 *   indica en cada frontera); la final contra el de primera sí se juega.
 * - Hungría: formato anunciado 2026-27 (12º directo, 11º playoff único en
 *   campo neutral contra el 2º de NB II).
 * - Bélgica: formato anunciado 2026-27 (18 equipos, 34 jornadas, sin
 *   playoffs, 2 descensos).
 * - A-League: Premiers Plate al 1º de la regular; campeón el ganador de la
 *   Grand Final. Auckland FC y Wellington Phoenix son inelegibles para
 *   plazas AFC (corrimiento al siguiente australiano).
 * - ISL: Shield/campeón oficial al 1º de la regular; la ISL Cup es el
 *   playoff top-6. Un descenso con rotación I-League.
 */

export type PlayoffTiebreakRule =
  /** Prórroga y penaltis (doble partido: sobre el global; único: sobre el partido). */
  | "penalties"
  /** Prórroga y, si persiste el empate, pasa el mejor clasificado. Sin penaltis. */
  | "advantage-after-extra-time"
  /** Empate (global o partido) pasa el mejor clasificado, sin prórroga. */
  | "advantage-no-extra-time"
  /** Penaltis directos sin prórroga. */
  | "penalties-no-extra-time";

export type PlayoffBracketKind =
  /** Semifinales dobles (mejor contra peor) y final: España, EFL 3º-6º/4º-7º. */
  | "semis-double-final"
  /** Eliminatorias únicas de los peor clasificados, semis dobles resembradas y final única: Championship 3º-8º. */
  | "eliminators-semis-double-final-single"
  /** Preliminar único 5º-8º/6º-7º, semis y final dobles: Serie B. */
  | "preliminary-semis-final-double"
  /** Escalera única: 4º-5º y el ganador visita al 3º: Ligue 2. */
  | "ladder-single"
  /** Semifinales y final a partido único en casa del mejor: Polonia, J2, Arabia. */
  | "semis-final-single"
  /** Escalera turca: 4º-7º/5º-6º, semifinal y final contra el 3º, todo único. */
  | "ladder-turkey";

export type PromotionPlayoffSpec = {
  kind: PlayoffBracketKind;
  /** Posiciones de la división inferior que entran (1-based). */
  candidatePositions: number[];
  tiebreak: PlayoffTiebreakRule;
  /** Final a partido único (true) o doble (false). */
  finalSingleLeg: boolean;
  label: string;
};

export type SurvivalTieSpec = {
  /** Posición de la división superior que defiende la plaza. */
  upperPosition: number;
  /**
   * Rival de la división inferior: posición concreta, ganador del playoff de
   * ascenso de la inferior (Francia) o candidato pool ya resuelto por posición.
   */
  lowerPosition?: number;
  lowerFromPromotionPlayoff?: boolean;
  legs: 1 | 2;
  tiebreak: PlayoffTiebreakRule;
  label: string;
};

export type DivisionBoundary = {
  id: string;
  country: string;
  upperLeague: string;
  /** Liga jugable inferior o división pool `pool-<liga>`. */
  lowerLeague: string;
  /** Ascensos directos desde la inferior. */
  directUp: number;
  /** Descensos directos desde la superior (sin contar playoffs internos). */
  directDown: number;
  promotionPlayoff?: PromotionPlayoffSpec;
  survivalTies?: SurvivalTieSpec[];
  /**
   * Playoff interno de la superior cuyo perdedor desciende y libera una plaza
   * extra de ascenso (playout Serie B, spareggio Serie A 17º/18º).
   */
  internalRelegationPlayoff?: {
    positions: [number, number];
    legs: 1 | 2;
    tiebreak: PlayoffTiebreakRule;
    /** Solo se juega si la diferencia de puntos no supera este margen. */
    maxPointsGap?: number;
    /** Solo se juega si hay empate exacto a puntos (spareggio). */
    onlyIfLevelOnPoints?: boolean;
    label: string;
  };
  /**
   * Ascenso directo condicional del siguiente clasificado si supera al
   * posterior por más de X puntos y no hay playoff (Serie B, 14 puntos).
   */
  conditionalDirectUp?: {
    position: number;
    /** Si el margen sobre el siguiente supera esto, asciende sin playoff. */
    marginOverNext: number;
  };
};

export function poolLeagueId(leagueId: string): string {
  return `pool-${leagueId}`;
}

export function isPoolLeagueId(leagueId: string | undefined | null): boolean {
  return Boolean(leagueId && leagueId.startsWith("pool-"));
}

export function poolParentLeagueId(poolId: string): string {
  return poolId.replace(/^pool-/, "");
}

const semisDouble = (
  candidatePositions: number[],
  tiebreak: PlayoffTiebreakRule,
  finalSingleLeg: boolean,
  label: string,
): PromotionPlayoffSpec => ({
  kind: "semis-double-final",
  candidatePositions,
  tiebreak,
  finalSingleLeg,
  label,
});

const survival = (
  upperPosition: number,
  lowerPosition: number,
  legs: 1 | 2,
  tiebreak: PlayoffTiebreakRule,
  label: string,
): SurvivalTieSpec => ({ upperPosition, lowerPosition, legs, tiebreak, label });

/** Todas las fronteras F2, por país. */
export const DIVISION_BOUNDARIES: DivisionBoundary[] = [
  // ---- Inglaterra (EFL 46 jornadas) ----
  {
    id: "premier-championship",
    country: "Inglaterra",
    upperLeague: "premier",
    lowerLeague: "championship",
    directUp: 2,
    directDown: 3,
    promotionPlayoff: {
      kind: "eliminators-semis-double-final-single",
      candidatePositions: [3, 4, 5, 6, 7, 8],
      tiebreak: "penalties",
      finalSingleLeg: true,
      label: "Playoff de ascenso Championship (3º-8º)",
    },
  },
  {
    id: "championship-leagueone",
    country: "Inglaterra",
    upperLeague: "championship",
    lowerLeague: "leagueone",
    directUp: 2,
    directDown: 3,
    promotionPlayoff: semisDouble([3, 4, 5, 6], "penalties", true, "Playoff de ascenso League One"),
  },
  {
    id: "leagueone-leaguetwo",
    country: "Inglaterra",
    upperLeague: "leagueone",
    lowerLeague: "leaguetwo",
    directUp: 3,
    directDown: 4,
    promotionPlayoff: semisDouble([4, 5, 6, 7], "penalties", true, "Playoff de ascenso League Two"),
  },
  {
    id: "leaguetwo-pool",
    country: "Inglaterra",
    upperLeague: "leaguetwo",
    lowerLeague: poolLeagueId("leaguetwo"),
    directUp: 2,
    directDown: 2,
  },
  // ---- España ----
  {
    id: "laliga-laliga2",
    country: "España",
    upperLeague: "laliga",
    lowerLeague: "laliga2",
    directUp: 2,
    directDown: 3,
    promotionPlayoff: semisDouble(
      [3, 4, 5, 6],
      "advantage-after-extra-time",
      false,
      "Playoff de ascenso Hypermotion (ventaja deportiva)",
    ),
  },
  {
    id: "laliga2-pool",
    country: "España",
    upperLeague: "laliga2",
    lowerLeague: poolLeagueId("laliga2"),
    directUp: 4,
    directDown: 4,
  },
  // ---- Italia ----
  {
    id: "seriea-serieb",
    country: "Italia",
    upperLeague: "seriea",
    lowerLeague: "serieb",
    directUp: 2,
    directDown: 2,
    promotionPlayoff: {
      kind: "preliminary-semis-final-double",
      candidatePositions: [3, 4, 5, 6, 7, 8],
      tiebreak: "advantage-no-extra-time",
      finalSingleLeg: false,
      label: "Playoff de ascenso Serie B",
    },
    conditionalDirectUp: { position: 3, marginOverNext: 14 },
    internalRelegationPlayoff: {
      positions: [17, 18],
      legs: 1,
      tiebreak: "penalties",
      onlyIfLevelOnPoints: true,
      label: "Spareggio por la permanencia Serie A",
    },
  },
  {
    id: "serieb-pool",
    country: "Italia",
    upperLeague: "serieb",
    lowerLeague: poolLeagueId("serieb"),
    directUp: 3,
    directDown: 3,
    internalRelegationPlayoff: {
      positions: [16, 17],
      legs: 2,
      tiebreak: "advantage-no-extra-time",
      maxPointsGap: 5,
      label: "Playout Serie B",
    },
  },
  // ---- Alemania ----
  {
    id: "bundesliga-bundesliga2",
    country: "Alemania",
    upperLeague: "bundesliga",
    lowerLeague: "bundesliga2",
    directUp: 2,
    directDown: 2,
    survivalTies: [survival(16, 3, 2, "penalties", "Relegation Bundesliga")],
  },
  {
    id: "bundesliga2-liga3",
    country: "Alemania",
    upperLeague: "bundesliga2",
    lowerLeague: "liga3",
    directUp: 2,
    directDown: 2,
    survivalTies: [survival(16, 3, 2, "penalties", "Relegation 2. Bundesliga")],
  },
  {
    id: "liga3-pool",
    country: "Alemania",
    upperLeague: "liga3",
    lowerLeague: poolLeagueId("liga3"),
    directUp: 4,
    directDown: 4,
  },
  // ---- Francia ----
  {
    id: "ligue1-ligue2",
    country: "Francia",
    upperLeague: "ligue1",
    lowerLeague: "ligue2",
    directUp: 2,
    directDown: 2,
    promotionPlayoff: {
      kind: "ladder-single",
      candidatePositions: [3, 4, 5],
      tiebreak: "penalties-no-extra-time",
      finalSingleLeg: true,
      label: "Playoff Ligue 2",
    },
    survivalTies: [
      {
        upperPosition: 16,
        lowerFromPromotionPlayoff: true,
        legs: 2,
        tiebreak: "penalties",
        label: "Barrage Ligue 1-Ligue 2",
      },
    ],
  },
  {
    id: "ligue2-pool",
    country: "Francia",
    upperLeague: "ligue2",
    lowerLeague: poolLeagueId("ligue2"),
    directUp: 2,
    directDown: 2,
    survivalTies: [survival(16, 3, 2, "penalties", "Barrage Ligue 2-National")],
  },
  // ---- Portugal / Países Bajos / Bélgica ----
  {
    id: "ligaportugal-pool",
    country: "Portugal",
    upperLeague: "ligaportugal",
    lowerLeague: poolLeagueId("ligaportugal"),
    directUp: 2,
    directDown: 2,
    survivalTies: [survival(16, 3, 2, "penalties", "Playoff de permanencia Liga Portugal")],
  },
  {
    id: "eredivisie-pool",
    country: "Países Bajos",
    upperLeague: "eredivisie",
    lowerLeague: poolLeagueId("eredivisie"),
    directUp: 2,
    directDown: 2,
    survivalTies: [survival(16, 3, 2, "penalties", "Final nacompetitie Eredivisie")],
  },
  {
    id: "1aproleague-pool",
    country: "Bélgica",
    upperLeague: "1aproleague",
    lowerLeague: poolLeagueId("1aproleague"),
    directUp: 2,
    directDown: 2,
  },
  // ---- Splits F1 y medianas europeas ----
  {
    id: "scottish-pool",
    country: "Escocia",
    upperLeague: "scottish",
    lowerLeague: poolLeagueId("scottish"),
    directUp: 1,
    directDown: 1,
    survivalTies: [survival(11, 2, 2, "penalties", "Final playoff Premiership")],
  },
  {
    id: "bracksuperleague-pool",
    country: "Suiza",
    upperLeague: "bracksuperleague",
    lowerLeague: poolLeagueId("bracksuperleague"),
    directUp: 1,
    directDown: 1,
    survivalTies: [survival(11, 2, 2, "penalties", "Barrage Super League")],
  },
  {
    id: "austrianbundesliga-pool",
    country: "Austria",
    upperLeague: "austrianbundesliga",
    lowerLeague: poolLeagueId("austrianbundesliga"),
    directUp: 1,
    directDown: 1,
  },
  {
    id: "3fsuperliga-pool",
    country: "Dinamarca",
    upperLeague: "3fsuperliga",
    lowerLeague: poolLeagueId("3fsuperliga"),
    directUp: 2,
    directDown: 2,
  },
  {
    id: "ceskaliga-pool",
    country: "Chequia",
    upperLeague: "ceskaliga",
    lowerLeague: poolLeagueId("ceskaliga"),
    directUp: 1,
    directDown: 1,
    survivalTies: [
      survival(14, 3, 2, "penalties", "Playoff permanencia Chequia (14º)"),
      survival(15, 2, 2, "penalties", "Playoff permanencia Chequia (15º)"),
    ],
  },
  {
    id: "superliga-pool",
    country: "Rumanía",
    upperLeague: "superliga",
    lowerLeague: poolLeagueId("superliga"),
    directUp: 2,
    directDown: 2,
    survivalTies: [
      survival(13, 4, 2, "penalties", "Playoff permanencia Rumanía (13º)"),
      survival(14, 3, 2, "penalties", "Playoff permanencia Rumanía (14º)"),
    ],
  },
  {
    id: "hellasliga-pool",
    country: "Grecia",
    upperLeague: "hellasliga",
    lowerLeague: poolLeagueId("hellasliga"),
    directUp: 2,
    directDown: 2,
  },
  {
    id: "ligacyprus-pool",
    country: "Chipre",
    upperLeague: "ligacyprus",
    lowerLeague: poolLeagueId("ligacyprus"),
    directUp: 3,
    directDown: 3,
  },
  {
    id: "kleague1-pool",
    country: "Corea del Sur",
    upperLeague: "kleague1",
    lowerLeague: poolLeagueId("kleague1"),
    directUp: 1,
    directDown: 1,
    survivalTies: [
      survival(10, 3, 2, "penalties", "Playoff permanencia K League (10º)"),
      survival(11, 2, 2, "penalties", "Playoff permanencia K League (11º)"),
    ],
  },
  {
    id: "magyarliga-pool",
    country: "Hungría",
    upperLeague: "magyarliga",
    lowerLeague: poolLeagueId("magyarliga"),
    directUp: 1,
    directDown: 1,
    survivalTies: [survival(11, 2, 1, "penalties", "Playoff permanencia Hungría")],
  },
  {
    id: "ligahrvatska-pool",
    country: "Croacia",
    upperLeague: "ligahrvatska",
    lowerLeague: poolLeagueId("ligahrvatska"),
    directUp: 1,
    directDown: 1,
  },
  {
    id: "sseairtricitypd-pool",
    country: "Irlanda",
    upperLeague: "sseairtricitypd",
    lowerLeague: poolLeagueId("sseairtricitypd"),
    directUp: 1,
    directDown: 1,
    survivalTies: [survival(9, 2, 1, "penalties", "Playoff permanencia Irlanda")],
  },
  {
    id: "allsvenskan-pool",
    country: "Suecia",
    upperLeague: "allsvenskan",
    lowerLeague: poolLeagueId("allsvenskan"),
    directUp: 2,
    directDown: 2,
    survivalTies: [survival(14, 3, 2, "penalties", "Playoff permanencia Allsvenskan")],
  },
  {
    id: "eliteserien-pool",
    country: "Noruega",
    upperLeague: "eliteserien",
    lowerLeague: poolLeagueId("eliteserien"),
    directUp: 2,
    directDown: 2,
    survivalTies: [survival(14, 3, 2, "penalties", "Final playoff permanencia Eliteserien")],
  },
  {
    id: "ekstraklasa-pool",
    country: "Polonia",
    upperLeague: "ekstraklasa",
    lowerLeague: poolLeagueId("ekstraklasa"),
    directUp: 2,
    directDown: 3,
    promotionPlayoff: {
      kind: "semis-final-single",
      candidatePositions: [3, 4, 5, 6],
      tiebreak: "penalties",
      finalSingleLeg: true,
      label: "Playoff de ascenso I liga",
    },
  },
  {
    id: "ukrayinaliha-pool",
    country: "Ucrania",
    upperLeague: "ukrayinaliha",
    lowerLeague: poolLeagueId("ukrayinaliha"),
    directUp: 2,
    directDown: 2,
    survivalTies: [
      survival(13, 4, 2, "penalties", "Playoff permanencia Ucrania (13º)"),
      survival(14, 3, 2, "penalties", "Playoff permanencia Ucrania (14º)"),
    ],
  },
  {
    id: "trendyolsperlig-pool",
    country: "Turquía",
    upperLeague: "trendyolsperlig",
    lowerLeague: poolLeagueId("trendyolsperlig"),
    directUp: 2,
    directDown: 3,
    promotionPlayoff: {
      kind: "ladder-turkey",
      candidatePositions: [3, 4, 5, 6, 7],
      tiebreak: "penalties",
      finalSingleLeg: true,
      label: "Playoff de ascenso 1. Lig",
    },
  },
  // ---- América / Asia con descenso simple (sin F3/F4) ----
  {
    id: "brasileirao-pool",
    country: "Brasil",
    upperLeague: "brasileirao",
    lowerLeague: poolLeagueId("brasileirao"),
    directUp: 4,
    directDown: 4,
  },
  {
    id: "chileprimera-pool",
    country: "Chile",
    upperLeague: "chileprimera",
    lowerLeague: poolLeagueId("chileprimera"),
    directUp: 2,
    directDown: 2,
  },
  {
    id: "j1league-pool",
    country: "Japón",
    upperLeague: "j1league",
    lowerLeague: poolLeagueId("j1league"),
    directUp: 2,
    directDown: 3,
    promotionPlayoff: {
      kind: "semis-final-single",
      candidatePositions: [3, 4, 5, 6],
      tiebreak: "advantage-no-extra-time",
      finalSingleLeg: true,
      label: "Playoff de ascenso J2 (empate pasa el mejor)",
    },
  },
  {
    id: "csl-pool",
    country: "China",
    upperLeague: "csl",
    lowerLeague: poolLeagueId("csl"),
    directUp: 2,
    directDown: 2,
  },
  {
    id: "roshnsaudileague-pool",
    country: "Arabia Saudí",
    upperLeague: "roshnsaudileague",
    lowerLeague: poolLeagueId("roshnsaudileague"),
    directUp: 2,
    directDown: 3,
    promotionPlayoff: {
      kind: "semis-final-single",
      candidatePositions: [3, 4, 5, 6],
      tiebreak: "penalties",
      finalSingleLeg: true,
      label: "Playoff de ascenso First Division saudí",
    },
  },
  {
    id: "isl-pool",
    country: "India",
    upperLeague: "isl",
    lowerLeague: poolLeagueId("isl"),
    directUp: 1,
    directDown: 1,
  },
  // ---- F3: torneos cortos latinos ----
  // Paraguay: bajan los dos peores promedios de 3 temporadas (no los dos
  // últimos de la acumulativa); el motor recibe los descendidos como
  // override desde la tabla de promedios. Suben dos de la Intermedia.
  {
    id: "paraguayprimera-pool",
    country: "Paraguay",
    upperLeague: "paraguayprimera",
    lowerLeague: poolLeagueId("paraguayprimera"),
    directUp: 2,
    directDown: 2,
  },
  // Ecuador 6/4/6: bajan 15º y 16º (últimos del hexagonal descenso).
  {
    id: "ligaproecuador-pool",
    country: "Ecuador",
    upperLeague: "ligaproecuador",
    lowerLeague: poolLeagueId("ligaproecuador"),
    directUp: 2,
    directDown: 2,
  },
  // F4 Argentina: bajan el último de promedios y el último de la anual
  // (identidades por override); suben dos de la Primera Nacional.
  {
    id: "lpf-pool",
    country: "Argentina",
    upperLeague: "lpf",
    lowerLeague: poolLeagueId("lpf"),
    directUp: 2,
    directDown: 2,
  },
  // F4 Colombia: bajan los dos peores promedios (override).
  {
    id: "ligabetplay-pool",
    country: "Colombia",
    upperLeague: "ligabetplay",
    lowerLeague: poolLeagueId("ligabetplay"),
    directUp: 2,
    directDown: 2,
  },
  // F4 Uruguay: bajan los tres peores promedios (override).
  {
    id: "uruguayprimera-pool",
    country: "Uruguay",
    upperLeague: "uruguayprimera",
    lowerLeague: poolLeagueId("uruguayprimera"),
    directUp: 3,
    directDown: 3,
  },
  // México: sin descenso (cociente con multa y exclusión de Liguilla).
];

export function getBoundary(id: string): DivisionBoundary | undefined {
  return DIVISION_BOUNDARIES.find((boundary) => boundary.id === id);
}

export function boundariesForUpperLeague(leagueId: string): DivisionBoundary[] {
  return DIVISION_BOUNDARIES.filter((boundary) => boundary.upperLeague === leagueId);
}

export function boundariesForLowerLeague(leagueId: string): DivisionBoundary[] {
  return DIVISION_BOUNDARIES.filter((boundary) => boundary.lowerLeague === leagueId);
}

/** Ligas con playoff interno de título/plaza (no de ascenso/descenso). */
export type LeaguePlayoffKind =
  | "eredivisie-europe"
  | "aleague-finals"
  | "isl-cup"
  | "seriea-title-spareggio"
  | "chile-definition";

export const LEAGUE_PLAYOFF_LABELS: Record<LeaguePlayoffKind, string> = {
  "eredivisie-europe": "Playoff europeo Eredivisie (plaza UECL)",
  "aleague-finals": "A-League Finals Series",
  "isl-cup": "ISL Cup (playoffs)",
  "seriea-title-spareggio": "Spareggio por el título Serie A",
  "chile-definition": "Partido de definición Chile",
};

/** Clubes inelegibles para plazas AFC de la A-League (Nueva Zelanda). */
export const AFC_INELIGIBLE_TEAM_IDS = new Set(["aucklandfc", "wellingtonphoenix"]);

/**
 * Jornadas de temporada regular reales F2 para ligas cuyo formato no es el
 * genérico por tamaño. El resto conserva doble/triple/cuádruple vuelta real
 * ya existente (torneos cortos F3/F4 y MLS F5 tienen su propio motor).
 */
export const F2_REGULAR_ROUNDS: Record<string, number> = {
  championship: 46,
  leagueone: 46,
  leaguetwo: 46,
  aleague: 26,
  isl: 26, // 13 equipos, doble vuelta: 26 jornadas, 24 partidos/equipo
};

export function hasF2RegularFormat(leagueId: string): boolean {
  return leagueId in F2_REGULAR_ROUNDS;
}
