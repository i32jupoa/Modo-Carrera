/**
 * Historial de traspasos.
 *
 * Registro único de todas las operaciones cerradas (compras, ventas, cesiones
 * y agentes libres) con precio, fecha, origen y destino. La UI y los rumores
 * leen de aquí; nadie más guarda copias.
 */

import { resetRenewals } from "./RenewalLog";
import { teamById } from "@/data/teams";
import {
  lockPlayer,
  registerArrival,
  registerCoreSigning,
  registerDeparture,
  registerHistoricalMove,
} from "./MarketLocks";
import { getPlayer } from "./PlayerIndex";
import type { TransferRecord, TransferType } from "./types";

/** Todos los traspasos, del más antiguo al más reciente. */
const history: TransferRecord[] = [];

/** Índice por jugador para consultas rápidas. */
const byPlayer = new Map<string, TransferRecord[]>();

/** Índice por club (aparece tanto si compra como si vende). */
const byClub = new Map<string, TransferRecord[]>();

function pushInto(map: Map<string, TransferRecord[]>, key: string, record: TransferRecord): void {
  const list = map.get(key);
  if (list) list.push(record);
  else map.set(key, [record]);
}

/** Añade un traspaso al historial y actualiza los índices. */
export function recordTransfer(record: TransferRecord): TransferRecord {
  history.push(record);
  registerHistoricalMove(record.playerId, record.date);
  for (const swapId of record.clauses?.playerSwapIds ?? []) {
    registerHistoricalMove(swapId, record.date);
  }
  // El jugador queda asentado en su nuevo club: no se moverá otra vez en la
  // misma ventana de mercado.
  lockPlayer(record.playerId, record.type);
  registerArrival(record.toClubId);
  registerDeparture(record.fromClubId);

  // Registrar fichaje de nivel para evitar duplicados en la misma posición
  const player = getPlayer(record.playerId);
  if (player && record.type === "permanent") {
    registerCoreSigning(record.toClubId, player.group, player.ovr, player.name);
  }

  pushInto(byPlayer, record.playerId, record);
  if (record.fromClubId) pushInto(byClub, record.fromClubId, record);
  pushInto(byClub, record.toClubId, record);
  return record;
}

/** Añade varios traspasos de una vez. */
export function recordTransfers(records: readonly TransferRecord[]): void {
  for (const record of records) recordTransfer(record);
}

/** Historial completo (más recientes primero). */
export function listTransfers(limit?: number): TransferRecord[] {
  const ordered = [...history].reverse();
  return limit === undefined ? ordered : ordered.slice(0, limit);
}

/** Traspasos de un club, como comprador o como vendedor. */
export function transfersForClub(clubId: string, limit?: number): TransferRecord[] {
  const ordered = [...(byClub.get(clubId) ?? [])].reverse();
  return limit === undefined ? ordered : ordered.slice(0, limit);
}

/** Traspasos de un jugador a lo largo de su carrera. */
export function transfersForPlayer(playerId: string): TransferRecord[] {
  return [...(byPlayer.get(playerId) ?? [])];
}

/** Traspasos cerrados en una fecha concreta. */
export function transfersOnDate(date: string): TransferRecord[] {
  return history.filter((record) => record.date === date);
}

/** Los traspasos más caros registrados. */
export function biggestTransfers(limit = 10): TransferRecord[] {
  return [...history]
    .filter((record) => record.type === "permanent")
    .sort((a, b) => b.fee - a.fee)
    .slice(0, limit);
}

/** Resumen económico de una ventana o de toda la partida. */
export interface TransferSummary {
  total: number;
  totalFees: number;
  permanent: number;
  loans: number;
  frees: number;
  averageFee: number;
  record: TransferRecord | null;
}

/** Calcula el resumen de un conjunto de traspasos (por defecto, todos). */
export function summarize(records: readonly TransferRecord[] = history): TransferSummary {
  const permanent = records.filter((r) => r.type === "permanent");
  const loans = records.filter((r) => r.type.startsWith("loan"));
  const frees = records.filter((r) => r.type === "free");
  const totalFees = records.reduce((sum, r) => sum + r.fee, 0);
  const record = permanent.reduce<TransferRecord | null>(
    (best, r) => (best === null || r.fee > best.fee ? r : best),
    null,
  );
  return {
    total: records.length,
    totalFees,
    permanent: permanent.length,
    loans: loans.length,
    frees: frees.length,
    averageFee: permanent.length > 0 ? totalFees / permanent.length : 0,
    record,
  };
}

/** Frase legible de un traspaso, usada por rumores y feeds. */
export function describeTransfer(record: TransferRecord): string {
  const to = teamById(record.toClubId)?.name ?? record.toClubId;
  const from = record.fromClubId ? (teamById(record.fromClubId)?.name ?? record.fromClubId) : null;
  const fee = formatFee(record.fee, record.type);
  if (record.isReleaseClause && from)
    return `El ${to} ha pagado al ${from} la cláusula de ${record.playerName} (${fee})`;
  if (!from) return `${record.playerName} firma por el ${to} como agente libre.`;
  if (record.type.startsWith("loan"))
    return `${record.playerName} sale cedido del ${from} al ${to}.`;
  return `${record.playerName} pasa del ${from} al ${to} por ${fee}.`;
}

function formatFee(fee: number, type: TransferType): string {
  if (type === "free" || fee <= 0) return "0 €";
  if (fee >= 1_000_000) return `${(fee / 1_000_000).toFixed(1)} M€`;
  return `${Math.round(fee / 1000)} K€`;
}

/** Vacía el historial (al cargar otra partida). */
export function resetTransferHistory(): void {
  resetRenewals();
  history.length = 0;
  byPlayer.clear();
  byClub.clear();
}

/** Historial serializable para guardar con la partida. */
export function snapshotTransferHistory(): TransferRecord[] {
  return [...history];
}

/** Restaura el historial desde una partida guardada. */
export function restoreTransferHistory(records: readonly TransferRecord[]): void {
  resetTransferHistory();
  recordTransfers(records);
}

/**
 * Elimina permanentemente del historial en memoria los traspasos de las
 * ventanas indicadas.
 *
 * En una carrera muy larga, el historial completo (todas las ventanas desde
 * el primer día) se recorre en cada guardado para repartirlo entre la clave
 * principal y los archivos por ventana (ver `Persistence.ts`), y eso hacía
 * que el hueco ocupado en `localStorage` creciera sin límite temporada tras
 * temporada. `Persistence.ts` llama a esta función para descartar las
 * ventanas más antiguas una vez superado un tope generoso: al quitarlas
 * también de aquí (no sólo del disco), dejan de reaparecer en el siguiente
 * `snapshotTransferHistory()` y no se vuelven a escribir.
 */
export function dropTransferWindows(
  windowKeys: ReadonlySet<string>,
  windowKeyForDate: (date: string) => string,
): void {
  if (windowKeys.size === 0) return;
  const kept = history.filter((record) => !windowKeys.has(windowKeyForDate(record.date)));
  if (kept.length === history.length) return;
  history.length = 0;
  byPlayer.clear();
  byClub.clear();
  for (const record of kept) {
    history.push(record);
    pushInto(byPlayer, record.playerId, record);
    if (record.fromClubId) pushInto(byClub, record.fromClubId, record);
    pushInto(byClub, record.toClubId, record);
  }
}
