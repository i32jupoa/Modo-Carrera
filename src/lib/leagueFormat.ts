/**
 * Formato de liga centralizado (fase C, bloque C4a: topes de formato).
 *
 * Objetivo medible: ninguna liga jugable supera 44 jornadas ni baja de 26 en
 * temporada regular, y cada equipo juega también entre 26 y 44 partidos.
 * Antes de C4a todo era doble vuelta: MLS y Liga Profesional argentina (30
 * equipos) jugaban 58 jornadas; Championship/League One/League Two (24)
 * jugaban 46; las ligas de 12 equipos solo 22; Croacia e Irlanda (10) solo
 * 18; y la ISL (13, impar) tenía 26 jornadas pero solo 24 partidos/equipo.
 *
 * El formato depende solo del número de equipos de la división, no del id de
 * liga: si una pirámide cambia de tamaño por ascensos/descensos, el formato
 * sigue cumpliendo los topes sin tocar código. Las ligas cuyo doble vuelta ya
 * estaba en rango (14-22 equipos) conservan exactamente el mismo calendario
 * que antes de C4a (mismos ids, emparejamientos y orden de jornadas).
 *
 * Tabla resultante para los tamaños reales del juego:
 *   30 equipos (LPF)                   1 vuelta                 29 jornadas
 *   MLS (30)                           conferencias F5          34 jornadas
 *   24 equipos (Championship, L1, L2)  1 vuelta + 21 rondas de la 2ª
 *                                      (retorno parcial)        44 jornadas
 *   22 equipos (LaLiga Hypermotion)    doble vuelta             42 jornadas
 *   20 equipos                         doble vuelta             38 jornadas
 *   18 equipos                         doble vuelta             34 jornadas
 *   16 equipos                         doble vuelta             30 jornadas
 *   14 equipos (Grecia, Chipre)        doble vuelta             26 jornadas
 *   13 equipos (ISL, impar)            doble vuelta + 4 rondas extra
 *                                      con descanso rotativo    30 jornadas
 *                                      (27-28 partidos/equipo)
 *   12 equipos (Escocia, Austria, Suiza, Dinamarca, K League, Hungría,
 *              Paraguay, A-League)
 *                                      triple vuelta            33 jornadas
 *   10 equipos (Croacia, Irlanda)      cuádruple vuelta         36 jornadas
 *                                      (como en la realidad)
 *
 * Campeón y plazas: en todos los formatos manda la clasificación de la
 * temporada regular (sin playoffs dinámicos nuevos; los formatos reales
 * completos tipo playoffs MLS / Apertura-Clausura / split escocés son C4b y
 * no están aprobados). Las plazas continentales, ascensos/descensos y premios
 * ya se calculaban por posición en la tabla, así que no cambian.
 *
 * Compatibilidad con saves: los calendarios ya generados viven dentro del
 * save y no se regeneran; el formato nuevo solo entra en partidas nuevas y en
 * la temporada siguiente cuando un save antiguo hace rollover (ahí el
 * calendario se genera de cero). Los ids de fixture conservan el esquema
 * `${league}-r${jornada}-${local}-${visitante}`; los emparejamientos por
 * jornada de la primera vuelta son los mismos que antes de C4a (en los
 * formatos nuevos alguna sede puede venir intercambiada por el balanceo
 * local/visitante), así que las reparaciones por id de saves antiguos siguen
 * encontrando la mayoría de sus partidos.
 */

export const LEAGUE_MIN_ROUNDS = 26;
export const LEAGUE_MAX_ROUNDS = 44;

export type LeagueFormatKind =
  | "single"
  | "single-plus-partial-return"
  | "double"
  | "double-plus-extra-rounds"
  | "triple"
  | "quadruple"
  | "partial-single";

export type LeagueFormat = {
  teamCount: number;
  /** Jornadas que dura una vuelta completa (con descanso si hay equipos impares). */
  roundsPerLeg: number;
  /** Vueltas completas que se juegan. */
  fullLegs: number;
  /** Rondas extra de la vuelta siguiente (0 si no hay vuelta parcial). */
  extraRounds: number;
  /** Jornadas totales de temporada regular. */
  totalRounds: number;
  /** Partidos por equipo: mínimo y máximo (difieren solo con equipos impares). */
  matchesPerTeamMin: number;
  matchesPerTeamMax: number;
  kind: LeagueFormatKind;
  /** Descripción corta para UI/informes, p. ej. "Vuelta única · 29 jornadas". */
  label: string;
};

function buildFormat(
  teamCount: number,
  fullLegs: number,
  extraRounds: number,
  kind: LeagueFormatKind,
  labelBase: string,
): LeagueFormat {
  const roundsPerLeg = teamCount % 2 === 0 ? teamCount - 1 : teamCount;
  const totalRounds = fullLegs * roundsPerLeg + extraRounds;
  // En cada vuelta completa cada equipo juega teamCount-1 partidos (descansa
  // una jornada si el número de equipos es impar). En las rondas extra de una
  // liga impar, un equipo distinto descansa cada jornada.
  const fullLegMatches = fullLegs * (teamCount - 1);
  const extraMax = extraRounds;
  const extraMin = teamCount % 2 === 0 ? extraRounds : Math.max(0, extraRounds - 1);
  return {
    teamCount,
    roundsPerLeg,
    fullLegs,
    extraRounds,
    totalRounds,
    matchesPerTeamMin: fullLegMatches + extraMin,
    matchesPerTeamMax: fullLegMatches + extraMax,
    kind,
    label: `${labelBase} · ${totalRounds} jornadas`,
  };
}

/**
 * Formato C4a para una división con `teamCount` equipos.
 *
 * Reglas, en orden:
 * 1. Si la doble vuelta ya cumple 26-44 jornadas y partidos/equipo, se queda
 *    (14-22 equipos: sin cambios respecto a antes de C4a).
 * 2. Ligas grandes (doble vuelta > 44): vuelta única si entra en rango
 *    (27-45 equipos); si la vuelta única se queda corta (24-26 equipos), se
 *    completa con rondas de retorno hasta el tope de 44. Con más de 45
 *    equipos ni la vuelta única cabe: se juega una vuelta parcial de 44
 *    rondas (caso defensivo, no existe en el juego).
 * 3. Ligas cortas (doble vuelta < 26 partidos/equipo): se añaden vueltas.
 *    12 equipos -> triple vuelta (33). 10 equipos -> cuádruple vuelta (36,
 *    el formato real de Croacia e Irlanda, con local/visitante equilibrado).
 *    13 equipos (ISL) -> doble vuelta + 4 rondas extra (30 jornadas,
 *    27-28 partidos/equipo) en vez de una triple vuelta de 39 que alargaría
 *    la temporada india sin necesidad.
 */
export function getLeagueFormat(teamCount: number): LeagueFormat {
  const n = Math.max(2, Math.trunc(teamCount) || 2);
  const roundsPerLeg = n % 2 === 0 ? n - 1 : n;
  const doubleRounds = 2 * roundsPerLeg;
  const doubleMatches = 2 * (n - 1);

  // 1) Doble vuelta ya en rango: formato histórico intacto.
  if (
    doubleRounds >= LEAGUE_MIN_ROUNDS &&
    doubleRounds <= LEAGUE_MAX_ROUNDS &&
    doubleMatches >= LEAGUE_MIN_ROUNDS
  ) {
    return buildFormat(n, 2, 0, "double", "Doble vuelta");
  }

  // 2) Ligas grandes: vuelta única (o retorno parcial hasta el tope).
  if (doubleRounds > LEAGUE_MAX_ROUNDS) {
    if (roundsPerLeg > LEAGUE_MAX_ROUNDS) {
      return buildFormat(n, 0, LEAGUE_MAX_ROUNDS, "partial-single", "Vuelta parcial");
    }
    if (roundsPerLeg >= LEAGUE_MIN_ROUNDS && n - 1 >= LEAGUE_MIN_ROUNDS) {
      return buildFormat(n, 1, 0, "single", "Vuelta única");
    }
    const extra = Math.min(roundsPerLeg - 1, LEAGUE_MAX_ROUNDS - roundsPerLeg);
    return buildFormat(n, 1, extra, "single-plus-partial-return", "Vuelta única + retorno parcial");
  }

  // 3) Ligas cortas: vueltas extra hasta entrar en rango.
  if (n === 13) {
    // ISL: 26 jornadas de doble vuelta pero 24 partidos/equipo por el
    // descanso. Cuatro rondas extra dejan 30 jornadas y 27-28 partidos.
    return buildFormat(n, 2, 4, "double-plus-extra-rounds", "Doble vuelta + rondas extra");
  }
  if (n === 10) {
    return buildFormat(n, 4, 0, "quadruple", "Cuádruple vuelta");
  }
  // Resto de tamaños cortos (12 en el juego; defensivo para otros): triple
  // vuelta, y si ni así se llega al suelo, seguir añadiendo vueltas sin
  // pasar el tope.
  let legs = 3;
  while (
    (legs * roundsPerLeg < LEAGUE_MIN_ROUNDS || legs * (n - 1) < LEAGUE_MIN_ROUNDS) &&
    (legs + 1) * roundsPerLeg <= LEAGUE_MAX_ROUNDS
  ) {
    legs += 1;
  }
  const kind: LeagueFormatKind =
    legs === 3 ? "triple" : legs === 4 ? "quadruple" : "double-plus-extra-rounds";
  const labelBase =
    legs === 3 ? "Triple vuelta" : legs === 4 ? "Cuádruple vuelta" : `${legs} vueltas`;
  return buildFormat(n, legs, 0, kind, labelBase);
}

/** ¿Cumple el formato los topes C4a (jornadas y partidos/equipo en 26-44)? */
export function leagueFormatWithinCaps(format: LeagueFormat): boolean {
  return (
    format.totalRounds >= LEAGUE_MIN_ROUNDS &&
    format.totalRounds <= LEAGUE_MAX_ROUNDS &&
    format.matchesPerTeamMin >= LEAGUE_MIN_ROUNDS &&
    format.matchesPerTeamMax <= LEAGUE_MAX_ROUNDS
  );
}

/**
 * Formato regular real F2 por liga. Sustituye a los topes C4a donde el
 * formato real los supera o no llega: EFL a 46 jornadas (doble vuelta de
 * 24), A-League a 26 (doble vuelta + tercer partido contra 4 rivales de
 * derbi) e ISL a doble vuelta de 13 (26 jornadas, 24 partidos/equipo).
 * El resto de ligas ya jugaba su formato real con el genérico por tamaño
 * (doble vuelta, triple vuelta húngara de 33, cuádruple croata/irlandesa
 * de 36) o queda para F3-F5 (torneos cortos latinos y MLS, ya implementados).
 */
export function getLeagueRegularFormat(leagueId: string, teamCount: number): LeagueFormat {
  const n = Math.max(2, Math.trunc(teamCount) || 2);
  if (["championship", "leagueone", "leaguetwo"].includes(leagueId) && n === 24) {
    return buildFormat(n, 2, 0, "double", "Doble vuelta");
  }
  if (leagueId === "aleague" && n === 12) {
    // 22 jornadas de doble vuelta + 4 rondas de derbi = 26 partidos/equipo.
    return {
      ...buildFormat(n, 2, 4, "double-plus-extra-rounds", "Doble vuelta + derbis"),
      totalRounds: 26,
      matchesPerTeamMin: 26,
      matchesPerTeamMax: 26,
    };
  }
  if (leagueId === "isl" && n === 13) {
    return buildFormat(n, 2, 0, "double", "Doble vuelta");
  }
  // F3 torneos cortos: el formato inicial es el Apertura (el Clausura y la
  // Liguilla se generan por fases; ver leagueFormats/shortTournaments.ts).
  if (leagueId === "paraguayprimera" && n === 12) {
    return buildFormat(n, 2, 0, "double", "Apertura doble vuelta");
  }
  if (leagueId === "ligabbvamx" && n === 18) {
    return buildFormat(n, 1, 0, "single", "Apertura vuelta única");
  }
  // F5 MLS: conferencias Este/Oeste, 34 partidos (28 + 6 interconferencia);
  // playoffs hasta la jornada 41 reservada (ver leagueFormats/mlsFormat.ts).
  if (leagueId === "mls" && n === 30) {
    return {
      ...buildFormat(n, 1, 0, "single", "Conferencias Este/Oeste"),
      totalRounds: 34,
      matchesPerTeamMin: 34,
      matchesPerTeamMax: 34,
    };
  }
  // F4: Apertura argentino por zonas (16), colombiano con clásicos (20) y
  // uruguayo de vuelta única (15); el resto se genera por fases.
  if (leagueId === "lpf" && n === 30) {
    return {
      ...buildFormat(n, 1, 0, "single", "Apertura por zonas"),
      totalRounds: 16,
      matchesPerTeamMin: 16,
      matchesPerTeamMax: 16,
    };
  }
  if (leagueId === "ligabetplay" && n === 20) {
    return {
      ...buildFormat(n, 1, 0, "single", "Apertura + clásicos"),
      totalRounds: 20,
      matchesPerTeamMin: 20,
      matchesPerTeamMax: 20,
    };
  }
  if (leagueId === "uruguayprimera" && n === 16) {
    return buildFormat(n, 1, 0, "single", "Apertura vuelta única");
  }
  return getLeagueFormat(n);
}
