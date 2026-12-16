/**
 * Simulación headless de ventanas de verano IA (calibración de mercado).
 * No corre en la suite normal: se activa con MARKET_SIM=1.
 *
 *   MARKET_SIM=1 MARKET_SIM_WINDOWS=20 MARKET_SIM_OUT=/tmp/mercado.json \
 *     npx vitest run src/lib/transfers/__tests__/marketWindowSim.test.ts
 *
 * Cada ventana arranca de cero (mismo catálogo) cambiando el año/semilla,
 * con un club de usuario protegido como en partida real: así el antes y el
 * después de una recalibración se comparan con idéntico método.
 */
import fs from "node:fs";
import { describe, expect, it } from "vitest";
import {
  resetTransferSystem,
  initializeSimulation,
  simulateDay,
  getMarketIndex,
  getFinances,
  setUserClubBridge,
} from "../index";
import { teamById } from "@/data/teams";
import type { TransferRecord } from "../types";

const RUN = process.env.MARKET_SIM === "1";
const WINDOWS = Number(process.env.MARKET_SIM_WINDOWS ?? 20);
const START_YEAR = Number(process.env.MARKET_SIM_START_YEAR ?? 2026);
const USER_CLUB = process.env.MARKET_SIM_USER ?? "rma";
const TOP5 = new Set(["premier", "laliga", "seriea", "bundesliga", "ligue1"]);
const M = 1_000_000;

function dates(year: number): string[] {
  const out: string[] = [];
  const d = new Date(Date.UTC(year, 6, 1));
  const end = new Date(Date.UTC(year, 8, 1));
  while (d <= end) {
    out.push(d.toISOString().slice(0, 10));
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}
const bucket = (date: string) => {
  const md = date.slice(5);
  if (md <= "07-14") return "jul1-14";
  if (md <= "07-31") return "jul15-31";
  if (md <= "08-15") return "ago1-15";
  if (md <= "08-29") return "ago16-29";
  return "deadline";
};
const clubName = (id: string | null) => {
  if (!id) return "Libre";
  try {
    return teamById(id).name;
  } catch {
    return id;
  }
};
const leagueOf = (id: string | null) => {
  if (!id) return "";
  try {
    return teamById(id).league;
  } catch {
    return "";
  }
};

interface InitInfo {
  ovr: number;
  group: string;
  age: number;
  value: number;
  clubId: string | null;
  yearsLeft: number;
  clause: number;
}

function runWindow(year: number) {
  resetTransferSystem();
  let userBudget = 500 * M;
  let userWageBudget = 220 * M;
  setUserClubBridge({
    clubId: USER_CLUB,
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
  const initial = new Map<string, InitInfo>();
  for (const p of index.byId.values()) {
    initial.set(p.id, {
      ovr: p.ovr,
      group: p.group,
      age: p.age,
      value: p.value,
      clubId: p.clubId,
      yearsLeft: p.contract.yearsLeft,
      clause: p.contract.releaseClause,
    });
  }
  const eliteGkIds = new Set(
    [...initial.entries()]
      .filter(([, p]) => p.group === "GK" && p.ovr >= 84 && p.clubId)
      .map(([id]) => id),
  );
  initializeSimulation(`${year}-07-01`);
  const transfers: TransferRecord[] = [];
  const rumors: Array<{
    kind: string;
    text: string;
    date: string;
    clubId: string;
    playerId: string | null;
    targetClubId?: string | null;
  }> = [];
  let offers = 0;
  const maxDays = Number(process.env.MARKET_SIM_DAYS ?? 63);
  for (const date of dates(year).slice(0, maxDays)) {
    const dayT0 = Date.now();
    const r = simulateDay(date);
    if (process.env.MARKET_SIM_DAY_LOG) {
      console.log(
        `  ${date}: ${((Date.now() - dayT0) / 1000).toFixed(1)}s transfers=${r.transfers.length} rumors=${r.rumors.length} offers=${r.offersMade}`,
      );
    }
    transfers.push(...r.transfers);
    rumors.push(...r.rumors);
    offers += r.offersMade;
  }
  const perm = transfers.filter((t) => t.type === "permanent" && t.fee > 0);
  const loans = transfers.filter((t) => t.type.startsWith("loan"));
  const free = transfers.filter((t) => t.type === "free");
  const enriched = perm.map((t) => ({ ...t, init: initial.get(t.playerId) as InitInfo }));
  const sorted = [...enriched].sort((a, b) => b.fee - a.fee);
  const stars = enriched.filter((t) => (t.init?.ovr ?? 0) >= 85);
  const gkEliteMoved = enriched.filter((t) => eliteGkIds.has(t.playerId));
  const gkAll = enriched.filter((t) => t.init?.group === "GK");
  const buckets: Record<string, number> = {};
  for (const t of enriched) buckets[bucket(t.date)] = (buckets[bucket(t.date)] ?? 0) + 1;
  const bigBuckets: Record<string, number> = {};
  for (const t of enriched.filter((x) => x.fee >= 50 * M)) {
    bigBuckets[bucket(t.date)] = (bigBuckets[bucket(t.date)] ?? 0) + 1;
  }
  const rivalSales = enriched.filter(
    (t) =>
      t.fromClubId &&
      leagueOf(t.fromClubId) === leagueOf(t.toClubId) &&
      TOP5.has(leagueOf(t.toClubId)),
  );
  const cheapStars = stars.filter((t) => t.fee < 25 * M);
  const finances = [...index.byClub.keys()]
    .filter((id) => id !== USER_CLUB)
    .map((id) => getFinances(id));
  const fmt = (t: (typeof enriched)[number]) => ({
    player: t.playerName,
    ovr: t.init?.ovr,
    age: t.init?.age,
    group: t.init?.group,
    from: clubName(t.fromClubId),
    to: clubName(t.toClubId),
    feeM: +(t.fee / M).toFixed(1),
    date: t.date,
    clause: !!t.isReleaseClause,
    valueM: +((t.init?.value ?? 0) / M).toFixed(1),
    yearsLeft: t.init?.yearsLeft,
  });
  const clauseDeals = perm.filter((t) => t.isReleaseClause);
  // Cobertura de rumores: toda operación relevante debe tener saga previa
  // (interés/puja del comprador) y noticia de oficialidad; caso Barça aparte.
  const officialKinds = new Set(["confirmed", "loan", "clause"]);
  const relevant = transfers.filter((t) => {
    const init = initial.get(t.playerId);
    if (t.type.startsWith("loan")) {
      return (init?.ovr ?? 0) >= 80 || ((init?.age ?? 99) <= 23 && (init?.ovr ?? 0) >= 72);
    }
    return t.fee >= 15 * M || (init?.ovr ?? 0) >= 80 || (!!t.isReleaseClause && t.fee >= 10 * M);
  });
  const hasOfficial = (t: TransferRecord) =>
    rumors.some(
      (r) => officialKinds.has(r.kind) && r.playerId === t.playerId && r.clubId === t.toClubId,
    );
  const hasSaga = (t: TransferRecord) =>
    rumors.some(
      (r) =>
        (r.kind === "interest" || r.kind === "bid-war") &&
        r.playerId === t.playerId &&
        r.clubId === t.toClubId &&
        r.date <= t.date,
    );
  const relevantMissingOfficial = relevant.filter((t) => !hasOfficial(t));
  const relevantMissingSaga = relevant.filter((t) => !hasSaga(t));
  const barcaOps = transfers.filter((t) => t.fromClubId === "bar" || t.toClubId === "bar");
  const barcaRelevant = relevant.filter((t) => t.fromClubId === "bar" || t.toClubId === "bar");
  const starBombazos = enriched.filter((t) => (t.init?.ovr ?? 0) >= 86);
  const starClauses = enriched.filter((t) => t.isReleaseClause && (t.init?.ovr ?? 0) >= 85);
  return {
    year,
    permanent: perm.length,
    loans: loans.length,
    free: free.length,
    offers,
    rumors: rumors.length,
    bidWarRumors: rumors.filter((r) => r.kind === "bid-war").length,
    maxFeeM: sorted[0] ? +(sorted[0].fee / M).toFixed(1) : 0,
    over50: perm.filter((t) => t.fee > 50 * M).length,
    over80: perm.filter((t) => t.fee > 80 * M).length,
    over100: perm.filter((t) => t.fee > 100 * M).length,
    over120: perm.filter((t) => t.fee > 120 * M).length,
    totalSpendM: +(perm.reduce((s, t) => s + t.fee, 0) / M).toFixed(0),
    top5SpendM: +(
      perm.filter((t) => TOP5.has(leagueOf(t.toClubId))).reduce((s, t) => s + t.fee, 0) / M
    ).toFixed(0),
    premierSpendM: +(
      perm.filter((t) => leagueOf(t.toClubId) === "premier").reduce((s, t) => s + t.fee, 0) / M
    ).toFixed(0),
    stars85Moved: stars.length,
    stars85AvgM: stars.length
      ? +(stars.reduce((s, t) => s + t.fee, 0) / stars.length / M).toFixed(1)
      : 0,
    cheapStars85Under25: cheapStars.length,
    eliteGkPool: eliteGkIds.size,
    eliteGkMoved: gkEliteMoved.length,
    eliteGkAvgM: gkEliteMoved.length
      ? +(gkEliteMoved.reduce((s, t) => s + t.fee, 0) / gkEliteMoved.length / M).toFixed(1)
      : 0,
    gkMoved: gkAll.length,
    clauseDeals: clauseDeals.length,
    relevantOps: relevant.length,
    relevantMissingOfficial: relevantMissingOfficial.length,
    relevantMissingSaga: relevantMissingSaga.length,
    relevantMissingExamples: relevantMissingOfficial.slice(0, 5).map((t) => ({
      player: t.playerName,
      from: clubName(t.fromClubId),
      to: clubName(t.toClubId),
      feeM: +(t.fee / M).toFixed(1),
      type: t.type,
      date: t.date,
    })),
    barcaOps: barcaOps.length,
    barcaRelevant: barcaRelevant.length,
    barcaRelevantCovered: barcaRelevant.filter((t) => hasOfficial(t) && hasSaga(t)).length,
    barcaExamples: barcaOps.slice(0, 12).map((t) => ({
      player: t.playerName,
      from: clubName(t.fromClubId),
      to: clubName(t.toClubId),
      feeM: +(t.fee / M).toFixed(1),
      type: t.type,
      date: t.date,
      official: hasOfficial(t),
      saga: hasSaga(t),
    })),
    star86Moved: starBombazos.length,
    star88Moved: enriched.filter((t) => (t.init?.ovr ?? 0) >= 88).length,
    starClauseDeals: starClauses.length,
    starBombazoExamples: starBombazos.map(fmt),
    officialRumors: rumors.filter((r) => officialKinds.has(r.kind)).length,
    loanRumors: rumors.filter((r) => r.kind === "loan").length,
    clauseRumors: rumors.filter((r) => r.kind === "clause").length,
    clauseAvgM: clauseDeals.length
      ? +(clauseDeals.reduce((s, t) => s + t.fee, 0) / clauseDeals.length / M).toFixed(1)
      : 0,
    sameLeagueTop5: rivalSales.length,
    buckets,
    bigBuckets,
    brokeClubs: finances.filter((f) => f.budget <= 600_000).length,
    wageOverClubs: finances.filter((f) => f.wageBill > f.wageBudget).length,
    top10: sorted.slice(0, 10).map(fmt),
    cheapStarExamples: [...cheapStars]
      .sort((a, b) => a.fee - b.fee)
      .slice(0, 8)
      .map(fmt),
    eliteGkExamples: [...gkEliteMoved]
      .sort((a, b) => b.fee - a.fee)
      .slice(0, 10)
      .map(fmt),
  };
}

describe.skipIf(!RUN)("simulación de ventanas de verano IA", () => {
  it(
    `simula ${WINDOWS} veranos y resume el mercado`,
    () => {
      const results = [];
      const t0 = Date.now();
      for (let i = 0; i < WINDOWS; i += 1) {
        const r = runWindow(START_YEAR + i);
        results.push(r);
        console.log(
          `${r.year}: perm=${r.permanent} max=${r.maxFeeM} >50=${r.over50} >80=${r.over80} >100=${r.over100} ` +
            `top5=${r.top5SpendM}M stars85=${r.stars85Moved}@${r.stars85AvgM} cheap85=${r.cheapStars85Under25} ` +
            `GK84+=${r.eliteGkMoved}/${r.eliteGkPool}@${r.eliteGkAvgM} clauses=${r.clauseDeals}@${r.clauseAvgM} ` +
            `buckets=${JSON.stringify(r.buckets)} big=${JSON.stringify(r.bigBuckets)} (${((Date.now() - t0) / 1000).toFixed(0)}s)`,
        );
        console.log(
          "  top5:",
          r.top10
            .slice(0, 5)
            .map(
              (t) =>
                `${t.player} ${t.from}->${t.to} ${t.feeM}M ${t.date}${t.clause ? " CLAUSULA" : ""}`,
            )
            .join(" | "),
        );
      }
      const avg = (k: keyof (typeof results)[number]) =>
        +(results.reduce((s, r) => s + (r[k] as number), 0) / results.length).toFixed(2);
      const share = (src: "buckets" | "bigBuckets", denom: number) =>
        Object.fromEntries(
          ["jul1-14", "jul15-31", "ago1-15", "ago16-29", "deadline"].map((b) => [
            b,
            +(
              (100 * results.reduce((s, r) => s + (r[src][b] ?? 0), 0)) /
              Math.max(1, denom)
            ).toFixed(1),
          ]),
        );
      const summary = {
        windows: WINDOWS,
        startYear: START_YEAR,
        userClub: USER_CLUB,
        seconds: +((Date.now() - t0) / 1000).toFixed(1),
        avgPermanent: avg("permanent"),
        avgLoans: avg("loans"),
        avgFree: avg("free"),
        avgMaxFeeM: avg("maxFeeM"),
        maxMaxFeeM: Math.max(...results.map((r) => r.maxFeeM)),
        windowsWithOver100: results.filter((r) => r.over100 > 0).length,
        windowsWithOver120: results.filter((r) => r.over120 > 0).length,
        avgOver50: avg("over50"),
        avgOver80: avg("over80"),
        avgOver100: avg("over100"),
        avgOver120: avg("over120"),
        avgTotalSpendM: avg("totalSpendM"),
        avgTop5SpendM: avg("top5SpendM"),
        avgPremierSpendM: avg("premierSpendM"),
        avgStars85Moved: avg("stars85Moved"),
        avgStars85AvgM: avg("stars85AvgM"),
        avgCheapStars85Under25: avg("cheapStars85Under25"),
        avgEliteGkMoved: avg("eliteGkMoved"),
        eliteGkPool: results[0]?.eliteGkPool,
        avgEliteGkAvgM: avg("eliteGkAvgM"),
        avgGkMoved: avg("gkMoved"),
        avgClauseDeals: avg("clauseDeals"),
        avgClauseAvgM: avg("clauseAvgM"),
        avgSameLeagueTop5: avg("sameLeagueTop5"),
        avgRumors: avg("rumors"),
        avgBidWarRumors: avg("bidWarRumors"),
        avgOffers: avg("offers"),
        avgRelevantOps: avg("relevantOps"),
        totalRelevantMissingOfficial: results.reduce((s2, r) => s2 + r.relevantMissingOfficial, 0),
        totalRelevantMissingSaga: results.reduce((s2, r) => s2 + r.relevantMissingSaga, 0),
        avgBarcaRelevant: avg("barcaRelevant"),
        avgBarcaRelevantCovered: avg("barcaRelevantCovered"),
        avgStar86Moved: avg("star86Moved"),
        avgStar88Moved: avg("star88Moved"),
        avgStarClauseDeals: avg("starClauseDeals"),
        star86Distribution: Object.fromEntries(
          [0, 1, 2, 3].map((n) => [
            n,
            results.filter((r) => Math.min(3, r.star86Moved) === n).length,
          ]),
        ),
        avgOfficialRumors: avg("officialRumors"),
        avgLoanRumors: avg("loanRumors"),
        avgClauseRumors: avg("clauseRumors"),
        avgBrokeClubs: avg("brokeClubs"),
        avgWageOverClubs: avg("wageOverClubs"),
        bucketShare: share(
          "buckets",
          results.reduce((s, r) => s + r.permanent, 0),
        ),
        bigBucketShare: share(
          "bigBuckets",
          results.reduce((s, r) => s + r.over50, 0),
        ),
      };
      console.log("\nRESUMEN", JSON.stringify(summary, null, 2));
      if (process.env.MARKET_SIM_OUT) {
        fs.writeFileSync(process.env.MARKET_SIM_OUT, JSON.stringify({ summary, results }, null, 2));
      }
      expect(results.length).toBe(WINDOWS);
      expect(summary.avgPermanent).toBeGreaterThan(100);
    },
    120 * 60 * 1000,
  );
});
