import { useMemo, useRef, useState } from "react";
import { ArrowUpDown, MessageCircle, MessageSquarePlus, Search, SearchX, X } from "lucide-react";
import type { Player } from "@/data/players";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { MoodFace } from "@/components/MoodFace";
import { faceUrl } from "@/lib/playerFaces";
import { posShort } from "@/components/squad/squadUtils";
import {
  CHAT_NOTICE_LABEL,
  CHAT_SORT_LABEL,
  CHAT_TAB_LABEL,
  relativeDay,
  foldText,
  type ChatEntry,
  type ChatNotice,
  type ChatSort,
  type ChatTab,
} from "./chatUtils";

export function ConversationList({
  entries,
  players,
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
  players: Player[];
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
  const [newChatOpen, setNewChatOpen] = useState(false);
  const [newChatQuery, setNewChatQuery] = useState("");
  const selectableGroups = useMemo(() => {
    const query = foldText(newChatQuery);
    const positionOrder: Record<string, number> = {
      GK: 0,
      DFC: 10,
      LD: 11,
      LI: 12,
      MCD: 20,
      MC: 21,
      MCO: 22,
      MD: 23,
      MI: 24,
      ED: 30,
      EI: 31,
      DC: 32,
    };
    const groups = [
      { key: "GK", label: "Porteros", players: [] as Player[] },
      { key: "DEF", label: "Defensas", players: [] as Player[] },
      { key: "MID", label: "Centrocampistas", players: [] as Player[] },
      { key: "ATT", label: "Delanteros", players: [] as Player[] },
    ];

    for (const player of players) {
      if (query && !foldText(player.name).includes(query)) continue;
      const role = roleFromPosition(player.positions?.[0] ?? "");
      const group = groups.find((candidate) => candidate.key === role) ?? groups[3];
      group.players.push(player);
    }

    return groups
      .map((group) => ({
        ...group,
        players: group.players.sort((a, b) => {
          const aPosition = a.positions?.[0] ?? "";
          const bPosition = b.positions?.[0] ?? "";
          return (
            (positionOrder[aPosition] ?? 99) - (positionOrder[bPosition] ?? 99) ||
            a.name.localeCompare(b.name, "es")
          );
        }),
      }))
      .filter((group) => group.players.length > 0);
  }, [players, newChatQuery]);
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
    const { player, row, last, unread } = entry;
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
        <button
          type="button"
          className="ct-btn ct-btn--primary ch-new-chat"
          onClick={() => setNewChatOpen(true)}
        >
          <MessageSquarePlus className="h-4 w-4" aria-hidden="true" /> Nueva conversación
        </button>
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

      <Dialog open={newChatOpen} onOpenChange={setNewChatOpen}>
        <DialogContent className="ch-new-dialog max-w-md">
          <DialogHeader>
            <DialogTitle>Nueva conversación</DialogTitle>
            <DialogDescription>
              Elige a cualquier jugador de tu plantilla para abrir una conversación.
            </DialogDescription>
          </DialogHeader>
          <label className="sq-search ch-new-dialog__search">
            <Search aria-hidden="true" />
            <input
              type="search"
              value={newChatQuery}
              onChange={(event) => setNewChatQuery(event.target.value)}
              placeholder="Buscar jugador…"
              aria-label="Buscar jugador para iniciar un chat"
              autoFocus
            />
          </label>
          <div className="ch-new-dialog__players">
            {selectableGroups.length ? (
              selectableGroups.map((group) => (
                <section key={group.key} aria-label={group.label}>
                  <h3 className="ch-section">{group.label}</h3>
                  {group.players.map((player) => {
                    const primaryPosition = player.positions?.[0] ?? "";
                    return (
                      <button
                        key={player.id}
                        type="button"
                        className="ch-new-player"
                        onClick={() => {
                          onOpen(player.id, true);
                          setNewChatOpen(false);
                          setNewChatQuery("");
                        }}
                      >
                        <PlayerFace
                          name={player.name}
                          image={faceUrl(player.id, player.cardImage)}
                          role={roleFromPosition(primaryPosition)}
                          size={42}
                          showRing={false}
                        />
                        <span className="min-w-0 flex flex-col gap-0.5">
                          <span className="truncate">{player.name}</span>
                          <span className="text-[0.7rem] font-medium text-muted-foreground">
                            {primaryPosition ? posShort(primaryPosition) : "Sin posición"}
                          </span>
                        </span>
                        <MessageCircle className="h-4 w-4" aria-hidden="true" />
                      </button>
                    );
                  })}
                </section>
              ))
            ) : (
              <p className="ch-new-dialog__empty">
                No hay jugadores que coincidan con la búsqueda.
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>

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
                  ? "Pulsa «Nueva conversación» para escribir a cualquier jugador de tu plantilla, aunque todavía no exista una conversación."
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
