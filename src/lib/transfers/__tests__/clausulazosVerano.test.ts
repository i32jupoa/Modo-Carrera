import { beforeEach, describe, expect, it } from "vitest";
import { getFinances, setUserClubBridge } from "../BudgetManager";
import { getClubPlayers, getMarketIndex, getPlayer } from "../PlayerIndex";
import {
  attemptReleaseClause,
  releaseClauseCanBePaid,
  releaseClauseWageDemand,
} from "../ReleaseClauseEngine";
import { rumorConfirmedTransfer, rumorTransferSaga } from "../RumorEngine";
import { createStarSurprisePlans, executeStarSurprise } from "../StarSurprise";
import { listTransfers } from "../TransferHistory";
import {
  advanceUserDeals,
  finalizeUserDeal,
  improvePlayerTerms,
  listUserDeals,
  startReleaseClauseNegotiation,
  submitUserOffer,
} from "../UserNegotiation";
import { resetTransferSystem } from "../index";
import { RELEASE_CLAUSE_SUMMER_ONLY_REASON } from "../../transferWindows";
import type { MarketPlayer } from "../types";

/**
 * Regla de Álvaro (2026-12-27): «solo se puedan hacer clausulazos en el
 * mercado de verano». Cuatro vías —usuario, contra el usuario, IA-IA y
 * sorpresa de estrella— rechazadas en invierno y funcionando en verano
 * con el dinero moviéndose una sola vez. Negociación de cláusula viva
 * fuera de verano caduca sin pagarse. Traspaso negociado en invierno,
 * permitido. Motor real con catálogo real; jsdom/harness, sin su save.
 */

const USER = "rma";
const SUMMER = "2026-07-15";
const WINTER = "2027-01-15";
let userBudget = 0;
let userWageBudget = 0;

function setup() {
  resetTransferSystem();
  userBudget = 900_000_000;
  userWageBudget = 300_000_000;
  setUserClubBridge({
    clubId: USER,
    getBudget: () => userBudget,
    setBudget: (v) => {
      userBudget = v;
    },
    getWageBudget: () => userWageBudget,
    setWageBudget: (v) => {
      userWageBudget = v;
    },
  });
  getMarketIndex();
}

function candidates(sellerClubId?: string): MarketPlayer[] {
  return [...getMarketIndex().byId.values()]
    .filter(
      (p) =>
        p.clubId &&
        (sellerClubId ? p.clubId === sellerClubId : p.clubId !== USER) &&
        !p.retired &&
        !p.loanClubId &&
        !p.transferListed &&
        !p.loanListed &&
        p.contract.releaseClause >= 1_000_000 &&
        p.contract.releaseClause <= 60_000_000 &&
        p.ovr >= 68 &&
        getClubPlayers(p.clubId).length > 18 &&
        (p.group !== "GK" || getClubPlayers(p.clubId).filter((x) => x.group === "GK").length > 1),
    )
    .sort((a, b) => a.contract.releaseClause - b.contract.releaseClause);
}

function richBuyers(exclude: string[]): string[] {
  return [...getMarketIndex().byClub.keys()]
    .filter((id) => !exclude.includes(id) && getClubPlayers(id).length < 34)
    .sort((a, b) => getFinances(b).budget - getFinances(a).budget)
    .slice(0, 30);
}

beforeEach(setup);

describe("clausulazos solo en verano", () => {
  it("usuario: en invierno no puede ni abrir la negociación; en verano cierra y paga una vez", () => {
    const target = candidates().find((p) => releaseClauseCanBePaid(p.id, USER, SUMMER).success)!;
    expect(target).toBeTruthy();
    expect(releaseClauseCanBePaid(target.id, USER, WINTER)).toEqual({
      success: false,
      reason: RELEASE_CLAUSE_SUMMER_ONLY_REASON,
    });
    const winterStart = startReleaseClauseNegotiation({
      playerId: target.id,
      userClubId: USER,
      date: WINTER,
    });
    expect(winterStart.ok).toBe(false);
    expect(winterStart.reason).toBe(RELEASE_CLAUSE_SUMMER_ONLY_REASON);
    expect(getPlayer(target.id)!.clubId).toBe(target.clubId);

    // En verano la vía funciona: se prueba con varios objetivos porque un
    // jugador concreto puede rechazar el contrato (eso no es la regla).
    let deal: ReturnType<typeof listUserDeals>[number] | null = null;
    let chosen = target;
    for (const candidate of candidates()
      .filter((p) => releaseClauseCanBePaid(p.id, USER, SUMMER).success)
      .slice(0, 15)) {
      const started = startReleaseClauseNegotiation({
        playerId: candidate.id,
        userClubId: USER,
        date: SUMMER,
      });
      if (!started.ok || !started.deal) continue;
      let current = started.deal;
      for (let round = 0; round < 8 && current.stage !== "ready"; round += 1) {
        if (current.stage === "player-terms") {
          const wage = Math.ceil((current.playerWageDemand || 3_000_000) * 2.2);
          improvePlayerTerms(current.id, { wageOffer: wage, squadRole: "star" }, SUMMER);
        } else {
          advanceUserDeals(USER, `2026-07-${16 + round}`);
        }
        current = listUserDeals("in").find((d) => d.id === current.id)!;
        if (current.stage === "failed") break;
      }
      if (current.stage === "ready") {
        deal = current;
        chosen = candidate;
        break;
      }
    }
    expect(deal, "algún objetivo acepta el contrato en verano").toBeTruthy();
    deal = deal!;
    const budgetBefore = userBudget;
    const clause = Math.round(deal.offer.amount);
    const closed = finalizeUserDeal(deal.id, "2026-07-20");
    expect(closed.ok).toBe(true);
    expect(closed.record?.isReleaseClause).toBe(true);
    expect(closed.record?.fee).toBe(clause);
    expect(userBudget - budgetBefore).toBe(-clause);
    expect(getPlayer(chosen.id)!.clubId).toBe(USER);
    const history = listTransfers().filter((r) => r.playerId === chosen.id);
    expect(history).toHaveLength(1);
    expect(history[0]!.isReleaseClause).toBe(true);
  }, 120_000);

  it("negociación de cláusula viva al llegar el invierno caduca sin pagarse", () => {
    const target = candidates().find((p) => releaseClauseCanBePaid(p.id, USER, SUMMER).success)!;
    const started = startReleaseClauseNegotiation({
      playerId: target.id,
      userClubId: USER,
      date: "2026-08-30",
    });
    expect(started.ok).toBe(true);
    const budgetBefore = userBudget;
    // Salto directo a enero, sin pasar por el cierre de septiembre.
    const events = advanceUserDeals(USER, WINTER);
    const deal = listUserDeals("in").find((d) => d.id === started.deal!.id)!;
    expect(deal.stage).toBe("failed");
    expect(events.some((e) => e.text.includes(RELEASE_CLAUSE_SUMMER_ONLY_REASON))).toBe(true);
    const closed = finalizeUserDeal(deal.id, WINTER);
    expect(closed.ok).toBe(false);
    expect(userBudget).toBe(budgetBefore);
    expect(getPlayer(target.id)!.clubId).toBe(target.clubId);
    expect(listTransfers().filter((r) => r.playerId === target.id)).toHaveLength(0);
  }, 120_000);

  it("contra el usuario e IA-IA: invierno rechazado, verano cierra con dinero exacto", () => {
    // Contra el usuario.
    const mine = candidates(USER)[0]!;
    const buyer = richBuyers([USER])[0]!;
    const winterAgainst = attemptReleaseClause({
      playerId: mine.id,
      buyerClubId: buyer,
      date: WINTER,
      forceChance: true,
      wageOffer: releaseClauseWageDemand(mine, buyer, WINTER) * 3,
    });
    expect(winterAgainst.success).toBe(false);
    expect(winterAgainst.reason).toBe(RELEASE_CLAUSE_SUMMER_ONLY_REASON);
    expect(getPlayer(mine.id)!.clubId).toBe(USER);

    let againstDone = false;
    for (const player of candidates(USER).slice(0, 12)) {
      for (const b of richBuyers([USER]).slice(0, 12)) {
        const clause = Math.round(player.contract.releaseClause);
        const sellerWage = Math.round(player.contract.wage);
        const budgetBefore = userBudget;
        const result = attemptReleaseClause({
          playerId: player.id,
          buyerClubId: b,
          date: SUMMER,
          forceChance: true,
          wageOffer: releaseClauseWageDemand(player, b, SUMMER) * 3,
        });
        if (!result.success) continue;
        expect(result.transfer?.isReleaseClause).toBe(true);
        expect(result.transfer?.fee).toBe(clause);
        // Ingreso único: cláusula + salario liberado, ni un euro más.
        expect(userBudget - budgetBefore).toBe(clause + sellerWage);
        expect(getPlayer(player.id)!.clubId).toBe(b);
        againstDone = true;
        break;
      }
      if (againstDone) break;
    }
    expect(againstDone).toBe(true);

    // IA-IA.
    setup();
    const aiTarget = candidates()[0]!;
    const aiBuyer = richBuyers([USER, aiTarget.clubId!])[0]!;
    const winterAi = attemptReleaseClause({
      playerId: aiTarget.id,
      buyerClubId: aiBuyer,
      date: WINTER,
      forceChance: true,
      wageOffer: releaseClauseWageDemand(aiTarget, aiBuyer, WINTER) * 3,
    });
    expect(winterAi.success).toBe(false);
    expect(winterAi.reason).toBe(RELEASE_CLAUSE_SUMMER_ONLY_REASON);

    let aiDone = false;
    for (const player of candidates().slice(0, 20)) {
      for (const b of richBuyers([USER, player.clubId!]).slice(0, 12)) {
        const clause = Math.round(player.contract.releaseClause);
        const buyerBefore = getFinances(b).budget;
        const result = attemptReleaseClause({
          playerId: player.id,
          buyerClubId: b,
          date: SUMMER,
          forceChance: true,
          wageOffer: releaseClauseWageDemand(player, b, SUMMER) * 3,
        });
        if (!result.success) continue;
        expect(result.transfer?.isReleaseClause).toBe(true);
        expect(result.transfer?.fee).toBe(clause);
        expect(getFinances(b).budget - buyerBefore).toBe(-clause);
        aiDone = true;
        break;
      }
      if (aiDone) break;
    }
    expect(aiDone).toBe(true);
  }, 180_000);

  it("sorpresa de estrella: en invierno nunca por cláusula, ni con plan viejo", () => {
    let winterPlans: ReturnType<typeof createStarSurprisePlans> = [];
    for (let year = 2027; year < 2067 && winterPlans.length === 0; year += 1) {
      winterPlans = createStarSurprisePlans(`${year}-01-01`, "winter", `${year}:winter`);
    }
    expect(winterPlans.length).toBeGreaterThan(0);
    for (const plan of winterPlans) expect(plan.route).toBe("negotiated");

    // Plan guardado con ruta cláusula ejecutado en invierno: cae a negociado.
    const oldPlan = { ...winterPlans[0]!, route: "clause" as const };
    const outcome = executeStarSurprise(oldPlan, oldPlan.executionDate, "2027:winter");
    if (outcome) expect(outcome.record.isReleaseClause).not.toBe(true);
    expect(listTransfers().filter((r) => r.isReleaseClause)).toHaveLength(0);
  }, 180_000);

  it("rumores y noticias de clausulazo solo en verano; traspaso negociado en invierno, permitido", () => {
    const target = candidates()[0]!;
    const buyer = richBuyers([USER, target.clubId!])[0]!;
    const clause = Math.round(target.contract.releaseClause);
    expect(
      rumorTransferSaga(buyer, target.id, target.clubId, WINTER, {
        fee: clause,
        isReleaseClause: true,
      }),
    ).toBeNull();
    expect(
      rumorConfirmedTransfer(buyer, target.id, target.clubId, WINTER, {
        fee: clause,
        isReleaseClause: true,
      }),
    ).toBeNull();
    expect(
      rumorConfirmedTransfer(buyer, target.id, target.clubId, SUMMER, {
        fee: clause,
        isReleaseClause: true,
      }),
    ).not.toBeNull();

    // En invierno sí se puede negociar un traspaso normal.
    const negotiated = submitUserOffer({
      playerId: target.id,
      userClubId: USER,
      date: WINTER,
      amount: Math.round(target.value),
      wageOffer: Math.round(target.contract.wage * 1.5),
      type: "permanent",
    });
    expect(negotiated.ok).toBe(true);
    expect(negotiated.deal?.offer.isReleaseClause).not.toBe(true);
  }, 120_000);
});
