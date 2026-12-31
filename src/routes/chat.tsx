import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { MessageCircle, MessagesSquare, Users } from "lucide-react";
import { loadSave, saveSaveWithRetry, type SaveGame } from "@/lib/store";
import { initSaveStorage } from "@/lib/saveStorage";
import { TEAMS, teamById } from "@/data/teams";
import { usePlayersStore } from "@/store/playersStore";
import { useNotificationsStore } from "@/store/notificationsStore";
import { getCalledUpPlayers } from "@/lib/academy/academyRuntime";
import { getPlayer } from "@/lib/transfers";
import {
  answerMailboxMessage,
  createEmptyMailbox,
  ensureMailboxConversation,
  findNextUserFixture,
  getMailboxResponseOptions,
  markMailboxConversationRead,
  MAILBOX_CONFIG,
  type MailboxResponseOption,
  sendFreeformMailboxMessage,
} from "@/lib/mailbox";
import { usePlayersReady } from "@/components/PlayersLoading";
import { RoomBackdrop } from "@/components/RoomBackdrop";
import { PlayerDetailDialog } from "@/components/PlayerDetailDialogLazy";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { buildSquadRow, type SquadRow } from "@/components/squad/squadUtils";
import { ChatHeader } from "@/components/chat/ChatHeader";
import { ChatNotices } from "@/components/chat/ChatNotices";
import { ConversationList } from "@/components/chat/ConversationList";
import { ConversationThread } from "@/components/chat/ConversationThread";
import { ReplyBar } from "@/components/chat/ReplyBar";
import { PlayerPanel } from "@/components/chat/PlayerPanel";
import { LockerRoomSummary } from "@/components/chat/LockerRoomSummary";
import {
  buildChatEntry,
  CHAT_SORT_LABEL,
  CHAT_TAB_LABEL,
  compareEntries,
  foldText,
  matchesChatNotice,
  matchesChatTab,
  rivalName,
  type ChatEntry,
  type ChatNotice,
  type ChatSort,
  type ChatTab,
} from "@/components/chat/chatUtils";

export const Route = createFileRoute("/chat")({ component: ChatPage });

const CHAT_ROOM_IMAGE = "/chat/vestuario.webp";
const SORT_KEYS = Object.keys(CHAT_SORT_LABEL) as ChatSort[];
const TEAM_NAMES = new Map(TEAMS.map((team) => [team.id, team.name]));

type ChatRecentMatchContext = NonNullable<
  import("@/lib/playerChatLocal").PlayerChatSeasonContext["recentMatch"]
>;

/** Busca el último partido en el que el jugador aparece en el acta guardada. */
function findRecentPlayerMatchContext(
  save: SaveGame,
  playerId: string,
  teamId: string,
  currentDate: string,
): ChatRecentMatchContext | undefined {
  const fixtures: any[] = [];
  const addLists = (value: unknown) => {
    if (Array.isArray(value)) fixtures.push(...value);
    else if (value && typeof value === "object") {
      for (const list of Object.values(value as Record<string, unknown>)) {
        if (Array.isArray(list)) fixtures.push(...list);
      }
    }
  };
  addLists(save.fixtures);
  addLists(save.cupFixtures);
  addLists(save.uclFixtures);
  addLists(save.uelFixtures);
  addLists(save.ueclFixtures);
  addLists((save.ucl as any)?.fixtures);

  const unique = new Map<string, any>();
  for (const fixture of fixtures) {
    if (!fixture?.result || !fixture?.date || String(fixture.date) > currentDate) continue;
    if (fixture.homeId !== teamId && fixture.awayId !== teamId) continue;
    unique.set(
      String(fixture.id ?? `${fixture.date}:${fixture.homeId}:${fixture.awayId}`),
      fixture,
    );
  }
  const ordered = [...unique.values()].sort((a, b) => String(b.date).localeCompare(String(a.date)));

  for (const fixture of ordered) {
    const result = fixture.result as any;
    const playerIdIn = (entry: any) =>
      String(entry?.id ?? entry?.playerId ?? entry ?? "") === playerId;
    const lineups = [
      result.homeStartingLineup,
      result.awayStartingLineup,
      result.homeLineup,
      result.awayLineup,
      result.homeFinalLineup,
      result.awayFinalLineup,
      result.ratings,
    ].flatMap((list: any) => (Array.isArray(list) ? list : []));
    const substitutions = Array.isArray(result.substitutions) ? result.substitutions : [];
    const cards = Array.isArray(result.cards) ? result.cards : [];
    const appeared =
      lineups.some(playerIdIn) ||
      substitutions.some(
        (item: any) =>
          String(item?.playerOutId ?? "") === playerId ||
          String(item?.playerInId ?? "") === playerId,
      ) ||
      cards.some((card: any) => String(card?.playerId ?? "") === playerId);
    if (!appeared) continue;

    const sentOff = cards.find(
      (card: any) =>
        String(card?.playerId ?? "") === playerId &&
        (card?.cardType === "red" || card?.isSecondYellow === true),
    );
    const opponentId = fixture.homeId === teamId ? fixture.awayId : fixture.homeId;
    return {
      date: String(fixture.date),
      opponent: TEAM_NAMES.get(String(opponentId)),
      played: true,
      ...(sentOff
        ? {
            redCard: {
              minute: Number.isFinite(Number(sentOff.minute)) ? Number(sentOff.minute) : undefined,
              reason: typeof sentOff.reason === "string" ? sentOff.reason : undefined,
              secondYellow: sentOff.isSecondYellow === true,
            },
          }
        : {}),
    };
  }
  return undefined;
}

/** Copia superficial para que React vea el cambio aunque la partida venga de caché. */
function readSave(): SaveGame | null {
  const save = loadSave();
  return save ? { ...save } : null;
}

function readSort(): ChatSort {
  if (typeof window === "undefined") return "recent";
  const value = window.localStorage.getItem("chat.sort") as ChatSort | null;
  return value && SORT_KEYS.includes(value) ? value : "recent";
}

function ChatSkeleton() {
  return (
    <div className="ct-page ch-page" aria-busy="true">
      <div className="ct-shell">
        <span className="sr-only">Cargando el chat…</span>
        <div className="ch-skeleton ch-skeleton--head" />
        <div className="ch-skeleton ch-skeleton--notices" />
        <div className="ch-skeleton ch-skeleton--desk" />
      </div>
    </div>
  );
}

function ChatPage() {
  const { loading } = usePlayersReady();
  const [save, setSave] = useState<SaveGame | null | undefined>(undefined);
  const myTeamId = save?.myTeamId ?? "";
  const currentDate = usePlayersStore((s) => s.currentDate);
  const stats = usePlayersStore((s) => s.stats);
  const rosterIds = usePlayersStore((s) => s.rosterIds);
  const storeFixtures = usePlayersStore((s) => s.fixtures);
  const squad = usePlayersStore((s) => s.getSimSquad(myTeamId));
  const markMailboxRead = useNotificationsStore((s) => s.markMailboxRead);
  const mailboxNotifications = useNotificationsStore((s) => s.counts.mailbox);

  const [view, setView] = useState<"chats" | "room">("chats");
  const [query, setQuery] = useState("");
  const [tab, setTab] = useState<ChatTab>("all");
  const [notice, setNotice] = useState<ChatNotice | null>(null);
  const [sort, setSort] = useState<ChatSort>(readSort);
  const [selectedPlayerId, setSelectedPlayerId] = useState<string | null>(null);
  const [openTick, setOpenTick] = useState(0);
  const [mobileChat, setMobileChat] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [profileId, setProfileId] = useState<string | null>(null);
  const [typing, setTyping] = useState(false);

  // La partida se relee al pasar de día o al llegar un mensaje.
  // Tras recargar, la partida puede estar aún llegando desde IndexedDB.
  useEffect(() => {
    let alive = true;
    const now = readSave();
    if (now) setSave(now);
    else void initSaveStorage().then(() => alive && setSave(readSave()));
    return () => {
      alive = false;
    };
  }, [currentDate, mailboxNotifications]);

  useEffect(() => {
    window.localStorage.setItem("chat.sort", sort);
  }, [sort]);

  const mailbox = save?.mailbox;
  const promises = useMemo(() => mailbox?.promises ?? [], [mailbox]);

  const suspended = useMemo(
    () =>
      new Map(
        (save?.suspensions?.[myTeamId] ?? [])
          .filter((s) => (s.matchdaysRemaining ?? 0) > 0)
          .map((s) => [s.playerId, s.matchdaysRemaining]),
      ),
    [save, myTeamId],
  );

  const rows = useMemo<SquadRow[]>(() => {
    if (!myTeamId || loading) return [];
    const ids = new Set(squad.map((p) => p.id));
    const fcSquad = [
      ...usePlayersStore.getState().getFcSquadByTeamId(myTeamId),
      ...getCalledUpPlayers(myTeamId),
    ];
    const seen = new Set<string>();
    const out: SquadRow[] = [];
    for (const fc of fcSquad) {
      const id = String(fc.ID);
      if (!ids.has(id) || seen.has(id)) continue;
      seen.add(id);
      out.push(
        buildSquadRow(fc, stats[id], {
          listed: !!getPlayer(id)?.transferListed,
          suspendedMatches: suspended.get(id) ?? 0,
          currentDate,
        }),
      );
    }
    return out;
  }, [myTeamId, loading, squad, stats, rosterIds, suspended, currentDate]);

  const playerMap = useMemo(() => new Map(squad.map((player) => [player.id, player])), [squad]);

  const entries = useMemo<ChatEntry[]>(() => {
    const rowMap = new Map(rows.map((row) => [row.id, row]));
    return (mailbox?.conversations ?? []).flatMap((conversation) => {
      const player = playerMap.get(conversation.playerId);
      const row = rowMap.get(conversation.playerId);
      return player && row ? [buildChatEntry(conversation, player, row, promises)] : [];
    });
  }, [mailbox, playerMap, rows, promises]);

  const noticeCounts = useMemo(() => {
    const counts: Record<ChatNotice, number> = {
      unread: 0,
      awaiting: 0,
      wantsOut: 0,
      minutes: 0,
      promises: 0,
      injured: 0,
      positive: 0,
    };
    for (const entry of entries) {
      for (const key of Object.keys(counts) as ChatNotice[]) {
        if (matchesChatNotice(entry, key)) counts[key]++;
      }
    }
    return counts;
  }, [entries]);

  const filtered = useMemo(() => {
    const q = foldText(query);
    return entries
      .filter((e) => !notice || matchesChatNotice(e, notice))
      .filter((e) => !q || foldText(e.player.name).includes(q))
      .sort((a, b) => compareEntries(a, b, sort));
  }, [entries, notice, query, sort]);

  const tabCounts = useMemo(
    () =>
      Object.fromEntries(
        (Object.keys(CHAT_TAB_LABEL) as ChatTab[]).map((key) => [
          key,
          filtered.filter((e) => matchesChatTab(e, key)).length,
        ]),
      ) as Record<ChatTab, number>,
    [filtered],
  );

  // En pantalla (y para ↑ ↓): primero las que esperan respuesta.
  const shown = useMemo(() => {
    const inTab = filtered.filter((e) => matchesChatTab(e, tab));
    return [...inTab.filter((e) => e.awaiting), ...inTab.filter((e) => !e.awaiting)];
  }, [filtered, tab]);

  const selected = entries.find((e) => e.player.id === selectedPlayerId) ?? null;

  useEffect(() => {
    if (selectedPlayerId || shown.length === 0) return;
    // No abrimos automáticamente una conversación que tenga mensajes sin leer:
    // el aviso debe permanecer visible hasta que el entrenador la abra.
    const firstRead = shown.find((e) => e.unread <= 0);
    if (firstRead) setSelectedPlayerId(firstRead.player.id);
  }, [shown, selectedPlayerId]);

  useEffect(() => {
    if (!selectedPlayerId) return;
    const latest = loadSave();
    const conversation = latest?.mailbox?.conversations.find(
      (c) => c.playerId === selectedPlayerId,
    );
    if (!latest?.mailbox || !conversation || conversation.unreadCount <= 0) return;
    const next = {
      ...latest,
      mailbox: markMailboxConversationRead(latest.mailbox, selectedPlayerId),
    };
    saveSaveWithRetry(next);
    setSave(next);
    markMailboxRead();
    setTyping(true);
  }, [selectedPlayerId, openTick]);

  useEffect(() => {
    if (!typing) return;
    const timer = window.setTimeout(() => setTyping(false), MAILBOX_CONFIG.typingDelayMs);
    return () => window.clearTimeout(timer);
  }, [typing, selectedPlayerId]);

  // Esc vuelve a la lista (los cuadros de diálogo gestionan su propio Esc).
  useEffect(() => {
    if (drawer || profileId) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      setMobileChat(false);
      window.requestAnimationFrame(() =>
        document.querySelector<HTMLButtonElement>('.ch-row[aria-current="true"]')?.focus(),
      );
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer, profileId]);

  const allFixtures = useMemo(
    () =>
      save
        ? [
            ...(save.fixtures?.[save.myLeague] ?? []),
            ...Object.values(save.cupFixtures ?? {}).flat(),
            ...(save.uclFixtures ?? []),
            ...(save.uelFixtures ?? []),
            ...(save.ueclFixtures ?? []),
          ]
        : [],
    [save],
  );
  const fixtureById = useMemo(() => new Map(allFixtures.map((f) => [f.id, f])), [allFixtures]);
  const nextFixture = useMemo(
    () => findNextUserFixture(allFixtures, myTeamId, currentDate),
    [allFixtures, myTeamId, currentDate],
  );

  const selectedPromises = useMemo(
    () => promises.filter((p) => p.playerId === selectedPlayerId),
    [promises, selectedPlayerId],
  );

  if (save === undefined || loading) return <ChatSkeleton />;
  if (!save) {
    return (
      <div className="ct-page ch-page">
        <div className="ct-shell">
          <div className="ct-card ct-card__body ct-empty">
            <span className="ct-empty__icon" aria-hidden="true">
              <MessageCircle className="h-5 w-5" />
            </span>
            <div>
              <p className="ct-empty__title">No hay una partida cargada</p>
              <p className="ct-empty__text">
                Carga o empieza una carrera para hablar con tu plantilla.
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const team = teamById(save.myTeamId);
  const rivalFor = (fixtureId: string) =>
    rivalName(fixtureById.get(fixtureId), myTeamId, TEAM_NAMES);
  const nextRival = rivalName(nextFixture, myTeamId, TEAM_NAMES);
  const pendingPromises = promises.filter(
    (p) => p.status === "pending" && playerMap.has(p.playerId),
  );
  const lastMessage = selected?.last;
  const options =
    selected && lastMessage?.sender === "player" && lastMessage.requiresResponse !== false
      ? getMailboxResponseOptions(
          lastMessage,
          selected.player,
          nextFixture,
          TEAM_NAMES,
          currentDate,
        )
      : [];

  const openConversation = (playerId: string, showThread: boolean) => {
    const latest = loadSave() ?? save;
    const hadConversation =
      latest?.mailbox?.conversations.some((conversation) => conversation.playerId === playerId) ??
      false;
    if (latest) {
      const mailboxState = ensureMailboxConversation(
        latest.mailbox ?? createEmptyMailbox(),
        playerId,
        currentDate,
      );
      if (mailboxState !== latest.mailbox) {
        const nextSave = { ...latest, mailbox: mailboxState };
        saveSaveWithRetry(nextSave);
        setSave(nextSave);
      }
    }
    if (!hadConversation) {
      setView("chats");
      setNotice(null);
      setTab("all");
      setQuery("");
    }
    if (playerId !== selectedPlayerId) setTyping(false);
    setSelectedPlayerId(playerId);
    setOpenTick((n) => n + 1);
    if (showThread) setMobileChat(true);
  };

  const sendResponse = (option: MailboxResponseOption) => {
    const latest = loadSave();
    if (!selected || !lastMessage || lastMessage.sender !== "player" || !latest) return;
    const { player } = selected;
    const next = answerMailboxMessage(
      latest.mailbox ?? createEmptyMailbox(),
      player,
      lastMessage,
      option.id,
      currentDate,
      option.id === "promise" ? nextFixture : undefined,
      TEAM_NAMES,
      option.label,
    );
    if (!next.applied) {
      setSave({ ...latest });
      return;
    }
    const stat = stats[player.id];
    if (stat) {
      const morale = Math.max(0, Math.min(100, Math.round((stat.morale ?? 70) + next.moraleDelta)));
      usePlayersStore.setState({ stats: { ...stats, [player.id]: { ...stat, morale } } });
    }
    const nextSave = { ...latest, mailbox: next.state };
    saveSaveWithRetry(nextSave);
    setSave(nextSave);
  };

  const sendCustomMessage = (text: string) => {
    if (!selected || !text.trim()) return;
    const selectedPlayer = selected.player;
    const latest = loadSave() ?? save;
    if (!latest) return;
    const currentStats = usePlayersStore.getState().stats;
    const stat = currentStats[selectedPlayer.id];
    const mailbox = latest.mailbox ?? createEmptyMailbox();

    // El chat se genera íntegramente en local: no usa API, claves ni servicios externos.
    const result = sendFreeformMailboxMessage(
      mailbox,
      selectedPlayer,
      text,
      currentDate,
      stat?.morale ?? selected.row.morale,
      {
        goals: stat?.goals,
        assists: stat?.assists,
        appearances: stat?.appearances,
        redCards: stat?.redCards,
        yellowCards: stat?.yellowCards,
        recentMatch: findRecentPlayerMatchContext(
          latest,
          selectedPlayer.id,
          selectedPlayer.teamId,
          currentDate,
        ),
      },
    );
    if (!result.applied) return;
    if (stat) {
      const morale = Math.max(
        0,
        Math.min(100, Math.round((stat.morale ?? 70) + result.moraleDelta)),
      );
      usePlayersStore.setState({
        stats: { ...currentStats, [selectedPlayer.id]: { ...stat, morale } },
      });
    }
    const nextSave = { ...latest, mailbox: result.state };
    saveSaveWithRetry(nextSave);
    setSave(nextSave);
  };

  const panel = selected && (
    <PlayerPanel
      entry={selected}
      streaks={{
        notCalled: Number(stats[selected.player.id]?.satisfactionNotCalledStreak ?? 0),
        bench: Number(stats[selected.player.id]?.satisfactionBenchStreak ?? 0),
        missed: Number(stats[selected.player.id]?.satisfactionMissStreak ?? 0),
      }}
      nextMatch={
        nextFixture?.date && nextRival ? { rival: nextRival, date: nextFixture.date } : undefined
      }
      promises={selectedPromises}
      rivalFor={rivalFor}
      onOpenProfile={() => {
        setDrawer(false);
        setProfileId(selected.player.id);
      }}
    />
  );

  const profile = rows.find((r) => r.id === profileId) ?? null;
  const reasons = Object.fromEntries(rows.map((r) => [r.id, stats[r.id]?.satisfactionLastReason]));

  return (
    <div className="ct-page ch-page" data-thread={(mobileChat && view === "chats") || undefined}>
      <RoomBackdrop image={CHAT_ROOM_IMAGE} />
      <div className="ct-shell">
        <div className="ch-top">
          <ChatHeader
            team={team}
            season={save.season}
            stats={{
              conversations: entries.length,
              unread: entries.reduce((sum, e) => sum + e.unread, 0),
              awaiting: noticeCounts.awaiting,
              minutes: noticeCounts.minutes,
              promises: pendingPromises.length,
              morale: rows.length
                ? Math.round(rows.reduce((s, r) => s + r.morale, 0) / rows.length)
                : null,
            }}
          />
          <ChatNotices
            counts={noticeCounts}
            nextPromiseDate={pendingPromises.map((p) => p.fixtureDate).sort()[0]}
            active={notice}
            onToggle={(key) => {
              setView("chats");
              setTab("all");
              setNotice((current) => (current === key ? null : key));
            }}
          />
          <div className="ch-views" role="group" aria-label="Vista del chat">
            <button type="button" aria-pressed={view === "chats"} onClick={() => setView("chats")}>
              <MessagesSquare className="h-4 w-4" aria-hidden="true" /> Conversaciones
            </button>
            <button type="button" aria-pressed={view === "room"} onClick={() => setView("room")}>
              <Users className="h-4 w-4" aria-hidden="true" /> Vestuario
            </button>
          </div>
        </div>

        {view === "room" ? (
          <LockerRoomSummary
            rows={rows}
            reasons={reasons}
            promises={promises}
            chatIds={new Set(entries.map((e) => e.player.id))}
            onOpenChat={(id) => {
              setView("chats");
              setNotice(null);
              setTab("all");
              setQuery("");
              openConversation(id, true);
            }}
            onOpenProfile={setProfileId}
          />
        ) : (
          <div className="ch-desk ct-card ct-reveal" style={{ ["--i" as string]: 2 }}>
            <aside className="ch-col ch-col--list" aria-label="Conversaciones">
              <ConversationList
                entries={shown}
                players={squad}
                total={entries.length}
                tabCounts={tabCounts}
                today={currentDate}
                selectedId={selectedPlayerId}
                onOpen={openConversation}
                query={query}
                onQuery={setQuery}
                tab={tab}
                onTab={setTab}
                sort={sort}
                onSort={setSort}
                notice={notice}
                onClearNotice={() => setNotice(null)}
              />
            </aside>

            <section className="ch-col ch-col--thread" aria-label="Hilo de conversación">
              {selected ? (
                <ConversationThread
                  entry={selected}
                  today={currentDate}
                  promises={selectedPromises}
                  rivalFor={rivalFor}
                  typing={typing}
                  onBack={() => setMobileChat(false)}
                  onShowPlayer={() => setDrawer(true)}
                  footer={
                    <ReplyBar
                      key={`${selected.player.id}:${lastMessage?.id ?? ""}`}
                      options={options}
                      rival={nextRival}
                      replacesPromise={!!selected.pendingPromise}
                      onSend={sendResponse}
                      onSendCustom={sendCustomMessage}
                    />
                  }
                />
              ) : (
                <div className="ch-placeholder">
                  <div className="ct-empty">
                    <span className="ct-empty__icon" aria-hidden="true">
                      <MessageCircle className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="ct-empty__title">Selecciona una conversación</p>
                      <p className="ct-empty__text">
                        Aquí aparecerá lo que hables con tus jugadores.
                      </p>
                    </div>
                  </div>
                </div>
              )}
            </section>

            <aside className="ch-col ch-col--panel" aria-label="Ficha del jugador">
              {panel ?? (
                <p className="ch-muted ch-placeholder">La situación del jugador aparecerá aquí.</p>
              )}
            </aside>
          </div>
        )}
      </div>

      <Sheet open={drawer && !!selected} onOpenChange={setDrawer}>
        <SheetContent className="w-[min(22rem,92vw)] overflow-y-auto p-0">
          <SheetTitle className="sr-only">Ficha de {selected?.player.name}</SheetTitle>
          <SheetDescription className="sr-only">
            Situación del jugador, promesas y accesos.
          </SheetDescription>
          <div className="ct-page ch-drawer">{panel}</div>
        </SheetContent>
      </Sheet>

      <PlayerDetailDialog
        open={!!profile}
        onClose={() => setProfileId(null)}
        player={profile?.p ?? null}
        team={team}
        stats={profile ? stats[profile.id] : undefined}
        privateMode
        fixtures={storeFixtures}
        myTeamId={myTeamId}
        isListed={profile?.listed ?? false}
        suspendedMatches={profile?.suspendedMatches ?? 0}
      />
    </div>
  );
}
