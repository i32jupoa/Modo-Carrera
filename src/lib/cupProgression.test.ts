/**
 * Regresión 18-12-2026: las copas nacionales se paraban en dieciseisavos.
 * Si el club del usuario caía, nadie sorteaba la siguiente ronda de su
 * país y la puerta global bloqueaba también al resto. La copa del país
 * del usuario se sortea sola cuando su club ya no está en el sorteo, y
 * entera en simulación completa; un save parado en octavos se reanuda.
 */
import { describe, expect, it } from "vitest";
import {
  advanceNationalCupsToDate,
  autoDrawForeignCups,
  completeNationalCupsThroughDate,
  loadSave,
  newSave,
  saveSave,
  simulateNationalCupsThroughDate,
  type SaveGame,
} from "@/lib/store";
import { usePlayersStore } from "@/store/playersStore";
import { getCupStructureForCountry } from "@/lib/cups";
import { nationalCupStartForSeason } from "@/lib/calendarRules";
import { LEAGUES, getPrimaryLeagueForCountry, type LeagueId } from "@/data/teams";
import { ensurePromotionPlayoffFixtures } from "@/lib/season/promotionPlayoffs";
import type { Fixture } from "@/lib/season";

const SEASON_YEAR = 2026;

function primaryLeagues(): LeagueId[] {
  const countries = [...new Set(Object.values(LEAGUES).map((league) => league.country))];
  return countries
    .map((country) => getPrimaryLeagueForCountry(country))
    .filter((league): league is LeagueId => Boolean(league));
}

function emptySave(): SaveGame {
  const cupFixtures: Record<string, Fixture[]> = {};
  const cupChampion: Record<string, string | null> = {};
  for (const league of primaryLeagues()) {
    cupFixtures[league] = [];
    cupChampion[league] = null;
  }
  return {
    myTeamId: "rma",
    myLeague: "laliga",
    season: "2026/27",
    fixtures: {},
    standings: {},
    currentMatchday: {},
    cupFixtures,
    cupChampion,
    cupDrawPending: null,
    pendingBackgroundSims: [],
  } as unknown as SaveGame;
}

function dateAtOffset(offset: number): string {
  const start = new Date(`${nationalCupStartForSeason(SEASON_YEAR)}T00:00:00Z`);
  return new Date(start.getTime() + offset * 86400000).toISOString().slice(0, 10);
}

function playAllPending(save: SaveGame, userLoses = false): SaveGame {
  const cupFixtures: Record<string, Fixture[]> = {};
  for (const [league, list] of Object.entries(save.cupFixtures)) {
    if (!Array.isArray(list)) continue;
    cupFixtures[league] = list.map((fixture) => {
      if (fixture.result || fixture.promotionPlayoff) return fixture;
      const userHome = fixture.homeId === save.myTeamId;
      const userAway = fixture.awayId === save.myTeamId;
      // Local gana 2-0 salvo que el usuario pierda su eliminatoria.
      const homeGoals = userLoses && userHome ? 0 : 2;
      const awayGoals = userLoses && userAway ? 0 : userLoses && userHome ? 2 : 0;
      return {
        ...fixture,
        result: { homeGoals, awayGoals },
      } as Fixture;
    });
  }
  return { ...save, cupFixtures } as SaveGame;
}

function roundsOf(save: SaveGame, league: LeagueId): string[] {
  return [
    ...new Set(
      (save.cupFixtures[league] ?? [])
        .filter((fixture) => !fixture.promotionPlayoff)
        .map((fixture) => fixture.round),
    ),
  ];
}

/** Avanza sorteos por fecha jugando cada ronda; devuelve el save final. */
function runCupSeason(save: SaveGame, drawUserCupEvenIfAlive: boolean, userLoses = false) {
  let current = save;
  const drawOffsets = [
    ...new Set(
      primaryLeagues().flatMap((league) => {
        const country = LEAGUES[league].country;
        return getCupStructureForCountry(country, SEASON_YEAR).schedule.map(
          (step) => step.drawMatchday,
        );
      }),
    ),
  ].sort((a, b) => a - b);
  for (const offset of drawOffsets) {
    current = autoDrawForeignCups(current, dateAtOffset(offset), drawUserCupEvenIfAlive);
    current = playAllPending(current, userLoses);
  }
  // Última llamada tras jugar la final: registra campeones.
  current = autoDrawForeignCups(
    current,
    dateAtOffset(drawOffsets.at(-1)! + 30),
    drawUserCupEvenIfAlive,
  );
  return current;
}

describe("copas nacionales · progresión completa", () => {
  it("simulación completa: todas las copas llegan a la final con campeón", () => {
    const save = runCupSeason(emptySave(), true);
    for (const league of primaryLeagues()) {
      const country = LEAGUES[league].country;
      const expectedRounds = getCupStructureForCountry(country, SEASON_YEAR).schedule.map(
        (step) => step.round,
      );
      expect(roundsOf(save, league), country).toEqual(expectedRounds);
      const final = (save.cupFixtures[league] ?? []).find((fixture) => fixture.round === "Final");
      expect(final?.result, `${country} final jugada`).toBeTruthy();
      expect(save.cupChampion[league], `${country} campeón`).toBeTruthy();
    }
    // España pasa de dieciseisavos a octavos y hasta el final.
    expect(roundsOf(save, "laliga" as LeagueId)).toContain("Octavos");
  });

  it("usuario eliminado en dieciseisavos: su copa sigue sola hasta la final", () => {
    // Hasta dieciseisavos manda su ceremonia; al caer, sigue sola.
    let initial = emptySave();
    for (const offset of [36, 78, 120]) {
      initial = autoDrawForeignCups(initial, dateAtOffset(offset), true);
      initial = playAllPending(initial, true);
    }
    const save = runCupSeason(initial, false, true);
    expect(roundsOf(save, "laliga" as LeagueId)).toEqual([
      "Preliminar",
      "R16",
      "Octavos",
      "QF",
      "SF",
      "Final",
    ]);
    expect(save.cupChampion["laliga" as LeagueId]).toBeTruthy();
    // Y la puerta global ya no bloquea cuartos del resto de países.
    for (const league of primaryLeagues()) {
      expect(roundsOf(save, league), LEAGUES[league].country).toContain("Final");
      expect(save.cupChampion[league], LEAGUES[league].country).toBeTruthy();
    }
  });

  it("save antiguo parado tras dieciseisavos se reanuda sin romper", () => {
    // Estado de Álvaro: rondas hasta R16 jugadas, octavos sin sortear y
    // fecha ya pasada la del sorteo de octavos.
    let save = emptySave();
    const offsets = [36, 78, 120];
    for (const offset of offsets) {
      save = autoDrawForeignCups(save, dateAtOffset(offset), true);
      save = playAllPending(save, true);
    }
    expect(roundsOf(save, "laliga" as LeagueId)).toEqual(["Preliminar", "R16"]);

    const resumed = runCupSeason(save, false, true);
    expect(roundsOf(resumed, "laliga" as LeagueId)).toContain("Octavos");
    expect(roundsOf(resumed, "laliga" as LeagueId)).toContain("Final");
    expect(resumed.cupChampion["laliga" as LeagueId]).toBeTruthy();
  });
});

/**
 * Segunda regresión 18-12-2026: «sigue sin pasarse de la ronda de 16».
 * La primera corrección sorteaba octavos al entrar en Calendario/Copa,
 * pero esos partidos nacían con la fecha de la ronda ya pasada y el
 * avance día a día solo encolaba partidos con fecha exactamente igual
 * al día siguiente: octavos no se jugaban nunca y la puerta global
 * bloqueaba cuartos en todas las copas. Estos tests avanzan de verdad
 * día a día con el motor del avance diario (advanceNationalCupsToDate),
 * sin jugar rondas a mano ni entrar en ninguna pantalla.
 */
function spainStep(round: string) {
  const step = getCupStructureForCountry("España", SEASON_YEAR).schedule.find(
    (candidate) => candidate.round === round,
  );
  if (!step) throw new Error(`Sin paso de copa para ${round}`);
  return step;
}

function playAllPendingUserWins(save: SaveGame): SaveGame {
  const cupFixtures: Record<string, Fixture[]> = {};
  for (const [league, list] of Object.entries(save.cupFixtures)) {
    if (!Array.isArray(list)) continue;
    cupFixtures[league] = list.map((fixture) => {
      if (fixture.result || fixture.promotionPlayoff) return fixture;
      const userHome = fixture.homeId === save.myTeamId;
      const userAway = fixture.awayId === save.myTeamId;
      return {
        ...fixture,
        result: {
          homeGoals: userAway ? 0 : 2,
          awayGoals: userAway ? 2 : 0,
        },
      } as Fixture;
    });
  }
  return { ...save, cupFixtures } as SaveGame;
}

/** Save real parado en octavos sorteados y sin jugar. */
function saveParadoEnOctavos(userLoses: boolean): SaveGame {
  localStorage.clear();
  localStorage.setItem("fcsim:save:current", "cup-progression-test");
  let save = newSave("rma");
  saveSave(save);
  const play = (current: SaveGame) =>
    userLoses ? playAllPending(current, true) : playAllPendingUserWins(current);
  // Sorteos globales por slot hasta octavos: cada ronda se juega antes del
  // siguiente sorteo para que la puerta global deje sortear octavos.
  const octavosDraw = spainStep("Octavos").drawMatchday;
  const drawOffsets = [
    ...new Set(
      primaryLeagues().flatMap((league) =>
        getCupStructureForCountry(LEAGUES[league].country, SEASON_YEAR).schedule.map(
          (step) => step.drawMatchday,
        ),
      ),
    ),
  ]
    .filter((offset) => offset <= octavosDraw)
    .sort((a, b) => a - b);
  for (const offset of drawOffsets) {
    save = autoDrawForeignCups(save, dateAtOffset(offset), true);
    if (offset < octavosDraw) save = play(save);
  }
  // El Madrid entra con bye: no juega la preliminar.
  expect(
    (save.cupFixtures["laliga" as LeagueId] ?? []).some(
      (fixture) =>
        fixture.round === "Preliminar" &&
        (fixture.homeId === "rma" || fixture.awayId === "rma"),
    ),
  ).toBe(false);
  expect(roundsOf(save, "laliga" as LeagueId)).toEqual(["Preliminar", "R16", "Octavos"]);
  expect(
    (save.cupFixtures["laliga" as LeagueId] ?? []).filter(
      (fixture) => fixture.round === "Octavos" && !fixture.result,
    ),
  ).toHaveLength(8);
  return save;
}

function expectAllCupsComplete(save: SaveGame) {
  expect(primaryLeagues()).toHaveLength(39);
  for (const league of primaryLeagues()) {
    const country = LEAGUES[league].country;
    const expectedRounds = getCupStructureForCountry(country, SEASON_YEAR).schedule.map(
      (step) => step.round,
    );
    expect(roundsOf(save, league), country).toEqual(expectedRounds);
    const fixtures = (save.cupFixtures[league] ?? []).filter(
      (fixture) => !fixture.promotionPlayoff,
    );
    expect(
      fixtures.every((fixture) => fixture.result),
      `${country}: todos los partidos jugados`,
    ).toBe(true);
    expect(save.cupChampion[league], `${country} campeón`).toBeTruthy();
  }
}

describe("copas nacionales · save parado en la ronda de 16 (octavos)", () => {
  it(
    "octavos sorteados con la fecha ya pasada: avanzando día a día se juegan y las 39 copas acaban con campeón",
    () => {
      let save = saveParadoEnOctavos(true);
      // Daños típicos de save antiguo: falta un partido de octavos en
      // España y en otra copa, y una copa entera sin lista de partidos.
      const spain = [...(save.cupFixtures["laliga" as LeagueId] ?? [])];
      const lastOctavos = spain.map((fixture) => fixture.round).lastIndexOf("Octavos");
      spain.splice(lastOctavos, 1);
      save = {
        ...save,
        cupFixtures: { ...save.cupFixtures, laliga: spain },
      } as SaveGame;
      const foreignLeague = primaryLeagues().find(
        (league) =>
          league !== ("laliga" as LeagueId) &&
          (save.cupFixtures[league] ?? []).some((fixture) => fixture.round === "Octavos"),
      )!;
      const foreign = [...(save.cupFixtures[foreignLeague] ?? [])];
      foreign.splice(
        foreign.map((fixture) => fixture.round).lastIndexOf("Octavos"),
        1,
      );
      const missingLeague = primaryLeagues().at(-1)!;
      const cupFixtures = { ...save.cupFixtures, [foreignLeague]: foreign };
      delete cupFixtures[missingLeague];
      save = { ...save, cupFixtures } as SaveGame;

      // La fecha de octavos ya pasó hace 10 días y nadie entra en
      // Calendario/Copa: solo se avanza día a día hasta después de la final.
      const start = spainStep("Octavos").matchday + 10;
      const end = spainStep("Final").matchday + 15;
      for (let offset = start; offset <= end; offset++) {
        save = advanceNationalCupsToDate(save, dateAtOffset(offset));
      }

      expect(
        (save.cupFixtures["laliga" as LeagueId] ?? []).filter(
          (fixture) => fixture.round === "Octavos",
        ),
      ).toHaveLength(8);
      expectAllCupsComplete(save);
    },
    180_000,
  );

  it(
    "club vivo en octavos: la ceremonia de cuartos se respeta hasta el día del partido y luego no bloquea",
    () => {
      let save = saveParadoEnOctavos(false);
      save = playAllPendingUserWins(save);
      const octavosWinners = (save.cupFixtures["laliga" as LeagueId] ?? [])
        .filter((fixture) => fixture.round === "Octavos")
        .map((fixture) =>
          fixture.result!.homeGoals >= fixture.result!.awayGoals
            ? fixture.homeId
            : fixture.awayId,
        );
      expect(octavosWinners).toContain("rma");
      // Ceremonia pendiente en el save, como al cerrar el modal sin sortear.
      save = {
        ...save,
        cupDrawPending: { league: "laliga" as LeagueId, round: "QF", teams: octavosWinners },
      } as SaveGame;

      const qfDraw = spainStep("QF").drawMatchday;
      const qfMatch = spainStep("QF").matchday;
      save = advanceNationalCupsToDate(save, dateAtOffset(qfDraw));
      // En la ventana de ceremonia no hay auto-sorteo silencioso.
      expect(roundsOf(save, "laliga" as LeagueId)).not.toContain("QF");
      expect(save.cupDrawPending?.round).toBe("QF");

      for (let offset = qfDraw + 1; offset <= qfMatch; offset++) {
        save = advanceNationalCupsToDate(save, dateAtOffset(offset));
      }
      // El día del partido la ceremonia caduca: cuartos sorteados, los
      // ajenos jugados y el del usuario esperando a que lo juegue hoy.
      const qf = (save.cupFixtures["laliga" as LeagueId] ?? []).filter(
        (fixture) => fixture.round === "QF",
      );
      expect(qf).toHaveLength(4);
      expect(save.cupDrawPending).toBeNull();
      const userQf = qf.find(
        (fixture) => fixture.homeId === "rma" || fixture.awayId === "rma",
      );
      expect(userQf).toBeTruthy();
      expect(userQf!.result).toBeFalsy();
      expect(qf.filter((fixture) => fixture !== userQf).every((f) => f.result)).toBe(true);

      // Si avanza sin jugarlo, el partido vencido se simula y la copa sigue.
      save = advanceNationalCupsToDate(save, dateAtOffset(qfMatch + 1));
      expect(
        (save.cupFixtures["laliga" as LeagueId] ?? [])
          .filter((fixture) => fixture.round === "QF")
          .every((fixture) => fixture.result),
      ).toBe(true);

      for (let offset = qfMatch + 2; offset <= spainStep("Final").matchday + 2; offset++) {
        save = advanceNationalCupsToDate(save, dateAtOffset(offset));
      }
      expectAllCupsComplete(save);
    },
    180_000,
  );

  it(
    "octavos jugados y cuartos sin sortear con la fecha pasada: un avance los sortea y juega; el salto largo cierra las 39 copas",
    () => {
      let save = saveParadoEnOctavos(true);
      save = playAllPending(save, true);
      expect(roundsOf(save, "laliga" as LeagueId)).toEqual([
        "Preliminar",
        "R16",
        "Octavos",
      ]);

      save = advanceNationalCupsToDate(save, dateAtOffset(spainStep("QF").matchday + 5));
      const qf = (save.cupFixtures["laliga" as LeagueId] ?? []).filter(
        (fixture) => fixture.round === "QF",
      );
      expect(qf).toHaveLength(4);
      expect(qf.every((fixture) => fixture.result)).toBe(true);
      expect(roundsOf(save, "laliga" as LeagueId)).not.toContain("SF");

      save = simulateNationalCupsThroughDate(
        save,
        dateAtOffset(spainStep("Final").matchday + 30),
        true,
      );
      expectAllCupsComplete(save);
    },
    180_000,
  );
});

/**
 * Tercera regresión 18-12-2026: Álvaro, con el Ceuta vivo en octavos y el
 * sorteo pendiente (16 dic, partidos 30 dic), simulaba en el calendario
 * hasta el 25 de junio y no se jugaba la copa de ningún país. El camino
 * real es el salto (advanceTime mode "jump"), no el avance día a día:
 * la ceremonia pendiente no puede detener el reloj antes del pipeline de
 * copas ni encolar un sorteo que nadie celebra en mitad del salto, y el
 * cierre del salto deja las 39 copas completas con campeón.
 */
describe("copas nacionales · salto hasta el 25 de junio con el usuario vivo en octavos", () => {
  it(
    "Ceuta vivo, sorteo de octavos pendiente: el salto sortea, juega octavos y cierra las 39 copas",
    () => {
      localStorage.clear();
      localStorage.setItem("fcsim:save:current", "cup-jump-test");
      let save = newSave("ceuta");
      saveSave(save);
      const octavosDraw = spainStep("Octavos").drawMatchday;
      const drawOffsets = [
        ...new Set(
          primaryLeagues().flatMap((league) =>
            getCupStructureForCountry(LEAGUES[league].country, SEASON_YEAR).schedule.map(
              (step) => step.drawMatchday,
            ),
          ),
        ),
      ]
        .filter((offset) => offset < octavosDraw)
        .sort((a, b) => a - b);
      for (const offset of drawOffsets) {
        save = autoDrawForeignCups(save, dateAtOffset(offset), true);
        save = playAllPendingUserWins(save);
      }
      const survivors = (save.cupFixtures["laliga" as LeagueId] ?? [])
        .filter((fixture) => fixture.round === "R16")
        .map((fixture) =>
          fixture.result!.homeGoals > fixture.result!.awayGoals
            ? fixture.homeId
            : fixture.awayId,
        );
      expect(survivors).toContain("ceuta");
      expect(roundsOf(save, "laliga" as LeagueId)).not.toContain("Octavos");

      const startDate = dateAtOffset(octavosDraw - 1);
      save = {
        ...save,
        currentDate: startDate,
        cupDrawPending: {
          league: "laliga" as LeagueId,
          round: "Octavos",
          teams: survivors,
        },
      } as SaveGame;
      saveSave(save);
      usePlayersStore.setState({
        currentDate: startDate,
        fixtures: [],
        pendingCupDraw: true,
        pendingUclDraw: null,
        pendingDrawQueue: ["cup"],
        pendingUserMatch: null,
      } as never);

      const targetDate = "2027-06-25";
      // Tramo del salto que cruza el sorteo y los partidos de octavos,
      // por el mismo advanceTime en modo jump que usa el calendario.
      let guard = 0;
      while (usePlayersStore.getState().currentDate < "2027-01-05" && guard++ < 60) {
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
          // resolveIntermediateDate del calendario: simula los partidos de
          // liga de esa fecha y el bucle reintenta el mismo día.
          const todays = usePlayersStore
            .getState()
            .fixtures.filter((fixture) => fixture.date === before && !fixture.isPlayed);
          for (const fixture of todays) {
            usePlayersStore.getState().simulateMatchForCalendarJump(fixture.id);
          }
          usePlayersStore.setState({ pendingUserMatch: null } as never);
          if (todays.length === 0) {
            throw new Error(`Salto detenido en ${before} con la ceremonia de copa pendiente`);
          }
        }
      }
      const afterOctavos = loadSave()!;
      const octavos = (afterOctavos.cupFixtures["laliga" as LeagueId] ?? []).filter(
        (fixture) => fixture.round === "Octavos",
      );
      expect(octavos).toHaveLength(8);
      expect(octavos.every((fixture) => fixture.result)).toBe(true);
      expect(afterOctavos.cupDrawPending).toBeNull();

      // Cierre del salto hasta el 25 de junio: garantía de copas completas.
      const completed = completeNationalCupsThroughDate(afterOctavos, targetDate);
      expectAllCupsComplete(completed);
    },
    300_000,
  );
});

/**
 * Auditoría cierre de temporada 22-12-2026: salto real del Madrid al
 * 25 de junio y ninguna copa tenía campeón; todas paradas antes de
 * octavos. Causa: en Turquía, Arabia, Polonia y Japón (ligas pool con
 * playoff de ascenso) el cuadro del playoff se crea al arrancar la
 * temporada en la misma lista que la copa, y la primera ronda de copa
 * solo se sorteaba si la lista estaba vacía. Su preliminar no nacía
 * nunca y la puerta global de ronda bloqueaba octavos en los 39 países.
 * Los tests anteriores jugaban las rondas a mano sin crear antes los
 * playoffs, por eso no lo cazaron.
 */
describe("copas nacionales · playoff de ascenso creado antes del sorteo de copa", () => {
  it(
    "partida real con playoffs sembrados: el cierre al 25 de junio deja las 39 copas con campeón y conserva los playoffs",
    () => {
      localStorage.clear();
      let save = ensurePromotionPlayoffFixtures(newSave("rma"));
      // El cuadro del playoff ya vive en la lista de copa de esas ligas.
      for (const league of ["trendyolsperlig", "roshnsaudileague", "ekstraklasa", "j1league"]) {
        const list = save.cupFixtures[league as LeagueId] ?? [];
        expect(
          list.some((fixture) => fixture.promotionPlayoff),
          `${league} con playoff sembrado`,
        ).toBe(true);
        expect(
          list.some((fixture) => !fixture.promotionPlayoff),
          `${league} aún sin partidos de copa`,
        ).toBe(false);
      }

      save = completeNationalCupsThroughDate(save, "2027-06-25");
      expectAllCupsComplete(save);
      // Y los playoffs no se borran al sortear/jugar la copa.
      for (const league of ["trendyolsperlig", "roshnsaudileague", "ekstraklasa", "j1league"]) {
        const list = save.cupFixtures[league as LeagueId] ?? [];
        expect(
          list.filter((fixture) => fixture.promotionPlayoff).length,
          `${league} conserva su playoff`,
        ).toBeGreaterThan(0);
      }
    },
    300_000,
  );
});
