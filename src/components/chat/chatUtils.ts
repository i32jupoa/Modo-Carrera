import type { Player } from "@/data/players";
import type { Position } from "@/data/players";
import type { Fixture } from "@/lib/season";
import {
  MAILBOX_CONFIG,
  MAILBOX_RESPONSE_MORALE,
  type MailboxConversation,
  type MailboxMessage,
  type MailboxMessageKind,
  type MailboxPromise,
  type MailboxResponse,
} from "@/lib/mailbox";
import { SATISFACTION_CONFIG } from "@/lib/satisfaction";
import { daysBetween, formatDayMonth, formatLongDate } from "@/components/central/centralUtils";
import type { SquadRow } from "@/components/squad/squadUtils";

/** Una conversación con todo lo que la interfaz necesita saber de ella. */
export type ChatEntry = {
  conversation: MailboxConversation;
  player: Player;
  row: SquadRow;
  last: MailboxMessage | undefined;
  /** El último mensaje es del jugador: todavía no le has contestado. */
  awaiting: boolean;
  urgent: boolean;
  unread: number;
  kind: MailboxMessageKind | undefined;
  pendingPromise: MailboxPromise | undefined;
};

export const KIND_LABEL: Record<MailboxMessageKind, string> = {
  opportunity: "Pide minutos",
  complaint: "Queja",
  wants_out: "Quiere salir",
  positive: "Positivo",
  promise_success: "Promesa cumplida",
  promise_failure: "Promesa incumplida",
  injury_update: "Lesión",
};

export type KindTone = "bad" | "warn" | "ok" | "neutral";

export const KIND_TONE: Record<MailboxMessageKind, KindTone> = {
  opportunity: "neutral",
  complaint: "warn",
  wants_out: "bad",
  positive: "ok",
  promise_success: "ok",
  promise_failure: "bad",
  injury_update: "neutral",
};

const URGENT_KINDS: readonly MailboxMessageKind[] = ["wants_out", "promise_failure", "complaint"];
const POSITIVE_KINDS: readonly MailboxMessageKind[] = ["positive", "promise_success"];

export function buildChatEntry(
  conversation: MailboxConversation,
  player: Player,
  row: SquadRow,
  promises: readonly MailboxPromise[],
): ChatEntry {
  const last = conversation.messages.at(-1);
  const awaiting = last?.sender === "player";
  const kind =
    [...conversation.messages].reverse().find((m) => m.sender === "player")?.kind ??
    conversation.lastKind;
  return {
    conversation,
    player,
    row,
    last,
    awaiting,
    urgent: awaiting && !!kind && URGENT_KINDS.includes(kind),
    unread: Math.max(0, conversation.unreadCount ?? 0),
    kind,
    pendingPromise: promises.find((p) => p.playerId === player.id && p.status === "pending"),
  };
}

/* ---- Avisos, pestañas y orden ---- */

export type ChatNotice =
  "unread" | "awaiting" | "wantsOut" | "minutes" | "promises" | "injured" | "positive";

export const CHAT_NOTICE_LABEL: Record<ChatNotice, string> = {
  unread: "Sin leer",
  awaiting: "Esperan tu respuesta",
  wantsOut: "Quieren salir",
  minutes: "Peticiones de minutos",
  promises: "Promesas pendientes",
  injured: "Lesionados",
  positive: "Mensajes positivos",
};

export function matchesChatNotice(e: ChatEntry, notice: ChatNotice): boolean {
  switch (notice) {
    case "unread":
      return e.unread > 0;
    case "awaiting":
      return e.awaiting;
    case "wantsOut":
      return e.row.wantsOut || (e.awaiting && e.kind === "wants_out");
    case "minutes":
      return e.awaiting && e.kind === "opportunity";
    case "promises":
      return !!e.pendingPromise;
    case "injured":
      return e.row.injured;
    case "positive":
      return !!e.kind && POSITIVE_KINDS.includes(e.kind);
  }
}

export type ChatTab = "all" | "unread" | "pending" | "urgent";

export const CHAT_TAB_LABEL: Record<ChatTab, string> = {
  all: "Todas",
  unread: "Sin leer",
  pending: "Pendientes",
  urgent: "Urgentes",
};

export function matchesChatTab(e: ChatEntry, tab: ChatTab): boolean {
  if (tab === "unread") return e.unread > 0;
  if (tab === "pending") return e.awaiting;
  if (tab === "urgent") return e.urgent;
  return true;
}

export type ChatSort = "recent" | "unread" | "morale" | "position";

export const CHAT_SORT_LABEL: Record<ChatSort, string> = {
  recent: "Recientes",
  unread: "Sin leer",
  morale: "Ánimo",
  position: "Posición",
};

const LINE_RANK: Record<Position, number> = { GK: 0, DEF: 1, MID: 2, FWD: 3 };

export function compareEntries(a: ChatEntry, b: ChatEntry, sort: ChatSort): number {
  const recent = b.conversation.updatedAt.localeCompare(a.conversation.updatedAt);
  switch (sort) {
    case "recent":
      return recent;
    case "unread":
      return b.unread - a.unread || recent;
    case "morale":
      return a.row.morale - b.row.morale || recent;
    case "position":
      return LINE_RANK[a.row.line] - LINE_RANK[b.row.line] || b.row.ovr - a.row.ovr;
  }
}

/** Minúsculas y sin acentos, para buscar "Alvaro" y encontrar "Álvaro". */
export const foldText = (text: string) =>
  text
    .trim()
    .toLocaleLowerCase("es")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");

/* ---- Fechas ---- */

/** "Hoy", "Ayer" o la fecha completa (separadores del hilo). */
export function dayLabel(date: string, today: string): string {
  const diff = daysBetween(date, today.slice(0, 10));
  if (date === today.slice(0, 10)) return "Hoy";
  if (diff === 1) return "Ayer";
  return formatLongDate(date);
}

/** "Hoy", "Ayer", "Hace 3 días" o "15 ago" (filas de la lista). */
export function relativeDay(date: string, today: string): string {
  if (date === today.slice(0, 10)) return "Hoy";
  const diff = daysBetween(date, today.slice(0, 10));
  if (diff === 1) return "Ayer";
  if (diff > 1 && diff < 7) return `Hace ${diff} días`;
  return formatDayMonth(date);
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Primer día en que el jugador puede volver a escribir (las promesas van aparte). */
export function playerQuietUntil(
  conversation: MailboxConversation,
  today: string,
): string | undefined {
  const last = [...conversation.messages].reverse().find((m) => m.sender === "player");
  if (!last) return undefined;
  const until = addDays(last.date, MAILBOX_CONFIG.playerCooldownDays);
  return until > today.slice(0, 10) ? until : undefined;
}

/* ---- Hilo ---- */

export type TimelineItem =
  | { type: "day"; key: string; date: string }
  | { type: "message"; key: string; message: MailboxMessage }
  | { type: "promise"; key: string; promise: MailboxPromise };

/**
 * Mensajes con separadores de día y las promesas colocadas justo después de la
 * respuesta con la que se hicieron.
 */
export function buildTimeline(
  messages: readonly MailboxMessage[],
  promises: readonly MailboxPromise[],
): TimelineItem[] {
  const after = new Map<number, MailboxPromise[]>();
  const first = messages[0]?.date;
  for (const promise of promises) {
    // Las anteriores al historial conservado solo salen en la ficha lateral.
    if (!first || promise.promisedAt < first) continue;
    let index = messages.findIndex(
      (m, i) => m.sender === "manager" && m.date === promise.promisedAt && !after.has(i),
    );
    if (index < 0) {
      const later = messages.findIndex((m) => m.date > promise.promisedAt);
      index = later < 0 ? messages.length - 1 : later - 1;
    }
    after.set(index, [...(after.get(index) ?? []), promise]);
  }

  const items: TimelineItem[] = [];
  messages.forEach((message, i) => {
    if (messages[i - 1]?.date !== message.date) {
      items.push({ type: "day", key: `day-${message.date}-${i}`, date: message.date });
    }
    items.push({ type: "message", key: message.id, message });
    for (const promise of after.get(i) ?? []) {
      items.push({ type: "promise", key: promise.id, promise });
    }
  });
  return items;
}

export const PROMISE_STATUS: Record<MailboxPromise["status"], { label: string; tone: KindTone }> = {
  pending: { label: "Pendiente", tone: "warn" },
  fulfilled: { label: "Cumplida", tone: "ok" },
  failed: { label: "Incumplida", tone: "bad" },
  skipped: { label: "Anulada: no estaba disponible", tone: "neutral" },
};

export function rivalName(
  fixture: Fixture | undefined,
  teamId: string,
  teamNames: ReadonlyMap<string, string>,
): string | undefined {
  if (!fixture) return undefined;
  return teamNames.get(fixture.homeId === teamId ? fixture.awayId : fixture.homeId);
}

/** Promesas cumplidas frente a las que ya se han resuelto. */
export function credibility(promises: readonly MailboxPromise[]) {
  const kept = promises.filter((p) => p.status === "fulfilled").length;
  const broken = promises.filter((p) => p.status === "failed").length;
  const closed = kept + broken;
  return {
    kept,
    broken,
    pending: promises.filter((p) => p.status === "pending").length,
    closed,
    percent: closed ? Math.round((kept / closed) * 100) : null,
  };
}

/* ---- Respuestas ---- */

export const RESPONSE_TITLE: Record<MailboxResponse, string> = {
  promise: "Prometer minutos",
  encourage: "Animarle",
  no: "Decirle que no",
  discuss: "Hablarlo más adelante",
  stay: "Pedirle que se quede",
  transfer: "Hablar de una salida",
  recover: "Priorizar la recuperación",
  praise: "Felicitarle",
};

const signed = (n: number) => (n > 0 ? `+${n}` : String(n).replace("-", "−"));

/** Efecto real de cada respuesta, leído de las reglas del buzón. */
export function responseEffect(response: MailboxResponse): string {
  const delta = MAILBOX_RESPONSE_MORALE[response];
  const mood = delta === 0 ? "No cambia su ánimo" : `Ánimo ${signed(delta)}`;
  return response === "promise" ? `${mood} · crea una promesa` : mood;
}

/** Aviso previo en las respuestas delicadas; las demás se envían directamente. */
export function responseWarning(
  response: MailboxResponse,
  context: { rival?: string; replacesPromise: boolean },
): string | null {
  if (response === "promise") {
    const match = context.rival ? ` contra ${context.rival}` : "";
    const replace = context.replacesPromise ? " Sustituye a la promesa que tiene pendiente." : "";
    return `Si es titular o juega ${SATISFACTION_CONFIG.significantMinutes} minutos${match}, la cumples. Si está disponible y no los juega, su ánimo cae ${Math.abs(SATISFACTION_CONFIG.mailboxPromiseFailurePenalty)} puntos.${replace}`;
  }
  if (response === "transfer") {
    return "Le dices que estudiarás una salida, pero esto no le pone en venta ni en cesión: eso se hace desde su ficha en Plantilla.";
  }
  if (response === "no") {
    return "Es un no claro: su ánimo bajará en cuanto lo envíes.";
  }
  return null;
}
