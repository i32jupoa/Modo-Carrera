/**
 * Fase H — harness acoplado de longevidad: mercado + economía IA +
 * progresión + cantera durante 10-15 temporadas continuas.
 *
 * Motivación (auditoría 2, hallazgo P0-1/P1-1): la simulación larga oficial
 * se apagaba (permanentes 1.859→4 y gasto 6.069→4 M€ entre t1 y t10,
 * cesiones 819→0, libres 143→920) y la élite caía a 46 jugadores ≥85 en t15
 * con una cantera que casi nunca llegaba a nivel senior (38/3.251 ≥70 tras
 * 6 años). Aquel harness además recargaba el presupuesto al inicial cada
 * verano y no incluía liquidación económica, progresión fina ni cantera.
 *
 * Este harness acopla los motores reales:
 *  - mercado diario real (`simulateDay`: verano + invierno + revisión de
 *    contratos de abril), con el club del usuario protegido;
 *  - liquidación económica real de fin de temporada
 *    (`calculateSeasonEconomyForClub`) para los 848 clubes IA, sin recarga
 *    artificial de presupuestos;
 *  - progresión real mensual + cierre (`playerProgression`) con minutos por
 *    rango en plantilla, retiradas reales (`selectSeasonRetirements`);
 *  - cantera real: intake anual, crecimiento juvenil mensual con minutos de
 *    academia y promociones al primer equipo (registro en el índice de
 *    mercado), que es la vía de relevo generacional.
 *
 * Modo rápido (siempre, `npm run test:market-longevity`): invariantes de la
 * recalibración — suelos de presupuesto por liga, liquidación sostenible
 * gastando cada verano sin saturación, y cohorte de cantera que llega a
 * nivel senior.
 *
 * Modo completo (env-gated, como marketLongSim/marketWindowSim):
 *   MARKET_LONGEVITY=1 MARKET_LONGEVITY_SEASONS=15 \
 *   MARKET_LONGEVITY_OUT=/ruta/harness.json \
 *     npx vitest run src/lib/transfers/__tests__/marketLongevity.test.ts -t acoplado
 * `MARKET_LONGEVITY_STEP=3` simula 1 de cada 3 días de ventana (protocolo
 * disperso reproducible para comparar antes/después en ~1/3 del tiempo);
 * el protocolo oficial es STEP=1 (todos los días).
 */
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import {
  resetTransferSystem,
  initializeSimulation,
  simulateDay,
  getMarketIndex,
  getClubPlayers,
  setUserClubBridge,
  updatePlayer,
  getFinances,
  setFinances,
  registerDynamicMarketPlayer,
  initialBudget,
  resetRumors,
  resetTransferHistory,
  refreshMarketValues,
  getPlayer,
  wageDemand,
} from "../index";
import { getAllTeams, teamById } from "@/data/teams";
import { calculateSeasonEconomyForClub } from "@/lib/season/seasonEconomyCore";
import { selectSeasonRetirements } from "@/lib/season/retirements";
import {
  initializeDynamicStats,
  applyMonthlyProgression,
  applySeasonEndProgression,
} from "@/lib/playerProgression";
import { buildPositions } from "@/lib/positions";
import { generateAcademyState, generateAnnualIntake } from "@/lib/academy/academyGenerator";
import { applyMonthlyYouthGrowth } from "@/lib/academy/academyProgression";
import { academyContract, academyMarketValue } from "@/lib/academy/academyAdapters";
import type { AcademyPlayer, ClubAcademyState } from "@/lib/academy/academyTypes";
import type { ClubProfile, TransferRecord } from "../types";

const RUN = process.env.MARKET_LONGEVITY === "1";
const SEASONS = Number(process.env.MARKET_LONGEVITY_SEASONS ?? 15);
const STEP = Math.max(1, Number(process.env.MARKET_LONGEVITY_STEP ?? 1));
const START_YEAR = 2026;
const M = 1_000_000;

function profileStub(leagueId: string, financialPower: number): ClubProfile {
  return {
    clubId: `stub-${leagueId}`,
    leagueId,
    financialPower,
    reputation: financialPower,
    patience: 0.5,
    aggression: 0.5,
    youthPreference: 0.5,
    veteranPreference: 0.5,
    nationalPreference: 0.5,
    leaguePreference: 0.5,
    academyFocus: 0.5,
    ambition: 0.5,
    sellingToughness: 1,
    buyingWillingness: 1,
    country: "",
    style: { pace: 0.5, passing: 0.5, physical: 0.5, defending: 0.5 },
  } as ClubProfile;
}

describe("fase H: invariantes de recalibración (rápido)", () => {
  it("los presupuestos de ligas medias ya no caen al suelo de 1,4 M€", () => {
    // Antes: Championship máximo 2,0 M€ y 17+ ligas con techo en el suelo
    // (curva potencia^7,5). Un club medio de Championship/Portugal/Brasil
    // debe poder pagar un traspaso normal de su nivel.
    expect(initialBudget(profileStub("championship", 0.43))).toBeGreaterThan(6 * M);
    expect(initialBudget(profileStub("ligaportugal", 0.38))).toBeGreaterThan(6 * M);
    expect(initialBudget(profileStub("eredivisie", 0.4))).toBeGreaterThan(6 * M);
    expect(initialBudget(profileStub("brasileirao", 0.45))).toBeGreaterThan(6 * M);
    expect(initialBudget(profileStub("laliga2", 0.36))).toBeGreaterThan(4 * M);
    // Y un club modesto sigue siendo modesto (sin inflación de presupuestos).
    expect(initialBudget(profileStub("leaguetwo", 0.1))).toBeLessThan(3 * M);
    expect(initialBudget(profileStub("premier", 0.55))).toBeLessThan(60 * M);
  });

  it("la liquidación repone a quien gasta cada verano sin saturar a quien no gasta", () => {
    const archetypes = [
      {
        name: "elite",
        league: "laliga",
        initial: 200 * M,
        wageBill: 170 * M,
        pos: 2,
        euro: "ucl" as const,
      },
      {
        name: "medio-laliga",
        league: "laliga",
        initial: 25 * M,
        wageBill: 40 * M,
        pos: 10,
        euro: null,
      },
      {
        name: "championship",
        league: "championship",
        initial: 8 * M,
        wageBill: 14 * M,
        pos: 10,
        euro: null,
      },
      {
        name: "portugal-medio",
        league: "ligaportugal",
        initial: 9 * M,
        wageBill: 12 * M,
        pos: 6,
        euro: null,
      },
      {
        name: "modesto",
        league: "sseairtricitypd",
        initial: 1.6 * M,
        wageBill: 1.5 * M,
        pos: 6,
        euro: null,
      },
    ];
    for (const a of archetypes) {
      for (const spendShare of [0.5, 0]) {
        let budget = a.initial;
        let initial = a.initial;
        for (let s = 0; s < 15; s += 1) {
          const spend = budget * spendShare;
          const r = calculateSeasonEconomyForClub({
            clubId: a.name,
            mode: "ai",
            currentBudget: budget - spend,
            initialBudget: initial,
            wageBudget: a.wageBill * 1.15,
            wageBill: a.wageBill,
            spent: spend,
            earned: 0,
            previousLeagueId: a.league,
            nextLeagueId: a.league,
            finalPosition: a.pos,
            leagueSize: 20,
            currentEuropeanCompetition: a.euro,
            nextEuropeanCompetition: a.euro,
          });
          budget = r.budget;
          initial = r.initialBudget;
        }
        // Gastando la mitad de la caja cada verano (sin contar ventas, que
        // en el mercado real reponen otra parte), a 15 temporadas el club
        // sigue teniendo un presupuesto del mismo orden (antes caía al
        // suelo: el élite terminaba en 6 M€ desde 200 M€).
        if (spendShare > 0) {
          expect(budget, `${a.name} gastando`).toBeGreaterThan(a.initial * 0.3);
        }
        // Sin gastar, el techo anti-saturación sigue mandando.
        expect(budget, `${a.name} techo`).toBeLessThanOrEqual(initial * 2.5 + 1);
      }
    }
  });

  it("la cohorte de cantera llega a nivel senior en 6 años", () => {
    // Cohorte intake de todos los clubes con el motor juvenil real y
    // minutos de academia (titulares juveniles ~270 min/mes, rotación
    // ~120, resto ~30). Antes (sin minutos en la auditoría): 38/3.251 ≥70
    // y 1 ≥80. Objetivo fase H: cientos ≥70 y decenas ≥80 por cohorte.
    const teams = getAllTeams();
    const cohort: Array<{ state: ClubAcademyState; player: AcademyPlayer }> = [];
    for (const t of teams) {
      const state = generateAcademyState("fase-h", t.id, START_YEAR);
      for (const player of generateAnnualIntake("fase-h", state, START_YEAR + 1)) {
        cohort.push({ state, player: { ...player } });
      }
    }
    expect(cohort.length).toBeGreaterThan(3000);
    // Minutos juveniles por rango dentro de cada cantera (XI + rotación).
    const byClub = new Map<string, typeof cohort>();
    for (const c of cohort) {
      if (!byClub.has(c.state.teamId)) byClub.set(c.state.teamId, []);
      byClub.get(c.state.teamId)!.push(c);
    }
    const minutesOf = new Map<string, number>();
    for (const members of byClub.values()) {
      [...members]
        .sort((a, b) => b.player.ovr - a.player.ovr)
        .forEach((c, i) => minutesOf.set(String(c.player.id), i < 11 ? 270 : i < 16 ? 150 : 45));
    }
    for (let yr = 0; yr < 6; yr += 1) {
      for (const c of cohort) {
        for (let mo = 0; mo < 10; mo += 1) {
          const month = mo + 1;
          const prevMonth = month === 1 ? 12 : month - 1;
          const prevYear = month === 1 ? START_YEAR + yr : START_YEAR + yr + 1;
          const minutes = minutesOf.get(String(c.player.id)) ?? 45;
          c.player = {
            ...c.player,
            academyStats: {
              ...(c.player.academyStats as NonNullable<AcademyPlayer["academyStats"]>),
              monthlyStats: [
                {
                  month: prevMonth,
                  year: prevYear,
                  appearances: 3,
                  minutes,
                  goals: 0,
                  assists: 0,
                  cleanSheets: 0,
                  yellowCards: 0,
                  redCards: 0,
                  ratingTotal: 21,
                  ratingCount: 3,
                  averageRating: 7.0,
                  ovr: c.player.ovr,
                },
              ],
            },
          };
          c.player = applyMonthlyYouthGrowth(
            c.player,
            c.state,
            `${START_YEAR + yr + 1}-${String(month).padStart(2, "0")}-01`,
            "fase-h",
          );
        }
        c.player = { ...c.player, age: c.player.age + 1 };
      }
    }
    const ovrs = cohort.map((c) => c.player.ovr);
    const ge70 = ovrs.filter((x) => x >= 70).length;
    const ge75 = ovrs.filter((x) => x >= 75).length;
    const ge80 = ovrs.filter((x) => x >= 80).length;
    console.log(`cantera cohorte n=${cohort.length} >=70:${ge70} >=75:${ge75} >=80:${ge80}`);
    expect(ge70).toBeGreaterThan(200);
    expect(ge80).toBeGreaterThan(8);
  }, 120_000);
});

describe("mercado largo plazo: palancas (rápido)", () => {
  it("el valor vivo sigue a OVR/edad: crecido sube y veterano baja", () => {
    const index = getMarketIndex();
    const player = [...index.byId.values()].find((p) => p.clubId && !p.retired)!;
    const original = {
      ovr: player.ovr,
      age: player.age,
      potential: player.potential,
      value: player.value,
      freeSeasons: player.freeSeasons,
    };
    try {
      updatePlayer(player.id, { ovr: 85, age: 24, potential: 88, value: 1 * M });
      refreshMarketValues(2027);
      expect(getPlayer(player.id)!.value).toBeGreaterThan(10 * M);
      updatePlayer(player.id, { ovr: 78, age: 34, potential: 78, value: 80 * M });
      refreshMarketValues(2028);
      expect(getPlayer(player.id)!.value).toBeLessThan(40 * M);
    } finally {
      updatePlayer(player.id, original);
    }
  });

  it("la ficha pedida por un libre decae con las temporadas sin club", () => {
    const index = getMarketIndex();
    const player = [...index.byId.values()].find((p) => p.clubId && !p.retired)!;
    const original = {
      clubId: player.clubId,
      value: player.value,
      contract: player.contract,
      freeSeasons: player.freeSeasons,
    };
    try {
      updatePlayer(player.id, {
        clubId: null,
        value: 5 * M,
        contract: { ...player.contract, wage: 6 * M },
        freeSeasons: 0,
      });
      const fresh = wageDemand(player.id, null);
      updatePlayer(player.id, { freeSeasons: 3 });
      const stale = wageDemand(player.id, null);
      expect(stale).toBeLessThan(fresh * 0.75);
    } finally {
      updatePlayer(player.id, original);
    }
  });

  it("el presupuesto de referencia IA se indexa +1,5% y el del usuario no", () => {
    const base = {
      clubId: "x",
      currentBudget: 50 * M,
      initialBudget: 100 * M,
      wageBudget: 50 * M,
      wageBill: 40 * M,
      spent: 0,
      earned: 0,
      previousLeagueId: "laliga",
      nextLeagueId: "laliga",
      finalPosition: 10,
      leagueSize: 20,
    };
    expect(calculateSeasonEconomyForClub({ ...base, mode: "ai" }).initialBudget).toBe(101_500_000);
    expect(calculateSeasonEconomyForClub({ ...base, mode: "user" }).initialBudget).toBe(100 * M);
  });
});

function dateRange(from: string, to: string, step: number): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (d <= end) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + step);
  }
  if (out[out.length - 1] !== to) out.push(to);
  return out;
}

const median = (xs: number[]) => {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.floor(s.length / 2)];
};

describe.skipIf(!RUN)("fase H: harness acoplado mercado+economía+progresión+cantera", () => {
  it(
    `simula ${SEASONS} temporadas continuas (step=${STEP})`,
    () => {
      const t0 = Date.now();
      resetTransferSystem();
      let userBudget = 500 * M;
      let userWageBudget = 220 * M;
      setUserClubBridge({
        clubId: "rma",
        getBudget: () => userBudget,
        setBudget: (v) => {
          userBudget = v;
        },
        getWageBudget: () => userWageBudget,
        setWageBudget: (v) => {
          userWageBudget = v;
        },
      });
      const index = getMarketIndex();
      const teams = getAllTeams();
      const academyStates = new Map<string, ClubAcademyState>(
        teams.map((t) => [t.id, generateAcademyState("fase-h", t.id, START_YEAR)]),
      );
      // Dinámicas de progresión por jugador del índice de mercado.
      const dyn = new Map<string, ReturnType<typeof initializeDynamicStats>>();
      for (const p of index.byId.values()) {
        dyn.set(p.id, initializeDynamicStats(p.ovr, p.potential));
      }
      const academyBorn = new Set<string>();
      const seasons: Array<Record<string, unknown>> = [];

      const initialStars = new Set(
        [...index.byId.values()].filter((p) => !p.retired && p.ovr >= 85).map((p) => p.id),
      );
      const initialStarClub = new Map(
        [...initialStars].map((id) => [id, index.byId.get(id)?.clubId ?? null]),
      );
      const movedInitialStars = new Set<string>();
      const populationSnap = () => {
        const act = [...index.byId.values()].filter((p) => !p.retired && p.clubId);
        const ov = act.map((p) => p.ovr);
        const free = [...index.byId.values()].filter((p) => !p.retired && !p.clubId);
        return {
          seniorN: act.length,
          ge85: ov.filter((x) => x >= 85).length,
          ge88: ov.filter((x) => x >= 88).length,
          ge80: ov.filter((x) => x >= 80).length,
          meanOvr: +(ov.reduce((s, x) => s + x, 0) / Math.max(1, ov.length)).toFixed(2),
          meanAge: +(act.reduce((s, p) => s + p.age, 0) / Math.max(1, act.length)).toFixed(1),
          freeAgents: free.length,
          freeGe70: free.filter((p) => p.ovr >= 70).length,
          free60to69: free.filter((p) => p.ovr >= 60 && p.ovr < 70).length,
          freeLt60: free.filter((p) => p.ovr < 60).length,
          freeGe75: free.filter((p) => p.ovr >= 75).length,
          freeGe80: free.filter((p) => p.ovr >= 80).length,
          freeGe85: free.filter((p) => p.ovr >= 85).length,
          freeMeanAge: +(
            free.reduce((sum, p) => sum + p.age, 0) / Math.max(1, free.length)
          ).toFixed(1),
          initialStarsMoved: movedInitialStars.size,
          initialStarsTotal: initialStars.size,
          academyGe70: act.filter((p) => academyBorn.has(p.id) && p.ovr >= 70).length,
          academyGe80: act.filter((p) => academyBorn.has(p.id) && p.ovr >= 80).length,
        };
      };

      initializeSimulation(`${START_YEAR}-07-01`);
      for (let s = 0; s < SEASONS; s += 1) {
        const year = START_YEAR + s;
        const phaseT0 = Date.now();
        const summer: TransferRecord[] = [];
        let renewals = 0;
        for (const date of dateRange(`${year}-07-01`, `${year}-09-01`, STEP)) {
          const r = simulateDay(date);
          summer.push(...r.transfers);
          renewals += r.renewals;
        }
        const winter: TransferRecord[] = [];
        for (const date of dateRange(`${year + 1}-01-01`, `${year + 1}-01-31`, STEP)) {
          const r = simulateDay(date);
          winter.push(...r.transfers);
          renewals += r.renewals;
        }
        renewals += simulateDay(`${year + 1}-04-15`).renewals;
        const marketMs = Date.now() - phaseT0;

        const perm = summer.filter((t) => t.type === "permanent" && t.fee > 0);
        for (const t of [...summer, ...winter]) {
          if (
            initialStars.has(t.playerId) &&
            t.fromClubId &&
            t.toClubId !== initialStarClub.get(t.playerId)
          ) {
            movedInitialStars.add(t.playerId);
          }
        }
        const starMoves = perm.filter((t) => (index.byId.get(t.playerId)?.ovr ?? 0) >= 85);
        const tierOf = (league: string) =>
          ["premier", "laliga", "seriea", "bundesliga", "ligue1"].includes(league)
            ? "top5"
            : ["championship", "laliga2", "ligaportugal", "eredivisie", "brasileirao"].includes(
                  league,
                )
              ? "media"
              : "resto";
        const tierStats: Record<
          string,
          { budget: number; wage: number; initial: number; wageBudget: number; xi: number }
        > = {};
        for (const tier of ["top5", "media", "resto"]) {
          const members = teams.filter((t) => t.id !== "rma" && tierOf(t.league) === tier);
          tierStats[tier] = {
            budget: +median(members.map((t) => getFinances(t.id).budget / M)).toFixed(2),
            wage: +median(members.map((t) => getFinances(t.id).wageBill / M)).toFixed(2),
            initial: +median(members.map((t) => getFinances(t.id).initialBudget / M)).toFixed(2),
            wageBudget: +median(members.map((t) => getFinances(t.id).wageBudget / M)).toFixed(2),
            xi: +median(
              members.map((t) => {
                const sq = getClubPlayers(t.id)
                  .map((pl) => pl.ovr)
                  .sort((a, b) => b - a)
                  .slice(0, 11);
                return sq.reduce((sum, x) => sum + x, 0) / Math.max(1, sq.length);
              }),
            ).toFixed(1),
          };
        }
        const budgets = teams
          .filter((t) => t.id !== "rma")
          .map((t) => getFinances(t.id).budget / M);
        const wageBills = teams
          .filter((t) => t.id !== "rma")
          .map((t) => getFinances(t.id).wageBill / M);
        const squadSizes = teams.map((t) => getClubPlayers(t.id).length);
        const contractYears = [...index.byId.values()]
          .filter((p) => !p.retired && p.clubId)
          .map((p) => p.contract.yearsLeft);
        const row: Record<string, unknown> = {
          season: s + 1,
          label: `${year}/${String(year + 1).slice(2)}`,
          permanent: perm.length,
          spendM: +(perm.reduce((sum, t) => sum + t.fee, 0) / M).toFixed(0),
          maxFeeM: perm.length ? +(Math.max(...perm.map((t) => t.fee)) / M).toFixed(1) : 0,
          over50: perm.filter((t) => t.fee > 50 * M).length,
          over80: perm.filter((t) => t.fee > 80 * M).length,
          over100: perm.filter((t) => t.fee > 100 * M).length,
          clausePayments: perm.filter((t) => t.isReleaseClause).length,
          star85Moves: starMoves.length,
          star85MeanFeeM: starMoves.length
            ? +(starMoves.reduce((sum, t) => sum + t.fee, 0) / starMoves.length / M).toFixed(1)
            : 0,
          tierStats,
          loans: summer.filter((t) => t.type.startsWith("loan")).length,
          free: summer.filter((t) => t.type === "free").length,
          winterPermanent: winter.filter((t) => t.type === "permanent" && t.fee > 0).length,
          renewals,
          medianBudgetM: +median(budgets).toFixed(2),
          medianWageBillM: +median(wageBills).toFixed(2),
          medianSquad: median(squadSizes),
          squadsFull34: squadSizes.filter((x) => x >= 34).length,
          contractsExpiring1: contractYears.filter((y) => y <= 1).length,
          ...populationSnap(),
          seconds: +((Date.now() - t0) / 1000).toFixed(0),
        };
        seasons.push(row);
        console.log(JSON.stringify(row));
        // Escritura incremental: una corrida de 15 temporadas no debe
        // perder las temporadas ya medidas si el worker muere por memoria.
        if (process.env.MARKET_LONGEVITY_OUT) {
          fs.appendFileSync(
            `${process.env.MARKET_LONGEVITY_OUT}.jsonl`,
            `${JSON.stringify(row)}\n`,
          );
        }
        // Rumores e historial no influyen en las decisiones de mercado y
        // acumulan decenas de miles de entradas por temporada.
        resetRumors();
        resetTransferHistory();
        (globalThis as { gc?: () => void }).gc?.();
        if (s === SEASONS - 1) break;

        const closeT0 = Date.now();
        // --- Liquidación económica real (sin recarga artificial) ---
        // Posición aproximada por fuerza de plantilla dentro de la liga.
        const byLeague = new Map<string, typeof teams>();
        for (const t of teams) {
          if (!byLeague.has(t.league)) byLeague.set(t.league, []);
          byLeague.get(t.league)!.push(t);
        }
        const positionOf = new Map<string, number>();
        for (const members of byLeague.values()) {
          [...members]
            .sort((a, b) => {
              const rating = (id: string) => {
                const sq = getClubPlayers(id)
                  .map((p) => p.ovr)
                  .sort((x, y) => y - x)
                  .slice(0, 11);
                return sq.reduce((sum, x) => sum + x, 0) / Math.max(1, sq.length);
              };
              return rating(b.id) - rating(a.id);
            })
            .forEach((t, i) => positionOf.set(t.id, i + 1));
        }
        for (const t of teams) {
          if (t.id === "rma") continue;
          const fin = getFinances(t.id);
          const leagueSize = byLeague.get(t.league)?.length ?? 20;
          const r = calculateSeasonEconomyForClub({
            clubId: t.id,
            mode: "ai",
            currentBudget: fin.budget,
            initialBudget: fin.initialBudget,
            wageBudget: fin.wageBudget,
            wageBill: fin.wageBill,
            spent: fin.spent,
            earned: fin.earned,
            previousLeagueId: t.league,
            nextLeagueId: t.league,
            finalPosition: positionOf.get(t.id) ?? null,
            leagueSize,
          });
          setFinances({
            ...fin,
            budget: r.budget,
            initialBudget: r.initialBudget,
            wageBudget: r.wageBudget,
            wageBill: r.wageBill,
            totalBudget: r.totalBudget,
            spent: 0,
            earned: 0,
          });
        }

        const economyMs = Date.now() - closeT0;
        const progT0 = Date.now();
        // --- Progresión real + envejecimiento + retiradas ---
        const starterIds = new Set<string>();
        const rotationIds = new Set<string>();
        for (const t of teams) {
          const sq = [...getClubPlayers(t.id)].sort((a, b) => b.ovr - a.ovr);
          sq.slice(0, 11).forEach((p) => starterIds.add(p.id));
          sq.slice(11, 18).forEach((p) => rotationIds.add(p.id));
        }
        // Media real de plantilla por club, como en producción
        // (applyMonthlyProgressionToAllPlayers), no un 72 fijo para todos:
        // el fijo hacía progresar igual a la estrella de un grande y a la
        // de un modesto.
        const clubAvgOvr = new Map<string, number>();
        for (const t of teams) {
          const sq = getClubPlayers(t.id);
          if (sq.length) {
            clubAvgOvr.set(t.id, sq.reduce((sum, p) => sum + p.ovr, 0) / sq.length);
          }
        }
        for (const p of [...index.byId.values()]) {
          if (p.retired) continue;
          if (!p.clubId) {
            // En producción el libre también envejece, pierde nivel sin
            // competir y puede retirarse (antes el harness lo congelaba y
            // el pool de libres crecía como artefacto de medición).
            const decline = p.age >= 33 ? 2 : p.age >= 30 ? 1 : 0;
            updatePlayer(p.id, {
              age: p.age + 1,
              ovr: Math.max(40, p.ovr - decline),
              potential: Math.max(40, p.potential - decline),
              freeSinceYear: p.freeSinceYear ?? year,
            });
            continue;
          }
          let d = dyn.get(p.id);
          if (!d) {
            d = initializeDynamicStats(p.ovr, p.potential);
            dyn.set(p.id, d);
          }
          const apps = starterIds.has(p.id) ? 30 : rotationIds.has(p.id) ? 16 : 6;
          const mins = starterIds.has(p.id) ? 2550 : rotationIds.has(p.id) ? 1100 : 350;
          // Nota según el motor de partido real (misma fórmula auditada que
          // player-population-balance-test): la anterior (6,55 + 0,022/OVR,
          // un 85 titular con 6,96 permanente) no la produce el juego e
          // inflaba la cola élite del harness a 425-505 jugadores ≥85
          // (producción fase H: 132 a t15), estrangulando masas salariales
          // que en la partida real no se estrangulan igual.
          const rating = Math.min(
            7.3,
            Math.max(6.05, 6.4 + (p.ovr - 72) * 0.01 + (starterIds.has(p.id) ? 0.05 : -0.08)),
          );
          const pos = buildPositions(p.position, "");
          const isFwd = ["DC", "ED", "EI"].includes(pos[0]);
          const isDef = ["DFC", "LD", "LI", "GK"].includes(pos[0]);
          const goals = starterIds.has(p.id)
            ? isFwd
              ? Math.max(0, Math.round((p.ovr - 62) * 0.55))
              : isDef
                ? 1
                : 4
            : isFwd
              ? 2
              : 0;
          for (let month = 0; month < 10; month += 1) {
            const f = (month + 1) / 10;
            Object.assign(d, {
              seasonAppearances: Math.round(apps * f),
              seasonMinutes: Math.round(mins * f),
              seasonGoals: Math.round(goals * f),
              seasonAssists: Math.round((starterIds.has(p.id) ? 5 : 1) * f),
              seasonCleanSheets: Math.round((isDef && starterIds.has(p.id) ? 9 : 2) * f),
              seasonMVPs: Math.round((starterIds.has(p.id) && p.ovr >= 85 ? 3 : 0) * f),
              seasonAverageRating: rating,
              seasonRatingCount: Math.round(apps * f),
              seasonRatingTotal: rating * Math.round(apps * f),
            });
            d = applyMonthlyProgression(d, p.age, pos, month, year + 1, {
              teamAverageOVR: clubAvgOvr.get(p.clubId) ?? 72,
            });
          }
          d = applySeasonEndProgression(d, p.age, pos, s + 1, "fase-h", {
            teamAverageOVR: clubAvgOvr.get(p.clubId) ?? 72,
          });
          // Recorte de memoria del harness: la serie mensual completa de
          // 25.000 jugadores x 150 meses no aporta a la medición.
          d.monthlyStats = (d.monthlyStats ?? []).slice(-2);
          d.careerSeasons = (d.careerSeasons ?? []).slice(-2);
          dyn.set(p.id, d);
          const newOvr = Math.round(Math.max(40, Math.min(99, d.currentOVR)));
          updatePlayer(p.id, {
            age: p.age + 1,
            ovr: newOvr,
            potential: Math.max(newOvr, Math.round(d.potentialOVR)),
            freeSinceYear: null,
          });
        }
        // Valor vivo: solo con la palanca activada (medición antes/después
        // con el mismo harness; antes el valor quedaba congelado como en
        // producción, sin la actualización inventada que tenía el harness).
        if (process.env.MARKET_LONGEVITY_REFRESH_VALUES === "1") {
          refreshMarketValues(year + 1);
        }
        const cands = [...index.byId.values()]
          .filter((p) => !p.retired)
          .map((p) => ({
            id: p.id,
            name: p.name,
            age: p.age,
            ovr: p.ovr,
            clubId: p.clubId,
            isGoalkeeper: p.group === "GK",
            contractYearsLeft: p.contract.yearsLeft,
            freeSeasons: p.freeSeasons ?? 0,
          }));
        const rets = selectSeasonRetirements(cands, {
          seed: 99,
          season: `s${s + 1}`,
          retiredAt: `${year + 1}-06-30`,
        });
        for (const r of rets) updatePlayer(r.playerId, { retired: true, clubId: null });

        const progMs = Date.now() - progT0;
        const acadT0 = Date.now();
        // --- Cantera real: crecimiento, intake y promociones ---
        let promoted = 0;
        for (const t of teams) {
          const state = academyStates.get(t.id)!;
          const ranked = [...state.players].sort((a, b) => b.ovr - a.ovr);
          const minutesOf = new Map(
            ranked.map((p, i) => [String(p.id), i < 11 ? 270 : i < 16 ? 150 : 45]),
          );
          let players = state.players.map((p) => ({ ...p }));
          for (let month = 1; month <= 10; month += 1) {
            players = players.map((p) => {
              const minutes = minutesOf.get(String(p.id)) ?? 45;
              const withStats: AcademyPlayer = {
                ...p,
                academyStats: {
                  ...(p.academyStats as NonNullable<AcademyPlayer["academyStats"]>),
                  monthlyStats: [
                    {
                      month: month === 1 ? 12 : month - 1,
                      year: month === 1 ? year : year + 1,
                      appearances: 3,
                      minutes,
                      goals: 0,
                      assists: 0,
                      cleanSheets: 0,
                      yellowCards: 0,
                      redCards: 0,
                      // Nota de cantera de producción (~6,5 de media en
                      // simulateParticipant), no 7,0 fijo para todos.
                      ratingTotal: (minutes >= 270 ? 6.6 : minutes >= 150 ? 6.45 : 6.3) * 3,
                      ratingCount: 3,
                      averageRating: minutes >= 270 ? 6.6 : minutes >= 150 ? 6.45 : 6.3,
                      ovr: p.ovr,
                    },
                  ],
                },
              };
              const grown = applyMonthlyYouthGrowth(
                withStats,
                state,
                `${year + 1}-${String(month).padStart(2, "0")}-01`,
                "fase-h",
              );
              if (grown.academyStats?.monthlyStats) {
                grown.academyStats = {
                  ...grown.academyStats,
                  monthlyStats: grown.academyStats.monthlyStats.slice(-2),
                };
              }
              return grown;
            });
          }
          players = players
            .map((p) => ({
              ...p,
              age: p.age + 1,
              contractYearsLeft: Math.max(0, p.contractYearsLeft - 1),
            }))
            .filter((p) => p.age <= 21);
          const nextState: ClubAcademyState = { ...state, players, lastIntakeSeason: year + 1 };
          const intake = generateAnnualIntake("fase-h", nextState, year + 1);
          players = [...players, ...intake];
          // Promoción IA: hasta 2 por club, edad ≥18, mejores por OVR+potencial,
          // sin superar plantilla de 32 (deja sitio al mercado).
          const squadSize = getClubPlayers(t.id).length;
          const ready = players
            .filter((p) => p.age >= 18 && p.status === "academy")
            .sort((a, b) => b.ovr + b.potential * 0.15 - (a.ovr + a.potential * 0.15))
            .slice(0, Math.max(0, Math.min(2, 32 - squadSize)));
          for (const cand of ready) {
            if (t.id === "rma") continue;
            const group =
              cand.positions[0] === "GK"
                ? "GK"
                : cand.positions[0] === "DFC"
                  ? "CB"
                  : ["LD", "LI"].includes(cand.positions[0])
                    ? "FB"
                    : ["ED", "EI"].includes(cand.positions[0])
                      ? "WING"
                      : cand.positions[0] === "DC"
                        ? "ST"
                        : "CM";
            registerDynamicMarketPlayer({
              id: String(cand.id),
              name: cand.name,
              age: cand.age,
              ovr: Math.round(cand.internalOvr ?? cand.ovr),
              potential: Math.round(cand.potential),
              position: cand.positions[0] ?? "MC",
              group: group as never,
              nation: cand.nation,
              clubId: t.id,
              leagueId: t.league,
              value: academyMarketValue(cand),
              contract: academyContract(cand),
              personality: {
                ambition: 0.62,
                loyalty: 0.82,
                greed: 0.18,
                playingTimeDesire: 0.8,
                adventure: 0.3,
              },
              transferListed: false,
              listReason: null,
              loanListed: false,
              loanClubId: null,
              loanOwnerClubId: null,
              loanEndDate: null,
              minutesShare: 0,
              attributes: {
                pace: cand.attributes.PAC,
                passing: cand.attributes.PAS,
                physical: cand.attributes.PHY,
                defending: cand.attributes.DEF,
              },
              academyStatus: "promoted",
              academyParentClubId: t.id,
            } as never);
            academyBorn.add(String(cand.id));
            promoted += 1;
          }
          const readyIds = new Set(ready.map((p) => p.id));
          academyStates.set(t.id, {
            ...nextState,
            players: players.filter((p) => !readyIds.has(p.id)),
          });
        }
        console.log(
          `  cierre t${s + 1}: retiradas=${rets.length} promociones=${promoted} ` +
            `mercado=${Math.round(marketMs / 1000)}s economia=${Math.round(economyMs / 1000)}s ` +
            `progresion=${Math.round(progMs / 1000)}s cantera=${Math.round((Date.now() - acadT0) / 1000)}s`,
        );
      }

      const first = seasons[0];
      const at = (n: number) => seasons[Math.min(n, seasons.length) - 1];
      const summary = {
        seasons: SEASONS,
        step: STEP,
        seconds: +((Date.now() - t0) / 1000).toFixed(0),
        ratios: {
          permanentT10overT1: +(
            Number(at(10).permanent) / Math.max(1, Number(first.permanent))
          ).toFixed(3),
          spendT10overT1: +(Number(at(10).spendM) / Math.max(1, Number(first.spendM))).toFixed(3),
          loansT10overT1: +(Number(at(10).loans) / Math.max(1, Number(first.loans))).toFixed(3),
          freeT10overT1: +(Number(at(10).free) / Math.max(1, Number(first.free))).toFixed(3),
        },
      };
      console.log("RESUMEN FASE H", JSON.stringify(summary, null, 2));
      if (process.env.MARKET_LONGEVITY_OUT) {
        fs.writeFileSync(
          process.env.MARKET_LONGEVITY_OUT,
          JSON.stringify({ summary, seasons }, null, 2),
        );
      }
      // Bandas de longevidad: la ventana 10 sigue viva del mismo orden que
      // la 1 y la élite no se desploma ni se infla a 15 temporadas.
      // Medido fase H (step 3): perm 0,65, gasto 0,63, cesiones 305 en t10
      // (antes: 21 perm, 18 M€, 11 cesiones). Las cesiones caen en ratio
      // porque t1 se infla con plantillas de 29 y muchos cedibles; la banda
      // es absoluta. Los libres siguen altos (~2.300 en t10) por la
      // rotación de contratos: es el residuo documentado de la fase, no el
      // apagón (antes el mercado de pago era 21 operaciones).
      if (SEASONS >= 10) {
        expect(summary.ratios.permanentT10overT1).toBeGreaterThan(0.45);
        expect(summary.ratios.spendT10overT1).toBeGreaterThan(0.4);
        expect(Number(at(10).loans)).toBeGreaterThanOrEqual(250);
        expect(Number(at(10).free)).toBeLessThan(2600);
        expect(Number(at(10).permanent)).toBeGreaterThan(800);
      }
      if (SEASONS >= 15) {
        expect(Number(at(15).ge85)).toBeGreaterThanOrEqual(65);
        expect(Number(at(15).ge85)).toBeLessThanOrEqual(230);
        expect(Number(at(15).academyGe80)).toBeGreaterThan(10);
      }
      expect(seasons.length).toBe(SEASONS);
    },
    180 * 60 * 1000,
  );
});
