import {
  getAllTeams,
  getTeamLeagueId,
  LEAGUES,
  getPrimaryLeagueForCountry,
  type LeagueId,
} from "@/data/teams";
import { getSeasonStartYear } from "@/lib/season/calendarFactory";
import { getSeasonArchive } from "./seasonHistory";
import {
  EUROPEAN_INITIAL_2026,
  EUROPEAN_ASSOCIATION_RANKING_2026,
  EUROPEAN_ASSOCIATION_COEFFICIENTS_2026,
  EUROPEAN_EPS_2026,
} from "@/data/europeanInitial2026";
import {
  appendEuropeanCoefficientSeason,
  calculateEuropeanAssociationCoefficient,
  calculateEuropeanQualification,
  EUROPEAN_ACCESS_VERSION,
  europeanPerformanceSpotAssociations,
  rankEuropeanAssociations,
  type EuropeanAssociation,
  type EuropeanCoefficientSeason,
  type EuropeanClub,
  type EuropeanFixtureResult,
  type EuropeanQualification,
  type EuropeanQualificationInput,
  type EuropeanStanding,
} from "./europeanQualificationCore";
import { getEuropeanPlayoffWinner, getSplitLeagueFormat } from "@/lib/leagueFormats/splitFormats";
import { getLeaguePlayoffWinner } from "@/lib/leagueFormats/playoffWinner";

export type EuropeanCompetitionKey = "ucl" | "uel" | "uecl";

export type EuropeanQualificationSave = {
  saveId?: string;
  season?: string;
  teamLeagueOverrides?: Record<string, string>;
  standings?: Record<string, readonly EuropeanStanding[] | undefined>;
  fixtures?: Record<string, readonly any[] | undefined>;
  cupChampion?: Record<string, string | null | undefined>;
  /** Fixtures guardados de las copas domésticas; se usan como respaldo si falta cupChampion. */
  cupFixtures?: Record<string, readonly any[] | undefined>;
  uclChampion?: string | null;
  uelChampion?: string | null;
  ueclChampion?: string | null;
  ucl?: { participants?: readonly string[] | null } | null;
  uel?: { participants?: readonly string[] | null } | null;
  uecl?: { participants?: readonly string[] | null } | null;
  uclFixtures?: readonly any[];
  uelFixtures?: readonly any[];
  ueclFixtures?: readonly any[];
  associationCoefficientHistory?: EuropeanCoefficientSeason[];
  europeanQualification?: EuropeanQualificationSnapshot;
  /** Fase L: fixtures de rondas clasificatorias europeas (puntúan para el coeficiente). */
  faseL?: {
    fixtures?: readonly any[];
    competitions?: Record<string, any>;
    qualifyingFinalized?: boolean;
    seasonStartYear?: number;
  } | null;
  drawCeremonies?: Record<string, unknown>;
};

export type EuropeanQualificationSnapshot = EuropeanQualification & {
  /** Campaña a la que pertenecen estas plazas (no la que acaba de terminar). */
  seasonStartYear: number;
  /** true si la previa antigua ya se jugó y termina como empezó. */
  accessMigrationDeferred?: boolean;
};

export { EUROPEAN_ACCESS_VERSION };

const initialQualificationCache = new Map<string, EuropeanQualificationSnapshot>();

function cloneQualificationSnapshot(
  value: EuropeanQualificationSnapshot,
): EuropeanQualificationSnapshot {
  return {
    ...value,
    ucl: [...value.ucl],
    uel: [...value.uel],
    uecl: [...value.uecl],
    associationRanking: [...value.associationRanking],
    associationScores: { ...value.associationScores },
    entrants: value.entrants?.map((e) => ({ ...e })),
    qualifying: value.qualifying?.map((t) => ({ ...t })),
    epsAssociationIds: value.epsAssociationIds ? [...value.epsAssociationIds] : undefined,
  };
}

// Solo asociaciones europeas cuyas ligas existen en la base jugable del proyecto.
// El identificador de asociación es la clave de su máxima división doméstica.
const ASSOCIATION_DEFINITIONS: Array<{ id: string; country: string; topLeagueId: string }> = [
  { id: "premier", country: "Inglaterra", topLeagueId: "premier" },
  { id: "laliga", country: "España", topLeagueId: "laliga" },
  { id: "seriea", country: "Italia", topLeagueId: "seriea" },
  { id: "bundesliga", country: "Alemania", topLeagueId: "bundesliga" },
  { id: "ligue1", country: "Francia", topLeagueId: "ligue1" },
  { id: "ligaportugal", country: "Portugal", topLeagueId: "ligaportugal" },
  { id: "eredivisie", country: "Países Bajos", topLeagueId: "eredivisie" },
  { id: "trendyolsperlig", country: "Turquía", topLeagueId: "trendyolsperlig" },
  { id: "1aproleague", country: "Bélgica", topLeagueId: "1aproleague" },
  { id: "ekstraklasa", country: "Polonia", topLeagueId: "ekstraklasa" },
  { id: "bracksuperleague", country: "Suiza", topLeagueId: "bracksuperleague" },
  { id: "3fsuperliga", country: "Dinamarca", topLeagueId: "3fsuperliga" },
  { id: "allsvenskan", country: "Suecia", topLeagueId: "allsvenskan" },
  { id: "eliteserien", country: "Noruega", topLeagueId: "eliteserien" },
  { id: "austrianbundesliga", country: "Austria", topLeagueId: "austrianbundesliga" },
  { id: "scottish", country: "Escocia", topLeagueId: "scottish" },
  { id: "superliga", country: "Rumanía", topLeagueId: "superliga" },
  // Asociaciones europeas de las ligas nuevas
  { id: "hellasliga", country: "Grecia", topLeagueId: "hellasliga" },
  { id: "ceskaliga", country: "Chequia", topLeagueId: "ceskaliga" },
  { id: "ukrayinaliha", country: "Ucrania", topLeagueId: "ukrayinaliha" },
  { id: "ligahrvatska", country: "Croacia", topLeagueId: "ligahrvatska" },
  { id: "ligacyprus", country: "Chipre", topLeagueId: "ligacyprus" },
  { id: "magyarliga", country: "Hungría", topLeagueId: "magyarliga" },
  { id: "sseairtricitypd", country: "Irlanda", topLeagueId: "sseairtricitypd" },
];

function availableAssociations(): EuropeanAssociation[] {
  return ASSOCIATION_DEFINITIONS.filter((definition) => {
    const league = LEAGUES[definition.topLeagueId];
    return Boolean(league && league.country === definition.country);
  }).map(({ id, country, topLeagueId }) => ({ id, name: country, topLeagueId }));
}

/**
 * Historial quinquenal sembrado: el coeficiente real 2025 de cada
 * asociación repartido entre las cinco temporadas anteriores a la partida
 * (2021/22-2025/26). Sin esta siembra, el ranking 2027/28 dependía de una
 * sola temporada simulada y España podía caer 5ª (con el 4º a previa de
 * Champions, algo imposible en la realidad). Con la siembra, España se
 * mantiene entre las 4 primeras salvo desplome sostenido de varias
 * temporadas, como en el ranking UEFA real.
 */
const EUROPEAN_SEED_SEASONS = [2021, 2022, 2023, 2024, 2025];

export function seededEuropeanCoefficientHistory(
  existing: readonly EuropeanCoefficientSeason[] | undefined,
): { history: EuropeanCoefficientSeason[]; changed: boolean } {
  const byYear = new Map<number, EuropeanCoefficientSeason>();
  let changed = false;
  for (const item of existing ?? []) {
    if (!item || !Number.isFinite(item.seasonStartYear)) {
      changed = true;
      continue;
    }
    const pointsByAssociation = { ...(item.pointsByAssociation ?? {}) };
    let scaleVersion = item.scaleVersion;
    if (item.seasonStartYear >= 2026 && scaleVersion !== 2) {
      // Temporadas simuladas con la escala antigua (sin bonus): se
      // reescalan una sola vez a la magnitud UEFA actual.
      for (const key of Object.keys(pointsByAssociation)) {
        pointsByAssociation[key] = Math.round(Number(pointsByAssociation[key] ?? 0) * 1600) / 1000;
      }
      scaleVersion = 2;
      changed = true;
    }
    byYear.set(item.seasonStartYear, {
      seasonStartYear: item.seasonStartYear,
      pointsByAssociation,
      ...(scaleVersion ? { scaleVersion } : {}),
    });
  }
  for (const seasonStartYear of EUROPEAN_SEED_SEASONS) {
    if (byYear.has(seasonStartYear)) continue;
    byYear.set(seasonStartYear, {
      seasonStartYear,
      pointsByAssociation: Object.fromEntries(
        Object.entries(EUROPEAN_ASSOCIATION_COEFFICIENTS_2026).map(([id, total]) => [
          id,
          Math.round((total / 5) * 1000) / 1000,
        ]),
      ),
      scaleVersion: 2,
    });
    changed = true;
  }
  const history = [...byYear.values()].sort((a, b) => a.seasonStartYear - b.seasonStartYear);
  if (history.length !== (existing ?? []).length) changed = true;
  return { history, changed };
}

function toFixtureResults(fixtures: readonly any[] | undefined): EuropeanFixtureResult[] {
  if (!Array.isArray(fixtures)) return [];
  return fixtures.flatMap((fixture) => {
    const result = fixture?.result;
    if (!result || typeof fixture.homeId !== "string" || typeof fixture.awayId !== "string")
      return [];
    const homeGoals = Number(result.homeGoals);
    const awayGoals = Number(result.awayGoals);
    if (!Number.isFinite(homeGoals) || !Number.isFinite(awayGoals)) return [];
    return [{ homeId: fixture.homeId, awayId: fixture.awayId, homeGoals, awayGoals, result }];
  });
}

function buildQualificationInput(
  save: EuropeanQualificationSave = {},
  projected = false,
): EuropeanQualificationInput {
  const teamLeagueOverrides = save.teamLeagueOverrides ?? {};
  const context = { teamLeagueOverrides };
  const associations = availableAssociations();
  const countryToAssociation = new Map(
    associations.map((association) => [association.name, association.id] as const),
  );
  const clubs: EuropeanClub[] = getAllTeams(context).map((team) => {
    const leagueId = getTeamLeagueId(team.id, context) ?? team.league;
    const country = LEAGUES[String(leagueId)]?.country;
    return {
      id: team.id,
      name: team.name,
      leagueId: String(leagueId),
      associationId: country ? (countryToAssociation.get(country) ?? null) : null,
      strength: Number(team.att || 0) + Number(team.mid || 0) + Number(team.def || 0),
    };
  });

  const clubIds = new Set(clubs.map((club) => club.id));
  const cupWinnersByAssociation: Record<string, string | null> = {};
  for (const association of associations) {
    const primaryLeague = String(
      getPrimaryLeagueForCountry(association.name) ?? association.topLeagueId,
    );
    const countryLeagueIds = Object.entries(LEAGUES)
      .filter(([, league]) => league.country === association.name)
      .map(([leagueId]) => leagueId);
    const candidateKeys = [
      ...new Set([association.topLeagueId, primaryLeague, ...countryLeagueIds]),
    ];
    let winner: string | null = null;

    // La clave canónica debe ser la copa de la asociación, no necesariamente
    // la primera división que aparece en el catálogo. Algunas partidas antiguas
    // guardaban el campeón bajo otra liga nacional del mismo país.
    for (const key of candidateKeys) {
      const candidate = save.cupChampion?.[key];
      if (typeof candidate === "string" && candidate && clubIds.has(candidate)) {
        winner = candidate;
        break;
      }
    }

    // Migración/respaldo para guardados sin cupChampion: inferirlo solo desde
    // una final jugada, con resultado definitivo o tanda de penaltis.
    if (!winner) {
      const finals = candidateKeys
        .flatMap((key) => (save.cupFixtures?.[key] ?? []).map((fixture) => ({ key, fixture })))
        .filter(
          ({ fixture }) =>
            /final/i.test(String(fixture?.round ?? fixture?.stage ?? fixture?.name ?? "")) &&
            fixture?.result &&
            typeof fixture.homeId === "string" &&
            typeof fixture.awayId === "string" &&
            clubIds.has(fixture.homeId) &&
            clubIds.has(fixture.awayId),
        )
        .sort((a, b) => String(b.fixture.date ?? "").localeCompare(String(a.fixture.date ?? "")));
      for (const { fixture } of finals) {
        const result = fixture.result;
        const homeGoals = Number(result.homeGoals);
        const awayGoals = Number(result.awayGoals);
        if (!Number.isFinite(homeGoals) || !Number.isFinite(awayGoals)) continue;
        let winnerId: string | null =
          homeGoals > awayGoals ? fixture.homeId : awayGoals > homeGoals ? fixture.awayId : null;
        if (!winnerId && result.extraTime) {
          const homeExtra = Number(result.extraTime.homeGoals);
          const awayExtra = Number(result.extraTime.awayGoals);
          if (Number.isFinite(homeExtra) && Number.isFinite(awayExtra) && homeExtra !== awayExtra) {
            winnerId = homeExtra > awayExtra ? fixture.homeId : fixture.awayId;
          }
        }
        if (!winnerId && result.penalties) {
          const homePens = Number(result.penalties.homeGoals);
          const awayPens = Number(result.penalties.awayGoals);
          if (Number.isFinite(homePens) && Number.isFinite(awayPens) && homePens !== awayPens) {
            winnerId = homePens > awayPens ? fixture.homeId : fixture.awayId;
          }
        }
        if (winnerId) {
          winner = winnerId;
          break;
        }
      }
    }
    cupWinnersByAssociation[association.id] = winner;
  }

  const europeanPlayoffWinnersByAssociation: Record<string, string | null> = {};
  for (const association of associations) {
    const format = getSplitLeagueFormat(association.topLeagueId);
    const fixtures = save.fixtures?.[association.topLeagueId] ?? [];
    if (!format?.europeanPlayoff || fixtures.length === 0) continue;
    const teamIds = [
      ...new Set(
        fixtures.flatMap((fixture: any) => [fixture.homeId, fixture.awayId]).filter(Boolean),
      ),
    ];
    europeanPlayoffWinnersByAssociation[association.id] = getEuropeanPlayoffWinner(
      format,
      fixtures,
      teamIds,
      cupWinnersByAssociation[association.id],
    );
  }
  // Eredivisie: el ganador del playoff europeo 5º-8º se queda la plaza UECL.
  const eredivisiePlayoffWinner = getLeaguePlayoffWinner(save as never, "eredivisie-europe");
  if (eredivisiePlayoffWinner) {
    europeanPlayoffWinnersByAssociation.eredivisie = eredivisiePlayoffWinner;
  }

  const seasonStartYear = getSeasonStartYear(save.season);
  const input: EuropeanQualificationInput = {
    seasonStartYear,
    associations,
    clubs,
    standings: save.standings ?? {},
    cupWinnersByAssociation,
    europeanPlayoffWinnersByAssociation,
    champions: {
      ucl: save.uclChampion ?? null,
      uel: save.uelChampion ?? null,
      uecl: save.ueclChampion ?? null,
    },
    coefficientHistory: seededEuropeanCoefficientHistory(save.associationCoefficientHistory)
      .history,
    results: {
      ucl: [
        ...toFixtureResults(save.uclFixtures),
        ...toFixtureResults(
          (save.faseL?.fixtures ?? []).filter(
            (fixture: any) =>
              fixture?.faseLKind === "qualifying" && fixture?.europeanCompetition === "ucl",
          ),
        ),
      ],
      uel: [
        ...toFixtureResults(save.uelFixtures),
        ...toFixtureResults(
          (save.faseL?.fixtures ?? []).filter(
            (fixture: any) =>
              fixture?.faseLKind === "qualifying" && fixture?.europeanCompetition === "uel",
          ),
        ),
      ],
      uecl: [
        ...toFixtureResults(save.ueclFixtures),
        ...toFixtureResults(
          (save.faseL?.fixtures ?? []).filter(
            (fixture: any) =>
              fixture?.faseLKind === "qualifying" && fixture?.europeanCompetition === "uecl",
          ),
        ),
      ],
    },
    participants: {
      ucl: save.ucl?.participants ?? [],
      uel: save.uel?.participants ?? [],
      uecl: save.uecl?.participants ?? [],
    },
  };
  // EPS proyectados para la próxima temporada: las 2 asociaciones con
  // mejor coeficiente de la temporada en curso. Solo se proyectan cuando
  // la fase liga ya está en marcha (>= 50 partidos europeos jugados);
  // antes, la tabla muestra el acceso base sin EPS (España 5º a Europa).
  const coefficient = calculateEuropeanAssociationCoefficient(input);
  if (coefficient.completedMatches >= 50) {
    const { ranking } = rankEuropeanAssociations(input);
    input.epsAssociationIds = europeanPerformanceSpotAssociations(
      coefficient.pointsByAssociation,
      ranking,
    );
  } else {
    input.epsAssociationIds = [];
  }
  input.projected = projected;
  return input;
}

export function selectEuropeanParticipants(save: EuropeanQualificationSave): EuropeanQualification {
  // Proyección para zonas de tabla: acceso base + EPS proyectados, sin
  // rebalanceo de pools por campeones aún desconocidos.
  return calculateEuropeanQualification(buildQualificationInput(save, true));
}

export function getInitialEuropeanQualification(
  seasonStartYear = 2026,
  teamLeagueOverrides: Record<string, string> = {},
): EuropeanQualificationSnapshot {
  const overrideKey = Object.keys(teamLeagueOverrides)
    .sort()
    .map((key) => `${key}:${teamLeagueOverrides[key]}`)
    .join("|");
  const cacheKey = `${seasonStartYear}|${overrideKey}`;
  const cached = initialQualificationCache.get(cacheKey);
  if (cached) return cloneQualificationSnapshot(cached);
  const save: EuropeanQualificationSave = {
    season: `${seasonStartYear}/${String((seasonStartYear + 1) % 100).padStart(2, "0")}`,
    teamLeagueOverrides,
    standings: {},
    cupChampion: {},
  };
  // Primera temporada (2026/27): participantes reales de la fase liga según
  // UEFA/Wikipedia, no una siembra por fuerza. Los clubes sin liga doméstica
  // jugable existen como invitados europeos con plantilla.
  let qualification: EuropeanQualification;
  if (seasonStartYear === 2026) {
    const byName = new Map(
      getAllTeams({ teamLeagueOverrides }).map((t) => [t.name, t.id] as const),
    );
    const resolve = (names: string[]) =>
      names.map((name) => {
        const id = byName.get(name);
        if (!id)
          throw new Error(
            `Participante europeo real 2026/27 no encontrado en el catálogo: ${name}`,
          );
        return id;
      });
    const ranking = EUROPEAN_ASSOCIATION_RANKING_2026.filter((id) =>
      availableAssociations().some((a) => a.id === id),
    );
    const lists = {
      ucl: resolve(EUROPEAN_INITIAL_2026.ucl),
      uel: resolve(EUROPEAN_INITIAL_2026.uel),
      uecl: resolve(EUROPEAN_INITIAL_2026.uecl),
    };
    const countryToAssociation = new Map(
      availableAssociations().map((association) => [association.name, association.id] as const),
    );
    const associationOf = (teamId: string) => {
      const leagueId = getTeamLeagueId(teamId, { teamLeagueOverrides });
      const country = leagueId ? LEAGUES[String(leagueId)]?.country : undefined;
      return (country && countryToAssociation.get(country)) || "guest";
    };
    const epsClubIds = new Set(resolve(["Liverpool", "Real Betis"]));
    qualification = {
      seasonStartYear,
      ...lists,
      associationRanking: ranking,
      associationScores: Object.fromEntries(
        ranking.map((id) => [id, EUROPEAN_ASSOCIATION_COEFFICIENTS_2026[id] ?? 0]),
      ),
      entrants: (["ucl", "uel", "uecl"] as const).flatMap((competition) =>
        lists[competition].map((teamId) => ({
          teamId,
          associationId: associationOf(teamId),
          competition,
          entry: "direct" as const,
          meritPosition: 99,
          source: epsClubIds.has(teamId) ? ("eps" as const) : ("league" as const),
        })),
      ),
      qualifying: [],
      epsAssociationIds: [...EUROPEAN_EPS_2026],
      accessVersion: EUROPEAN_ACCESS_VERSION,
    };
  } else {
    qualification = calculateEuropeanQualification(buildQualificationInput(save));
  }
  const snapshot = { ...qualification, seasonStartYear };
  initialQualificationCache.set(cacheKey, snapshot);
  return cloneQualificationSnapshot(snapshot);
}

export function getInitialEuropeanParticipants(competition: EuropeanCompetitionKey): string[] {
  const initial = getInitialEuropeanQualification(2026);
  return [...initial[competition]];
}

function isValidParticipantList(value: unknown): value is string[] {
  return (
    Array.isArray(value) &&
    value.length === 36 &&
    value.every((id) => typeof id === "string") &&
    new Set(value).size === 36
  );
}

function repairStoredCupPriority(
  save: EuropeanQualificationSave,
  stored: EuropeanQualificationSnapshot,
): EuropeanQualificationSnapshot {
  const ucl = [...stored.ucl];
  const uel = [...stored.uel];
  const uecl = [...stored.uecl];
  const majorLeagueIds = new Set(["laliga", "premier", "seriea", "bundesliga", "ligue1"]);
  // Una clasificación guardada corresponde a la temporada actual; sus plazas
  // se determinan con la copa de la temporada anterior. `save.cupChampion` y
  // `cupFixtures` ya pertenecen a la copa actual (y suelen estar vacíos tras el
  // cambio de temporada), por lo que para reparar partidas antiguas usamos el
  // archivo de la campaña previa en vez de promocionar al campeón equivocado.
  const currentStartYear = getSeasonStartYear(save.season);
  const previousSeason = `${currentStartYear - 1}/${String(currentStartYear % 100).padStart(2, "0")}`;
  const previousArchive = save.saveId ? getSeasonArchive(save.saveId, previousSeason) : null;
  const archivedCupWinnerByLeague = new Map<string, string>();
  for (const cup of previousArchive?.domesticCupChampions ?? []) {
    if (majorLeagueIds.has(cup.leagueId) && typeof cup.teamId === "string" && cup.teamId) {
      archivedCupWinnerByLeague.set(cup.leagueId, cup.teamId);
    }
  }
  for (const cup of previousArchive?.domesticCupDetails ?? []) {
    if (
      majorLeagueIds.has(cup.leagueId) &&
      typeof cup.championId === "string" &&
      cup.championId &&
      !archivedCupWinnerByLeague.has(cup.leagueId)
    ) {
      archivedCupWinnerByLeague.set(cup.leagueId, cup.championId);
    }
  }
  const cupWinners = [...new Set([...archivedCupWinnerByLeague.values()])];
  const cupWinnerSet = new Set(cupWinners);

  for (const winner of cupWinners) {
    // Champions always wins the tie-break: a cup winner already in UCL cannot
    // also appear in Europa/Conference.
    if (ucl.includes(winner)) {
      const uelIndex = uel.indexOf(winner);
      if (uelIndex >= 0) uel.splice(uelIndex, 1);
      const ueclIndex = uecl.indexOf(winner);
      if (ueclIndex >= 0) uecl.splice(ueclIndex, 1);
      continue;
    }
    if (uel.includes(winner)) {
      const lowerIndex = uecl.indexOf(winner);
      if (lowerIndex >= 0) uecl.splice(lowerIndex, 1);
      continue;
    }

    // Cup victory upgrades a lower league-based place (including Conference)
    // to Europa. If the snapshot was made by an older rules version, promote
    // the cup winner and cascade the displaced league place into Conference.
    const lowerIndex = uecl.indexOf(winner);
    if (lowerIndex >= 0) uecl.splice(lowerIndex, 1);
    let displaced: string | undefined;
    for (let i = uel.length - 1; i >= 0; i -= 1) {
      const candidate = uel[i];
      if (!cupWinnerSet.has(candidate) && !ucl.includes(candidate)) {
        displaced = candidate;
        uel.splice(i, 1);
        break;
      }
    }
    if (!displaced && uel.length >= 36) {
      displaced = uel.pop();
    }
    if (!uel.includes(winner)) uel.push(winner);
    if (
      displaced &&
      !ucl.includes(displaced) &&
      !uel.includes(displaced) &&
      !uecl.includes(displaced)
    ) {
      // If the winner was coming from Conference, the removal above opened a
      // Conference slot. Otherwise cascade the displaced Europa team down and
      // free the lowest Conference place to keep exactly 36 teams per league.
      if (lowerIndex < 0 && uecl.length >= 36) uecl.pop();
      uecl.push(displaced);
    }
  }

  // Guardar una competición europea por club incluso en snapshots antiguos
  // que pudieran contener duplicados. La prioridad siempre es Champions > Europa
  // League > Conference; si quitamos una entrada duplicada, la plaza se rellena
  // desde el cálculo de clasificación actual para mantener 36 participantes.
  const seen = new Set<string>();
  const repairedLists: Record<EuropeanCompetitionKey, string[]> = { ucl: [], uel: [], uecl: [] };
  for (const competition of ["ucl", "uel", "uecl"] as const) {
    const current = competition === "ucl" ? ucl : competition === "uel" ? uel : uecl;
    for (const teamId of current) {
      if (!teamId || seen.has(teamId)) continue;
      repairedLists[competition].push(teamId);
      seen.add(teamId);
    }
  }
  // El recálculo completo solo rellena huecos tras deduplicar: si las tres
  // listas ya tienen 36 únicos (caso normal), no se calcula. Antes se
  // recalculaba la clasificación europea entera en cada llamada, varias
  // veces por día de avance.
  if (
    repairedLists.ucl.length < 36 ||
    repairedLists.uel.length < 36 ||
    repairedLists.uecl.length < 36
  ) {
    const recalculated = calculateEuropeanQualification(buildQualificationInput(save));
    for (const competition of ["ucl", "uel", "uecl"] as const) {
      for (const teamId of recalculated[competition]) {
        if (repairedLists[competition].length >= 36) break;
        if (seen.has(teamId)) continue;
        repairedLists[competition].push(teamId);
        seen.add(teamId);
      }
    }
  }
  return { ...stored, ...repairedLists };
}

/**
 * true si alguna previa o partido de fase liga europea de la temporada ya
 * se jugó (o las previas ya se finalizaron): en ese caso un snapshot
 * antiguo termina como empezó y no se recalcula.
 */
export function europeanQualifyingAlreadyPlayed(save: EuropeanQualificationSave): boolean {
  if (save.faseL?.qualifyingFinalized) return true;
  const hasResult = (fixtures: readonly any[] | undefined) =>
    (fixtures ?? []).some(
      (fixture) =>
        fixture?.result &&
        Number.isFinite(Number(fixture.result.homeGoals)) &&
        Number.isFinite(Number(fixture.result.awayGoals)),
    );
  if (
    hasResult(
      (save.faseL?.fixtures ?? []).filter((fixture: any) => fixture?.faseLKind === "qualifying"),
    )
  )
    return true;
  return hasResult(save.uclFixtures) || hasResult(save.uelFixtures) || hasResult(save.ueclFixtures);
}

/**
 * Recalcula las plazas europeas de la temporada actual de un save antiguo
 * (snapshot sin versión de acceso) desde la temporada anterior archivada:
 * tabla final, campeón de copa y campeones continentales del archivo, con
 * el historial quinquenal sembrado y los EPS de aquella temporada. Si no
 * hay archivo, reconstruye el orden de mérito desde los entrantes del
 * snapshot antiguo. Devuelve null si no hay snapshot que migrar o si el
 * recálculo falla (la partida sigue como estaba, sin bloquearse).
 */
export function recalculateEuropeanQualificationForCurrentSeason(
  save: EuropeanQualificationSave,
): EuropeanQualificationSnapshot | null {
  const seasonStartYear = getSeasonStartYear(save.season);
  const stored = save.europeanQualification;
  if (!stored || stored.seasonStartYear !== seasonStartYear || seasonStartYear <= 2026) return null;
  if ((stored.accessVersion ?? 0) >= EUROPEAN_ACCESS_VERSION) return null;
  try {
    const previousStartYear = seasonStartYear - 1;
    const previousSeason = `${previousStartYear}/${String(seasonStartYear % 100).padStart(2, "0")}`;
    const archive = save.saveId ? getSeasonArchive(save.saveId, previousSeason) : null;
    const associations = availableAssociations();
    const countryToAssociation = new Map(
      associations.map((association) => [association.name, association.id] as const),
    );
    const topLeagueByAssociation = new Map(
      associations.map((association) => [association.id, association.topLeagueId] as const),
    );
    // Clubes por país, sin importar su división actual: un clasificado
    // europeo pudo descender tras el rollover y sigue siendo el clasificado.
    const clubs: EuropeanClub[] = getAllTeams({
      teamLeagueOverrides: save.teamLeagueOverrides ?? {},
    }).map((team) => {
      const leagueId =
        getTeamLeagueId(team.id, {
          teamLeagueOverrides: save.teamLeagueOverrides ?? {},
        }) ?? team.league;
      const country = LEAGUES[String(leagueId)]?.country;
      const associationId = country ? (countryToAssociation.get(country) ?? null) : null;
      return {
        id: team.id,
        name: team.name,
        leagueId: associationId
          ? (topLeagueByAssociation.get(associationId) ?? String(leagueId))
          : String(leagueId),
        associationId,
        strength: Number(team.att || 0) + Number(team.mid || 0) + Number(team.def || 0),
      };
    });
    const clubIds = new Set(clubs.map((club) => club.id));
    const standings: Record<string, EuropeanStanding[]> = {};
    for (const association of associations) {
      const archivedLeague = archive?.leagues?.find(
        (league) => league.leagueId === association.topLeagueId,
      );
      if (archivedLeague?.table?.length) {
        standings[association.topLeagueId] = archivedLeague.table
          .filter((row) => clubIds.has(row.teamId))
          .map((row) => ({
            teamId: row.teamId,
            position: row.position,
            points: row.points,
            gd: row.gd,
            gf: row.gf,
            won: row.won,
            played: row.played,
          }));
      } else {
        // Sin archivo: orden de mérito desde los entrantes antiguos.
        const entrantOrder = (stored.entrants ?? [])
          .filter((entrant) => entrant.associationId === association.id)
          .slice()
          .sort((a, b) => a.meritPosition - b.meritPosition)
          .map((entrant) => entrant.teamId)
          .filter((teamId) => clubIds.has(teamId));
        standings[association.topLeagueId] = [...new Set(entrantOrder)].map((teamId, index) => ({
          teamId,
          position: index + 1,
        }));
      }
    }
    const cupWinnersByAssociation: Record<string, string | null> = {};
    for (const association of associations) {
      const countryLeagueIds = Object.entries(LEAGUES)
        .filter(([, league]) => league.country === association.name)
        .map(([leagueId]) => leagueId);
      const fromChampions = (archive?.domesticCupChampions ?? []).find((cup) =>
        countryLeagueIds.includes(cup.leagueId),
      )?.teamId;
      const fromDetails = (archive?.domesticCupDetails ?? []).find(
        (cup) => countryLeagueIds.includes(cup.leagueId) && cup.championId,
      )?.championId;
      const winner = fromChampions ?? fromDetails ?? null;
      cupWinnersByAssociation[association.id] = winner && clubIds.has(winner) ? winner : null;
    }
    // Ganador del playoff europeo doméstico: se infiere del último
    // entrante antiguo de las asociaciones que lo tienen.
    const europeanPlayoffWinnersByAssociation: Record<string, string | null> = {};
    for (const associationId of [
      "eredivisie",
      "austrianbundesliga",
      "3fsuperliga",
      "superliga",
      "hellasliga",
    ]) {
      const lastEntrant = (stored.entrants ?? [])
        .filter(
          (entrant) =>
            entrant.associationId === associationId &&
            entrant.competition === "uecl" &&
            entrant.entry === "qualifying",
        )
        .slice()
        .sort((a, b) => b.meritPosition - a.meritPosition)[0];
      if (lastEntrant && clubIds.has(lastEntrant.teamId)) {
        europeanPlayoffWinnersByAssociation[associationId] = lastEntrant.teamId;
      }
    }
    const history = seededEuropeanCoefficientHistory(save.associationCoefficientHistory).history;
    const previousCoefficient = history.find((item) => item.seasonStartYear === previousStartYear);
    const input: EuropeanQualificationInput = {
      seasonStartYear: previousStartYear,
      associations,
      clubs,
      standings,
      cupWinnersByAssociation,
      europeanPlayoffWinnersByAssociation,
      champions: {
        ucl: archive?.europeanChampions?.ucl ?? null,
        uel: archive?.europeanChampions?.uel ?? null,
        uecl: archive?.europeanChampions?.uecl ?? null,
      },
      coefficientHistory: history,
      epsAssociationIds: [],
    };
    if (previousCoefficient) {
      const { ranking } = rankEuropeanAssociations(input);
      input.epsAssociationIds = europeanPerformanceSpotAssociations(
        previousCoefficient.pointsByAssociation,
        ranking,
      );
    }
    const qualification = calculateEuropeanQualification(input);
    return { ...qualification, seasonStartYear };
  } catch (error) {
    console.warn("[acceso-europeo] No se pudo recalcular el snapshot antiguo; se conserva:", error);
    return null;
  }
}

const repairedQualificationCache = new WeakMap<
  object,
  { key: string; repaired: EuropeanQualificationSnapshot }
>();

export function getEuropeanParticipantsForSave(
  save: EuropeanQualificationSave,
  competition: EuropeanCompetitionKey,
): string[] {
  const seasonStartYear = getSeasonStartYear(save.season);
  const stored = save.europeanQualification;
  if (
    stored &&
    stored.seasonStartYear === seasonStartYear &&
    isValidParticipantList(stored.ucl) &&
    isValidParticipantList(stored.uel) &&
    isValidParticipantList(stored.uecl)
  ) {
    // La reparación depende del snapshot guardado y del archivo de la
    // temporada anterior (inmutable durante la temporada): se cachea por
    // identidad del snapshot, que sobrevive a los snapshots rápidos.
    const cacheKey = `${save.saveId ?? ""}:${seasonStartYear}`;
    let cached = repairedQualificationCache.get(stored);
    if (!cached || cached.key !== cacheKey) {
      // Red de seguridad: un snapshot antiguo con la previa sin jugar se
      // recalcula con el acceso real aunque la migración de carga no haya
      // pasado por aquí (la migración persistente vive en store.ts).
      const migrated =
        (stored.accessVersion ?? 0) < EUROPEAN_ACCESS_VERSION &&
        seasonStartYear > 2026 &&
        !europeanQualifyingAlreadyPlayed(save)
          ? recalculateEuropeanQualificationForCurrentSeason(save)
          : null;
      cached = {
        key: cacheKey,
        repaired: migrated ?? repairStoredCupPriority(save, stored),
      };
      repairedQualificationCache.set(stored, cached);
    }
    return [...cached.repaired[competition]];
  }
  if (seasonStartYear === 2026) return getInitialEuropeanParticipants(competition);
  const calculated = selectEuropeanParticipants(save);
  return [...calculated[competition]];
}

/**
 * Se ejecuta al cerrar la campaña, ANTES de limpiar tablas y fixtures. Añade
 * una sola vez el coeficiente de esa temporada y deja guardadas las plazas de
 * la siguiente. Es puro: no persiste ni modifica el save original.
 */
export function prepareEuropeanQualificationForNextSeason<T extends EuropeanQualificationSave>(
  save: T,
): T {
  const input = buildQualificationInput(save);
  const seasonStartYear = input.seasonStartYear;
  let history = seededEuropeanCoefficientHistory(save.associationCoefficientHistory).history;

  const coefficient = calculateEuropeanAssociationCoefficient(input);
  if (!history.some((item) => item.seasonStartYear === seasonStartYear)) {
    if (coefficient.completedMatches > 0) {
      history = appendEuropeanCoefficientSeason(history, {
        seasonStartYear,
        pointsByAssociation: coefficient.pointsByAssociation,
        scaleVersion: coefficient.scaleVersion,
      });
    }
  }

  // EPS de la próxima temporada: las 2 asociaciones con mejor coeficiente
  // de la temporada que acaba de terminar, con el coeficiente final (no
  // la proyección de tabla). Si no se jugó Europa, no hay EPS y el
  // rebalanceo completa los directos desde la previa.
  const { ranking } = rankEuropeanAssociations({ ...input, coefficientHistory: history });
  const epsAssociationIds =
    coefficient.completedMatches > 0
      ? europeanPerformanceSpotAssociations(coefficient.pointsByAssociation, ranking)
      : [];
  const qualification = calculateEuropeanQualification({
    ...input,
    coefficientHistory: history,
    epsAssociationIds,
  });
  const snapshot: EuropeanQualificationSnapshot = {
    ...qualification,
    seasonStartYear: seasonStartYear + 1,
  };
  return {
    ...save,
    associationCoefficientHistory: history,
    europeanQualification: snapshot,
  } as T;
}

/** Utilidad de auditoría: devuelve los IDs de asociaciones disponibles en orden. */
export function getAvailableEuropeanAssociationIds(): string[] {
  return availableAssociations().map((association) => association.id);
}
