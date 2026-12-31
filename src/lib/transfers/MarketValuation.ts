/**
 * Valoración de mercado: convierte el valor teórico de un jugador en
 * escalones de precio reales (mínimo, esperado, ideal, techo).
 *
 * El precio nunca es el valor de mercado: depende de la edad, el potencial,
 * el estatus de estrella, el tiempo de contrato restante y —sobre todo— de
 * cuántos clubes compiten por el jugador.
 */

import {
  PRICE_MULTIPLIERS,
  STAR_THRESHOLD,
  WORLD_CLASS_THRESHOLD,
  INSULTING_OFFER_RATIO,
  SQUAD_LIMITS,
  KEY_PLAYER_MARKET,
} from "./constants";
import type { MarketValuation } from "./types";
import { getClubProfile } from "./ClubStrategy";
import { needsToSell } from "./BudgetManager";
import { getPlayer } from "./PlayerIndex";
import { isPlayerSettled, movedInSummerThisSeason } from "./MarketLocks";
import { getSquadReport } from "./SquadAnalyzer";
import { wantsOut } from "./PlayerDecision";
import { clamp, seededUnit } from "./random";
import { GLOBAL_MAX_VALUE_M } from "@/data/players";

export interface ValuationContext {
  playerId?: string;
  /** Valor de mercado base en euros. */
  marketValue: number;
  age: number;
  ovr: number;
  pot?: number;
  /** Clubes que compiten por el jugador (sin contar al comprador). */
  competition?: number;
  /** Años de contrato restantes. */
  contractYearsLeft?: number;
  /** El club lo considera intransferible. */
  keyPlayer?: boolean;
  /** El club lo ha puesto en la lista de transferibles. */
  transferListed?: boolean;
  /** El vendedor necesita hacer caja. */
  needsToSell?: boolean;
  /** Estamos en los últimos días de la ventana. */
  deadlineDay?: boolean;
  /** Demarcación: un portero élite es escaso y se paga como tal. */
  group?: string;
  /** Puntos de OVR por encima de la media del once de su club (franquicia). */
  franchiseGap?: number;
}

/**
 * Presión de negociación: en vez de encadenar multiplicadores (edad × contrato
 * × competencia × estrella × dureza del club...) —que en la práctica podían
 * multiplicarse entre sí hasta cuadruplicar el valor mostrado en la interfaz—
 * cada factor aporta una puntuación acotada a una "intensidad" de 0 a 1. Esa
 * intensidad decide en qué punto de una horquilla FIJA (anclada siempre al
 * valor de mercado que ve el usuario) cae cada escalón de precio. Así el
 * precio de negociación nunca se dispara muy por encima del valor mostrado en
 * el buscador, por muchos factores que se acumulen a la vez.
 */
function negotiationIntensity(
  ctx: ValuationContext,
  isStar: boolean,
  isWorldClass: boolean,
): number {
  let score = 0;

  // Proyección/edad: los jóvenes con recorrido tensan algo la negociación,
  // pero de forma mucho más suave que antes (el valor base ya incorpora una
  // buena parte de la prima de juventud).
  const upside = Math.max(0, (ctx.pot ?? ctx.ovr) - ctx.ovr);
  if (ctx.age <= SQUAD_LIMITS.youngAge) score += 0.12 + Math.min(upside, 12) * 0.01;
  else if (ctx.age <= 26) score += 0.05;

  // Contrato: cuanto más le queda, más fuerte negocia el vendedor.
  const yearsLeft = ctx.contractYearsLeft ?? 3;
  if (yearsLeft >= 4) score += 0.22;
  else if (yearsLeft >= 3) score += 0.1;

  // Competencia entre clubes: cada rival adicional presiona el precio al
  // alza, con rendimientos decrecientes.
  const rivals = Math.max(0, ctx.competition ?? 0);
  score += Math.min(rivals, 6) * 0.09;

  // Estatus del jugador.
  if (isStar) score += 0.28;
  else if (isWorldClass) score += 0.16;

  if (ctx.keyPlayer) score += 0.2;
  // Franquicia: el jugador que sostiene a su club no sale a precio de
  // rotación aunque su OVR absoluto no sea de superestrella mundial.
  if ((ctx.franchiseGap ?? 0) >= 3) score += 0.14;
  else if ((ctx.franchiseGap ?? 0) >= 2) score += 0.08;
  // Portero élite: hay muy pocos y todos los grandes los necesitan a la
  // vez; el mercado real los paga caros y rara vez se mueven.
  if (ctx.group === "GK" && ctx.ovr >= 84) score += 0.18;
  else if (ctx.group === "GK" && ctx.ovr >= 82) score += 0.1;

  return clamp(score, 0, 1);
}

/**
 * Calcula los escalones de precio de un jugador.
 *
 * Acepta tanto un objeto de contexto como la firma posicional histórica
 * `(marketValue, age, ovr, pot, isStar, competition)` usada por la UI.
 */
export function calculateMarketValuation(
  input: ValuationContext | number,
  age?: number,
  ovr?: number,
  pot?: number,
  _isStar?: boolean,
  competition?: number,
): MarketValuation {
  const ctx: ValuationContext =
    typeof input === "number"
      ? {
          marketValue: input,
          age: age ?? 26,
          ovr: ovr ?? 70,
          pot: pot ?? ovr ?? 70,
          competition: competition ?? 0,
        }
      : input;

  const marketValue = Math.max(50_000, Math.round(ctx.marketValue || 0));
  const playerOvr = ctx.ovr || 70;
  const rivals = Math.max(0, ctx.competition ?? 0);
  const yearsLeft = ctx.contractYearsLeft ?? 3;

  const isStar = playerOvr >= STAR_THRESHOLD;
  const isWorldClass = playerOvr >= WORLD_CLASS_THRESHOLD;

  const intensity = negotiationIntensity(ctx, isStar, isWorldClass);

  // Horquilla FIJA sobre el valor de mercado, deliberadamente estrecha: el
  // objetivo es que el precio de negociación nunca se aleje demasiado del
  // "Valor de mercado" que el usuario ve en el buscador. Ni en el escenario
  // más extremo (jugador estrella, varios clubes pujando, contrato largo)
  // el techo debe acercarse al doble del valor mostrado.
  // Recalibrada (mercado con alma): antes el precio de cierre caía a
  // 0,62-0,85x el valor mostrado por descuentos apilados y contraofertas
  // sin suelo. Ahora el mínimo ya parte cerca del valor y una estrella con
  // contrato largo y competencia se negocia claramente por encima.
  let minimumMult = 0.97 + intensity * 0.13; // 0.97x – 1.10x
  let expectedMult = 1.05 + intensity * 0.15; // 1.05x – 1.20x
  let idealMult = 1.15 + intensity * 0.2; // 1.15x – 1.35x
  let maximumMult = 1.25 + intensity * 0.35; // 1.25x – 1.60x

  // Descuentos que sí deben notarse: contrato a punto de expirar, jugador
  // transferible o club que necesita liquidez. Se aplican sobre la propia
  // horquilla (no sobre un factor compuesto aparte) para que el resultado
  // siga siendo predecible y nunca negativo.
  let discount = 1;
  if (yearsLeft <= 0) discount *= 0.3;
  else if (yearsLeft <= 1) discount *= PRICE_MULTIPLIERS.lastYearDiscount;
  else if (yearsLeft <= 2) discount *= 0.96;

  if (ctx.transferListed) discount *= 0.9;
  if (ctx.needsToSell) discount *= 0.94;
  if (ctx.deadlineDay && (ctx.needsToSell || ctx.transferListed)) {
    discount *= PRICE_MULTIPLIERS.deadlineDiscount;
  }
  discount = clamp(discount, yearsLeft <= 0 ? 0.22 : 0.45, 1);

  minimumMult *= discount;
  expectedMult *= discount;
  idealMult *= discount;
  maximumMult *= discount;

  const round = (n: number) => Math.max(50_000, Math.round(n / 50_000) * 50_000);
  // Techo absoluto en euros: ni el jugador más codiciado del juego puede
  // pedirse por encima del fichaje más caro de la historia real.
  const hardCeiling = GLOBAL_MAX_VALUE_M * 1_000_000;

  const minimumPrice = Math.min(round(marketValue * minimumMult), hardCeiling);
  const expectedPrice = Math.min(round(marketValue * expectedMult), hardCeiling);
  const idealPrice = Math.min(round(marketValue * idealMult), hardCeiling);
  const maximumPrice = Math.min(round(marketValue * maximumMult), hardCeiling);

  return {
    playerId: ctx.playerId ?? "",
    marketValue,
    minimumPrice,
    expectedPrice,
    idealPrice,
    maximumPrice,
    listPrice: ctx.transferListed ? minimumPrice : expectedPrice,
    isStar,
    competition: rivals,
  };
}

/** ¿La oferta es tan baja que ofende al club vendedor? */
export function isInsultingOffer(amount: number, valuation: MarketValuation): boolean {
  return amount < valuation.minimumPrice * INSULTING_OFFER_RATIO;
}

/** Clasifica una oferta respecto a los escalones de precio. */
export function rateOffer(
  amount: number,
  valuation: MarketValuation,
): "insulting" | "low" | "acceptable" | "good" | "excellent" {
  if (isInsultingOffer(amount, valuation)) return "insulting";
  if (amount < valuation.minimumPrice) return "low";
  if (amount < valuation.expectedPrice) return "acceptable";
  if (amount < valuation.idealPrice) return "good";
  return "excellent";
}

// ============================================================================
// VALORACIÓN CONECTADA AL ÍNDICE REAL
// ============================================================================

export interface PlayerValuationOptions {
  /** Clubes interesados además del comprador. */
  competition?: number;
  /** Club comprador: rival directo y liga rica pagan prima (ver abajo). */
  buyerClubId?: string;
  /** Últimos días de la ventana. */
  deadlineDay?: boolean;
  /** Clave de caché de informes de plantilla (normalmente la fecha). */
  cacheKey?: string;
}

/**
 * ¿Es un jugador clave para su club?
 * Lo es si está claramente por encima de la media del once o si es de los
 * mejores de su demarcación en una posición sin recambio.
 */
export function isKeyPlayer(playerId: string, cacheKey = "static"): boolean {
  const player = getPlayer(playerId);
  if (!player || !player.clubId) return false;
  if (player.transferListed) return false;
  const report = getSquadReport(player.clubId, cacheKey);
  const aboveSquad = player.ovr >= report.startingRating + 1;
  const scarce = report.countByGroup[player.group] <= 2;
  // Portero titular de nivel: aunque haya tres porteros en plantilla, el
  // número uno élite es pieza clave (antes el carrusel movía a 10 de los 19
  // porteros 84+ en un solo verano).
  const eliteGoalkeeper =
    player.group === "GK" && player.ovr >= 84 && player.ovr >= report.startingRating - 1;
  const establishedStar = player.ovr >= 86 && player.ovr >= report.startingRating - 1;
  return (
    aboveSquad ||
    eliteGoalkeeper ||
    establishedStar ||
    (scarce && player.ovr >= report.startingRating - 1)
  );
}

/**
 * Valoración completa de un jugador real del índice: usa su contrato, su
 * estatus en la plantilla, la dureza negociadora de su club y la situación
 * económica del vendedor. La cláusula de rescisión, si existe, marca el techo.
 */
export function valuePlayer(
  playerId: string,
  options: PlayerValuationOptions = {},
): MarketValuation {
  const player = getPlayer(playerId);
  if (!player) {
    return calculateMarketValuation({ playerId, marketValue: 0, age: 26, ovr: 70 });
  }

  const cacheKey = options.cacheKey ?? "static";
  const keyPlayer = isKeyPlayer(playerId, cacheKey);
  const sellerNeedsCash = player.clubId ? needsToSell(player.clubId) : false;
  const franchiseGap = player.clubId
    ? player.ovr - getSquadReport(player.clubId, cacheKey).startingRating
    : 0;

  const valuation = calculateMarketValuation({
    playerId: player.id,
    marketValue: player.value,
    age: player.age,
    ovr: player.ovr,
    pot: player.potential,
    competition: options.competition ?? 0,
    contractYearsLeft: player.contract.yearsLeft,
    keyPlayer,
    transferListed: player.transferListed,
    needsToSell: sellerNeedsCash,
    deadlineDay: options.deadlineDay,
    group: player.group,
    franchiseGap,
  });

  // Dureza negociadora del club vendedor: mueve el precio dentro de la
  // horquilla, no la multiplica sin límite. Se comprime mucho la desviación
  // respecto a 1 para que un club "duro" presione el precio al alza sin
  // que la interfaz muestre un salto brusco respecto al valor de mercado.
  const rawToughness = player.clubId ? getClubProfile(player.clubId).sellingToughness : 0.9;
  const toughness = clamp(1 + (clamp(rawToughness, 0.7, 1.6) - 1) * 0.25, 0.94, 1.12);

  // Prima según quién compra: a un rival directo se le cobra mucho más (o
  // no se le vende, ver disponibilidad), la Premier paga el impuesto
  // Premier y Arabia paga prima de destino exótico. Sin esto, Iñaki
  // Williams salía del Athletic a la Real Sociedad por 11,5 M€.
  let buyerPremium = 1;
  if (options.buyerClubId && player.clubId && options.buyerClubId !== player.clubId) {
    const buyer = getClubProfile(options.buyerClubId);
    const seller = getClubProfile(player.clubId);
    if (buyer.leagueId === seller.leagueId) {
      buyerPremium *= buyer.reputation >= 0.72 && seller.reputation >= 0.72 ? 1.25 : 1.1;
    } else if (buyer.leagueId === "premier") {
      buyerPremium *= 1.12;
    }
    if (buyer.leagueId === "roshnsaudileague") buyerPremium *= 1.18;
    else if (buyer.financialPower >= 0.88 && seller.reputation <= buyer.reputation - 0.15) {
      buyerPremium *= 1.06;
    }
    buyerPremium = clamp(buyerPremium, 1, 1.35);
  }
  // Sin dificultad de mercado configurable: usuario e IA pagan con la
  // misma valoración; solo mandan dureza del vendedor y prima del comprador.
  const hardCeiling = GLOBAL_MAX_VALUE_M * 1_000_000;
  const scale = (n: number) =>
    Math.min(
      Math.max(50_000, Math.round((n * toughness * buyerPremium) / 50_000) * 50_000),
      hardCeiling,
    );

  const scaled: MarketValuation = {
    ...valuation,
    minimumPrice: scale(valuation.minimumPrice),
    expectedPrice: scale(valuation.expectedPrice),
    idealPrice: scale(valuation.idealPrice),
    // Techo absoluto respecto al valor mostrado, más holgado en la élite:
    // un bombazo real (estrella joven, contrato largo, puja) sí puede
    // acercarse al doble del valor; un jugador de rotación, no.
    maximumPrice: Math.min(
      scale(valuation.maximumPrice),
      Math.round(
        player.value *
          (player.ovr >= 92 ? 2.1 : player.ovr >= 88 ? 1.85 : player.ovr >= 84 ? 1.6 : 1.45),
      ),
      hardCeiling,
    ),
    listPrice: scale(valuation.listPrice),
  };

  // La cláusula de rescisión siempre cierra el trato: marca el techo, pero
  // ya no comprime proporcionalmente todos los escalones (eso convertía una
  // cláusula baja en precio esperado también bajo). Cada escalón se recorta
  // como mucho a la cláusula.
  const clause = player.contract.releaseClause;
  if (clause > 0 && scaled.maximumPrice > clause) {
    scaled.minimumPrice = Math.min(scaled.minimumPrice, clause);
    scaled.expectedPrice = Math.min(scaled.expectedPrice, clause);
    scaled.idealPrice = Math.min(scaled.idealPrice, clause);
    scaled.listPrice = Math.min(scaled.listPrice, clause);
    scaled.maximumPrice = clause;
  }

  // Agente libre: sin traspaso.
  if (!player.clubId) {
    scaled.minimumPrice = 0;
    scaled.expectedPrice = 0;
    scaled.idealPrice = 0;
    scaled.maximumPrice = 0;
    scaled.listPrice = 0;
  }

  return scaled;
}

/** Precio de salida publicado para un jugador del índice. */
export function askingPrice(playerId: string, options: PlayerValuationOptions = {}): number {
  return valuePlayer(playerId, options).listPrice;
}

/** ¿Está el jugador disponible en el mercado a algún precio? */
/**
 * Contexto del comprador para la válvula de escape de jugadores clave: sólo
 * se usa para decidir si vale la pena intentar un bombazo (ver más abajo),
 * nunca para relajar el resto de comprobaciones de disponibilidad.
 */
export interface KeyPlayerBuyerContext {
  clubId: string;
  /** Techo de gasto real del comprador (ya con el ritmo de bombazos aplicado). */
  spendCeiling: number;
  /** El comprador tiene una necesidad crítica en la demarcación del jugador. */
  critical: boolean;
}

export function isAvailable(
  playerId: string,
  cacheKey = "static",
  buyerContext?: KeyPlayerBuyerContext,
): boolean {
  const player = getPlayer(playerId);
  if (!player || player.retired) return false;
  // Cedido: juega en el receptor pero pertenece a otro club; no está en el
  // mercado en firme hasta que la cesión se resuelva (vuelta/opción/obligación).
  if (player.loanClubId || player.loanOwnerClubId) return false;
  // Recién fichado en esta misma ventana: acaba de firmar contrato y no se
  // vuelve a mover hasta el siguiente mercado.
  if (isPlayerSettled(playerId)) return false;
  // Un jugador que ya cambió de club durante el verano no vuelve a salir en
  // firme en enero de la misma temporada: evita las cadenas irreales de
  // traspasos grandes del listado de invierno.
  if (movedInSummerThisSeason(playerId, cacheKey)) return false;
  if (!player.clubId) return true;
  if (player.transferListed) return true;
  if (player.contract.yearsLeft <= 1) return true;
  if (!isKeyPlayer(playerId, cacheKey)) return true;

  // Jugador clave con contrato largo: en principio intransferible, pero no
  // imposible. Dos escenarios reales lo destapan:
  //  1) El propio jugador quiere salir de verdad (ambición insatisfecha,
  //     poco protagonismo, ver `wantsOut`) — el club no puede retener a
  //     alguien que empuja activamente para irse.
  //  2) Un comprador con una necesidad crítica en esa posición puede pagar
  //     su cláusula de rescisión al contado y, alguna vez, se atreve a
  //     intentarlo — el bombazo puntual, no la costumbre.
  if (wantsOut(playerId, cacheKey)) return true;
  if (!buyerContext) return false;
  // Vía bombazo: un gigante con caja para pagar precio de estrella (no solo
  // la cláusula) puede tentar a un jugador clave alguna vez. La rareza la
  // marca la tirada diaria y el precio que luego exige la negociación; el
  // portero élite es todavía más intocable.
  const buyer = getClubProfile(buyerContext.clubId);
  const seller = getClubProfile(player.clubId);
  const directRival =
    buyer.leagueId === seller.leagueId && buyer.reputation >= 0.72 && seller.reputation >= 0.72;
  const canPayStarPrice = buyerContext.spendCeiling >= player.value * 1.2;
  const canPayClause =
    player.contract.releaseClause > 0 && buyerContext.spendCeiling >= player.contract.releaseClause;
  if (!canPayStarPrice && !canPayClause) return false;
  if (directRival && !canPayClause) return false;
  let chance = buyerContext.critical
    ? KEY_PLAYER_MARKET.approachChance
    : buyer.reputation >= 0.82 && buyer.financialPower >= 0.7
      ? 0.14
      : 0.05;
  if (player.group === "GK" && player.ovr >= 84) chance *= 0.35;
  if (directRival) chance *= 0.4;
  return seededUnit(buyerContext.clubId, playerId, cacheKey, "key-player-approach") < chance;
}
