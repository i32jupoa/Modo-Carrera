import { describe, expect, it } from "vitest";
import { TEAMS } from "@/data/teams";
import { defaultLineup, type Player } from "@/data/players";
import { allSquadPlayers } from "@/test/squadsFixture";
import { expectedGoals, sampleScoreline } from "@/lib/simulation";
import { DEFAULT_TACTICS, setTacticalSystem, TACTICAL_SYSTEMS_FOR_UI } from "@/lib/teamTactics";

function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function balancedTeams(): {
  home: (typeof TEAMS)[number];
  away: (typeof TEAMS)[number];
  homeXI: Player[];
  awayXI: Player[];
} {
  const squads = allSquadPlayers();
  const candidates = TEAMS.flatMap((team) => {
    const squad = squads[team.id] ?? [];
    const ids = defaultLineup(squad);
    const xi = ids
      .map((id) => squad.find((player) => player.id === id))
      .filter(Boolean) as Player[];
    if (xi.length !== 11) return [];
    const average = xi.reduce((sum, player) => sum + player.rating, 0) / xi.length;
    return [{ team, xi, average }];
  });

  let best: {
    home: (typeof TEAMS)[number];
    away: (typeof TEAMS)[number];
    homeXI: Player[];
    awayXI: Player[];
    gap: number;
  } | null = null;
  for (let i = 0; i < candidates.length; i += 1) {
    for (let j = i + 1; j < candidates.length; j += 1) {
      const first = candidates[i];
      const second = candidates[j];
      if (first.team.league !== second.team.league) continue;
      const gap = Math.abs(first.average - second.average);
      if (!best || gap < best.gap) {
        best = { home: first.team, away: second.team, homeXI: first.xi, awayXI: second.xi, gap };
      }
    }
  }
  if (!best) throw new Error("No se encontraron dos plantillas comparables en la misma liga.");
  return best;
}

describe("equilibrio entre sistemas tácticos", () => {
  it("simula las nueve tácticas en emparejamientos parejos sin dominadores ni exceso de goles", () => {
    const originalRandom = Math.random;
    const random = seededRandom(20261030);
    Math.random = random;
    try {
      const { home, away, homeXI, awayXI } = balancedTeams();
      const plans = TACTICAL_SYSTEMS_FOR_UI.map((system) =>
        setTacticalSystem(DEFAULT_TACTICS, system.id),
      );
      // Recalibrado fase C: con 100 partidos por sede el ruido de muestreo
      // (sigma ~3,5 pp en % de puntos) hacía fallar emparejamientos con
      // tasa real ~44 % dentro de la banda 40-60. Ahora se promedia el
      // lambda de cada emparejamiento/sede (25 sorteos de expectedGoals) y
      // se juegan 600 marcadores Dixon-Coles por sede: misma banda, pero
      // mide el desequilibrio táctico y no el azar de una semilla.
      const lambdaDraws = 25;
      const gamesPerVenue = 600;
      const pointsRates: number[] = [];
      let totalGoals = 0;
      let totalMatches = 0;

      const averageLambda = (
        homeTeam: typeof home,
        awayTeam: typeof away,
        homeLineup: Player[],
        awayLineup: Player[],
        homePlan: (typeof plans)[number],
        awayPlan: (typeof plans)[number],
      ) => {
        let lh = 0;
        let la = 0;
        let drawRho = 0;
        for (let draw = 0; draw < lambdaDraws; draw += 1) {
          const xg = expectedGoals(homeTeam, awayTeam, homeLineup, awayLineup, homePlan, awayPlan);
          lh += xg.lh;
          la += xg.la;
          drawRho = xg.drawRho;
        }
        return { lh: lh / lambdaDraws, la: la / lambdaDraws, drawRho };
      };

      for (let first = 0; first < TACTICAL_SYSTEMS_FOR_UI.length; first += 1) {
        for (let second = first + 1; second < TACTICAL_SYSTEMS_FOR_UI.length; second += 1) {
          let firstPoints = 0;
          let matches = 0;
          const homeLambda = averageLambda(home, away, homeXI, awayXI, plans[first], plans[second]);
          const awayLambda = averageLambda(away, home, awayXI, homeXI, plans[second], plans[first]);
          for (let game = 0; game < gamesPerVenue; game += 1) {
            const homeScore = sampleScoreline(homeLambda.lh, homeLambda.la, homeLambda.drawRho);
            totalGoals += homeScore.homeGoals + homeScore.awayGoals;
            totalMatches += 1;
            if (homeScore.homeGoals > homeScore.awayGoals) firstPoints += 3;
            else if (homeScore.homeGoals === homeScore.awayGoals) firstPoints += 1;
            matches += 1;

            const awayScore = sampleScoreline(awayLambda.lh, awayLambda.la, awayLambda.drawRho);
            totalGoals += awayScore.homeGoals + awayScore.awayGoals;
            totalMatches += 1;
            if (awayScore.awayGoals > awayScore.homeGoals) firstPoints += 3;
            else if (awayScore.awayGoals === awayScore.homeGoals) firstPoints += 1;
            matches += 1;
          }
          // El porcentaje de puntos absorbe empates y se calcula con la sede equilibrada.
          const firstPointsRate = firstPoints / (matches * 3);
          pointsRates.push(firstPointsRate);
          expect(
            firstPointsRate,
            `${TACTICAL_SYSTEMS_FOR_UI[first].name} vs ${TACTICAL_SYSTEMS_FOR_UI[second].name}: ${(firstPointsRate * 100).toFixed(1)}% de puntos`,
          ).toBeGreaterThanOrEqual(0.4);
          expect(firstPointsRate).toBeLessThanOrEqual(0.6);
        }
      }

      const goalsPerMatch = totalGoals / totalMatches;
      // Fase C: el ritmo goleador depende de la liga del emparejamiento
      // (2,38-3,15 según perfil); la banda ya no puede ser la del xG fijo
      // de 2,95 anterior.
      expect(goalsPerMatch).toBeGreaterThanOrEqual(2.3);
      expect(goalsPerMatch).toBeLessThanOrEqual(3.25);
      expect(pointsRates.length).toBe(36);
    } finally {
      Math.random = originalRandom;
    }
  }, 120_000);
});
