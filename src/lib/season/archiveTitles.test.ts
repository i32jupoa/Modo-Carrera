import { describe, expect, it } from "vitest";
import { getClubHonours } from "@/data/transfermarktHonours";
import { archivedFixture, clubCabinet, myTitles, seasonTitles } from "./archiveTitles";
import type { SeasonArchive } from "./seasonHistory";

const archive = (season: string, extra: Partial<SeasonArchive> = {}) =>
  ({
    version: 1,
    saveId: "s",
    season,
    archivedAt: "",
    myTeamId: "rma",
    myLeague: "laliga",
    leagues: [{ leagueId: "laliga", championId: "rma", table: [] }],
    domesticCupChampions: [{ leagueId: "laliga", teamId: "bar" }],
    europeanChampions: { ucl: "rma", uel: null, uecl: null },
    awards: {},
    topScorers: [],
    retirements: [],
    promotions: [],
    relegations: [],
    ...extra,
  }) as SeasonArchive;

describe("títulos del archivo", () => {
  it("reúne los campeones y separa los del usuario", () => {
    const season = archive("2026/27", {
      faseLChampions: [
        {
          competitionId: "sc",
          name: "Supercopa",
          kind: "supercup",
          championId: "rma",
          fixtures: [],
        },
      ],
    });
    expect(seasonTitles(season).map((title) => title.key)).toEqual([
      "ucl",
      "sc",
      "laliga",
      "cup-España",
    ]);
    expect(myTitles(season).map((title) => title.key)).toEqual(["ucl", "sc", "laliga"]);
  });

  it("Apertura y Clausura son dos títulos; los co-campeones también cuentan", () => {
    const titles = seasonTitles(
      archive("2026/27", {
        domesticCupChampions: [],
        europeanChampions: { ucl: null, uel: null, uecl: null },
        leagues: [
          {
            leagueId: "ligabbvamx",
            championId: "b",
            tournamentChampions: [
              { tournamentId: "ap", label: "Apertura", championId: "a" },
              { tournamentId: "cl", label: "Clausura", championId: "b" },
            ],
            table: [],
          },
          { leagueId: "j1league", championId: "x", coChampionIds: ["x", "y"], table: [] },
        ],
      }),
    );
    expect(titles.map((title) => title.teamId)).toEqual(["a", "b", "x", "y"]);
  });

  it("la vitrina suma el palmarés previo y lo ganado en la partida", () => {
    const won = [archive("2026/27"), archive("2027/28")].flatMap((season) => myTitles(season));
    const { trophies } = clubCabinet({ name: "Real Madrid", league: "laliga" }, won);
    const before = getClubHonours("Real Madrid")!.counts;
    const league = trophies.find((trophy) => trophy.key === "laliga")!;
    expect(league.total).toBe(before.nationalLeague1! + 2);
    expect(league.seasons).toEqual(["2026/27", "2027/28"]);
    expect(trophies.find((trophy) => trophy.key === "cup-España")).toMatchObject({
      total: before.nationalCup,
      seasons: [],
    });
  });

  it("un club con nombre parecido no hereda el palmarés de otro", () => {
    expect(getClubHonours("FC Barcelona")).not.toBeNull();
    expect(getClubHonours("Barcelona SC")).toBeNull();
    expect(clubCabinet({ name: "Barcelona SC", league: "ligaproecuador" }, []).trophies).toEqual(
      [],
    );
  });

  it("conserva penaltis y prórroga del partido archivado", () => {
    const fixture = archivedFixture({
      id: "1",
      leagueId: "ucl",
      matchday: 1,
      round: "Final",
      date: null,
      homeId: "a",
      awayId: "b",
      homeGoals: 1,
      awayGoals: 1,
      homePenalties: 4,
      awayPenalties: 2,
      extraTimeHomeGoals: 0,
      extraTimeAwayGoals: 0,
    });
    expect(fixture.result?.penalties).toEqual({ homeGoals: 4, awayGoals: 2 });
    expect(fixture.result?.extraTime).toEqual({ homeGoals: 0, awayGoals: 0 });
  });
});
