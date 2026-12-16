/**
 * Simulación larga continua (varias temporadas) para verificar las sorpresas
 * de estrella y la cobertura de rumores a lo largo del tiempo. No corre en la
 * suite normal: se activa con MARKET_LONG_SIM=1.
 *
 *   MARKET_LONG_SIM=1 MARKET_LONG_SEASONS=10 MARKET_LONG_OUT=/tmp/largo.json \
 *     npx vitest run src/lib/transfers/__tests__/marketLongSim.test.ts
 *
 * Cada temporada simula el verano completo (1 jul-1 sep), el invierno
 * (1-31 ene) y la revisión de contratos de abril, con el mismo mundo
 * continuo: contratos que bajan/caducan, renovaciones, presupuestos que se
 * recargan por ventana y envejecimiento aproximado de la plantilla (edad +1
 * y deriva de media por edad/potencial; la progresión fina del juego vive
 * fuera del motor de mercado). Club del usuario protegido: Real Madrid.
 */
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import {
  resetTransferSystem,
  initializeSimulation,
  simulateDay,
  getMarketIndex,
  setUserClubBridge,
  updatePlayer,
  getFinances,
  setFinances,
  starSurprisePlansSnapshot,
} from "../index";
import { teamById } from "@/data/teams";
import type { TransferRecord } from "../types";

const RUN = process.env.MARKET_LONG_SIM === "1";
const SEASONS = Number(process.env.MARKET_LONG_SEASONS ?? 10);
const START_YEAR = Number(process.env.MARKET_LONG_START_YEAR ?? 2026);
const WITH_WINTER = process.env.MARKET_LONG_WINTER !== "0";
const M = 1_000_000;

function dateRange(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T00:00:00Z`);
  const end = new Date(`${to}T00:00:00Z`);
  while (d <= end) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

const clubName = (id: string | null) => {
  if (!id) return "Libre";
  try {
    return teamById(id).name;
  } catch {
    return id;
  }
};

describe.skipIf(!RUN)("simulación larga de mercado (estrellas y rumores)", () => {
  it(
    `simula ${SEASONS} temporadas continuas`,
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
      const initialStars = new Map<string, { name: string; ovr: number; clubId: string | null }>();
      const initialOvr = new Map<string, number>();
      for (const p of index.byId.values()) {
        initialOvr.set(p.id, p.ovr);
        if (p.ovr >= 85 && p.clubId) {
          initialStars.set(p.id, { name: p.name, ovr: p.ovr, clubId: p.clubId });
        }
      }
      const movedEver = new Set<string>();
      const movedByClause = new Set<string>();
      const seasons: Array<Record<string, unknown>> = [];

      initializeSimulation(`${START_YEAR}-07-01`);
      for (let s = 0; s < SEASONS; s += 1) {
        const year = START_YEAR + s;
        if (s > 0) {
          // Liquidación de temporada aproximada: en el juego real los clubes
          // reciben ingresos (TV, premios, patrocinios) netos de gastos. Sin
          // esto el mundo continuo se descapitaliza y el mercado muere en
          // 4-5 temporadas, algo que no ocurre en partida.
          for (const clubId of index.byClub.keys()) {
            if (clubId === "rma") continue;
            const finances = getFinances(clubId);
            if (finances.budget < finances.initialBudget) {
              setFinances({ ...finances, budget: finances.initialBudget });
            }
          }
        }
        const summerTransfers: TransferRecord[] = [];
        const summerRumors: Array<{
          kind: string;
          clubId: string;
          playerId: string | null;
          date: string;
        }> = [];
        const ovrAtSummerStart = new Map([...index.byId.values()].map((p) => [p.id, p.ovr]));
        for (const date of dateRange(`${year}-07-01`, `${year}-09-01`)) {
          const r = simulateDay(date);
          summerTransfers.push(...r.transfers);
          summerRumors.push(...r.rumors);
        }

        const summerPlans = starSurprisePlansSnapshot().map((plan) => ({
          player: index.byId.get(plan.playerId)?.name ?? plan.playerId,
          ovr: ovrAtSummerStart.get(plan.playerId) ?? 0,
          from: clubName(plan.sellerClubId),
          to: clubName(plan.buyerClubId),
          route: plan.route,
          feeEstimateM: +(plan.feeEstimate / M).toFixed(1),
          executionDate: plan.executionDate,
          done: plan.done,
          attempts: plan.attempts,
          executed: summerTransfers.some(
            (t) => t.playerId === plan.playerId && t.fromClubId === plan.sellerClubId,
          ),
        }));
        const winterTransfers: TransferRecord[] = [];
        if (WITH_WINTER) {
          for (const date of dateRange(`${year + 1}-01-01`, `${year + 1}-01-31`)) {
            winterTransfers.push(...simulateDay(date).transfers);
          }
          // Revisión de contratos de abril-junio (un día basta: la fase es
          // por temporada y revisa todos los clubes de una vez).
          simulateDay(`${year + 1}-04-15`);
        }

        const all = [...summerTransfers, ...winterTransfers];
        for (const t of all) {
          if (
            initialStars.has(t.playerId) &&
            !t.type.startsWith("loan") &&
            t.toClubId !== initialStars.get(t.playerId)!.clubId
          ) {
            movedEver.add(t.playerId);
            if (t.isReleaseClause) movedByClause.add(t.playerId);
          }
        }

        const perm = summerTransfers.filter((t) => t.type === "permanent" && t.fee > 0);
        const ovrOf = (t: TransferRecord) => ovrAtSummerStart.get(t.playerId) ?? 0;
        const star86 = perm.filter((t) => ovrOf(t) >= 86);
        const starClause = perm.filter((t) => t.isReleaseClause && ovrOf(t) >= 85);
        const officialKinds = new Set(["confirmed", "loan", "clause"]);
        const relevant = summerTransfers.filter((t) =>
          t.type.startsWith("loan")
            ? ovrOf(t) >= 80
            : t.fee >= 15 * M || ovrOf(t) >= 80 || (!!t.isReleaseClause && t.fee >= 10 * M),
        );
        const covered = relevant.filter(
          (t) =>
            summerRumors.some(
              (r) =>
                officialKinds.has(r.kind) && r.playerId === t.playerId && r.clubId === t.toClubId,
            ) &&
            summerRumors.some(
              (r) =>
                (r.kind === "interest" || r.kind === "bid-war") &&
                r.playerId === t.playerId &&
                r.clubId === t.toClubId &&
                r.date <= t.date,
            ),
        );
        const barcaRelevant = relevant.filter(
          (t) => t.fromClubId === "bar" || t.toClubId === "bar",
        );
        const fmt = (t: TransferRecord) => ({
          player: t.playerName,
          ovr: ovrOf(t),
          from: clubName(t.fromClubId),
          to: clubName(t.toClubId),
          feeM: +(t.fee / M).toFixed(1),
          date: t.date,
          clause: !!t.isReleaseClause,
        });
        const season = {
          season: `${year}/${String(year + 1).slice(2)}`,
          permanent: perm.length,
          loans: summerTransfers.filter((t) => t.type.startsWith("loan")).length,
          free: summerTransfers.filter((t) => t.type === "free").length,
          winterPermanent: winterTransfers.filter((t) => t.type === "permanent").length,
          maxFeeM: perm.length ? +(Math.max(...perm.map((t) => t.fee)) / M).toFixed(1) : 0,
          over50: perm.filter((t) => t.fee > 50 * M).length,
          over100: perm.filter((t) => t.fee > 100 * M).length,
          totalSpendM: +(perm.reduce((sum, t) => sum + t.fee, 0) / M).toFixed(0),
          stars85Moved: perm.filter((t) => ovrOf(t) >= 85).length,
          star86Moved: star86.length,
          star88Moved: perm.filter((t) => ovrOf(t) >= 88).length,
          starClauseDeals: starClause.length,
          clauseDeals: perm.filter((t) => t.isReleaseClause).length,
          rumors: summerRumors.length,
          relevantOps: relevant.length,
          relevantCovered: covered.length,
          barcaRelevant: barcaRelevant.length,
          barcaRelevantCovered: barcaRelevant.filter((t) => covered.includes(t)).length,
          initialStarsMovedEver: movedEver.size,
          star86Examples: star86.map(fmt),
          starPlans: summerPlans,
          relevantMissingExamples: relevant
            .filter((t) => !covered.includes(t))
            .slice(0, 5)
            .map(fmt),
          top5: [...perm]
            .sort((a, b) => b.fee - a.fee)
            .slice(0, 5)
            .map(fmt),
        };
        seasons.push(season);
        console.log(
          `${season.season}: perm=${season.permanent} max=${season.maxFeeM} >50=${season.over50} ` +
            `spend=${season.totalSpendM}M stars85=${season.stars85Moved} star86=${season.star86Moved} ` +
            `star88=${season.star88Moved} starClause=${season.starClauseDeals} clauses=${season.clauseDeals} ` +
            `rumors=${season.rumors} relevant=${season.relevantCovered}/${season.relevantOps} ` +
            `barca=${season.barcaRelevantCovered}/${season.barcaRelevant} ` +
            `initialStarsMoved=${movedEver.size}/${initialStars.size} (${((Date.now() - t0) / 1000).toFixed(0)}s)`,
        );
        if (star86.length) {
          console.log(
            "  bombazos86+:",
            star86
              .map(
                (t) =>
                  `${t.playerName}(${ovrOf(t)}) ${clubName(t.fromClubId)}->${clubName(t.toClubId)} ${(t.fee / M).toFixed(1)}M${t.isReleaseClause ? " CLAUSULA" : ""}`,
              )
              .join(" | "),
          );
        }

        // Envejecimiento aproximado para la siguiente temporada.
        if (s < SEASONS - 1) {
          for (const p of [...index.byId.values()]) {
            if (p.retired) continue;
            const age = p.age + 1;
            let delta = 0;
            if (age >= 34) delta = -3;
            else if (age >= 32) delta = -2;
            else if (age >= 30) delta = -1;
            else if (age <= 21 && p.potential >= p.ovr + 4) delta = 2;
            else if (age <= 24 && p.potential > p.ovr) delta = 1;
            else if (age <= 27 && p.potential >= p.ovr + 2) delta = 1;
            const ovr = Math.max(40, Math.min(99, p.ovr + delta));
            updatePlayer(p.id, {
              age,
              ovr,
              value: Math.round(p.value * Math.pow(1.18, delta)),
            });
          }
        }
      }

      const summary = {
        seasons: SEASONS,
        startYear: START_YEAR,
        withWinter: WITH_WINTER,
        seconds: +((Date.now() - t0) / 1000).toFixed(1),
        initialStars85: initialStars.size,
        initialStarsMovedEver: movedEver.size,
        initialStarsMovedShare: +(movedEver.size / Math.max(1, initialStars.size)).toFixed(3),
        initialStarsMovedByClause: movedByClause.size,
        neverMovedExamples: [...initialStars.entries()]
          .filter(([id]) => !movedEver.has(id))
          .slice(0, 15)
          .map(([, v]) => `${v.name} (${v.ovr})`),
        avgStar86PerSummer: +(
          seasons.reduce((s2, r) => s2 + (r.star86Moved as number), 0) / SEASONS
        ).toFixed(2),
        star86Distribution: Object.fromEntries(
          [0, 1, 2, 3].map((n) => [
            n,
            seasons.filter((r) => Math.min(3, r.star86Moved as number) === n).length,
          ]),
        ),
        avgStarClausePerSummer: +(
          seasons.reduce((s2, r) => s2 + (r.starClauseDeals as number), 0) / SEASONS
        ).toFixed(2),
        avgMaxFeeM: +(seasons.reduce((s2, r) => s2 + (r.maxFeeM as number), 0) / SEASONS).toFixed(
          1,
        ),
        avgOver50: +(seasons.reduce((s2, r) => s2 + (r.over50 as number), 0) / SEASONS).toFixed(1),
        avgSpendM: +(
          seasons.reduce((s2, r) => s2 + (r.totalSpendM as number), 0) / SEASONS
        ).toFixed(0),
        avgRumors: +(seasons.reduce((s2, r) => s2 + (r.rumors as number), 0) / SEASONS).toFixed(0),
        relevantCoverage: seasons.map((r) => `${r.relevantCovered}/${r.relevantOps}`),
        barcaCoverage: seasons.map((r) => `${r.barcaRelevantCovered}/${r.barcaRelevant}`),
      };
      console.log("\nRESUMEN LARGO", JSON.stringify(summary, null, 2));
      if (process.env.MARKET_LONG_OUT) {
        fs.writeFileSync(
          process.env.MARKET_LONG_OUT,
          JSON.stringify({ summary, seasons }, null, 2),
        );
      }
      expect(seasons.length).toBe(SEASONS);
    },
    180 * 60 * 1000,
  );
});
