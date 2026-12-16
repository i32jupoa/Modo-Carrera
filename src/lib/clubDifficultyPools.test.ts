import { describe, expect, it } from "vitest";
import type { Team } from "@/data/teams";
import { buildBalancedChallengePools, CLUB_CHALLENGE_LEVELS } from "./clubDifficultyPools";

function makeTeam(id: string, rating: number, league = "laliga"): Team {
  return {
    id,
    name: `Club ${id}`,
    short: id.slice(0, 3).toUpperCase(),
    city: "Ciudad",
    league,
    att: rating,
    mid: rating,
    def: rating,
    stars: [],
    color: "#123456",
    secondaryColor: "#ffffff",
  };
}

describe("buildBalancedChallengePools", () => {
  it("reserves the 15 strongest and the following 75 clubs for the first two levels", () => {
    const teams = Array.from({ length: 140 }, (_, index) =>
      makeTeam(String(index), 95 - index * 0.2),
    );
    const pools = buildBalancedChallengePools(teams);

    expect(pools.easy).toHaveLength(15);
    expect(pools.medium).toHaveLength(75);
    expect(CLUB_CHALLENGE_LEVELS.flatMap((level) => pools[level])).toHaveLength(140);
  });

  it("includes each club exactly once and ignores duplicate IDs", () => {
    const teams = [makeTeam("a", 90), makeTeam("b", 85), makeTeam("c", 80), makeTeam("a", 70)];
    const pools = buildBalancedChallengePools(teams);
    const ids = CLUB_CHALLENGE_LEVELS.flatMap((level) => pools[level].map((team) => team.id));

    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
    expect(ids.sort()).toEqual(["a", "b", "c"]);
  });

  it("returns empty groups when no clubs are available", () => {
    const pools = buildBalancedChallengePools([]);
    expect(CLUB_CHALLENGE_LEVELS.every((level) => pools[level].length === 0)).toBe(true);
  });

  it("classifies Legia as intermediate and Leicester as a hard lower-division project", () => {
    const teams = [
      makeTeam("legiawarszawa", 66, "ekstraklasa"),
      makeTeam("leicestercity", 67, "leagueone"),
      ...Array.from({ length: 110 }, (_, index) => makeTeam(`club-${index}`, 95 - index * 0.3)),
    ];
    const pools = buildBalancedChallengePools(teams);

    expect(pools.easy).toHaveLength(15);
    expect(pools.medium).toHaveLength(75);
    expect(pools.medium.some((team) => team.id === "legiawarszawa")).toBe(true);
    expect(pools.veryHard.some((team) => team.id === "leicestercity")).toBe(true);
  });

  it("sends the weakest clubs from deeper divisions to the maximum challenge", () => {
    const teams = [
      ...Array.from({ length: 100 }, (_, index) =>
        makeTeam(`top-flight-${index}`, 95 - index * 0.1, "laliga"),
      ),
      ...Array.from({ length: 24 }, (_, index) =>
        makeTeam(`league-one-${index}`, 74 - index, "leagueone"),
      ),
      ...Array.from({ length: 24 }, (_, index) =>
        makeTeam(`league-two-${index}`, 62 - index, "leaguetwo"),
      ),
    ];
    const pools = buildBalancedChallengePools(teams);
    const ultimateIds = new Set(pools.ultimate.map((team) => team.id));

    expect(ultimateIds.has("league-two-23")).toBe(true);
    expect(ultimateIds.has("league-one-23")).toBe(true);
  });
});
