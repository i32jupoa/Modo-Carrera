import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getAllTeams, LEAGUES, teamsByLeague } from "@/data/teams";
import { emptyStandings } from "@/lib/season";
import { loadSave } from "@/lib/store";
import { saveMultipleSaves, setCurrentSaveId, type SavedGameMeta } from "@/lib/savedGames";
import { SAVE_KEY_PREFIX, setSaveItem } from "@/lib/saveStorage";
import { prepareNextSeasonDomesticState } from "@/lib/season/promotionRelegation";
import { normalizeLeagueAssignments } from "./leagueAssignments";

const context = { teamLeagueOverrides: {} };
const granada = getAllTeams(context).find((team) => team.name === "Granada CF")!.id;

/** Temporada 2027/28 tras un cierre en el que el Granada acaba último en Segunda. */
function seasonAfterRelegation() {
  const standings = Object.fromEntries(
    Object.keys(LEAGUES).map((id) => [
      id,
      emptyStandings(id, context as never)
        .sort((a, b) => Number(a.teamId === granada) - Number(b.teamId === granada))
        .map((row, index, all) => ({
          ...row,
          position: index + 1,
          points: all.length - index,
          played: 30,
        })),
    ]),
  );
  const save = { season: "2026/27", calendarSeed: 7, myTeamId: "rma", standings, ...context };
  return prepareNextSeasonDomesticState(save as never);
}

describe("ligas de cada club tras ascensos y descensos", () => {
  const next = seasonAfterRelegation();
  const input = { clubs: getAllTeams(context), leagues: LEAGUES };
  const ids = (league: string, overrides: Record<string, string>) =>
    teamsByLeague(league, { teamLeagueOverrides: overrides })
      .map((team) => team.id)
      .sort();

  beforeEach(() => localStorage.clear());
  afterEach(() => localStorage.clear());

  it("conserva los descensos a una división no jugable", () => {
    expect(next.teamLeagueOverrides[granada]).toBe("pool-laliga2");
    expect(
      normalizeLeagueAssignments({
        ...input,
        overrides: next.teamLeagueOverrides,
        standings: next.standings,
      }),
    ).toEqual(next.teamLeagueOverrides);
  });

  it("repara una partida en la que se habían perdido", () => {
    const known = new Set(input.clubs.map((club) => club.id));
    const lost = Object.fromEntries(
      Object.entries(next.teamLeagueOverrides).filter(([id, l]) => known.has(id) && LEAGUES[l]),
    );
    expect(ids("laliga2", lost)).toContain(granada);
    const fixed = normalizeLeagueAssignments({
      ...input,
      overrides: lost,
      standings: next.standings,
    });
    for (const league of Object.keys(LEAGUES))
      expect(ids(league, fixed), league).toEqual(ids(league, next.teamLeagueOverrides));
  });

  it("no toca una partida sin descensos", () => {
    const standings = Object.fromEntries(
      Object.keys(LEAGUES).map((id) => [id, emptyStandings(id, context as never)]),
    );
    expect(normalizeLeagueAssignments({ ...input, overrides: {}, standings })).toEqual({});
  });

  it("al cargar la partida, el Granada sigue fuera de Segunda", () => {
    const id = "partida-descenso";
    saveMultipleSaves([
      { id, teamId: "rma", teamName: "Real Madrid", league: "laliga", season: "2027/28" },
    ] as SavedGameMeta[]);
    setCurrentSaveId(id);
    setSaveItem(
      `${SAVE_KEY_PREFIX}${id}`,
      JSON.stringify({
        version: 2,
        myTeamId: "rma",
        season: "2027/28",
        currentDate: "2027-07-01",
        lineups: {},
        formations: {},
        ...next,
      }),
    );
    const loaded = loadSave();
    expect(loaded?.teamLeagueOverrides?.[granada]).toBe("pool-laliga2");
    expect(teamsByLeague("laliga2").map((team) => team.id)).not.toContain(granada);
    expect(teamsByLeague("laliga2")).toHaveLength(22);
  });
});
