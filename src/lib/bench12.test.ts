/**
 * Los 12 suplentes de verdad en simulados (29-12-2026): Álvaro convoca 12,
 * pero en partidos simulados solo existían los 7 primeros del banquillo y
 * ese orden ni se veía en Dirección de equipo. Un jugador clave colocado
 * en el puesto 9 nunca podía entrar al saltar/simular.
 *
 * @vitest-environment-options {"storageQuota": 2147483648}
 */
import { describe, expect, it } from "vitest";
import {
  getBenchForTeam,
  getCalendarMatchTeamData,
  initializeUserSquadRoles,
  loadSave,
  newSave,
  saveSave,
} from "@/lib/store";
import { addSaveToMultiple, setCurrentSaveId } from "@/lib/savedGames";
import { usePlayersStore } from "@/store/playersStore";
import { decideCpuSubs } from "@/lib/cpuSubs";
import { simulateMatchFast } from "@/lib/simulation";

async function seedCareer(team: string) {
  localStorage.clear();
  setCurrentSaveId(null);
  usePlayersStore.getState().clear();
  usePlayersStore.getState().resetAllStats();
  usePlayersStore.getState().init();
  const save = initializeUserSquadRoles(newSave(team));
  try {
    const { ensurePoolSquadsForSave } = await import("@/lib/poolSquads");
    ensurePoolSquadsForSave(save);
  } catch {
    // Igual que en index.tsx.
  }
  addSaveToMultiple(save);
  saveSave(save);
  usePlayersStore.getState().init();
  return loadSave()!;
}

const mk = (id: string, positions: string[], rating: number) =>
  ({
    id, name: id, positions, rating, potential: rating, age: 25, teamId: "t",
    marketValue: 1, isReal: false, goals: 0, assists: 0, appearances: 0,
    injuredUntil: 0, morale: 70, formHistory: [], energy: 100,
    attributes: { PAC: rating, SHO: rating, PAS: rating, DRI: rating, DEF: rating, PHY: rating },
  }) as never;

describe("los 12 suplentes existen en simulados", () => {
  it("salto de liga: banquillo guardado de 12 entero y en orden, clave en el puesto 9", async () => {
    const save: any = await seedCareer("ceuta");
    const xi: string[] = save.lineups.ceuta;
    expect(xi).toHaveLength(11);
    const squad = usePlayersStore.getState().getSimSquad("ceuta");
    const rest = squad.filter((p) => !xi.includes(p.id));
    // Clave: mejor delantero fuera del once, colocado en el puesto 9 (índice 8).
    const key = [...rest]
      .filter((p) => p.positions?.some((x) => ["DC", "ED", "EI"].includes(x)))
      .sort((a, b) => b.rating - a.rating)[0];
    expect(key).toBeTruthy();
    const fillers = rest
      .filter((p) => p.id !== key.id)
      .sort((a, b) => a.rating - b.rating)
      .slice(0, 11);
    const bench = [...fillers.slice(0, 8), key, ...fillers.slice(8)].map((p) => p.id);
    expect(bench).toHaveLength(12);
    expect(bench[8]).toBe(key.id);
    save.substitutes = { ...(save.substitutes ?? {}), ceuta: bench };
    saveSave(save);

    const data = getCalendarMatchTeamData(save, "ceuta", {
      id: "bench12-league-1",
      homeTeam: "ceuta",
      awayTeam: "rma",
      matchday: 1,
      date: "2026-08-15",
    });
    expect(data.players.map((p) => p.id)).toEqual(xi);
    // Los 12 convocados, en el orden guardado: el clave del puesto 9 existe.
    expect(data.bench.map((p) => p.id)).toEqual(bench);
  }, 180_000);

  it("CPU: su banquillo simulado también es de 12", async () => {
    const save: any = await seedCareer("ceuta");
    const data = getCalendarMatchTeamData(save, "rma", {
      id: "bench12-cpu-1",
      homeTeam: "rma",
      awayTeam: "ceuta",
      matchday: 1,
      date: "2026-08-15",
    });
    expect(data.bench).toHaveLength(12);
    expect(data.bench.some((p) => p.positions?.includes("GK"))).toBe(true);
    const cupBench = getBenchForTeam(save, "rma", data.players, "cup", "2026-09-15");
    expect(cupBench).toHaveLength(12);
  }, 180_000);

  it("cambios al simular: el clave del puesto 9 puede entrar perdiendo tarde", () => {
    const active = [
      mk("gk", ["GK"], 80),
      mk("d1", ["LD"], 78), mk("d2", ["DFC"], 78), mk("d3", ["DFC"], 78), mk("d4", ["LI"], 78),
      mk("m1", ["MD"], 78), mk("m2", ["MC"], 78), mk("m3", ["MC"], 78), mk("m4", ["MI"], 78),
      mk("f1", ["DC"], 78), mk("f2", ["DC"], 78),
    ];
    const bench = [
      mk("b1", ["DFC"], 70), mk("b2", ["MC"], 70), mk("b3", ["LD"], 70), mk("b4", ["MC"], 70),
      mk("b5", ["DFC"], 70), mk("b6", ["MI"], 70), mk("b7", ["MD"], 70), mk("b8", ["MC"], 70),
      mk("clave", ["DC"], 88),
      mk("b10", ["DFC"], 70), mk("b11", ["MC"], 70), mk("b12", ["GK"], 75),
    ];
    const decision = decideCpuSubs({
      minute: 83, scoreDiff: -1, active: active as never, bench: bench as never,
      subsUsed: 0, windowsUsed: 0,
    });
    expect(decision.subs.map((s) => s.playerIn.id)).toContain("clave");
  });

  it("racha simulada: el clave del puesto 9 suma minutos; recortado a 7, cero", () => {
    const POS = ["GK", "LD", "DFC", "DFC", "LI", "MCD", "MC", "MCO", "ED", "DC", "EI"];
    const xi = POS.map((pos, i) => mk(`x${i}`, [pos], 80));
    const bench = [
      mk("b1", ["DFC"], 72), mk("b2", ["MC"], 72), mk("b3", ["LD"], 72), mk("b4", ["MC"], 72),
      mk("b5", ["DFC"], 72), mk("b6", ["MI"], 72), mk("b7", ["MD"], 72), mk("b8", ["MC"], 72),
      mk("clave", ["DC"], 88),
      mk("b10", ["DFC"], 72), mk("b11", ["MC"], 72), mk("b12", ["GK"], 75),
    ];
    const team = (id: string) =>
      ({ id, name: id, short: id, city: "", league: "laliga", att: 80, mid: 80, def: 80, stars: [], color: "#000" }) as never;
    const minutesFor = (homeBench: never[]) => {
      let state = 20261229 >>> 0;
      const original = Math.random;
      Math.random = () => {
        state += 0x6d2b79f5;
        let v = state;
        v = Math.imul(v ^ (v >>> 15), v | 1);
        v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
        return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
      };
      let minutes = 0;
      let appearances = 0;
      try {
        for (let i = 0; i < 500; i++) {
          const r: any = simulateMatchFast(team("h"), team("a"), xi as never, xi as never, {
            homeBench,
            awayBench: bench.map((p: any) => ({ ...p, id: `a-${p.id}` })) as never,
          });
          const entry = (r.substitutions ?? []).find(
            (sub: any) => sub.team === "home" && sub.playerInId === "clave",
          );
          if (entry) {
            minutes += Math.max(0, 90 - entry.minute);
            appearances++;
          }
        }
      } finally {
        Math.random = original;
      }
      return { minutes, appearances };
    };
    const before = minutesFor(bench.slice(0, 7) as never);
    const after = minutesFor(bench as never);
    // Antes: el puesto 9 no existía en el simulado. Después: entra de verdad.
    expect(before.minutes).toBe(0);
    expect(after.appearances).toBeGreaterThan(100);
    expect(after.minutes).toBeGreaterThan(1000);
  }, 120_000);

  it("el orden manda entre parecidos: a igualdad, entra el que va antes en el banquillo", () => {
    const active = [
      mk("gk", ["GK"], 80),
      mk("d1", ["LD"], 78), mk("d2", ["DFC"], 78), mk("d3", ["DFC"], 78), mk("d4", ["LI"], 78),
      mk("m1", ["MD"], 78), mk("m2", ["MC"], 78), mk("m3", ["MC"], 78), mk("m4", ["MI"], 78),
      mk("f1", ["DC"], 78), mk("f2", ["DC"], 78),
    ];
    // Dos delanteros idénticos: el primero del banquillo debe entrar antes
    // que el noveno, aunque el ruido de semilla favorezca al noveno un poco.
    const bench = [
      mk("primero", ["DC"], 80),
      mk("b2", ["MC"], 70), mk("b3", ["LD"], 70), mk("b4", ["MC"], 70),
      mk("b5", ["DFC"], 70), mk("b6", ["MI"], 70), mk("b7", ["MD"], 70), mk("b8", ["MC"], 70),
      mk("noveno", ["DC"], 80),
      mk("b10", ["DFC"], 70), mk("b11", ["MC"], 70), mk("b12", ["GK"], 75),
    ];
    const decision = decideCpuSubs({
      minute: 83, scoreDiff: -1, active: active as never, bench: bench as never,
      subsUsed: 3, windowsUsed: 2,
      seedNoise: (id) => (id === "noveno" ? 0.4 : 0),
    });
    expect(decision.subs).toHaveLength(1);
    expect(decision.subs[0].playerIn.id).toBe("primero");
  });
});
