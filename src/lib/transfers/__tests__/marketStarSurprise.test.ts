import { beforeEach, describe, expect, it } from "vitest";
import { setUserClubBridge } from "../BudgetManager";
import { getMarketIndex, getPlayer } from "../PlayerIndex";
import { isRelevantTransfer } from "../RumorEngine";
import {
  createStarSurprisePlans,
  executeStarSurprise,
  starRestlessness,
  starSurpriseOpportunities,
} from "../StarSurprise";
import { resetTransferSystem } from "../index";

/**
 * Sorpresas ocasionales de estrella (petición de Álvaro): ventana típica
 * 0-1 bombazos, alguna 2, muchas 0; a lo largo del tiempo las estrellas
 * rotan. Nunca se toca al club del usuario.
 */

function setupUserClub() {
  let budget = 500_000_000;
  let wageBudget = 220_000_000;
  setUserClubBridge({
    clubId: "rma",
    getBudget: () => budget,
    setBudget: (v) => {
      budget = v;
    },
    getWageBudget: () => wageBudget,
    setWageBudget: (v) => {
      wageBudget = v;
    },
  });
}

beforeEach(() => {
  resetTransferSystem();
  setupUserClub();
  getMarketIndex();
});

describe("sorpresa de estrella: calibración de ventana", () => {
  it("verano típico 0-1 bombazos, invierno casi siempre 0", () => {
    const summers = Array.from({ length: 400 }, (_, i) =>
      starSurpriseOpportunities(`${2026 + i}:summer`, "summer"),
    );
    const mean = summers.reduce((s, n) => s + n, 0) / summers.length;
    const zeroShare = summers.filter((n) => n === 0).length / summers.length;
    const twoShare = summers.filter((n) => n >= 2).length / summers.length;
    expect(mean).toBeGreaterThan(0.55);
    expect(mean).toBeLessThan(1.05);
    // Mercado largo plazo: distribución [0,25/0,50/0,25]; sigue habiendo
    // veranos sin bombazo, pero ya no más de un tercio.
    expect(zeroShare).toBeGreaterThan(0.2);
    expect(zeroShare).toBeLessThan(0.5);
    expect(twoShare).toBeLessThan(0.3);

    const winters = Array.from({ length: 400 }, (_, i) =>
      starSurpriseOpportunities(`${2026 + i}:winter`, "winter"),
    );
    expect(winters.filter((n) => n === 0).length / winters.length).toBeGreaterThan(0.75);
  });

  it("el plan elige una estrella 86+ inquieta y un comprador gigante, sin tocar al usuario", () => {
    let plans: ReturnType<typeof createStarSurprisePlans> = [];
    let year = 2026;
    for (; year < 2046 && plans.length === 0; year += 1) {
      plans = createStarSurprisePlans(`${year}-07-01`, "summer", `${year}:summer`);
    }
    expect(plans.length).toBeGreaterThan(0);
    for (const plan of plans) {
      const player = getPlayer(plan.playerId)!;
      expect(player.ovr).toBeGreaterThanOrEqual(86);
      expect(plan.sellerClubId).not.toBe("rma");
      expect(plan.buyerClubId).not.toBe("rma");
      expect(plan.buyerClubId).not.toBe(plan.sellerClubId);
      expect(plan.sagaDate < plan.executionDate).toBe(true);
      expect(plan.feeEstimate).toBeGreaterThan(30_000_000);
    }
  });

  it("la ejecución cierra el bombazo a precio de estrella (o por cláusula)", () => {
    let executed: ReturnType<typeof executeStarSurprise> = null;
    for (let year = 2026; year < 2046 && !executed; year += 1) {
      resetTransferSystem();
      setupUserClub();
      getMarketIndex();
      const plans = createStarSurprisePlans(`${year}-07-01`, "summer", `${year}:summer`);
      for (const plan of plans) {
        executed = executeStarSurprise(plan, plan.executionDate, `${year}:summer`);
        if (executed) {
          expect(executed.record.fee).toBeGreaterThan(35_000_000);
          expect(getPlayer(plan.playerId)!.clubId).toBe(executed.record.toClubId);
          if (plan.route === "clause") {
            expect(executed.record.isReleaseClause).toBe(true);
          }
          break;
        }
      }
    }
    expect(executed).not.toBeNull();
  }, 180_000);

  it("en 40 ventanas hay bombazos ejecutados y algún clausulazo de estrella", () => {
    let plansTotal = 0;
    let executedTotal = 0;
    let clauseExecuted = 0;
    let zeroWindows = 0;
    for (let year = 2026; year < 2066; year += 1) {
      resetTransferSystem();
      setupUserClub();
      getMarketIndex();
      const plans = createStarSurprisePlans(`${year}-07-01`, "summer", `${year}:summer`);
      if (plans.length === 0) zeroWindows += 1;
      plansTotal += plans.length;
      for (const plan of plans) {
        const outcome = executeStarSurprise(plan, plan.executionDate, `${year}:summer`);
        if (outcome) {
          executedTotal += 1;
          if (outcome.record.isReleaseClause) clauseExecuted += 1;
        }
      }
    }
    console.log(
      `planes=${plansTotal} ejecutados=${executedTotal} clausulazos=${clauseExecuted} ventanasCero=${zeroWindows}/40`,
    );
    // Media de oportunidades ~0,8/ventana con muchas ventanas a cero, la
    // mayoría de planes se cierra y la vía cláusula aparece de vez en cuando.
    expect(plansTotal).toBeGreaterThanOrEqual(18);
    expect(zeroWindows).toBeGreaterThanOrEqual(8);
    expect(executedTotal).toBeGreaterThanOrEqual(Math.floor(plansTotal * 0.55));
    expect(clauseExecuted).toBeGreaterThanOrEqual(1);
  }, 300_000);

  it("un contrato en sus últimos años inquieta más que uno largo", () => {
    const star = [...getMarketIndex().byId.values()]
      .filter((p) => p.ovr >= 87 && p.clubId && p.clubId !== "rma")
      .sort((a, b) => b.ovr - a.ovr)[0]!;
    const shortContract = {
      ...star,
      contract: { ...star.contract, yearsLeft: 1 },
    };
    const longContract = {
      ...star,
      contract: { ...star.contract, yearsLeft: 5 },
    };
    expect(starRestlessness(shortContract, "2026-07-01")).toBeGreaterThan(
      starRestlessness(longContract, "2026-07-01"),
    );
  });
});

describe("operación relevante para rumores", () => {
  it("cubre fichaje grande, estrella, clausulazo y cesión de promesa", () => {
    expect(isRelevantTransfer({ fee: 80_250_000, type: "permanent", ovr: 84 })).toBe(true);
    expect(isRelevantTransfer({ fee: 5_000_000, type: "permanent", ovr: 82 })).toBe(true);
    expect(
      isRelevantTransfer({ fee: 12_000_000, type: "permanent", ovr: 76, isReleaseClause: true }),
    ).toBe(true);
    expect(isRelevantTransfer({ fee: 0, type: "loan", ovr: 74, age: 19, potential: 84 })).toBe(
      true,
    );
    expect(isRelevantTransfer({ fee: 0, type: "loan", ovr: 68, age: 28, potential: 70 })).toBe(
      false,
    );
    expect(isRelevantTransfer({ fee: 2_000_000, type: "permanent", ovr: 74 })).toBe(false);
  });
});
