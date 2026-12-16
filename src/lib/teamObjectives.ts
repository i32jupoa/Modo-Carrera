import {
  getAllTeams,
  getLeagueTier,
  LEAGUES,
  overall,
  type Team,
  type TeamLeagueContext,
} from "@/data/teams";

/**
 * Objetivos de directiva calculados con el contexto competitivo real del club:
 * división en la que juega y posición relativa por nivel de plantilla dentro
 * de esa misma competición. OVR no es el único criterio: la división cambia
 * de forma importante las expectativas de ascenso, consolidación y permanencia.
 */
/**
 * Ligas con descenso real en el juego (pirámides de
 * season/promotionRelegationCore: solo España, Inglaterra, Italia,
 * Alemania y Francia tienen divisiones modeladas, y la última división
 * de cada pirámide no desciende). Fase B (P1-8): antes se pedía
 * "asegurar la permanencia" también en ligas cerradas sin descenso.
 */
const LEAGUES_WITH_RELEGATION = new Set([
  "laliga",
  "premier",
  "championship",
  "leagueone",
  "seriea",
  "bundesliga",
  "bundesliga2",
  "ligue1",
  // F3: Paraguay baja por promedios y Ecuador por el hexagonal descenso.
  // México no desciende (cociente con multa y exclusión de Liguilla).
  "paraguayprimera",
  "ligaproecuador",
  "lpf",
  "ligabetplay",
  "uruguayprimera",
]);

/** Ligas de torneos cortos: el objetivo de título es por torneo (F3). */
const SHORT_TOURNAMENT_LEAGUES = new Set([
  "paraguayprimera",
  "ligabbvamx",
  "lpf",
  "ligabetplay",
  "uruguayprimera",
]);

export function leagueHasRelegation(leagueId: string): boolean {
  return LEAGUES_WITH_RELEGATION.has(String(leagueId).toLowerCase());
}

export function getRealisticTeamObjectives(team: Team, context?: TeamLeagueContext): string[] {
  const teamRating = overall(team);
  const tier = getLeagueTier(team.league);
  const leagueName = LEAGUES[String(team.league)]?.name ?? String(team.league);
  const leagueTeams = getAllTeams(context).filter((candidate) => candidate.league === team.league);
  const ranked = leagueTeams
    .map((candidate) => ({
      id: candidate.id,
      rating: candidate.id === team.id ? teamRating : overall(candidate),
    }))
    .sort((a, b) => b.rating - a.rating || a.id.localeCompare(b.id));

  const rankIndex = ranked.findIndex((candidate) => candidate.id === team.id);
  const rank = rankIndex >= 0 ? rankIndex + 1 : ranked.length + 1;
  const relativePosition = ranked.length > 1 ? (rank - 1) / (ranked.length - 1) : 0.5;
  const leagueSize = Math.max(ranked.length, 1);

  let primaryGoal: string;
  if (tier === 1) {
    if (relativePosition <= 0.1 || (teamRating >= 88 && relativePosition <= 0.22)) {
      primaryGoal =
        String(team.league) === "mls"
          ? "Pelear por la MLS Cup (y el Supporters' Shield)"
          : String(team.league) === "uruguayprimera"
            ? "Pelear por el Campeonato Uruguayo"
            : String(team.league) === "ligabetplay"
              ? "Pelear por el Apertura y la Finalización"
              : SHORT_TOURNAMENT_LEAGUES.has(String(team.league))
                ? "Pelear por el Apertura y el Clausura"
                : "Pelear por el título de liga";
    } else if (relativePosition <= 0.3) {
      primaryGoal =
        String(team.league) === "mls"
          ? "Clasificarse para los playoffs de la MLS Cup"
          : "Clasificarse para competiciones europeas o continentales";
    } else if (relativePosition <= 0.62) {
      primaryGoal = "Consolidarse en la mitad superior de la clasificación";
    } else {
      primaryGoal = ["paraguayprimera", "ligabetplay", "uruguayprimera"].includes(
        String(team.league),
      )
        ? "Asegurar la permanencia saliendo del fondo de los promedios"
        : String(team.league) === "lpf"
          ? "Asegurar la permanencia por promedios y tabla anual"
          : String(team.league) === "ligabbvamx"
            ? "Salir del fondo del cociente y evitar la multa"
            : leagueHasRelegation(team.league)
              ? `Asegurar la permanencia en ${leagueName}`
              : `Evitar los últimos puestos y consolidarse en ${leagueName}`;
    }
  } else if (tier === 2) {
    if (relativePosition <= 0.12) {
      primaryGoal = "Luchar por el ascenso directo";
    } else if (relativePosition <= 0.34) {
      primaryGoal = "Alcanzar los puestos de playoff de ascenso";
    } else if (relativePosition <= 0.55) {
      primaryGoal = "Terminar en la mitad superior y consolidar el proyecto";
    } else {
      primaryGoal = leagueHasRelegation(team.league)
        ? `Asegurar la permanencia en ${leagueName}`
        : `Consolidarse en ${leagueName} y alejarse de la zona baja`;
    }
  } else {
    if (relativePosition <= 0.15) {
      primaryGoal = "Pelear por el ascenso directo";
    } else if (relativePosition <= 0.38) {
      primaryGoal = "Clasificarse para la fase de promoción";
    } else if (relativePosition <= 0.68) {
      primaryGoal = "Consolidarse en la categoría y acercarse a la zona alta";
    } else {
      primaryGoal = leagueHasRelegation(team.league)
        ? `Asegurar la permanencia en ${leagueName}`
        : `Consolidarse en ${leagueName} y alejarse de la zona baja`;
    }
  }

  const isSurvivalProject = /permanencia/i.test(primaryGoal);
  const isPromotionProject = /ascenso|promoción/i.test(primaryGoal);
  const isHighLevelSquad = teamRating >= 78 || relativePosition <= 0.22;

  const secondGoal = isSurvivalProject
    ? "Sumar puntos ante los rivales directos y mejorar el rendimiento como local"
    : isPromotionProject
      ? "Mantener la regularidad durante toda la temporada y competir fuera de casa"
      : tier === 1 && isHighLevelSquad
        ? "Llegar al menos a las rondas decisivas de la copa nacional"
        : "Mantener una regularidad competitiva y reducir los puntos perdidos ante rivales directos";

  const thirdGoal = isHighLevelSquad
    ? "Mantener una plantilla competitiva con una renovación progresiva del once"
    : "Reforzar las posiciones con menos profundidad sin comprometer la estabilidad económica";

  // leagueSize is intentionally used to avoid an aggressive promotion target
  // when a competition has too few clubs to provide a meaningful ranking.
  if (leagueSize < 6) {
    return [
      teamRating >= 80
        ? "Competir por los puestos más altos de la competición"
        : "Consolidarse en la competición",
      "Mantener un rendimiento regular durante la temporada",
      thirdGoal,
    ];
  }

  return [primaryGoal, secondGoal, thirdGoal];
}
