/**
 * Buzón: comunicados del club, mercado y noticias en una bandeja con la
 * lista a un lado y el mensaje al otro. No guarda nada propio: cada mensaje
 * se marca como leído en su fuente (`seasonNotifications`, `save.news` o
 * `notificationsStore`, la que alimenta los avisos del menú).
 */
import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Briefcase,
  CheckCheck,
  ChevronDown,
  ChevronUp,
  Coins,
  FileText,
  HeartPulse,
  Inbox,
  Mail,
  Newspaper,
  Repeat,
  Search,
  Shield,
  Shirt,
  Trophy,
  type LucideIcon,
} from "lucide-react";
import type { Fixture } from "@/lib/season";
import type { SaveGame } from "@/lib/store";
import { teamById } from "@/data/teams";
import { INBOX_SKIN } from "@/lib/competitionSkin";
import { normalizeNewsState } from "@/lib/news/NewsEvents";
import { faceUrl } from "@/lib/playerFaces";
import { resolveCurrentPlayerClub } from "@/lib/playerClub";
import { useNotificationsStore } from "@/store/notificationsStore";
import { dynamicFcPlayerById, fcPlayerById, usePlayersStore } from "@/store/playersStore";
import { clubMatches, norm } from "@/components/clubs/clubUtils";
import {
  ClubCrest,
  clubName,
  CompetitionHeader,
  CompetitionPage,
  CompetitionTabs,
} from "@/components/competition/CompetitionUi";
import { FixtureRow, shortDate } from "@/components/competition/FixtureRow";
import {
  formatMillions,
  HistoryNote,
  plural,
  TitleLogo,
  useMore,
} from "@/components/history/HistoryPrimitives";
import { MatchStatsModal } from "@/components/MatchStatsModal";
import { PlayerDetailDialog } from "@/components/PlayerDetailDialogLazy";
import { PlayerFace } from "@/components/PlayerFace";
import { inboxEntries, inboxPeriod, type InboxEntry, type InboxSource } from "./inboxEntries";

type Tab = "todo" | InboxSource;

const SOURCES: { value: InboxSource; label: string; icon: LucideIcon }[] = [
  { value: "club", label: "Club", icon: Shield },
  { value: "mercado", label: "Mercado", icon: Repeat },
  { value: "noticias", label: "Noticias", icon: Newspaper },
];
const SOURCE = Object.fromEntries(SOURCES.map((item) => [item.value, item])) as Record<
  InboxSource,
  (typeof SOURCES)[number]
>;

const TOPIC_ICON: Record<string, LucideIcon> = {
  Lesiones: HeartPulse,
  Contratos: FileText,
  Premios: Trophy,
  Ingresos: Coins,
  Alineación: Shirt,
  Directiva: Briefcase,
};

const EMPTY: Record<Tab, string> = {
  todo: "Aquí llegarán los avisos del club, las ofertas y las noticias.",
  club: "Aquí llegarán las lesiones, los contratos, los premios y los ingresos del club.",
  mercado: "Aquí verás las ofertas y tus negociaciones en cuanto se muevan.",
  noticias: "Aquí saldrán los hechos destacados de tu carrera según vayan pasando.",
};

const longDay = (iso: string) => {
  const date = new Date(`${iso}T12:00:00`);
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleDateString("es-ES", {
        weekday: "long",
        day: "numeric",
        month: "long",
        year: "numeric",
      });
};

export type NewsCenterNavigate = (to: string, search?: Record<string, string>) => void;

/** Cara del jugador, logo de la competición o icono del asunto. */
function EntryFace({ entry, size }: { entry: InboxEntry; size: number }) {
  if (entry.player)
    return (
      <PlayerFace
        name={entry.player.name}
        image={entry.player.id ? faceUrl(entry.player.id) : undefined}
        size={size}
        showRing={false}
      />
    );
  const box = { width: size, height: size };
  if (entry.mark)
    return (
      <span className="ib-icon" style={box}>
        <TitleLogo title={entry.mark} className="h-2/3 w-2/3" />
      </span>
    );
  const club = entry.source === "noticias" ? entry.teamIds[0] : undefined;
  const Icon = TOPIC_ICON[entry.topic] ?? SOURCE[entry.source].icon;
  return (
    <span className="ib-icon" style={box}>
      {club ? <ClubCrest id={club} size={Math.round(size * 0.66)} /> : <Icon aria-hidden="true" />}
    </span>
  );
}

export function NewsCenter({
  save,
  onPersistSave,
  onNavigate,
}: {
  save: SaveGame;
  /** Persiste el save modificado (buzón/noticias) y refresca la pantalla. */
  onPersistSave: (nextSave: SaveGame) => void;
  onNavigate?: NewsCenterNavigate;
}) {
  const [tab, setTab] = useState<Tab>("todo");
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [topic, setTopic] = useState("all");
  const [query, setQuery] = useState("");
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  // Con «Sin leer», lo que se abre sigue en la lista hasta cambiar de filtro.
  const layout = useRef<HTMLDivElement>(null);
  const [match, setMatch] = useState<Fixture | null>(null);
  const [kept, setKept] = useState<ReadonlySet<string>>(() => new Set());

  const market = useNotificationsStore((state) => state.items);
  const markMarketRead = useNotificationsStore((state) => state.markNotificationRead);
  const markSectionRead = useNotificationsStore((state) => state.markSectionRead);
  const currentDate = usePlayersStore((state) => state.currentDate);

  const entries = useMemo(() => inboxEntries(save, market), [save, market]);
  const unread = entries.filter((entry) => !entry.read);
  const unreadIn = (source: InboxSource) =>
    unread.filter((entry) => entry.source === source).length;
  const inTab = tab === "todo" ? entries : entries.filter((entry) => entry.source === tab);
  const topics = [...new Set(inTab.map((entry) => entry.topic))].sort((a, b) => a.localeCompare(b));
  const unreadHere = inTab.filter((entry) => !entry.read).length;
  const q = norm(query.trim());
  const list = inTab.filter(
    (entry) =>
      (!onlyUnread || !entry.read || kept.has(entry.key)) &&
      (topic === "all" || entry.topic === topic) &&
      (!q || norm(`${entry.title} ${entry.text}`).includes(q)),
  );
  const index = list.findIndex((entry) => entry.key === selectedKey);
  const selected = index >= 0 ? list[index] : null;

  // En móvil el mensaje sustituye a la lista: se abre por arriba y, al volver,
  // la lista queda en la fila de la que se salió.
  const openKey = selected?.key;
  useEffect(() => {
    const box = layout.current;
    if (!openKey || !box || !window.matchMedia?.("(max-width: 1099px)").matches) return;
    box.scrollIntoView({ block: "start" });
    return () => {
      requestAnimationFrame(() =>
        box
          .querySelector(`[data-key="${openKey.replace(/"/g, "")}"]`)
          ?.scrollIntoView({ block: "center" }),
      );
    };
  }, [openKey]);

  const persist = (next: SaveGame) => {
    onPersistSave(next);
    window.dispatchEvent(new Event("career-season-notifications-updated"));
  };
  const withRead = (match: (source: "club" | "noticias", id: string) => boolean): SaveGame => {
    const next: SaveGame = {
      ...save,
      seasonNotifications: (save.seasonNotifications ?? []).map((item) =>
        !item.read && match("club", item.id) ? { ...item, read: true } : item,
      ),
    };
    if (save.news) {
      const state = normalizeNewsState(save.news);
      next.news = {
        ...state,
        stories: state.stories.map((story) =>
          !story.read && match("noticias", story.event.id) ? { ...story, read: true } : story,
        ),
      };
    }
    return next;
  };

  const open = (entry: InboxEntry) => {
    setSelectedKey(entry.key);
    if (entry.read) return;
    setKept((current) => new Set(current).add(entry.key));
    if (entry.source === "mercado") markMarketRead(entry.id);
    else persist(withRead((source, id) => source === entry.source && id === entry.id));
  };
  const markAllRead = () => {
    if (unreadIn("club") + unreadIn("noticias") > 0) persist(withRead(() => true));
    // Por secciones: los mensajes del chat se leen en el chat.
    if (unreadIn("mercado") > 0) {
      markSectionRead("offers");
      markSectionRead("deals");
    }
  };
  const changeTab = (next: Tab) => {
    setTab(next);
    setTopic("all");
    setSelectedKey(null);
    setKept(new Set());
  };
  const income = entries
    .filter((entry) => entry.topic === "Ingresos" && entry.tone === "good")
    .reduce((sum, entry) => sum + (entry.amount ?? 0), 0);

  return (
    <CompetitionPage skin={INBOX_SKIN}>
      <CompetitionHeader
        emblem={<ClubCrest id={save.myTeamId} size={72} />}
        eyebrow="Centro de comunicaciones"
        title="Buzón"
        meta={clubName(save.myTeamId)}
        stats={[
          { label: "Sin leer", value: unread.length, tone: "accent" },
          { label: "Ofertas", value: unreadIn("mercado"), hint: "Avisos de mercado sin leer" },
          {
            label: "Premios",
            value: income ? formatMillions(income) : "—",
            hint: "Dinero ingresado por premios, según tus mensajes",
            size: "sm",
          },
        ]}
      />
      <CompetitionTabs
        label="Secciones del buzón"
        value={tab}
        onChange={changeTab}
        tabs={[
          { value: "todo" as Tab, label: "Todo", icon: Inbox, badge: unread.length },
          ...SOURCES.map((item) => ({ ...item, badge: unreadIn(item.value) })),
        ]}
      />

      <div ref={layout} className="ib-layout" data-open={selected ? "" : undefined}>
        <section className="cp-rows ib-list" aria-label="Mensajes">
          <div className="hs-filters">
            <label className="hs-search">
              <Search aria-hidden="true" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Busca en el buzón"
                aria-label="Buscar en el buzón"
              />
            </label>
            {topics.length > 1 && (
              <select
                className="ib-topic"
                value={topic}
                onChange={(event) => setTopic(event.target.value)}
                aria-label="Asunto"
              >
                <option value="all">Todos los asuntos</option>
                {topics.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            )}
            <div className="ib-tools">
              <label className="ib-switch">
                <input
                  type="checkbox"
                  checked={onlyUnread}
                  onChange={(event) => {
                    setOnlyUnread(event.target.checked);
                    setKept(new Set());
                  }}
                />
                Solo sin leer
              </label>
              {unread.length > 0 && (
                <button type="button" className="ib-all" onClick={markAllRead}>
                  <CheckCheck aria-hidden="true" /> Marcar todo como leído
                </button>
              )}
            </div>
          </div>
          <EntryList
            key={`${tab}|${topic}|${q}|${onlyUnread}`}
            list={list}
            today={currentDate}
            selectedKey={selected?.key}
            showSource={tab === "todo"}
            empty={
              inTab.length
                ? onlyUnread && !q && topic === "all"
                  ? "Lo has leído todo."
                  : "Ningún mensaje coincide con lo que buscas."
                : EMPTY[tab]
            }
            onOpen={open}
          />
        </section>

        <section className="cp-rows ib-read" aria-label="Mensaje abierto">
          {selected ? (
            <EntryReader
              key={selected.key}
              entry={selected}
              save={save}
              place={`${index + 1} de ${list.length}`}
              onPrev={index > 0 ? () => open(list[index - 1]) : undefined}
              onNext={index < list.length - 1 ? () => open(list[index + 1]) : undefined}
              onClose={() => setSelectedKey(null)}
              onOpenMatch={setMatch}
              onNavigate={onNavigate}
            />
          ) : (
            <div className="ib-idle">
              <Mail aria-hidden="true" />
              <h2>
                {!inTab.length ? "Nada por aquí" : unreadHere ? "Elige un mensaje" : "Estás al día"}
              </h2>
              <p>
                {unreadHere
                  ? `Tienes ${plural(unreadHere, "mensaje", "mensajes")} sin leer.`
                  : inTab.length
                    ? "No te queda nada por leer."
                    : "Todavía no ha llegado ningún mensaje."}
              </p>
            </div>
          )}
        </section>
      </div>
      {match && <MatchStatsModal fixture={match} onClose={() => setMatch(null)} />}
    </CompetitionPage>
  );
}

function EntryList({
  list,
  today,
  selectedKey,
  showSource,
  empty,
  onOpen,
}: {
  list: InboxEntry[];
  today: string;
  selectedKey?: string;
  showSource: boolean;
  empty: string;
  onOpen: (entry: InboxEntry) => void;
}) {
  const { visible, more } = useMore(list, 25);
  if (!list.length) return <HistoryNote>{empty}</HistoryNote>;
  const periods = [...new Set(visible.map((entry) => inboxPeriod(entry.date, today)))];
  return (
    <>
      {periods.map((period) => (
        <div key={period}>
          <h3 className="ib-period">{period}</h3>
          <ul>
            {visible
              .filter((entry) => inboxPeriod(entry.date, today) === period)
              .map((entry) => (
                <li key={entry.key}>
                  <button
                    type="button"
                    className="ib-row"
                    data-key={entry.key.replace(/"/g, "")}
                    data-tone={entry.tone}
                    data-unread={!entry.read || undefined}
                    aria-current={entry.key === selectedKey || undefined}
                    aria-label={`${entry.read ? "" : "Sin leer. "}${entry.title}. ${entry.text}`}
                    onClick={() => onOpen(entry)}
                  >
                    <EntryFace entry={entry} size={42} />
                    <span className="ib-row__main">
                      <span className="ib-row__title">{entry.title}</span>
                      <span className="ib-row__text">{entry.text}</span>
                      <span className="ib-row__topic">
                        {showSource && entry.source !== "club"
                          ? SOURCE[entry.source].label
                          : entry.topic}
                      </span>
                    </span>
                    <time dateTime={entry.date}>{shortDate(entry.date).replace(/^\S+ /, "")}</time>
                  </button>
                </li>
              ))}
          </ul>
        </div>
      ))}
      {more}
    </>
  );
}

/** Imagen grande del mensaje: marcador, traspaso, dinero o jugador. */
function EntryStage({ entry }: { entry: InboxEntry }) {
  const { event, player, teamIds } = entry;
  const [from, to] = teamIds;
  if (event?.type === "match" && from && to)
    return (
      <div className="ib-stage">
        <span className="ib-club">
          <ClubCrest id={from} size={76} />
          {clubName(from)}
        </span>
        <strong className="ib-score">
          {event.data.homeGoals ?? 0}–{event.data.awayGoals ?? 0}
        </strong>
        <span className="ib-club">
          <ClubCrest id={to} size={76} />
          {clubName(to)}
        </span>
      </div>
    );
  const moves = entry.source === "mercado" || event?.type === "transfer";
  return (
    <div className="ib-stage">
      {moves && from && (
        <span className="ib-club">
          <ClubCrest id={from} size={58} />
          {clubName(from)}
        </span>
      )}
      {moves && from && player && <ArrowRight aria-hidden="true" />}
      {player ? (
        <EntryFace entry={entry} size={124} />
      ) : entry.mark ? (
        <TitleLogo title={entry.mark} className="h-24 w-24" />
      ) : (
        !moves && <EntryFace entry={entry} size={92} />
      )}
      {moves && to && <ArrowRight aria-hidden="true" />}
      {moves && to && (
        <span className="ib-club">
          <ClubCrest id={to} size={58} />
          {clubName(to)}
        </span>
      )}
      {!moves && player && entry.mark && <TitleLogo title={entry.mark} className="h-16 w-16" />}
      {entry.amount != null && entry.amount > 0 && (
        <strong className="ib-amount">
          {entry.topic === "Ingresos" ? (entry.tone === "bad" ? "−" : "+") : ""}
          {formatMillions(entry.amount)}
        </strong>
      )}
    </div>
  );
}

function EntryReader({
  entry,
  save,
  place,
  onPrev,
  onNext,
  onClose,
  onOpenMatch,
  onNavigate,
}: {
  entry: InboxEntry;
  save: SaveGame;
  place: string;
  onPrev?: () => void;
  onNext?: () => void;
  onClose: () => void;
  onOpenMatch: (fixture: Fixture) => void;
  onNavigate?: NewsCenterNavigate;
}) {
  const [showPlayer, setShowPlayer] = useState(false);
  const playerStats = usePlayersStore((state) => state.stats);
  const playerId = entry.player?.id;
  const player = playerId ? (dynamicFcPlayerById(playerId) ?? fcPlayerById(playerId)) : undefined;
  const fixture = useMemo(() => {
    const ids = entry.fixtureId;
    const { event } = entry;
    if (!ids && event?.type !== "match") return null;
    return (
      clubMatches(save, teamById(save.myTeamId)).played.find(({ fixture: item }) =>
        ids
          ? item.id === ids
          : item.homeId === event?.data.homeId &&
            item.awayId === event?.data.awayId &&
            item.date === event?.date,
      )?.fixture ?? null
    );
  }, [entry, save]);
  const { action } = entry;

  return (
    <article data-tone={entry.tone}>
      <header className="ib-read__bar">
        <button type="button" className="ib-back" onClick={onClose}>
          <ArrowLeft aria-hidden="true" /> Buzón
        </button>
        <span>{place}</span>
        <button type="button" onClick={onPrev} disabled={!onPrev} aria-label="Mensaje anterior">
          <ChevronUp aria-hidden="true" />
        </button>
        <button type="button" onClick={onNext} disabled={!onNext} aria-label="Mensaje siguiente">
          <ChevronDown aria-hidden="true" />
        </button>
      </header>
      <EntryStage entry={entry} />
      <div className="ib-read__body">
        <p className="ib-read__meta">
          <b>{entry.topic}</b> {longDay(entry.date)}
        </p>
        <h2>{entry.title}</h2>
        {entry.text.split("\n").map((paragraph) => (
          <p key={paragraph}>{paragraph}</p>
        ))}
      </div>
      {fixture && (
        <div className="ib-read__match">
          <FixtureRow
            fixture={fixture}
            myTeamId={save.myTeamId}
            showMine={false}
            onOpen={onOpenMatch}
          />
        </div>
      )}
      {(action || player) && (
        <footer className="ib-read__actions">
          {action && onNavigate && (
            <button
              type="button"
              className="ct-btn ct-btn--primary"
              onClick={() => onNavigate(action.to, action.search)}
            >
              {action.label}
            </button>
          )}
          {player && (
            <button
              type="button"
              className="ct-btn ct-btn--ghost"
              onClick={() => setShowPlayer(true)}
            >
              Ver ficha de {player.Name}
            </button>
          )}
        </footer>
      )}
      {showPlayer && player && (
        <PlayerDetailDialog
          open
          onClose={() => setShowPlayer(false)}
          player={player}
          team={resolveCurrentPlayerClub(playerId!).team}
          stats={playerStats[playerId!]}
          privateMode={false}
          fixtures={[]}
          myTeamId={save.myTeamId}
          showMorale={false}
        />
      )}
    </article>
  );
}
