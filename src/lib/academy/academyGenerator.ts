import { leagueCountry, teamById } from "@/data/teams";
import { getClubProfile } from "@/lib/transfers/ClubStrategy";
import {
  hashString,
  seededInt,
  seededPick,
  seededRange,
  seededUnit,
  clamp,
} from "@/lib/transfers/random";
import { type PosCode } from "@/lib/positions";
import {
  ACADEMY_FACILITIES,
  ACADEMY_GROWTH_PROFILES,
  ACADEMY_ID_BASE,
  ACADEMY_ID_SPAN,
  ACADEMY_LIMITS,
  ACADEMY_SECONDARY_POSITION_CHANCE,
  ACADEMY_SECONDARY_POSITION_COMPATIBILITY,
  ACADEMY_TARGET_POSITION_COUNTS,
  ACADEMY_TRAITS,
} from "./academyConstants";
import {
  COUNTRY_NAMES,
  academyCountryKey,
  academyCountryLabel,
  getAcademyNamePool,
} from "./academyNames";
import { createEmptyAcademySeasonStats } from "./academyTypes";
import type {
  AcademyGrowthProfile,
  AcademyPlayer,
  AcademyTrait,
  ClubAcademyState,
} from "./academyTypes";

const RESERVED_IDS = new Set<number>();
// Memo semilla -> id: regenerar la misma cantera (misma partida/club/temporada)
// debe devolver los mismos ids; la reserva solo desempata colisiones de hash
// entre semillas distintas dentro de la sesión.
const ID_BY_SEED = new Map<string, number>();
/** Siguiente índice de emergencia a probar por partida/club/temporada. */
const EMERGENCY_ATTEMPT_HINT = new Map<string, number>();
const ACADEMY_POSITION_ORDER = Object.keys(ACADEMY_TARGET_POSITION_COUNTS) as PosCode[];

function seasonNumber(season: number | string): number {
  const n = Number(String(season).slice(0, 4));
  return Number.isFinite(n) ? n : 2026;
}

const ELITE_ACADEMY_LEAGUES = new Set(["laliga", "premier", "seriea", "bundesliga", "ligue1"]);
const STRONG_ACADEMY_LEAGUES = new Set([
  "championship",
  "ligaportugal",
  "eredivisie",
  "roshnsaudileague",
  "trendyolsperlig",
  "1aproleague",
]);
const SECOND_TIER_ACADEMY_LEAGUES = new Set(["laliga2", "serieb", "bundesliga2", "ligue2"]);
const LOWER_TIER_ACADEMY_LEAGUES = new Set(["leagueone", "liga3", "leaguetwo"]);

/** Fuerza de desarrollo de la competición: las canteras de Segunda parten con
 * menos recursos y exposición que las de Primera, con diferencias adicionales
 * para categorías inferiores y ligas de menor alcance. */
function academyLeagueStrength(leagueId: string): number {
  // Club pool: su liga es `pool-<liga>`; la fuerza es la de la liga madre.
  const id = String(leagueId || "")
    .toLowerCase()
    .trim()
    .replace(/^pool-/, "");
  if (ELITE_ACADEMY_LEAGUES.has(id)) return 1;
  if (id === "championship") return 0.76;
  if (STRONG_ACADEMY_LEAGUES.has(id)) return 0.75;
  if (SECOND_TIER_ACADEMY_LEAGUES.has(id)) return 0.62;
  if (LOWER_TIER_ACADEMY_LEAGUES.has(id)) return id === "leagueone" ? 0.48 : 0.43;
  if (
    [
      "mls",
      "lpf",
      "scottish",
      "ekstraklasa",
      "pkobpekstraklaska",
      "bracksuperleague",
      "3fsuperliga",
      "allsvenskan",
      "eliteserien",
      "austrianbundesliga",
      "superliga",
      // Ligas nuevas de nivel medio-alto; el resto cae al 0.56 genérico.
      "brasileirao",
      "ligabbvamx",
      "hellasliga",
      "ceskaliga",
      "ukrayinaliha",
      "ligahrvatska",
      "ligabetplay",
      "chileprimera",
      "uruguayprimera",
      "j1league",
      "kleague1",
      "csl",
    ].includes(id)
  )
    return 0.66;
  return 0.56;
}

/** Combina nivel deportivo del club y fuerza de su liga. No depende solo del
 * perfil aleatorio de captación: un equipo modesto no puede generar de forma
 * habitual canteranos con la misma media que un gigante europeo. */
function academyDevelopmentQuality(teamId: string): number {
  const team = teamById(teamId);
  const teamAverage = (team.att + team.mid + team.def) / 3;
  const clubQuality = clamp((teamAverage - 58) / 34, 0, 1);
  const leagueQuality = academyLeagueStrength(team.league);
  return clamp(clubQuality * 0.72 + leagueQuality * 0.28, 0, 1);
}

/**
 * Perfil del club con país garantizado: un club pool (`pool-ceskaliga`)
 * no está en la tabla país-por-liga del mercado y su cantera nacía sin
 * nacionalidad y con nombres españoles. El país sale de su división pool.
 */
function profileFor(teamId: string): ReturnType<typeof getClubProfile> {
  const profile = getClubProfile(teamId);
  if (profile.country) return profile;
  const country = leagueCountry(teamById(teamId).league);
  return country ? { ...profile, country } : profile;
}

function ageFromBirthdate(birthdate: string, currentSeason: number): number {
  return Math.max(15, Math.min(21, currentSeason - Number(birthdate.slice(0, 4))));
}

function randomDate(
  seed: string,
  season: number,
  minAge: number,
  maxAge: number,
): { birthdate: string; age: number } {
  const age = seededInt(minAge, maxAge, seed, "age");
  const year = season - age;
  const month = seededInt(1, 12, seed, "birth-month");
  const day = seededInt(1, month === 2 ? 28 : 28 + (month % 2), seed, "birth-day");
  return {
    birthdate: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
    age,
  };
}

function nameFor(country: string, seed: string, usedNames: Set<string>): string {
  const pool = getAcademyNamePool(country);
  for (let attempt = 0; attempt < 250; attempt += 1) {
    const first = seededPick(pool.first, seed, "first", attempt) ?? pool.first[0];
    const last = seededPick(pool.last, seed, "last", attempt) ?? pool.last[0];
    const name = `${first} ${last}`;
    if (!usedNames.has(name)) {
      usedNames.add(name);
      return name;
    }
  }
  const fallback = `${pool.first[0]} ${pool.last[0]} ${seededInt(1, 999, seed, "fallback-name")}`;
  usedNames.add(fallback);
  return fallback;
}

/**
 * Escoge la posición que está más infrarepresentada respecto a la composición
 * objetivo. Los empates se resuelven de forma determinista.
 */
function mostDeficientPosition(
  currentCounts: Partial<Record<PosCode, number>>,
  seed: string,
  stage: string,
): PosCode {
  let bestRatio = Number.POSITIVE_INFINITY;
  let candidates: PosCode[] = [];
  for (const position of ACADEMY_POSITION_ORDER) {
    const target = ACADEMY_TARGET_POSITION_COUNTS[position];
    const current = currentCounts[position] ?? 0;
    const ratio = current / target;
    if (ratio < bestRatio - 0.0001) {
      bestRatio = ratio;
      candidates = [position];
    } else if (Math.abs(ratio - bestRatio) <= 0.0001) {
      candidates.push(position);
    }
  }
  return seededPick(candidates, seed, "deficit-tie", stage) ?? "MC";
}

function candidatePositions(
  seed: string,
  currentCounts: Partial<Record<PosCode, number>> = {},
  stage = "generation",
): PosCode[] {
  const primary = mostDeficientPosition(currentCounts, seed, stage);
  const compatible = ACADEMY_SECONDARY_POSITION_COMPATIBILITY[primary];
  if (compatible.length && seededUnit(seed, "alt") < ACADEMY_SECONDARY_POSITION_CHANCE) {
    const secondary = seededPick(compatible, seed, "secondary");
    if (secondary) return [primary, secondary as PosCode];
  }
  return [primary];
}

function incrementPositionCount(counts: Partial<Record<PosCode, number>>, position: PosCode): void {
  counts[position] = (counts[position] ?? 0) + 1;
}

function roleAttributes(positions: readonly PosCode[], ovr: number, seed: string) {
  const primary = positions[0];
  const spread = () => seededInt(-5, 7, seed, "spread", primary);
  const base = Math.max(30, ovr - 5);
  const attrs = {
    PAC: clamp(base + spread(), 25, 90),
    SHO: clamp(base + spread(), 25, 90),
    PAS: clamp(base + spread(), 25, 90),
    DRI: clamp(base + spread(), 25, 90),
    DEF: clamp(base + spread(), 20, 90),
    PHY: clamp(base + spread(), 25, 90),
  };
  if (primary === "GK")
    return {
      PAC: 40,
      SHO: 20,
      PAS: clamp(ovr + spread(), 25, 90),
      DRI: 35,
      DEF: clamp(ovr + 4 + spread(), 25, 92),
      PHY: clamp(ovr + spread(), 25, 92),
    };
  if (["DFC", "LD", "LI"].includes(primary)) {
    attrs.DEF = clamp(ovr + 6 + spread(), 35, 94);
    attrs.PHY = clamp(ovr + 3 + spread(), 30, 92);
  }
  if (["DC", "ED", "EI"].includes(primary)) {
    attrs.SHO = clamp(ovr + 7 + spread(), 35, 95);
    attrs.DRI = clamp(ovr + 5 + spread(), 35, 95);
  }
  if (["MCD", "MC", "MCO", "MD", "MI"].includes(primary)) {
    attrs.PAS = clamp(ovr + 6 + spread(), 35, 94);
    attrs.DRI = clamp(ovr + 3 + spread(), 30, 92);
  }
  return attrs;
}

function uniqueAcademyId(saveId: string, teamId: string, season: number, index: number): number {
  const baseSeed = `${saveId}|${teamId}|${season}|${index}`;
  const memoized = ID_BY_SEED.get(baseSeed);
  if (memoized !== undefined) return memoized;
  let offset = hashString(baseSeed) % ACADEMY_ID_SPAN;
  let id = ACADEMY_ID_BASE + offset;
  while (RESERVED_IDS.has(id)) {
    offset = (offset + 1) % ACADEMY_ID_SPAN;
    id = ACADEMY_ID_BASE + offset;
  }
  RESERVED_IDS.add(id);
  ID_BY_SEED.set(baseSeed, id);
  return id;
}

function potentialFor(
  seed: string,
  developmentQuality: number,
  academyFocus: number,
  facility: 1 | 2 | 3 | 4 | 5,
): number {
  const roll = seededUnit(seed, "potential");
  // Fase B (P1-6): cola élite escasa y muy escalada por calidad de
  // cantera/liga. Un club modesto casi nunca genera un 82+; una cantera
  // top con instalaciones de nivel 5 llega a ~6-8% de altas.
  const highChance = clamp(
    ACADEMY_LIMITS.highPotentialChance +
      developmentQuality * developmentQuality * 0.065 +
      (academyFocus - 0.5) * 0.02 +
      (facility - 1) * 0.006,
    0.004,
    0.09,
  );
  const facilityPotentialBonus = ACADEMY_FACILITIES.potentialBonusByLevel[facility] ?? 0;
  if (roll < highChance) {
    // Dentro de la élite, 82-84 es lo normal y 89-91 una rareza
    // generacional (fase H: antes el techo era 88 y no nacía ningún 89+).
    const elite = 82 + Math.floor(Math.pow(seededUnit(seed, "elite-shape"), 1.9) * 10);
    return clamp(elite + facilityPotentialBonus, 82, ACADEMY_LIMITS.maxPotential);
  }

  // Incluso fuera del grupo de talentos excepcionales, las mejores canteras
  // tienen una distribución de potencial algo más alta que los clubes humildes.
  const low = ACADEMY_LIMITS.minPotential;
  const high = Math.round(74 + developmentQuality * 8);
  const shaped = Math.pow(seededUnit(seed, "potential-shape"), 1.55);
  return clamp(
    Math.round(low + shaped * (high - low)) + facilityPotentialBonus,
    ACADEMY_LIMITS.minPotential,
    ACADEMY_LIMITS.maxPotential,
  );
}

function growthProfile(seed: string, potential: number): AcademyGrowthProfile {
  const roll = seededUnit(seed, "growth-profile");
  if (potential >= 80 && roll < 0.18) return "late";
  if (roll < 0.16) return "early";
  if (roll < 0.28) return "stagnant";
  return "normal";
}

function traits(seed: string, potential: number): AcademyTrait[] {
  const out: AcademyTrait[] = [];
  if (potential >= 80 && seededUnit(seed, "trait-diamond") < 0.35) out.push("diamond");
  if (seededUnit(seed, "trait-early") < 0.18) out.push("early");
  if (seededUnit(seed, "trait-late") < 0.14) out.push("late-bloomer");
  if (seededUnit(seed, "trait-worker") < 0.28) out.push("hard-worker");
  if (seededUnit(seed, "trait-temp") < 0.08) out.push("temperamental");
  return out.length ? out.slice(0, 2) : ["hard-worker"];
}

function basePlayer(
  saveId: string,
  teamId: string,
  numericSeason: number,
  index: number,
  profile: ReturnType<typeof getClubProfile>,
  developmentQuality: number,
  facility: 1 | 2 | 3 | 4 | 5,
  usedNames: Set<string>,
  currentCounts: Partial<Record<PosCode, number>>,
  intake: boolean,
  forcedPrimaryPosition?: PosCode,
): AcademyPlayer {
  const seed = `${saveId}|${teamId}|${numericSeason}|${index}|${intake ? "intake" : "initial"}`;
  const national = seededUnit(seed, "nation") >= ACADEMY_LIMITS.foreignNationChance;
  const homeCountry = academyCountryKey(profile.country);
  const availableCountries = Object.keys(COUNTRY_NAMES).filter((value) => value !== homeCountry);
  const nationKey = national
    ? homeCountry
    : (seededPick(availableCountries, seed, "foreign") ?? homeCountry);
  const nation = academyCountryLabel(nationKey);
  const birth = randomDate(
    seed,
    numericSeason,
    intake ? ACADEMY_LIMITS.intakeMinAge : 16,
    intake ? ACADEMY_LIMITS.intakeMaxAge : 20,
  );
  const positions = forcedPrimaryPosition
    ? [forcedPrimaryPosition]
    : candidatePositions(seed, currentCounts, intake ? "annual-intake" : "initial-squad");
  const facilityBonus = ACADEMY_FACILITIES.ovrBonusByLevel[facility] ?? 0;
  const ovrLow = intake ? ACADEMY_LIMITS.minOvr : ACADEMY_LIMITS.minOvr;
  const ovrHigh = intake ? 55 : ACADEMY_LIMITS.maxOvr;
  // Diferencia estructural por calidad del club y de su competición. Los
  // gigantes tienen una prima clara; los equipos de categorías inferiores
  // reciben un ajuste negativo, no solo una prima pequeña frente a los grandes.
  const clubBonus = (developmentQuality - 0.5) * (intake ? 8 : 10);
  const focusBonus = intake ? profile.academyFocus * 2.5 : profile.academyFocus * 3.5;
  const rawOvr = Math.round(
    seededRange(ovrLow, ovrHigh, seed, "ovr") +
      focusBonus +
      (intake ? 0 : facilityBonus) +
      clubBonus,
  );
  const ovr = clamp(rawOvr, ACADEMY_LIMITS.minOvr, ACADEMY_LIMITS.maxOvr);
  const potential = potentialFor(seed, developmentQuality, profile.academyFocus, facility);
  const estimateWidth = Math.max(3, Math.round(10 - profile.academyFocus * 4));
  const id = uniqueAcademyId(saveId, teamId, numericSeason, index);
  for (const position of positions) incrementPositionCount(currentCounts, position);
  return {
    id,
    teamId,
    name: nameFor(nation, seed, usedNames),
    nation,
    birthdate: birth.birthdate,
    age: ageFromBirthdate(birth.birthdate, numericSeason),
    positions,
    internalOvr: ovr,
    ovr,
    potential,
    potentialEstimate: {
      min: Math.max(50, potential - estimateWidth),
      max: Math.min(90, potential + Math.round(estimateWidth / 2)),
    },
    attributes: roleAttributes(positions, ovr, seed),
    traits: traits(seed, potential),
    growthProfile: growthProfile(seed, potential),
    joinedSeason: numericSeason,
    contractYearsLeft: ACADEMY_LIMITS.baseContractYears,
    status: "academy",
    minutesThisSeason: 0,
    academyStats: createEmptyAcademySeasonStats(numericSeason, ovr),
    academyCareerSeasons: [],
    value: undefined,
  };
}

/**
 * Genera una promesa de emergencia con una demarcación primaria exacta. Solo
 * se usa cuando una IA no tiene ningún canterano disponible para completar un
 * once legal; la promesa se incorpora inmediatamente a la primera plantilla.
 */
export function generateEmergencyAcademyProspect(
  saveId: string,
  teamId: string,
  season: number | string,
  requiredPosition: PosCode,
  currentState: ClubAcademyState,
  unavailableIds: Iterable<string> = [],
): AcademyPlayer {
  const numericSeason = seasonNumber(season);
  const profile = profileFor(teamId);
  const developmentQuality = academyDevelopmentQuality(teamId);
  const facility = currentState.facilityLevel;
  const usedNames = new Set(currentState.players.map((player) => player.name));
  const existingIds = new Set([
    ...currentState.players.map((player) => String(player.id)),
    ...Array.from(unavailableIds, (id) => String(id)),
  ]);
  const positionCounts: Partial<Record<PosCode, number>> = {};
  for (const player of currentState.players) {
    incrementPositionCount(positionCounts, player.positions[0] ?? "MC");
  }

  // La reserva de IDs del generador evita colisiones dentro de la sesión; la
  // comprobación adicional cubre canteras hidratadas desde un guardado antiguo.
  //
  // NUNCA lanza. Causa raíz del bloqueo 2026-12-16: el índice base depende
  // de `currentState.players.length`, que NO cambia cuando el candidato de
  // emergencia se promociona (nunca estuvo en la cantera), así que cada
  // reintento del mismo partido volvía a escanear los mismos índices ya
  // consumidos. Con el tope de 256 intentos, tras ~256 reintentos todos
  // los candidatos ya existían y la función lanzaba, bloqueando el playoff
  // de ascenso, el salto de calendario y el rollover. Ahora el escaneo
  // sigue hasta encontrar un ID libre (cada índice nuevo reserva un ID
  // distinto en sesión, y los IDs ocupados son finitos) y, en el límite
  // teórico, se sintetiza un ID fuera del rango de cantera.
  // Pista de sesión: sin ella, un partido reintentado a diario reescanea
  // (y regenera) todos los candidatos ya consumidos en cada intento.
  const hintKey = `${saveId}|${teamId}|${numericSeason}`;
  const startAttempt = EMERGENCY_ATTEMPT_HINT.get(hintKey) ?? 0;
  let lastCandidate: AcademyPlayer | null = null;
  for (let attempt = startAttempt; attempt < startAttempt + 100_000; attempt += 1) {
    const index = 100_000 + currentState.players.length + attempt;
    const candidate = basePlayer(
      saveId,
      teamId,
      numericSeason,
      index,
      profile,
      developmentQuality,
      facility,
      usedNames,
      positionCounts,
      false,
      requiredPosition,
    );
    lastCandidate = candidate;
    if (!existingIds.has(String(candidate.id))) {
      EMERGENCY_ATTEMPT_HINT.set(hintKey, attempt + 1);
      return candidate;
    }
  }

  // Límite teórico inalcanzable en la práctica: ID determinista por encima
  // del rango de cantera, incrementando hasta que no colisione.
  const base = lastCandidate as AcademyPlayer;
  let fallbackId = ACADEMY_ID_BASE + ACADEMY_ID_SPAN + (hashString(`${saveId}|${teamId}`) % 1_000_000);
  while (existingIds.has(String(fallbackId))) fallbackId += 1;
  return { ...base, id: fallbackId };
}

export function generateAcademyState(
  saveId: string,
  teamId: string,
  season: number | string,
): ClubAcademyState {
  const numericSeason = seasonNumber(season);
  const profile = profileFor(teamId);
  const facility = ACADEMY_FACILITIES.default;
  const targetSize = seededInt(
    ACADEMY_LIMITS.minPlayers,
    ACADEMY_LIMITS.maxPlayers,
    saveId,
    teamId,
    numericSeason,
    "size",
  );
  const players: AcademyPlayer[] = [];
  const developmentQuality = academyDevelopmentQuality(teamId);
  const usedNames = new Set<string>();
  const positionCounts: Partial<Record<PosCode, number>> = {};

  for (let i = 0; i < targetSize; i += 1) {
    players.push(
      basePlayer(
        saveId,
        teamId,
        numericSeason,
        i,
        profile,
        developmentQuality,
        facility,
        usedNames,
        positionCounts,
        false,
      ),
    );
  }

  return {
    teamId,
    facilityLevel: facility,
    youthCoach: {
      specialty:
        seededPick(["GK", "DEF", "MID", "ATT"] as const, saveId, teamId, numericSeason, "coach") ??
        "MID",
      level: 1,
    },
    players,
    lastIntakeSeason: numericSeason,
    manualPromotionAvailable: true,
    mentorAssignments: {},
    history: [],
    lastProgressionDate: `${numericSeason}-07-01`,
    lastAcademyMatchDate: `${numericSeason}-07-01`,
    updatedAt: new Date().toISOString(),
  };
}

export function generateAnnualIntake(
  saveId: string,
  state: ClubAcademyState,
  season: number | string,
): AcademyPlayer[] {
  const numericSeason = seasonNumber(season);
  const profile = profileFor(state.teamId);
  const facilityBonus = ACADEMY_FACILITIES.annualIntakeBonusByLevel[state.facilityLevel] ?? 0;
  const count =
    seededInt(
      ACADEMY_LIMITS.annualIntakeMin,
      ACADEMY_LIMITS.annualIntakeMax,
      saveId,
      state.teamId,
      numericSeason,
      "intake-count",
    ) + facilityBonus;
  const existing = new Set(state.players.map((player) => player.id));
  const baseSeed = state.players.length + 100;
  const developmentQuality = academyDevelopmentQuality(state.teamId);
  const players: AcademyPlayer[] = [];
  const usedNames = new Set(state.players.map((player) => player.name));
  const positionCounts: Partial<Record<PosCode, number>> = {};
  for (const player of state.players)
    incrementPositionCount(positionCounts, player.positions[0] ?? "MC");

  for (
    let i = 0;
    i < count && state.players.length + players.length < ACADEMY_LIMITS.maxPlayers;
    i += 1
  ) {
    const player = basePlayer(
      saveId,
      state.teamId,
      numericSeason,
      baseSeed + i,
      profile,
      developmentQuality,
      state.facilityLevel,
      usedNames,
      positionCounts,
      true,
    );
    if (existing.has(player.id)) continue;
    players.push(player);
  }
  return players;
}
