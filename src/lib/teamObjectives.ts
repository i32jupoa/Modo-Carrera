import { getAllTeams, getLeagueTier, LEAGUES, overall, type Team, type TeamLeagueContext } from "@/data/teams";

/**
 * Objetivos de directiva calculados con el contexto competitivo real del club:
 * división en la que juega y posición relativa por nivel de plantilla dentro
 * de esa misma competición. OVR no es el único criterio: la división cambia
 * de forma importante las expectativas de ascenso, consolidación y permanencia.
 */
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
  const relativePosition = ranked.length > 1
    ? (rank - 1) / (ranked.length - 1)
    : 0.5;
  const leagueSize = Math.max(ranked.length, 1);

  let primaryGoal: string;
  if (tier === 1) {
    if (relativePosition <= 0.10 || (teamRating >= 88 && relativePosition <= 0.22)) {
      primaryGoal = "Pelear por el título de liga";
    } else if (relativePosition <= 0.30) {
      primaryGoal = "Clasificarse para competiciones europeas o continentales";
    } else if (relativePosition <= 0.62) {
      primaryGoal = "Consolidarse en la mitad superior de la clasificación";
    } else {
      primaryGoal = `Asegurar la permanencia en ${leagueName}`;
    }
  } else if (tier === 2) {
    if (relativePosition <= 0.12) {
      primaryGoal = "Luchar por el ascenso directo";
    } else if (relativePosition <= 0.34) {
      primaryGoal = "Alcanzar los puestos de playoff de ascenso";
    } else if (relativePosition <= 0.55) {
      primaryGoal = "Terminar en la mitad superior y consolidar el proyecto";
    } else {
      primaryGoal = `Asegurar la permanencia en ${leagueName}`;
    }
  } else {
    if (relativePosition <= 0.15) {
      primaryGoal = "Pelear por el ascenso directo";
    } else if (relativePosition <= 0.38) {
      primaryGoal = "Clasificarse para la fase de promoción";
    } else if (relativePosition <= 0.68) {
      primaryGoal = "Consolidarse en la categoría y acercarse a la zona alta";
    } else {
      primaryGoal = `Asegurar la permanencia en ${leagueName}`;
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
      teamRating >= 80 ? "Competir por los puestos más altos de la competición" : "Consolidarse en la competición",
      "Mantener un rendimiento regular durante la temporada",
      thirdGoal,
    ];
  }

  return [primaryGoal, secondGoal, thirdGoal];
}
