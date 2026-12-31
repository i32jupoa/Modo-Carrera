/**
 * Simulación diaria del mercado.
 *
 * Es el reloj del sistema: reparte la actividad de la IA por los días del
 * calendario en lugar de resolver la ventana de golpe.
 *
 *   - cada día actúa sólo un puñado de clubes (elegidos de forma determinista),
 *   - las renovaciones globales se revisan en enero y abril-junio; el resto de
 *     las acciones de mercado se reparte entre clubes activos,
 *   - el deadline day multiplica la actividad y hunde los precios,
 *   - y cada ventana tiene su propia intensidad: hay veranos locos y veranos
 *     tranquilos, y nunca gastan todos a la vez.
 *
 * Todo lo que ocurre se vuelca en `TransferHistory` y `RumorEngine`.
 */

import {
  BALANCE,
  ELITE_EXIT,
  MARKET_TIMING,
  MARKET_VARIATION,
  RELEASE_CLAUSE_RULES,
  WINTER_MARKET,
  SQUAD_LIMITS,
} from "./constants";
import {
  TRANSFER_WINDOWS,
  canPayReleaseClauseOn,
  isSummerTransferWindow,
  isWinterTransferWindow,
  parseDateOnly,
  daysIntoTransferWindow,
} from "../transferWindows";
import { getMarketIndex, getClubPlayers, getPlayer } from "./PlayerIndex";
import {
  attemptReleaseClause,
  isAiReleaseClauseTimingAllowed,
  releaseClauseAiQuotaReason,
  releaseClauseProbability,
  releaseClauseTargetQualityMultiplier,
  releaseClauseUserIncomingQuotaReason,
  claimUserReleaseClauseOpportunity,
  hasUserReleaseClauseTargetBeenTried,
  markUserReleaseClauseTargetTried,
} from "./ReleaseClauseEngine";
import { dropInterest, listAllBids, registerInterest } from "./BidWar";
import { getClubProfile } from "./ClubStrategy";
import { shoppingRamp } from "./MarketPacing";
import {
  getFinances,
  getUserClubId,
  maxSpend,
  needsToSell,
  refillForNewWindow,
} from "./BudgetManager";
import { expireStaleNegotiations, listNegotiations } from "./NegotiationEngine";
import {
  attemptEliteDeparture,
  clubWantsToActToday,
  forceSellSurplusPlayer,
  priorityNeeds,
  processPendingAgreements,
  runClubOpportunisticCycle,
  runClubTransferCycle,
  signBestFreeAgent,
  signBestMarketCandidate,
  signEmergencyMarketCandidate,
} from "./TransferEngine";
import { runClubContractCycle, advanceSeason } from "./ContractEngine";
import { getContractRenewalPhase, getContractRenewalPhaseKey } from "./RenewalPolicy";
import { runClubLoanCycle, resolveLoansDue, resolveLoansEndOfSeason } from "./LoanEngine";
import { recordTransfers } from "./TransferHistory";
import {
  isRelevantTransfer,
  rumorActiveBid,
  rumorBidWar,
  rumorConfirmedTransfer,
  rumorInterest,
  rumorRenewal,
  rumorTransferSaga,
  rumorWantsOut,
} from "./RumorEngine";
import {
  createStarSurprisePlans,
  executeStarSurprise,
  starRestlessness,
  type StarSurprisePlan,
} from "./StarSurprise";
import {
  setLockWindow,
  windowDeficit,
  recentCoreLossOvr,
  recentCoreSigningOvr,
  departuresFor,
  arrivalsFor,
  coreDeparturesFor,
} from "./MarketLocks";
import { clamp, seededUnit } from "./random";
import {
  runAcademyPreseasonPromotions,
  runAcademyWindowPromotions,
  runAcademyEmergencyPromotion,
} from "@/lib/academy/academyPromotionEngine";
import { reconcileAcademyLoans } from "@/lib/academy/academyLoanBridge";
import { POSITION_GROUPS } from "./types";
import { getLongTermInjuredPlayerIds } from "./MarketPlayerSignals";
import {
  isSeasonRolloverInProgress,
  trackMarketBackgroundTask,
} from "../season/seasonRolloverLock";
import type {
  MarketDayResult,
  MarketPlayer,
  MarketSimulationState,
  MarketWindow,
  TransferRecord,
} from "./types";

// ============================================================================
// CALENDARIO
// ============================================================================

/** Parte una fecha ISO (YYYY-MM-DD) en sus componentes numéricos. */
function parseDate(date: string): { year: number; month: number; day: number } {
  return {
    year: Number(date.slice(0, 4)),
    month: Number(date.slice(5, 7)),
    day: Number(date.slice(8, 10)),
  };
}

/**
 * Ventana de mercado abierta en una fecha.
 *
 * Usa `transferWindows.ts` como única fuente de verdad de las fechas (1 jul
 * — 1 sep en verano, 1 — 31 ene en invierno). Antes esta función tenía su
 * propia definición local (julio-agosto completos, sin el 1 de septiembre),
 * así que el motor de simulación cerraba el mercado un día antes de lo que
 * decía el resto del juego (banner, `isMarketOpenForIso`...).
 */
export function windowForDate(date: string): MarketWindow {
  const d = parseDateOnly(date);
  if (isSummerTransferWindow(d)) return "summer";
  if (isWinterTransferWindow(d)) return "winter";
  return "closed";
}

/** Último día natural (mes 1-indexado) del cierre de cada ventana. */
function windowLastDay(window: MarketWindow): { month: number; day: number } | null {
  if (window === "summer")
    return { month: TRANSFER_WINDOWS.summer.endMonth + 1, day: TRANSFER_WINDOWS.summer.endDay };
  if (window === "winter")
    return { month: TRANSFER_WINDOWS.winter.endMonth + 1, day: TRANSFER_WINDOWS.winter.endDay };
  return null;
}

/**
 * ¿Estamos en los últimos días de la ventana?
 *
 * Compara fechas reales (no sólo "mismo mes, día alto"): la ventana de
 * verano cierra el 1 de septiembre, así que sus últimos días de verdad caen
 * en agosto (mes distinto al del cierre) y una comparación de "mismo mes"
 * los habría dejado fuera del deadline day.
 */
export function isDeadlineDay(date: string): boolean {
  const window = windowForDate(date);
  const last = windowLastDay(window);
  if (!last) return false;
  const { year } = parseDate(date);
  const lastDate = new Date(year, last.month - 1, last.day).getTime();
  const current = parseDateOnly(date).getTime();
  const daysToClose = Math.round((lastDate - current) / 86_400_000);
  return daysToClose >= 0 && daysToClose < MARKET_TIMING.deadlineDays;
}

/**
 * Primer día de la ventana de mercado vigente o, si el mercado está cerrado,
 * de la última ventana que se cerró. La UI lo usa para mostrar el historial
 * completo de una ventana al filtrar por club.
 */
export function currentWindowStart(date: string): string {
  const { year, month } = parseDate(date);
  if (month >= 7) return `${year}-07-01`;
  if (month === 1) return `${year}-01-01`;
  // Febrero-junio: la última ventana fue el mercado de invierno de ese año.
  return `${year}-01-01`;
}

/** Temporada deportiva a la que pertenece la fecha (agosto→junio). */
export function seasonOf(date: string): number {
  const { year, month } = parseDate(date);
  return month >= 7 ? year : year - 1;
}

/** Identificador estable de la ventana actual, usado como semilla. */
function windowKey(date: string): string {
  return `${seasonOf(date)}:${windowForDate(date)}`;
}

/** Identificador de ventana de una fecha cualquiera (usado al restaurar). */
export function windowKeyForDate(date: string): string {
  return windowKey(date);
}

// ============================================================================
// ESTADO
// ============================================================================

/** Contadores de una ventana para un club. */
export interface ClubWindowState {
  signings: number;
  sales: number;
  loans: number;
  dormant: boolean;
  /**
   * Próximo día de ventana en el que la red de seguridad de fichajes puede
   * volver a intentarlo. Cada club arranca en un día distinto (repartido a
   * lo largo de las primeras semanas, no todos el mismo día) y, si falla,
   * lo reintenta pasados unos días en vez de esperar al deadline day. Así
   * la actividad "de repesca" se reparte en vez de amontonarse toda en una
   * única jornada gigante y luego no volver a tocarla hasta el final.
   */
  nextSigningAttempt: number;
  /** Igual que `nextSigningAttempt`, pero para la red de seguridad de ventas. */
  nextSalesAttempt: number;
}

interface SimulationInternals {
  state: MarketSimulationState;
  windowKey: string;
  clubs: Map<string, ClubWindowState>;
  lastSeasonRolled: number;
  /** Bombazos de estrella planificados para la ventana en curso. */
  starPlans: StarSurprisePlan[];
  starPlansWindowKey: string;
}

let internals: SimulationInternals | null = null;
/** Fases contractuales ya revisadas en esta instancia/carrera. */
let reviewedRenewalPhases = new Set<string>();

/** Intensidad de la ventana: hay mercados locos y mercados muertos. */
function intensityFor(date: string): number {
  const window = windowForDate(date);
  if (window === "closed") return 0;
  const roll = seededUnit(windowKey(date), "intensity");
  const base = BALANCE.minIntensity + roll * (BALANCE.maxIntensity - BALANCE.minIntensity);
  if (window === "winter") return base * BALANCE.winterFactor;
  if (window === "summer") return base * BALANCE.summerFactor;
  return base;
}

/** Mínimo de fichajes exigido a un club de la IA según la ventana. */
function minSigningsFor(window: MarketWindow, clubId?: string, date?: string): number {
  if (window !== "summer") return MARKET_TIMING.minSigningsPerWindow;
  if (!clubId || !date) return MARKET_TIMING.minSigningsPerWindowSummer;
  const profile = getClubProfile(clubId);
  const marketKey = windowKey(date);
  const roll = seededUnit(clubId, marketKey, "summer-target");
  let finance: ReturnType<typeof getFinances> | null = null;
  try {
    finance = getFinances(clubId);
  } catch (error) {
    // Un save antiguo puede no tener todavía finanzas materializadas.
    // El objetivo del mercado no debe abortar toda la sincronización diaria.
    console.warn(`[market] finance fallback for ${clubId}:`, error);
  }
  const elite =
    profile.reputation >= 0.82 && profile.financialPower >= 0.62 && profile.ambition >= 0.78;

  // Cada verano conserva una personalidad distinta. Las ventas grandes,
  // además, elevan de forma visible la intención de reinversión de un gigante.
  // Objetivo medio ~1,25 altas/club (antes ~2,0): con 848 clubes, forzar
  // dos fichajes a cada uno producía ~2.600 traspasos por verano y
  // plantillas en rotación permanente. Fase H lo sube solo ligeramente
  // desde ~1,2 como suelo de actividad a largo plazo, sin inflar la
  // ventana 1 ya calibrada. Los gigantes siguen pudiendo llegar a 5.
  // Con hueco real de plantilla el objetivo sube un punto de media
  // (~1,15 → ~1,5/club): a largo plazo el mundo se homogeneiza, las
  // necesidades escasean y el objetivo bajo apagaba el número de
  // permanentes. Con plantilla llena se mantiene la distribución antigua.
  const hasRoom = getClubPlayers(clubId).length < 30;
  let target = hasRoom
    ? roll < 0.15
      ? 0
      : roll < 0.55
        ? 1
        : roll < 0.87
          ? 2
          : roll < 0.97
            ? 3
            : MARKET_VARIATION.summerTargetMax
    : roll < 0.28
      ? 0
      : roll < 0.66
        ? 1
        : roll < 0.93
          ? 2
          : roll < 0.99
            ? 3
            : MARKET_VARIATION.summerTargetMax;

  if (elite) {
    if (finance && finance.earned >= finance.initialBudget * 0.5) target += 1;
    if (finance && finance.earned >= finance.initialBudget * 1.25) target += 1;
    if (finance && profile.aggression > 0.82 && finance.earned >= finance.initialBudget * 0.75)
      target += 1;
    target = Math.min(MARKET_VARIATION.summerTargetMax, target);
  } else {
    target = Math.min(3, target);
  }

  return target;
}

/**
 * Posiciones que han perdido un jugador importante en esta ventana y todavía
 * no han recibido una incorporación que las cubra. No cuenta el número total
 * de salidas: vender varios jugadores de banquillo no obliga a comprar uno
 * por uno; obliga a reforzar las zonas realmente debilitadas.
 */
function unreplacedCoreGroupsFor(clubId: string): number {
  return POSITION_GROUPS.filter((group) => {
    const lost = recentCoreLossOvr(clubId, group);
    const signed = recentCoreSigningOvr(clubId, group);
    return lost > 0 && signed <= 0;
  }).length;
}

/**
 * Mínimo de ventas exigido a un club de la IA según la ventana (0 fuera de
 * verano). Fase B (P1-8): antes 3 forzadas por club y verano (~2.500 en el
 * mundo) frente a un objetivo de fichajes de ~1,9. Ahora la base es 1 y
 * sube a 2 solo con plantilla larga o necesidad económica de vender.
 */
function minSalesFor(window: MarketWindow, clubId?: string): number {
  if (window !== "summer") return 0;
  if (!clubId) return MARKET_TIMING.minSalesPerWindowSummer;
  const squadSize = getClubPlayers(clubId).length;
  // Solo vende por obligación quien tiene plantilla larga o necesita caja:
  // forzar una venta a los 828 clubes cada verano era rotación artificial.
  // Fase H: umbrales algo más bajos (27/30) porque las plantillas se
  // llenaban de agentes libres y promociones hasta el tope de 34 y un
  // club lleno deja de fichar y de ceder: la venta mínima es el desagüe
  // que mantiene el circuito vivo en la segunda década.
  if (squadSize >= 31 || (squadSize >= 29 && needsToSell(clubId))) return 2;
  if (squadSize >= 28 || needsToSell(clubId)) return 1;
  return 0;
}

/**
 * Objetivo dinámico de altas de verano.
 *
 * El mínimo fijo es sólo el punto de partida: si un club pierde varios
 * jugadores, necesita transformar una parte razonable de esas salidas en
 * reposición. No se hace una sustitución 1:1 (las ventas de descartes no
 * obligan a comprar otro jugador), pero a partir de 2 salidas netas la
 * presión de plantilla aumenta de forma visible.
 */
function requiredSummerSignings(clubId: string, date: string): number {
  const base = minSigningsFor("summer", clubId, date);
  const netDepartures = Math.max(0, departuresFor(clubId) - arrivalsFor(clubId));
  const lostCoreGroups = unreplacedCoreGroupsFor(clubId);

  // Fase H: las salidas por fin de contrato en el cambio de temporada no
  // cuentan como "salidas de ventana", así que un club podía amanecer en
  // julio con 18 jugadores y seguir con objetivo de 1 fichaje. La
  // reposición se calcula también por tamaño de plantilla: por debajo de
  // 26 hay que reconstruir, no solo retocar. En la ventana 1 las
  // plantillas rondan 29 y esto no altera la calibración.
  const squadSize = getClubPlayers(clubId).length;
  // Segunda década: reposición hasta 27 con factor 1. Con 26x0,8 la
  // plantilla mediana caía a 20-21 en t15-t20 y el mundo se encogía
  // (24.779 -> 21.114 senior): cada club corto fichaba menos de lo que
  // perdía. En la ventana 1 las plantillas rondan 29 y no altera nada.
  const replenishment =
    squadSize < 27
      ? Math.min(MARKET_TIMING.maxSigningsPerWindow, Math.ceil((27 - squadSize) * 1.0))
      : 0;

  if (netDepartures <= 0 && lostCoreGroups <= 0) return Math.max(base, replenishment);

  // Las salidas netas añaden actividad al objetivo base, pero de forma
  // sublineal: vender seis jugadores no obliga a comprar seis, aunque sí
  // debería elevar mucho el número de altas respecto a un verano normal.
  const netReplacementBonus = netDepartures >= 2 ? Math.min(4, Math.ceil(netDepartures * 0.5)) : 0;
  const coreReplacementBonus = Math.min(2, Math.max(0, lostCoreGroups - 1));
  const replacementTarget = Math.max(
    base + netReplacementBonus + coreReplacementBonus,
    replenishment,
  );

  return Math.min(MARKET_TIMING.maxSigningsPerWindow, replacementTarget);
}

/**
 * Día de ventana en el que un club concreto empieza a poder usar la red de
 * seguridad (fichajes o ventas), repartido de forma determinista dentro de
 * `[minDay, maxDay]`. Cada club "cae" en un día distinto en vez de todos a
 * la vez: así la repesca no se amontona en una única jornada gigantesca.
 */
function staggeredSafetyNetDay(clubId: string, kind: "signing" | "sale", key: string): number {
  const roll = seededUnit(clubId, key, "safety-net-start", kind);
  const { minDay, maxDay } = MARKET_TIMING.safetyNetWindow;
  return minDay + Math.round(roll * (maxDay - minDay));
}

/** Ids de los clubes con plantilla indexada. */
function allClubIds(): string[] {
  return Array.from(getMarketIndex().byClub.keys());
}

/** Ordena candidatos con necesidad real y rota su orden de forma reproducible.
 * La puntuación se calcula y ordena una sola vez por comprador/día: así se
 * pueden probar varios objetivos sin volver a recorrer toda la muestra. */
function selectReleaseClauseCandidates(
  players: readonly MarketPlayer[],
  buyerClubId: string,
  date: string,
  seedKey: string,
): MarketPlayer[] {
  const buyerTransferRoom = maxSpend(buyerClubId);
  // Conteo por demarcación del comprador una sola vez por ronda: la
  // probabilidad de cada candidato lo necesita y recalcularlo por jugador
  // (muestra de ~1.400) era uno de los costes dominantes del día de mercado.
  const buyerGroupCounts = new Map<string, number>();
  for (const p of getClubPlayers(buyerClubId)) {
    buyerGroupCounts.set(p.group, (buyerGroupCounts.get(p.group) ?? 0) + 1);
  }
  const eligible = players
    .map((player) => {
      const clause = Math.max(0, Math.round(player.contract.releaseClause));
      // Un cedido no se clausula: el receptor no es el propietario y no puede
      // cobrar cláusula ni salario liberado de un jugador ajeno.
      if (player.loanClubId || player.loanOwnerClubId) return { player, priority: 0 };
      if (clause <= 0 || clause > buyerTransferRoom) return { player, priority: 0 };
      const probability = releaseClauseProbability(
        player,
        buyerClubId,
        date,
        buyerGroupCounts.get(player.group) ?? 0,
      );
      // La IA no debe quedarse sólo con suplentes baratos. La probabilidad
      // sigue pesando, pero OVR y valor elevan moderadamente la prioridad de
      // titulares y jugadores de primer nivel cuando el comprador puede pagarlos.
      const quality = releaseClauseTargetQualityMultiplier(player);
      const affordability = Math.pow(Math.max(0.05, Math.min(1, buyerTransferRoom / clause)), 0.12);
      return { player, priority: probability * quality * affordability };
    })
    .filter((entry) => entry.priority > 0)
    .sort((a, b) => b.priority - a.priority);
  if (eligible.length === 0) return [];
  // Una shortlist amplia da variedad de ligas y evita concentrarlo todo en
  // los mismos nombres de la clasificación de probabilidades.
  const shortlist = eligible.slice(0, Math.min(24, eligible.length));
  const start = Math.min(
    shortlist.length - 1,
    Math.floor(seededUnit(buyerClubId, date, seedKey) * shortlist.length),
  );
  return Array.from(
    { length: shortlist.length },
    (_, index) => shortlist[(start + index) % shortlist.length].player,
  );
}

/**
 * Una ronda aleatoria de interés por jugadores del club del usuario.
 * Se evalúa una sola vez por fecha: el primer día puede haber interés, pero
 * no está forzado. Cada ronda prueba varios compradores y candidatos para
 * evitar que el muestreo quede tan reducido que no genere ninguna operación.
 */
function resolveAiReleaseClauseAgainstUser(
  protectedClubId: string | null,
  date: string,
  result: MarketDayResult,
): void {
  // Clausulazos solo en verano: ni siquiera se abre la ronda contra el usuario.
  if (!protectedClubId || !canPayReleaseClauseOn(date)) return;
  if (!claimUserReleaseClauseOpportunity(date)) return;
  if (releaseClauseUserIncomingQuotaReason(date)) return;

  const windowType = windowForDate(date) === "winter" ? "winter" : "summer";
  const windowDay = daysIntoTransferWindow(date);
  if (windowDay < RELEASE_CLAUSE_RULES.userIncomingStartDay[windowType]) return;

  // Cada ventana tiene personalidad propia: algunas son tranquilas y otras
  // algo más movidas. La semilla mantiene el resultado estable al cargar.
  const windowActivity = seededUnit(
    protectedClubId,
    windowKey(date),
    "user-clause-window-activity",
  );
  const isQuietWindow =
    windowActivity < RELEASE_CLAUSE_RULES.userIncomingQuietWindowChance[windowType];
  // Una ventana tranquila reduce mucho las rondas, pero no las anula por
  // completo: así no se condena una partida a cero clausulazos por una única
  // semilla al abrir el mercado.
  const activityMultiplier = isQuietWindow
    ? RELEASE_CLAUSE_RULES.userIncomingQuietWindowMultiplier
    : windowActivity >= 0.84
      ? 1.4
      : windowActivity >= 0.66
        ? 1.15
        : 1;
  const dailyChance =
    RELEASE_CLAUSE_RULES.userIncomingDailyOpportunityChance[windowType] * activityMultiplier;
  if (seededUnit(protectedClubId, date, "user-clause-daily-opportunity") >= dailyChance) return;

  const userPlayers = getClubPlayers(protectedClubId);
  // No gastar una de las pocas plazas de muestreo en un comprador que no puede
  // pagar ninguna cláusula de la plantilla. Esto evita rondas vacías por azar
  // cuando los clubes activos de ese día son de presupuestos modestos.
  // Los compradores no tienen que estar en la rotación de fichajes de hoy:
  // esa lista sólo incluye una fracción de la liga y dejaba fuera a muchos
  // clubes grandes en la mayoría de fechas. Las cláusulas tienen una ronda
  // global propia, así que buscamos entre todos los clubes con presupuesto.
  const buyers = allClubIds().filter(
    (clubId) =>
      clubId !== protectedClubId &&
      getClubPlayers(clubId).length < SQUAD_LIMITS.maxSquadSize &&
      userPlayers.some(
        (player) =>
          !player.loanClubId &&
          !player.loanOwnerClubId &&
          player.contract.releaseClause > 0 &&
          player.contract.releaseClause <= maxSpend(clubId),
      ),
  );
  if (buyers.length === 0) return;
  const start = Math.floor(
    seededUnit(protectedClubId, date, "user-clause-buyer-start") * buyers.length,
  );
  const buyerAttempts = Math.min(
    RELEASE_CLAUSE_RULES.userIncomingBuyerAttemptsPerOpportunity[windowType],
    buyers.length,
  );
  for (let buyerOffset = 0; buyerOffset < buyerAttempts; buyerOffset += 1) {
    if (releaseClauseUserIncomingQuotaReason(date)) break;
    const buyerClubId = buyers[(start + buyerOffset) % buyers.length];
    const candidates = selectReleaseClauseCandidates(
      userPlayers,
      buyerClubId,
      date,
      `user-clause-target-${buyerOffset}`,
    ).filter((player) => !hasUserReleaseClauseTargetBeenTried(date, player.id, buyerClubId));
    const playerAttempts = Math.min(
      RELEASE_CLAUSE_RULES.userIncomingPlayerAttemptsPerBuyer[windowType],
      candidates.length,
    );

    for (let candidateIndex = 0; candidateIndex < playerAttempts; candidateIndex += 1) {
      const target = candidates[candidateIndex];
      if (!target) continue;
      const incoming = attemptReleaseClause({
        playerId: target.id,
        buyerClubId,
        date,
        allowFirstDay: true,
      });
      if (incoming.success && incoming.transfer) {
        markUserReleaseClauseTargetTried(date, target.id, buyerClubId);
        result.transfers.push(incoming.transfer);
        publishConfirmedTransferRumor(result, incoming.transfer, date);
        return;
      }
      // Un fallo de presupuesto, capacidad de plantilla o tirada de riesgo
      // pertenece al comprador y no debe vetar al jugador ante otros clubes.
      // Si el jugador rechaza el proyecto/contrato, o su situación lo impide,
      // sí queda fuera de nuevas tentativas durante esta ventana.
      const buyerSpecificFailure =
        incoming.reason === "El club no considera asumible el riesgo de pagar la cláusula." ||
        incoming.reason.startsWith("Presupuesto o límite salarial insuficiente") ||
        incoming.reason.startsWith("La plantilla compradora ha alcanzado") ||
        incoming.reason.startsWith("Este club ya alcanzó su límite");
      if (!buyerSpecificFailure) markUserReleaseClauseTargetTried(date, target.id, buyerClubId);
    }
  }
}

/** Oportunidad de clausulazo IA-IA. Los objetivos del club del usuario se
 * resuelven aparte, con una ronda global y mucho menos frecuente. */
function resolveAiReleaseClauseOpportunities(
  buyerClubId: string,
  protectedClubId: string | null,
  date: string,
  result: MarketDayResult,
): void {
  if (!protectedClubId || buyerClubId === protectedClubId || !isAiReleaseClauseTimingAllowed(date))
    return;
  // No todo club activo sale cada día a clausular: la ronda tiene su propia
  // tirada (más frecuente en clubes ricos/agresivos y cerca del cierre).
  // Antes cada club activo evaluaba 28-48 plantillas a diario y el cupo de
  // 280 clausulazos se agotaba siempre.
  const buyerProfile = getClubProfile(buyerClubId);
  const clauseRoundChance =
    0.1 + buyerProfile.financialPower * 0.16 + buyerProfile.aggression * 0.1;
  if (seededUnit(buyerClubId, date, "clause-round") >= clauseRoundChance) return;

  // Un comprador IA busca objetivos en varias plantillas IA. La muestra rota
  // por comprador y fecha para repartir los movimientos por toda la ventana.
  const sellers = allClubIds().filter(
    (sellerId) => sellerId !== buyerClubId && sellerId !== protectedClubId,
  );
  if (sellers.length === 0) return;
  if (releaseClauseAiQuotaReason(buyerClubId, date)) return;

  const windowType = date.slice(5, 7) === "01" ? "winter" : "summer";
  const sampleSize = Math.min(RELEASE_CLAUSE_RULES.aiSellerSampleSize, sellers.length);
  const start = Math.floor(
    seededUnit(buyerClubId, date, "ai-clause-seller-start") * sellers.length,
  );
  const sampledSellers = Array.from(
    { length: sampleSize },
    (_, index) => sellers[(start + index) % sellers.length],
  );
  const aiTargets = sampledSellers.flatMap((sellerId) => getClubPlayers(sellerId));
  const aiCandidates = selectReleaseClauseCandidates(
    aiTargets,
    buyerClubId,
    date,
    "ai-clause-target",
  );
  const maxAttempts = Math.min(
    RELEASE_CLAUSE_RULES.aiAttemptsPerClubDay[windowType],
    aiCandidates.length,
  );

  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    if (releaseClauseAiQuotaReason(buyerClubId, date)) break;
    const aiTarget = aiCandidates[attempt];
    if (!aiTarget) break;

    const interAi = attemptReleaseClause({ playerId: aiTarget.id, buyerClubId, date });
    if (interAi.success && interAi.transfer) {
      result.transfers.push(interAi.transfer);
      clubWindowState(buyerClubId).signings += 1;
      if (interAi.transfer.fromClubId) clubWindowState(interAi.transfer.fromClubId).sales += 1;
      publishConfirmedTransferRumor(result, interAi.transfer, date);
      // Una sola llegada de cláusula por comprador y día.
      break;
    }
  }
}

/**
 * Revisa contratos de todos los clubes IA dos veces por temporada: enero y
 * abril-junio. Se hace como una fase de simulación propia y no sólo para el
 * subconjunto de clubes que ese día actúan en el mercado; así un salto de
 * calendario no deja equipos sin evaluar. La clave de fase hace reproducibles
 * las decisiones si una partida se vuelve a cargar a mitad de ventana.
 */
function runScheduledContractReview(date: string, result: MarketDayResult): void {
  const phase = getContractRenewalPhase(date);
  if (!phase) return;
  const phaseKey = getContractRenewalPhaseKey(date, phase);
  if (reviewedRenewalPhases.has(phaseKey)) return;
  reviewedRenewalPhases.add(phaseKey);

  for (const clubId of allClubIds()) {
    if (clubId === getUserClubId()) continue;
    try {
      const contracts = runClubContractCycle(clubId, {
        date,
        phase,
        reviewList: false,
      });
      for (const renewal of contracts.renewals) {
        if (renewal.renewed) result.renewals += 1;
        const rumor = rumorRenewal(
          clubId,
          renewal.playerId,
          renewal.renewed,
          date,
          renewal.renewed ? undefined : renewal.message,
        );
        if (rumor) result.rumors.push(rumor);
      }
    } catch (error) {
      // El fallo de contratos de un club no debe detener el resto de la jornada.
      console.warn(`[market] contract review skipped for ${clubId} (${phaseKey}):`, error);
    }
  }
}

/** Prepara los contadores de una ventana nueva y recarga presupuestos. */
function openWindow(date: string): SimulationInternals {
  const key = windowKey(date);
  setLockWindow(key);
  const clubs = new Map<string, ClubWindowState>();
  for (const clubId of allClubIds()) {
    refillForNewWindow(clubId, windowForDate(date));
    clubs.set(clubId, {
      signings: 0,
      sales: 0,
      loans: 0,
      dormant: seededUnit(clubId, key, "dormant") < BALANCE.dormantClubChance,
      nextSigningAttempt: staggeredSafetyNetDay(clubId, "signing", key),
      nextSalesAttempt: staggeredSafetyNetDay(clubId, "sale", key),
    });
  }
  return {
    state: {
      lastSimulatedDate: date,
      window: windowForDate(date),
      windowDay: Math.max(1, daysIntoTransferWindow(date)),
      intensity: intensityFor(date),
      deadlineDay: isDeadlineDay(date),
    },
    windowKey: key,
    clubs,
    lastSeasonRolled: internals?.lastSeasonRolled ?? seasonOf(date),
    starPlans: [],
    starPlansWindowKey: "",
  };
}

/** Inicializa (o reinicia) la simulación para una fecha. */
export function initializeSimulation(date: string): MarketSimulationState {
  internals = openWindow(date);
  reviewedRenewalPhases = new Set<string>();
  return internals.state;
}

/**
 * Called by the successful rollover before releasing the market clock. The
 * rollover has already resolved year-end contracts, loans and academy intake;
 * this only advances the market cursor so the next clock tick cannot repeat
 * those actions or replay every day from the old campaign.
 */
export function markSeasonRolloverComplete(date: string): void {
  const season = seasonOf(date);
  const previousSeason = internals?.lastSeasonRolled ?? season;
  const key = windowKey(date);

  if (!internals || internals.windowKey !== key) {
    const next = openWindow(date);
    next.lastSeasonRolled = Math.max(previousSeason, season);
    internals = next;
  } else {
    internals.lastSeasonRolled = Math.max(internals.lastSeasonRolled, season);
    internals.state.window = windowForDate(date);
    internals.state.windowDay = 1;
    internals.state.intensity = intensityFor(date);
    internals.state.deadlineDay = isDeadlineDay(date);
  }

  internals.state.lastSimulatedDate = date;
  internals.lastSeasonRolled = Math.max(internals.lastSeasonRolled, season);
}

/** Bombazos de estrella planificados en la ventana en curso (diagnóstico/tests). */
export function starSurprisePlansSnapshot(): StarSurprisePlan[] {
  return (internals?.starPlans ?? []).map((plan) => ({ ...plan }));
}

/** Estado actual, o null si aún no se ha inicializado. */
export function getSimulationState(): MarketSimulationState | null {
  return internals?.state ?? null;
}

/** Limpia el estado de simulación. */
export function resetSimulation(): void {
  internals = null;
  reviewedRenewalPhases = new Set<string>();
}

/** Contadores de un club en la ventana en curso. */
export function clubWindowState(clubId: string): ClubWindowState {
  const existing = internals?.clubs.get(clubId);
  if (existing) return existing;
  const fresh: ClubWindowState = {
    signings: 0,
    sales: 0,
    loans: 0,
    dormant: false,
    nextSigningAttempt: internals
      ? staggeredSafetyNetDay(clubId, "signing", internals.windowKey)
      : 0,
    nextSalesAttempt: internals ? staggeredSafetyNetDay(clubId, "sale", internals.windowKey) : 0,
  };
  internals?.clubs.set(clubId, fresh);
  return fresh;
}

// ============================================================================
// SELECCIÓN DE CLUBES ACTIVOS
// ============================================================================

/** Porcentaje de clubes que se mueven hoy. */
function activeShare(state: MarketSimulationState): number {
  const base = state.deadlineDay
    ? MARKET_TIMING.deadlineActiveClubShare
    : MARKET_TIMING.dailyActiveClubShare;

  // Fuera de las ventanas de fichajes sólo se mantienen renovaciones puntuales.
  // Antes seguía entrando ~6% de los clubes cada día (por el `max(..., 0.2)`),
  // y cada club ejecutaba además una revisión completa de plantilla. Eso hacía
  // especialmente caros los pasos diarios de septiembre a junio aunque no
  // hubiese operaciones de mercado que resolver. Una rotación pequeña mantiene
  // el comportamiento vivo sin convertir el avance de fecha en un cuello de
  // botella.
  if (state.window === "closed") {
    return Math.min(0.02, base * 0.2);
  }

  return clamp(base * Math.max(state.intensity, 0.2), 0, 1);
}

/**
 * Clubes que actúan hoy: ni todos a la vez ni siempre los mismos.
 *
 * Los clubes "dormant" (ver `BALANCE.dormantClubChance`) NO se excluyen de
 * aquí: siguen entrando en la rotación diaria igual que cualquier otro, para
 * que sigan renovando contratos, cediendo jugadores y pudiendo vender a
 * quien les haga una oferta. Lo único que se les restringe es salir a
 * comprar por iniciativa propia (ver `runClubDay`), y solo fuera de
 * deadline day. Antes se les excluía de la actividad diaria por completo,
 * así que un ~18% de los clubes pasaba la ventana entera invisible.
 */
export function activeClubsForDate(date: string, state: MarketSimulationState): string[] {
  const share = activeShare(state);
  // A medida que avanza la ventana, los clubes que todavía no han movido nada
  // (ni entradas ni salidas) entran con más frecuencia en la rotación: en la
  // vida real todos los equipos acaban haciendo algún movimiento.
  const urgency = clamp((state.windowDay - 5) / 25, 0, 1);
  return allClubIds().filter((clubId) => {
    try {
      if (clubWantsToActToday(clubId, date, share)) return true;
      const window = clubWindowState(clubId);

      // Las redes de seguridad son obligaciones, no una lotería: si un club ya
      // alcanzó su día asignado y aún no cumple el mínimo de fichajes/ventas,
      // entra en la rotación aunque el sorteo diario no lo hubiese elegido.
      // Antes esta condición no existía y un club podía llegar al cierre de la
      // ventana sin pasar jamás por su red de seguridad.
      const longTermInjury =
        state.window === "winter" &&
        getLongTermInjuredPlayerIds(clubId, date, WINTER_MARKET.longTermInjuryDays).length > 0;
      const requiredSignings =
        state.window === "winter"
          ? longTermInjury || coreDeparturesFor(clubId) > 0
            ? 1
            : 0
          : requiredSummerSignings(clubId, date);
      if (
        window.signings < requiredSignings &&
        (state.deadlineDay || state.windowDay >= window.nextSigningAttempt)
      )
        return true;
      if (
        state.window === "summer" &&
        window.sales < minSalesFor(state.window, clubId) &&
        (state.deadlineDay || state.windowDay >= window.nextSalesAttempt)
      )
        return true;

      if (urgency <= 0) return false;
      if (window.signings + window.sales + window.loans > 0) return false;
      return seededUnit(clubId, date, "catch-up") < share + urgency * 0.5;
    } catch (error) {
      // Un dato de un club concreto no puede bloquear la selección diaria del
      // resto del mercado. Si el club está en un estado migrado, simplemente
      // se deja para el siguiente día.
      console.warn(`[market] active-club check skipped ${clubId}:`, error);
      return false;
    }
  });
}

// ============================================================================
// DÍA DE MERCADO
// ============================================================================

/**
 * Publica la noticia de un intento real de la IA.
 *
 * A diferencia del sistema anterior, un rumor no depende únicamente de que
 * la oferta quede en "waiting": también se cuenta el tanteo formal y el
 * acuerdo que termina en fichaje. Esto hace que haya muchos más rumores que
 * operaciones oficiales y que una parte importante de ellos termine en un
 * fichaje visible en el historial.
 */
function publishPursuitRumors(
  result: MarketDayResult,
  clubId: string,
  date: string,
  attempt: ReturnType<typeof runClubTransferCycle>["attempts"][number],
): void {
  if (attempt.outcome === "unavailable") return;

  // Un fichaje cerrado lleva siempre una huella previa: al menos el tanteo del
  // mismo día. Si la negociación venía viva de antes, además conserva todas
  // las actualizaciones de días anteriores.
  if (attempt.outcome === "signed" && attempt.record) {
    publishConfirmedTransferRumor(result, attempt.record, date);
    return;
  }

  const exploratory = rumorInterest(clubId, attempt.playerId, date, "exploratory");
  if (exploratory) result.rumors.push(exploratory);

  if (attempt.outcome === "waiting") {
    const advanced = rumorInterest(clubId, attempt.playerId, date, "advanced");
    if (advanced) result.rumors.push(advanced);
  }

  const bidWarRumor = rumorBidWar(attempt.playerId, date);
  if (bidWarRumor) result.rumors.push(bidWarRumor);
}

function publishLiveBidRumors(result: MarketDayResult, date: string): void {
  // Las pujas vivas son operaciones reales ya abiertas. Darles una
  // actualización diaria convierte la negociación de varios días en una
  // secuencia de rumores en lugar de una sola noticia al principio.
  for (const bid of listAllBids()) {
    const rumor = rumorActiveBid(bid.clubId, bid.playerId, date);
    if (rumor) result.rumors.push(rumor);
  }
}

/**
 * Publica la noticia de una operación cerrada, venga de la vía que venga
 * (ciclo normal, oportunista, red de seguridad, venta forzada, salida de
 * galáctico, cesión, cláusula, saga diferida u obligación de compra).
 *
 * Antes cada vía publicaba a su manera —o no publicaba: cesiones, ventas
 * forzadas y salidas de galáctico no generaban noticia— y la oficialidad
 * podía quedar bloqueada por el tope diario de rumores del club comprador,
 * así que los fichajes de un gigante con muchas pujas vivas (el Barça de la
 * partida de Álvaro) no aparecían en el feed. Ahora: toda operación cerrada
 * genera oficialidad prioritaria y toda operación relevante (≥15 M€,
 * OVR ≥80, clausulazo ≥10 M€ o cesión de promesa) garantiza además su saga.
 */
function publishConfirmedTransferRumor(
  result: MarketDayResult,
  record: TransferRecord,
  date: string,
): void {
  const player = getPlayer(record.playerId);
  const options = {
    fee: record.fee,
    type: record.type,
    isReleaseClause: record.isReleaseClause,
    playerName: record.playerName,
    ovr: player?.ovr,
    age: player?.age,
    potential: player?.potential,
  };
  if (isRelevantTransfer(options)) {
    const saga = rumorTransferSaga(
      record.toClubId,
      record.playerId,
      record.fromClubId,
      date,
      options,
    );
    if (saga) result.rumors.push(saga);
  }
  const confirmed = rumorConfirmedTransfer(
    record.toClubId,
    record.playerId,
    record.fromClubId,
    date,
    options,
  );
  if (confirmed) result.rumors.push(confirmed);
}

/** Acciones que puede tomar un club en su turno diario. */
function runClubDay(
  clubId: string,
  date: string,
  state: MarketSimulationState,
  result: MarketDayResult,
): void {
  // El club del usuario nunca actúa por su cuenta: ni ficha, ni cede, ni
  // renueva de forma automática. Todo lo suyo pasa por `UserNegotiation`,
  // así que en el feed sólo aparecerán operaciones que el usuario cierre.
  if (clubId === getUserClubId()) return;

  const window = clubWindowState(clubId);
  const profile = getClubProfile(clubId);

  // 1. La lista de transferibles se mantiene vinculada a las ventanas. Las
  // renovaciones se resuelven en una fase global (enero / abril-junio) y no
  // al azar según qué clubes hayan sido elegidos para operar hoy.
  if (state.window !== "closed" && seededUnit(clubId, date, "contracts-list") < 0.5) {
    runClubContractCycle(clubId, {
      date,
      renewalsEnabled: false,
      reviewList: true,
    });
  }

  if (state.window === "closed") {
    return;
  }

  // 2. Cesiones: colocar a quien no juega. La probabilidad diaria también
  // sigue la misma rampa que las compras (`shoppingRamp`): sin esto, las
  // cesiones no se veían afectadas por ningún suavizado y por sí solas
  // representaban más de la mitad del pico de operaciones del día 1 (todo
  // club con una promesa de cantera de sobra la cedía el primer día posible).
  if (
    window.loans < MARKET_TIMING.maxLoansPerWindow &&
    windowDeficit(clubId) < MARKET_TIMING.maxWindowDeficit &&
    seededUnit(clubId, date, "loans") < 0.45 * shoppingRamp(date)
  ) {
    const loanCycle = runClubLoanCycle(clubId, { date, deadlineDay: state.deadlineDay });
    for (const loan of loanCycle.loans) {
      if (!loan.agreed) continue;
      window.loans += 1;
      result.loans += 1;
      if (loan.record) {
        recordTransfers([loan.record]);
        result.transfers.push(loan.record);
        // Las cesiones también son noticia (antes no generaban rumor alguno).
        publishConfirmedTransferRumor(result, loan.record, date);
      }
    }
  }

  // 3. Fichajes: sólo si queda cupo, no está obligado a hacer caja primero,
  // y —si es un club "conservador" esta ventana— si es deadline day (fuera
  // de deadline day, un club dormant no sale a fichar por iniciativa propia,
  // pero sigue pudiendo vender si otro club le hace una oferta).
  // Un club con saldo negativo en la ventana (más salidas que llegadas) sale
  // a reponer sí o sí: ni la caja ni la pasividad de la temporada le frenan.
  const deficit = windowDeficit(clubId);
  const idleTooLong =
    state.window === "summer" && window.signings === 0 && window.sales === 0 && state.windowDay > 8;
  const requiredSigningsForWindow =
    state.window === "summer"
      ? requiredSummerSignings(clubId, date)
      : minSigningsFor(state.window, clubId, date);
  const belowMinimum = window.signings < requiredSigningsForWindow;
  // Una necesidad "crítica" (ver `SquadAnalyzer.computeUrgency`) puede venir
  // de dos sitios muy distintos: (a) haber perdido a un titular de nivel
  // hace poco (reposición reactiva de verdad, debe ir ya), o (b) la simple
  // forma de la plantilla al abrir la ventana (un hueco que ya existía antes
  // de que el mercado abriera). Confundir ambas fue el motivo real de que el
  // día 1 siguiera teniendo casi 500 operaciones pese a la rampa: el 70%+ de
  // los clubes arrancan la ventana con AL MENOS una demarcación "crítica"
  // por pura forma de plantilla (no por ninguna venta reciente), así que esa
  // rama bloqueaba la rampa para la inmensa mayoría del mercado. Sólo la
  // pérdida reciente de verdad (`recentCoreLossOvr`) debe saltarse la rampa;
  // un hueco que ya estaba ahí desde el minuto uno se cubre igual, pero
  // repartido en las mismas dos semanas que el resto de compras "por gusto".
  const topNeed = priorityNeeds(clubId, date, 1)[0];
  const hasLongTermInjury =
    state.window === "winter" &&
    getLongTermInjuredPlayerIds(clubId, date, WINTER_MARKET.longTermInjuryDays).length > 0;
  const injuryAlreadyCovered =
    hasLongTermInjury && !!topNeed && recentCoreSigningOvr(clubId, topNeed.group) > 0;
  const hasCriticalReactiveNeed =
    (!!topNeed && recentCoreLossOvr(clubId, topNeed.group) > 0) ||
    (hasLongTermInjury && !injuryAlreadyCovered);
  const winterOpportunityChance =
    WINTER_MARKET.normalSigningChance * (0.7 + profile.ambition * 0.3) +
    WINTER_MARKET.interestingSigningChance * profile.ambition;
  // No hay un máximo de fichajes de invierno por club: la actividad se
  // enfría de forma probabilística conforme ya se han hecho incorporaciones.
  // Esto conserva la posibilidad de una ventana excepcionalmente activa sin
  // convertir enero en una segunda ventana de verano ni cortar una necesidad
  // realmente importante.
  const winterActivityDampening = state.window === "winter" ? 1 / (1 + window.signings * 0.75) : 1;
  const winterOpportunityRoll =
    state.window === "winter" &&
    state.windowDay >= 5 &&
    seededUnit(clubId, date, "winter-opportunity") <
      winterOpportunityChance * winterActivityDampening;
  // En invierno las compras normales usan una probabilidad baja y además
  // decreciente después de cada incorporación. No hay un cupo rígido: un club
  // que necesite varios refuerzos puede seguir comprando, pero la probabilidad
  // de encadenar operaciones baja claramente para que enero no se convierta
  // en un segundo agosto. Las urgencias reales se saltan este freno.
  const rollsToShop = seededUnit(clubId, date, "shopping-roll") < shoppingRamp(date);
  const winterNeedOrOpportunity = hasCriticalReactiveNeed || winterOpportunityRoll;
  const canBuy =
    (state.window === "winter"
      ? winterNeedOrOpportunity
      : window.signings < MARKET_TIMING.maxSigningsPerWindow) &&
    (state.window === "winter"
      ? hasCriticalReactiveNeed || winterOpportunityRoll
      : hasCriticalReactiveNeed ||
        state.deadlineDay ||
        (rollsToShop &&
          (belowMinimum ||
            idleTooLong ||
            (!needsToSell(clubId) && !(window.dormant && !state.deadlineDay)))));
  if (canBuy) {
    // Reponer siempre pesa más que esperar: un club que ha vendido sale a
    // fichar a varios jugadores el mismo día, como en la vida real. En
    // verano, además, se multiplica: es la ventana donde de verdad se mueve
    // el mercado, y un club no puede pasarse el mes entero fichando de uno
    // en uno.
    //
    // El ritmo por operación diaria es deliberadamente bajo fuera de
    // deadline day: antes un único club activo podía cerrar hasta 5-6
    // fichajes en un solo día, así que en cuanto se abría la ventana
    // cientos de clubes con algún hueco cerraban TODAS sus necesidades de
    // golpe la misma jornada (los cientos de fichajes del día 1) y luego no
    // les quedaba nada por hacer el resto del mes. Limitando cuántas
    // operaciones puede cerrar un club por día (no cuántas necesita), cubrir
    // 2-3 huecos reales le lleva varios días activos en vez de una sola
    // jornada, y el mercado se mantiene vivo durante toda la ventana en vez
    // de agotarse el primer día.
    const burst = state.window === "summer" ? BALANCE.summerSigningBurst : 1;
    const baseSignings =
      state.window === "winter"
        ? 1
        : state.deadlineDay
          ? profile.aggression > 0.6
            ? 5
            : 3
          : hasCriticalReactiveNeed
            ? 2
            : belowMinimum
              ? 2
              : 1;
    const maxSignings =
      state.window === "winter"
        ? MARKET_TIMING.maxSigningsPerDayWinter
        : Math.max(1, Math.round(baseSignings * burst));
    const strategic =
      state.window === "summer" &&
      profile.reputation >= 0.82 &&
      profile.financialPower >= 0.62 &&
      profile.ambition >= 0.78;
    let cycle: ReturnType<typeof runClubTransferCycle>;
    try {
      cycle = runClubTransferCycle(clubId, {
        date,
        deadlineDay: state.deadlineDay,
        maxSignings,
        belowMinimum,
        strategic,
      });
    } catch (error) {
      // Una anomalía en la ruta estratégica de un club no puede detener el
      // mercado mundial entero. Se rebaja a la búsqueda normal para ese club.
      console.warn(`[market] strategic cycle fallback for ${clubId}:`, error);
      try {
        cycle = runClubTransferCycle(clubId, {
          date,
          deadlineDay: state.deadlineDay,
          maxSignings,
          belowMinimum,
          strategic: false,
        });
      } catch (fallbackError) {
        console.warn(`[market] club cycle skipped for ${clubId}:`, fallbackError);
        cycle = { clubId, transfers: [], attempts: [], shortlisted: 0 };
      }
    }
    result.offersMade += cycle.attempts.length;
    for (const attempt of cycle.attempts) {
      publishPursuitRumors(result, clubId, date, attempt);
    }
    if (cycle.transfers.length > 0) {
      window.signings += cycle.transfers.length;
      recordTransfers(cycle.transfers);
      result.transfers.push(...cycle.transfers);
      for (const transfer of cycle.transfers) {
        publishConfirmedTransferRumor(result, transfer, date);
        if (transfer.fromClubId) clubWindowState(transfer.fromClubId).sales += 1;
      }
    }

    // 3b. Refuerzos de rotación especulativos: pasadas las primeras semanas
    // de mercado, la mayoría de clubes ya han cubierto sus huecos urgentes
    // (`priorityNeeds` vacío) y dejan de fichar por iniciativa propia hasta
    // el deadline day — el verano se sentía vivo sólo hasta agosto y luego
    // muerto. En la vida real los clubes ambiciosos siguen mirando refuerzos
    // de rotación sin tener un agujero grave, así que aquí se prueba (con
    // baja probabilidad, escalada por ambición) un único fichaje sobre el
    // grupo más flojo de la plantilla aunque no sea urgente.
    if (
      state.window === "summer" &&
      !state.deadlineDay &&
      state.windowDay > 6 &&
      cycle.transfers.length === 0 &&
      window.signings < MARKET_TIMING.maxSigningsPerWindow &&
      // Antes esta comprobación usaba una probabilidad fija (0.05), así que
      // la actividad "de fondo" se notaba las primeras semanas y luego se
      // apagaba según avanzaba julio-agosto, aunque la ventana siguiera
      // abierta hasta el 1 de septiembre. Escalando la probabilidad con lo
      // avanzado que está el mercado, todo el verano (incluida la segunda
      // mitad, agosto) se mantiene vivo en vez de sentirse "muerto" entre el
      // primer estallido de fichajes y el deadline day.
      seededUnit(clubId, date, "opportunistic") <
        clamp(0.07 + (state.windowDay - 6) * 0.0025, 0.07, 0.18) * profile.ambition
    ) {
      const oppCycle = runClubOpportunisticCycle(clubId, { date, deadlineDay: false });
      result.offersMade += oppCycle.attempts.length;
      for (const attempt of oppCycle.attempts) {
        publishPursuitRumors(result, clubId, date, attempt);
      }
      if (oppCycle.transfers.length > 0) {
        window.signings += oppCycle.transfers.length;
        recordTransfers(oppCycle.transfers);
        result.transfers.push(...oppCycle.transfers);
        for (const transfer of oppCycle.transfers) {
          publishConfirmedTransferRumor(result, transfer, date);
          if (transfer.fromClubId) clubWindowState(transfer.fromClubId).sales += 1;
        }
      }
    }
  }

  // 3c. Salida de galáctico: sólo en verano y sólo en clubes de máxima
  // reputación, con una probabilidad diaria muy baja (ver `ELITE_EXIT`), un
  // titular de verdad puede hacer las maletas aunque el club no lo necesite.
  // Da variedad de temporada a temporada en vez de que los mismos nombres se
  // queden siempre fijos en los mismos clubes.
  if (
    state.window === "summer" &&
    !state.deadlineDay &&
    seededUnit(clubId, date, "elite-exit-roll") < ELITE_EXIT.dailyChance
  ) {
    const departure = attemptEliteDeparture(clubId, date);
    if (departure) {
      recordTransfers([departure]);
      result.transfers.push(departure);
      window.sales += 1;
      clubWindowState(departure.toClubId).signings += 1;
      publishConfirmedTransferRumor(result, departure, date);
    }
  }

  // 4. Red de seguridad de fichajes: si el club sigue sin cubrir su mínimo
  // para cuando le toca (cada club tiene su propio día de "repesca", para no
  // amontonar la actividad de todo el mundo en una sola jornada), cierra
  // incorporaciones entre los agentes libres. En la vida real ningún club
  // termina un mercado completamente parado, y desde luego no llega al
  // primer partido de liga sin haber movido una ficha. Si falla, no se
  // reintenta cada día (caro y casi siempre inútil) sino cada pocos días,
  // salvo en el deadline day, que siempre da un último empujón.
  const unreplacedCoreGroups = unreplacedCoreGroupsFor(clubId);
  // La obligación no es "igualar salidas con entradas". Un club puede vender
  // cinco jugadores y fichar tres si su plantilla lo permite. Lo que sí es
  // obligatorio es (1) hacer al menos dos incorporaciones en verano y (2)
  // reaccionar ante cada zona que haya perdido un jugador importante.
  const requiredSignings =
    state.window === "winter"
      ? unreplacedCoreGroups
      : Math.max(requiredSummerSignings(clubId, date), unreplacedCoreGroups);
  if (
    window.signings < requiredSignings &&
    (state.deadlineDay || state.windowDay >= window.nextSigningAttempt)
  ) {
    while (window.signings < requiredSignings) {
      // Primero se busca un fichaje de mercado real (jugador con contrato).
      // El agente libre queda como último recurso. Esto evita escenarios
      // absurdos como el Real Madrid vendiendo tres jugadores y terminando el
      // verano sin una sola incorporación propia.
      const mustReplaceDepartures = unreplacedCoreGroupsFor(clubId) > 0;
      const record =
        signBestMarketCandidate(clubId, date, state.deadlineDay) ??
        signEmergencyMarketCandidate(clubId, date, mustReplaceDepartures) ??
        signBestFreeAgent(clubId, date, state.deadlineDay || mustReplaceDepartures);
      if (!record) {
        window.nextSigningAttempt = state.windowDay + MARKET_TIMING.safetyNetRetryGapDays;
        break;
      }
      window.signings += 1;
      recordTransfers([record]);
      result.transfers.push(record);
      publishConfirmedTransferRumor(result, record, date);
    }
  }

  // 5. Red de seguridad de ventas (sólo verano): un club que no ha soltado a
  // nadie en toda la ventana no es realista — todo equipo hace sitio en la
  // plantilla durante el verano. Se fuerza a un rival con hueco y
  // presupuesto a quedarse con el transferible más prescindible. Mismo
  // reparto por días y el mismo reintento periódico que en la red de
  // fichajes.
  const requiredSales = minSalesFor(state.window, clubId);
  if (
    window.sales < requiredSales &&
    (state.deadlineDay || state.windowDay >= window.nextSalesAttempt)
  ) {
    while (window.sales < requiredSales) {
      const record = forceSellSurplusPlayer(clubId, date);
      if (!record) {
        window.nextSalesAttempt = state.windowDay + MARKET_TIMING.safetyNetRetryGapDays;
        break;
      }
      window.sales += 1;
      recordTransfers([record]);
      result.transfers.push(record);
      if (record.toClubId) clubWindowState(record.toClubId).signings += 1;
      publishConfirmedTransferRumor(result, record, date);
    }
  }
}

/**
 * Bombazos de estrella de la ventana (ver `StarSurprise`): al abrir el
 * mercado se planifican 0-2 oportunidades; la saga sale en rumores días
 * antes (quiere salir + negociación/cláusula en ciernes + puja viva diaria)
 * y el cierre se ejecuta en su fecha con noticia de oficialidad/clausulazo.
 */
function runStarSurpriseTick(date: string, result: MarketDayResult): void {
  if (!internals) return;
  const window = windowForDate(date);
  if (window === "closed") return;
  const key = windowKey(date);
  if (internals.starPlansWindowKey !== key) {
    internals.starPlans = createStarSurprisePlans(date, window, key);
    internals.starPlansWindowKey = key;
  }
  const windowEnd = window === "winter" ? `${date.slice(0, 4)}-01-31` : `${date.slice(0, 4)}-09-01`;

  for (const plan of internals.starPlans) {
    if (plan.done) continue;
    const player = getPlayer(plan.playerId);
    if (!player || player.clubId !== plan.sellerClubId) {
      // La estrella ya se movió por otra vía (o renovó y salió del plan):
      // la saga se cae y se retira la puja registrada.
      plan.done = true;
      dropInterest(plan.playerId, plan.buyerClubId);
      continue;
    }

    if (!plan.sagaPublished && date >= plan.sagaDate) {
      if (starRestlessness(player, date) >= 0.45) {
        const wantsOut = rumorWantsOut(plan.playerId, date);
        if (wantsOut) result.rumors.push(wantsOut);
      }
      const saga = rumorTransferSaga(plan.buyerClubId, plan.playerId, plan.sellerClubId, date, {
        fee: plan.feeEstimate,
        type: "permanent",
        // Rumor de clausulazo solo en verano; un plan viejo en invierno
        // se anuncia como negociación normal.
        isReleaseClause: plan.route === "clause" && canPayReleaseClauseOn(date),
        playerName: player.name,
        ovr: player.ovr,
        age: player.age,
        potential: player.potential,
      });
      if (saga) result.rumors.push(saga);
      // Puja viva: actualizaciones diarias de la saga en el feed y presión
      // real sobre el precio si otro club entra en la carrera.
      registerInterest({
        clubId: plan.buyerClubId,
        playerId: plan.playerId,
        amount: plan.feeEstimate,
        wageOffer: Math.round(player.contract.wage * 1.3),
        date,
      });
      plan.sagaPublished = true;
    }

    if (date >= plan.executionDate) {
      plan.attempts += 1;
      const outcome = executeStarSurprise(plan, date, key);
      if (outcome) {
        if (!outcome.alreadyRecorded) recordTransfers([outcome.record]);
        result.transfers.push(outcome.record);
        clubWindowState(outcome.record.toClubId).signings += 1;
        if (outcome.record.fromClubId) clubWindowState(outcome.record.fromClubId).sales += 1;
        publishConfirmedTransferRumor(result, outcome.record, date);
        plan.done = true;
      } else if (plan.attempts >= 6 || date >= windowEnd) {
        // Saga caída: nadie pudo pagar o la estrella se quedó.
        plan.done = true;
        dropInterest(plan.playerId, plan.buyerClubId);
      }
    }
  }
}

/** Simula un único día de mercado. */
export function simulateDay(date: string): MarketDayResult {
  // The rollover mutates the same player/loan/academy stores. Never run a
  // market tick concurrently with that transaction, even if a caller bypasses
  // the React clock subscription.
  if (isSeasonRolloverInProgress()) {
    return {
      date,
      transfers: [],
      rumors: [],
      offersMade: 0,
      negotiationsOpen: 0,
      renewals: 0,
      loans: 0,
    };
  }
  if (!internals) initializeSimulation(date);
  let sim = internals!;

  // Cambio de temporada: contratos que caducan y cedidos que vuelven (las
  // cesiones con obligación de compra se convierten en traspaso firme aquí).
  const season = seasonOf(date);
  let seasonLoanReturns: ReturnType<typeof resolveLoansEndOfSeason> = [];
  if (season > sim.lastSeasonRolled) {
    advanceSeason(date);
    seasonLoanReturns = resolveLoansEndOfSeason(date);
    sim.lastSeasonRolled = season;
    try {
      const academy = runAcademyPreseasonPromotions(date);
      if (academy.promoted.length) {
        console.info(`[academy] ${academy.promoted.length} promociones de pretemporada`);
      }
    } catch (error) {
      console.warn("[academy] fallo en promociones de pretemporada:", error);
    }
  } else {
    seasonLoanReturns = resolveLoansDue(date);
  }
  void trackMarketBackgroundTask(reconcileAcademyLoans(date)).catch((error) => {
    console.warn(
      "[academy] fallo al reconciliar cesiones durante la simulación de mercado:",
      error,
    );
  });

  // Cambio de ventana: presupuestos nuevos e intensidad nueva.
  const key = windowKey(date);
  if (key !== sim.windowKey) {
    const previousWindow = sim.windowKey.split(":").pop();
    const currentWindow = windowForDate(date);
    if (
      currentWindow === "closed" &&
      (previousWindow === "summer" || previousWindow === "winter")
    ) {
      try {
        const academy = runAcademyWindowPromotions(date);
        if (academy.promoted.length) {
          console.info(
            `[academy] ${academy.promoted.length} promociones por necesidades de plantilla`,
          );
        }
      } catch (error) {
        console.warn("[academy] fallo en promociones de cierre de mercado:", error);
      }
    }
    const rolled = openWindow(date);
    rolled.lastSeasonRolled = sim.lastSeasonRolled;
    internals = rolled;
    sim = rolled;
  } else if (date !== sim.state.lastSimulatedDate) {
    // Día de ventana por calendario, no por llamada: si el reloj salta
    // varios días de golpe (salto de calendario o protocolo disperso de
    // medición), la urgencia, la rampa de gasto y la red de seguridad de
    // libres deben situarse en el día real de la ventana. Sumando 1 por
    // llamada, un salto de julio a septiembre dejaba el mercado en el
    // «día 2» y la red de seguridad (día 14-60) no disparaba nunca.
    const calendarDay = daysIntoTransferWindow(date);
    sim.state.windowDay = calendarDay > 0 ? calendarDay : sim.state.windowDay + 1;
  }

  const state = sim.state;
  state.lastSimulatedDate = date;
  state.window = windowForDate(date);
  state.deadlineDay = isDeadlineDay(date);

  const result: MarketDayResult = {
    date,
    transfers: [],
    rumors: [],
    offersMade: 0,
    negotiationsOpen: 0,
    renewals: 0,
    loans: 0,
  };

  // Las obligaciones de compra ejecutadas hoy son traspasos como cualquier
  // otro: que aparezcan en el resumen del día es lo que antes faltaba.
  for (const loanReturn of seasonLoanReturns) {
    if (loanReturn.purchase) {
      result.transfers.push(loanReturn.purchase);
      publishConfirmedTransferRumor(result, loanReturn.purchase, date);
    }
  }

  // Las negociaciones paradas caducan antes de que nadie abra otras nuevas.
  expireStaleNegotiations(date);

  // Sagas: acuerdos grandes pactados días atrás que hoy se anuncian. Se
  // cierran antes de la actividad del día para que el vendedor pueda salir
  // a buscar sustituto esa misma jornada (cadena de fichajes).
  if (state.window !== "closed") {
    for (const record of processPendingAgreements(date)) {
      recordTransfers([record]);
      result.transfers.push(record);
      clubWindowState(record.toClubId).signings += 1;
      if (record.fromClubId) clubWindowState(record.fromClubId).sales += 1;
      publishConfirmedTransferRumor(result, record, date);
    }
  }

  // Bombazos de estrella: saga en rumores y cierre en su fecha, antes de la
  // actividad normal para que el vendedor pueda buscar sustituto hoy mismo.
  runStarSurpriseTick(date, result);

  // Primero contamos las negociaciones heredadas de días anteriores.
  publishLiveBidRumors(result, date);

  // Las renovaciones no dependen del muestreo diario de clubes activos.
  runScheduledContractReview(date, result);

  const activeClubIds = activeClubsForDate(date, state);
  const protectedClub = getUserClubId();
  // El interés de otros clubes por tu plantilla se decide una sola vez al día,
  // no dentro del bucle de cada comprador activo.
  resolveAiReleaseClauseAgainstUser(protectedClub, date, result);

  for (const clubId of activeClubIds) {
    try {
      const clubSize = getClubPlayers(clubId).length;
      if (clubSize < SQUAD_LIMITS.minSquadSize) {
        const emergency = runAcademyEmergencyPromotion(clubId, date);
        if (emergency.promoted.length) {
          console.info(
            `[academy] ${emergency.promoted.length} promoción de emergencia para ${clubId}`,
          );
        }
      }
      // Los clausulazos IA-IA siguen su propia actividad y cupos globales.
      resolveAiReleaseClauseOpportunities(clubId, protectedClub, date, result);
      runClubDay(clubId, date, state, result);
    } catch (error) {
      // Robustez de simulación: un club corrupto/migrado nunca puede dejar
      // sin mercado a los otros 117 equipos de la partida.
      console.warn(`[market] skipped club ${clubId} on ${date}:`, error);
    }
  }

  // Incluye también las pujas abiertas hoy, que no existían en el primer pase.
  publishLiveBidRumors(result, date);

  result.negotiationsOpen = listNegotiations().length;
  return result;
}

/**
 * Tope duro de seguridad para `simulateUntil`. No es un límite de uso normal
 * (un salto de calendario real —incluso una temporada entera saltada de
 * golpe— se queda muy por debajo), sino la última defensa contra un bucle
 * gigantesco si `date` viniera corrupta o de una partida muy antigua. Antes
 * el tope estaba en 40 días y se aplicaba en silencio: cualquier salto mayor
 * (cargar una partida bastante parada, o un salto de calendario grande)
 * simplemente "olvidaba" simular los días intermedios —sin fichajes, sin
 * rumores, sin red de seguridad para esos días— y nadie se enteraba.
 */
const HARD_SIMULATION_DAY_CAP = 2000;

/**
 * Avanza la simulación hasta la fecha indicada, día a día.
 * Si el juego salta varios días, todos se simulan en orden. Si el salto
 * supera `maxDays` (sólo debería ocurrir con datos corruptos o partidas muy
 * antiguas), se avisa por consola en vez de recortar el rango en silencio.
 */
export function simulateUntil(date: string, maxDays = HARD_SIMULATION_DAY_CAP): MarketDayResult[] {
  if (isSeasonRolloverInProgress()) return [];
  const results: MarketDayResult[] = [];
  if (!internals) {
    results.push(simulateDay(date));
    return results;
  }

  const from = Date.parse(internals.state.lastSimulatedDate);
  const to = Date.parse(date);
  if (Number.isNaN(from) || Number.isNaN(to) || to <= from) {
    results.push(simulateDay(date));
    return results;
  }

  const requestedDays = Math.round((to - from) / 86_400_000);
  const days = Math.min(requestedDays, maxDays);
  if (days < requestedDays) {
    console.warn(
      `[market] simulateUntil: salto de ${requestedDays} días recortado a ${days} ` +
        `(desde ${internals.state.lastSimulatedDate} hasta ${date}). ` +
        `Puede faltar actividad de mercado en el tramo omitido.`,
    );
  }
  for (let index = 1; index <= days; index += 1) {
    const current = new Date(to - (days - index) * 86_400_000).toISOString().slice(0, 10);
    results.push(simulateDay(current));
  }
  return results;
}

/** Agrega varios días en un único resultado. */
export function mergeDayResults(results: readonly MarketDayResult[]): MarketDayResult {
  const last = results[results.length - 1];
  return {
    date: last?.date ?? "",
    transfers: results.flatMap((r) => r.transfers),
    rumors: results.flatMap((r) => r.rumors),
    offersMade: results.reduce((sum, r) => sum + r.offersMade, 0),
    negotiationsOpen: last?.negotiationsOpen ?? 0,
    renewals: results.reduce((sum, r) => sum + r.renewals, 0),
    loans: results.reduce((sum, r) => sum + r.loans, 0),
  };
}

// ============================================================================
// PERSISTENCIA
// ============================================================================

/** Instantánea serializable de la simulación. */
export interface SimulationSnapshot {
  state: MarketSimulationState;
  windowKey: string;
  lastSeasonRolled: number;
  clubs: Array<[string, ClubWindowState]>;
  /** Bombazos de estrella planificados (saves antiguos: ausente). */
  starPlans?: StarSurprisePlan[];
  starPlansWindowKey?: string;
}

/** Instantánea de la simulación, o null si no está inicializada. */
export function snapshotSimulation(): SimulationSnapshot | null {
  if (!internals) return null;
  return {
    state: { ...internals.state },
    windowKey: internals.windowKey,
    lastSeasonRolled: internals.lastSeasonRolled,
    clubs: Array.from(internals.clubs.entries()).map(([id, s]) => [id, { ...s }]),
    starPlans: internals.starPlans.map((plan) => ({ ...plan })),
    starPlansWindowKey: internals.starPlansWindowKey,
  };
}

/** Restaura una instantánea previa de la simulación. */
export function restoreSimulation(snapshot: SimulationSnapshot): MarketSimulationState {
  setLockWindow(snapshot.windowKey);
  internals = {
    state: { ...snapshot.state },
    windowKey: snapshot.windowKey,
    lastSeasonRolled: snapshot.lastSeasonRolled,
    clubs: new Map(snapshot.clubs.map(([id, s]) => [id, { ...s }])),
    starPlans: (snapshot.starPlans ?? []).map((plan) => ({ ...plan })),
    starPlansWindowKey: snapshot.starPlansWindowKey ?? "",
  };
  return internals.state;
}
