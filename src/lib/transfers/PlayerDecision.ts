/**
 * Decisión del jugador.
 *
 * Un traspaso no se cierra sólo entre clubes: el jugador tiene la última
 * palabra. Aquí se calcula qué salario pide, cuánto le atrae el club de
 * destino (proyecto, minutos, país, liga), si quiere salir de su club actual y
 * si aceptaría una renovación.
 *
 * Todas las decisiones son deterministas: mismo jugador + mismo club + misma
 * semilla => misma respuesta.
 */

import { getClubProfile } from "./ClubStrategy";
import { CONTRACT_RULES, SQUAD_LIMITS, WAGE_RULES } from "./constants";
import { getPlayer } from "./PlayerIndex";
import { getSquadReport } from "./SquadAnalyzer";
import { clamp, lerp, normalize, seededPick, seededRange } from "./random";
import type { MarketPlayer, PlayerDecision, PlayerDecisionVerdict, SquadRole } from "./types";
import { hasMailboxWantsOut } from "@/lib/satisfaction";
import { getPlayerUsage } from "./MarketPlayerSignals";

// ============================================================================
// SALARIO PEDIDO
// ============================================================================

/**
 * Salario anual que el jugador exige para firmar por `toClubId`.
 *
 * Parte de su salario actual (nunca acepta bajar salvo que el club sea muy
 * superior) y aplica subida por cambio de club, codicia y estatus.
 */
export function wageDemand(playerId: string, toClubId: string | null): number {
  const player = getPlayer(playerId);
  if (!player) return WAGE_RULES.minimumWage;

  const current = Math.max(WAGE_RULES.minimumWage, player.contract.wage);
  const fair = Math.max(WAGE_RULES.minimumWage, Math.round(player.value * WAGE_RULES.valueToWage));
  // Libre: la ficha anclada al último contrato decae por temporada sin
  // club (0,85^n) y el suelo es el salario justo por valor vivo; sin esto
  // el veterano libre pedía ficha de estrella para siempre y nadie podía
  // absorberlo, engordando el pool temporada tras temporada.
  const base = player.clubId
    ? Math.max(current, fair)
    : Math.max(fair * 0.9, current * Math.pow(0.85, player.freeSeasons ?? 0));

  let raise = WAGE_RULES.moveRaise + player.personality.greed * 0.2;

  if (toClubId) {
    const target = getClubProfile(toClubId);
    const origin = player.clubId ? getClubProfile(player.clubId) : null;
    const stepUp = origin ? target.reputation - origin.reputation : 0;
    // Ir a un club mucho mejor rebaja las exigencias; bajar de nivel las sube.
    raise -= clamp(stepUp, -0.4, 0.4) * 0.3 * (1 - player.personality.greed);
    // Un club con poco poder económico no puede fichar a quien pide mucho:
    // el jugador lo sabe y no rebaja nada por ellos.
    raise += (1 - target.financialPower) * 0.05;
  }

  // Agente libre: sin prima de cambio y con rebaja por estar sin equipo
  // (fase H: pedir la ficha íntegra de su último contrato dejaba a los
  // libres veteranos fuera del margen salarial de casi todo el mundo).
  if (!player.clubId) raise = 0.85;

  return Math.max(WAGE_RULES.minimumWage, Math.round((base * raise) / 5_000) * 5_000);
}

// ============================================================================
// ATRACTIVO DEL DESTINO
// ============================================================================

/** Minutos esperados en el club de destino (0..1). */
export function expectedPlayingTime(
  player: MarketPlayer,
  toClubId: string,
  cacheKey: string,
): number {
  const report = getSquadReport(toClubId, cacheKey);
  if (report.size === 0) return 0.9;
  const gap = player.ovr - report.startingRating;
  const groupCount = report.countByGroup[player.group];
  const crowding = normalize(groupCount, 2, 7);
  return clamp(normalize(gap, -8, 4) * (1 - crowding * 0.35) + (gap > 0 ? 0.15 : 0), 0.02, 1);
}

/** Cuánto le atrae al jugador el proyecto del club de destino (0..1). */
export function clubAppeal(player: MarketPlayer, toClubId: string, cacheKey: string): number {
  const target = getClubProfile(toClubId);
  const origin = player.clubId ? getClubProfile(player.clubId) : null;
  const p = player.personality;

  const prestige = target.reputation;
  const minutes = expectedPlayingTime(player, toClubId, cacheKey);
  const sameCountry = target.country !== "" && target.country === nationOf(player);
  const sameLeague = origin ? origin.leagueId === target.leagueId : true;

  let appeal =
    prestige * (0.35 + p.ambition * 0.4) +
    minutes * (0.2 + p.playingTimeDesire * 0.45) +
    target.ambition * 0.12;

  // Cambiar de país o de liga sólo gusta a los aventureros.
  if (!sameLeague) appeal += (p.adventure - 0.5) * 0.22;
  if (sameCountry) appeal += 0.08;

  // Dar un paso atrás en reputación desmotiva.
  if (origin) appeal += clamp(target.reputation - origin.reputation, -0.5, 0.5) * 0.3;

  return clamp(appeal / 1.35, 0, 1);
}

function nationOf(player: MarketPlayer): string {
  return player.nation || "";
}

/** Rol mínimo que un jugador considera razonable para aceptar un destino. */
export function minimumSquadRole(playerId: string, toClubId: string, cacheKey: string): SquadRole {
  const player = getPlayer(playerId);
  if (!player) return "rotation";
  const playingTime = expectedPlayingTime(player, toClubId, cacheKey);
  if (player.age <= 21 && player.ovr < 78) return "prospect";
  if (player.ovr >= 88) return playingTime >= 0.62 ? "star" : "starter";
  if (player.ovr >= 82) return playingTime >= 0.68 ? "star" : "starter";
  if (player.ovr >= 76) return "rotation";
  return "secondary";
}

export function preferredContractYears(playerId: string): number {
  const player = getPlayer(playerId);
  if (!player) return 3;
  if (player.age <= 21) return 5;
  if (player.age <= 24) return 4;
  if (player.age <= 29) return 4;
  if (player.age <= 32) return 3;
  return 2;
}

const ROLE_RANK: Record<SquadRole, number> = {
  secondary: 0,
  prospect: 1,
  rotation: 2,
  starter: 3,
  star: 4,
};

export function roleRank(role: SquadRole): number {
  return ROLE_RANK[role];
}

// ============================================================================
// ¿QUIERE SALIR?
// ============================================================================

/**
 * Ganas de salir del club actual (0..1): pocos minutos, contrato acabando,
 * ambición no satisfecha o estar en la lista de transferibles.
 */
export function desireToLeave(playerId: string, cacheKey: string): number {
  const player = getPlayer(playerId);
  if (!player) return 0;
  if (!player.clubId) return 1;

  const p = player.personality;
  const report = getSquadReport(player.clubId, cacheKey);
  const profile = getClubProfile(player.clubId);

  const minutes = clamp(normalize(player.ovr - report.startingRating, -10, 3), 0, 1);
  let desire = (1 - minutes) * p.playingTimeDesire * 0.55;

  // Jugador muy por encima de su club: quiere un proyecto mayor.
  const overqualified = clamp(normalize(player.ovr - report.startingRating, 2, 10), 0, 1);
  desire += overqualified * p.ambition * (1 - profile.reputation) * 0.5;

  if (player.contract.yearsLeft <= 1) desire += 0.2;
  if (player.transferListed) desire += 0.35;
  if (player.age >= SQUAD_LIMITS.veteranAge && minutes < 0.4) desire += 0.15;

  desire -= p.loyalty * 0.3;
  desire += seededRange(-0.05, 0.05, player.id, "leave");

  return clamp(desire, 0, 1);
}

/** ¿Ha pedido públicamente salir del club? */
export function wantsOut(playerId: string, cacheKey: string): boolean {
  return hasMailboxWantsOut(playerId) || desireToLeave(playerId, cacheKey) >= 0.68;
}

// ============================================================================
// DECISIÓN SOBRE UNA OFERTA
// ============================================================================

export interface MoveDecisionInput {
  playerId: string;
  toClubId: string;
  /** Salario anual ofrecido en euros. */
  wageOffer: number;
  /** Clave de caché de informes (normalmente la fecha simulada). */
  cacheKey: string;
  /** Cesión en lugar de traspaso. */
  loan?: boolean;
  /** Últimos días de la ventana: el jugador es menos exigente. */
  deadlineDay?: boolean;
  /** Rol deportivo prometido por el club. */
  squadRole?: SquadRole;
}

function verdictFor(score: number, wageRatio: number): PlayerDecisionVerdict {
  if (wageRatio < 0.68) return "rejected-wage";
  if (score >= 0.53) return "accepted";
  if (score >= 0.43) return "negotiating";
  return "rejected-project";
}

/** Decide si el jugador acepta el traspaso y en qué condiciones. */
export function decideOnMove(input: MoveDecisionInput): PlayerDecision {
  const player = getPlayer(input.playerId);
  // En una cesión el jugador conserva su contrato: no exige subida, sólo que
  // se le respete la ficha que ya tiene.
  const required = input.loan
    ? Math.max(
        WAGE_RULES.minimumWage,
        getPlayer(input.playerId)?.contract.wage ?? WAGE_RULES.minimumWage,
      )
    : wageDemand(input.playerId, input.toClubId);

  if (!player) {
    return {
      playerId: input.playerId,
      verdict: "rejected-project",
      score: 0,
      appeal: 0,
      wageRequested: required,
      playingTime: 0,
      message: "Jugador no encontrado.",
    };
  }

  const appeal = clubAppeal(player, input.toClubId, input.cacheKey);
  const playingTime = expectedPlayingTime(player, input.toClubId, input.cacheKey);
  const wageRatio = required > 0 ? input.wageOffer / required : 1;
  const leave = desireToLeave(input.playerId, input.cacheKey);
  const p = player.personality;

  // El peso del dinero depende de la codicia; el del proyecto, de la ambición.
  const moneyScore = clamp(normalize(wageRatio, 0.75, 1.4), 0, 1);
  let score = appeal * (0.5 - p.greed * 0.15) + moneyScore * (0.28 + p.greed * 0.22) + leave * 0.22;

  // El jugador tiene expectativas mínimas de rol. Un jugador de élite no
  // acepta directamente un papel de suplente: primero lo contraoferta.
  if (input.squadRole) {
    const minimumRole = minimumSquadRole(input.playerId, input.toClubId, input.cacheKey);
    const gap = roleRank(minimumRole) - roleRank(input.squadRole);
    if (gap >= 3) score -= 0.28;
    else if (gap === 2) score -= 0.14;
    else if (gap === 1) score -= 0.06;
    else if (gap === 0) score += 0.08;
    else score += 0.04;
  }

  // La calidad del destino importa mucho más cuando hablamos de estrellas.
  // Un jugador de 85-90 OVR no suele aceptar un salto fuerte hacia abajo sólo
  // porque el club pueda pagar la operación. Sigue siendo posible si existe
  // una razón real (quiere salir, sueldo extraordinario, proyecto muy
  // ambicioso), pero pasa a ser una excepción.
  if (!input.loan) {
    const target = getClubProfile(input.toClubId);
    const origin = player.clubId ? getClubProfile(player.clubId) : null;
    const reputationGap = origin ? origin.reputation - target.reputation : 0;
    const eliteLevel = player.ovr >= 92 ? 3 : player.ovr >= 88 ? 2 : player.ovr >= 84 ? 1 : 0;

    if (eliteLevel > 0 && reputationGap > 0.12) {
      const sportingPenalty = eliteLevel === 3 ? 0.24 : eliteLevel === 2 ? 0.17 : 0.1;
      score -= sportingPenalty * clamp(reputationGap / 0.35, 0.3, 1);

      // Una oferta desproporcionada o una situación contractual difícil puede
      // torcer la decisión, pero no elimina por completo el factor deportivo.
      const exceptionalMove =
        leave >= 0.8 &&
        wageRatio >= (eliteLevel === 3 ? 1.3 : eliteLevel === 2 ? 1.24 : 1.18) &&
        target.financialPower >= (eliteLevel === 3 ? 0.78 : 0.62);
      if (!exceptionalMove && target.reputation < (eliteLevel === 3 ? 0.82 : 0.68)) {
        score -= sportingPenalty * 0.85;
      }
    }
  }

  if (input.loan) {
    // Una cesión no es dejar el club: lo que pesa son los minutos, y bajar de
    // nivel deportivo importa mucho menos.
    score += playingTime * (0.18 + p.playingTimeDesire * 0.22);
    score += (1 - appeal) * 0.12;
  }
  if (input.deadlineDay) score += 0.05;
  if (!input.loan) score -= p.loyalty * 0.12 * (player.clubId ? 1 : 0);
  score = clamp(score, 0, 1);

  const verdict = verdictFor(score, wageRatio);

  return {
    playerId: player.id,
    verdict,
    score: Math.round(score * 100) / 100,
    appeal: Math.round(appeal * 100) / 100,
    wageRequested: required,
    playingTime: Math.round(playingTime * 100) / 100,
    message: messageFor(verdict, player, wageRatio, appeal),
  };
}

function messageFor(
  verdict: PlayerDecisionVerdict,
  player: MarketPlayer,
  wageRatio: number,
  appeal: number,
): string {
  switch (verdict) {
    case "accepted":
      return (
        seededPick(
          [
            `${player.name} acepta las condiciones y quiere firmar.`,
            `${player.name} está satisfecho con la propuesta y da el sí.`,
            `${player.name} considera que el acuerdo es razonable y quiere cerrar el fichaje.`,
          ],
          player.id,
          "player-decision-accepted",
        ) ?? `${player.name} acepta las condiciones y quiere firmar.`
      );
    case "negotiating":
      return (
        seededPick(
          wageRatio < 1
            ? [
                `${player.name} está interesado, pero cree que todavía podemos ajustar un poco la ficha.`,
                `${player.name} ve el acuerdo bastante bien, aunque pide una pequeña mejora salarial.`,
                `${player.name} está cerca del sí y quiere que revisemos ligeramente la ficha.`,
              ]
            : [
                `${player.name} está interesado y quiere perfilar algunos detalles antes de decidir.`,
                `${player.name} considera atractivo el proyecto, pero prefiere negociar un último ajuste.`,
                `${player.name} está abierto al fichaje y quiere terminar de pulir las condiciones.`,
              ],
          player.id,
          "player-decision-negotiating",
        ) ?? `${player.name} está interesado y quiere seguir negociando.`
      );
    case "rejected-wage":
      return `${player.name} cree que la ficha ofrecida se queda demasiado lejos de sus expectativas.`;
    default:
      return appeal < 0.35
        ? (seededPick(
            [
              `${player.name} no termina de ver claro el proyecto deportivo.`,
              `${player.name} tiene dudas sobre el proyecto y prefiere no dar el paso todavía.`,
            ],
            player.id,
            "player-decision-project",
          ) ?? `${player.name} no termina de ver claro el proyecto deportivo.`)
        : (seededPick(
            [
              `${player.name} prefiere quedarse donde está por ahora.`,
              `${player.name} aún no está convencido de dejar su club actual.`,
            ],
            player.id,
            "player-decision-stay",
          ) ?? `${player.name} prefiere quedarse donde está por ahora.`);
  }
}

// ============================================================================
// RENOVACIONES
// ============================================================================

export interface RenewalDecision {
  playerId: string;
  accepted: boolean;
  /** Salario anual pedido para renovar. */
  wageRequested: number;
  /** Años que pide de contrato. */
  yearsRequested: number;
  message: string;
}

/** ¿Aceptaría el jugador renovar con su club actual? */
export function decideOnRenewal(
  playerId: string,
  cacheKey: string,
  offeredWage?: number,
  date?: string,
): RenewalDecision {
  const player = getPlayer(playerId);
  if (!player || !player.clubId) {
    return {
      playerId,
      accepted: false,
      wageRequested: WAGE_RULES.minimumWage,
      yearsRequested: 1,
      message: "El jugador no tiene club con el que renovar.",
    };
  }

  const fair = Math.max(WAGE_RULES.minimumWage, Math.round(player.value * WAGE_RULES.valueToWage));
  const requested = Math.round(
    Math.max(player.contract.wage * CONTRACT_RULES.renewalRaise, fair * 0.9) *
      (1 + player.personality.greed * 0.05),
  );
  const byAge = CONTRACT_RULES.yearsByAge.find((entry) => player.age <= entry.maxAge);
  const yearsRequested = clamp(
    byAge ? byAge.years : CONTRACT_RULES.minYears,
    CONTRACT_RULES.minYears,
    CONTRACT_RULES.maxYears,
  );

  if (player.age > CONTRACT_RULES.maxRenewalAge && player.ovr < 82) {
    return {
      playerId,
      accepted: false,
      wageRequested: requested,
      yearsRequested: 1,
      message: `${player.name} está en el tramo final de su carrera y no renovará.`,
    };
  }

  const clubProfile = getClubProfile(player.clubId);
  const squad = getSquadReport(player.clubId, cacheKey);
  const ambitionMismatch = Math.max(0, player.personality.ambition - clubProfile.ambition);
  const roleGap = clamp((squad.startingRating - player.ovr) / 12, 0, 1);

  // Los minutos se obtienen del registro real de apariciones de esta temporada.
  // En saves antiguos o en pretemporada todavía pueden no existir; en ese caso
  // sólo usamos `minutesShare` si contiene una señal persistida real y no
  // interpretamos el cero inicial como enfado.
  const usage = date ? getPlayerUsage(playerId, player.clubId, date) : null;
  const hasUsageSignal = Boolean((usage?.minutes ?? 0) > 0 || player.minutesShare > 0);
  const minutesShare = (usage?.minutes ?? 0) > 0 ? usage!.minutesShare : player.minutesShare;
  const starIgnored =
    hasUsageSignal && player.ovr >= squad.startingRating + 3 && minutesShare < 0.42;
  const lowMinutes = hasUsageSignal && minutesShare < 0.32;
  const wantsOutPublicly = hasMailboxWantsOut(playerId);

  // No renovamos únicamente por azar: una estrella que casi no juega puede
  // estar molesta, pedir un rol mayor o buscar un proyecto más ambicioso. La
  // lealtad reduce esos conflictos, pero no los anula si la situación es grave.
  const playingTimeFrustration = starIgnored
    ? 0.34
    : lowMinutes && player.personality.playingTimeDesire >= 0.6
      ? 0.2
      : 0;
  const projectFrustration = ambitionMismatch >= 0.28 ? (ambitionMismatch - 0.2) * 0.32 : 0;
  // Unas pocas situaciones graves impiden que el club "compre" la renovación
  // sólo con salario: estrella ignorada con alta necesidad de minutos, o jugador
  // muy ambicioso cuya lealtad ya no compensa la diferencia de proyecto.
  const severeRoleConflict =
    starIgnored &&
    player.personality.playingTimeDesire >= 0.72 &&
    player.personality.loyalty <= 0.55;
  const severeProjectConflict =
    ambitionMismatch >= 0.45 &&
    player.personality.ambition >= 0.72 &&
    player.personality.loyalty <= 0.34;
  const leave = clamp(
    desireToLeave(playerId, cacheKey) +
      ambitionMismatch * 0.18 +
      projectFrustration +
      roleGap * player.personality.playingTimeDesire * 0.12 +
      playingTimeFrustration +
      (wantsOutPublicly ? 0.28 : 0),
    0,
    1,
  );
  const wageRatio = offeredWage !== undefined ? offeredWage / requested : 1;
  const happiness = lerp(1 - leave, 1, player.personality.loyalty * 0.5);
  const accepted =
    wageRatio >= 0.95 && happiness >= 0.38 && !severeRoleConflict && !severeProjectConflict;

  let message = `${player.name} prefiere escuchar otras propuestas antes de renovar.`;
  if (!accepted) {
    if (wageRatio < 0.95) {
      message = `${player.name} rechaza la renovación porque pide una ficha superior a la oferta del club.`;
    } else if (starIgnored) {
      message = `${player.name} está molesto por tener pocos minutos pese a ser una de las estrellas de la plantilla y quiere un papel más importante.`;
    } else if (lowMinutes && player.personality.playingTimeDesire >= 0.6) {
      message = `${player.name} quiere más minutos de juego y no acepta renovar con su rol actual.`;
    } else if (wantsOutPublicly) {
      message = `${player.name} mantiene su intención de salir y no quiere comprometer su futuro con el club.`;
    } else if (ambitionMismatch >= 0.28) {
      message = `${player.name} considera que el proyecto deportivo del club no está a la altura de sus ambiciones.`;
    }
  } else {
    message = `${player.name} acepta la renovación y continúa en el proyecto del club.`;
  }

  return {
    playerId,
    accepted,
    wageRequested: requested,
    yearsRequested: Math.round(yearsRequested),
    message,
  };
}
