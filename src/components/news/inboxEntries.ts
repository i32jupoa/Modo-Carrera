/**
 * Mensajes del buzón: junta los comunicados del club, el mercado y las
 * noticias en una sola lista con la misma forma. Puro: no lee la partida.
 */
import type { NewsEvent } from "@/lib/news/NewsEvents";
import { renderNewsEvent } from "@/lib/news/newsText";
import { normalizeNewsState } from "@/lib/news/NewsEvents";
import type { CompetitionMark } from "@/lib/season/archiveTitles";
import type { SaveGame } from "@/lib/store";
import type { MarketNotification } from "@/store/notificationsStore";

export type InboxSource = "club" | "mercado" | "noticias";
/** Tono del mensaje: el color de su aviso. */
export type InboxTone = "good" | "bad" | "gold" | "info" | "plain";
export type InboxAction = { label: string; to: string; search?: Record<string, string> };

export type InboxEntry = {
  key: string;
  id: string;
  source: InboxSource;
  /** Asunto por el que se filtra: "Lesiones", "Ofertas"… */
  topic: string;
  tone: InboxTone;
  date: string;
  title: string;
  text: string;
  read: boolean;
  player?: { id?: string; name: string };
  /** Clubes implicados; en un traspaso, de quien sale a quien llega. */
  teamIds: string[];
  amount?: number;
  mark?: CompetitionMark;
  /** Partido del que habla un comunicado. */
  fixtureId?: string;
  event?: NewsEvent;
  action?: InboxAction;
};

type ClubMessage = NonNullable<SaveGame["seasonNotifications"]>[number];

const CLUB: Record<
  ClubMessage["type"],
  { topic: string; tone: InboxTone; title: (item: ClubMessage) => string; action?: InboxAction }
> = {
  player_injured: {
    topic: "Lesiones",
    tone: "bad",
    title: (item) => `${item.playerName}, lesionado`,
    action: { label: "Ver lesiones", to: "/injuries" },
  },
  player_recovered: {
    topic: "Lesiones",
    tone: "good",
    title: (item) => `${item.playerName} vuelve a estar disponible`,
    action: { label: "Hacer la alineación", to: "/lineup" },
  },
  contract_one_year: {
    topic: "Contratos",
    tone: "info",
    title: (item) => `A ${item.playerName} le queda un año de contrato`,
    action: { label: "Ir a la plantilla", to: "/squad" },
  },
  contract_expiring_soon: {
    topic: "Contratos",
    tone: "bad",
    title: (item) => `El contrato de ${item.playerName} se acaba`,
    action: { label: "Ir a la plantilla", to: "/squad" },
  },
  contract_expired: {
    topic: "Contratos",
    tone: "bad",
    title: (item) =>
      item.playerName ? `${item.playerName} termina contrato` : "Contrato terminado",
    action: { label: "Ir a la plantilla", to: "/squad" },
  },
  player_retired: {
    topic: "Plantilla",
    tone: "plain",
    title: (item) => `${item.playerName ?? "Un jugador"} se retira`,
  },
  player_of_round: {
    topic: "Premios",
    tone: "gold",
    title: (item) => `${item.playerName}, jugador de la jornada`,
    action: { label: "Ver premios", to: "/awards" },
  },
  player_of_month: {
    topic: "Premios",
    tone: "gold",
    title: (item) => `${item.playerName}, jugador del mes`,
    action: { label: "Ver premios", to: "/awards" },
  },
  player_of_european_round: {
    topic: "Premios",
    tone: "gold",
    title: (item) => `${item.playerName}, jugador de la jornada europea`,
    action: { label: "Ver premios", to: "/awards" },
  },
  financial_income: {
    topic: "Ingresos",
    tone: "good",
    title: (item) => item.category?.split(" · ")[0] ?? "Ingreso del club",
    action: { label: "Ver finanzas", to: "/finances" },
  },
  release_clause_paid: {
    topic: "Plantilla",
    tone: "bad",
    title: (item) => `Pagan la cláusula de ${item.playerName ?? "un jugador"}`,
    action: { label: "Ir al mercado", to: "/transfers", search: { q: "" } },
  },
  promoted: {
    topic: "Temporada",
    tone: "gold",
    title: () => "¡Ascenso conseguido!",
    action: { label: "Ver la liga", to: "/standings", search: { league: "", highlight: "" } },
  },
  relegated: {
    topic: "Temporada",
    tone: "bad",
    title: () => "Descenso de categoría",
    action: { label: "Ver la liga", to: "/standings", search: { league: "", highlight: "" } },
  },
  season_started: {
    topic: "Temporada",
    tone: "info",
    title: (item) => `Empieza la temporada ${item.season}`,
    action: { label: "Ver el calendario", to: "/calendar" },
  },
  lineup_completed: {
    topic: "Alineación",
    tone: "info",
    title: () => "Once completado",
    action: { label: "Ver la alineación", to: "/lineup" },
  },
  club_life: {
    topic: "Directiva",
    tone: "info",
    title: (item) => item.category ?? "Mensaje de la directiva",
  },
};

const COMPETITIONS: [name: RegExp, competition: string][] = [
  [/afc/i, "afc"],
  [/concacaf/i, "concacaf"],
  [/champions/i, "ucl"],
  [/europa league/i, "uel"],
  [/conference/i, "uecl"],
  [/libertadores/i, "libertadores"],
  [/sudamericana/i, "sudamericana"],
];

function competitionOf(item: ClubMessage, leagueId: string): CompetitionMark | undefined {
  if (item.type === "player_of_round" || item.type === "player_of_month")
    return { group: "league", leagueId };
  if (item.type !== "financial_income" && item.type !== "player_of_european_round")
    return undefined;
  const text = `${item.category ?? ""} ${item.message}`;
  const found = COMPETITIONS.find(([name]) => name.test(text));
  return found && { group: "international", competition: found[1] };
}

const longDay = (iso: string) => {
  const date = new Date(`${iso}T12:00:00`);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
};

/** Fechas y millones como se escriben en español. */
export function prettyText(text: string): string {
  return text
    .replace(/\b\d{4}-\d{2}-\d{2}\b/g, longDay)
    .replace(/(\d+)\.(\d+)\s?(?=M ?€)/g, (_, whole: string, rest: string) =>
      /^0+$/.test(rest) ? `${whole} ` : `${whole},${rest} `,
    );
}

function clubEntries(save: SaveGame): InboxEntry[] {
  return (
    (save.seasonNotifications ?? [])
      // Avisos de versiones anteriores que ya no se envían.
      .filter((item) => CLUB[item.type])
      .map((item) => {
        const { topic, tone, title, action } = CLUB[item.type];
        // El aviso de lesión lleva el partido en su identificador.
        const [, kind, fixtureId] = item.id.split(":");
        return {
          key: `club-${item.id}`,
          id: item.id,
          source: "club" as const,
          topic,
          tone: item.category === "Multa del cociente" ? ("bad" as const) : tone,
          date: item.date,
          title: title(item),
          text: prettyText(item.message),
          read: Boolean(item.read),
          player:
            item.playerId || item.playerName
              ? { id: item.playerId, name: item.playerName ?? "Jugador" }
              : undefined,
          teamIds: item.teamId ? [item.teamId] : [],
          amount: Number(item.amount) > 0 ? Number(item.amount) : undefined,
          mark: competitionOf(item, save.myLeague),
          fixtureId: kind === "player_injured" ? fixtureId : undefined,
          action,
        };
      })
  );
}

function marketEntries(items: MarketNotification[]): InboxEntry[] {
  // Los mensajes de los jugadores se leen en el chat, no aquí.
  const own = items.filter((item) => item.section !== "mailbox" && item.kind !== "mailbox");
  return own.map((item) => {
    const player = item.visual?.players[0];
    const base = {
      id: item.id,
      date: item.date,
      read: item.read,
      player,
      teamIds: item.visual?.teamIds ?? [],
    };
    const offers = item.section === "offers";
    return {
      ...base,
      key: `mercado-${item.id}`,
      source: "mercado" as const,
      topic: offers ? "Ofertas por los tuyos" : "Tus fichajes",
      tone: item.kind === "good" ? "good" : item.kind === "bad" ? "bad" : "info",
      title: (item.title ?? "Novedad de mercado").replace(" · ", ": "),
      text: prettyText(item.text),
      action: {
        label: offers ? "Ver las ofertas" : "Ver la negociación",
        to: "/transfers",
        search: { q: "", tab: offers ? "offers" : "deals" },
      },
    };
  });
}

const NEWS_TOPIC: Record<string, string> = {
  club: "Tu club",
  liga: "Liga",
  europa: "Europa",
  mercado: "Mercado",
  jugadores: "Jugadores",
};

function newsEntries(save: SaveGame): InboxEntry[] {
  return normalizeNewsState(save.news).stories.map(({ event, read }) => {
    const { title, intro, body } = renderNewsEvent(event);
    const { data, entities } = event;
    const teamIds =
      event.type === "transfer"
        ? [data.fromClubId, data.toClubId]
        : event.type === "match"
          ? [data.homeId, data.awayId]
          : (entities.teamIds ?? [data.teamId]);
    const playerId = entities.playerIds?.[0];
    return {
      key: `noticias-${event.id}`,
      id: event.id,
      source: "noticias" as const,
      topic: NEWS_TOPIC[event.category] ?? "Noticias",
      tone: "plain" as const,
      date: event.date,
      title,
      text: [intro, body].filter(Boolean).join("\n"),
      read,
      player:
        playerId && event.type !== "match"
          ? { id: playerId, name: data.scorerNames?.[0] ?? title }
          : undefined,
      teamIds: teamIds.filter((id): id is string => Boolean(id)),
      amount: event.type === "transfer" ? data.transferFee : undefined,
      event,
    };
  });
}

/** Todos los mensajes, del más reciente al más antiguo. */
export function inboxEntries(save: SaveGame, market: MarketNotification[]): InboxEntry[] {
  return [...clubEntries(save), ...marketEntries(market), ...newsEntries(save)].sort(
    (a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key),
  );
}

/** Encabezado de fecha en la lista: hoy, esta semana o el mes. */
export function inboxPeriod(date: string, today: string): string {
  const days = Math.round((Date.parse(today) - Date.parse(date)) / 86_400_000);
  if (days <= 0) return "Hoy";
  if (days === 1) return "Ayer";
  if (days < 7) return "Últimos 7 días";
  const label = new Date(`${date}T12:00:00`).toLocaleDateString("es-ES", {
    month: "long",
    year: "numeric",
  });
  return label.charAt(0).toUpperCase() + label.slice(1);
}
