import { getLeagueTier, LEAGUES, overall, type Team } from "@/data/teams";

export type ClubChallengeLevel = "easy" | "medium" | "hard" | "veryHard" | "ultimate";

export const CLUB_CHALLENGE_LEVELS: ClubChallengeLevel[] = [
  "easy",
  "medium",
  "hard",
  "veryHard",
  "ultimate",
];

type ClubProfile = {
  team: Team;
  rating: number;
  score: number;
  tier: number;
  leagueRank: number;
  leagueSize: number;
  countryRank: number;
  countrySize: number;
  leaguePercentile: number;
  countryPercentile: number;
};

const normalized = (value: string): string =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "");

/**
 * Dos colocaciones editoriales explícitas solicitadas para el catálogo actual:
 * Legia debe representar un proyecto intermedio por su condición de club
 * protagonista de su país; Leicester juega en League One y debe aparecer
 * como reto difícil, no como una elección fácil por su media de plantilla.
 */
const CURATED_LEVELS: Record<string, ClubChallengeLevel> = {
  legiawarszawa: "medium",
  leicestercity: "veryHard",
};

function rawClubStrength(team: Team): number {
  const ratings = [team.att, team.mid, team.def].map(Number).filter(Number.isFinite);
  if (!ratings.length) return overall(team);
  const average = ratings.reduce((sum, value) => sum + value, 0) / ratings.length;
  const weakestLine = Math.min(...ratings);
  // La media global pesa más, pero una línea especialmente débil también
  // influye en la dificultad del proyecto.
  return average * 0.9 + weakestLine * 0.1;
}

function percentileFromRank(rank: number, size: number): number {
  if (size <= 1) return 1;
  return Math.max(0, Math.min(1, 1 - (rank - 1) / (size - 1)));
}

/**
 * Índice de nivel deportivo del club. Además de la valoración, penaliza las
 * divisiones inferiores y utiliza la posición relativa dentro de la liga y
 * del país para evitar que un club dominante de una liga menor se confunda
 * con un equipo débil de una liga muy competitiva.
 */
export function getClubChallengeScore(team: Team): number {
  const tier = getLeagueTier(String(team.league));
  return rawClubStrength(team) - Math.max(0, tier - 1) * 7;
}

function buildProfiles(teams: readonly Team[]): ClubProfile[] {
  const byLeague = new Map<string, Team[]>();
  const byCountry = new Map<string, Team[]>();

  for (const team of teams) {
    const leagueKey = String(team.league);
    const countryKey = LEAGUES[leagueKey]?.country ?? `__${leagueKey}`;
    byLeague.set(leagueKey, [...(byLeague.get(leagueKey) ?? []), team]);
    byCountry.set(countryKey, [...(byCountry.get(countryKey) ?? []), team]);
  }

  const leagueRanks = new Map<string, { rank: number; size: number }>();
  const countryRanks = new Map<string, { rank: number; size: number }>();
  const sortByStrength = (a: Team, b: Team) =>
    rawClubStrength(b) - rawClubStrength(a) ||
    a.name.localeCompare(b.name, "es", { sensitivity: "base", numeric: true });

  for (const [leagueId, leagueTeams] of byLeague) {
    const sorted = leagueTeams.slice().sort(sortByStrength);
    sorted.forEach((team, index) =>
      leagueRanks.set(team.id, { rank: index + 1, size: sorted.length }),
    );
  }

  for (const [country, countryTeams] of byCountry) {
    const sorted = countryTeams.slice().sort(sortByStrength);
    sorted.forEach((team, index) =>
      countryRanks.set(team.id, { rank: index + 1, size: sorted.length }),
    );
  }

  return teams.map((team) => {
    const tier = getLeagueTier(String(team.league));
    const rating = rawClubStrength(team);
    const leaguePosition = leagueRanks.get(team.id) ?? { rank: 1, size: 1 };
    const countryPosition = countryRanks.get(team.id) ?? { rank: 1, size: 1 };
    const leaguePercentile = percentileFromRank(leaguePosition.rank, leaguePosition.size);
    const countryPercentile = percentileFromRank(countryPosition.rank, countryPosition.size);
    const divisionPenalty = Math.max(0, tier - 1) * 7;
    const topDivisionCredit = tier === 1 ? 1.5 : 0;
    const domesticStandingCredit = leaguePercentile * 2.2 + countryPercentile * 1.2;

    return {
      team,
      rating,
      tier,
      leagueRank: leaguePosition.rank,
      leagueSize: leaguePosition.size,
      countryRank: countryPosition.rank,
      countrySize: countryPosition.size,
      leaguePercentile,
      countryPercentile,
      score: rating - divisionPenalty + topDivisionCredit + domesticStandingCredit,
    };
  });
}

function curatedLevel(profile: ClubProfile): ClubChallengeLevel | null {
  const keys = [normalized(profile.team.id), normalized(profile.team.name)];
  for (const key of keys) {
    const level = CURATED_LEVELS[key];
    if (level) return level;
  }
  return null;
}

function classifyRemainingClub(profile: ClubProfile): ClubChallengeLevel {
  const curated = curatedLevel(profile);
  if (curated) return curated;

  const { tier, leaguePercentile, rating } = profile;

  // Los niveles tercero y cuarto de una pirámide nacional concentran los
  // retos más duros. Los clubes mejor colocados en el tercer nivel siguen
  // siendo Difíciles; la mitad inferior pasa a Desafío máximo.
  if (tier >= 4) return "ultimate";
  if (tier === 3) return leaguePercentile > 0.5 ? "veryHard" : "ultimate";

  // En segunda división, los equipos de la mitad baja requieren una
  // reconstrucción mayor; los últimos puestos y plantillas muy débiles son
  // proyectos de desafío máximo.
  if (tier === 2) {
    if (leaguePercentile <= 0.12 && rating <= 66) return "ultimate";
    if (leaguePercentile <= 0.45) return "veryHard";
    return "hard";
  }

  // Un equipo de primera división puede ser un reto, pero no se etiqueta como
  // máximo solo por tener un OVR bajo: se exige además una posición muy baja
  // dentro de su propia competición.
  if (leaguePercentile <= 0.12 && rating <= 65) return "veryHard";
  return "hard";
}

/**
 * Categorías automáticas con criterios deportivos y estructurales:
 * - Fácil: los 15 mejores perfiles del catálogo.
 * - Intermedio: los 75 siguientes, con un ajuste editorial para Legia.
 * - El resto se clasifica por división y posición relativa en la liga.
 *
 * Cada club aparece una sola vez. La clasificación evita ordenar únicamente
 * por OVR, ya que las ligas inferiores y el peso competitivo del país cuentan.
 */
export function buildBalancedChallengePools(
  teams: readonly Team[],
): Record<ClubChallengeLevel, Team[]> {
  const uniqueTeams = Array.from(new Map(teams.map((team) => [team.id, team])).values());
  const orderedProfiles = buildProfiles(uniqueTeams).sort(
    (a, b) =>
      b.score - a.score ||
      a.team.name.localeCompare(b.team.name, "es", { sensitivity: "base", numeric: true }),
  );

  // Leicester se evalúa como proyecto de una división inferior, no como una
  // elección fácil por su media. Se retira del ranking global antes de fijar
  // los primeros 15 y los siguientes 75; después se añade a Difícil.
  const leicester = orderedProfiles.find(
    (profile) =>
      normalized(profile.team.id) === "leicestercity" ||
      normalized(profile.team.name) === "leicestercity",
  );
  const legia = orderedProfiles.find(
    (profile) =>
      normalized(profile.team.id) === "legiawarszawa" ||
      normalized(profile.team.name) === "legiawarszawa",
  );
  const editoriallyPlacedIds = new Set([leicester?.team.id, legia?.team.id].filter(Boolean));
  const topRanking = orderedProfiles.filter(
    (profile) => !editoriallyPlacedIds.has(profile.team.id),
  );

  const easyProfiles = topRanking.slice(0, 15);
  // Intermedio escala con el catálogo (con las 19 ligas nuevas hay ~900
  // clubes; un corte fijo de 75 dejaba fuera a gigantes de su país).
  const mediumCount = Math.min(140, Math.max(75, Math.round(uniqueTeams.length * 0.12)));
  let mediumProfiles = topRanking.slice(15, 15 + mediumCount);
  const selectedIds = new Set(
    [...easyProfiles, ...mediumProfiles].map((profile) => profile.team.id),
  );

  // Legia se mantiene como reto intermedio por el contexto competitivo de su
  // país, aunque el OVR absoluto de la plantilla sea inferior al de grandes
  // ligas. Se conserva el límite de 75 equipos desplazando al último perfil.
  if (legia) {
    const displaced = mediumProfiles.pop();
    mediumProfiles = [...mediumProfiles, legia];
    if (displaced) selectedIds.delete(displaced.team.id);
    selectedIds.add(legia.team.id);
  }

  const pools: Record<ClubChallengeLevel, Team[]> = {
    easy: easyProfiles.map(({ team }) => team),
    medium: mediumProfiles.map(({ team }) => team),
    hard: [],
    veryHard: [],
    ultimate: [],
  };

  for (const profile of orderedProfiles) {
    if (selectedIds.has(profile.team.id)) continue;
    const level = classifyRemainingClub(profile);
    pools[level].push(profile.team);
  }

  // Si el catálogo es pequeño, el corte se limita al número real
  // de equipos disponibles y el resto de categorías queda vacío cuando toca.
  return pools;
}
