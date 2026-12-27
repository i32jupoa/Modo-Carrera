/**
 * Auditoría 23-12-2026 (tarde): premios económicos europeos por rendimiento.
 *
 * Tabla real UEFA 2024/25 (circular de distribución 2024-27):
 * - Champions: participación 18,62 M€, victoria 2,1 M€, empate 0,7 M€,
 *   octavos 11 M€, cuartos 12,5 M€, semis 15 M€, finalista 18,5 M€ y
 *   extra de campeón 6,5 M€ (25 M€ en total por la final, no 18,5+25).
 * - Europa League: 4,31 M€, 450.000 €, 150.000 €, 1,75 M€, 2,5 M€,
 *   4,2 M€, finalista 7 M€ y extra de campeón 6 M€ (13 M€ en total).
 * - Conference League: 3,17 M€, 400.000 €, 133.000 €, 800.000 €,
 *   1,3 M€, 2,5 M€, finalista 4 M€ y extra de campeón 3 M€ (7 M€ total).
 *
 * Antes del arreglo, reproducido por los caminos reales (crear partida,
 * commit en vivo, procesador de eliminatorias y liquidación de fin de
 * temporada): Europa/Conference cobraban las cifras de Champions en
 * participación, victoria/empate y cada ronda; el campeón cobraba
 * finalista + 25 M€ encima; los 8 primeros de la fase liga nunca
 * cobraban el premio de octavos (solo los ganadores del playoff); y la
 * liquidación de fin de temporada volvía a pagar participación (y título)
 * al usuario de Europa/Conference, porque solo excluía Champions.
 *
 * jsdom, sin navegador real ni el save de Álvaro.
 */
import { describe, expect, it } from "vitest";
import {
  commitLiveFixtureResult,
  grantEuropeanParticipationAtSeasonStart,
  newSave,
  processEuropeanKnockoutProgress,
  processUCLKnockoutProgress,
  type SaveGame,
} from "@/lib/store";
import { usePlayersStore } from "@/store/playersStore";
import { getInitialEuropeanQualification } from "@/lib/season/europeanQualification";
import { calculateSeasonEconomyForClub } from "@/lib/season/seasonEconomyCore";

type Comp = "ucl" | "uel" | "uecl";

const PRIZES: Record<
  Comp,
  {
    participation: number;
    win: number;
    draw: number;
    r16: number;
    qf: number;
    sf: number;
    finalist: number;
    championExtra: number;
  }
> = {
  ucl: {
    participation: 18_620_000,
    win: 2_100_000,
    draw: 700_000,
    r16: 11_000_000,
    qf: 12_500_000,
    sf: 15_000_000,
    finalist: 18_500_000,
    championExtra: 6_500_000,
  },
  uel: {
    participation: 4_310_000,
    win: 450_000,
    draw: 150_000,
    r16: 1_750_000,
    qf: 2_500_000,
    sf: 4_200_000,
    finalist: 7_000_000,
    championExtra: 6_000_000,
  },
  uecl: {
    participation: 3_170_000,
    win: 400_000,
    draw: 133_000,
    r16: 800_000,
    qf: 1_300_000,
    sf: 2_500_000,
    finalist: 4_000_000,
    championExtra: 3_000_000,
  },
};

const log = (...a: unknown[]) => console.log("[premios-europeos]", ...a);
const budget = () => usePlayersStore.getState().budget;
const setBudget = (amount: number) =>
  usePlayersStore.setState({ budget: amount, wageBudget: 40_000_000 } as never);

function participantsOf(comp: Comp): string[] {
  return [...getInitialEuropeanQualification(2026)[comp]];
}

function fixtureListKey(comp: Comp): string {
  return comp === "ucl" ? "uclFixtures" : comp === "uel" ? "uelFixtures" : "ueclFixtures";
}

function ledgerKey(comp: Comp): string {
  return comp === "ucl"
    ? "uclPrizesAwarded"
    : comp === "uel"
      ? "uelPrizesAwarded"
      : "ueclPrizesAwarded";
}

function notices(save: SaveGame, needle: string) {
  return (save.seasonNotifications ?? []).filter((n: any) => String(n.id).includes(needle));
}

describe("auditoría premios europeos · participación y fase liga", () => {
  it.each(["ucl", "uel", "uecl"] as Comp[])(
    "%s: participación, victoria y empate con la tabla de su competición, sin dobles cobros",
    (comp) => {
      localStorage.clear();
      const participants = participantsOf(comp);
      const user = participants[0];
      const prizes = PRIZES[comp];
      let save = newSave(user) as SaveGame & Record<string, any>;

      const atCreation = notices(save, `:financial_income:${comp}:participation`);
      log(comp, "participación al crear", atCreation.map((n: any) => n.amount));
      expect(atCreation).toHaveLength(1);

      // Save antiguo que ya cobró (con la cifra vieja): ni se le quita
      // dinero ni se le vuelve a pagar al cargar/otorgar de nuevo.
      save[ledgerKey(comp)] = ["participation"];
      save.financialIncomeLedger = [`${save.season}:financial_income:${comp}:participation`];
      save.seasonNotifications = [
        {
          id: `${save.season}:financial_income:${comp}:participation`,
          season: save.season,
          date: "2026-07-01",
          teamId: user,
          amount: 18_600_000,
          category: "Premio deportivo",
          message: "histórico",
          read: true,
        },
      ];
      setBudget(100_000_000);
      save = grantEuropeanParticipationAtSeasonStart(save) as typeof save;
      log(comp, "save antiguo ya cobrado: delta", budget() - 100_000_000);
      expect(budget()).toBe(100_000_000);
      expect(notices(save, `:financial_income:${comp}:participation`)[0].amount).toBe(18_600_000);

      // Participación desde cero, dos veces: cobra una.
      save[ledgerKey(comp)] = [];
      save.financialIncomeLedger = [];
      save.seasonNotifications = [];
      setBudget(100_000_000);
      save = grantEuropeanParticipationAtSeasonStart(save) as typeof save;
      const afterFirst = budget();
      save = grantEuropeanParticipationAtSeasonStart(save) as typeof save;
      log(comp, "participación delta", afterFirst - 100_000_000, "segunda vez", budget() - afterFirst);
      const budgetAfterParticipation = budget();

      // Victoria y empate de fase liga por el commit en vivo real.
      const key = fixtureListKey(comp);
      const mkFixture = (id: string, round: string, opponent: string) => ({
        id,
        competition: comp,
        europeanCompetition: comp,
        league: save.myLeague,
        matchday: 101,
        date: "2026-09-15",
        homeId: user,
        awayId: opponent,
        round,
      });
      save[key] = [
        mkFixture(`audit-${comp}-win`, "Jornada 1", participants[1]),
        mkFixture(`audit-${comp}-draw`, "Jornada 2", participants[2]),
      ];
      const liveResult = (homeGoals: number, awayGoals: number) => ({
        homeGoals,
        awayGoals,
        events: [],
        cards: [],
        injuries: [],
        highlights: [],
        ratings: [],
        substitutions: [],
        xgHome: 1.5,
        xgAway: 0.5,
        mvp: null,
      });
      setBudget(100_000_000);
      save = commitLiveFixtureResult(save, `audit-${comp}-win`, liveResult(2, 0)) as typeof save;
      const afterWin = budget();
      save = commitLiveFixtureResult(save, `audit-${comp}-draw`, liveResult(1, 1)) as typeof save;
      const afterDraw = budget();
      // Re-commit del mismo partido: el ledger impide el doble cobro.
      save = commitLiveFixtureResult(save, `audit-${comp}-win`, liveResult(2, 0)) as typeof save;
      log(
        comp,
        "victoria delta",
        afterWin - 100_000_000,
        "empate delta",
        afterDraw - afterWin,
        "re-commit delta",
        budget() - afterDraw,
      );
      expect(afterWin - 100_000_000).toBe(prizes.win);
      expect(afterDraw - afterWin).toBe(prizes.draw);
      expect(budget()).toBe(afterDraw);
      expect(atCreation[0].amount).toBe(prizes.participation);
      expect(afterFirst - 100_000_000).toBe(prizes.participation);
      expect(budgetAfterParticipation).toBe(afterFirst);
    },
    180000,
  );
});

function tieFixtures(
  comp: Comp,
  round: string,
  index: number,
  winner: string,
  loser: string,
  winnerHomeFirst: boolean,
) {
  const prefix = comp;
  const leg1 = winnerHomeFirst
    ? { homeId: winner, awayId: loser, result: { homeGoals: 2, awayGoals: 0 } }
    : { homeId: loser, awayId: winner, result: { homeGoals: 0, awayGoals: 2 } };
  const leg2 = winnerHomeFirst
    ? { homeId: loser, awayId: winner, result: { homeGoals: 0, awayGoals: 1 } }
    : { homeId: winner, awayId: loser, result: { homeGoals: 1, awayGoals: 0 } };
  return [
    {
      id: `${prefix}-${round}-${index}-leg1`,
      competition: comp,
      europeanCompetition: comp,
      matchday: 200,
      date: "2027-02-16",
      round: `${round === "playoff" ? "Playoff" : round.toUpperCase()}-Leg1`,
      ...leg1,
    },
    {
      id: `${prefix}-${round}-${index}-leg2`,
      competition: comp,
      europeanCompetition: comp,
      matchday: 207,
      date: "2027-02-23",
      round: `${round === "playoff" ? "Playoff" : round.toUpperCase()}-Leg2`,
      ...leg2,
    },
  ];
}

function knockoutSave(comp: Comp, userTop8: boolean) {
  const participants = participantsOf(comp);
  const user = participants[0];
  const ordered = userTop8
    ? participants
    : [participants[8], ...participants.slice(1, 8), user, ...participants.slice(9)];
  // ordered[0..7] top-8, ordered[8..23] playoff. Si el usuario va por
  // playoff queda 9º y gana la eliminatoria 6, que desemboca en R16-1.
  const table = ordered.map((teamId, i) => ({
    teamId,
    played: 8,
    won: 8 - Math.floor(i / 5),
    drawn: 0,
    lost: Math.floor(i / 5),
    gf: 30 - i,
    ga: i,
    gd: 30 - 2 * i,
    points: 24 - i,
  }));
  const save = newSave(user) as SaveGame & Record<string, any>;
  save.financialIncomeLedger = [];
  save.seasonNotifications = [];
  save.uclPrizesAwarded = [];
  save.uelPrizesAwarded = [];
  save.ueclPrizesAwarded = [];
  save.currentDate = "2027-06-10";

  const playoffWinners: string[] = [];
  const fixtures: any[] = [];
  for (let i = 0; i < 8; i++) {
    const winner = !userTop8 && i === 6 ? user : ordered[8 + i];
    const loser = ordered[23 - i] === winner ? ordered[22 - i] : ordered[23 - i];
    playoffWinners.push(winner);
    fixtures.push(...tieFixtures(comp, "playoff", i, winner, loser, true));
  }
  // Octavos: el top-8 juega la ida fuera (el ganador del playoff entra
  // como local de la ida al propagarse); quien viene del playoff, al revés.
  for (let i = 0; i < 8; i++) {
    if (i === 0) {
      const opponent = userTop8 ? playoffWinners[6] : ordered[0];
      fixtures.push(...tieFixtures(comp, "r16", i, user, opponent, !userTop8));
    } else {
      fixtures.push(...tieFixtures(comp, "r16", i, ordered[i], playoffWinners[i], false));
    }
  }
  for (let i = 0; i < 4; i++) {
    fixtures.push(
      ...tieFixtures(comp, "qf", i, i === 0 ? user : ordered[i + 1], ordered[12 + i], true),
    );
  }
  for (let i = 0; i < 2; i++) {
    fixtures.push(
      ...tieFixtures(comp, "sf", i, i === 0 ? user : ordered[1], ordered[5 + i], true),
    );
  }
  fixtures.push({
    id: `${comp}-final`,
    competition: comp,
    europeanCompetition: comp,
    matchday: 339,
    date: "2027-06-05",
    round: "Final",
    homeId: user,
    awayId: ordered[1],
    result: { homeGoals: 2, awayGoals: 1 },
  });

  const state = {
    phase: "playoff",
    seasonNumber: 1,
    participants,
    table,
    leaguePhaseTable: table,
    bracket: [],
    drawState: { leagueDone: true, playoffDone: true, knockoutDone: true },
    knockoutSeedRanks: {},
  };
  if (comp === "ucl") {
    save.ucl = state;
    save.uclFixtures = fixtures;
    save.uclChampion = null;
  } else {
    save[comp] = state;
    save[fixtureListKey(comp)] = fixtures;
    save[`${comp}Champion`] = null;
  }
  return { save, user };
}

function processKnockout(save: SaveGame, comp: Comp): SaveGame {
  return comp === "ucl"
    ? processUCLKnockoutProgress(save, 400)
    : processEuropeanKnockoutProgress(save, comp, 401);
}

describe("auditoría premios europeos · eliminatorias hasta campeón", () => {
  it.each(["ucl", "uel", "uecl"] as Comp[])(
    "%s: top-8 directo cobra octavos, cuartos, semis, finalista y extra de campeón una sola vez",
    (comp) => {
      localStorage.clear();
      const prizes = PRIZES[comp];
      const { save: initial, user } = knockoutSave(comp, true);
      setBudget(100_000_000);
      const processed = processKnockout(initial, comp) as SaveGame & Record<string, any>;
      const afterFirst = budget();
      const again = processKnockout(processed, comp) as SaveGame & Record<string, any>;
      const expected =
        prizes.r16 + prizes.qf + prizes.sf + prizes.finalist + prizes.championExtra;
      const amounts = Object.fromEntries(
        ["advanceR16", "advanceQF", "advanceSF", "finalist", "champion"].map((k) => [
          k,
          notices(again, `:${comp}:${k}-${user}`).map((n: any) => n.amount),
        ]),
      );
      log(comp, "top8 campeón delta", afterFirst - 100_000_000, "esperado", expected, amounts);
      expect(afterFirst - 100_000_000).toBe(expected);
      expect(budget()).toBe(afterFirst);
      expect(amounts.advanceR16).toEqual([prizes.r16]);
      expect(amounts.advanceQF).toEqual([prizes.qf]);
      expect(amounts.advanceSF).toEqual([prizes.sf]);
      expect(amounts.finalist).toEqual([prizes.finalist]);
      expect(amounts.champion).toEqual([prizes.championExtra]);
      expect(again[ledgerKey(comp)]).toContain(`advanceR16-${user}`);
    },
    180000,
  );

  it.each(["ucl", "uel"] as Comp[])(
    "%s: ganador del playoff cobra octavos una sola vez (sin duplicar por top-8)",
    (comp) => {
      localStorage.clear();
      const prizes = PRIZES[comp];
      const { save: initial, user } = knockoutSave(comp, false);
      setBudget(100_000_000);
      const processed = processKnockout(initial, comp) as SaveGame & Record<string, any>;
      const again = processKnockout(processed, comp) as SaveGame & Record<string, any>;
      const expected =
        prizes.r16 + prizes.qf + prizes.sf + prizes.finalist + prizes.championExtra;
      log(comp, "playoff campeón delta", budget() - 100_000_000, "esperado", expected);
      expect(budget() - 100_000_000).toBe(expected);
      expect(notices(again, `:${comp}:advanceR16-${user}`)).toHaveLength(1);
    },
    180000,
  );
});

describe("auditoría premios europeos · liquidación de fin de temporada", () => {
  const base = {
    clubId: "audit-club",
    currentBudget: 50_000_000,
    initialBudget: 50_000_000,
    wageBudget: 20_000_000,
    wageBill: 15_000_000,
    spent: 0,
    earned: 0,
    previousLeagueId: "laliga",
    nextLeagueId: "laliga",
    finalPosition: 5,
    leagueSize: 20,
  };

  it.each(["ucl", "uel", "uecl"] as Comp[])(
    "%s: al usuario ya pagado en vivo no se le repite participación ni título; la IA sí cobra",
    (comp) => {
      const userPaid = calculateSeasonEconomyForClub({
        ...base,
        mode: "user",
        currentEuropeanCompetition: comp,
        europeanChampion: comp,
        userUclPrizeLedgerAlreadyPaid: true,
        userEuropeanPrizeLedgerAlreadyPaid: true,
      } as never);
      const ai = calculateSeasonEconomyForClub({
        ...base,
        mode: "ai",
        currentEuropeanCompetition: comp,
        europeanChampion: comp,
      });
      log(
        comp,
        "liquidación usuario participación/título",
        userPaid.breakdown.europeanParticipationRevenue,
        userPaid.breakdown.europeanChampionPrize,
        "IA",
        ai.breakdown.europeanParticipationRevenue,
        ai.breakdown.europeanChampionPrize,
      );
      expect(userPaid.breakdown.europeanParticipationRevenue).toBe(0);
      expect(userPaid.breakdown.europeanChampionPrize).toBe(0);
      expect(ai.breakdown.europeanParticipationRevenue).toBeGreaterThan(0);
      expect(ai.breakdown.europeanChampionPrize).toBeGreaterThan(0);
    },
  );
});
