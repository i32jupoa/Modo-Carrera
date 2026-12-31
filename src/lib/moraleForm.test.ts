import { afterEach, describe, expect, it } from "vitest";
import type { Player } from "@/data/players";
import type { Team } from "@/data/teams";
import {
  MORALE_FORM_MAX_DELTA,
  moraleFormDelta,
  moraleFormLabel,
  nextMoraleAfterMatch,
} from "@/lib/moraleForm";
import { expectedGoals, goalScorerWeight, assistCreatorWeight } from "@/lib/simulation";
import { computePlayerRatings } from "@/lib/matchStats";

/**
 * Moral y forma con efecto real (2026-12-27).
 * Antes: efecto exactamente cero en el motor (media efectiva = media ×
 * energía). Ahora: ajuste acotado ±1,6 con neutro exacto en moral 70 /
 * forma 6,5, medido aquí con el mismo método para alta/neutra/baja.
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
type Mood = "high" | "neutral" | "low";
const MOOD: Record<Mood, { morale: number; formHistory: number[] }> = {
  high: { morale: 92, formHistory: [7.4, 7.8, 8.1, 7.6, 8.0] },
  neutral: { morale: 70, formHistory: [6.5, 6.5, 6.5, 6.5, 6.5] },
  low: { morale: 38, formHistory: [5.6, 5.2, 5.8, 5.4, 5.5] },
};

function makePlayer(id: string, position: string, rating: number, mood: Mood): Player {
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
    energy: 100,
    ...MOOD[mood],
    attributes: {
      PAC: rating - 4,
      SHO: ["DC", "ED", "EI"].includes(position) ? rating + 3 : rating - 12,
      PAS: rating - 2,
      DRI: rating - 3,
      DEF: ["DFC", "LD", "LI", "MCD"].includes(position) ? rating + 2 : rating - 18,
      PHY: rating - 5,
    },
  } as Player;
}

function makeXI(prefix: string, mood: Mood): Player[] {
  return POSITIONS.map((position, index) =>
    makePlayer(`${prefix}-${index}`, position, 78 + ((index * 7) % 9) - 4, mood),
  );
}

function makeTeam(id: string): Team {
  return {
    id,
    name: id,
    short: id,
    city: "",
    league: "laliga",
    att: 75,
    mid: 75,
    def: 75,
    stars: [],
    color: "#000000",
  } as Team;
}

describe("moral/forma: ajuste acotado y neutro exacto", () => {
  it("neutro y ausente valen exactamente cero (calibración intacta)", () => {
    expect(moraleFormDelta({ morale: 70, formHistory: [6.5, 6.5, 6.5] })).toBe(0);
    expect(moraleFormDelta({ morale: 70, formHistory: [] })).toBe(0);
    expect(moraleFormDelta({})).toBe(0);
    expect(moraleFormDelta(undefined)).toBe(0);
    expect(moraleFormDelta({ morale: Number.NaN, formHistory: [Number.NaN] })).toBe(0);
  });

  it("alta suma, baja resta y nunca pasa del tope", () => {
    const high = moraleFormDelta(MOOD.high);
    const low = moraleFormDelta(MOOD.low);
    console.log(`[moral-forma] delta alta=${high.toFixed(2)} baja=${low.toFixed(2)}`);
    expect(high).toBeGreaterThan(0.9);
    expect(low).toBeLessThan(-0.9);
    const extremeHigh = moraleFormDelta({ morale: 100, formHistory: [10, 10, 10, 10, 10] });
    const extremeLow = moraleFormDelta({ morale: 0, formHistory: [3, 3, 3, 3, 3] });
    expect(extremeHigh).toBeLessThanOrEqual(MORALE_FORM_MAX_DELTA);
    expect(extremeHigh).toBeGreaterThan(1.4);
    expect(extremeLow).toBeGreaterThanOrEqual(-MORALE_FORM_MAX_DELTA);
    expect(extremeLow).toBeLessThan(-1.4);
    expect(moraleFormLabel(MOOD.high)).toBe("En racha");
    expect(moraleFormLabel(MOOD.low)).toBe("Hundido");
    expect(moraleFormLabel(MOOD.neutral)).toBe("Normal");
  });

  it("una sola nota no dispara la forma (encogido por muestra)", () => {
    const one = moraleFormDelta({ morale: 70, formHistory: [9] });
    const five = moraleFormDelta({ morale: 70, formHistory: [9, 9, 9, 9, 9] });
    expect(one).toBeGreaterThan(0);
    expect(one).toBeLessThan(five * 0.6);
  });
});

describe("moral/forma: efecto medido en el motor", () => {
  it("xG de un once idéntico: en racha > neutro > hundido", () => {
    const home = makeTeam("home");
    const away = makeTeam("away");
    const awayXI = makeXI("away", "neutral");
    const meanXg = (mood: Mood) => {
      Math.random = seededRandom(20261227);
      const homeXI = makeXI("home", mood);
      let lh = 0;
      let la = 0;
      const matches = 2000;
      for (let i = 0; i < matches; i++) {
        const xg = expectedGoals(home, away, homeXI, awayXI);
        lh += xg.lh;
        la += xg.la;
      }
      return { lh: lh / matches, la: la / matches };
    };
    const high = meanXg("high");
    const neutral = meanXg("neutral");
    const low = meanXg("low");
    console.log(
      `[moral-forma] xG local alta=${high.lh.toFixed(3)} neutra=${neutral.lh.toFixed(3)} baja=${low.lh.toFixed(3)} | xG rival vs alta=${high.la.toFixed(3)} vs baja=${low.la.toFixed(3)}`,
    );
    expect(high.lh).toBeGreaterThan(neutral.lh + 0.05);
    expect(low.lh).toBeLessThan(neutral.lh - 0.05);
    // Y defiende mejor en racha: el rival genera menos.
    expect(high.la).toBeLessThan(low.la - 0.05);
    // Sin locura: ni el once entero en racha duplica su xG.
    expect(high.lh).toBeLessThan(neutral.lh * 1.35);
    expect(low.lh).toBeGreaterThan(neutral.lh * 0.65);
  });

  it("peso goleador/asistente del mismo jugador sube en racha y baja hundido", () => {
    const dcHigh = makePlayer("dc", "DC", 84, "high");
    const dcNeutral = makePlayer("dc", "DC", 84, "neutral");
    const dcLow = makePlayer("dc", "DC", 84, "low");
    const ratioHigh = goalScorerWeight(dcHigh) / goalScorerWeight(dcNeutral);
    const ratioLow = goalScorerWeight(dcLow) / goalScorerWeight(dcNeutral);
    console.log(
      `[moral-forma] peso goleador DC alta/neutra=${ratioHigh.toFixed(3)} baja/neutra=${ratioLow.toFixed(3)}`,
    );
    expect(ratioHigh).toBeGreaterThan(1.02);
    expect(ratioLow).toBeLessThan(0.98);
    expect(assistCreatorWeight(dcHigh)).toBeGreaterThan(assistCreatorWeight(dcLow));
  });

  it("la nota de partido refleja la confianza sin dispararse", () => {
    const meanRating = (mood: Mood) => {
      Math.random = seededRandom(777);
      const xi = makeXI("home", mood);
      const awayXI = makeXI("away", "neutral");
      let total = 0;
      const matches = 400;
      for (let i = 0; i < matches; i++) {
        const { ratings } = computePlayerRatings({
          homeXI: xi,
          awayXI,
          homeGoals: 1,
          awayGoals: 1,
          goals: [],
          cards: [],
          minutesPlayed: {},
          homeSaves: 3,
          awaySaves: 3,
        });
        total +=
          ratings.filter((r) => r.team === "home").reduce((sum, r) => sum + r.rating, 0) / 11;
      }
      return total / matches;
    };
    const high = meanRating("high");
    const neutral = meanRating("neutral");
    const low = meanRating("low");
    console.log(
      `[moral-forma] nota media alta=${high.toFixed(3)} neutra=${neutral.toFixed(3)} baja=${low.toFixed(3)}`,
    );
    expect(high).toBeGreaterThan(neutral + 0.1);
    expect(low).toBeLessThan(neutral - 0.1);
    expect(high - low).toBeLessThan(0.8);
  });
});

describe("moral/forma: dinámica sin espirales", () => {
  it("decae hacia neutro y acota el cambio por partido", () => {
    // Sin jugar, un eufórico baja hacia 70 y un hundido sube hacia 70.
    expect(nextMoraleAfterMatch(95, { minutes: 0, result: "draw" })).toBeLessThan(95);
    expect(nextMoraleAfterMatch(30, { minutes: 0, result: "draw" })).toBeGreaterThan(30);
    const best = nextMoraleAfterMatch(70, {
      minutes: 90,
      rating: 10,
      goals: 3,
      assists: 3,
      result: "win",
    });
    const worst = nextMoraleAfterMatch(70, {
      minutes: 90,
      rating: 3,
      result: "loss",
      injured: true,
    });
    expect(best - 70).toBeLessThanOrEqual(8);
    expect(70 - worst).toBeLessThanOrEqual(8);
    expect(best).toBeGreaterThan(70);
    expect(worst).toBeLessThan(70);
  });

  it("una temporada simulada no satura a todo el mundo", () => {
    const rand = seededRandom(4242);
    const players = Array.from({ length: 300 }, () => 70);
    for (let matchday = 0; matchday < 38; matchday++) {
      for (let i = 0; i < players.length; i++) {
        const roll = rand();
        const result = roll < 0.4 ? "win" : roll < 0.65 ? "draw" : "loss";
        const rating = 5.2 + rand() * 3.4;
        players[i] = nextMoraleAfterMatch(players[i], {
          minutes: rand() < 0.75 ? 90 : 0,
          rating,
          goals: rand() < 0.18 ? 1 : 0,
          assists: rand() < 0.14 ? 1 : 0,
          result,
        });
      }
    }
    const sorted = [...players].sort((a, b) => a - b);
    const mean = players.reduce((sum, value) => sum + value, 0) / players.length;
    const p10 = sorted[Math.floor(sorted.length * 0.1)];
    const p90 = sorted[Math.floor(sorted.length * 0.9)];
    console.log(
      `[moral-forma] moral tras 38 jornadas: media=${mean.toFixed(1)} p10=${p10} p90=${p90} min=${sorted[0]} max=${sorted[sorted.length - 1]}`,
    );
    expect(mean).toBeGreaterThan(62);
    expect(mean).toBeLessThan(82);
    expect(p90 - p10).toBeGreaterThan(8); // hay dispersión real
    expect(sorted[sorted.length - 1]).toBeLessThanOrEqual(100);
    expect(sorted[0]).toBeGreaterThanOrEqual(0);
  });
});
