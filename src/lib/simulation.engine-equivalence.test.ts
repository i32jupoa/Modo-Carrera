import { afterEach, describe, expect, it } from "vitest";
import type { Team } from "@/data/teams";
import type { Player } from "@/data/players";
import { simulateMatch, simulateMatchFast } from "@/lib/simulation";
import { LEAGUE_MATCH_PROFILES } from "@/lib/leagueMatchProfiles";

/**
 * Equivalencia estadística motor rápido = motor detallado (fase C, C3).
 *
 * Antes divergían: detallado 3,19 goles/p con 12,9 % de penaltis frente a
 * rápido 2,96 con 0 % de penaltis/autogoles y 88 % de asistencias. Ahora
 * ambos comparten expectedGoals (perfil de liga), sampleScoreline
 * (Dixon-Coles), clasificación de gol, tarjetas y highlights; este test
 * impide que vuelvan a separarse en silencio.
 *
 * 600 vs 600 partidos con la misma semilla inicial por motor. Las
 * tolerancias son ~3σ del ruido de muestreo a ese tamaño (la diferencia
 * sistemática esperada es ~0; con 1.500v1.500 se midió Δgoles/p = 0,06).
 */

const originalRandom = Math.random;
afterEach(() => {
  Math.random = originalRandom;
});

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

const POSITIONS = ["GK", "LD", "DFC", "DFC", "LI", "MCD", "MC", "MCO", "ED", "DC", "EI"];
const BENCH_POSITIONS = ["GK", "DFC", "LD", "MC", "MCO", "ED", "DC"];

function makePlayer(id: string, position: string, rating: number): Player {
  return {
    id,
    name: id,
    positions: [position] as Player["positions"],
    rating,
    potential: rating,
    age: 26,
    teamId: "test",
    marketValue: 1,
    isReal: false,
    goals: 0,
    assists: 0,
    appearances: 0,
    injuredUntil: 0,
    morale: 70,
    formHistory: [],
    energy: 100,
    attributes: {
      PAC: rating - 4,
      SHO: position === "DC" || position === "ED" || position === "EI" ? rating + 3 : rating - 12,
      PAS: rating - 2,
      DRI: rating - 3,
      DEF: ["DFC", "LD", "LI", "MCD"].includes(position) ? rating + 2 : rating - 18,
      PHY: rating - 5,
    },
  } as Player;
}

function makeSquad(prefix: string, baseRating: number): { xi: Player[]; bench: Player[] } {
  const xi = POSITIONS.map((position, index) =>
    makePlayer(`${prefix}-xi-${index}`, position, baseRating + ((index * 7) % 9) - 4),
  );
  const bench = BENCH_POSITIONS.map((position, index) =>
    makePlayer(`${prefix}-bench-${index}`, position, baseRating - 5 + (index % 4)),
  );
  return { xi, bench };
}

function makeTeam(id: string, league: string): Team {
  return {
    id,
    name: id,
    short: id,
    city: "",
    league,
    att: 75,
    mid: 75,
    def: 75,
    stars: [],
    color: "#000000",
  };
}

type EngineStats = {
  goalsPerMatch: number;
  drawPct: number;
  yellowPerMatch: number;
  redPerMatch: number;
  penaltyPct: number;
  ownGoalPct: number;
  assistPct: number;
};

function runEngine(
  fn: typeof simulateMatchFast,
  matches: number,
): EngineStats {
  Math.random = seededRandom(20261215);
  // Cuatro emparejamientos con brechas distintas, rotando localía.
  const pairings = [
    { home: makeTeam("h1", "laliga"), away: makeTeam("a1", "laliga"), homeBase: 84, awayBase: 76 },
    { home: makeTeam("h2", "laliga"), away: makeTeam("a2", "laliga"), homeBase: 78, awayBase: 78 },
    { home: makeTeam("h3", "laliga"), away: makeTeam("a3", "laliga"), homeBase: 74, awayBase: 82 },
    { home: makeTeam("h4", "laliga"), away: makeTeam("a4", "laliga"), homeBase: 80, awayBase: 72 },
  ].map((pairing) => ({
    ...pairing,
    homeSquad: makeSquad(pairing.home.id, pairing.homeBase),
    awaySquad: makeSquad(pairing.away.id, pairing.awayBase),
  }));

  let goals = 0;
  let draws = 0;
  let yellows = 0;
  let reds = 0;
  let penalties = 0;
  let ownGoals = 0;
  let assists = 0;
  for (let i = 0; i < matches; i++) {
    const pairing = pairings[i % pairings.length];
    const result = fn(pairing.home, pairing.away, pairing.homeSquad.xi, pairing.awaySquad.xi, {
      homeBench: pairing.homeSquad.bench,
      awayBench: pairing.awaySquad.bench,
    });
    goals += result.homeGoals + result.awayGoals;
    if (result.homeGoals === result.awayGoals) draws++;
    for (const card of result.cards) {
      if (card.cardType === "red") reds++;
      else yellows++;
    }
    for (const event of result.events) {
      if (event.type === "penalty_goal") penalties++;
      if (event.type === "own_goal") ownGoals++;
      if (event.assistId) assists++;
    }
  }
  return {
    goalsPerMatch: goals / matches,
    drawPct: (100 * draws) / matches,
    yellowPerMatch: yellows / matches,
    redPerMatch: reds / matches,
    penaltyPct: (100 * penalties) / goals,
    ownGoalPct: (100 * ownGoals) / goals,
    assistPct: (100 * assists) / goals,
  };
}

describe("equivalencia motor rápido vs detallado (600 vs 600)", () => {
  it("produce la misma distribución de goles, penaltis, asistencias y tarjetas", () => {
    const fast = runEngine(simulateMatchFast, 600);
    const detailed = runEngine(simulateMatch, 600);

    // Bandas absolutas de fútbol real en ambos motores.
    for (const stats of [fast, detailed]) {
      expect(stats.goalsPerMatch).toBeGreaterThan(2.2);
      expect(stats.goalsPerMatch).toBeLessThan(3.2);
      expect(stats.penaltyPct).toBeGreaterThan(5);
      expect(stats.penaltyPct).toBeLessThan(16);
      expect(stats.ownGoalPct).toBeGreaterThan(0.5);
      expect(stats.ownGoalPct).toBeLessThan(7);
      expect(stats.assistPct).toBeGreaterThan(58);
      expect(stats.assistPct).toBeLessThan(80);
      expect(stats.yellowPerMatch).toBeGreaterThan(3.0);
      expect(stats.yellowPerMatch).toBeLessThan(4.8);
      expect(stats.redPerMatch).toBeGreaterThan(0.05);
      expect(stats.redPerMatch).toBeLessThan(0.3);
    }

    // Diferencias entre motores dentro del ruido de 600 partidos.
    expect(Math.abs(fast.goalsPerMatch - detailed.goalsPerMatch)).toBeLessThan(0.28);
    expect(Math.abs(fast.drawPct - detailed.drawPct)).toBeLessThan(7);
    expect(Math.abs(fast.penaltyPct - detailed.penaltyPct)).toBeLessThan(4);
    expect(Math.abs(fast.ownGoalPct - detailed.ownGoalPct)).toBeLessThan(3);
    expect(Math.abs(fast.assistPct - detailed.assistPct)).toBeLessThan(6);
    expect(Math.abs(fast.yellowPerMatch - detailed.yellowPerMatch)).toBeLessThan(0.4);
    expect(Math.abs(fast.redPerMatch - detailed.redPerMatch)).toBeLessThan(0.09);
  }, 120_000);

  it("cada una de las 47 ligas tiene perfil con valores en banda", () => {
    const profiles = Object.entries(LEAGUE_MATCH_PROFILES);
    expect(profiles.length).toBe(47);
    for (const [leagueId, profile] of profiles) {
      expect(profile.goalsPerMatch, leagueId).toBeGreaterThanOrEqual(2.35);
      expect(profile.goalsPerMatch, leagueId).toBeLessThanOrEqual(3.15);
      expect(profile.parity, leagueId).toBeGreaterThanOrEqual(0.8);
      expect(profile.parity, leagueId).toBeLessThanOrEqual(1.25);
      expect(profile.homeAdvantage, leagueId).toBeGreaterThanOrEqual(1.9);
      expect(profile.homeAdvantage, leagueId).toBeLessThanOrEqual(2.6);
      expect(profile.drawRho, leagueId).toBeLessThanOrEqual(-0.02);
      expect(profile.drawRho, leagueId).toBeGreaterThanOrEqual(-0.12);
      expect(profile.yellowMultiplier, leagueId).toBeGreaterThanOrEqual(0.85);
      expect(profile.yellowMultiplier, leagueId).toBeLessThanOrEqual(1.4);
      expect(profile.scorerConcentration, leagueId).toBeGreaterThanOrEqual(0.75);
      expect(profile.scorerConcentration, leagueId).toBeLessThanOrEqual(1);
    }
    // Ligas cerradas vs abiertas diferenciadas.
    expect(LEAGUE_MATCH_PROFILES.lpf.goalsPerMatch).toBeLessThan(2.6);
    expect(LEAGUE_MATCH_PROFILES.bundesliga.goalsPerMatch).toBeGreaterThan(3.0);
    expect(LEAGUE_MATCH_PROFILES.brasileirao.scorerConcentration).toBeLessThan(1);
  });
});
