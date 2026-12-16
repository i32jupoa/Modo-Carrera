import { describe, expect, it } from "vitest";
import { seasonLeagueStats } from "./awards";

describe("seasonLeagueStats (Bota de Oro)", () => {
  it("resta copa y continentales LIB/SUD/AFC del total", () => {
    const stats = seasonLeagueStats({
      goals: 35,
      assists: 12,
      appearances: 40,
      motm: 8,
      cleanSheets: 5,
      cupGoals: 2,
      libertadoresGoals: 10,
      libertadoresAssists: 3,
      libertadoresAppearances: 12,
      libertadoresMotm: 2,
      libertadoresCleanSheets: 4,
    } as never);
    expect(stats.goals).toBe(23);
    expect(stats.assists).toBe(9);
    expect(stats.appearances).toBe(28);
    expect(stats.motm).toBe(6);
    expect(stats.cleanSheets).toBe(1);
  });
});
