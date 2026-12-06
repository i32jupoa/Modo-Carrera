import { useRef } from "react";
import { ArrowUpDown, MessageCircle, Search, SearchX, X } from "lucide-react";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { MoodFace } from "@/components/MoodFace";
import { faceUrl } from "@/lib/playerFaces";
import { posShort } from "@/components/squad/squadUtils";
import {
  CHAT_NOTICE_LABEL,
  CHAT_SORT_LABEL,
  CHAT_TAB_LABEL,
  KIND_LABEL,
  KIND_TONE,
  relativeDay,
  type ChatEntry,
  type ChatNotice,
  type ChatSort,
  type ChatTab,
} from "./chatUtils";

export function ConversationList({
  entries,
  total,
  tabCounts,
  today,
  selectedId,
  onOpen,
  query,
  onQuery,
  tab,
  onTab,
  sort,
  onSort,
  notice,
  onClearNotice,
}: {
  /** Ya filtradas y ordenadas: primero las que esperan respuesta. */
  entries: ChatEntry[];
  total: number;
  tabCounts: Record<ChatTab, number>;
  today: string;
  selectedId: string | null;
  onOpen: (playerId: string, showThread: boolean) => void;
  query: string;
  onQuery: (value: string) => void;
  tab: ChatTab;
  onTab: (tab: ChatTab) => void;
  sort: ChatSort;
  onSort: (sort: ChatSort) => void;
  notice: ChatNotice | null;
  onClearNotice: () => void;
}) {
  const rowRefs = useRef(new Map<string, HTMLButtonElement>());
  const awaiting = entries.filter((e) => e.awaiting);
  const rest = entries.filter((e) => !e.awaiting);

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    if (!entries.length) return;
    event.preventDefault();
    const index = entries.findIndex((e) => e.player.id === selectedId);
    const step = event.key === "ArrowDown" ? 1 : -1;
    const next = index < 0 ? 0 : Math.max(0, Math.min(entries.length - 1, index + step));
    const id = entries[next].player.id;
    onOpen(id, false);
    rowRefs.current.get(id)?.focus();
  };

  const renderRow = (entry: ChatEntry) => {
    const { player, row, last, kind, unread } = entry;
    const position = row.positions[0] ? posShort(row.positions[0]) : "";
    return (
      <li key={player.id}>
        <button
          ref={(node) => {
            if (node) rowRefs.current.set(player.id, node);
            else rowRefs.current.delete(player.id);
          }}
          type="button"
          className="ch-row"
          data-unread={unread > 0 || undefined}
          aria-current={selectedId === player.id || undefined}
          onClick={() => onOpen(player.id, true)}
        >
          <PlayerFace
            name={player.name}
            image={faceUrl(player.id, player.cardImage)}
            role={roleFromPosition(player.positions?.[0] ?? "")}
            size={44}
            showRing={false}
          />
          <span className="ch-row__main">
            <span className="ch-row__top">
              <span className="ch-row__name">{player.name}</span>
              <span className="ch-row__date">{last ? relativeDay(last.date, today) : ""}</span>
            </span>
            <span className="ch-row__preview">
              {last?.sender === "manager" ? "Tú: " : ""}
              {last?.text ?? "Nueva conversación"}
            </span>
            <span className="ch-row__meta">
              <span className="ch-pos" data-line={row.line}>
                {position}
              </span>
              {kind && (
                <span className="ch-chip" data-tone={KIND_TONE[kind]}>
                  {KIND_LABEL[kind]}
                </span>
              )}
              <span className="ch-row__right">
                <MoodFace morale={row.morale} size={15} />
                {unread > 0 && (
                  <span className="ch-badge" aria-label={`${unread} mensajes sin leer`}>
                    {unread}
                  </span>
                )}
              </span>
            </span>
          </span>
        </button>
      </li>
    );
  };

  return (
    <div className="ch-list">
      <div className="ch-list__tools">
        <div className="sq-toolbar__row">
          <label className="sq-search">
            <Search aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(event) => onQuery(event.target.value)}
              placeholder="Buscar…"
              aria-label="Buscar conversaciones por jugador"
            />
            {query && (
              <button type="button" onClick={() => onQuery("")} aria-label="Borrar búsqueda">
                <X />
              </button>
            )}
          </label>
          <label className="sq-sort">
            <ArrowUpDown aria-hidden="true" />
            <select
              value={sort}
              onChange={(event) => onSort(event.target.value as ChatSort)}
              aria-label="Ordenar conversaciones"
            >
              {(Object.keys(CHAT_SORT_LABEL) as ChatSort[]).map((key) => (
                <option key={key} value={key}>
                  {CHAT_SORT_LABEL[key]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="ch-seg" role="group" aria-label="Filtrar conversaciones">
          {(Object.keys(CHAT_TAB_LABEL) as ChatTab[]).map((key) => (
            <button key={key} type="button" aria-pressed={tab === key} onClick={() => onTab(key)}>
              {CHAT_TAB_LABEL[key]}
              <span>{tabCounts[key]}</span>
            </button>
          ))}
        </div>
        {notice && (
          <button type="button" className="ch-filter" onClick={onClearNotice}>
            {CHAT_NOTICE_LABEL[notice]} <X aria-hidden="true" />
            <span className="sr-only">Quitar filtro</span>
          </button>
        )}
      </div>

      <div className="ch-list__scroll" onKeyDown={onKeyDown}>
        {entries.length === 0 ? (
          <div className="ct-empty ch-empty">
            <span className="ct-empty__icon" aria-hidden="true">
              {total === 0 ? (
                <MessageCircle className="h-5 w-5" />
              ) : (
                <SearchX className="h-5 w-5" />
              )}
            </span>
            <div>
              <p className="ct-empty__title">
                {total === 0 ? "Todavía no hay conversaciones" : "Nada que coincida"}
              </p>
              <p className="ct-empty__text">
                {total === 0
                  ? "Los jugadores pueden escribirte en los días sin partido cuando tengan algo que hablar contigo."
                  : "Prueba con otro nombre o quita los filtros."}
              </p>
            </div>
          </div>
        ) : (
          <>
            {awaiting.length > 0 && (
              <>
                <h2 className="ch-section">Requieren respuesta · {awaiting.length}</h2>
                <ul>{awaiting.map(renderRow)}</ul>
              </>
            )}
            {rest.length > 0 && (
              <>
                {awaiting.length > 0 && <h2 className="ch-section">Contestadas · {rest.length}</h2>}
                <ul>{rest.map(renderRow)}</ul>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
