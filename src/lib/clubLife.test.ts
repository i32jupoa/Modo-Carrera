/**
 * Vida del club sin despido ni cambio de club: confianza informativa,
 * prensa acotada con enfriamiento/fatiga y entrenamiento sin exploit.
 * Un save antiguo despedido se migra al mismo club.
 */
import { describe, expect, it } from "vitest";
import {
  answerPressQuestion,
  createClubLife,
  evaluateMatch,
  markTrainingApplied,
  maybeGeneratePressQuestion,
  normalizeClubLife,
  rolloverClubLifeSeason,
  setTrainingFocus,
  trainingEffectForWeek,
  trainingOvrBoostForPlayer,
  type ClubLifeState,
  type MatchEvaluationInput,
} from "./clubLife";

let seq = 0;
function match(overrides: Partial<MatchEvaluationInput> = {}): MatchEvaluationInput {
  seq += 1;
  return {
    key: `2026/27:liga:f${seq}`,
    date: "2026-09-05",
    opponentName: "Rival FC",
    goalsFor: 2,
    goalsAgainst: 0,
    myRating: 80,
    opponentRating: 80,
    competitionWeight: 1,
    competitionLabel: "liga",
    objectiveScore: null,
    ...overrides,
  };
}

function play(state: ClubLifeState, input: MatchEvaluationInput): ClubLifeState {
  return evaluateMatch(state, input).state;
}

function base(overrides: Partial<ClubLifeState> = {}): ClubLifeState {
  return {
    ...createClubLife({ teamId: "mi-club", season: "2026/27", date: "2026-07-01" }),
    ...overrides,
  };
}

describe("confianza de la directiva", () => {
  it("sube al ganar y baja al perder, con motivo legible e idempotencia", () => {
    const start = base();
    const win = evaluateMatch(start, match());
    expect(win.state.confidence).toBeGreaterThan(start.confidence);
    expect(win.state.history.at(-1)?.reason).toContain("Victoria 2-0 ante Rival FC");
    // Reevaluar el mismo partido no mueve nada.
    const again = evaluateMatch(win.state, match({ key: win.state.evaluatedFixtureKeys[0] }));
    expect(again.evaluated).toBe(false);
    expect(again.state.confidence).toBe(win.state.confidence);

    const loss = evaluateMatch(start, match({ goalsFor: 0, goalsAgainst: 2 }));
    expect(loss.state.confidence).toBeLessThan(start.confidence);
    expect(loss.state.history.at(-1)?.reason).toContain("Derrota 0-2");
  });

  it("ganar a un gigante vale más que ganar a un débil; perder con un débil duele más", () => {
    const start = base();
    const vsGiant = play(start, match({ opponentRating: 90 })).confidence;
    const vsWeak = play(start, match({ opponentRating: 68 })).confidence;
    expect(vsGiant).toBeGreaterThan(vsWeak);
    const loseWeak = play(
      start,
      match({ goalsFor: 0, goalsAgainst: 1, opponentRating: 68 }),
    ).confidence;
    const loseGiant = play(
      start,
      match({ goalsFor: 0, goalsAgainst: 1, opponentRating: 90 }),
    ).confidence;
    expect(loseWeak).toBeLessThan(loseGiant);
  });

  it("el cumplimiento de objetivos empuja la confianza en ambas direcciones", () => {
    const start = base({ confidence: 50 });
    const good = play(start, match({ goalsFor: 1, goalsAgainst: 1, objectiveScore: 95 }));
    const bad = play(start, match({ goalsFor: 1, goalsAgainst: 1, objectiveScore: 5 }));
    expect(good.confidence).toBeGreaterThan(bad.confidence);
    expect(good.history.at(-1)?.reason).toContain("objetivos");
  });

  it("ningún partido mueve más de ±9", () => {
    const start = base({ confidence: 50, fanMood: 95, recentResults: ["V", "V"] });
    const huge = play(
      start,
      match({
        goalsFor: 6,
        goalsAgainst: 0,
        opponentRating: 95,
        competitionWeight: 1.2,
        objectiveScore: 100,
      }),
    );
    expect(huge.confidence - 50).toBeLessThanOrEqual(9);
  });
});

describe("sin despido ni cambio de club", () => {
  it("perder siempre baja la confianza pero nunca echa ni mueve al mánager", () => {
    let state = base({ confidence: 45, matchesAtClub: 10 });
    for (let i = 0; i < 20; i++) {
      const result = evaluateMatch(
        state,
        match({ goalsFor: 0, goalsAgainst: 3, opponentRating: 72 }),
      );
      state = result.state;
      expect(result.events).toEqual([]);
    }
    expect(state.teamId).toBe("mi-club");
    expect(state.confidence).toBeGreaterThanOrEqual(0);
    expect(state).not.toHaveProperty("status");
    expect(state).not.toHaveProperty("offers");
    expect(state).not.toHaveProperty("sackedAt");
  });

  it("save antiguo despedido/con ofertas se migra al mismo club sin esos campos", () => {
    const migrated = normalizeClubLife(
      {
        ...base({ confidence: 12 }),
        status: "despedido",
        ultimatumMatchesLeft: 0,
        sackedAt: "2026-11-01",
        offers: [{ id: "o1", teamId: "otro", teamName: "Otro" }],
        history: [
          { date: "2026-11-01", delta: -10, confidence: 12, reason: "Has sido despedido." },
          { date: "2026-10-01", delta: -3, confidence: 22, reason: "Derrota 0-1 ante Rival FC." },
        ],
        pressPending: {
          id: "p1",
          date: "2026-11-01",
          expiresDate: "2026-11-06",
          context: "ultimatum",
          question: "¿Se ve capaz?",
          options: [],
        },
      },
      { teamId: "mi-club", season: "2026/27", date: "2026-12-16" },
    );
    expect(migrated.teamId).toBe("mi-club");
    expect(migrated).not.toHaveProperty("status");
    expect(migrated).not.toHaveProperty("offers");
    expect(migrated.pressPending).toBeNull();
    expect(migrated.history.map((h) => h.reason)).toEqual(["Derrota 0-1 ante Rival FC."]);
  });
});

describe("prensa interactiva", () => {
  function withQuestion(context: "derrota" | "racha"): ClubLifeState {
    let state = base({
      recentResults: context === "racha" ? ["V", "V", "V"] : ["D"],
      confidence: 60,
    });
    // La generación es probabilística: probamos
    // varias fechas de partido hasta que aparezca la pregunta.
    for (let day = 0; day < 14 && !state.pressPending; day++) {
      const date = new Date(Date.parse("2026-09-05T00:00:00Z") + day * 86_400_000)
        .toISOString()
        .slice(0, 10);
      state = maybeGeneratePressQuestion(state, { date, lastMatchDate: date });
    }
    expect(state.pressPending).not.toBeNull();
    return state;
  }

  it("cada respuesta tiene ventajas e inconvenientes según el contexto", () => {
    const derrota = withQuestion("derrota");
    const protector = answerPressQuestion(derrota, "protector", "2026-09-06").result!;
    const autocritico = answerPressQuestion(derrota, "autocritico", "2026-09-06").result!;
    expect(protector.moraleDelta).toBeGreaterThan(autocritico.moraleDelta);
    expect(autocritico.confidenceDelta).toBeGreaterThan(protector.confidenceDelta);
    expect(protector.fanDelta).toBeLessThan(0);

    const racha = withQuestion("racha");
    const ambicioso = answerPressQuestion(racha, "ambicioso", "2026-09-06").result!;
    const prudente = answerPressQuestion(racha, "prudente", "2026-09-06").result!;
    expect(ambicioso.fanDelta).toBeGreaterThan(prudente.fanDelta);
  });

  it("efectos acotados, enfriamiento y fatiga al repetir tono", () => {
    let state = withQuestion("racha");
    const first = answerPressQuestion(state, "protector", "2026-09-06");
    state = first.state;
    expect(Math.abs(first.result!.moraleDelta)).toBeLessThanOrEqual(4);
    expect(Math.abs(first.result!.confidenceDelta)).toBeLessThanOrEqual(4);
    expect(Math.abs(first.result!.fanDelta)).toBeLessThanOrEqual(4);
    // Enfriamiento: no hay pregunta nueva a los dos días.
    const soon = maybeGeneratePressQuestion(
      { ...state, recentResults: ["V", "V", "V"] },
      { date: "2026-09-08", lastMatchDate: "2026-09-08" },
    );
    expect(soon.pressPending).toBeNull();
    // Fatiga: repetir el mismo tono rinde menos.
    let repeated = withQuestion("racha");
    repeated = { ...repeated, pressLastTone: "protector", pressToneStreak: 1 };
    const second = answerPressQuestion(repeated, "protector", "2026-09-20").result!;
    expect(second.moraleDelta).toBeLessThan(first.result!.moraleDelta);
  });
});

describe("entrenamientos semanales", () => {
  it("aplica una vez por semana y el beneficio cae al repetir enfoque", () => {
    let state = setTrainingFocus(base(), "fisico");
    const week1 = trainingEffectForWeek(state, "2026-09-07"); // lunes
    expect(week1).not.toBeNull();
    expect(week1!.energyDelta).toBe(-7);
    state = markTrainingApplied(state, week1!, "2026-09-07");
    // Misma semana: no se reaplica.
    expect(trainingEffectForWeek(state, "2026-09-10")).toBeNull();
    const week2 = trainingEffectForWeek(state, "2026-09-14");
    expect(week2!.streak).toBe(2);
    expect(week2!.ovrBoost).toBeLessThan(week1!.ovrBoost);
    expect(week2!.energyDelta).toBe(week1!.energyDelta); // el coste no baja
    state = markTrainingApplied(state, week2!, "2026-09-14");
    const week3 = trainingEffectForWeek(state, "2026-09-21");
    expect(week3!.ovrBoost).toBeLessThan(week2!.ovrBoost);
    // Rotar de enfoque recupera la efectividad.
    state = markTrainingApplied(state, week3!, "2026-09-21");
    const rotated = trainingEffectForWeek(setTrainingFocus(state, "tecnico"), "2026-09-28");
    expect(rotated!.streak).toBe(1);
    expect(rotated!.effectiveness).toBe(1);
  });

  it("descanso recupera energía y repetirlo quita ritmo; táctico sube moral", () => {
    const rest = trainingEffectForWeek(setTrainingFocus(base(), "descanso"), "2026-09-07")!;
    expect(rest.energyDelta).toBeGreaterThan(0);
    expect(rest.moraleDelta).toBeGreaterThan(0);
    let state = setTrainingFocus(base(), "descanso");
    for (const monday of ["2026-09-07", "2026-09-14"]) {
      state = markTrainingApplied(state, trainingEffectForWeek(state, monday)!, monday);
    }
    const third = trainingEffectForWeek(state, "2026-09-21")!;
    expect(third.ovrBoost).toBeLessThan(0);
    const tactical = trainingEffectForWeek(setTrainingFocus(base(), "tactico"), "2026-09-07")!;
    expect(tactical.moraleDelta).toBeGreaterThan(0);
    expect(tactical.ovrBoost).toBe(0);
  });

  it("la progresión tiene techo por temporada y respeta el potencial", () => {
    const effect = trainingEffectForWeek(setTrainingFocus(base(), "fisico"), "2026-09-07")!;
    const young = trainingOvrBoostForPlayer({
      effect,
      age: 20,
      currentOvr: 70,
      potentialOvr: 85,
      seasonBoostSoFar: 0,
    });
    const veteran = trainingOvrBoostForPlayer({
      effect,
      age: 34,
      currentOvr: 70,
      potentialOvr: 85,
      seasonBoostSoFar: 0,
    });
    expect(young).toBeGreaterThan(veteran);
    expect(
      trainingOvrBoostForPlayer({
        effect,
        age: 20,
        currentOvr: 70,
        potentialOvr: 85,
        seasonBoostSoFar: 0.6,
      }),
    ).toBe(0);
    expect(
      trainingOvrBoostForPlayer({
        effect,
        age: 20,
        currentOvr: 85,
        potentialOvr: 85,
        seasonBoostSoFar: 0,
      }),
    ).toBe(0);
    // Ni alternando enfoques se supera el techo: el acumulado manda.
    let total = 0;
    for (let week = 0; week < 40; week++) {
      total += trainingOvrBoostForPlayer({
        effect,
        age: 20,
        currentOvr: 70 + total,
        potentialOvr: 90,
        seasonBoostSoFar: total,
      });
    }
    expect(total).toBeLessThanOrEqual(0.6 + 1e-9);
  });
});

describe("compatibilidad y temporada", () => {
  it("save antiguo sin clubLife arranca neutro; datos rotos se sanean", () => {
    const fresh = normalizeClubLife(undefined, { teamId: "mi-club", season: "2026/27" });
    expect(fresh.confidence).toBe(60);
    expect(fresh).not.toHaveProperty("status");
    const broken = normalizeClubLife(
      { teamId: "mi-club", season: "2026/27", confidence: 999, status: "despedido", offers: "no" },
      { teamId: "mi-club", season: "2026/27" },
    );
    expect(broken.confidence).toBe(100);
    expect(broken).not.toHaveProperty("status");
    expect(broken).not.toHaveProperty("offers");
  });

  it("la nueva temporada acerca la confianza a un punto neutro", () => {
    const state = base({ confidence: 90 });
    const rolled = rolloverClubLifeSeason(state, "2027/28", "2027-07-01");
    expect(rolled.state.confidence).toBe(75);
    expect(rolled.state.teamId).toBe("mi-club");
    expect(rolled.events).toHaveLength(1);
    const low = rolloverClubLifeSeason(base({ confidence: 30 }), "2027/28", "2027-07-01");
    expect(low.state.confidence).toBe(45);
  });
});
