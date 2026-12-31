import { beforeEach, describe, expect, it } from "vitest";
import {
  canSettleSigning,
  getFinances,
  setFinances,
  setUserClubBridge,
} from "../BudgetManager";
import { resolveLoansDue } from "../LoanEngine";
import { withUserApproval } from "../MarketLocks";
import { createTransferOffer, emptyClauses, offerWorth } from "../NegotiationEngine";
import {
  getClubPlayers,
  getClubWageBill,
  getMarketIndex,
  getPlayer,
  reassignPlayerClub,
  updatePlayer,
} from "../PlayerIndex";
import { attemptReleaseClause, releaseClauseCanBePaid } from "../ReleaseClauseEngine";
import { completeTransfer } from "../TransferEngine";
import { recordTransfer } from "../TransferHistory";
import { submitUserLoanOutOffer, submitUserOffer } from "../UserNegotiation";
import { resetTransferSystem } from "../index";
import type { MarketPlayer, TransferRecord } from "../types";

/**
 * Auditoría de dinero 2026-12-29: cedido vendido/clausulado pagando al
 * receptor, obligación de compra creando dinero, opción que nunca se
 * ejecutaba contando en valoración y sell-on negociado que nunca se pagaba.
 * Motor real con catálogo real; deltas exactos, una sola vez.
 */

const USER = "rma";
const SUMMER = "2026-07-15";
let userBudget = 0;
let userWageBudget = 0;

function setup() {
  resetTransferSystem();
  userBudget = 900_000_000;
  userWageBudget = 400_000_000;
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

function setClubMoney(clubId: string, budget: number, wageRoom = 50_000_000) {
  const wageBill = getClubWageBill(clubId);
  setFinances({
    clubId,
    budget,
    initialBudget: Math.max(budget, 200_000_000),
    totalBudget: budget + wageBill + wageRoom,
    wageBudget: wageBill + wageRoom,
    wageBill,
    spent: 0,
    earned: 0,
  });
}

function pickPlayer(clubId: string, value = 10_000_000, wage = 2_000_000): MarketPlayer {
  const player = getClubPlayers(clubId).find((p) => !p.loanClubId && p.group !== "GK")!;
  updatePlayer(player.id, {
    value,
    transferListed: false,
    loanListed: false,
    contract: {
      yearsLeft: 3,
      wage,
      releaseClause: 30_000_000,
      signingBonus: 0,
    },
  });
  return getPlayer(player.id)!;
}

function putOnLoan(
  player: MarketPlayer,
  ownerClubId: string,
  borrowerClubId: string,
  type: "loan" | "loan-option" | "loan-obligation",
  optionFee: number,
  wageShare = 0.5,
) {
  reassignPlayerClub(player.id, borrowerClubId, getPlayer(player.id)!.leagueId, { force: true });
  updatePlayer(player.id, {
    loanClubId: borrowerClubId,
    loanOwnerClubId: ownerClubId,
    loanEndDate: "2027-06-30",
    loanWageShare: wageShare,
  });
  const record: TransferRecord = {
    id: `tr-loan-test-${player.id}`,
    date: SUMMER,
    playerId: player.id,
    playerName: player.name,
    fromClubId: ownerClubId,
    toClubId: borrowerClubId,
    fee: 0,
    wage: player.contract.wage,
    type,
    clauses: { ...emptyClauses(), wageShare, optionFee, loanDurationMonths: 12 },
  };
  recordTransfer(record);
  return record;
}

beforeEach(setup);

describe("dinero: cedido no se vende ni se clausula", () => {
  it("cedido entrante del usuario: ni cláusula ni venta negociada ingresan al receptor", () => {
    const player = pickPlayer("bar");
    putOnLoan(player, "bar", USER, "loan", 0);
    setClubMoney("atm", 200_000_000);
    const budgetBefore = userBudget;

    expect(releaseClauseCanBePaid(player.id, "atm", SUMMER).success).toBe(false);
    const clause = attemptReleaseClause({
      playerId: player.id,
      buyerClubId: "atm",
      date: SUMMER,
      forceChance: true,
      wageOffer: 6_000_000,
    });
    expect(clause.success).toBe(false);

    const offer = createTransferOffer({
      playerId: player.id,
      playerName: player.name,
      buyerClubId: "atm",
      sellerClubId: USER,
      amount: 30_000_000,
      wageOffer: 4_000_000,
      date: SUMMER,
    });
    expect(withUserApproval(() => completeTransfer(offer, SUMMER))).toBeNull();
    expect(userBudget).toBe(budgetBefore);
    expect(getFinances("atm").budget).toBe(200_000_000);
    expect(getPlayer(player.id)!.clubId).toBe(USER);
    expect(getPlayer(player.id)!.loanOwnerClubId).toBe("bar");
  });

  it("cedido saliente del usuario: el receptor IA tampoco puede venderlo", () => {
    const player = pickPlayer(USER);
    putOnLoan(player, USER, "atm", "loan", 0);
    setClubMoney("atm", 10_000_000);
    setClubMoney("bar", 200_000_000);
    const budgetBefore = userBudget;

    const offer = createTransferOffer({
      playerId: player.id,
      playerName: player.name,
      buyerClubId: "bar",
      sellerClubId: "atm",
      amount: 30_000_000,
      wageOffer: 4_000_000,
      date: SUMMER,
    });
    expect(withUserApproval(() => completeTransfer(offer, SUMMER))).toBeNull();
    expect(userBudget).toBe(budgetBefore);
    expect(getFinances("atm").budget).toBe(10_000_000);
    expect(getFinances("bar").budget).toBe(200_000_000);
    expect(getPlayer(player.id)!.clubId).toBe("atm");
  });
});

describe("dinero: ninguna liquidación crea dinero", () => {
  it("obligación de 20M con 1M de presupuesto no se ejecuta ni crea 19M", () => {
    const player = pickPlayer("bar");
    putOnLoan(player, "bar", "atm", "loan-obligation", 20_000_000);
    setClubMoney("atm", 1_000_000);
    setClubMoney("bar", 10_000_000);

    const returns = resolveLoansDue("2027-06-30");
    const mine = returns.find((r) => r.playerId === player.id)!;
    expect(mine.purchase).toBeNull();
    expect(getPlayer(player.id)!.clubId).toBe("bar");
    expect(getPlayer(player.id)!.loanClubId).toBeNull();
    expect(getFinances("atm").budget).toBe(1_000_000);
    expect(getFinances("bar").budget).toBe(10_000_000);
    expect(getFinances("bar").earned).toBe(0);
  });

  it("obligación asumible paga exacto una vez: receptor -20M, propietario usuario +20M", () => {
    const player = pickPlayer(USER);
    putOnLoan(player, USER, "atm", "loan-obligation", 20_000_000);
    setClubMoney("atm", 100_000_000);
    const budgetBefore = userBudget;

    const returns = resolveLoansDue("2027-06-30");
    const mine = returns.find((r) => r.playerId === player.id)!;
    expect(mine.purchase?.fee).toBe(20_000_000);
    expect(getPlayer(player.id)!.clubId).toBe("atm");
    expect(getPlayer(player.id)!.loanClubId).toBeNull();
    expect(getFinances("atm").budget).toBe(80_000_000);
    expect(userBudget - budgetBefore).toBe(20_000_000);

    // Reentrar/resolver otra vez no vuelve a mover el dinero.
    resolveLoansDue("2027-07-01");
    expect(getFinances("atm").budget).toBe(80_000_000);
    expect(userBudget - budgetBefore).toBe(20_000_000);
  });

  it("cierre diferido sin fondos y cesión con reparto salarial inasumible se caen sin cobrar", () => {
    const player = pickPlayer("bar");
    setClubMoney("bar", 10_000_000);
    setClubMoney("atm", 1_000_000);
    const sale = createTransferOffer({
      playerId: player.id,
      playerName: player.name,
      buyerClubId: "atm",
      sellerClubId: "bar",
      amount: 20_000_000,
      wageOffer: 1_000_000,
      date: SUMMER,
    });
    expect(completeTransfer(sale, SUMMER)).toBeNull();
    expect(getFinances("bar").budget).toBe(10_000_000);
    expect(getFinances("atm").budget).toBe(1_000_000);
    expect(getPlayer(player.id)!.clubId).toBe("bar");

    // Prima asumible pero el 100% de una ficha de 2M no cabe en 500k de margen.
    setClubMoney("atm", 100_000_000, 500_000);
    expect(canSettleSigning("atm", 0, 2_000_000)).toBe(false);
    const loan = createTransferOffer({
      playerId: player.id,
      playerName: player.name,
      buyerClubId: "atm",
      sellerClubId: "bar",
      amount: 0,
      wageOffer: 2_000_000,
      type: "loan",
      clauses: { wageShare: 1, loanDurationMonths: 12 },
      date: SUMMER,
    });
    expect(completeTransfer(loan, SUMMER)).toBeNull();
    expect(getPlayer(player.id)!.clubId).toBe("bar");
    expect(getPlayer(player.id)!.loanClubId).toBeNull();
  });
});

describe("dinero: opción de compra y sell-on prometidos pagan", () => {
  it("la cesión saliente del usuario pacta la opción a 1,1× como la IA, no a 0,12×", () => {
    const player = pickPlayer(USER, 10_000_000);
    const result = submitUserLoanOutOffer({
      playerId: player.id,
      userClubId: USER,
      borrowerClubId: "atm",
      date: SUMMER,
      loanFee: 0,
      wageShare: 0.5,
      type: "loan-option",
    });
    expect(result.ok).toBe(true);
    expect(result.deal!.offer.clauses.optionFee).toBe(11_000_000);
  });

  it("la cesión entrante del usuario sin precio propone 1,1×, no opción gratis", () => {
    const candidate = getClubPlayers("bar")
      .filter((p) => !p.loanClubId && p.group !== "GK")
      .sort((a, b) => a.ovr - b.ovr)[0]!;
    updatePlayer(candidate.id, {
      value: 10_000_000,
      contract: { yearsLeft: 3, wage: 2_000_000, releaseClause: 30_000_000, signingBonus: 0 },
    });
    const player = getPlayer(candidate.id)!;
    const result = submitUserOffer({
      playerId: player.id,
      userClubId: USER,
      date: SUMMER,
      amount: 500_000,
      wageOffer: 2_000_000,
      type: "loan-obligation",
      clauses: { wageShare: 0.5, loanDurationMonths: 12, optionFee: 0 },
    });
    expect(result.ok).toBe(true);
    expect(result.deal!.offer.clauses.optionFee).toBe(11_000_000);
  });

  it("la valoración descuenta la opción y cuenta entera la obligación", () => {
    const player = pickPlayer("bar");
    const base = {
      playerId: player.id,
      playerName: player.name,
      buyerClubId: "atm",
      sellerClubId: "bar",
      amount: 0,
      wageOffer: 2_000_000,
      date: SUMMER,
      clauses: { wageShare: 0.5, optionFee: 20_000_000, loanDurationMonths: 12 },
    };
    expect(offerWorth(createTransferOffer({ ...base, type: "loan-option" }))).toBe(11_000_000);
    expect(offerWorth(createTransferOffer({ ...base, type: "loan-obligation" }))).toBe(
      20_000_000,
    );
  });

  it("el receptor IA ejerce la opción si le compensa y puede pagarla; si no, vuelve sin dinero", () => {
    const player = pickPlayer(USER, 25_000_000);
    putOnLoan(player, USER, "atm", "loan-option", 20_000_000);
    setClubMoney("atm", 100_000_000);
    const budgetBefore = userBudget;

    const returns = resolveLoansDue("2027-06-30");
    const mine = returns.find((r) => r.playerId === player.id)!;
    expect(mine.purchase?.fee).toBe(20_000_000);
    expect(getPlayer(player.id)!.clubId).toBe("atm");
    expect(getFinances("atm").budget).toBe(80_000_000);
    expect(userBudget - budgetBefore).toBe(20_000_000);

    setup();
    const overpriced = pickPlayer(USER, 5_000_000);
    putOnLoan(overpriced, USER, "atm", "loan-option", 20_000_000);
    setClubMoney("atm", 100_000_000);
    const before2 = userBudget;
    const returns2 = resolveLoansDue("2027-06-30");
    expect(returns2.find((r) => r.playerId === overpriced.id)!.purchase).toBeNull();
    expect(getPlayer(overpriced.id)!.clubId).toBe(USER);
    expect(getFinances("atm").budget).toBe(100_000_000);
    expect(userBudget).toBe(before2);
  });

  it("sell-on negociado: venta 20M + 30% y reventa 50M pagan 15M exactos al beneficiario", () => {
    const player = pickPlayer(USER, 20_000_000);
    setClubMoney("bar", 100_000_000);
    const budgetBefore = userBudget;
    const sale = createTransferOffer({
      playerId: player.id,
      playerName: player.name,
      buyerClubId: "bar",
      sellerClubId: USER,
      amount: 20_000_000,
      wageOffer: 3_000_000,
      date: SUMMER,
      clauses: { sellOnPercent: 0.3 },
    });
    const first = withUserApproval(() => completeTransfer(sale, SUMMER));
    expect(first?.fee).toBe(20_000_000);
    expect(userBudget - budgetBefore).toBe(20_000_000);
    expect(getFinances("bar").budget).toBe(80_000_000);
    expect(getPlayer(player.id)!.contract.futureSalePercentage).toBe(30);
    expect(getPlayer(player.id)!.contract.futureSaleBeneficiaryClubId).toBe(USER);

    // Reventa la temporada siguiente: el vendedor entrega el 30% de 50M.
    setClubMoney("bar", 10_000_000);
    setClubMoney("atm", 100_000_000);
    const beforeResale = userBudget;
    const resale = createTransferOffer({
      playerId: player.id,
      playerName: player.name,
      buyerClubId: "atm",
      sellerClubId: "bar",
      amount: 50_000_000,
      wageOffer: 4_000_000,
      date: "2027-07-15",
    });
    const second = completeTransfer(resale, "2027-07-15");
    expect(second?.fee).toBe(50_000_000);
    expect(second?.sellOnPayout).toEqual({
      beneficiaryClubId: USER,
      percent: 0.3,
      amount: 15_000_000,
    });
    expect(userBudget - beforeResale).toBe(15_000_000);
    expect(getFinances("atm").budget).toBe(50_000_000);
    expect(getFinances("bar").earned).toBe(50_000_000);
    expect(getFinances("bar").spent).toBe(15_000_000);
    // El derecho se extingue al cobrarlo: sin nuevo pacto no queda sell-on.
    expect(getPlayer(player.id)!.contract.futureSaleBeneficiaryClubId).toBeNull();
  });
});
