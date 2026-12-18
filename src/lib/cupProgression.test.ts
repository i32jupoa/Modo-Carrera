/**
 * Regresión 18-12-2026: las copas nacionales se paraban en dieciseisavos.
 * Si el club del usuario caía, nadie sorteaba la siguiente ronda de su
 * país y la puerta global bloqueaba también al resto. La copa del país
 * del usuario se sortea sola cuando su club ya no está en el sorteo, y
 * entera en simulación completa; un save parado en octavos se reanuda.
 */
import { describe, expect, it } from "vitest";
import { autoDrawForeignCups, type SaveGame } from "@/lib/store";
import { getCupStructureForCountry } from "@/lib/cups";
import { nationalCupStartForSeason } from "@/lib/calendarRules";
import { LEAGUES, getPrimaryLeagueForCountry, type LeagueId } from "@/data/teams";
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
  return [...new Set((save.cupFixtures[league] ?? []).map((fixture) => fixture.round))];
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
