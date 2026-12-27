import { describe, expect, it } from "vitest";
import {
  MATCH_PLAY_CAPS,
  generateMatchPlay,
  goalConversionForPlay,
  matchPlayProbabilities,
  simulatePlayMinutes,
  type PlayOrderCategory,
} from "@/lib/matchPlayEngine";
import {
  INTERACTIVE_PROBABILITY_CAPS,
  choicesFor,
  interactiveProbability,
  resolveInteractiveMoment,
  type InteractiveMomentKind,
} from "@/lib/interactiveMoment";
import { MATCH_DIRECTOR_CAPS } from "@/lib/matchDirector";

/** RNG determinista para simulaciones grandes reproducibles. */
function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const NEUTRAL = { scoreDiff: 0, momentum: 50, avgEnergy: 75 };

describe("generateMatchPlay", () => {
  it("es determinista con el rng inyectado", () => {
    const context = { minute: 63, order: "attack" as PlayOrderCategory, ...NEUTRAL };
    const first = generateMatchPlay({ ...context, rng: mulberry32(42) });
    const second = generateMatchPlay({ ...context, rng: mulberry32(42) });
    expect(second).toEqual(first);

    const simA = simulatePlayMinutes({ minutes: 9000, order: "press", seed: 7 });
    const simB = simulatePlayMinutes({ minutes: 9000, order: "press", seed: 7 });
    expect(simB).toEqual(simA);

    const moment = {
      kind: "ocasion-propia" as InteractiveMomentKind,
      choice: "picarla" as const,
      playerRating: 85,
      keeperRating: 80,
    };
    expect(resolveInteractiveMoment({ ...moment, rng: mulberry32(9) })).toEqual(
      resolveInteractiveMoment({ ...moment, rng: mulberry32(9) }),
    );
  });

  it("mantiene balón, peligro y texto en rango, sin flechas", () => {
    const rng = mulberry32(123);
    const orders: PlayOrderCategory[] = ["attack", "press", "defense", "calm", "neutral"];
    for (let i = 0; i < 5000; i += 1) {
      const play = generateMatchPlay({
        minute: (i % 90) + 1,
        order: orders[i % orders.length],
        scoreDiff: (i % 5) - 2,
        momentum: i % 101,
        avgEnergy: 30 + (i % 71),
        rng,
      });
      expect(play.ballX).toBeGreaterThanOrEqual(0);
      expect(play.ballX).toBeLessThanOrEqual(100);
      expect(play.ballY).toBeGreaterThanOrEqual(0);
      expect(play.ballY).toBeLessThanOrEqual(100);
      expect(play.danger).toBeGreaterThanOrEqual(0);
      expect(play.danger).toBeLessThanOrEqual(1);
      expect(play.text.length).toBeGreaterThan(0);
      expect(play.text).not.toMatch(/[↑↓→←]/);
      if (play.kind === "contra") expect(play.side).toBe("opponent");
      if (play.kind === "ocasion" && play.side === "own") expect(play.ballX).toBeGreaterThan(75);
      if (play.kind === "ocasion" && play.side === "opponent") expect(play.ballX).toBeLessThan(25);
    }
  });

  it("probabilidades acotadas por minuto en cualquier contexto", () => {
    const orders: PlayOrderCategory[] = ["attack", "press", "defense", "calm", "neutral"];
    for (const order of orders) {
      for (const minute of [1, 30, 70, 90, 120]) {
        for (const scoreDiff of [-4, -1, 0, 1, 4]) {
          const probs = matchPlayProbabilities({
            minute,
            order,
            scoreDiff,
            momentum: scoreDiff < 0 ? 100 : 0,
            avgEnergy: scoreDiff < 0 ? 100 : 20,
          });
          expect(probs.ownChance).toBeLessThanOrEqual(MATCH_PLAY_CAPS.maxOwnChancePerMinute);
          expect(probs.opponentChance).toBeLessThanOrEqual(
            MATCH_PLAY_CAPS.maxOpponentChancePerMinute,
          );
          expect(probs.counterChance).toBeLessThanOrEqual(MATCH_PLAY_CAPS.maxCounterChancePerMinute);
          expect(probs.ownChance + probs.opponentChance + probs.counterChance).toBeLessThanOrEqual(
            MATCH_PLAY_CAPS.maxDangerousPerMinute + 1e-9,
          );
          expect(probs.ownChance).toBeGreaterThan(0);
        }
      }
    }
  });

  it("el rival reacciona: atacar ganando tarde sube la contra y perder sube tu ocasión", () => {
    const late = { minute: 80, momentum: 50, avgEnergy: 75 };
    const attackDrawing = matchPlayProbabilities({ ...late, order: "attack", scoreDiff: 0 });
    const attackWinning = matchPlayProbabilities({ ...late, order: "attack", scoreDiff: 1 });
    expect(attackWinning.counterChance).toBeGreaterThan(attackDrawing.counterChance);

    const losing = matchPlayProbabilities({ ...late, order: "attack", scoreDiff: -1 });
    expect(losing.ownChance).toBeGreaterThan(attackDrawing.ownChance);

    const defendingWinning = matchPlayProbabilities({ ...late, order: "defense", scoreDiff: 1 });
    expect(defendingWinning.counterChance).toBeLessThan(attackWinning.counterChance);
  });

  it("conversión de ocasión clara siempre en la banda del director (0,14-0,44)", () => {
    for (const kind of ["ocasion", "contra"] as const) {
      for (const danger of [0, 0.25, 0.5, 0.75, 1]) {
        const conversion = goalConversionForPlay({ kind, danger });
        expect(conversion).toBeGreaterThanOrEqual(MATCH_DIRECTOR_CAPS.minGoalConversion);
        expect(conversion).toBeLessThanOrEqual(MATCH_DIRECTOR_CAPS.maxGoalConversion);
      }
    }
    expect(goalConversionForPlay({ kind: "posesion", danger: 1 })).toBe(0);
  });
});

describe("simulatePlayMinutes (400 partidos de 90' por orden)", () => {
  const MINUTES = 400 * 90;
  const attack = simulatePlayMinutes({ minutes: MINUTES, order: "attack", seed: 20261227 });
  const defense = simulatePlayMinutes({ minutes: MINUTES, order: "defense", seed: 20261227 });
  const neutral = simulatePlayMinutes({ minutes: MINUTES, order: "neutral", seed: 20261227 });

  it("atacar genera más ocasiones propias Y más contras que defender", () => {
    expect(attack.ownChances).toBeGreaterThan(defense.ownChances * 1.5);
    expect(attack.counters).toBeGreaterThan(defense.counters * 2);
    expect(neutral.ownChances).toBeGreaterThan(defense.ownChances);
    expect(neutral.ownChances).toBeLessThan(attack.ownChances);
    expect(neutral.counters).toBeGreaterThan(defense.counters);
    expect(neutral.counters).toBeLessThan(attack.counters);
  });

  it("goles estimados por equipo y partido en rango realista (0,5-4,5)", () => {
    for (const sim of [attack, defense, neutral]) {
      expect(sim.ownGoalsPer90).toBeGreaterThanOrEqual(0.5);
      expect(sim.ownGoalsPer90).toBeLessThanOrEqual(4.5);
      expect(sim.opponentGoalsPer90).toBeGreaterThanOrEqual(0.5);
      expect(sim.opponentGoalsPer90).toBeLessThanOrEqual(4.5);
    }
    // Cordura fina: en neutro, un equipo normal marca en torno a 1-1,6.
    expect(neutral.ownGoalsPer90).toBeGreaterThan(0.9);
    expect(neutral.ownGoalsPer90).toBeLessThan(1.7);
    expect(attack.ownGoalsPer90).toBeGreaterThan(defense.ownGoalsPer90);
    expect(attack.opponentGoalsPer90).toBeGreaterThan(defense.opponentGoalsPer90);
  });
});

describe("interactiveMoment", () => {
  const KINDS: InteractiveMomentKind[] = [
    "ocasion-propia",
    "parada-rival",
    "falta-propia",
    "falta-rival",
  ];

  it("cada momento ofrece elecciones con texto corto en español, sin flechas", () => {
    for (const kind of KINDS) {
      const choices = choicesFor(kind);
      expect(choices.length).toBeGreaterThanOrEqual(2);
      for (const choice of choices) {
        expect(choice.label.length).toBeGreaterThan(0);
        expect(choice.detail.length).toBeGreaterThan(0);
        expect(`${choice.label} ${choice.detail}`).not.toMatch(/[↑↓→←]/);
      }
    }
    expect(choicesFor("ocasion-propia").map((c) => c.id)).toEqual([
      "palo-corto",
      "palo-largo",
      "picarla",
      "pase",
    ]);
    expect(choicesFor("falta-propia").map((c) => c.id)).toEqual(["palo", "centro-falta"]);
  });

  it("probabilidad siempre acotada 0,12-0,65 en 10000 resoluciones", () => {
    const rng = mulberry32(555);
    for (let i = 0; i < 10000; i += 1) {
      const kind = KINDS[i % KINDS.length];
      const choices = choicesFor(kind);
      const result = resolveInteractiveMoment({
        kind,
        choice: choices[i % choices.length].id,
        // Medias extremas en ambos sentidos: ni así se sale de la banda.
        playerRating: i % 2 === 0 ? 99 : 40,
        keeperRating: i % 2 === 0 ? 40 : 99,
        rng,
      });
      expect(result.probability).toBeGreaterThanOrEqual(INTERACTIVE_PROBABILITY_CAPS.min);
      expect(result.probability).toBeLessThanOrEqual(INTERACTIVE_PROBABILITY_CAPS.max);
      expect(result.headline.length).toBeGreaterThan(0);
      expect(result.detail.length).toBeGreaterThan(0);
    }
  });

  it("la elección buena supera a la mala en tasa de éxito", () => {
    const TRIES = 6000;

    // Ocasión propia: rematar al palo contrario al que se vence el portero
    // (buena) contra rematar al palo que adivina (mala).
    const goodRng = mulberry32(31);
    const badRng = mulberry32(31);
    let good = 0;
    let bad = 0;
    for (let i = 0; i < TRIES; i += 1) {
      if (
        resolveInteractiveMoment({
          kind: "ocasion-propia",
          choice: "palo-corto",
          playerRating: 80,
          keeperRating: 80,
          hiddenSide: "derecha",
          rng: goodRng,
        }).success
      )
        good += 1;
      if (
        resolveInteractiveMoment({
          kind: "ocasion-propia",
          choice: "palo-corto",
          playerRating: 80,
          keeperRating: 80,
          hiddenSide: "izquierda",
          rng: badRng,
        }).success
      )
        bad += 1;
    }
    expect(good / TRIES).toBeGreaterThan(bad / TRIES + 0.15);

    // Parada rival: lanzarte al lado del remate contra el lado contrario.
    const readRng = mulberry32(77);
    const wrongRng = mulberry32(77);
    let read = 0;
    let wrong = 0;
    for (let i = 0; i < TRIES; i += 1) {
      if (
        resolveInteractiveMoment({
          kind: "parada-rival",
          choice: "izquierda",
          playerRating: 80,
          keeperRating: 80,
          hiddenSide: "izquierda",
          rng: readRng,
        }).success
      )
        read += 1;
      if (
        resolveInteractiveMoment({
          kind: "parada-rival",
          choice: "derecha",
          playerRating: 80,
          keeperRating: 80,
          hiddenSide: "izquierda",
          rng: wrongRng,
        }).success
      )
        wrong += 1;
    }
    expect(read / TRIES).toBeGreaterThan(wrong / TRIES + 0.25);
  });

  it("pase más seguro pero con menos premio que picarla", () => {
    const base = { kind: "ocasion-propia" as const, playerRating: 80, keeperRating: 80 };
    const pase = (["izquierda", "centro", "derecha"] as const).map((hiddenSide) =>
      interactiveProbability({ ...base, choice: "pase", hiddenSide }),
    );
    // El pase no depende del lado del portero: varianza cero.
    expect(Math.max(...pase) - Math.min(...pase)).toBe(0);

    const picarlaPremio = interactiveProbability({ ...base, choice: "picarla", hiddenSide: "izquierda" });
    const picarlaBatacazo = interactiveProbability({ ...base, choice: "picarla", hiddenSide: "centro" });
    expect(picarlaPremio).toBeGreaterThan(pase[0]); // más premio
    expect(picarlaBatacazo).toBeLessThan(pase[0]); // menos seguro
  });

  it("la media del rematador y del portero modula sin romper la banda", () => {
    const args = {
      kind: "ocasion-propia" as const,
      choice: "palo-largo" as const,
      hiddenSide: "izquierda" as const,
    };
    const crack = interactiveProbability({ ...args, playerRating: 92, keeperRating: 70 });
    const flojo = interactiveProbability({ ...args, playerRating: 65, keeperRating: 90 });
    expect(crack).toBeGreaterThan(flojo);
    expect(crack).toBeLessThanOrEqual(INTERACTIVE_PROBABILITY_CAPS.max);
    expect(flojo).toBeGreaterThanOrEqual(INTERACTIVE_PROBABILITY_CAPS.min);
  });

  it("rechaza una elección que no es de ese momento", () => {
    expect(() =>
      resolveInteractiveMoment({
        kind: "parada-rival",
        choice: "picarla",
        playerRating: 80,
        keeperRating: 80,
        rng: mulberry32(1),
      }),
    ).toThrow(RangeError);
  });
});
