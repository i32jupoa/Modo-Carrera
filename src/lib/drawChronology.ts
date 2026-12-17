/**
 * Cronología canónica de sorteos y rondas clasificatorias.
 *
 * Regla (corrección 17-12-2026, reporte de Álvaro: «el último partido de
 * la fase de clasificación a Champions se juega después del sorteo de
 * grupos»): el sorteo de grupos/fase liga se celebra SIEMPRE después del
 * último partido clasificatorio de esa competición, con los clasificados
 * ya conocidos, como en la vida real.
 *
 * Antes las fechas nominales ya cumplían la regla (previas 4/11 y 6/13 de
 * agosto, sorteos 25-27 de agosto), pero el desplazamiento por descanso
 * de Fase L no tenía ventana: buscaba hueco a ±35 días y la vuelta podía
 * caer el 31 de agosto, después del sorteo, que además se disparaba solo
 * por fecha con participantes provisionales. Este módulo fija la ventana
 * dura de cada previa (después de su sorteo, antes del sorteo de fase
 * liga) y la guarda de «clasificatorias completas» que usan todos los
 * disparadores del sorteo.
 *
 * Módulo puro: solo depende de calendarFactory. Las fechas europeas
 * reproducen exactamente `uclCalendarForSeason().leagueDraw` (miércoles
 * 26-08-2026 desplazado conservando el día de semana) y
 * `europeanCalendar().leagueDraw` (jueves siguiente); el test permanente
 * `drawChronology.test.ts` aserta esa igualdad temporada a temporada.
 */
import { addIsoDays, shiftReferenceDateToSeason, utcDateFromIso } from "@/lib/season/calendarFactory";

export type EuropeanCompetitionKey = "ucl" | "uel" | "uecl";

export const EUROPEAN_COMPETITIONS: EuropeanCompetitionKey[] = ["ucl", "uel", "uecl"];

/** Sorteo de las rondas clasificatorias europeas (ceremonia Fase L). */
export function europeanQualifyingDrawDate(seasonStartYear: number): string {
  return `${seasonStartYear}-07-28`;
}

/**
 * Fechas nominales ida/vuelta de la ronda clasificatoria: Champions en
 * martes (4/11 ago) y Europa/Conference en jueves (6/13 ago), como en la
 * vida real el play-off se cierra la semana anterior al sorteo.
 */
export function europeanQualifyingNominalDates(
  competition: EuropeanCompetitionKey,
  seasonStartYear: number,
): [string, string] {
  return competition === "ucl"
    ? [`${seasonStartYear}-08-04`, `${seasonStartYear}-08-11`]
    : [`${seasonStartYear}-08-06`, `${seasonStartYear}-08-13`];
}

/** Todas las fechas nominales de previas (para reservas de calendario). */
export function allEuropeanQualifyingNominalDates(seasonStartYear: number): string[] {
  return [
    ...new Set(
      EUROPEAN_COMPETITIONS.flatMap((competition) =>
        europeanQualifyingNominalDates(competition, seasonStartYear),
      ),
    ),
  ];
}

/**
 * Sorteo de la fase liga: Champions el miércoles de la última semana de
 * agosto (26-08-2026 de referencia, conservando día de semana) y
 * Europa/Conference el jueves siguiente, como la UEFA real.
 */
export function europeanLeaguePhaseDrawDate(
  competition: EuropeanCompetitionKey,
  seasonStartYear: number,
): string {
  const championsDraw = shiftReferenceDateToSeason("2026-08-26", seasonStartYear, true);
  if (competition === "ucl") return championsDraw;
  const date = utcDateFromIso(championsDraw);
  const delta = (4 - date.getUTCDay() + 7) % 7;
  return addIsoDays(championsDraw, delta === 0 ? 7 : delta);
}

export interface EuropeanQualifyingWindow {
  /** Sorteo de la ronda clasificatoria. */
  qualifyingDrawDate: string;
  /** Primera fecha jugable (día después del sorteo de previas). */
  notBefore: string;
  /** Última fecha jugable: la víspera del sorteo de fase liga. */
  deadline: string;
  /** Sorteo de la fase liga, siempre posterior a la vuelta. */
  leaguePhaseDrawDate: string;
  nominalLeg1: string;
  nominalLeg2: string;
}

export function europeanQualifyingWindow(
  competition: EuropeanCompetitionKey,
  seasonStartYear: number,
): EuropeanQualifyingWindow {
  const leaguePhaseDrawDate = europeanLeaguePhaseDrawDate(competition, seasonStartYear);
  const [nominalLeg1, nominalLeg2] = europeanQualifyingNominalDates(
    competition,
    seasonStartYear,
  );
  return {
    qualifyingDrawDate: europeanQualifyingDrawDate(seasonStartYear),
    notBefore: addIsoDays(europeanQualifyingDrawDate(seasonStartYear), 1),
    deadline: addIsoDays(leaguePhaseDrawDate, -1),
    leaguePhaseDrawDate,
    nominalLeg1,
    nominalLeg2,
  };
}

/**
 * Competiciones continentales sin ronda clasificatoria jugable en el
 * juego (participantes directos): su sorteo de grupos/cruces va antes
 * del primer partido y el de octavos después del último de grupos.
 * Fechas únicas para ceremonia, página y test de cronología.
 */
export const GROUP_DRAW_DATES = {
  libertadores: (seasonStartYear: number) => `${seasonStartYear}-08-28`,
  sudamericana: (seasonStartYear: number) => `${seasonStartYear}-09-04`,
  afc: (seasonStartYear: number) => `${seasonStartYear}-09-03`,
  concacaf: (seasonStartYear: number) => `${seasonStartYear}-08-27`,
} as const;

export const KNOCKOUT_DRAW_DATES = {
  libertadores: (seasonStartYear: number) => `${seasonStartYear + 1}-02-16`,
  sudamericana: (seasonStartYear: number) => `${seasonStartYear + 1}-02-23`,
  afc: (seasonStartYear: number) => `${seasonStartYear + 1}-02-18`,
} as const;

/** Supercopas con semifinales por sorteo: fecha del sorteo. */
export const SUPERCUP_DRAW_DATES = {
  "supercopa-es": (seasonStartYear: number) => `${seasonStartYear + 1}-01-15`,
  "saudi-super": (seasonStartYear: number) => `${seasonStartYear}-12-10`,
} as const;

type QualifyingFixtureLike = {
  faseLKind?: string;
  europeanCompetition?: string;
  date?: string;
  result?: { homeGoals?: unknown; awayGoals?: unknown } | null;
};

export type QualifyingSaveLike = {
  faseL?: { fixtures?: QualifyingFixtureLike[]; qualifyingFinalized?: boolean } | null;
};

function hasResult(fixture: QualifyingFixtureLike): boolean {
  return Boolean(
    fixture.result &&
      typeof fixture.result.homeGoals === "number" &&
      Number.isFinite(fixture.result.homeGoals) &&
      typeof fixture.result.awayGoals === "number" &&
      Number.isFinite(fixture.result.awayGoals),
  );
}

/** Partidos clasificatorios de una competición europea en el save. */
export function europeanQualifyingFixtures(
  save: QualifyingSaveLike,
  competition: EuropeanCompetitionKey,
): QualifyingFixtureLike[] {
  return (save.faseL?.fixtures ?? []).filter(
    (fixture) => fixture.faseLKind === "qualifying" && fixture.europeanCompetition === competition,
  );
}

/** Previas de la competición aún sin jugar. */
export function pendingEuropeanQualifyingFixtures(
  save: QualifyingSaveLike,
  competition: EuropeanCompetitionKey,
): QualifyingFixtureLike[] {
  return europeanQualifyingFixtures(save, competition).filter((fixture) => !hasResult(fixture));
}

/**
 * ¿Pueden ya conocerse los clasificados de la fase liga? Sin fixtures
 * clasificatorios (primera temporada, participantes reales directos) o
 * con todos jugados. Es la guarda de todos los disparadores del sorteo
 * de fase liga: ni ceremonia, ni auto-sorteo, ni salto de calendario
 * pueden sortear con una previa pendiente, aunque la fecha del sorteo
 * ya haya llegado (save antiguo); el sorteo se pospone al día siguiente
 * de cerrarse la previa, nunca bloquea la temporada.
 */
export function isEuropeanQualifyingComplete(
  save: QualifyingSaveLike,
  competition: EuropeanCompetitionKey,
): boolean {
  return pendingEuropeanQualifyingFixtures(save, competition).length === 0;
}

export type KnownParticipantsSaveLike = QualifyingSaveLike & {
  europeanQualification?: {
    seasonStartYear: number;
    entrants?: Array<{
      teamId: string;
      competition: EuropeanCompetitionKey;
      entry: "direct" | "qualifying";
    }>;
    qualifying?: Array<{ competition: EuropeanCompetitionKey }>;
  } | null;
};

/**
 * Clasificados que pueden enseñarse antes del sorteo de fase liga
 * (anti-spoiler): mientras las rondas clasificatorias no estén cerradas
 * y aplicadas, la lista de 36 del estado es provisional y revelaría
 * ganadores aún no decididos; solo se enseñan los directos y el resto
 * son plazas pendientes, sin bombos.
 */
export function knownLeaguePhaseParticipants(
  save: KnownParticipantsSaveLike,
  competition: EuropeanCompetitionKey,
  seasonStartYear: number,
  fallbackParticipants: string[],
): { participants: string[]; pendingSlots: number; qualifyingPending: boolean } {
  const qualification = save.europeanQualification;
  const qualifyingPending = Boolean(
    !save.faseL?.qualifyingFinalized &&
      qualification?.seasonStartYear === seasonStartYear &&
      Array.isArray(qualification.qualifying) &&
      qualification.qualifying.length > 0 &&
      Array.isArray(qualification.entrants),
  );
  if (!qualifyingPending) {
    return { participants: fallbackParticipants, pendingSlots: 0, qualifyingPending: false };
  }
  const direct = (qualification!.entrants ?? [])
    .filter((entrant) => entrant.competition === competition && entrant.entry === "direct")
    .map((entrant) => entrant.teamId);
  return {
    participants: direct,
    pendingSlots: Math.max(0, 36 - direct.length),
    qualifyingPending: true,
  };
}
