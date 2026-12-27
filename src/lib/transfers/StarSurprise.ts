/**
 * Sorpresas ocasionales de estrella: de vez en cuando una estrella 86+ se va
 * fichada por un gigante o le pagan una cláusula alcanzable. No es una
 * lotería diaria por club (eso desmantelaría plantillas o no pasaría nunca):
 * es un plan de ventana calibrado en `STAR_SURPRISE` — verano típico 0-1
 * bombazos, alguna ventana 2, muchas 0; invierno casi siempre 0 y, si sale,
 * solo negociado: los clausulazos son solo de verano (2026-12-27).
 *
 * La protagonista se elige por inquietud real (ambición, contrato en sus
 * últimos 2 años, club por debajo de su nivel, lealtad baja, deseo de salir)
 * con ruido sembrado por ventana, así a lo largo de 5-10 temporadas van
 * rotando los nombres y la mayoría de estrellas 85+ acaba cambiando de club
 * alguna vez entre este evento, el mercado normal y los fines de contrato.
 *
 * Nunca toca al club del usuario ni como vendedor ni como comprador: sus
 * estrellas sólo salen por las vías que él ya controla.
 */

import { IDEAL_SQUAD_SHAPE, SQUAD_LIMITS, STAR_SURPRISE } from "./constants";
import { canAfford, getUserClubId, maxSpend, maxWageOffer } from "./BudgetManager";
import { getClubProfile, SAUDI_LEAGUE_ID } from "./ClubStrategy";
import { coreDeparturesFor, registerCoreDeparture, canPlayerMoveAgain } from "./MarketLocks";
import { valuePlayer } from "./MarketValuation";
import { createTransferOffer } from "./NegotiationEngine";
import { decideOnMove, desireToLeave, wageDemand } from "./PlayerDecision";
import { getClubPlayers, getMarketIndex, getPlayer } from "./PlayerIndex";
import { completeTransfer } from "./TransferEngine";
import { clamp, seededUnit } from "./random";
import { canPayReleaseClauseOn } from "../transferWindows";
import type { MarketPlayer, MarketWindow, TransferRecord } from "./types";

/** Bombazo planificado para una ventana (serializable con la simulación). */
export interface StarSurprisePlan {
  id: string;
  playerId: string;
  sellerClubId: string;
  buyerClubId: string;
  /** Día en que la saga empieza a salir en rumores. */
  sagaDate: string;
  /** Día previsto del cierre. */
  executionDate: string;
  route: "clause" | "negotiated";
  /** Importe estimado al planificar (para la saga en rumores). */
  feeEstimate: number;
  sagaPublished: boolean;
  done: boolean;
  attempts: number;
}

export interface StarSurpriseResult {
  record: TransferRecord;
  /** La vía cláusula ya registra el traspaso en el historial. */
  alreadyRecorded: boolean;
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Oportunidades de bombazo de una ventana según su personalidad sembrada. */
export function starSurpriseOpportunities(windowKey: string, window: MarketWindow): number {
  if (window === "closed") return 0;
  const distribution =
    window === "winter" ? STAR_SURPRISE.winterOpportunities : STAR_SURPRISE.summerOpportunities;
  const roll = seededUnit(windowKey, "star-surprise-count");
  let cumulative = 0;
  for (let count = 0; count < distribution.length; count += 1) {
    cumulative += distribution[count]!;
    if (roll < cumulative) return count;
  }
  return distribution.length - 1;
}

/**
 * Inquietud de una estrella 0..~1: ambición e insatisfacción si su club no
 * compite a su nivel, contrato apretando y lealtad baja empujan a salir.
 */
export function starRestlessness(player: MarketPlayer, date: string): number {
  if (!player.clubId) return 0;
  const seller = getClubProfile(player.clubId);
  const desire = desireToLeave(player.id, date.slice(0, 7));
  // Nivel deportivo esperado del club según su reputación: una estrella muy
  // por encima de ese nivel siente que el proyecto se le queda pequeño.
  const expectedOvr = 72 + seller.reputation * 18;
  const overqualified = clamp((player.ovr - expectedOvr) / 10, 0, 1);
  const contractPressure =
    player.contract.yearsLeft <= 1
      ? 0.3
      : player.contract.yearsLeft === 2
        ? 0.18
        : player.contract.yearsLeft >= 4
          ? -0.08
          : 0;
  const ageFactor = player.age >= 24 && player.age <= 29 ? 0.05 : player.age >= 31 ? -0.05 : 0;
  return clamp(
    desire * 0.45 +
      player.personality.ambition * 0.18 -
      player.personality.loyalty * 0.22 +
      overqualified * 0.25 +
      contractPressure +
      ageFactor -
      (player.group === "GK" ? 0.08 : 0),
    0,
    1.2,
  );
}

interface BuyerOption {
  buyerClubId: string;
  route: "clause" | "negotiated";
  fee: number;
  wage: number;
  score: number;
}

/** Compradores gigantes que pueden pagar precio pleno o la cláusula. */
function buyerOptionsFor(
  player: MarketPlayer,
  date: string,
  windowKey: string,
  excludeBuyers: ReadonlySet<string>,
): BuyerOption[] {
  const sellerId = player.clubId;
  if (!sellerId) return [];
  const userClubId = getUserClubId();
  const seller = getClubProfile(sellerId);
  const options: BuyerOption[] = [];

  for (const buyerId of getMarketIndex().byClub.keys()) {
    if (buyerId === sellerId || buyerId === userClubId || excludeBuyers.has(buyerId)) continue;
    const buyer = getClubProfile(buyerId);
    if (buyer.financialPower < STAR_SURPRISE.minBuyerFinancialPower) continue;
    const saudiMoney = buyer.leagueId === SAUDI_LEAGUE_ID;
    if (!saudiMoney && buyer.reputation < seller.reputation - STAR_SURPRISE.maxReputationGap) {
      continue;
    }
    const squad = getClubPlayers(buyerId);
    if (squad.length >= SQUAD_LIMITS.maxSquadSize) continue;
    const groupCount = squad.filter((p) => p.group === player.group).length;
    if (groupCount > IDEAL_SQUAD_SHAPE[player.group].max) continue;

    const clause = Math.round(player.contract.releaseClause);
    // Clausulazos solo en verano: en invierno la sorpresa solo puede
    // cerrarse negociando precio pleno con el vendedor.
    const clauseAttainable =
      canPayReleaseClauseOn(date) &&
      clause > 0 &&
      clause <= maxSpend(buyerId) * 0.98 &&
      clause <= player.value * STAR_SURPRISE.maxClauseValueRatio &&
      (player.contract.yearsLeft <= 4 || clause <= player.value * 1.9);
    const negotiatedFee = valuePlayer(player.id, {
      cacheKey: date,
      deadlineDay: false,
      buyerClubId: buyerId,
    }).idealPrice;
    const negotiatedWage = Math.min(
      maxWageOffer(buyerId),
      Math.round(wageDemand(player.id, buyerId) * 1.35),
    );
    // La estrella inquieta ya tiene pactadas las condiciones con el gigante
    // durante la saga: pide una ficha de estrella, no la prima de jugador
    // feliz y leal que exigiría un clausulazo por sorpresa sin acuerdo previo.
    const clauseWage = Math.min(
      maxWageOffer(buyerId),
      Math.round(wageDemand(player.id, buyerId) * 1.55),
    );

    // Vía: si la cláusula es alcanzable y el contrato aprieta, a veces el
    // gigante no negocia y la paga (clausulazo); si no, precio pleno pactado.
    const preferClause =
      clauseAttainable &&
      (negotiatedFee > maxSpend(buyerId) ||
        seededUnit(player.id, buyerId, windowKey, "star-clause-route") <
          STAR_SURPRISE.clauseRouteChance);
    const route = preferClause ? "clause" : "negotiated";
    const fee = route === "clause" ? clause : negotiatedFee;
    const wage = route === "clause" ? clauseWage : negotiatedWage;
    if (!canAfford(buyerId, fee, wage)) continue;

    options.push({
      buyerClubId: buyerId,
      route,
      fee,
      wage,
      score:
        buyer.financialPower +
        buyer.reputation * 0.6 +
        seededUnit(player.id, buyerId, windowKey, "star-buyer") * 0.35 -
        Math.max(0, groupCount - IDEAL_SQUAD_SHAPE[player.group].ideal) * 0.08,
    });
  }
  return options.sort((a, b) => b.score - a.score);
}

function isCandidate(player: MarketPlayer, date: string): boolean {
  const userClubId = getUserClubId();
  return (
    !player.retired &&
    player.ovr >= STAR_SURPRISE.minOvr &&
    player.group !== "GK" &&
    player.age <= STAR_SURPRISE.maxAge &&
    !!player.clubId &&
    player.clubId !== userClubId &&
    !player.loanClubId &&
    !player.transferListed &&
    player.contract.yearsLeft >= 1 &&
    getClubPlayers(player.clubId).length > SQUAD_LIMITS.minSquadSize + 2 &&
    coreDeparturesFor(player.clubId) < 2 &&
    canPlayerMoveAgain(player.id, date)
  );
}

/**
 * Crea el plan de bombazos de la ventana que abre en `date`. La elección de
 * estrella y comprador se hace con el estado de apertura; el cierre se
 * revalida el día de ejecución (si el comprador ya gastó, entra otro gigante
 * o la saga se cae, como en la vida real).
 */
export function createStarSurprisePlans(
  date: string,
  window: MarketWindow,
  windowKey: string,
): StarSurprisePlan[] {
  const opportunities = starSurpriseOpportunities(windowKey, window);
  if (opportunities === 0) return [];

  const year = date.slice(0, 4);
  const windowStart = window === "winter" ? `${year}-01-01` : `${year}-07-01`;
  const windowEnd = window === "winter" ? `${year}-01-31` : `${year}-09-01`;

  const candidates = [...getMarketIndex().byId.values()]
    .filter((player) => isCandidate(player, date))
    .map((player) => ({
      player,
      score:
        starRestlessness(player, date) +
        seededUnit(player.id, windowKey, "star-restless") * 0.28 +
        (player.ovr - STAR_SURPRISE.minOvr) * 0.1,
    }))
    .sort((a, b) => b.score - a.score);

  const plans: StarSurprisePlan[] = [];
  const usedSellers = new Set<string>();
  const usedBuyers = new Set<string>();

  // Algo más de la mitad de las ventanas con bombazo apuntan a una estrella
  // de verdad (88+): si no, el evento lo protagonizaban siempre los 86 de
  // clubes menores y los Mbappé/Haaland/Yamal no se movían nunca.
  const topStarFirst = seededUnit(windowKey, "star-top") < 0.55;
  const ordered = topStarFirst
    ? [
        ...candidates.filter(({ player }) => player.ovr >= 88),
        ...candidates.filter(({ player }) => player.ovr < 88),
      ]
    : candidates;

  for (const { player } of ordered) {
    if (plans.length >= opportunities) break;
    if (!player.clubId || usedSellers.has(player.clubId)) continue;
    const buyer = buyerOptionsFor(player, date, windowKey, usedBuyers)[0];
    if (!buyer) continue;

    const index = plans.length;
    // Cierre repartido por la ventana, nunca el primer día ni pegado al
    // deadline: la saga necesita días de rumores previos.
    const span = window === "winter" ? 14 : 32;
    const offset =
      (window === "winter" ? 9 : 14) +
      Math.floor(seededUnit(windowKey, `star-execution-${index}`) * span);
    let executionDate = addDays(windowStart, offset);
    if (executionDate < addDays(date, 7)) executionDate = addDays(date, 7);
    if (executionDate > windowEnd) executionDate = windowEnd;
    const sagaDate = addDays(executionDate, -STAR_SURPRISE.sagaDays);

    plans.push({
      id: `star:${windowKey}:${index}:${player.id}`,
      playerId: player.id,
      sellerClubId: player.clubId,
      buyerClubId: buyer.buyerClubId,
      sagaDate: sagaDate < date ? date : sagaDate,
      executionDate,
      route: buyer.route,
      feeEstimate: buyer.fee,
      sagaPublished: false,
      done: false,
      attempts: 0,
    });
    usedSellers.add(player.clubId);
    usedBuyers.add(buyer.buyerClubId);
  }
  return plans;
}

/**
 * Ejecuta el bombazo planificado. Revalida todo con el estado del día: si el
 * comprador de la saga ya no puede pagar, prueba otros gigantes; si la
 * estrella ya se movió o renovó a largo plazo, la saga se cae sin cierre.
 */
export function executeStarSurprise(
  plan: StarSurprisePlan,
  date: string,
  windowKey: string,
): StarSurpriseResult | null {
  const player = getPlayer(plan.playerId);
  if (!player || player.retired || player.clubId !== plan.sellerClubId) return null;
  if (player.ovr < STAR_SURPRISE.minOvr - 1) return null;
  if (coreDeparturesFor(plan.sellerClubId) >= 2) return null;
  if (!canPlayerMoveAgain(player.id, date)) return null;

  const options = buyerOptionsFor(player, date, windowKey, new Set());
  // El comprador de la saga va primero si sigue pudiendo pagar.
  options.sort((a, b) =>
    a.buyerClubId === plan.buyerClubId
      ? -1
      : b.buyerClubId === plan.buyerClubId
        ? 1
        : b.score - a.score,
  );

  for (const option of options.slice(0, 4)) {
    // Un plan guardado de antes (o creado en verano y ejecutado fuera de él)
    // nunca paga cláusula fuera del verano: cae a la vía negociada.
    if (option.route === "clause" && !canPayReleaseClauseOn(date)) {
      option.route = "negotiated";
      option.fee = valuePlayer(player.id, {
        cacheKey: date,
        deadlineDay: false,
        buyerClubId: option.buyerClubId,
      }).idealPrice;
      option.wage = Math.min(
        maxWageOffer(option.buyerClubId),
        Math.round(wageDemand(player.id, option.buyerClubId) * 1.35),
      );
      if (!canAfford(option.buyerClubId, option.fee, option.wage)) continue;
    }
    if (option.route === "clause") {
      // Pago íntegro de la cláusula con acuerdo previo del jugador (la saga):
      // el vendedor no puede bloquearlo y el precio es exactamente la
      // cláusula, como en un clausulazo real.
      const decision = decideOnMove({
        playerId: player.id,
        toClubId: option.buyerClubId,
        wageOffer: option.wage,
        cacheKey: date,
      });
      if (decision.verdict === "accepted" || decision.verdict === "negotiating") {
        const wage =
          decision.verdict === "negotiating"
            ? Math.round(decision.wageRequested * 1.05)
            : option.wage;
        if (canAfford(option.buyerClubId, option.fee, wage)) {
          const offer = createTransferOffer({
            playerId: player.id,
            playerName: player.name,
            buyerClubId: option.buyerClubId,
            sellerClubId: plan.sellerClubId,
            amount: option.fee,
            wageOffer: wage,
            type: "permanent",
            date,
          });
          offer.isReleaseClause = true;
          const record = completeTransfer(offer, date);
          if (record) {
            record.isReleaseClause = true;
            registerCoreDeparture(plan.sellerClubId, player.group, player.ovr, player.name);
            return { record, alreadyRecorded: false };
          }
        }
      }
      // Si el jugador no acepta la vía cláusula, el gigante puede cerrar
      // igualmente negociando precio pleno con el vendedor.
      const fallbackFee = valuePlayer(player.id, {
        cacheKey: date,
        deadlineDay: false,
        buyerClubId: option.buyerClubId,
      }).idealPrice;
      const fallbackWage = Math.min(
        maxWageOffer(option.buyerClubId),
        Math.round(wageDemand(player.id, option.buyerClubId) * 1.35),
      );
      if (!canAfford(option.buyerClubId, fallbackFee, fallbackWage)) continue;
      option.route = "negotiated";
      option.fee = fallbackFee;
      option.wage = fallbackWage;
    }

    let wage = option.wage;
    const decision = decideOnMove({
      playerId: player.id,
      toClubId: option.buyerClubId,
      wageOffer: wage,
      cacheKey: date,
    });
    if (decision.verdict === "negotiating") {
      wage = Math.round(decision.wageRequested * 1.05);
      if (!canAfford(option.buyerClubId, option.fee, wage)) continue;
    } else if (decision.verdict !== "accepted") {
      continue;
    }

    const offer = createTransferOffer({
      playerId: player.id,
      playerName: player.name,
      buyerClubId: option.buyerClubId,
      sellerClubId: plan.sellerClubId,
      amount: option.fee,
      wageOffer: wage,
      type: "permanent",
      date,
    });
    const record = completeTransfer(offer, date);
    if (record) {
      registerCoreDeparture(plan.sellerClubId, player.group, player.ovr, player.name);
      return { record, alreadyRecorded: false };
    }
  }
  return null;
}
