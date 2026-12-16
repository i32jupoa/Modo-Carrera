import { USER_WAGE_BUDGET_RULES } from "./constants";

export interface WageBudgetBounds {
  min: number;
  max: number;
}

function finiteNonNegative(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;
}

/**
 * Fase B (P0-2): la bolsa salarial se calibra sobre la masa salarial real
 * del club, no como un % del presupuesto de fichajes. Antes era el 20-30%
 * del presupuesto total: el Real Madrid arrancaba con masa de 174 M€ y
 * bolsa máxima de 60 M€ (margen -134 M€, primera ventana bloqueada).
 *
 * Modelo: `budget` es la envolvente total = dinero de fichajes + reserva
 * salarial. Al crear partida, el total suma la reserva (ver playersStore),
 * así que la reserva no se come el presupuesto de traspasos inicial.
 * El colchón sobre la masa es mayor en clubes pequeños, donde un solo
 * fichaje titular pesa proporcionalmente más en salarios.
 */
export function wageReserveForBill(wageBillValue: number): number {
  const wageBill = finiteNonNegative(wageBillValue);
  if (wageBill <= 0) return 0;
  const headroom =
    wageBill >= 80_000_000
      ? USER_WAGE_BUDGET_RULES.headroomElite
      : wageBill >= 30_000_000
        ? USER_WAGE_BUDGET_RULES.headroomLarge
        : wageBill >= 10_000_000
          ? USER_WAGE_BUDGET_RULES.headroomMedium
          : USER_WAGE_BUDGET_RULES.headroomSmall;
  return Math.round(wageBill * headroom);
}

/** Reserva por defecto sin dejar el dinero de fichajes por debajo de un suelo. */
function defaultReserve(totalBudget: number, wageBill: number): number {
  if (totalBudget <= 0) return 0;
  const reserve =
    wageBill > 0
      ? wageReserveForBill(wageBill)
      : Math.round(totalBudget * USER_WAGE_BUDGET_RULES.defaultShare);
  const transferFloor = Math.round(totalBudget * USER_WAGE_BUDGET_RULES.minimumTransferShare);
  return Math.max(0, Math.min(totalBudget - transferFloor, reserve));
}

/**
 * Rango del deslizador de reparto. El mínimo permite liberar dinero para
 * fichajes bajando la reserva hasta el 85% de la masa (a costa de no poder
 * asumir salarios nuevos); el máximo deja siempre un suelo de fichajes y
 * permite llegar al 145% de la masa. El rango siempre contiene el valor
 * actual para que el deslizador no salte al abrirlo.
 */
export function userWageBudgetBounds(
  totalBudgetValue: number,
  wageBillValue: number,
  currentWageBudgetValue = 0,
): WageBudgetBounds {
  const totalBudget = finiteNonNegative(totalBudgetValue);
  const wageBill = finiteNonNegative(wageBillValue);
  const current = finiteNonNegative(currentWageBudgetValue);
  if (totalBudget <= 0) return { min: 0, max: 0 };
  const transferFloor = Math.max(
    250_000,
    Math.round(totalBudget * USER_WAGE_BUDGET_RULES.minimumTransferShare),
  );
  let min =
    wageBill > 0
      ? Math.round(wageBill * USER_WAGE_BUDGET_RULES.sliderMinimumBillShare)
      : Math.round(totalBudget * 0.05);
  let max = Math.max(
    Math.round(wageBill * USER_WAGE_BUDGET_RULES.sliderMaximumBillShare),
    Math.round(totalBudget * 0.3),
  );
  max = Math.min(totalBudget - Math.min(transferFloor, totalBudget), max);
  min = Math.min(min, max);
  if (current > 0) {
    min = Math.min(min, current);
    max = Math.max(max, Math.min(current, totalBudget));
  }
  return { min: Math.max(0, min), max: Math.max(0, Math.min(totalBudget, max)) };
}

/**
 * Asignación salarial inicial/recalibrada.
 * - Sin `preferredShare` (o con el valor por defecto 0,20 heredado de los
 *   llamadores antiguos): reserva sobre la masa real.
 * - Con una cuota explícita distinta (deslizador o reparto guardado):
 *   se respeta esa cuota del total, dentro del rango del deslizador.
 */
export function normalizeUserWageBudget(
  totalBudgetValue: number,
  wageBillValue: number,
  preferredShare: number = USER_WAGE_BUDGET_RULES.defaultShare,
): number {
  const totalBudget = finiteNonNegative(totalBudgetValue);
  const wageBill = finiteNonNegative(wageBillValue);
  if (totalBudget <= 0) return 0;
  const isDefaultShare =
    !Number.isFinite(preferredShare) ||
    Math.abs(preferredShare - USER_WAGE_BUDGET_RULES.defaultShare) < 1e-9;
  if (isDefaultShare) return defaultReserve(totalBudget, wageBill);
  const { min, max } = userWageBudgetBounds(totalBudget, wageBill);
  return Math.max(min, Math.min(max, Math.round(totalBudget * preferredShare)));
}

/**
 * Mantiene la asignación salarial al mover dinero de fichajes: la reserva
 * es una cantidad absoluta y solo se recorta si el total cae por debajo.
 * Si no había asignación, se crea la reserva sobre la masa real.
 */
export function preserveUserWageBudget(
  totalBudgetValue: number,
  wageBillValue: number,
  currentWageBudgetValue: number,
): number {
  const totalBudget = finiteNonNegative(totalBudgetValue);
  if (totalBudget <= 0) return 0;
  const current = finiteNonNegative(currentWageBudgetValue);
  if (current <= 0) return defaultReserve(totalBudget, finiteNonNegative(wageBillValue));
  return Math.min(current, totalBudget);
}

/**
 * Migra guardados antiguos:
 * - Sin asignación guardada: reserva sobre la masa real.
 * - Asignación invertida (contenía la bolsa de fichajes, muy por encima de
 *   la masa): se invierte y se recalibra.
 * - Asignación del modelo antiguo (5-30% del total, muy por debajo de la
 *   masa): se recalibra a la reserva sobre la masa, dejando un suelo de
 *   fichajes. En un gigante con total antiguo esto deja margen salarial
 *   cercano a cero hasta vender o mover el deslizador, en vez de -134 M€.
 * - Asignación ya coherente con la masa: se respeta.
 */
export function migrateUserWageBudget(
  totalBudgetValue: number,
  savedWageBudgetValue: number | null | undefined,
  wageBillValue: number,
  _defaultShare: number = USER_WAGE_BUDGET_RULES.defaultShare,
): number {
  const totalBudget = finiteNonNegative(totalBudgetValue);
  const wageBill = finiteNonNegative(wageBillValue);
  if (totalBudget <= 0) return 0;
  if (savedWageBudgetValue == null) return defaultReserve(totalBudget, wageBill);
  const saved = finiteNonNegative(savedWageBudgetValue);
  if (saved <= 0) return defaultReserve(totalBudget, wageBill);
  const looksInverted =
    saved / totalBudget > USER_WAGE_BUDGET_RULES.legacyTransferAllocationThreshold &&
    (wageBill <= 0 || saved > wageBill * 1.5);
  if (looksInverted) {
    const inverted = Math.max(0, totalBudget - saved);
    return wageBill > 0 && inverted < wageBill * 0.8
      ? defaultReserve(totalBudget, wageBill)
      : Math.min(inverted, totalBudget);
  }
  if (wageBill > 0 && saved < wageBill * 0.8) {
    return defaultReserve(totalBudget, wageBill);
  }
  return Math.min(saved, totalBudget);
}
