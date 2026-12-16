import { describe, expect, it } from "vitest";
import { getAllTeams, overall, teamById } from "@/data/teams";
import { getRealisticTeamObjectives, leagueHasRelegation } from "@/lib/teamObjectives";

describe("Málaga CF league and board objectives", () => {
  it("keeps Málaga in Primera while setting a realistic survival target", () => {
    const context = { teamLeagueOverrides: {} };
    const malaga = teamById("malaga", context);
    const objectives = getRealisticTeamObjectives(malaga, context);

    expect(malaga.league).toBe("laliga");
    expect(objectives[0]).toMatch(/permanencia/i);
    expect(objectives[0]).toContain("LALIGA EA SPORTS");
  });
});

describe("objetivos según descenso real (Fase B, P1-8)", () => {
  it("solo pide permanencia en ligas con descenso modelado", () => {
    expect(leagueHasRelegation("laliga")).toBe(true);
    expect(leagueHasRelegation("brasileirao")).toBe(false);
    expect(leagueHasRelegation("isl")).toBe(false);
    expect(leagueHasRelegation("laliga2")).toBe(false);
  });

  it("al colista de una liga cerrada no le pide asegurar la permanencia", () => {
    const brasileirao = getAllTeams().filter((team) => team.league === "brasileirao");
    const weakest = [...brasileirao].sort((a, b) => overall(a) - overall(b))[0];
    const objectives = getRealisticTeamObjectives(weakest, { teamLeagueOverrides: {} });
    expect(objectives[0]).not.toMatch(/permanencia/i);
  });
});
