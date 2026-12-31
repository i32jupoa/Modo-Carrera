/**
 * Motor de cesiones.
 *
 * Una cesión tiene dos lados:
 *
 *   - el club propietario, que quiere dar minutos a un joven o quitarse una
 *     ficha que no usa,
 *   - el club receptor, que necesita cubrir una demarcación sin pagar traspaso.
 *
 * Aquí viven las dos decisiones, la búsqueda de destino, el reparto salarial,
 * la opción/obligación de compra y la vuelta de los cedidos al final de la
 * temporada. El cierre de la operación reutiliza `completeTransfer`.
 */

import { teamById } from "@/data/teams";
import {
  CONTRACT_RULES,
  LOAN_RULES,
  MARKET_TIMING,
  SQUAD_LIMITS,
  WAGE_RULES,
  WINTER_MARKET,
  releaseClauseFor,
} from "./constants";
import { getClubProfile } from "./ClubStrategy";
import {
  canSettleSigning,
  getUserClubId,
  maxWageOffer,
  registerSale,
  registerSigning,
  settleSellOnEntitlement,
} from "./BudgetManager";
import {
  getClubPlayers,
  getMarketIndex,
  getPlayer,
  loanWageShareOf,
  reassignPlayerClub,
  updatePlayer,
} from "./PlayerIndex";
import { getSquadReport } from "./SquadAnalyzer";
import { isKeyPlayer } from "./MarketValuation";
import { decideOnMove } from "./PlayerDecision";
import { buildLoanTerms, createTransferOffer, emptyClauses } from "./NegotiationEngine";
import { completeTransfer } from "./TransferEngine";
import { contractYearsForAge } from "./ContractEngine";
import { recordTransfer, transfersForPlayer } from "./TransferHistory";
import { arrivalsFor, isPlayerLoanSettled, movedInSummerThisSeason } from "./MarketLocks";
import { clamp, seededUnit } from "./random";
import { windowForDate } from "@/lib/transferWindows";
import { getPlayerUsage } from "./MarketPlayerSignals";
import type { MarketPlayer, TransferRecord, TransferType } from "./types";

/** Llegadas máximas por club y ventana (compras + cesiones). Fase H: 3
 * bloqueaba la cesión entrante en cuanto un club cerraba su cupo normal
 * de fichajes, y las cesiones caían a cero en la segunda década. */
const MAX_ARRIVALS_PER_WINDOW = 5;

/** Tipos de operación que son una cesión. */
export type LoanType = Extract<TransferType, "loan" | "loan-option" | "loan-obligation">;

/** Resultado de intentar una cesión. */
export interface LoanResult {
  playerId: string;
  playerName: string;
  ownerClubId: string;
  borrowerClubId: string;
  agreed: boolean;
  type: LoanType;
  record: TransferRecord | null;
  message: string;
}

function addMonths(date: string, months: number): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(parsed.getTime())) return date;
  const day = parsed.getUTCDate();
  parsed.setUTCDate(1);
  parsed.setUTCMonth(parsed.getUTCMonth() + months);
  const lastDay = new Date(
    Date.UTC(parsed.getUTCFullYear(), parsed.getUTCMonth() + 1, 0),
  ).getUTCDate();
  parsed.setUTCDate(Math.min(day, lastDay));
  return parsed.toISOString().slice(0, 10);
}

export function loanDurationMonthsForDate(date: string): number {
  return windowForDate(date) === "winter" ? 6 : 12;
}

// ============================================================================
// DECISIÓN DEL CLUB PROPIETARIO
// ============================================================================

/**
 * ¿Cedería el club a este jugador?
 * Se ceden jóvenes con potencial que no juegan y descartes con ficha alta;
 * nunca titulares ni jugadores clave del proyecto.
 */
export function wantsToLoanOut(clubId: string, playerId: string, cacheKey: string): boolean {
  const player = getPlayer(playerId);
  if (!player || player.retired || player.clubId !== clubId || player.loanClubId) return false;
  // En enero el mercado de cesiones de la IA queda reservado para operaciones
  // extraordinarias que gestiona el usuario. Un club no manda a un titular o
  // a un jugador de rotación consolidado a mitad de temporada sólo porque el
  // algoritmo vea un hueco numérico. Las cesiones automáticas vuelven a ser
  // una herramienta de verano para dar minutos a promesas.
  if (windowForDate(cacheKey) === "winter") return false;
  if (isKeyPlayer(playerId, cacheKey)) return false;
  const report = getSquadReport(clubId, cacheKey);
  const usage = getPlayerUsage(playerId, clubId, cacheKey);
  const gap = report.startingRating - player.ovr;
  if (gap < LOAN_RULES.ratingGap) return false;
  if (player.age > LOAN_RULES.maxAge) return false;
  if (player.ovr > LOAN_RULES.maxOvr) return false;
  if (player.potential < player.ovr + LOAN_RULES.minPotentialGap) return false;
  if (usage.minutesShare > LOAN_RULES.maxMinutesShare && usage.appearances > 0) return false;

  // Incluso con hueco de plantilla, una cesión automática sólo afecta a una
  // promesa de desarrollo, nunca a un jugador asentado en la rotación.
  const surplus = report.surplus.includes(player.group);
  return (
    surplus ||
    usage.appearances <= WINTER_MARKET.lowMinutesMaxAppearances ||
    usage.minutesShare <= LOAN_RULES.maxMinutesShare
  );
}

/** Jugadores que el club pondría en el mercado de cesiones hoy. */
export function loanCandidates(clubId: string, cacheKey: string): MarketPlayer[] {
  const winter = windowForDate(cacheKey) === "winter";
  return getClubPlayers(clubId)
    .filter(
      (player) => !isPlayerLoanSettled(player.id) && wantsToLoanOut(clubId, player.id, cacheKey),
    )
    .sort((a, b) => {
      if (!winter) return b.potential - a.potential;
      const aUsage = getPlayerUsage(a.id, clubId, cacheKey);
      const bUsage = getPlayerUsage(b.id, clubId, cacheKey);
      if (aUsage.minutesShare !== bUsage.minutesShare)
        return aUsage.minutesShare - bUsage.minutesShare;
      if (aUsage.appearances !== bUsage.appearances) return aUsage.appearances - bUsage.appearances;
      return b.potential - a.potential;
    });
}

/** Tipo de cesión que se pacta, según lo que interesa al propietario. */
export function decideLoanType(playerId: string, cacheKey: string): LoanType {
  const player = getPlayer(playerId);
  if (!player) return "loan";
  const roll = seededUnit(playerId, cacheKey, "loantype");
  // A los jóvenes con futuro no se les pone opción de compra: se les recupera.
  if (player.age <= LOAN_RULES.maxAge && player.potential > player.ovr + 4) return "loan";
  if (roll < LOAN_RULES.obligationChance) return "loan-obligation";
  if (roll < LOAN_RULES.obligationChance + LOAN_RULES.optionChance) return "loan-option";
  return "loan";
}

// ============================================================================
// DECISIÓN DEL CLUB RECEPTOR
// ============================================================================

/**
 * ¿Le sirve la cesión al club receptor?
 * Debe cubrir una necesidad real, mejorar (o al menos igualar) su banquillo y
 * caber en su tope salarial con el reparto pactado.
 */
export function wantsToLoanIn(
  borrowerClubId: string,
  playerId: string,
  wageShare: number,
  cacheKey: string,
): boolean {
  const player = getPlayer(playerId);
  if (!player) return false;
  if (isPlayerLoanSettled(playerId)) return false;
  // Ningún club acapara el mercado: como mucho tres llegadas por ventana.
  if (arrivalsFor(borrowerClubId) >= MAX_ARRIVALS_PER_WINDOW) return false;
  const report = getSquadReport(borrowerClubId, cacheKey);
  if (report.size >= SQUAD_LIMITS.maxSquadSize) return false;

  const need = report.needs.find((entry) => entry.group === player.group);
  if (!need) return false;

  const wageCost = player.contract.wage * wageShare;
  if (wageCost > maxWageOffer(borrowerClubId)) return false;

  // Interesa si mejora la demarcación o si es una promesa mejor que su nivel.
  const groupRating = report.ratingByGroup[player.group] ?? report.benchRating;
  const improves = player.ovr >= groupRating - 1;
  const prospect = player.age <= LOAN_RULES.maxAge && player.potential > groupRating;
  if (!improves && !prospect) return false;

  const profile = getClubProfile(borrowerClubId);
  const chance = clamp(0.4 + need.urgency * 0.4 + profile.youthPreference * 0.2, 0, 1);
  return seededUnit(borrowerClubId, playerId, cacheKey, "loanin") < chance;
}

/** Busca destinos plausibles para un cedido: clubes con hueco en su puesto. */
export function findLoanDestinations(playerId: string, cacheKey: string, limit = 5): string[] {
  const player = getPlayer(playerId);
  if (!player) return [];
  const owner = player.clubId;
  const wageShare = LOAN_RULES.defaultWageShare;

  const clubIds = Array.from(getMarketIndex().byClub.keys()).filter((id) => id !== owner);
  // Se prioriza el club con mayor necesidad en la demarcación del jugador.
  const scored: Array<{ clubId: string; urgency: number }> = [];
  for (const clubId of clubIds) {
    const report = getSquadReport(clubId, cacheKey);
    const need = report.needs.find((entry) => entry.group === player.group);
    if (!need) continue;
    // El cedido debe ser útil ahí, pero no una estrella para ese club.
    if (player.ovr < report.benchRating - LOAN_RULES.ratingGap) continue;
    // Tampoco encaja quien es demasiado bueno para ese club: nadie cede a un
    // titular indiscutible a un equipo que le queda muy por debajo.
    if (player.ovr > report.startingRating + LOAN_RULES.ratingGap) continue;
    if (!wantsToLoanIn(clubId, playerId, wageShare, cacheKey)) continue;
    // La urgencia sola hacía que TODAS las cesiones acabaran en los mismos
    // dos o tres clubes. Se le añade un jitter estable por jugador y se
    // penaliza a quien ya ha recibido gente esta ventana.
    const jitter = 0.6 + seededUnit(clubId, playerId, cacheKey, "loandest") * 0.9;
    const crowding = arrivalsFor(clubId) * 0.2;
    scored.push({ clubId, urgency: need.urgency * jitter - crowding });
  }

  scored.sort((a, b) => b.urgency - a.urgency);
  return scored.slice(0, limit).map((entry) => entry.clubId);
}

// ============================================================================
// CIERRE DE LA CESIÓN
// ============================================================================

/** Intenta cerrar la cesión de un jugador a un club concreto. */
export function arrangeLoan(
  playerId: string,
  borrowerClubId: string,
  options: { date: string; type?: LoanType; deadlineDay?: boolean },
): LoanResult {
  const player = getPlayer(playerId);
  let type = options.type ?? decideLoanType(playerId, options.date);
  const base: LoanResult = {
    playerId,
    playerName: player?.name ?? "Jugador",
    ownerClubId: player?.clubId ?? "",
    borrowerClubId,
    agreed: false,
    type,
    record: null,
    message: "La cesión no se puede plantear.",
  };
  if (!player || player.retired || !player.clubId || player.loanClubId) return base;
  if (player.clubId === borrowerClubId) return base;
  if (windowForDate(options.date) === "winter" && movedInSummerThisSeason(playerId, options.date)) {
    return {
      ...base,
      message: "El jugador ya cambió de club en verano y no puede volver a moverse en enero.",
    };
  }

  const durationMonths = loanDurationMonthsForDate(options.date);
  const clauses = {
    ...buildLoanTerms(playerId, type, `${playerId}-${borrowerClubId}-${options.date}`),
    loanDurationMonths: durationMonths,
  };
  if (!wantsToLoanIn(borrowerClubId, playerId, clauses.wageShare, options.date)) {
    return { ...base, message: `${teamById(borrowerClubId).name} no ve encaje a la cesión.` };
  }
  // Una obligación que el receptor no podría pagar hoy no se promete: se
  // degrada a opción de compra por la misma cifra. Prometerla y liquidarla
  // al vencimiento recortando su presupuesto a 0 creaba el dinero que le
  // faltaba (auditoría de dinero 2026-12-29).
  if (
    type === "loan-obligation" &&
    !canSettleSigning(
      borrowerClubId,
      clauses.optionFee,
      player.contract.wage * (1 - clamp(clauses.wageShare, 0, 1)),
    )
  ) {
    type = "loan-option";
    base.type = type;
  }

  const offer = createTransferOffer({
    playerId,
    playerName: player.name,
    buyerClubId: borrowerClubId,
    sellerClubId: player.clubId,
    amount: 0,
    wageOffer: Math.round(player.contract.wage),
    type,
    clauses,
    date: options.date,
  });

  // En una cesión el jugador mantiene su ficha: el reparto salarial sólo
  // decide qué parte paga cada club, no lo que él cobra.
  const decision = decideOnMove({
    playerId,
    toClubId: borrowerClubId,
    wageOffer: player.contract.wage,
    cacheKey: options.date,
    loan: true,
    deadlineDay: options.deadlineDay,
  });

  if (decision.verdict !== "accepted") {
    offer.status = "rejected";
    return { ...base, message: decision.message };
  }

  const ownerClubId = player.clubId;
  const record = completeTransfer(offer, options.date);
  if (!record) return base;

  updatePlayer(playerId, {
    loanListed: false,
    loanClubId: borrowerClubId,
    loanEndDate: addMonths(options.date, durationMonths),
    ...(player.academyParentClubId ? { academyStatus: "loaned" as const } : {}),
  });

  return {
    playerId,
    playerName: player.name,
    ownerClubId,
    borrowerClubId,
    agreed: true,
    type,
    record,
    message: `${player.name} sale cedido a ${teamById(borrowerClubId).name}.`,
  };
}

// ============================================================================
// CICLO DE CESIONES DE UN CLUB
// ============================================================================

/** Resultado del ciclo de cesiones de un club. */
export interface LoanCycleResult {
  clubId: string;
  loans: LoanResult[];
}

/** El club propietario intenta colocar a sus cedibles. */
export function runClubLoanCycle(
  clubId: string,
  options: { date: string; deadlineDay?: boolean; maxLoans?: number },
): LoanCycleResult {
  // El club del usuario nunca participa en ciclos automáticos de IA.
  if (clubId === getUserClubId()) return { clubId, loans: [] };
  const cacheKey = options.date;
  const maxLoans = options.maxLoans ?? 2;
  const result: LoanCycleResult = { clubId, loans: [] };

  const report = getSquadReport(clubId, cacheKey);
  if (report.size <= SQUAD_LIMITS.minSquadSize) return result;

  let closed = 0;
  for (const player of loanCandidates(clubId, cacheKey)) {
    if (closed >= maxLoans) break;
    updatePlayer(player.id, { loanListed: true });
    for (const destination of findLoanDestinations(
      player.id,
      cacheKey,
      MARKET_TIMING.maxNegotiationsPerClub,
    )) {
      const attempt = arrangeLoan(player.id, destination, {
        date: options.date,
        deadlineDay: options.deadlineDay,
      });
      result.loans.push(attempt);
      if (attempt.agreed) {
        closed += 1;
        break;
      }
    }
  }

  return result;
}

// ============================================================================
// FIN DE TEMPORADA
// ============================================================================

/** Cedido que vuelve a su club, o cuya cesión se convierte en traspaso firme. */
export interface LoanReturn {
  playerId: string;
  playerName: string;
  ownerClubId: string;
  /** Si la opción/obligación de compra se ejecutó, el traspaso resultante. */
  purchase: TransferRecord | null;
  message: string;
}

/**
 * Convierte una cesión con opción u obligación de compra en traspaso firme.
 * Devuelve null si el receptor no puede liquidar hoy el fijo y la parte de
 * ficha que aún no pagaba: la compra no se ejecuta y el jugador vuelve, en
 * vez de recortar el presupuesto del comprador a 0 mientras el propietario
 * cobra íntegro (con 1 M€ se pagaban 20 M€; auditoría 2026-12-29).
 */
function executeLoanPurchase(
  player: MarketPlayer,
  ownerClubId: string,
  borrowerClubId: string,
  loanRecord: TransferRecord,
  date: string,
): TransferRecord | null {
  const wageShare = clamp(loanRecord.clauses.wageShare, 0, 1);
  const fee = Math.max(0, Math.round(loanRecord.clauses.optionFee));
  const wage = player.contract.wage;
  const wageIncrement = Math.max(0, wage - wage * wageShare);
  if (!canSettleSigning(borrowerClubId, fee, wageIncrement)) return null;

  const priorContract = { ...player.contract };
  const agreedSellOnPercent = clamp(loanRecord.clauses.sellOnPercent ?? 0, 0, 0.5);
  reassignPlayerClub(player.id, borrowerClubId, teamById(borrowerClubId).league, {
    force: true,
  });
  updatePlayer(player.id, {
    loanClubId: null,
    loanOwnerClubId: null,
    loanEndDate: null,
    loanWageShare: null,
    loanListed: false,
    minutesShare: 0,
    contract: {
      yearsLeft: contractYearsForAge(player.age),
      wage,
      releaseClause: releaseClauseFor(
        Math.max(player.value, fee),
        player.ovr,
        teamById(borrowerClubId).league,
      ),
      signingBonus: Math.round(wage * CONTRACT_RULES.signingBonusShare),
      futureSalePercentage:
        agreedSellOnPercent > 0 ? agreedSellOnPercent * 100 : undefined,
      futureSaleBeneficiaryClubId: agreedSellOnPercent > 0 ? ownerClubId : null,
    },
  });

  // El receptor ya pagaba su parte del sueldo durante la cesión; sólo se le
  // añade la parte que aún cubría el dueño. El dueño se quita de encima el
  // resto de la ficha, que es lo único que le quedaba por cubrir.
  registerSigning(borrowerClubId, fee, wageIncrement);
  registerSale(ownerClubId, fee, wage * (1 - wageShare));

  const record: TransferRecord = {
    id: `tr-${loanRecord.type === "loan-option" ? "option" : "obligation"}-${player.id}-${date}`,
    date,
    playerId: player.id,
    playerName: player.name,
    fromClubId: ownerClubId,
    toClubId: borrowerClubId,
    fee,
    wage,
    type: "permanent",
    clauses: { ...emptyClauses(), sellOnPercent: agreedSellOnPercent },
  };
  // Si una venta anterior se reservó futura venta sobre este jugador, esta
  // compra también es una reventa y la liquida sobre el fijo pactado.
  const sellOnPayout = settleSellOnEntitlement(
    { ...player, contract: priorContract },
    ownerClubId,
    fee,
  );
  if (sellOnPayout) record.sellOnPayout = sellOnPayout;
  recordTransfer(record);
  return record;
}

/**
 * ¿Ejerce el receptor IA su opción de compra? Criterio deportivo y económico:
 * puede pagarla y el fijo no supera de largo el valor actual, o es una
 * promesa con recorrido a precio razonable, o ya rinde como titular suyo.
 * Si el receptor es el usuario no se gasta su presupuesto sin su elección:
 * la opción caduca y el jugador vuelve (ejercerla a mano exigiría una
 * pantalla nueva, fuera de esta corrección de dinero).
 */
function shouldExerciseLoanOption(
  player: MarketPlayer,
  borrowerClubId: string,
  loanRecord: TransferRecord,
  date: string,
): boolean {
  if (borrowerClubId === getUserClubId()) return false;
  const fee = Math.max(0, Math.round(loanRecord.clauses.optionFee));
  const wageShare = clamp(loanRecord.clauses.wageShare, 0, 1);
  if (!canSettleSigning(borrowerClubId, fee, player.contract.wage * (1 - wageShare))) {
    return false;
  }
  if (fee <= 0) return true;
  if (player.value >= fee * 0.9) return true;
  if (player.age <= 23 && player.potential >= player.ovr + 4 && player.value >= fee * 0.75) {
    return true;
  }
  const report = getSquadReport(borrowerClubId, date);
  return player.ovr >= report.startingRating - 1 && player.value >= fee * 0.8;
}

/** Devuelve un cedido a su propietario revirtiendo el reparto salarial. */
function returnLoanPlayer(
  player: MarketPlayer,
  ownerClubId: string,
  borrowerClubId: string,
  loanRecord: TransferRecord | undefined,
): void {
  const wageShare = clamp(loanRecord?.clauses.wageShare ?? loanWageShareOf(player), 0, 1);
  if (wageShare > 0) {
    registerSale(borrowerClubId, 0, player.contract.wage * wageShare);
    registerSigning(ownerClubId, 0, player.contract.wage * wageShare);
  }
  reassignPlayerClub(player.id, ownerClubId, teamById(ownerClubId).league, { force: true });
  updatePlayer(player.id, {
    loanClubId: null,
    loanOwnerClubId: null,
    loanEndDate: null,
    loanWageShare: null,
    loanListed: false,
    minutesShare: 0,
    ...(player.academyParentClubId ? { academyStatus: "academy" as const } : {}),
  });
}

/** Resuelve una cesión vencida: compra, o vuelta a su propietario. */
function resolveOneLoan(
  player: MarketPlayer,
  ownerClubId: string,
  borrowerClubId: string,
  loanRecord: TransferRecord | undefined,
  date: string,
): LoanReturn {
  if (loanRecord?.type === "loan-obligation" || loanRecord?.type === "loan-option") {
    const isObligation = loanRecord.type === "loan-obligation";
    if (isObligation || shouldExerciseLoanOption(player, borrowerClubId, loanRecord, date)) {
      const purchase = executeLoanPurchase(player, ownerClubId, borrowerClubId, loanRecord, date);
      if (purchase) {
        return {
          playerId: player.id,
          playerName: player.name,
          ownerClubId,
          purchase,
          message: isObligation
            ? `${teamById(borrowerClubId).name} ejecuta la obligación de compra de ${player.name}.`
            : `${teamById(borrowerClubId).name} ejerce la opción de compra de ${player.name}.`,
        };
      }
      returnLoanPlayer(player, ownerClubId, borrowerClubId, loanRecord);
      return {
        playerId: player.id,
        playerName: player.name,
        ownerClubId,
        purchase: null,
        message: `${teamById(borrowerClubId).name} no puede asumir la compra de ${player.name} y el jugador vuelve a ${teamById(ownerClubId).name}.`,
      };
    }
  }
  returnLoanPlayer(player, ownerClubId, borrowerClubId, loanRecord);
  return {
    playerId: player.id,
    playerName: player.name,
    ownerClubId,
    purchase: null,
    message:
      loanRecord?.type === "loan-option"
        ? `${teamById(borrowerClubId).name} no ejerce la opción de compra de ${player.name}, que vuelve a ${teamById(ownerClubId).name}.`
        : `${player.name} vuelve de su cesión a ${teamById(ownerClubId).name} (${date}).`,
  };
}

function loanRecordFor(
  playerId: string,
  ownerClubId: string,
  borrowerClubId: string,
): TransferRecord | undefined {
  return transfersForPlayer(playerId)
    .filter(
      (r) =>
        r.toClubId === borrowerClubId &&
        r.fromClubId === ownerClubId &&
        (r.type === "loan" || r.type === "loan-option" || r.type === "loan-obligation"),
    )
    .sort((a, b) => b.date.localeCompare(a.date))[0];
}

/**
 * Devuelve a todos los cedidos a su club de origen al acabar la temporada.
 * La obligación de compra se ejecuta antes de la vuelta y la opción la
 * ejerce el receptor IA si le compensa y puede pagarla: el jugador pasa en
 * firme por la cifra pactada al cerrar la cesión (antes la opción nunca se
 * ejecutaba aunque la valoración la contara como dinero).
 */
/**
 * Resuelve las cesiones cuya fecha contractual ya ha vencido.
 * Las cesiones creadas a partir de esta versión siempre tienen una fecha exacta.
 */
export function resolveLoansDue(
  date: string,
  options: { excludePlayerIds?: ReadonlySet<string> } = {},
): LoanReturn[] {
  const returns: LoanReturn[] = [];
  for (const player of getMarketIndex().byId.values()) {
    if (options.excludePlayerIds?.has(player.id) || player.retired) continue;
    if (!player.loanClubId || !player.clubId || !player.loanEndDate) continue;
    if (player.loanEndDate > date) continue;
    const borrowerClubId = player.loanClubId;
    const ownerClubId = player.loanOwnerClubId ?? null;
    if (!borrowerClubId || !ownerClubId) continue;
    returns.push(
      resolveOneLoan(
        player,
        ownerClubId,
        borrowerClubId,
        loanRecordFor(player.id, ownerClubId, borrowerClubId),
        date,
      ),
    );
  }
  return returns;
}

/**
 * Compatibilidad con partidas antiguas: cualquier cesión sin fecha exacta se
 * resuelve al detectar un cambio de temporada.
 */
export function resolveLoansEndOfSeason(
  date: string,
  options: { excludePlayerIds?: ReadonlySet<string> } = {},
): LoanReturn[] {
  const returns = resolveLoansDue(date, options);
  for (const player of getMarketIndex().byId.values()) {
    if (options.excludePlayerIds?.has(player.id) || player.retired) continue;
    if (!player.loanClubId || !player.clubId || player.loanEndDate) continue;
    const borrowerClubId = player.loanClubId;
    const ownerClubId = player.loanOwnerClubId ?? null;
    if (!borrowerClubId || !ownerClubId) continue;
    returns.push(
      resolveOneLoan(
        player,
        ownerClubId,
        borrowerClubId,
        loanRecordFor(player.id, ownerClubId, borrowerClubId),
        date,
      ),
    );
  }
  return returns;
}
