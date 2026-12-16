import type { Position } from "@/data/players";
import type { FcPlayer } from "@/store/playersStore";
import type { PosCode } from "@/lib/positions";
import type { ScoutingEntry, SquadRole, UserDeal } from "@/lib/transfers";
import { parseDateOnly } from "@/lib/transferWindows";

export { formatMoney } from "@/components/central/centralUtils";

/** Secciones del mercado. El valor viaja en la URL (`/transfers?tab=offers`). */
export type MarketTab = "market" | "scouted" | "deals" | "offers" | "entries" | "exits" | "feed";

export const MARKET_TABS: readonly MarketTab[] = [
  "market",
  "scouted",
  "deals",
  "offers",
  "entries",
  "exits",
  "feed",
];

export function isMarketTab(value: unknown): value is MarketTab {
  return typeof value === "string" && (MARKET_TABS as readonly string[]).includes(value);
}

export const ROLE_LABEL: Record<SquadRole, string> = {
  star: "Estrella",
  starter: "Titular",
  rotation: "Rotación",
  secondary: "Rol secundario",
  prospect: "Promesa",
};

export const ROLE_OPTIONS: Array<{ value: SquadRole; label: string }> = [
  { value: "star", label: "Estrella" },
  { value: "starter", label: "Titular" },
  { value: "rotation", label: "Rotación" },
  { value: "secondary", label: "Rol secundario" },
  { value: "prospect", label: "Futuro del club / Promesa" },
];

export const LOAN_TYPE_LABEL: Record<"loan" | "loan-option" | "loan-obligation", string> = {
  loan: "Sin opción de compra",
  "loan-option": "Con opción de compra",
  "loan-obligation": "Con compra obligatoria",
};

export const durationLabel = (months: number) =>
  months === 6 ? "6 meses" : months === 12 ? "1 año" : months === 24 ? "2 años" : `${months} meses`;

/** Fila de la búsqueda / seguimiento: todo lo que la lista necesita, calculado una vez. */
export type MarketRow = {
  p: FcPlayer;
  id: string;
  line: Position;
  positions: PosCode[];
  clubName: string;
  isFree: boolean;
  scout: ScoutingEntry | undefined;
  /** Botón de ojeo bloqueado (sin ojeador, cupo lleno o informe en curso). */
  scoutDisabled: boolean;
  scoutTitle: string;
  scoutLocked: boolean;
  negotiating: boolean;
  blocked: boolean;
  moved: boolean;
  negotiateDisabled: boolean;
};

/** Tono de una operación: dorado = te toca · gris = esperando · verde = acuerdo · rojo = rota. */
export type DealTone = "action" | "wait" | "ok" | "bad";

export function isLoanDeal(deal: UserDeal): boolean {
  return (
    deal.offer.type === "loan" ||
    deal.offer.type === "loan-option" ||
    deal.offer.type === "loan-obligation"
  );
}

export function dealIsRejected(deal: UserDeal): boolean {
  return (
    deal.stage === "failed" ||
    ["rejected", "final-rejection", "withdrawn", "expired"].includes(deal.offer.status)
  );
}

export function dealTone(deal: UserDeal): DealTone {
  if (dealIsRejected(deal)) return "bad";
  switch (deal.stage) {
    case "club-counter":
    case "player-terms":
    case "ready":
    case "incoming":
      return "action";
    case "closing":
    case "completed":
      return "ok";
    default:
      return "wait";
  }
}

/** Orden de la lista: primero lo que espera tu respuesta, después lo abierto y al final lo cerrado. */
export function dealPriority(deal: UserDeal): number {
  const tone = dealTone(deal);
  if (tone === "action") return 0;
  if (tone === "wait") return 1;
  if (tone === "ok") return 2;
  return 3;
}

/** Fases visibles de una operación y cuál es la actual (-1 si está rota). */
export function dealSteps(deal: UserDeal): { steps: string[]; current: number } {
  const stage = deal.stage;
  if (deal.direction === "out") {
    const steps = ["Oferta recibida", "Negociación", "Cierre"];
    const current =
      stage === "incoming"
        ? 0
        : stage === "closing" || stage === "ready"
          ? 2
          : stage === "completed"
            ? 3
            : 1;
    return { steps, current };
  }
  if (deal.offer.isReleaseClause) {
    const steps = ["Contrato del jugador", "Pago de la cláusula"];
    const current = stage === "ready" ? 1 : stage === "completed" ? 2 : 0;
    return { steps, current };
  }
  if (deal.offer.type === "free") {
    const steps = ["Propuesta al jugador", "Decisión", "Firma"];
    const current =
      stage === "player-decision"
        ? 1
        : stage === "ready" || stage === "closing"
          ? 2
          : stage === "completed"
            ? 3
            : 0;
    return { steps, current };
  }
  const steps = ["Oferta al club", "Acuerdo entre clubes", "Contrato del jugador", "Firma"];
  const current =
    stage === "player-terms" || stage === "player-decision"
      ? 2
      : stage === "ready" || stage === "closing"
        ? 3
        : stage === "completed"
          ? 4
          : 0;
  return { steps, current };
}

/** Días entre dos fechas ISO (YYYY-MM-DD). */
export function daysBetween(fromIso: string, toIso: string): number {
  try {
    const a = parseDateOnly(fromIso.slice(0, 10)).getTime();
    const b = parseDateOnly(toIso.slice(0, 10)).getTime();
    return Math.round((b - a) / 86_400_000);
  } catch {
    return 0;
  }
}

/** Progreso (0..1) y días restantes de un informe en curso. */
export function scoutProgress(
  entry: ScoutingEntry,
  today: string,
): { ratio: number; daysLeft: number } {
  const total = Math.max(1, daysBetween(entry.startedAt, entry.readyAt));
  const done = Math.max(0, Math.min(total, daysBetween(entry.startedAt, today)));
  return { ratio: done / total, daysLeft: Math.max(0, total - done) };
}

/** "12 jul." a partir de una fecha ISO. */
export function shortDate(iso: string): string {
  try {
    return parseDateOnly(iso.slice(0, 10)).toLocaleDateString("es-ES", {
      day: "numeric",
      month: "short",
    });
  } catch {
    return iso;
  }
}

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
