import { describe, expect, it } from "vitest";
import { getAllTeams, teamsByLeague } from "@/data/teams";
import { newSave, simulateSouthAmericanThroughDate, simulateAfcThroughDate } from "@/lib/store";
import { usePlayersStore, selectTopScorers } from "@/store/playersStore";
import { getInitialEuropeanQualification } from "@/lib/season/europeanQualification";
import { EUROPEAN_INITIAL_2026 } from "@/data/europeanInitial2026";
import { getShortLeagueFormat } from "@/lib/leagueFormats/shortTournaments";

const teams = getAllTeams({ teamLeagueOverrides: {} });
const byName = (name: string) => {
  const team = teams.find((t) => t.name === name);
  if (!team) throw new Error(`equipo no encontrado: ${name}`);
  return team;
};

describe("ligas nuevas en partida nueva", () => {
  it.each(["Olympiacos", "Flamengo", "Club América", "Kashima Antlers"])(
    "%s tiene calendario, clasificación, copa y continentales",
    (name) => {
      const team = byName(name);
      const save = newSave(team.id);
      const leagueFixtures = save.fixtures?.[team.league] ?? [];
      const mine = leagueFixtures.filter((f) => f.homeId === team.id || f.awayId === team.id);
      const teamCount = teamsByLeague(team.league, { teamLeagueOverrides: {} }).length;
      // F3: en torneos cortos (Liga MX) la partida nace solo con el Apertura
      // (una vuelta); el Clausura se genera al terminar la Liguilla.
      const expected = getShortLeagueFormat(team.league, teamCount)
        ? teamCount - 1
        : (teamCount - 1) * 2;
      expect(mine.length).toBe(expected);
      expect(save.standings?.[team.league]?.length).toBeGreaterThanOrEqual(10);
      expect(Object.keys(save.cupFixtures ?? {}).length).toBeGreaterThanOrEqual(40);
      expect(save.libertadores?.participants).toHaveLength(32);
      expect(save.sudamericana?.participants).toHaveLength(32);
      const overlap = save.libertadores!.participants.filter((id) =>
        save.sudamericana!.participants.includes(id),
      );
      expect(overlap).toHaveLength(0);
    },
  );

  it("primera temporada europea = participantes reales 2026/27", () => {
    const initial = getInitialEuropeanQualification(2026);
    for (const comp of ["ucl", "uel", "uecl"] as const) {
      const expected = EUROPEAN_INITIAL_2026[comp].map((name) => byName(name).id).sort();
      expect([...initial[comp]].sort()).toEqual(expected);
    }
  });

  it("AFC Champions League Elite se simula hasta campeón y alimenta goleadores", () => {
    const kashima = byName("Kashima Antlers");
    const save = simulateAfcThroughDate(newSave(kashima.id), "2027-06-01");
    expect(save.afc?.participants).toHaveLength(24);
    expect(save.afc?.champion).toBeTruthy();
    expect(save.afcFixtures?.every((f) => f.result)).toBe(true);
    const top = selectTopScorers(undefined, 10, "afc");
    expect(top.length).toBeGreaterThan(0);
    expect((top[0] as any).goals).toBeGreaterThan(0);
  }, 120000);

  it("goles de Libertadores cuentan en su cubo de goleadores", () => {
    const flamengo = byName("Flamengo");
    simulateSouthAmericanThroughDate(newSave(flamengo.id), "2027-06-01");
    const top = selectTopScorers(undefined, 10, "libertadores");
    expect(top.length).toBeGreaterThan(0);
    expect((top[0] as any).goals).toBeGreaterThan(0);
    const stats = usePlayersStore.getState().stats;
    const totalLibGoals = Object.values(stats).reduce(
      (sum: number, st: any) => sum + (st.libertadoresGoals ?? 0),
      0,
    );
    expect(totalLibGoals).toBeGreaterThan(200);
  }, 120000);

  it("Libertadores y Sudamericana se simulan hasta campeón (125 partidos)", () => {
    const flamengo = byName("Flamengo");
    const save = simulateSouthAmericanThroughDate(newSave(flamengo.id), "2027-06-01");
    expect(save.libertadores?.champion).toBeTruthy();
    expect(save.sudamericana?.champion).toBeTruthy();
    expect(save.libertadoresFixtures?.filter((f) => f.result)).toHaveLength(125);
    expect(save.sudamericanaFixtures?.filter((f) => f.result)).toHaveLength(125);
  }, 120000);
});
