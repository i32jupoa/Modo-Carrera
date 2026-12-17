/**
 * Ceremonias de sorteo fuera del eje Copa/Champions/Europa/Conference.
 *
 * Los cuadros/grupos nacen calculados de forma determinista al crear cada
 * competición (para que calendario, simulación de fondo y saves antiguos sean
 * estables); esta capa pone fecha, estado y acceso de sorteo encima:
 * - si el club del usuario participa, el avance se detiene y se abre la
 *   ceremonia en Calendario;
 * - si no participa, el sorteo se marca hecho automáticamente y nunca bloquea;
 * - el acceso/icono en el calendario existe en ambos casos, también para
 *   consultar el resultado después.
 *
 * Intercontinental y las supercopas de cruce fijo no tienen sorteo real: su
 * cuadro se consulta en su página/calendario. Las supercopas con sorteo de
 * semifinales son la española y la saudí.
 */

import {
  europeanQualifyingDrawDate,
  GROUP_DRAW_DATES,
  KNOCKOUT_DRAW_DATES,
  SUPERCUP_DRAW_DATES,
} from "@/lib/drawChronology";

export type DrawCeremonyComp =
  | "cup"
  | "ucl"
  | "uel"
  | "uecl"
  | "libertadores"
  | "sudamericana"
  | "afc"
  | "concacaf"
  | "supercup";

export type DrawCeremonyKey =
  | "qualifying-ucl"
  | "qualifying-uel"
  | "qualifying-uecl"
  | "libertadores-groups"
  | "libertadores-knockout"
  | "sudamericana-groups"
  | "sudamericana-knockout"
  | "afc-groups"
  | "afc-knockout"
  | "concacaf"
  | "supercup-saudi"
  | "supercup-spain"
  | "cup";

export interface DrawCeremonyState {
  seasonStartYear: number;
  date: string;
  done: boolean;
  /** true si se resolvió sin el usuario (no participaba o saltó la fecha). */
  auto?: boolean;
}

export interface DrawCeremony {
  key: DrawCeremonyKey;
  comp: DrawCeremonyComp;
  label: string;
  date: string;
  participants: string[];
  userParticipates: boolean;
  /** Grupos ya sorteados (Libertadores/Sudamericana/AFC). */
  groups?: string[][];
  /** Cruces ya sorteados (clasificatorias, octavos, Concacaf, semis de supercopa). */
  pairings?: Array<[string, string]>;
  note: string;
}

type FixtureLike = {
  id?: string;
  homeId: string;
  awayId: string;
  round?: string;
  date?: string;
  league?: string;
  result?: { homeGoals?: unknown; awayGoals?: unknown } | null;
  faseLKind?: string;
  faseLStage?: string;
  faseLCompetition?: string;
  europeanCompetition?: string;
};

export type DrawCeremonySaveLike = {
  myTeamId: string;
  currentDate?: string;
  drawCeremonies?: Record<string, DrawCeremonyState>;
  libertadores?: { participants?: string[]; groups?: string[][] } | null;
  sudamericana?: { participants?: string[]; groups?: string[][] } | null;
  afc?: { participants?: string[]; groups?: string[][] } | null;
  libertadoresFixtures?: FixtureLike[];
  sudamericanaFixtures?: FixtureLike[];
  afcFixtures?: FixtureLike[];
  faseL?: {
    competitions?: Record<
      string,
      { id: string; kind: string; participants?: string[]; europeanCompetition?: string }
    >;
    fixtures?: FixtureLike[];
  } | null;
};

const unique = (ids: string[]) => [...new Set(ids.filter(Boolean))];

function pairingsFromFixtures(fixtures: FixtureLike[]): Array<[string, string]> {
  const seen = new Set<string>();
  const out: Array<[string, string]> = [];
  for (const fixture of fixtures) {
    const key = [fixture.homeId, fixture.awayId].sort().join(":");
    if (seen.has(key)) continue;
    seen.add(key);
    out.push([fixture.homeId, fixture.awayId]);
  }
  return out;
}

function knockoutPairings(fixtures: FixtureLike[] | undefined): Array<[string, string]> {
  return pairingsFromFixtures(
    (fixtures ?? []).filter((fixture) => /octavos|r16/i.test(String(fixture.round ?? ""))),
  );
}

export function drawCeremonyRecordKey(seasonStartYear: number, key: DrawCeremonyKey): string {
  return `${seasonStartYear}:${key}`;
}

/** Todos los sorteos con fecha de la temporada, participe o no el usuario. */
export function getDrawCeremonies(
  save: DrawCeremonySaveLike,
  seasonStartYear: number,
): DrawCeremony[] {
  const y = seasonStartYear;
  const out: DrawCeremony[] = [];
  const faseLFixtures = save.faseL?.fixtures ?? [];
  const competitions = save.faseL?.competitions ?? {};

  const europeanNames = {
    ucl: "Champions League",
    uel: "Europa League",
    uecl: "Conference League",
  } as const;
  for (const comp of ["ucl", "uel", "uecl"] as const) {
    const state = competitions[`qualifying-${comp}`];
    const fixtures = faseLFixtures.filter(
      (fixture) => fixture.faseLKind === "qualifying" && fixture.europeanCompetition === comp,
    );
    const participants = unique(
      state?.participants ?? fixtures.flatMap((fixture) => [fixture.homeId, fixture.awayId]),
    );
    if (participants.length < 2) continue;
    out.push({
      key: `qualifying-${comp}` as DrawCeremonyKey,
      comp,
      label: `Sorteo · ${europeanNames[comp]} · Rondas clasificatorias`,
      date: europeanQualifyingDrawDate(y),
      participants,
      userParticipates: participants.includes(save.myTeamId),
      pairings: pairingsFromFixtures(fixtures),
      note: "Eliminatorias a ida y vuelta; los ganadores entran en la fase liga y los perdedores caen a la competición inferior cuando corresponde.",
    });
  }

  const groupCompetitions = [
    {
      key: "libertadores",
      name: "Copa Libertadores",
      state: save.libertadores,
      fixtures: save.libertadoresFixtures,
      groupDate: GROUP_DRAW_DATES.libertadores(y),
      knockoutDate: KNOCKOUT_DRAW_DATES.libertadores(y),
    },
    {
      key: "sudamericana",
      name: "Copa Sudamericana",
      state: save.sudamericana,
      fixtures: save.sudamericanaFixtures,
      groupDate: GROUP_DRAW_DATES.sudamericana(y),
      knockoutDate: KNOCKOUT_DRAW_DATES.sudamericana(y),
    },
    {
      key: "afc",
      name: "AFC Champions League Elite",
      state: save.afc,
      fixtures: save.afcFixtures,
      groupDate: GROUP_DRAW_DATES.afc(y),
      knockoutDate: KNOCKOUT_DRAW_DATES.afc(y),
    },
  ] as const;

  for (const item of groupCompetitions) {
    const participants = unique(item.state?.participants ?? []);
    if (participants.length < 2) continue;
    out.push({
      key: `${item.key}-groups` as DrawCeremonyKey,
      comp: item.key,
      label: `Sorteo de grupos · ${item.name}`,
      date: item.groupDate,
      participants,
      userParticipates: participants.includes(save.myTeamId),
      groups: item.state?.groups?.map((group) => [...group]),
      note: "Bombos por media: cada grupo recibe un equipo de cada bombo.",
    });
    const pairings = knockoutPairings(item.fixtures);
    const knockoutParticipants = unique(pairings.flatMap(([home, away]) => [home, away]));
    out.push({
      key: `${item.key}-knockout` as DrawCeremonyKey,
      comp: item.key,
      label: `Sorteo de octavos · ${item.name}`,
      date: item.knockoutDate,
      // Antes de cerrar los grupos aún no se conocen los clasificados; el
      // acceso queda en el calendario y la ceremonia se activa al generarse.
      participants: knockoutParticipants,
      userParticipates: knockoutParticipants.includes(save.myTeamId),
      pairings,
      note: "Cruces de octavos a ida y vuelta según la clasificación de grupos.",
    });
  }

  const concacaf = Object.values(competitions).find((comp) => comp.kind === "concacaf");
  if (concacaf && (concacaf.participants?.length ?? 0) >= 2) {
    const fixtures = faseLFixtures.filter(
      (fixture) => fixture.faseLKind === "concacaf" && fixture.faseLStage === "r16",
    );
    out.push({
      key: "concacaf",
      comp: "concacaf",
      label: "Sorteo · Concacaf Champions Cup",
      date: GROUP_DRAW_DATES.concacaf(y),
      participants: unique(concacaf.participants ?? []),
      userParticipates: (concacaf.participants ?? []).includes(save.myTeamId),
      pairings: pairingsFromFixtures(fixtures),
      note: "Octavos a ida y vuelta con los clasificados de MLS y Liga MX.",
    });
  }

  // Supercopas a cuatro con semifinales por sorteo: España (semis a
  // principios de febrero, sorteo a mediados de enero) y Arabia Saudí
  // (semis a finales de diciembre, sorteo el 10). El resto de supercopas y
  // la Intercontinental tienen cuadro fijo.
  const drawnSupercups = [
    {
      competitionId: "supercopa-es",
      key: "supercup-spain",
      label: "Sorteo de semifinales · Supercopa de España",
      date: SUPERCUP_DRAW_DATES["supercopa-es"](y),
      note: "La Supercopa de España sortea sus semifinales entre los cuatro clasificados; los ganadores se enfrentan en la final.",
    },
    {
      competitionId: "saudi-super",
      key: "supercup-saudi",
      label: "Sorteo de semifinales · Supercopa de Arabia Saudí",
      date: SUPERCUP_DRAW_DATES["saudi-super"](y),
      note: "La Supercopa saudí sortea sus semifinales, como la española; el resto de supercopas y la Intercontinental tienen cuadro fijo.",
    },
  ] as const;
  for (const drawn of drawnSupercups) {
    const state = competitions[drawn.competitionId];
    if (!state || (state.participants?.length ?? 0) !== 4) continue;
    const fixtures = faseLFixtures.filter(
      (fixture) => fixture.faseLCompetition === drawn.competitionId && fixture.faseLStage === "sf",
    );
    out.push({
      key: drawn.key,
      comp: "supercup",
      label: drawn.label,
      date: drawn.date,
      participants: unique(state.participants ?? []),
      userParticipates: (state.participants ?? []).includes(save.myTeamId),
      pairings: pairingsFromFixtures(fixtures),
      note: drawn.note,
    });
  }

  return out.sort((a, b) => a.date.localeCompare(b.date) || a.key.localeCompare(b.key));
}

export function isDrawCeremonyDone(
  save: DrawCeremonySaveLike,
  ceremony: DrawCeremony,
  seasonStartYear: number,
  throughDate?: string,
): boolean {
  const record = save.drawCeremonies?.[drawCeremonyRecordKey(seasonStartYear, ceremony.key)];
  if (record?.done) return true;
  // Save antiguo ya pasado de fecha: no se bloquea retroactivamente.
  const current = throughDate ?? save.currentDate;
  return Boolean(current && current > ceremony.date && !record);
}

/**
 * Anti-spoiler: ¿pueden verse ya los grupos/cruces de un sorteo?
 *
 * Los cuadros nacen calculados de forma determinista, así que la página no
 * puede fiarse de que existan fixtures: la fuente de verdad es la fecha del
 * sorteo + el registro de ceremonia.
 * - Registro `done` (ceremonia celebrada o automática) → visible.
 * - Algún partido de la ronda ya jugado → visible (nunca se oculta lo jugado).
 * - Antes de la fecha → oculto: solo clasificados/bombos y fecha.
 * - El día del sorteo: si el usuario participa y no hay registro, la
 *   ceremonia está pendiente → oculto fuera de la ceremonia. Si no
 *   participa, el sorteo es automático al llegar la fecha → visible.
 * - Después de la fecha sin registro → visible: es un save antiguo que ya
 *   avanzó más allá del sorteo; no se oculta retroactivamente (misma
 *   compatibilidad que `isDrawCeremonyDone`). El avance se bloquea mientras
 *   una ceremonia del usuario está en cola, así que un save nuevo no puede
 *   estar pasado de fecha con la ceremonia aún pendiente.
 */
export function isDrawRevealed(input: {
  /** Fecha ISO del sorteo. */
  date: string;
  /** Fecha actual del juego (ISO). Sin fecha se asume el día del sorteo. */
  currentDate?: string;
  userParticipates: boolean;
  /** Registro de ceremonia completada (o flag equivalente, p. ej. drawState). */
  recordDone?: boolean;
  /** Ya se jugó algún partido resultante del sorteo. */
  hasPlayed?: boolean;
}): boolean {
  if (input.recordDone || input.hasPlayed) return true;
  const current = input.currentDate ?? input.date;
  if (current < input.date) return false;
  if (current === input.date) return !input.userParticipates;
  return true;
}

/**
 * Ceremonia + visibilidad para una clave, listo para pintar la página:
 * `revealed=false` → mostrar clasificados/bombos y `ceremony.date`.
 */
export function getCeremonyReveal(
  save: DrawCeremonySaveLike,
  key: DrawCeremonyKey,
  seasonStartYear: number,
  currentDate?: string,
  hasPlayed = false,
): { ceremony: DrawCeremony | null; revealed: boolean } {
  const ceremony =
    getDrawCeremonies(save, seasonStartYear).find((item) => item.key === key) ?? null;
  if (!ceremony) return { ceremony: null, revealed: hasPlayed };
  const record = save.drawCeremonies?.[drawCeremonyRecordKey(seasonStartYear, key)];
  return {
    ceremony,
    revealed: isDrawRevealed({
      date: ceremony.date,
      currentDate: currentDate ?? save.currentDate,
      userParticipates: ceremony.userParticipates,
      recordDone: Boolean(record?.done),
      hasPlayed,
    }),
  };
}

/**
 * Anti-spoiler para un partido concreto cuyo cruce nace de un sorteo
 * precalculado. Lo usan calendario y Central: antes de celebrarse el sorteo
 * no se enseña el rival aunque el fixture ya exista en el save. Los partidos
 * sin sorteo asociado (liga, supercopas de cuadro fijo, Intercontinental) y
 * los ya jugados siempre se ven.
 */
export function isDrawFixtureRevealed(
  save: DrawCeremonySaveLike,
  fixture: FixtureLike,
  seasonStartYear: number,
  currentDate?: string,
): boolean {
  const result = fixture.result;
  if (
    result &&
    typeof result.homeGoals === "number" &&
    Number.isFinite(result.homeGoals) &&
    typeof result.awayGoals === "number" &&
    Number.isFinite(result.awayGoals)
  ) {
    return true;
  }

  let key: DrawCeremonyKey | null = null;
  if (fixture.faseLKind === "qualifying") {
    const comp = fixture.europeanCompetition;
    if (comp === "ucl" || comp === "uel" || comp === "uecl") key = `qualifying-${comp}`;
  } else if (fixture.faseLKind === "concacaf") {
    key = "concacaf";
  } else if (fixture.faseLCompetition === "saudi-super") {
    key = "supercup-saudi";
  } else if (fixture.faseLCompetition === "supercopa-es" && fixture.faseLStage === "sf") {
    // Solo las semifinales nacen del sorteo; la final se genera al
    // resolverse las semis y siempre se puede enseñar.
    key = "supercup-spain";
  } else if (
    fixture.league === "libertadores" ||
    fixture.league === "sudamericana" ||
    fixture.league === "afc"
  ) {
    const round = String(fixture.round ?? "");
    key = /^grupo\b/i.test(round)
      ? (`${fixture.league}-groups` as DrawCeremonyKey)
      : (`${fixture.league}-knockout` as DrawCeremonyKey);
  }
  if (!key) return true;
  const reveal = getCeremonyReveal(save, key, seasonStartYear, currentDate);
  // Sin ceremonia registrada para esta competición (p. ej. save antiguo con
  // una supercopa de España ya reducida a la final) no hay sorteo que
  // proteger: el partido se enseña como cualquier cuadro fijo.
  if (!reveal.ceremony) return true;
  return reveal.revealed;
}

export function markDrawCeremony(
  save: DrawCeremonySaveLike,
  ceremony: DrawCeremony,
  seasonStartYear: number,
  auto: boolean,
): void {
  save.drawCeremonies = {
    ...(save.drawCeremonies ?? {}),
    [drawCeremonyRecordKey(seasonStartYear, ceremony.key)]: {
      seasonStartYear,
      date: ceremony.date,
      done: true,
      auto,
    },
  };
}

/**
 * Sorteos vencidos hasta `date`. Los de octavos solo vencen cuando los cruces
 * ya existen (grupos cerrados); los demás, en su fecha.
 */
export function dueDrawCeremonies(
  save: DrawCeremonySaveLike,
  seasonStartYear: number,
  date: string,
): DrawCeremony[] {
  return getDrawCeremonies(save, seasonStartYear).filter((ceremony) => {
    if (ceremony.date > date) return false;
    if (ceremony.participants.length < 2) return false;
    if (ceremony.key.endsWith("-knockout") && (ceremony.pairings?.length ?? 0) === 0) return false;
    // La inferencia de save antiguo usa save.currentDate, no la fecha de
    // vencimiento: si el avance cruza el día del sorteo (o los cruces de
    // octavos nacen tarde), la ceremonia del usuario sigue pendiente.
    return !isDrawCeremonyDone(save, ceremony, seasonStartYear);
  });
}

/**
 * Resuelve de golpe los sorteos vencidos en los que el usuario no participa.
 * Devuelve los que sí le afectan y deben abrir ceremonia.
 */
export function autoResolveNonUserDrawCeremonies(
  save: DrawCeremonySaveLike,
  seasonStartYear: number,
  date: string,
): DrawCeremony[] {
  const pendingForUser: DrawCeremony[] = [];
  for (const ceremony of dueDrawCeremonies(save, seasonStartYear, date)) {
    if (ceremony.userParticipates) pendingForUser.push(ceremony);
    else markDrawCeremony(save, ceremony, seasonStartYear, true);
  }
  return pendingForUser;
}
