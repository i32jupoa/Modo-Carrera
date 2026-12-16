import { describe, expect, it, vi } from "vitest";
import { teamById, teamsByLeague } from "@/data/teams";
import { bestStartingLineup, type Player } from "@/data/players";
import { POOL_DIVISIONS, POOL_TEAMS, poolDivisionFor } from "./poolClubs";
import {
  generatePoolSquad,
  poolMedianRating,
  poolSeededRandom,
  poolTargetXiRating,
  xiMeanRating,
} from "./poolMaterialize";
import { ensurePoolSquadsForSave, materializePoolClub } from "@/lib/poolSquads";
import { setPlayerClub, squadForTeam, usePlayersStore } from "@/store/playersStore";
import { getFinances } from "@/lib/transfers/BudgetManager";
import { expectedGoals, sampleScoreline } from "@/lib/simulation";

/**
 * FASE H: ascendido de pool creíble. Antes entraba sin plantilla y el XI
 * salía de juveniles de emergencia (48-52) contra ligas de 67-70:
 * descenso matemático. Ahora entra con plantilla profesional de zona
 * baja-media de la liga destino.
 */

function leagueXiRatings(leagueId: string): number[] {
  return teamsByLeague(leagueId as never, { teamLeagueOverrides: {} })
    .filter((team) => !team.id.startsWith("pool-"))
    .map((team) => {
      const xi = bestXi(team.id);
      return xi.length ? xi.reduce((sum, player) => sum + player.rating, 0) / xi.length : 0;
    })
    .filter((rating) => rating > 0)
    .sort((a, b) => a - b);
}

function bestXi(teamId: string): Player[] {
  const squad = usePlayersStore.getState().getSimSquad(teamId);
  const setup = bestStartingLineup(squad);
  const byId = new Map(squad.map((player) => [player.id, player]));
  return setup.ids.map((id) => byId.get(id)).filter((player): player is Player => Boolean(player));
}

describe("objetivo y generación de plantilla pool", () => {
  it("el objetivo queda en la zona baja-media de cada liga, nunca en 48-52", () => {
    for (const division of POOL_DIVISIONS) {
      const ratings = leagueXiRatings(division.parentLeague);
      const target = poolTargetXiRating({
        leagueXiRatings: ratings,
        poolRating: division.clubs[0].rating,
        poolMedianRating: poolMedianRating(division.parentLeague),
      });
      expect(target, division.parentLeague).toBeGreaterThanOrEqual(ratings[0] - 1.21);
      expect(target, division.parentLeague).toBeLessThanOrEqual(
        ratings[Math.floor(ratings.length / 4)] + 0.6,
      );
      expect(target, division.parentLeague).toBeGreaterThanOrEqual(60);
    }
  });

  it("genera 24 profesionales con posiciones, edades y XI en el objetivo (determinista)", () => {
    const division = poolDivisionFor("ligaportugal")!;
    const team = POOL_TEAMS.find((entry) => entry.name === division.clubs[0].name)!;
    const input = {
      teamId: team.id,
      leagueId: "ligaportugal",
      targetXi: 69,
      seasonStartYear: 2027,
      seed: 42,
    };
    const squad = generatePoolSquad(input);
    expect(squad).toHaveLength(24);
    expect(generatePoolSquad(input)).toEqual(squad);
    const byPosition = (positions: string[]) =>
      squad.filter((player) => positions.includes(player.position)).length;
    expect(byPosition(["GK"])).toBe(3);
    expect(byPosition(["DFC", "LD", "LI"])).toBe(8);
    expect(byPosition(["MCD", "MC", "MCO", "MD", "MI"])).toBe(9);
    expect(byPosition(["ED", "EI", "DC"])).toBe(4);
    for (const player of squad) {
      expect(player.age).toBeGreaterThanOrEqual(19);
      expect(player.age).toBeLessThanOrEqual(34);
      expect(player.potential).toBeGreaterThanOrEqual(player.ovr);
      expect(player.name).toContain(" ");
    }
    const xi = xiMeanRating(
      squad.map((player) => ({ ovr: player.ovr, isGoalkeeper: player.position === "GK" })),
    );
    expect(Math.abs(xi - 69)).toBeLessThanOrEqual(1.2);
  });
});

describe("materialización en la partida", () => {
  it("el ascendido entra con plantilla, XI legal, presupuesto y media de club acorde", () => {
    const team = POOL_TEAMS.find((entry) => entry.name === "SC Farense")!;
    const overrides = { [team.id]: "ligaportugal" };
    const result = ensurePoolSquadsForSave({
      teamLeagueOverrides: overrides,
      myTeamId: "rma",
      season: "2027-28",
      calendarSeed: 7,
    });
    expect(result.materialized).toContain(team.id);
    expect(squadForTeam(team.id).length).toBeGreaterThanOrEqual(24);
    const xi = bestXi(team.id);
    expect(xi).toHaveLength(11);
    const xiMean = xi.reduce((sum, player) => sum + player.rating, 0) / 11;
    const ratings = leagueXiRatings("ligaportugal");
    expect(xiMean).toBeGreaterThanOrEqual(ratings[0] - 1.5);
    expect(xiMean).toBeLessThanOrEqual(ratings[Math.floor(ratings.length / 2)] + 1);
    // Presupuesto de recién ascendido, no los 2M de la ficha pool.
    expect(getFinances(team.id).budget).toBeGreaterThanOrEqual(1_500_000);
    // Media de club desde la plantilla (zona baja-media, no 50).
    const club = teamById(team.id, { teamLeagueOverrides: overrides });
    expect((club.att + club.mid + club.def) / 3).toBeGreaterThanOrEqual(62);

    // Idempotente: repetir la pasada no duplica plantilla.
    const sizeBefore = squadForTeam(team.id).length;
    const again = ensurePoolSquadsForSave({
      teamLeagueOverrides: overrides,
      myTeamId: "rma",
      season: "2027-28",
      calendarSeed: 7,
    });
    expect(again.materialized).not.toContain(team.id);
    expect(squadForTeam(team.id).length).toBe(sizeBefore);
  });

  it("repone huecos cuando la plantilla pierde jugadores entre temporadas", () => {
    const team = POOL_TEAMS.find((entry) => entry.name === "De Graafschap")!;
    const overrides = { [team.id]: "eredivisie" };
    ensurePoolSquadsForSave({
      teamLeagueOverrides: overrides,
      myTeamId: "rma",
      season: "2027-28",
      calendarSeed: 7,
    });
    const squad = squadForTeam(team.id);
    expect(squad.length).toBeGreaterThanOrEqual(24);
    // Simula ventas/contratos agotados: salen 7 jugadores.
    for (const player of squad.slice(0, 7)) setPlayerClub(String(player.ID), null);
    expect(squadForTeam(team.id).length).toBeLessThan(20);
    const result = ensurePoolSquadsForSave({
      teamLeagueOverrides: overrides,
      myTeamId: "rma",
      season: "2028-29",
      calendarSeed: 7,
    });
    expect([...result.materialized, ...result.toppedUp]).toContain(team.id);
    expect(squadForTeam(team.id).length).toBeGreaterThanOrEqual(22);
    expect(bestXi(team.id)).toHaveLength(11);
  });

  it("si el usuario desciende a la división pool, sus rivales también son creíbles", () => {
    const userTeam = teamsByLeague("ligaportugal" as never, { teamLeagueOverrides: {} })[0];
    const overrides = { [userTeam.id]: "pool-ligaportugal" };
    const result = ensurePoolSquadsForSave({
      teamLeagueOverrides: overrides,
      myTeamId: userTeam.id,
      season: "2027-28",
      calendarSeed: 7,
    });
    expect(result.materialized.length).toBeGreaterThanOrEqual(8);
    const ratings = leagueXiRatings("ligaportugal");
    for (const teamId of result.materialized) {
      const xi = bestXi(teamId);
      expect(xi).toHaveLength(11);
      const mean = xi.reduce((sum, player) => sum + player.rating, 0) / 11;
      // Nivel de segunda: por debajo de la liga, muy por encima de 48-52.
      expect(mean).toBeGreaterThanOrEqual(ratings[0] - 7);
      expect(mean).toBeGreaterThanOrEqual(58);
    }
  });

  it("el usuario puede ascender con un club pool: su roster es la plantilla generada", () => {
    const team = POOL_TEAMS.find((entry) => entry.name === "Ross County")!;
    usePlayersStore.setState({ rosterIds: [], myTeamId: team.id, budget: 0 } as never);
    ensurePoolSquadsForSave({
      teamLeagueOverrides: { [team.id]: "scottish" },
      myTeamId: team.id,
      season: "2027-28",
      calendarSeed: 7,
    });
    const state = usePlayersStore.getState();
    expect(state.rosterIds.length).toBeGreaterThanOrEqual(22);
    expect(state.budget).toBeGreaterThanOrEqual(1_500_000);
    expect(bestXi(team.id)).toHaveLength(11);
  });

  it("la fuerza del pool sigue a su plantilla, no a la ficha estática", () => {
    const team = POOL_TEAMS.find((entry) => entry.name === "Iraklis Thessaloniki")!;
    const staticOverall = (team.att + team.mid + team.def) / 3;
    const { xiRating } = materializePoolClub(team.id, "hellasliga", {
      seasonStartYear: 2027,
      seed: 7,
      overrides: { [team.id]: "hellasliga" },
    });
    const club = teamById(team.id, { teamLeagueOverrides: { [team.id]: "hellasliga" } });
    const dynamicOverall = (club.att + club.mid + club.def) / 3;
    // Grecia es fuerte (XI mínimo ~70): el ascendido se materializa por
    // encima de su ficha pool (68) y su media de club lo refleja.
    expect(xiRating).toBeGreaterThan(staticOverall);
    expect(dynamicOverall).toBeGreaterThan(staticOverall - 2);
  });
});

describe("supervivencia simulada del ascendido", () => {
  it("ya no es descenso matemático: pelea la permanencia como un ascendido real", () => {
    const leagues = ["ligaportugal", "eredivisie", "hellasliga", "brasileirao", "leaguetwo"];
    const seasonsPerLeague = 8;
    let survivals = 0;
    let lastPlaces = 0;
    let positionSum = 0;
    let runs = 0;
    let ghostLastPlaces = 0;
    let ghostRuns = 0;

    const random = poolSeededRandom("fase-h-supervivencia");
    const spy = vi.spyOn(Math, "random").mockImplementation(random);
    try {
      for (const leagueId of leagues) {
        const division = poolDivisionFor(leagueId)!;
        const poolTeam = POOL_TEAMS.find((entry) => entry.name === division.clubs[0].name)!;
        ensurePoolSquadsForSave({
          teamLeagueOverrides: { [poolTeam.id]: leagueId },
          myTeamId: "rma",
          season: "2027-28",
          calendarSeed: 7,
        });
        const realTeams = teamsByLeague(leagueId as never, { teamLeagueOverrides: {} })
          .filter((team) => !team.id.startsWith("pool-"))
          .map((team) => ({ team, xi: bestXi(team.id) }))
          .sort(
            (a, b) =>
              a.xi.reduce((s, p) => s + p.rating, 0) - b.xi.reduce((s, p) => s + p.rating, 0),
          );
        // El ascendido sustituye al descendido (el peor de la liga).
        const contenders = [
          ...realTeams.slice(1),
          {
            team: teamById(poolTeam.id, { teamLeagueOverrides: { [poolTeam.id]: leagueId } }),
            xi: bestXi(poolTeam.id),
          },
        ];
        const ghostXi = bestXi(poolTeam.id).map((player) => ({ ...player, rating: 50 }));

        const simulateSeason = (promotedXi: Player[]) => {
          const points = new Map<string, number>(contenders.map((entry) => [entry.team.id, 0]));
          const gd = new Map<string, number>(contenders.map((entry) => [entry.team.id, 0]));
          for (const home of contenders) {
            for (const away of contenders) {
              if (home.team.id === away.team.id) continue;
              const homeXi = home.team.id === poolTeam.id ? promotedXi : home.xi;
              const awayXi = away.team.id === poolTeam.id ? promotedXi : away.xi;
              const { lh, la, drawRho } = expectedGoals(home.team, away.team, homeXi, awayXi);
              const { homeGoals, awayGoals } = sampleScoreline(lh, la, drawRho);
              gd.set(home.team.id, (gd.get(home.team.id) ?? 0) + homeGoals - awayGoals);
              gd.set(away.team.id, (gd.get(away.team.id) ?? 0) + awayGoals - homeGoals);
              if (homeGoals > awayGoals)
                points.set(home.team.id, (points.get(home.team.id) ?? 0) + 3);
              else if (homeGoals < awayGoals)
                points.set(away.team.id, (points.get(away.team.id) ?? 0) + 3);
              else {
                points.set(home.team.id, (points.get(home.team.id) ?? 0) + 1);
                points.set(away.team.id, (points.get(away.team.id) ?? 0) + 1);
              }
            }
          }
          const table = [...points.entries()].sort(
            (a, b) => b[1] - a[1] || (gd.get(b[0]) ?? 0) - (gd.get(a[0]) ?? 0),
          );
          return table.findIndex(([teamId]) => teamId === poolTeam.id) + 1;
        };

        const promotedXiMean =
          contenders[contenders.length - 1].xi.reduce((s, p) => s + p.rating, 0) / 11;
        const leagueMeans = contenders
          .slice(0, -1)
          .map((entry) => entry.xi.reduce((s, p) => s + p.rating, 0) / 11)
          .sort((a, b) => a - b);
        console.log(
          `[fase-h] ${leagueId}: XI ascendido ${promotedXiMean.toFixed(1)} vs liga min ${leagueMeans[0].toFixed(1)} ` +
            `q25 ${leagueMeans[Math.floor(leagueMeans.length / 4)].toFixed(1)} med ${leagueMeans[Math.floor(leagueMeans.length / 2)].toFixed(1)}`,
        );
        for (let season = 0; season < seasonsPerLeague; season++) {
          const position = simulateSeason(contenders[contenders.length - 1].xi);
          runs += 1;
          positionSum += position;
          if (position <= contenders.length - 2) survivals += 1;
          if (position === contenders.length) lastPlaces += 1;

          const ghostPosition = simulateSeason(ghostXi);
          ghostRuns += 1;
          if (ghostPosition === contenders.length) ghostLastPlaces += 1;
        }
      }
    } finally {
      spy.mockRestore();
    }

    console.log(
      `[fase-h] ascendido pool: supervivencia ${survivals}/${runs}, último ${lastPlaces}/${runs}, ` +
        `posición media ${(positionSum / runs).toFixed(1)}; fantasma XI 50: último ${ghostLastPlaces}/${ghostRuns}`,
    );
    // Antes: último casi siempre. Ahora: supervivencia plausible de
    // ascendido real y posición media lejos del farolillo.
    expect(ghostLastPlaces / ghostRuns).toBeGreaterThan(0.7);
    expect(survivals / runs).toBeGreaterThan(0.35);
    expect(lastPlaces / runs).toBeLessThan(0.45);
  }, 240000);
});
