/**
 * Historial y récords de tu carrera (2026-12-28): todo sale de los
 * archivos reales, reentrar no duplica y lo antiguo sin partidos se
 * declara, no se inventa.
 */
import { describe, expect, it } from "vitest";
import { buildCareerHistory } from "./careerHistory";
import { buildSeasonArchive, type SeasonArchive } from "./seasonHistory";

function archive(partial: Partial<SeasonArchive>): SeasonArchive {
  return {
    version: 1,
    saveId: "save-1",
    season: "2026/27",
    archivedAt: "2027-06-01T00:00:00.000Z",
    myTeamId: "rma",
    myLeague: "laliga",
    myFinalPosition: 1,
    leagues: [
      {
        leagueId: "laliga",
        championId: "rma",
        table: [
          { teamId: "rma", position: 1, played: 38, won: 28, drawn: 6, lost: 4, gf: 90, ga: 30, gd: 60, points: 90 },
          { teamId: "fcb", position: 2, played: 38, won: 25, drawn: 8, lost: 5, gf: 80, ga: 35, gd: 45, points: 83 },
        ],
      },
    ],
    domesticCupChampions: [{ leagueId: "laliga", teamId: "fcb" }],
    europeanChampions: { ucl: "rma", uel: null, uecl: null },
    awards: {},
    topScorers: [],
    retirements: [],
    promotions: [],
    relegations: [],
    playerSeasonRecords: [
      { playerId: "9", playerName: "Delantero Estrella", clubId: "rma", goals: 30, assists: 8, appearances: 36, positions: ["DC"], ovr: 91, averageRating: 7.8, age: 24, nationality: "France" },
      { playerId: "1", playerName: "Portero Fijo", clubId: "rma", goals: 0, assists: 0, appearances: 38, positions: ["GK"], ovr: 89, averageRating: 7.2, age: 31 },
      { playerId: "7", playerName: "Joven Canterano", clubId: "rma", goals: 3, assists: 2, appearances: 12, positions: ["ED"], ovr: 74, age: 17 },
      { playerId: "10", playerName: "Rival", clubId: "fcb", goals: 40, assists: 10, appearances: 38, positions: ["DC"], ovr: 92 },
    ],
    seasonTransfers: [
      { id: "t1", date: "2026-08-01", playerId: "9", playerName: "Delantero Estrella", fromClubId: "psg", toClubId: "rma", fee: 120_000_000, type: "permanent" },
      { id: "t2", date: "2027-01-15", playerId: "8", playerName: "Vendido Caro", fromClubId: "rma", toClubId: "mci", fee: 80_000_000, type: "permanent" },
    ],
    myClubMatches: [
      { id: "m1", leagueId: "laliga", matchday: 10, round: null, date: "2026-11-01", homeId: "rma", awayId: "fcb", homeGoals: 3, awayGoals: 1, competitionLabel: "Liga", derbyTitle: "El Clásico" },
      { id: "m2", leagueId: "laliga", matchday: 11, round: null, date: "2026-11-08", homeId: "rma", awayId: "get", homeGoals: 6, awayGoals: 0, competitionLabel: "Liga" },
      { id: "m3", leagueId: "laliga", matchday: 12, round: null, date: "2026-11-15", homeId: "sev", awayId: "rma", homeGoals: 1, awayGoals: 2, competitionLabel: "Liga", comeback: true },
      { id: "m4", leagueId: "ucl", matchday: 7, round: "Final", date: "2027-05-29", homeId: "rma", awayId: "mci", homeGoals: 2, awayGoals: 1, competitionLabel: "Champions League" },
      { id: "m5", leagueId: "laliga", matchday: 20, round: null, date: "2027-01-10", homeId: "ath", awayId: "rma", homeGoals: 4, awayGoals: 0, competitionLabel: "Liga" },
    ],
    ...partial,
  };
}

describe("historial de tu carrera", () => {
  it("palmarés por temporada con posición, puntos, títulos, goleador y mejor jugador", () => {
    const career = buildCareerHistory([archive({})]);
    expect(career.seasons).toHaveLength(1);
    const row = career.seasons[0];
    expect(row.position).toBe(1);
    expect(row.points).toBe(90);
    expect(row.gf).toBe(90);
    expect(row.titles).toContain("Champions League");
    expect(row.titles.some((t) => t.startsWith("Liga"))).toBe(true);
    expect(row.topScorer?.playerName).toBe("Delantero Estrella");
    expect(row.bestPlayer?.playerName).toBe("Delantero Estrella");
    expect(career.totalTitles).toBe(2);
  });

  it("récords de era solo con jugadores de tu club, sin el rival de 40 goles", () => {
    const career = buildCareerHistory([archive({})]);
    const goals = career.records.find((r) => r.label === "Más goles en tu era");
    expect(goals?.value).toBe("Delantero Estrella");
    expect(career.records.find((r) => r.label === "Fichaje más caro")?.detail).toContain("120 M€");
    expect(career.records.find((r) => r.label === "Venta más cara")?.value).toBe("Vendido Caro");
    expect(career.records.find((r) => r.label === "Mayor goleada a favor")?.value).toBe("6-0");
    expect(career.records.find((r) => r.label === "Mayor goleada en contra")?.value).toBe("0-4");
    expect(career.records.find((r) => r.label === "Más joven en marcar (con edad archivada)")?.value).toBe("Joven Canterano");
  });

  it("partidos memorables: final, clásico, remontada y goleada, sin duplicar", () => {
    const career = buildCareerHistory([archive({}), archive({})]);
    const tags = career.memorable.map((m) => m.tag);
    expect(tags.some((t) => t.startsWith("Final"))).toBe(true);
    expect(tags).toContain("El Clásico");
    expect(tags).toContain("Remontada");
    expect(tags).toContain("Goleada");
    const keys = career.memorable.map((m) => `${m.season}|${m.match.id}`);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it("archivo antiguo sin partidos: se declara legacy y no inventa rachas", () => {
    const legacy = archive({ myClubMatches: undefined });
    const career = buildCareerHistory([legacy]);
    expect(career.hasLegacySeasons).toBe(true);
    expect(career.seasonsWithMatches).toBe(0);
    expect(career.records.some((r) => r.label.includes("goleada"))).toBe(false);
    expect(career.memorable).toHaveLength(0);
    // Pero el palmarés y los récords de jugador sí se reconstruyen.
    expect(career.totalTitles).toBe(2);
    expect(career.records.some((r) => r.label === "Más goles en tu era")).toBe(true);
  });

  it("buildSeasonArchive guarda los partidos de tu club deduplicados con derbi y remontada probada", () => {
    const save: any = {
      season: "2026/27",
      myTeamId: "rma",
      myLeague: "laliga",
      standings: { laliga: [] },
      fixtures: {
        laliga: [
          {
            id: "f1", competition: "league", league: "laliga", matchday: 10, date: "2026-11-01",
            homeId: "rma", awayId: "bar",
            result: { homeGoals: 2, awayGoals: 1, events: [
              { minute: 10, team: "away", type: "goal" },
              { minute: 60, team: "home", type: "goal" },
              { minute: 85, team: "home", type: "goal" },
            ] },
          },
          // Duplicado exacto: no debe entrar dos veces.
          {
            id: "f1", competition: "league", league: "laliga", matchday: 10, date: "2026-11-01",
            homeId: "rma", awayId: "bar",
            result: { homeGoals: 2, awayGoals: 1, events: [] },
          },
          {
            id: "f2", competition: "league", league: "laliga", matchday: 11, date: "2026-11-08",
            homeId: "sev", awayId: "bet",
            result: { homeGoals: 1, awayGoals: 0, events: [] },
          },
        ],
      },
      cupFixtures: {},
      cupChampion: {},
    };
    const built = buildSeasonArchive({ saveId: "save-1", save, derbyTitleFor: (h, a) => (h === "rma" && a === "bar" ? "El Clásico" : undefined) });
    expect(built.myClubMatches).toHaveLength(1);
    expect(built.myClubMatches?.[0].comeback).toBe(true);
    expect(built.myClubMatches?.[0].competitionLabel).toBe("Liga");
    expect(built.myClubMatches?.[0].derbyTitle).toBeTruthy();
  });
});
