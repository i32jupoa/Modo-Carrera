/**
 * Velocidad del salto largo (28-12-2026): equivalencia y presupuesto.
 *
 * El salto de Álvaro (359 días en 588,97 s en su pantalla) se perfiló en
 * harness: fondo ~80 s, checkpoints ~58 s y elegir once ~57 s de 223 s.
 * Las optimizaciones (checkpoint cada 30 días en saltos largos y como
 * JSON crudo sin clon profundo, poda exacta de columnas del húngaro,
 * cachés estáticas por equipo) no deben cambiar el once elegido ni
 * dejar competiciones sin cerrar, y un mes de salto debe quedar muy por
 * debajo del presupuesto que antes tardaba septiembre (~185 s).
 *
 * @vitest-environment-options {"storageQuota": 2147483648}
 */
import { describe, expect, it } from "vitest";
import {
  beginSaveBatch,
  checkpointSaveBatchDay,
  completeCompetitionsThroughDate,
  endSaveBatch,
  getStartersWithFormation,
  initializeUserSquadRoles,
  loadSave,
  newSave,
  saveSave,
} from "@/lib/store";
import { addSaveToMultiple, setCurrentSaveId } from "@/lib/savedGames";
import { usePlayersStore } from "@/store/playersStore";
import { simulateMatchFast } from "@/lib/simulation";
import { teamById } from "@/data/teams";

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
    // Igual que en index.tsx: si los pool fallan, la carrera sigue.
  }
  addSaveToMultiple(save);
  saveSave(save);
  usePlayersStore.getState().init();
  return loadSave()!;
}

describe("velocidad salto largo", () => {
  it("plan de once CPU: repara bajas y nunca sirve un sancionado", async () => {
    const save = await seedCareer("ceuta");
    const fixture = (date: string) =>
      ({
        fixtureId: `plan-${date}`,
        opponentId: "ceuta",
        isHome: true,
        competition: "league",
        matchday: 1,
        date,
      }) as never;
    const first = getStartersWithFormation(save, "rma", { fixture: fixture("2026-08-15") });
    expect(first.players).toHaveLength(11);
    const suspendedId = first.players[5].id;
    (save as any).suspensions = {
      rma: [{ playerId: suspendedId, matchdaysRemaining: 1, competition: "league" }],
    };
    const second = getStartersWithFormation(save, "rma", { fixture: fixture("2026-08-22") });
    expect(second.players).toHaveLength(11);
    expect(new Set(second.players.map((p) => p.id)).size).toBe(11);
    expect(second.players.map((p) => p.id)).not.toContain(suspendedId);
  }, 180_000);

  it("detalle de fondo: sin highlights/momentum/timeline, con notas y eventos", async () => {
    const save = await seedCareer("ceuta");
    const home = getStartersWithFormation(save, "rma", {
      fixture: {
        fixtureId: "bg-1",
        opponentId: "bar",
        isHome: true,
        competition: "league",
        matchday: 1,
        date: "2026-08-15",
      } as never,
    });
    const away = getStartersWithFormation(save, "bar", {
      fixture: {
        fixtureId: "bg-1",
        opponentId: "rma",
        isHome: false,
        competition: "league",
        matchday: 1,
        date: "2026-08-15",
      } as never,
    });
    const result = simulateMatchFast(teamById("rma")!, teamById("bar")!, home.players, away.players, {
      detail: "background",
    });
    expect(result.highlights).toEqual([]);
    expect(result.momentumHistory).toEqual([]);
    expect(result.stats?.timeline).toEqual([]);
    expect(result.stats?.home).toBeTruthy();
    expect(result.ratings?.length).toBeGreaterThanOrEqual(22);
    expect(result.mvp).toBeTruthy();
  }, 180_000);

  it("once CPU completo, distinto y determinista en equipos variados", async () => {
    const save = await seedCareer("ceuta");
    for (const teamId of ["rma", "bar", "mci", "liv", "bay", "psg", "int", "aja", "por", "cel"]) {
      const first = getStartersWithFormation(save, teamId, {
        fixture: {
          fixtureId: `speed-${teamId}`,
          opponentId: "ceuta",
          isHome: true,
          competition: "league",
          matchday: 1,
          date: "2026-08-15",
        } as never,
      });
      const second = getStartersWithFormation(save, teamId, {
        fixture: {
          fixtureId: `speed-${teamId}`,
          opponentId: "ceuta",
          isHome: true,
          competition: "league",
          matchday: 1,
          date: "2026-08-15",
        } as never,
      });
      expect(first.players, teamId).toHaveLength(11);
      expect(new Set(first.players.map((p) => p.id)).size, teamId).toBe(11);
      expect(second.players.map((p) => p.id)).toEqual(first.players.map((p) => p.id));
      expect(second.formation).toBe(first.formation);
    }
  }, 180_000);

  it(
    "salto de un mes en modo jump dentro de presupuesto y sin dejar nada vencido",
    async () => {
      await seedCareer("ceuta");
      const target = "2026-09-30";
      beginSaveBatch({ checkpointEveryDays: 30 });
      const startedAt = performance.now();
      let guard = 0;
      while (usePlayersStore.getState().currentDate < target && guard++ < 200) {
        const before = usePlayersStore.getState().currentDate;
        usePlayersStore
          .getState()
          .advanceTime(1, { simulateAllLeagues: true, mode: "jump", targetDate: target });
        usePlayersStore.setState({
          pendingCupDraw: false,
          pendingUclDraw: null,
          pendingDrawQueue: [],
          pendingUserMatch: null,
        } as never);
        if (usePlayersStore.getState().currentDate === before) {
          const todays = usePlayersStore
            .getState()
            .fixtures.filter((fixture) => fixture.date === before && !fixture.isPlayed);
          for (const fixture of todays) {
            usePlayersStore.getState().simulateMatchForCalendarJump(fixture.id);
          }
          usePlayersStore.setState({ pendingUserMatch: null } as never);
          expect(todays.length, `salto detenido en ${before}`).toBeGreaterThan(0);
        }
        checkpointSaveBatchDay();
      }
      const completed = completeCompetitionsThroughDate(loadSave()!, target);
      saveSave(completed);
      expect(endSaveBatch()).toBe(true);
      const elapsedMs = performance.now() - startedAt;
      expect(usePlayersStore.getState().currentDate).toBe(target);
      // Presupuesto holgado para harness compartido: septiembre tardaba
      // ~185 s antes de la optimización de calendario de diciembre.
      expect(elapsedMs).toBeLessThan(120_000);
      const playedCups = Object.values(completed.cupFixtures)
        .flat()
        .filter((fixture: any) => fixture.result).length;
      expect(playedCups).toBeGreaterThan(0);
    },
    300_000,
  );
});
