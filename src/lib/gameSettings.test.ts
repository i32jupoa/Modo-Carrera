import { afterEach, describe, expect, it } from "vitest";
import type { Team } from "@/data/teams";
import type { Player } from "@/data/players";
import { expectedGoals } from "./simulation";
import { getMarketIndex } from "./transfers/PlayerIndex";
import { valuePlayer } from "./transfers/MarketValuation";
import {
  DEFAULT_SETTINGS,
  activeMarketPriceMultiplierFor,
  activeSimStrengthDeltaFor,
  clearActiveGameSettings,
  marketDifficultyPriceMultiplier,
  matchSpeedFromSettings,
  normalizeSettings,
  setActiveGameSettings,
  simDifficultyStrengthDelta,
  type GameSettings,
} from "./gameSettings";

/**
 * FASE J (P1-5): ajustes por partida con efecto real medible.
 * No solo el modelo: el delta entra en expectedGoals y el multiplicador
 * en valuePlayer cuando compra el usuario; el fondo IA-vs-IA no cambia.
 */

const originalRandom = Math.random;
afterEach(() => {
  Math.random = originalRandom;
  clearActiveGameSettings();
});

function settings(overrides: Partial<GameSettings> = {}): GameSettings {
  return { ...DEFAULT_SETTINGS, ...overrides };
}

describe("modelo de ajustes", () => {
  it("normalizeSettings completa saves antiguos y descarta valores inválidos", () => {
    expect(normalizeSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(normalizeSettings("basura")).toEqual(DEFAULT_SETTINGS);
    expect(
      normalizeSettings({
        managerName: "  Álvaro  ",
        simDifficulty: "leyenda",
        marketDifficulty: "imposible",
        matchSpeed: 3,
        textSize: "grande",
        tutorialDone: true,
      }),
    ).toEqual({
      managerName: "Álvaro",
      simDifficulty: "leyenda",
      marketDifficulty: "normal",
      matchSpeed: 1,
      textSize: "grande",
      tutorialDone: true,
    });
    expect(normalizeSettings({ matchSpeed: 4 }).matchSpeed).toBe(4);
    expect(normalizeSettings({ managerName: "x".repeat(80) }).managerName).toHaveLength(40);
  });

  it("delta de simulación: 0 en normal, negativo en fácil, positivo en difícil/leyenda", () => {
    expect(simDifficultyStrengthDelta(settings())).toBe(0);
    expect(simDifficultyStrengthDelta(settings({ simDifficulty: "facil" }))).toBeLessThan(0);
    expect(simDifficultyStrengthDelta(settings({ simDifficulty: "dificil" }))).toBeGreaterThan(0);
    expect(simDifficultyStrengthDelta(settings({ simDifficulty: "leyenda" }))).toBeGreaterThan(
      simDifficultyStrengthDelta(settings({ simDifficulty: "dificil" })),
    );
  });

  it("multiplicador de mercado: 1 en normal, abarata en fácil y encarece en difícil", () => {
    expect(marketDifficultyPriceMultiplier(settings())).toBe(1);
    expect(marketDifficultyPriceMultiplier(settings({ marketDifficulty: "facil" }))).toBeLessThan(
      1,
    );
    expect(
      marketDifficultyPriceMultiplier(settings({ marketDifficulty: "dificil" })),
    ).toBeGreaterThan(1);
  });

  it("matchSpeed se lee de los ajustes (velocidad inicial en match.tsx)", () => {
    expect(matchSpeedFromSettings(undefined)).toBe(1);
    expect(matchSpeedFromSettings({ matchSpeed: 2 })).toBe(2);
    expect(matchSpeedFromSettings({ matchSpeed: 4 })).toBe(4);
    expect(matchSpeedFromSettings({ matchSpeed: 8 })).toBe(1);
  });

  it("el registro activo solo afecta al rival/comprador del usuario", () => {
    setActiveGameSettings(
      settings({ simDifficulty: "leyenda", marketDifficulty: "dificil" }),
      "rma",
    );
    expect(activeSimStrengthDeltaFor("fcb")).toBeGreaterThan(0);
    expect(activeSimStrengthDeltaFor("rma")).toBe(0);
    expect(activeMarketPriceMultiplierFor("rma")).toBeGreaterThan(1);
    expect(activeMarketPriceMultiplierFor("fcb")).toBe(1);
    clearActiveGameSettings();
    expect(activeSimStrengthDeltaFor("fcb")).toBe(0);
    expect(activeMarketPriceMultiplierFor("rma")).toBe(1);
  });
});

// --- Efecto en el motor de partido ----------------------------------------

const POSITIONS = ["GK", "LD", "DFC", "DFC", "LI", "MCD", "MC", "MCO", "ED", "DC", "EI"];

function makeXI(teamId: string, rating: number): Player[] {
  return POSITIONS.map(
    (position, index) =>
      ({
        id: `${teamId}-${index}`,
        name: `${teamId} ${index}`,
        positions: [position],
        rating,
        potential: rating,
        age: 26,
        teamId,
        marketValue: 1,
        isReal: true,
        goals: 0,
        assists: 0,
        appearances: 0,
        injuredUntil: 0,
        morale: 70,
        formHistory: [],
        energy: 100,
        attributes: {
          PAC: rating,
          SHO: rating,
          PAS: rating,
          DRI: rating,
          DEF: rating,
          PHY: rating,
        },
      }) as unknown as Player,
  );
}

function makeTeam(id: string): Team {
  return {
    id,
    name: id,
    short: id,
    city: "",
    league: "laliga",
    att: 78,
    mid: 78,
    def: 78,
    stars: [],
    color: "#000000",
  } as Team;
}

describe("efecto de la dificultad de simulación en expectedGoals", () => {
  it("en leyenda el rival del usuario genera más xG y el usuario menos; en fácil al revés", () => {
    Math.random = () => 0.5; // ruido determinista
    const user = makeTeam("rma");
    const rival = makeTeam("fcb");
    const userXI = makeXI("rma", 80);
    const rivalXI = makeXI("fcb", 80);

    setActiveGameSettings(settings(), "rma");
    const normal = expectedGoals(user, rival, userXI, rivalXI);

    setActiveGameSettings(settings({ simDifficulty: "leyenda" }), "rma");
    const leyenda = expectedGoals(user, rival, userXI, rivalXI);
    expect(leyenda.la).toBeGreaterThan(normal.la + 0.1);
    expect(leyenda.lh).toBeLessThan(normal.lh - 0.1);

    setActiveGameSettings(settings({ simDifficulty: "facil" }), "rma");
    const facil = expectedGoals(user, rival, userXI, rivalXI);
    expect(facil.la).toBeLessThan(normal.la - 0.05);
    expect(facil.lh).toBeGreaterThan(normal.lh + 0.05);

    // Como visitante también: el delta sigue al rival, no al local.
    setActiveGameSettings(settings({ simDifficulty: "leyenda" }), "rma");
    const awayNormal = (() => {
      setActiveGameSettings(settings(), "rma");
      return expectedGoals(rival, user, rivalXI, userXI);
    })();
    setActiveGameSettings(settings({ simDifficulty: "leyenda" }), "rma");
    const awayLeyenda = expectedGoals(rival, user, rivalXI, userXI);
    expect(awayLeyenda.lh).toBeGreaterThan(awayNormal.lh + 0.1);
    expect(awayLeyenda.la).toBeLessThan(awayNormal.la - 0.1);
  });

  it("el fondo IA-vs-IA no cambia aunque la dificultad sea leyenda", () => {
    Math.random = () => 0.5;
    const home = makeTeam("sev");
    const away = makeTeam("bet");
    const homeXI = makeXI("sev", 78);
    const awayXI = makeXI("bet", 76);

    setActiveGameSettings(settings(), "rma");
    const normal = expectedGoals(home, away, homeXI, awayXI);
    setActiveGameSettings(settings({ simDifficulty: "leyenda" }), "rma");
    const leyenda = expectedGoals(home, away, homeXI, awayXI);
    // Solo difiere el ruido por partido del motor (<0,01 xG), no la dificultad.
    expect(Math.abs(leyenda.lh - normal.lh)).toBeLessThan(0.01);
    expect(Math.abs(leyenda.la - normal.la)).toBeLessThan(0.01);
  });
});

// --- Efecto en el mercado ---------------------------------------------------

describe("efecto de la dificultad de mercado en valuePlayer", () => {
  it("comprando el usuario: difícil encarece ~20 % y fácil abarata ~15 %", () => {
    const player = [...getMarketIndex().byId.values()].find((p) =>
      p.name.toLowerCase().includes("diogo costa"),
    );
    expect(player).toBeTruthy();
    if (!player) return;
    const options = { cacheKey: "2026-07-01", buyerClubId: "rma" };

    setActiveGameSettings(settings(), "rma");
    const normal = valuePlayer(player.id, options);

    setActiveGameSettings(settings({ marketDifficulty: "dificil" }), "rma");
    const dificil = valuePlayer(player.id, options);
    expect(dificil.expectedPrice).toBeGreaterThan(normal.expectedPrice * 1.15);
    expect(dificil.listPrice).toBeGreaterThan(normal.listPrice * 1.15);
    expect(dificil.minimumPrice).toBeGreaterThan(normal.minimumPrice * 1.15);

    setActiveGameSettings(settings({ marketDifficulty: "facil" }), "rma");
    const facil = valuePlayer(player.id, options);
    expect(facil.expectedPrice).toBeLessThan(normal.expectedPrice * 0.9);
    expect(facil.listPrice).toBeLessThan(normal.listPrice * 0.9);
  });

  it("un comprador IA paga lo mismo aunque el mercado del usuario sea difícil", () => {
    const player = [...getMarketIndex().byId.values()].find((p) =>
      p.name.toLowerCase().includes("diogo costa"),
    );
    expect(player).toBeTruthy();
    if (!player) return;
    const options = { cacheKey: "2026-07-01", buyerClubId: "mun" };

    setActiveGameSettings(settings(), "rma");
    const normal = valuePlayer(player.id, options);
    setActiveGameSettings(settings({ marketDifficulty: "dificil" }), "rma");
    const dificil = valuePlayer(player.id, options);
    expect(dificil.expectedPrice).toBe(normal.expectedPrice);
    expect(dificil.listPrice).toBe(normal.listPrice);
  });
});
