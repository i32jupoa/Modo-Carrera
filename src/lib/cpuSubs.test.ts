import { afterEach, describe, expect, it } from "vitest";
import { cpuPostureFor, decideCpuSubs } from "@/lib/cpuSubs";
import { simulateMatchFast } from "@/lib/simulation";

const POS = ["GK", "LD", "DFC", "DFC", "LI", "MCD", "MC", "MCO", "ED", "DC", "EI"];
const BENCH = ["GK", "DFC", "LD", "LI", "MCD", "MC", "MCO", "ED", "EI", "DC", "DC", "MC"];
const mk = (id: string, pos: string, rating = 80, extra: any = {}) =>
  ({
    id, name: id, positions: [pos], rating, potential: rating, age: 26, teamId: "t",
    marketValue: 1, isReal: false, goals: 0, assists: 0, appearances: 0, injuredUntil: 0,
    morale: 70, formHistory: [], energy: 100,
    attributes: { PAC: rating, SHO: rating, PAS: rating, DRI: rating, DEF: rating, PHY: rating },
    ...extra,
  }) as any;
const xi = () => POS.map((p, i) => mk(`x${i}`, p, 80 + ((i * 7) % 9) - 4));
const bench = () => BENCH.map((p, i) => mk(`b${i}`, p, 76 + (i % 4)));
const originalRandom = Math.random;
afterEach(() => { Math.random = originalRandom; });

describe("cambios CPU inteligentes", () => {
  it("postura según marcador, minuto y global", () => {
    expect(cpuPostureFor({ minute: 83, scoreDiff: -1 }).posture).toBe("attack");
    expect(cpuPostureFor({ minute: 83, scoreDiff: 1 }).posture).toBe("defend");
    expect(cpuPostureFor({ minute: 58, scoreDiff: 0 }).posture).toBe("balanced");
    // Vuelta: gana el partido 1-0 pero pierde el global por 2.
    expect(cpuPostureFor({ minute: 83, scoreDiff: 1, aggregateDiff: -2 }).posture).toBe("attack");
    expect(cpuPostureFor({ minute: 83, scoreDiff: 0, decisiveDraw: true }).posture).toBe("attack");
  });

  it("perdiendo tarde mete ataque y no quita delanteros; ganando mete cierre", () => {
    const losing = decideCpuSubs({ minute: 83, scoreDiff: -1, active: xi(), bench: bench(), subsUsed: 2, windowsUsed: 2 });
    expect(losing.posture).toBe("attack");
    expect(losing.ownXg).toBeGreaterThan(1.25);
    expect(losing.oppXg).toBeGreaterThan(1.1);
    expect(losing.subs.length).toBeGreaterThan(0);
    expect(losing.subs.every((s) => ["DC", "ED", "EI", "MCO"].includes(s.playerIn.positions[0]))).toBe(true);
    expect(losing.subs.some((s) => s.playerOut.positions[0] === "DC")).toBe(false);

    const winning = decideCpuSubs({ minute: 83, scoreDiff: 1, active: xi(), bench: bench(), subsUsed: 2, windowsUsed: 2 });
    expect(winning.posture).toBe("defend");
    expect(winning.oppXg).toBeLessThan(0.85);
    expect(winning.subs.every((s) => ["DFC", "MCD", "LD", "LI", "MC"].includes(s.playerIn.positions[0]))).toBe(true);
  });

  it("protege amonestado y recién vuelto, refuerza banda y respeta límites", () => {
    const active = xi();
    active[5] = mk("x5", "MCD", 88, { relapseRisk: 0.16 });
    active[2] = mk("x2", "DFC", 90);
    const d = decideCpuSubs({
      minute: 72, scoreDiff: 0, active, bench: bench(), subsUsed: 1, windowsUsed: 1,
      bookedIds: new Set(["x2"]), threatenedSide: "left",
    });
    expect(d.subs.some((s) => s.playerOut.id === "x5")).toBe(true);
    const capped = decideCpuSubs({ minute: 83, scoreDiff: -2, active: xi(), bench: bench(), subsUsed: 5, windowsUsed: 3 });
    expect(capped.subs).toHaveLength(0);
    expect(capped.posture).toBe("attack");
  });

  it("distribución realista y reacción medible en 2.500 partidos", () => {
    let state = 20261229 >>> 0;
    Math.random = () => {
      state += 0x6d2b79f5;
      let v = state;
      v = Math.imul(v ^ (v >>> 15), v | 1);
      v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
      return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
    };
    const team = (id: string) => ({ id, name: id, short: id, city: "", league: "laliga", att: 80, mid: 80, def: 80, stars: [], color: "#000" }) as any;
    const H = { xi: xi(), bench: bench() };
    const A = { xi: POS.map((p, i) => mk(`a${i}`, p, 80 + ((i * 7) % 9) - 4)), bench: BENCH.map((p, i) => mk(`ab${i}`, p, 76 + (i % 4))) };
    let goals = 0, draws = 0, subs = 0, trailN = 0, trailGoals = 0, attackSubs = 0, defendSubs = 0;
    const n = 2500;
    for (let i = 0; i < n; i++) {
      const r = simulateMatchFast(team("h"), team("a"), H.xi, A.xi, { homeBench: H.bench, awayBench: A.bench });
      goals += r.homeGoals + r.awayGoals;
      if (r.homeGoals === r.awayGoals) draws++;
      subs += r.substitutions?.length ?? 0;
      attackSubs += (r.substitutions ?? []).filter((s) => s.posture === "attack").length;
      defendSubs += (r.substitutions ?? []).filter((s) => s.posture === "defend").length;
      for (const side of ["home", "away"] as const) {
        const diff70 = r.events.filter((e) => e.minute < 70 && e.team === side).length - r.events.filter((e) => e.minute < 70 && e.team !== side).length;
        if (diff70 === -1) { trailN++; trailGoals += r.events.filter((e) => e.minute >= 70 && e.team === side).length; }
      }
      for (const s of r.substitutions ?? []) {
        if (s.posture) expect(s.minute).toBeGreaterThanOrEqual(58);
        expect(s.playerInId).not.toBe(s.playerOutId);
      }
      for (const side of ["home", "away"] as const) {
        expect((r.substitutions ?? []).filter((s) => s.team === side).length).toBeLessThanOrEqual(6);
      }
    }
    expect(goals / n).toBeGreaterThan(2.45);
    expect(goals / n).toBeLessThan(3.05);
    expect(draws / n).toBeGreaterThan(0.19);
    expect(draws / n).toBeLessThan(0.32);
    expect(subs / n / 2).toBeGreaterThan(3);
    expect(subs / n / 2).toBeLessThan(4.4);
    expect(attackSubs).toBeGreaterThan(200);
    expect(defendSubs).toBeGreaterThan(200);
    // Antes (mismo método/semilla, 4.000 partidos): 0,523 goles desde el 70'
    // perdiendo por uno. Ahora debe notarse sin remontar siempre.
    expect(trailGoals / trailN).toBeGreaterThan(0.5);
    expect(trailGoals / trailN).toBeLessThan(0.68);
  }, 120_000);
});
