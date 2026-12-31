import { afterEach, describe, expect, it } from "vitest";
import { TEAMS, teamById, type Team } from "@/data/teams";
import type { Player } from "@/data/players";
import {
  derbyFor,
  matchContextForFixture,
  matchContextFromParts,
  neutralMatchContext,
  refereeProfile,
  type MatchContext,
} from "@/lib/matchContext";
import { simulateMatchFast } from "@/lib/simulation";

/**
 * Clima, árbitro y derbi con efecto real (2026-12-28).
 * Antes: clima/árbitro solo en el cartel y derbi solo texto en el previo;
 * efecto en motor = 0. Este test fija determinismo, topes, derbis reales
 * con nombre y que cada palanca mueve el motor en la dirección prometida
 * sin convertirlo en otro deporte.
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
      SHO: ["DC", "ED", "EI"].includes(position) ? rating + 3 : rating - 12,
      PAS: rating - 2,
      DRI: rating - 3,
      DEF: ["DFC", "LD", "LI", "MCD"].includes(position) ? rating + 2 : rating - 18,
      PHY: rating - 5,
    },
  } as Player;
}

function makeSquad(prefix: string, baseRating: number) {
  return {
    xi: POSITIONS.map((position, index) =>
      makePlayer(`${prefix}-xi-${index}`, position, baseRating + ((index * 7) % 9) - 4),
    ),
    bench: BENCH_POSITIONS.map((position, index) =>
      makePlayer(`${prefix}-bench-${index}`, position, baseRating - 5 + (index % 4)),
    ),
  };
}

function byName(name: string): Team {
  const team = TEAMS.find((t) => t.name === name);
  if (!team) throw new Error(`Equipo no encontrado en catálogo: ${name}`);
  return team;
}

type RunStats = {
  xg: number;
  goals: number;
  yellows: number;
  reds: number;
  penaltyGoals: number;
  ownGoals: number;
  injuries: number;
  fouls: number;
  passAccuracy: number;
  homeWinPct: number;
  awayXgShare: number;
  energyAtEnd: number;
};

function run(
  context: MatchContext,
  matches: number,
  homeBase = 80,
  awayBase = 78,
): RunStats {
  Math.random = seededRandom(20261228);
  const home = teamById("rma");
  const away = teamById("bar");
  const homeSquad = makeSquad("h", homeBase);
  const awaySquad = makeSquad("a", awayBase);
  let xg = 0,
    goals = 0,
    yellows = 0,
    reds = 0,
    penaltyGoals = 0,
    ownGoals = 0,
    injuries = 0,
    fouls = 0,
    passAccuracy = 0,
    homeWins = 0,
    awayXg = 0,
    energy = 0,
    energyCount = 0;
  for (let i = 0; i < matches; i++) {
    const result = simulateMatchFast(home, away, homeSquad.xi, awaySquad.xi, {
      homeBench: homeSquad.bench,
      awayBench: awaySquad.bench,
      matchContext: context,
    });
    xg += result.xgHome + result.xgAway;
    awayXg += result.xgAway;
    goals += result.homeGoals + result.awayGoals;
    if (result.homeGoals > result.awayGoals) homeWins++;
    for (const card of result.cards) {
      if (card.cardType === "yellow") yellows++;
      else reds++;
    }
    for (const event of result.events) {
      if (event.type === "penalty_goal") penaltyGoals++;
      if (event.type === "own_goal") ownGoals++;
    }
    injuries += result.injuries.length;
    fouls += (result.stats?.home.fouls ?? 0) + (result.stats?.away.fouls ?? 0);
    passAccuracy +=
      ((result.stats?.home.passAccuracy ?? 0) + (result.stats?.away.passAccuracy ?? 0)) / 2;
    for (const value of Object.values(result.energyAtEnd ?? {})) {
      energy += value;
      energyCount++;
    }
  }
  return {
    xg: xg / matches,
    goals: goals / matches,
    yellows: yellows / matches,
    reds: reds / matches,
    penaltyGoals: penaltyGoals / matches,
    ownGoals: ownGoals / matches,
    injuries: injuries / matches,
    fouls: fouls / matches,
    passAccuracy: passAccuracy / matches,
    homeWinPct: homeWins / matches,
    awayXgShare: awayXg / Math.max(0.001, xg),
    energyAtEnd: energy / Math.max(1, energyCount),
  };
}

const home = () => teamById("rma");
const away = () => teamById("bar");
const parts = (over: Parameters<typeof matchContextFromParts>[0]) =>
  matchContextFromParts({ home: home(), away: away(), weatherKind: "despejado", ...over });

describe("matchContext: determinismo y topes", () => {
  it("mismo fixture = mismo clima, árbitro, derbi y efectos", () => {
    const fixture = { id: "laliga-2026-1-rma-bar", date: "2026-10-25", homeId: "rma", awayId: "bar" };
    const a = matchContextForFixture(fixture, home(), away());
    const b = matchContextForFixture({ ...fixture }, home(), away());
    expect(b).toEqual(a);
    expect(a.derby?.title).toBe("El Clásico");
  });

  it("sin fixture (save antiguo) = neutro exacto", () => {
    expect(matchContextForFixture(null, home(), away())).toEqual(neutralMatchContext());
    expect(matchContextForFixture({}, home(), away()).effects.yellow).toBe(1);
  });

  it("efectos siempre dentro de topes creíbles", () => {
    for (const kind of ["lluvia-intensa", "tormenta", "calor", "frio", "viento", "niebla"] as const) {
      const ctx = parts({ weatherKind: kind, refereeStrictness: 95, derbyIntensity: 1 });
      expect(ctx.effects.homeXg).toBeGreaterThanOrEqual(0.88);
      expect(ctx.effects.homeXg).toBeLessThanOrEqual(1.08);
      expect(ctx.effects.yellow).toBeLessThanOrEqual(1.65);
      expect(ctx.effects.red).toBeLessThanOrEqual(1.9);
      expect(ctx.effects.penalty).toBeLessThanOrEqual(1.5);
      expect(ctx.effects.injury).toBeLessThanOrEqual(1.3);
      expect(ctx.effects.energyDrain).toBeLessThanOrEqual(1.22);
    }
  });

  it("clima plausible por fecha y lugar: sin frío en Sevilla en agosto ni calor en Múnich en enero", () => {
    const sevilla = byName("Sevilla FC");
    const rival = byName("Real Betis");
    for (let i = 0; i < 200; i++) {
      const ctx = matchContextForFixture(
        { id: `sev-${i}`, date: "2026-08-15", homeId: sevilla.id, awayId: rival.id },
        sevilla,
        rival,
      );
      expect(ctx.weather.kind).not.toBe("frio");
      expect(ctx.weather.temp).toBeGreaterThanOrEqual(20);
    }
    const bayern = TEAMS.find((t) => t.name.includes("Bayern"));
    if (bayern) {
      for (let i = 0; i < 200; i++) {
        const ctx = matchContextForFixture(
          { id: `bay-${i}`, date: "2027-01-20", homeId: bayern.id, awayId: rival.id },
          bayern,
          rival,
        );
        expect(ctx.weather.kind).not.toBe("calor");
        expect(ctx.weather.kind).not.toBe("tormenta");
      }
    }
  });

  it("perfil de árbitro consistente por nombre y con permisivos reales", () => {
    expect(refereeProfile("Mateu Lahoz")).toEqual(refereeProfile("Mateu Lahoz"));
    const strictness = ["Mateu Lahoz", "Gil Manzano", "Soto Grado", "Cuadra Fernández"].map(
      (n) => refereeProfile(n).strictness,
    );
    expect(new Set(strictness).size).toBeGreaterThan(1);
    // Antes «Permisivo» (≤35) era imposible: la severidad salía 50-100.
    const labels = new Set(
      Array.from({ length: 60 }, (_, i) => refereeProfile(`Árbitro ${i}`).label),
    );
    expect(labels.has("Permisivo")).toBe(true);
    expect(labels.has("Estricto")).toBe(true);
  });
});

describe("derbis reales con nombre", () => {
  it("clásicos del catálogo", () => {
    expect(derbyFor(teamById("rma"), teamById("bar"))?.title).toBe("El Clásico");
    expect(derbyFor(teamById("sev"), teamById("bet"))?.title).toBe("El Gran Derbi");
    expect(derbyFor(teamById("rma"), teamById("atm"))?.title).toBe("Derbi madrileño");
    const boca = TEAMS.find((t) => t.name === "Boca Juniors");
    const river = TEAMS.find((t) => t.name === "River Plate");
    if (boca && river) expect(derbyFor(boca, river)?.title).toBe("Superclásico argentino");
    const celtic = TEAMS.find((t) => t.name === "Celtic");
    const rangers = TEAMS.find((t) => t.name === "Rangers");
    if (celtic && rangers) expect(derbyFor(celtic, rangers)?.title).toBe("Old Firm");
  });

  it("un partido normal no es derbi", () => {
    expect(derbyFor(teamById("rma"), teamById("vil"))).toBeNull();
  });
});

describe("efecto real en el motor (misma semilla)", () => {
  const N = 700;

  it("lluvia intensa: menos xG, más tarjetas/errores, peor pase", () => {
    const neutral = run(neutralMatchContext(), N);
    const rain = run(parts({ weatherKind: "lluvia-intensa" }), N);
    expect(neutral.goals).toBeGreaterThan(2.2);
    expect(neutral.goals).toBeLessThan(3.6);
    expect(rain.xg).toBeLessThan(neutral.xg * 0.98);
    expect(rain.yellows).toBeGreaterThan(neutral.yellows * 1.05);
    expect(rain.passAccuracy).toBeLessThan(neutral.passAccuracy - 2);
    expect(rain.ownGoals).toBeGreaterThanOrEqual(neutral.ownGoals);
  });

  it("calor: más desgaste y menos xG", () => {
    const neutral = run(neutralMatchContext(), N);
    const heat = run(parts({ weatherKind: "calor", temp: 34 }), N);
    expect(heat.xg).toBeLessThan(neutral.xg);
    expect(heat.energyAtEnd).toBeLessThan(neutral.energyAtEnd - 1);
  });

  it("árbitro tarjetero vs permisivo: tarjetas, faltas y penaltis", () => {
    const permissive = run(parts({ refereeStrictness: 25 }), N);
    const strict = run(parts({ refereeStrictness: 90 }), N);
    expect(strict.yellows).toBeGreaterThan(permissive.yellows * 1.3);
    expect(strict.fouls).toBeGreaterThan(permissive.fouls * 1.1);
    expect(strict.penaltyGoals).toBeGreaterThan(permissive.penaltyGoals);
    // Sin sesgo: el efecto es simétrico, no mueve la cuota del local.
    expect(Math.abs(strict.awayXgShare - permissive.awayXgShare)).toBeLessThan(0.02);
  });

  it("derbi: más tarjetas y el favorito sufre (cuota visitante sube)", () => {
    const normal = run(neutralMatchContext(), N, 86, 74);
    const derby = run(parts({ derbyIntensity: 1 }), N, 86, 74);
    expect(derby.yellows).toBeGreaterThan(normal.yellows * 1.15);
    expect(derby.awayXgShare).toBeGreaterThan(normal.awayXgShare + 0.01);
    expect(derby.homeWinPct).toBeLessThanOrEqual(normal.homeWinPct + 0.03);
  });
});

describe("distribución en una temporada (LaLiga, ida y vuelta)", () => {
  it("clima/árbitro/derbis en rangos reales", () => {
    const laliga = TEAMS.filter((t) => t.league === "laliga");
    const kinds = new Map<string, number>();
    let strictness = 0;
    let derbies = 0;
    let total = 0;
    const months = [8, 9, 10, 11, 12, 1, 2, 3, 4, 5];
    for (const h of laliga) {
      for (const a of laliga) {
        if (h.id === a.id) continue;
        const month = months[total % months.length];
        const ctx = matchContextForFixture(
          {
            id: `laliga-${h.id}-${a.id}`,
            date: `${month >= 8 ? 2026 : 2027}-${String(month).padStart(2, "0")}-15`,
            homeId: h.id,
            awayId: a.id,
          },
          h,
          a,
        );
        kinds.set(ctx.weather.kind, (kinds.get(ctx.weather.kind) ?? 0) + 1);
        strictness += ctx.referee.strictness;
        if (ctx.derby) derbies++;
        total++;
      }
    }
    const adverse =
      ((kinds.get("lluvia-intensa") ?? 0) + (kinds.get("tormenta") ?? 0)) / total;
    expect(adverse).toBeLessThan(0.15);
    expect(strictness / total).toBeGreaterThan(40);
    expect(strictness / total).toBeLessThan(75);
    expect(derbies).toBeGreaterThan(4);
    expect(derbies / total).toBeLessThan(0.12);
  });
});
