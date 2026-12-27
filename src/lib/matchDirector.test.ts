import { describe, expect, it } from "vitest";
import {
  MATCH_DIRECTOR_CAPS,
  buildBenchAlerts,
  buildTacticalReading,
  createActiveOrder,
  isOrderActive,
  orderChanceAdjustment,
  profileForOrder,
  resolveOrderChance,
  type DirectorPlayer,
  type MatchOrderId,
} from "@/lib/matchDirector";
import { buildCoachDecision } from "@/lib/liveMatchEngine";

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

const XI: DirectorPlayer[] = [
  { id: "gk", name: "Portero", positions: ["GK"], rating: 82, stamina: 95 },
  { id: "ld", name: "Lateral D", positions: ["LD"], rating: 80, stamina: 78 },
  { id: "dfc1", name: "Central 1", positions: ["DFC"], rating: 83, stamina: 84 },
  { id: "dfc2", name: "Central 2", positions: ["DFC"], rating: 81, stamina: 82 },
  { id: "li", name: "Lateral I", positions: ["LI"], rating: 79, stamina: 76 },
  { id: "mcd", name: "Pivote", positions: ["MCD"], rating: 82, stamina: 80 },
  { id: "mc", name: "Interior", positions: ["MC"], rating: 84, stamina: 79 },
  { id: "mco", name: "Mediapunta", positions: ["MCO"], rating: 86, stamina: 77 },
  { id: "ed", name: "Extremo D", positions: ["ED"], rating: 87, stamina: 75 },
  { id: "dc", name: "Delantero", positions: ["DC"], rating: 88, stamina: 78 },
  { id: "ei", name: "Extremo I", positions: ["EI"], rating: 85, stamina: 74 },
];

const RIVAL_XI: DirectorPlayer[] = XI.map((player) => ({
  ...player,
  id: `r-${player.id}`,
  name: `Rival ${player.name}`,
  rating: (player.rating ?? 80) - 2,
}));

const CONTEXT = { minute: 65, scoreDiff: 0, momentum: 50, avgEnergy: 75 };

function simulateOrder(orderId: MatchOrderId, minutes: number, seed: number) {
  const rng = mulberry32(seed);
  let own = 0;
  let opponent = 0;
  let ownGoals = 0;
  let opponentGoals = 0;
  for (let i = 0; i < minutes; i++) {
    const outcome = resolveOrderChance({
      order: orderId,
      ...CONTEXT,
      userSide: "home",
      ownPlayers: XI,
      opponentPlayers: RIVAL_XI,
      rng,
    });
    if (!outcome) continue;
    if (outcome.side === "own") {
      own += 1;
      if (outcome.isGoal) ownGoals += 1;
    } else {
      opponent += 1;
      if (outcome.isGoal) opponentGoals += 1;
    }
  }
  return { own, opponent, ownGoals, opponentGoals };
}

describe("profileForOrder", () => {
  it("deriva duración, peligro y desgaste de los efectos reales de cada orden", () => {
    const allOut = profileForOrder("all-out");
    const close = profileForOrder("close-game");
    const press = profileForOrder("press-high");
    const calm = profileForOrder("manage-energy");

    expect(allOut.durationMinutes).toBe(10);
    expect(close.durationMinutes).toBe(15);
    expect(allOut.ownDanger).toBeGreaterThanOrEqual(2);
    expect(allOut.opponentDanger).toBeGreaterThan(0);
    expect(close.ownDanger).toBeLessThan(0);
    expect(close.opponentDanger).toBeLessThan(0);
    expect(press.wear).toBeGreaterThan(calm.wear);
    expect(calm.wear).toBeLessThan(0);
    expect(allOut.explanation).toContain("Durante 10 minutos");
    expect(allOut.explanation).not.toMatch(/[↑↓→]/);
  });

  it("acepta una opción real de buildCoachDecision y efectos sueltos", () => {
    const decision = buildCoachDecision({
      minute: 70,
      homeScore: 0,
      awayScore: 1,
      userSide: "home",
      userTeamName: "Local",
      opponentName: "Visitante",
      momentum: 55,
      avgStamina: 72,
      lastDecisionKind: "tempo",
    });
    expect(decision).not.toBeNull();
    for (const option of decision!.options) {
      const profile = profileForOrder(option);
      expect(profile.id).toBe(option.id);
      expect(profile.durationMinutes).toBeGreaterThanOrEqual(7);
      expect(profile.durationMinutes).toBeLessThanOrEqual(16);
      expect(profile.ownChancePerMinute).toBeLessThanOrEqual(
        MATCH_DIRECTOR_CAPS.maxOwnChancePerMinute,
      );
      expect(profile.opponentChancePerMinute).toBeLessThanOrEqual(
        MATCH_DIRECTOR_CAPS.maxOpponentChancePerMinute,
      );
    }

    const fromEffects = profileForOrder({ attack: 1.08, risk: 12, staminaMultiplier: 1.1 });
    expect(fromEffects.ownChancePerMinute).toBeGreaterThan(
      profileForOrder("neutral").ownChancePerMinute,
    );
    // risk absoluto estilo DEFAULT_MANAGER_EFFECTS (50 = neutro) no se lee como delta +50
    const absolute = profileForOrder({ attack: 1, defense: 1, staminaMultiplier: 1, risk: 50 });
    expect(absolute.ownChancePerMinute).toBeCloseTo(
      profileForOrder("neutral").ownChancePerMinute,
      6,
    );
  });

  it("preparar piernas frescas protege energía sin inventar ocasión", () => {
    const fresh = profileForOrder("rotate-next");
    const neutral = profileForOrder("neutral");
    expect(fresh.wearPerMinute).toBeLessThan(0);
    expect(fresh.ownChancePerMinute).toBeLessThan(neutral.ownChancePerMinute);
    expect(fresh.opponentChancePerMinute).toBeLessThan(neutral.opponentChancePerMinute);
  });
});

describe("ventana temporal y topes", () => {
  it("la orden está activa en [inicio, expiración) y fuera no genera nada", () => {
    const order = createActiveOrder("all-out", 60);
    expect(order.expiresMinute).toBe(70);
    expect(isOrderActive(order, 60)).toBe(true);
    expect(isOrderActive(order, 69)).toBe(true);
    expect(isOrderActive(order, 70)).toBe(false);
    expect(isOrderActive(null, 65)).toBe(false);

    const expired = orderChanceAdjustment(order, { ...CONTEXT, minute: 70 });
    expect(expired.active).toBe(false);
    expect(expired.ownChance).toBe(0);
    expect(expired.opponentChance).toBe(0);
  });

  it("ningún contexto rompe los topes por minuto ni por ventana", () => {
    const extreme = orderChanceAdjustment("all-out", {
      minute: 88,
      scoreDiff: -2,
      momentum: 78,
      avgEnergy: 100,
      opponentEnergy: 30,
    });
    expect(extreme.ownChance).toBeLessThanOrEqual(MATCH_DIRECTOR_CAPS.maxOwnChancePerMinute);
    expect(extreme.opponentChance).toBeLessThanOrEqual(
      MATCH_DIRECTOR_CAPS.maxOpponentChancePerMinute,
    );

    const capped = orderChanceAdjustment("all-out", {
      ...CONTEXT,
      generatedOwn: MATCH_DIRECTOR_CAPS.maxChancesPerOrderWindow,
      generatedOpponent: MATCH_DIRECTOR_CAPS.maxChancesPerOrderWindow,
    });
    expect(capped.ownChance).toBe(0);
    expect(capped.opponentChance).toBe(0);
  });

  it("sin piernas la presión pierde filo y concede más contra", () => {
    const fresh = orderChanceAdjustment("press-high", { ...CONTEXT, avgEnergy: 90 });
    const tired = orderChanceAdjustment("press-high", { ...CONTEXT, avgEnergy: 42 });
    expect(tired.ownChance).toBeLessThan(fresh.ownChance);
    expect(tired.opponentChance).toBeGreaterThan(fresh.opponentChance);
  });
});

describe("efecto medible en simulación grande con semilla", () => {
  const MINUTES = 60_000;

  it("una orden ofensiva crea mucho más peligro propio que una defensiva", () => {
    const allOut = simulateOrder("all-out", MINUTES, 1234);
    const width = simulateOrder("attack-width", MINUTES, 1234);
    const close = simulateOrder("close-game", MINUTES, 1234);
    const neutral = simulateOrder("neutral", MINUTES, 1234);

    // Tasas por minuto observadas (contexto neutro 65', 0-0, momentum 50, energía 75)
    expect(allOut.own / MINUTES).toBeGreaterThan(0.018);
    expect(allOut.own).toBeGreaterThan(close.own * 6);
    expect(width.own).toBeGreaterThan(neutral.own * 1.8);
    expect(close.own).toBeLessThan(neutral.own);
    // Ninguna orden garantiza gol: ni volcándose se marca en la mayoría de ventanas
    expect(allOut.ownGoals / MINUTES).toBeLessThan(0.012);
    expect(allOut.ownGoals).toBeGreaterThan(close.ownGoals * 4);
  });

  it("una orden defensiva concede menos peligro rival que una ofensiva o neutra", () => {
    const allOut = simulateOrder("all-out", MINUTES, 987);
    const close = simulateOrder("close-game", MINUTES, 987);
    const lower = simulateOrder("lower-line", MINUTES, 987);
    const neutral = simulateOrder("neutral", MINUTES, 987);

    expect(close.opponent).toBeLessThan(allOut.opponent * 0.4);
    expect(close.opponent).toBeLessThan(neutral.opponent * 0.6);
    expect(lower.opponent).toBeLessThan(neutral.opponent);
    expect(allOut.opponent).toBeGreaterThan(neutral.opponent * 1.5);
  });

  it("presionar desgasta más que bajar revoluciones o cerrar", () => {
    const press = orderChanceAdjustment("press-high", CONTEXT);
    const burst = orderChanceAdjustment("burst", CONTEXT);
    const calm = orderChanceAdjustment("manage-energy", CONTEXT);
    const close = orderChanceAdjustment("close-game", CONTEXT);
    expect(burst.wearPerMinute).toBeGreaterThan(press.wearPerMinute);
    expect(press.wearPerMinute).toBeGreaterThan(0);
    expect(calm.wearPerMinute).toBeLessThan(0);
    expect(close.wearPerMinute).toBeLessThan(0);
    // En su ventana completa, presionar cuesta ~0.4-0.6 puntos extra de energía media
    const pressWindowCost = press.wearPerMinute * profileForOrder("press-high").durationMinutes;
    expect(pressWindowCost).toBeGreaterThan(0.3);
    expect(pressWindowCost).toBeLessThan(0.8);
  });
});

describe("resolveOrderChance", () => {
  it("el goleador y el asistente salen siempre del once dado, nunca el portero", () => {
    const rng = mulberry32(42);
    const ownIds = new Set(XI.map((player) => player.id));
    const rivalIds = new Set(RIVAL_XI.map((player) => player.id));
    let goals = 0;
    const scorerPositions = new Map<string, number>();

    for (let i = 0; i < 40_000; i++) {
      const outcome = resolveOrderChance({
        order: i % 2 === 0 ? "all-out" : "press-high",
        ...CONTEXT,
        userSide: "away",
        ownPlayers: XI,
        opponentPlayers: RIVAL_XI,
        rng,
      });
      if (!outcome) continue;
      const pool = outcome.side === "own" ? ownIds : rivalIds;
      expect(pool.has(outcome.playerId)).toBe(true);
      expect(outcome.playerId).not.toContain("gk");
      expect(outcome.team).toBe(outcome.side === "own" ? "away" : "home");
      if (outcome.isGoal) {
        goals += 1;
        expect(outcome.event?.type).toBe("goal");
        expect(pool.has(outcome.scorerId!)).toBe(true);
        if (outcome.assistId) {
          expect(pool.has(outcome.assistId)).toBe(true);
          expect(outcome.assistId).not.toBe(outcome.scorerId);
        }
        const scorer = [...XI, ...RIVAL_XI].find((player) => player.id === outcome.scorerId);
        const code = scorer?.positions?.[0] ?? "?";
        scorerPositions.set(code, (scorerPositions.get(code) ?? 0) + 1);
      } else {
        expect(outcome.highlight).toBeDefined();
        expect(["save", "woodwork", "big_chance", "counter"]).toContain(outcome.kind);
        if (outcome.kind === "save") {
          // El highlight de parada es del portero rival, como en simulation.ts
          expect(outcome.highlight?.playerId).toContain("gk");
        }
      }
    }

    expect(goals).toBeGreaterThan(100);
    // Demarcación razonable: los delanteros/extremos marcan mucho más que los centrales
    const attackers =
      (scorerPositions.get("DC") ?? 0) +
      (scorerPositions.get("ED") ?? 0) +
      (scorerPositions.get("EI") ?? 0);
    expect(attackers).toBeGreaterThan((scorerPositions.get("DFC") ?? 0) * 4);
  });

  it("sin jugadores en campo no inventa a nadie y devuelve null", () => {
    const outcome = resolveOrderChance({
      order: "all-out",
      ...CONTEXT,
      userSide: "home",
      ownPlayers: [],
      opponentPlayers: [],
      rng: () => 0, // forzaría ocasión propia si hubiera rematador
    });
    expect(outcome).toBeNull();
  });

  it("con RNG inyectable es determinista y respeta el tope de goles por ventana", () => {
    const args = {
      order: "all-out" as const,
      ...CONTEXT,
      userSide: "home" as const,
      ownPlayers: XI,
      opponentPlayers: RIVAL_XI,
    };
    const first = resolveOrderChance({ ...args, rng: mulberry32(7) });
    const second = resolveOrderChance({ ...args, rng: mulberry32(7) });
    expect(first).toEqual(second);

    // Dos goles ya generados por la orden: la siguiente ocasión nunca es gol
    const rng = mulberry32(99);
    for (let i = 0; i < 5_000; i++) {
      const outcome = resolveOrderChance({ ...args, goalsOwn: 2, goalsOpponent: 2, rng });
      if (outcome) expect(outcome.isGoal).toBe(false);
    }
  });
});

describe("buildTacticalReading", () => {
  it("lee asedio, peligro y aguantando desde momentum/marcador/minuto reales", () => {
    const siege = buildTacticalReading({
      minute: 68,
      scoreDiff: 0,
      momentum: 74,
      avgEnergy: 72,
      recentOwnChances: 3,
      recentOpponentChances: 0,
      subsRemaining: 3,
    });
    expect(siege.state).toBe("asedio");
    expect(siege.recommendation?.orderId).toBe("attack-width");

    const danger = buildTacticalReading({
      minute: 62,
      scoreDiff: 0,
      momentum: 30,
      avgEnergy: 70,
      recentOpponentChances: 2,
      subsRemaining: 3,
    });
    expect(danger.state).toBe("peligro");
    expect(danger.recommendation?.orderId).toBe("protect-center");

    const holding = buildTacticalReading({
      minute: 82,
      scoreDiff: 1,
      momentum: 44,
      avgEnergy: 58,
      subsRemaining: 1,
    });
    expect(holding.state).toBe("aguantando");
    expect(holding.tension).toBeGreaterThan(siege.tension - 40);
  });

  it("la nota de banquillo dice hasta qué minuto dura la orden y su riesgo", () => {
    const order = createActiveOrder("attack-width", 60);
    const reading = buildTacticalReading({
      minute: 64,
      scoreDiff: 0,
      momentum: 57,
      avgEnergy: 74,
      activeOrder: order,
      subsRemaining: 4,
    });
    expect(reading.activeOrderNote).toContain("hasta el 72'");
    expect(reading.activeOrderNote).toContain("contra");

    const expired = buildTacticalReading({
      minute: 75,
      scoreDiff: 0,
      momentum: 57,
      avgEnergy: 74,
      activeOrder: order,
      subsRemaining: 4,
    });
    expect(expired.activeOrderNote).toBeNull();
  });

  it("recomienda piernas frescas si la energía real es baja y quedan cambios", () => {
    const reading = buildTacticalReading({
      minute: 66,
      scoreDiff: 0,
      momentum: 50,
      avgEnergy: 46,
      subsRemaining: 3,
    });
    expect(reading.recommendation?.orderId).toBe("rotate-next");
  });
});

describe("buildBenchAlerts", () => {
  it("alerta de cansancio y amarilla con los datos del jugador", () => {
    const alerts = buildBenchAlerts({
      minute: 68,
      scoreDiff: 0,
      subsRemaining: 3,
      players: [
        { id: "a", name: "Fundido", positions: ["ED"], stamina: 41 },
        { id: "b", name: "Amonestado", positions: ["DFC"], stamina: 63, yellowCard: true },
        { id: "c", name: "Fresco", positions: ["MC"], stamina: 88 },
      ],
    });
    const fatigue = alerts.find((alert) => alert.kind === "fatigue");
    const yellow = alerts.find((alert) => alert.kind === "yellow-risk");
    expect(fatigue?.playerId).toBe("a");
    expect(fatigue?.severity).toBe("urgent");
    expect(fatigue?.detail).toContain("41");
    expect(yellow?.playerId).toBe("b");
    expect(alerts.some((alert) => alert.playerId === "c")).toBe(false);
  });

  it("sin cambios restantes la alerta cambia la acción sugerida", () => {
    const alerts = buildBenchAlerts({
      minute: 80,
      scoreDiff: 1,
      subsRemaining: 0,
      players: [{ id: "a", name: "Fundido", positions: ["LI"], stamina: 44, yellowCard: true }],
    });
    expect(alerts.some((alert) => alert.kind === "subs-window")).toBe(true);
    const fatigue = alerts.find((alert) => alert.kind === "fatigue");
    expect(fatigue?.suggestedAction).toContain("Sin cambios");
  });

  it("nota baja y tocado solo si el dato viene dado; máximo 6 alertas", () => {
    const alerts = buildBenchAlerts({
      minute: 70,
      scoreDiff: -1,
      subsRemaining: 2,
      players: XI.map((player, index) => ({
        ...player,
        stamina: 40 + index,
        yellowCard: index % 2 === 0,
        matchRating: 5.0,
        knock: index === 3,
      })),
    });
    expect(alerts.length).toBeLessThanOrEqual(6);
    expect(alerts[0].severity).toBe("urgent");

    const clean = buildBenchAlerts({
      minute: 30,
      scoreDiff: 0,
      subsRemaining: 5,
      players: XI.map((player) => ({ ...player, stamina: 92 })),
    });
    expect(clean).toHaveLength(0);
  });
});
