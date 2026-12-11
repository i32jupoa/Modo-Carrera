import { describe, expect, it } from "vitest";
import { teamById } from "@/data/teams";
import { getRealisticTeamObjectives } from "@/lib/teamObjectives";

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
