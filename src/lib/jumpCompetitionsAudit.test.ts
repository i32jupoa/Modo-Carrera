/**
 * Auditoría 19-12-2026: misma clase de fallo que la copa parada en octavos
 * al simular hasta el 25 de junio, buscada en los sistemas análogos que la
 * tercera corrección de copa no cubrió.
 *
 * Antes del arreglo, reproducido por el camino real:
 * - Salto de calendario con el Ceuta vivo en el playoff de ascenso:
 *   52 partidos de playoff, 50 jugados y solo los 2 del Ceuta sin jugar
 *   con fecha pasada al llegar al 25 de junio (el playoff del usuario se
 *   excluía siempre, también en modo jump).
 * - «Saltar al final» con el Madrid: Champions ni sorteada (0 partidos),
 *   Libertadores 0/96, fase L 0/33 y 0/15 campeones; solo se cerraban
 *   liga y copas nacionales.
 * - Sorteo de Champions/Europa/Conference y ceremonias continentales con
 *   el usuario vivo: advanceTime los re-encolaba cada día del salto sin
 *   aplicarlos; dependían del resolvedor del calendario.
 * - Partido continental/fase L en la propia fecha destino del salto:
 *   el pipeline lo saltaba y el resolvedor no conoce esas competiciones.
 *
 * La garantía compartida es completeCompetitionsThroughDate (cierre del
 * salto en Calendario y «saltar al final» en Temporada) más el sorteo
 * automático y el playoff del usuario incluido en advanceTime modo jump.
 * En avance normal la ceremonia sigue bloqueando.
 */
import { describe, expect, it } from "vitest";
import {
  advanceMatchdayLayered,
  completeCompetitionsThroughDate,
  loadSave,
  newSave,
  saveSave,
  simulateNationalCupsThroughDate,
  type SaveGame,
} from "@/lib/store";
import { usePlayersStore } from "@/store/playersStore";
import { getDomesticPlayoffCalendar } from "@/lib/season/calendarFactory";

function jumpLoop(targetDate: string, maxDays: number) {
  let guard = 0;
  while (usePlayersStore.getState().currentDate < targetDate && guard++ < maxDays) {
    const before = usePlayersStore.getState().currentDate;
    usePlayersStore
      .getState()
      .advanceTime(1, { simulateAllLeagues: true, mode: "jump", targetDate });
    // El calendario limpia la cola de sorteos al cerrar cada día.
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
      if (todays.length === 0) throw new Error(`Salto detenido en ${before}`);
    }
  }
}

describe("auditoría salto · competiciones análogas a la copa", () => {
  it(
    "Ceuta vivo en playoff de ascenso: salto al 25 de junio lo juega todo",
    () => {
      localStorage.clear();
      localStorage.setItem("fcsim:save:current", "jump-audit-playoff");
      let save = newSave("ceuta") as SaveGame & Record<string, any>;
      const calendar = getDomesticPlayoffCalendar(2026);
      const mk = (
        id: string,
        leg: number,
        date: string,
        homeId: string,
        awayId: string,
      ) => ({
        id,
        competition: "cup",
        league: "laliga2",
        matchday: 1,
        date,
        homeId,
        awayId,
        round: "semifinal",
        promotionPlayoff: {
          country: "España",
          seasonStartYear: 2026,
          tieId: "es-semifinal-ceuta",
          stage: "semifinal",
          leg,
          homeSeed: 3,
          awaySeed: 6,
          tiebreak: "advantage",
        },
      });
      save.cupFixtures = {
        ...save.cupFixtures,
        laliga2: [
          ...(save.cupFixtures.laliga2 ?? []),
          mk("audit-sf1", 1, calendar.semifinalLeg1, "racing", "ceuta"),
          mk("audit-sf2", 2, calendar.semifinalLeg2, "ceuta", "racing"),
        ],
      } as SaveGame["cupFixtures"];
      const startDate = "2027-05-20";
      save = { ...save, currentDate: startDate };
      saveSave(save);
      usePlayersStore.setState({
        currentDate: startDate,
        fixtures: [],
        myTeamId: "ceuta",
        pendingCupDraw: false,
        pendingUclDraw: null,
        pendingDrawQueue: [],
        pendingUserMatch: null,
      } as never);

      jumpLoop("2027-06-25", 80);
      expect(usePlayersStore.getState().currentDate).toBe("2027-06-25");

      // Cierre del salto, como hace Calendario antes del commit final.
      const completed = completeCompetitionsThroughDate(loadSave()!, "2027-06-25");
      const playoffs = Object.values(completed.cupFixtures)
        .flat()
        .filter((fixture: any) => fixture.promotionPlayoff);
      expect(playoffs.length).toBeGreaterThan(40);
      expect(playoffs.every((fixture: any) => fixture.result)).toBe(true);
      const ceutaTies = playoffs.filter(
        (fixture: any) => fixture.homeId === "ceuta" || fixture.awayId === "ceuta",
      );
      expect(ceutaTies.length).toBeGreaterThanOrEqual(2);
      expect(ceutaTies.every((fixture: any) => fixture.result)).toBe(true);
    },
    300_000,
  );

  it(
    "sorteo de Champions con el Madrid vivo: en salto se hace solo, sin re-encolar",
    () => {
      localStorage.clear();
      localStorage.setItem("fcsim:save:current", "jump-audit-ucl-draw");
      const save = { ...newSave("rma"), currentDate: "2026-08-24" } as SaveGame;
      saveSave(save);
      usePlayersStore.setState({
        currentDate: "2026-08-24",
        fixtures: [],
        myTeamId: "rma",
        pendingCupDraw: false,
        pendingUclDraw: "league",
        pendingDrawQueue: ["league"],
        pendingUserMatch: null,
      } as never);

      jumpLoop("2026-08-28", 10);
      const after = loadSave()!;
      expect(after.ucl?.participants).toContain("rma");
      expect(after.ucl?.drawState.leagueDone).toBe(true);
      expect(
        (after.uclFixtures ?? []).filter((fixture) => fixture.round?.startsWith("Jornada")),
      ).toHaveLength(144);
    },
    300_000,
  );

  it("avance normal con ceremonia pendiente sigue bloqueando", () => {
    localStorage.clear();
    localStorage.setItem("fcsim:save:current", "jump-audit-normal");
    const save = { ...newSave("rma"), currentDate: "2026-08-24" } as SaveGame;
    saveSave(save);
    usePlayersStore.setState({
      currentDate: "2026-08-24",
      fixtures: [],
      myTeamId: "rma",
      pendingCupDraw: false,
      pendingUclDraw: "league",
      pendingDrawQueue: ["league"],
      pendingUserMatch: null,
    } as never);
    expect(usePlayersStore.getState().advanceTime(1)).toBe(0);
    expect(usePlayersStore.getState().currentDate).toBe("2026-08-24");
  }, 120_000);

  it(
    "partido fase L en la fecha destino del salto también se juega",
    () => {
      const save = newSave("rma");
      const first = [...(save.faseL?.fixtures ?? [])]
        .filter((fixture) => fixture.date)
        .sort((a, b) => String(a.date).localeCompare(String(b.date)))[0];
      expect(first?.date).toBeTruthy();
      const completed = completeCompetitionsThroughDate(save, first.date!);
      const played = completed.faseL!.fixtures.find((fixture) => fixture.id === first.id);
      expect(played?.result).toBeTruthy();
    },
    300_000,
  );

  it(
    "«saltar al final» con el Madrid cierra Europa, continental, supercopas y playoffs",
    async () => {
      localStorage.clear();
      localStorage.setItem("fcsim:save:current", "jump-audit-end");
      let cur: SaveGame & Record<string, any> = newSave("rma");
      saveSave(cur);
      const total = Math.max(
        ...(cur.fixtures[cur.myLeague] ?? []).map((fixture) => fixture.matchday),
      );
      let safety = 0;
      // Mismo camino que simulateUntilEnd en Temporada.
      while (cur.currentMatchday[cur.myLeague] <= total && safety < 100) {
        cur = await advanceMatchdayLayered(cur);
        const leagueDates = (cur.fixtures?.[cur.myLeague] ?? [])
          .filter((fixture) => fixture.result)
          .map((fixture) => fixture.date)
          .filter((date): date is string => typeof date === "string")
          .sort();
        const cupCutoff = leagueDates.at(-1);
        if (cupCutoff) cur = simulateNationalCupsThroughDate(cur, cupCutoff, true);
        safety += 1;
      }
      cur = completeCompetitionsThroughDate(cur, "2027-06-25");

      // Europa: sorteo y partidos del usuario vivo, y las dos competiciones
      // sin el Madrid también terminan con campeón.
      expect(cur.uclChampion).toBeTruthy();
      expect(cur.uelChampion).toBeTruthy();
      expect(cur.ueclChampion).toBeTruthy();
      for (const list of [cur.uclFixtures, cur.uelFixtures, cur.ueclFixtures]) {
        expect(list?.length).toBeGreaterThan(100);
        expect(list!.every((fixture: any) => fixture.result)).toBe(true);
      }
      // Continental sin el Madrid: campeón igual.
      expect(cur.libertadores?.champion).toBeTruthy();
      expect(cur.sudamericana?.champion).toBeTruthy();
      expect(cur.afc?.champion).toBeTruthy();
      for (const list of [cur.libertadoresFixtures, cur.sudamericanaFixtures, cur.afcFixtures]) {
        expect(list!.every((fixture: any) => fixture.result)).toBe(true);
      }
      // Fase L: previas, supercopas (incl. España con semis sorteadas y el
      // Madrid vivo), Concacaf e Intercontinental, todo con campeón.
      const faseL = Object.values(cur.faseL!.competitions) as any[];
      expect(faseL.length).toBeGreaterThanOrEqual(15);
      expect(faseL.every((comp) => comp.champion)).toBe(true);
      expect(faseL.find((comp) => comp.id === "supercopa-es")?.champion).toBeTruthy();
      expect(faseL.find((comp) => comp.kind === "clubworld")?.champion).toBeTruthy();
      expect(cur.faseL!.fixtures.every((fixture: any) => fixture.result)).toBe(true);
      // Playoffs de ascenso/descenso generados y jugados enteros.
      const playoffs = Object.values(cur.cupFixtures)
        .flat()
        .filter((fixture: any) => fixture.promotionPlayoff);
      expect(playoffs.length).toBeGreaterThan(0);
      expect(playoffs.every((fixture: any) => fixture.result)).toBe(true);
    },
    300_000,
  );
});
