import { afterEach, describe, expect, it } from "vitest";
import type { Team } from "@/data/teams";
import type { Player } from "@/data/players";
import { simulateMatchFast } from "@/lib/simulation";
import { slimSave, type SaveGame } from "@/lib/store";
import {
  expandCompactResultForActa,
  isBackgroundCompactResult,
  isVipFixture,
  lineupIdsOf,
  resultRatings,
  slimBackgroundResult,
} from "@/lib/saveSlim";
import { buildMatchPostReport } from "@/lib/matchReport";

/**
 * FASE I-A: recorte del save de fondo.
 *
 * - Partido de fondo (IA vs IA sin marca VIP): resultado + goleadores/
 *   asistentes + XI como IDs, sin ratings/momentum/alineaciones x6/crónica.
 *   Objetivo medido: < 2 KB por partido (fixture + result serializados).
 * - Usuario y VIP (finales/playoffs/eliminatorias continentales): detalle.
 * - Acta regenerable desde lo guardado, con lo derivado marcado estimado.
 * - Save antiguo (detalle completo en fondo) carga y se recorta al guardar:
 *   slimSave es idempotente y no pierde marcador/goleadores/XI.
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
// Nombres e IDs con longitudes representativas del catálogo real
// (ID numérico de 6 dígitos, nombre ~15 caracteres).
const NAMES = [
  "Alejandro García",
  "Marco Verratti",
  "Jamal Musiala",
  "Rúben Dias",
  "Theo Hernández",
  "Rodri Hernández",
  "Kevin De Bruyne",
  "Jude Bellingham",
  "Bukayo Saka",
  "Erling Haaland",
  "Vinícius Júnior",
  "Thibaut Courtois",
  "Antonio Rüdiger",
  "Trent Alexander",
  "Bernardo Silva",
  "Phil Foden",
  "Lamine Yamal",
  "Harry Kane",
  "Son Heung-min",
  "Declan Rice",
];

function makePlayer(
  id: string,
  name: string,
  position: string,
  rating: number,
  teamId: string,
): Player {
  return {
    id,
    name,
    positions: [position] as Player["positions"],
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
      PAC: rating - 4,
      SHO: position === "DC" || position === "ED" || position === "EI" ? rating + 3 : rating - 12,
      PAS: rating - 2,
      DRI: rating - 3,
      DEF: ["DFC", "LD", "LI", "MCD"].includes(position) ? rating + 2 : rating - 18,
      PHY: rating - 5,
    },
  } as Player;
}

function makeSquad(teamId: string, baseId: number, baseRating: number) {
  const xi = POSITIONS.map((position, index) =>
    makePlayer(
      String(baseId + index),
      NAMES[index % NAMES.length],
      position,
      baseRating + ((index * 7) % 9) - 4,
      teamId,
    ),
  );
  const bench = BENCH_POSITIONS.map((position, index) =>
    makePlayer(
      String(baseId + 100 + index),
      NAMES[(index + 11) % NAMES.length],
      position,
      baseRating - 5 + (index % 4),
      teamId,
    ),
  );
  return { xi, bench };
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

function simulateBackgroundMatches(count: number) {
  Math.random = seededRandom(20261216);
  const fixtures: any[] = [];
  for (let i = 0; i < count; i += 1) {
    const home = makeSquad("bg-home", 200000 + (i % 40) * 1000, 76 + (i % 7));
    const away = makeSquad("bg-away", 300000 + (i % 40) * 1000, 74 + (i % 9));
    const result = simulateMatchFast(makeTeam("bg-home"), makeTeam("bg-away"), home.xi, away.xi, {
      homeBench: home.bench,
      awayBench: away.bench,
    });
    fixtures.push({
      id: `bg-league-md${1 + Math.floor(i / 10)}-${i}`,
      competition: "league",
      league: "bg-league",
      matchday: 1 + Math.floor(i / 10),
      date: "2026-09-12",
      homeId: "bg-home",
      awayId: "bg-away",
      result,
    });
  }
  return fixtures;
}

function saveWith(fixtures: any[], extra: Record<string, any> = {}): SaveGame {
  return {
    myTeamId: "rma",
    myLeague: "laliga",
    season: "2026-27",
    fixtures: { "bg-league": fixtures },
    cupFixtures: {},
    ...extra,
  } as unknown as SaveGame;
}

const bytes = (value: unknown) => new TextEncoder().encode(JSON.stringify(value)).length;

describe("fase I-A · tamaño del partido de fondo", () => {
  it("fondo < 2 KB/partido y proyección de temporada muy por debajo de 320 MB", () => {
    const fixtures = simulateBackgroundMatches(100);
    const slim = slimSave(saveWith(fixtures));
    const slimFixtures = (slim.fixtures as any)["bg-league"] as any[];
    const sizes = slimFixtures.map((f) => bytes(f));
    const avg = sizes.reduce((a, b) => a + b, 0) / sizes.length;
    const max = Math.max(...sizes);

    // Detalle (usuario/VIP) medido con el mismo motor para la proyección.
    const userFixtures = fixtures.slice(0, 20).map((f, i) => ({
      ...f,
      id: `user-${i}`,
      homeId: "rma",
    }));
    const slimUser = slimSave(saveWith(userFixtures));
    const userSizes = ((slimUser.fixtures as any)["bg-league"] as any[]).map((f) => bytes(f));
    const userAvg = userSizes.reduce((a, b) => a + b, 0) / userSizes.length;

    // Temporada completa: ~15.500 partidos jugados (auditoría 2026-12-16).
    // Usuario ~60 con detalle, VIP (finales/playoffs/eliminatorias
    // continentales) ~600 con detalle, resto fondo compacto.
    const seasonBytes = 60 * userAvg + 600 * userAvg + (15500 - 660) * avg;
    console.log(
      `[fase-i] fondo avg=${Math.round(avg)}B max=${max}B · detalle avg=${Math.round(userAvg)}B · ` +
        `temporada proyectada=${(seasonBytes / 1024 / 1024).toFixed(1)}MB (antes ~320MB)`,
    );
    expect(avg).toBeLessThan(2048);
    expect(seasonBytes).toBeLessThan(60 * 1024 * 1024);
  });

  it("el fondo no guarda ratings/momentum/alineaciones x6/crónica y conserva lo esencial", () => {
    const [fixture] = simulateBackgroundMatches(1);
    const slim = slimSave(saveWith([fixture]));
    const result = (slim.fixtures as any)["bg-league"][0].result;
    expect(isBackgroundCompactResult(result)).toBe(true);
    expect(result.ratings).toBeUndefined();
    expect(result.momentumHistory).toBeUndefined();
    expect(result.postMatchReport).toBeUndefined();
    expect(result.highlights).toBeUndefined();
    expect(result.stats).toBeUndefined();
    expect(result.tacticalImpact).toBeUndefined();
    expect(result.homeStartingLineup).toBeUndefined();
    expect(result.homeFinalLineup).toBeUndefined();
    // XI como IDs (strings), marcador y goleadores intactos.
    expect(result.homeLineup).toHaveLength(11);
    expect(result.homeLineup.every((id: unknown) => typeof id === "string")).toBe(true);
    expect(result.homeGoals).toBe(fixture.result.homeGoals);
    expect(result.awayGoals).toBe(fixture.result.awayGoals);
    expect(result.events.map((e: any) => [e.minute, e.scorerId, e.assistId ?? null])).toEqual(
      fixture.result.events.map((e: any) => [e.minute, e.scorerId, e.assistId ?? null]),
    );
    expect(lineupIdsOf(result, "home")).toEqual(result.homeLineup);
  });

  it("usuario y VIP conservan detalle (ratings/alineaciones), sin crónica guardada", () => {
    const [base] = simulateBackgroundMatches(1);
    const userFixture = { ...base, id: "user-1", homeId: "rma" };
    const finalFixture = { ...base, id: "cup-final", competition: "cup", round: "Final" };
    const playoffFixture = {
      ...base,
      id: "po-1",
      leaguePlayoff: {
        kind: "mls-playoff",
        stage: "conference-semifinal",
        tieId: "t1",
        leg: 1,
        homeSeed: 1,
        awaySeed: 4,
      },
    };
    const uclKo = {
      ...base,
      id: "ucl-qf",
      competition: "ucl",
      europeanCompetition: "ucl",
      round: "QF-Leg1",
    };
    const uclLeaguePhase = {
      ...base,
      id: "ucl-lp",
      competition: "ucl",
      europeanCompetition: "ucl",
      round: "md3",
    };
    expect(isVipFixture(finalFixture)).toBe(true);
    expect(isVipFixture(playoffFixture)).toBe(true);
    expect(isVipFixture(uclKo)).toBe(true);
    expect(isVipFixture(uclLeaguePhase)).toBe(false);
    expect(isVipFixture(base)).toBe(false);

    const slim = slimSave(
      saveWith([userFixture, finalFixture, playoffFixture, uclKo, uclLeaguePhase]),
    );
    const byId = new Map(
      ((slim.fixtures as any)["bg-league"] as any[]).map((f) => [f.id, f.result]),
    );
    for (const id of ["user-1", "cup-final", "po-1", "ucl-qf"]) {
      expect(byId.get(id).ratings?.length, id).toBeGreaterThan(0);
      expect(byId.get(id).postMatchReport, id).toBeUndefined();
      expect(isBackgroundCompactResult(byId.get(id)), id).toBe(false);
    }
    expect(isBackgroundCompactResult(byId.get("ucl-lp"))).toBe(true);
  });
});

describe("fase I-A · acta regenerada y save antiguo", () => {
  it("regenera acta/crónica desde lo guardado y marca lo estimado", () => {
    const fixtures = simulateBackgroundMatches(30);
    const withGoals = fixtures.find((f) => f.result.events.length >= 2) ?? fixtures[0];
    const compact = slimBackgroundResult(withGoals.result);
    const names = new Map<string, any>();
    for (const p of [...withGoals.result.homeLineup, ...withGoals.result.awayLineup]) {
      names.set(String(p.id), p);
    }
    const expanded = expandCompactResultForActa({ ...withGoals, result: compact }, (id) =>
      names.get(String(id)),
    );
    expect(expanded.estimatedDetail).toBe(true);
    // Goleadores/asistentes reales, no inventados.
    expect(expanded.events.map((e: any) => e.scorerId)).toEqual(
      withGoals.result.events.map((e: any) => e.scorerId),
    );
    expect(
      expanded.events.every(
        (e: any) => typeof e.scorerName === "string" && e.scorerName.length > 0,
      ),
    ).toBe(true);
    // XI resuelto a snapshots y ratings estimados para todos los participantes.
    expect(expanded.homeLineup).toHaveLength(11);
    expect(expanded.homeLineup[0].name).toBeTruthy();
    expect(expanded.ratings.length).toBeGreaterThanOrEqual(22);
    expect(expanded.ratings.every((r: any) => r.estimated === true)).toBe(true);
    // La crónica (postMatchReport) se regenera determinista sin guardarla.
    const reportA = buildMatchPostReport(withGoals, expanded, {
      homeName: "Local",
      awayName: "Visitante",
    });
    const reportB = buildMatchPostReport(withGoals, expanded, {
      homeName: "Local",
      awayName: "Visitante",
    });
    expect(reportA.signature).toBe(reportB.signature);
    expect(reportA.headline).toContain(
      expanded.homeGoals > expanded.awayGoals
        ? "Local"
        : expanded.awayGoals > expanded.homeGoals
          ? "Visitante"
          : "Empate",
    );
    // resultRatings deriva estimadas solo para compactos; detalle devuelve las reales.
    expect(resultRatings(compact, (id) => names.get(String(id))).length).toBeGreaterThanOrEqual(22);
    expect(resultRatings(withGoals.result)).toBe(withGoals.result.ratings);
  });

  it("save antiguo con detalle en fondo: se recorta al guardar, idempotente y sin perder datos", () => {
    const fixtures = simulateBackgroundMatches(10);
    // Simula el save antiguo: resultado completo + crónica guardada.
    const legacy = fixtures.map((f) => ({
      ...f,
      result: {
        ...f.result,
        postMatchReport: buildMatchPostReport(f, f.result, {
          homeName: "Local",
          awayName: "Visitante",
        }),
      },
    }));
    const once = slimSave(saveWith(legacy));
    const twice = slimSave(once);
    expect(JSON.stringify(twice.fixtures)).toBe(JSON.stringify(once.fixtures));
    const slimFixtures = (once.fixtures as any)["bg-league"] as any[];
    slimFixtures.forEach((f, i) => {
      expect(isBackgroundCompactResult(f.result)).toBe(true);
      expect(f.result.homeGoals).toBe(legacy[i].result.homeGoals);
      expect(f.result.events.length).toBe(legacy[i].result.events.length);
      expect(f.result.homeLineup).toEqual(
        (legacy[i].result.homeStartingLineup ?? legacy[i].result.homeLineup)
          .slice(0, 11)
          .map((p: any) => String(p.id)),
      );
      // Participantes (XI + cambios) recuperables para contadores de partidos.
      const participants = new Set([
        ...f.result.homeLineup,
        ...f.result.awayLineup,
        ...(f.result.substitutions ?? []).map((s: any) => s.playerInId),
      ]);
      const legacyParticipants = new Set(
        [...legacy[i].result.homeLineup, ...legacy[i].result.awayLineup].map((p: any) =>
          String(p.id),
        ),
      );
      expect(participants).toEqual(legacyParticipants);
    });
  });
});
