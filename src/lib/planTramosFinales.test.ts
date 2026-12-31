/**
 * Tu plan manda en los tramos finales al saltar (2026-12-30).
 *
 * Antes, al saltar/simular, el equipo del usuario recibía la postura CPU
 * según el marcador: con repliegue + ritmo pausado se volcaba igual por ir
 * perdiendo (ownXg ×1,43 en el 83') y con presión alta + ritmo alto
 * cerraba igual por ir ganando (oppXg ×0,78). Ahora el plan guardado
 * ancla la postura y el marcador solo la mueve un paso, nunca al extremo
 * contrario; si plan y marcador coinciden, la reacción es la de siempre,
 * y con bloque medio + ritmo normal queda la reacción normal. La CPU
 * rival sigue reaccionando al marcador como siempre.
 *
 * @vitest-environment-options {"storageQuota": 2147483648}
 */
import { afterEach, describe, expect, it } from "vitest";
import { decideCpuSubs, userPlanPosture } from "@/lib/cpuSubs";
import { simulateMatchFast } from "@/lib/simulation";
import { DEFAULT_TACTICS, saveTactics, setBallTempo, setPressing } from "@/lib/teamTactics";
import { initializeUserSquadRoles, loadSave, newSave, saveSave } from "@/lib/store";
import { addSaveToMultiple, setCurrentSaveId } from "@/lib/savedGames";
import { usePlayersStore } from "@/store/playersStore";

const POS = ["GK", "LD", "DFC", "DFC", "LI", "MCD", "MC", "MCO", "ED", "DC", "EI"];
const BENCH = ["GK", "DFC", "LD", "LI", "MCD", "MC", "MCO", "ED", "EI", "DC", "DC", "MC"];
const mk = (id: string, pos: string, rating = 80) =>
  ({
    id, name: id, positions: [pos], rating, potential: rating, age: 26, teamId: "t",
    marketValue: 1, isReal: false, goals: 0, assists: 0, appearances: 0, injuredUntil: 0,
    morale: 70, formHistory: [], energy: 100,
    attributes: { PAC: rating, SHO: rating, PAS: rating, DRI: rating, DEF: rating, PHY: rating },
  }) as any;
const xi = (p: string) => POS.map((pos, i) => mk(`${p}${i}`, pos, 80 + ((i * 7) % 9) - 4));
const bench = (p: string) => BENCH.map((pos, i) => mk(`${p}b${i}`, pos, 76 + (i % 4)));
const team = (id: string) =>
  ({ id, name: id, short: id, city: "", league: "laliga", att: 80, mid: 80, def: 80, stars: [], color: "#000" }) as any;

const originalRandom = Math.random;
afterEach(() => {
  Math.random = originalRandom;
});

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s += 0x6d2b79f5;
    let v = s;
    v = Math.imul(v ^ (v >>> 15), v | 1);
    v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}

const REPLIEGUE = { pressing: "low", ballTempo: "slow" } as const;
const ALTA = { pressing: "high", ballTempo: "high" } as const;
const BLOQUE = { pressing: "mid", ballTempo: "normal" } as const;
const decide = (extra: any) =>
  decideCpuSubs({ minute: 83, active: xi("x"), bench: bench("x"), subsUsed: 2, windowsUsed: 2, ...extra });

describe("tu plan manda en los tramos finales al saltar", () => {
  it("repliegue+pausado perdiendo no se vuelca; presión alta+alto ganando no cierra", () => {
    expect(userPlanPosture(REPLIEGUE)).toBe("defend");
    expect(userPlanPosture(ALTA)).toBe("attack");
    expect(userPlanPosture(BLOQUE)).toBe("balanced");

    const replieguePerdiendo = decide({ scoreDiff: -1, userPlan: REPLIEGUE });
    expect(replieguePerdiendo.posture).toBe("balanced");
    expect(replieguePerdiendo.ownXg).toBeLessThan(1.1);
    expect(replieguePerdiendo.reason).toContain("Según tu plan");
    expect(replieguePerdiendo.subs.every((s) => s.reason !== "Se vuelca a por el empate")).toBe(true);

    const altaGanando = decide({ scoreDiff: 1, userPlan: ALTA });
    expect(altaGanando.posture).toBe("balanced");
    expect(altaGanando.oppXg).toBeGreaterThan(0.9);
    expect(altaGanando.reason).toContain("Según tu plan");
    expect(altaGanando.subs.every((s) => s.reason !== "Cierra el partido")).toBe(true);

    // Ni en eliminatoria decisiva ni perdiendo el global se pasa del plan.
    expect(decide({ scoreDiff: 0, decisiveDraw: true, userPlan: REPLIEGUE }).posture).toBe("balanced");
    expect(decide({ scoreDiff: 1, aggregateDiff: -2, userPlan: REPLIEGUE }).posture).toBe("balanced");
    expect(decide({ scoreDiff: -1, aggregateDiff: 2, userPlan: ALTA }).posture).toBe("balanced");
  });

  it("si plan y marcador coinciden, reacción de siempre; bloque medio, reacción normal; CPU intacta", () => {
    const altaPerdiendo = decide({ scoreDiff: -1, userPlan: ALTA });
    expect(altaPerdiendo.posture).toBe("attack");
    expect(altaPerdiendo.ownXg).toBeGreaterThan(1.25);

    const repliegueGanando = decide({ scoreDiff: 1, userPlan: REPLIEGUE });
    expect(repliegueGanando.posture).toBe("defend");
    expect(repliegueGanando.oppXg).toBeLessThan(0.85);

    expect(decide({ scoreDiff: -1, userPlan: BLOQUE }).posture).toBe("attack");
    expect(decide({ scoreDiff: 1, userPlan: BLOQUE }).posture).toBe("defend");

    // Sin plan de usuario (CPU rival): exactamente como antes.
    const cpuPerdiendo = decide({ scoreDiff: -1 });
    expect(cpuPerdiendo.posture).toBe("attack");
    expect(cpuPerdiendo.ownXg).toBeGreaterThan(1.25);
    const cpuGanando = decide({ scoreDiff: 1 });
    expect(cpuGanando.posture).toBe("defend");
    expect(cpuGanando.oppXg).toBeLessThan(0.85);
  });

  it("simulación sembrada: cero cambios de volcarse con repliegue y cero de cerrar con presión alta", () => {
    const plans: Record<string, any> = {
      repliegue: setBallTempo(setPressing(DEFAULT_TACTICS, "low"), "slow"),
      bloque: { ...DEFAULT_TACTICS, aiManaged: false },
      alta: setBallTempo(setPressing(DEFAULT_TACTICS, "high"), "high"),
    };
    const stats: Record<string, any> = {};
    for (const [name, tactics] of Object.entries(plans)) {
      Math.random = seeded(20261230);
      const n = 1500;
      let pts = 0, userAttack = 0, userDefend = 0, rivalAttack = 0, rivalDefend = 0;
      let loseN = 0, loseGoals = 0, winN = 0, winConceded = 0;
      for (let i = 0; i < n; i++) {
        const r = simulateMatchFast(team("h"), team("a"), xi("h"), xi("a"), {
          homeBench: bench("h"), awayBench: bench("a"), homeTactics: tactics,
        });
        pts += r.homeGoals > r.awayGoals ? 3 : r.homeGoals === r.awayGoals ? 1 : 0;
        const diff82 =
          r.events.filter((e) => e.minute <= 82 && e.team === "home").length -
          r.events.filter((e) => e.minute <= 82 && e.team === "away").length;
        if (diff82 === -1) {
          loseN++;
          loseGoals += r.events.filter((e) => e.minute >= 83 && e.team === "home").length;
        }
        if (diff82 === 1) {
          winN++;
          winConceded += r.events.filter((e) => e.minute >= 83 && e.team === "away").length;
        }
        for (const s of r.substitutions ?? []) {
          if (s.team === "home") {
            if (s.posture === "attack") userAttack++;
            if (s.posture === "defend") userDefend++;
          } else {
            if (s.posture === "attack") rivalAttack++;
            if (s.posture === "defend") rivalDefend++;
          }
        }
      }
      stats[name] = { pts: pts / n, userAttack, userDefend, rivalAttack, rivalDefend,
        loseGoals: loseGoals / loseN, winConceded: winConceded / winN };
    }
    // El plan manda: nunca la postura contraria a tu plan.
    expect(stats.repliegue.userAttack).toBe(0);
    expect(stats.alta.userDefend).toBe(0);
    // El rival CPU sigue volcándose y cerrando según el marcador.
    for (const name of Object.keys(plans)) {
      expect(stats[name].rivalAttack).toBeGreaterThan(500);
      expect(stats[name].rivalDefend).toBeGreaterThan(500);
      // Sin dominador: todos en banda razonable de puntos con onces iguales.
      expect(stats[name].pts).toBeGreaterThan(1.15);
      expect(stats[name].pts).toBeLessThan(1.75);
    }
    // Consecuencia visible del plan en el tramo final.
    expect(stats.repliegue.loseGoals).toBeLessThan(stats.alta.loseGoals);
    expect(stats.alta.winConceded).toBeGreaterThan(stats.repliegue.winConceded);
  }, 180_000);

  it("camino exacto de salto: con repliegue guardado, tu equipo no se vuelca en el partido registrado", async () => {
    localStorage.clear();
    setCurrentSaveId(null);
    usePlayersStore.getState().clear();
    usePlayersStore.getState().resetAllStats();
    usePlayersStore.getState().init();
    const save = initializeUserSquadRoles(newSave("ceuta"));
    try {
      const { ensurePoolSquadsForSave } = await import("@/lib/poolSquads");
      ensurePoolSquadsForSave(save);
    } catch {
      // Igual que en index.tsx.
    }
    addSaveToMultiple(save);
    saveSave(save);
    usePlayersStore.getState().init();
    saveTactics("ceuta", setBallTempo(setPressing(DEFAULT_TACTICS, "low"), "slow"));

    const fixture = usePlayersStore
      .getState()
      .fixtures.find((f: any) => !f.isPlayed && (f.homeTeam === "ceuta" || f.awayTeam === "ceuta")) as any;
    expect(fixture).toBeTruthy();
    expect(usePlayersStore.getState().simulateMatchForCalendarJump(fixture.id)).toBe(true);

    const official = loadSave() as any;
    const played = (official.fixtures[official.myLeague] as any[]).find((f) => f.id === fixture.id);
    expect(played?.result).toBeTruthy();
    const userSide = fixture.homeTeam === "ceuta" ? "home" : "away";
    const userSubs = (played.result.substitutions ?? []).filter((s: any) => s.team === userSide);
    expect(userSubs.length).toBeGreaterThan(0);
    expect(userSubs.every((s: any) => s.posture !== "attack")).toBe(true);
    expect(userSubs.every((s: any) => s.reason !== "Se vuelca a por el empate")).toBe(true);
  }, 180_000);
});
