import { toast } from "sonner";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { loadSave, SaveGame } from "@/lib/store";
import { getCurrentSaveId } from "@/lib/savedGames";
import { teamById, getAllTeams, LeagueId, LEAGUES, leagueIdFromName } from "@/data/teams";
import type { Position } from "@/data/players";
import { TeamLogo } from "@/components/TeamLogo";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { LeagueLogo } from "@/components/LeagueLogo";
import { PlayersLoading, usePlayersReady } from "@/components/PlayersLoading";
import { RoomBackdrop } from "@/components/RoomBackdrop";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { usePlayersStore, FcPlayer, fcPlayerById, mapEaPosition } from "@/store/playersStore";
import {
  getPlayerAnnualWage,
  getPlayer,
  isPlayerSettled,
  canPlayerMoveAgain,
  hasRejectedDealFor,
  releaseClauseCanBePaid,
  summarize,
} from "@/lib/transfers";
import {
  availableHistoryYears,
  historyPeriodLabel,
  isHistoryFilterActive,
  matchesHistoryDate,
  matchesTransferHistory,
  type HistoryFilter,
  type HistoryOperationFilter,
  type HistoryWindowFilter,
  type HistoryYearFilter,
} from "@/lib/transfers/historyFilters";
import {
  ArrowDownUp,
  ArrowDownToLine,
  ArrowUpFromLine,
  ChevronDown,
  Handshake,
  Inbox,
  Info,
  LayoutGrid,
  LockKeyhole,
  Pin,
  Radar,
  Rows3,
  Search,
  SearchX,
  SlidersHorizontal,
  X,
} from "lucide-react";
import { useTransferMarket } from "@/hooks/useTransferMarket";
import { useUserMarket } from "@/hooks/useUserMarket";
import { NegotiationModal } from "@/components/market/NegotiationModal";
import { ALL_POS_CODES, buildPositions, POS_SHORT, type PosCode } from "@/lib/positions";
import { DealCard } from "@/components/market/DealCard";
import { MarketFeed } from "@/components/market/MarketFeed";
import { TransferHistoryCard } from "@/components/market/TransferHistoryCard";
import { NegotiationDetailsModal } from "@/components/market/NegotiationDetailsModal";
import { ScoutDossier } from "@/components/scouting/ScoutDossier";
import type { SquadMate } from "@/components/scouting/dossier";
import { MarketHeader } from "@/components/market/MarketHeader";
import { MarketBudgetCard } from "@/components/market/MarketBudgetCard";
import { MarketNav, type TabBadge } from "@/components/market/MarketNav";
import { MarketPlayerCards, MarketPlayerTable } from "@/components/market/MarketPlayerList";
import { OvrBadge } from "@/components/squad/SquadList";
import { LINE_META, LINE_ORDER } from "@/components/squad/squadUtils";
import {
  dealPriority,
  dealTone,
  formatMoney,
  isMarketTab,
  plural,
  ROLE_LABEL,
  type MarketRow,
  type MarketTab,
} from "@/components/market/marketUtils";
import { useNotificationsStore } from "@/store/notificationsStore";
import { getClubScout, scoutNameForEntry } from "@/lib/transfers";
import { FREE_AGENT_IMPORTANT_OVR } from "@/lib/transfers/constants";
import { userWageBudgetBounds } from "@/lib/transfers/SalaryBudget";
import { resolveCurrentPlayerClub } from "@/lib/playerClub";
import { daysIntoTransferWindow, transferWindowLengthDays } from "@/lib/transferWindows";
import type { ScoutingEntry, ScoutingReport, TransferRecord, UserDeal } from "@/lib/transfers";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/** Foto de fondo de la sección: la secretaría técnica del club. */
const MARKET_ROOM_IMAGE = "/mercado/secretaria.webp";

// Filter state: age/media are free numeric ranges and positions are multi-select.
type SortField = "ovr" | "age";
type SortOrder = "asc" | "desc";

type NumericFilterValue = number | "";
type ClubStatus = "all" | "free";
type ListView = "table" | "cards";

interface FilterState {
  line: Position | "all";
  positions: PosCode[];
  league: LeagueId | "all";
  team: string;
  clubStatus: ClubStatus;
  ageMin: NumericFilterValue;
  ageMax: NumericFilterValue;
  ratingMin: NumericFilterValue;
  ratingMax: NumericFilterValue;
  sortField: SortField;
  sortOrder: SortOrder;
}

interface FilterOption<T> {
  value: T;
  label: string;
}

const EMPTY_FILTERS: FilterState = {
  line: "all",
  positions: [],
  league: "all",
  team: "all",
  clubStatus: "all",
  ageMin: "",
  ageMax: "",
  ratingMin: "",
  ratingMax: "",
  sortField: "ovr",
  sortOrder: "desc",
};

const POSITION_OPTIONS: PosCode[] = ALL_POS_CODES;
const RESULT_LIMIT = 250;

const SORT_OPTIONS: Array<{ value: `${SortField}-${SortOrder}`; label: string }> = [
  { value: "ovr-desc", label: "Media: de mayor a menor" },
  { value: "ovr-asc", label: "Media: de menor a mayor" },
  { value: "age-asc", label: "Edad: más jóvenes primero" },
  { value: "age-desc", label: "Edad: más veteranos primero" },
];

/** Atajos de búsqueda frecuentes (solo usan datos públicos del jugador). */
const PRESETS: Array<{
  key: string;
  label: string;
  isActive: (f: FilterState) => boolean;
  apply: (f: FilterState, active: boolean) => FilterState;
}> = [
  {
    key: "free",
    label: "Agentes libres",
    isActive: (f) => f.clubStatus === "free",
    apply: (f, active) => ({
      ...f,
      clubStatus: active ? "all" : "free",
      league: "all",
      team: "all",
    }),
  },
  {
    key: "u21",
    label: "Sub-21",
    isActive: (f) => f.ageMin === "" && f.ageMax === 21,
    apply: (f, active) => ({ ...f, ageMin: "", ageMax: active ? "" : 21 }),
  },
  {
    key: "vet",
    label: "30 años o más",
    isActive: (f) => f.ageMin === 30 && f.ageMax === "",
    apply: (f, active) => ({ ...f, ageMin: active ? "" : 30, ageMax: "" }),
  },
  {
    key: "80",
    label: "Media 80+",
    isActive: (f) => f.ratingMin === 80 && f.ratingMax === "",
    apply: (f, active) => ({ ...f, ratingMin: active ? "" : 80, ratingMax: "" }),
  },
];

type MarketBadgeSection = "scouted" | "deals" | "offers";

const MARKET_BADGE_SEEN_PREFIX = "fcsim:market-badges:v1:";

function marketBadgeSeenKey(section: MarketBadgeSection): string | null {
  const saveId = getCurrentSaveId();
  return saveId ? `${MARKET_BADGE_SEEN_PREFIX}${saveId}:${section}` : null;
}

function readMarketBadgeSeen(section: MarketBadgeSection): Set<string> {
  if (typeof window === "undefined") return new Set();
  const key = marketBadgeSeenKey(section);
  if (!key) return new Set();
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(
      Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [],
    );
  } catch {
    return new Set();
  }
}

function writeMarketBadgeSeen(section: MarketBadgeSection, ids: string[]): void {
  if (typeof window === "undefined") return;
  const key = marketBadgeSeenKey(section);
  if (!key) return;
  try {
    const previous = readMarketBadgeSeen(section);
    for (const id of ids) previous.add(id);
    // Avoid unbounded growth while keeping enough history to distinguish
    // persistent operations from genuinely new ones.
    const compact = Array.from(previous).slice(-2000);
    window.localStorage.setItem(key, JSON.stringify(compact));
  } catch {
    // Las insignias son informativas; nunca deben bloquear el mercado.
  }
}

function unseenMarketBadgeCount(section: MarketBadgeSection, ids: string[]): number {
  const seen = readMarketBadgeSeen(section);
  return ids.reduce((count, id) => count + (seen.has(id) ? 0 : 1), 0);
}

function readPref<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  if (typeof window === "undefined") return fallback;
  try {
    const value = window.localStorage.getItem(key) as T | null;
    return value && allowed.includes(value) ? value : fallback;
  } catch {
    return fallback;
  }
}

// Helper to get all leagues with proper names and flags
function getLeaguesFromTeams(): FilterOption<LeagueId | "all">[] {
  const allLeagues = Object.values(LEAGUES);
  return [
    { value: "all", label: "Todas las ligas" },
    ...allLeagues.map((l) => ({
      value: l.id as LeagueId,
      label: `${l.flag} ${l.name}`,
    })),
  ];
}

// Helper to get teams for a specific league
function getTeamsForLeague(league: LeagueId | "all"): FilterOption<string>[] {
  if (league === "all") return [{ value: "all", label: "Todos los equipos" }];
  const teams = getAllTeams().filter((t) => t.league === league);
  return [
    { value: "all", label: "Todos los equipos" },
    ...teams.map((t) => ({ value: t.name, label: t.name })),
  ];
}

// Combined filter logic
function applyFilters(
  players: FcPlayer[],
  filters: FilterState,
  inRoster: Set<string>,
  searchQuery: string,
): FcPlayer[] {
  return players.filter((p) => {
    const id = String(p.ID);

    // Exclude players in user's roster
    if (inRoster.has(id)) return false;

    // Search query filter
    if (searchQuery && !p.Name.toLowerCase().includes(searchQuery)) return false;

    // Línea principal (botones rápidos POR/DEF/MED/DEL).
    if (filters.line !== "all" && mapEaPosition(p.Position) !== filters.line) return false;

    // Position filter: match any of the player's detailed positions or alternatives.
    if (filters.positions.length > 0) {
      const playerPositions = buildPositions(p.Position, p["Alternative positions"]);
      if (!playerPositions.some((position) => filters.positions.includes(position))) return false;
    }

    // Los filtros usan la afiliación viva del mercado; Team/League en el
    // dataset de jugadores son valores iniciales y pueden quedar obsoletos.
    const currentClub = resolveCurrentPlayerClub(id, p);
    if (filters.clubStatus === "free" && !currentClub.isFreeAgent) return false;

    if (filters.league !== "all") {
      const currentLeagueId =
        currentClub.team?.league ??
        (currentClub.leagueName ? leagueIdFromName(currentClub.leagueName) : "");
      if (currentLeagueId !== filters.league) return false;
    }

    if (filters.team !== "all" && currentClub.teamName !== filters.team) return false;

    // Age range filter
    if (filters.ageMin !== "" && p.Age < filters.ageMin) return false;
    if (filters.ageMax !== "" && p.Age > filters.ageMax) return false;

    // Rating range filter
    if (filters.ratingMin !== "" && p.OVR < filters.ratingMin) return false;
    if (filters.ratingMax !== "" && p.OVR > filters.ratingMax) return false;

    return true;
  });
}

export const Route = createFileRoute("/transfers")({
  // Permite llegar desde Equipos con ?q=nombre&player=id y abrir una sección
  // concreta con ?tab=offers (notificaciones, avisos de Plantilla…).
  // `q` NO lleva `?`: la implementación de abajo siempre devuelve string
  // (con "" de fallback), nunca undefined. `player` y `tab` sí son opcionales:
  // hay enlaces que navegan aquí pasando sólo `q`.
  validateSearch: (
    search: Record<string, unknown>,
  ): { q: string; player?: string; tab?: MarketTab } => ({
    q: typeof search.q === "string" ? search.q : "",
    player: typeof search.player === "string" ? search.player : "",
    tab: isMarketTab(search.tab) ? search.tab : undefined,
  }),
  component: TransfersPage,
});

function isLoanOffer(deal: UserDeal): boolean {
  return (
    deal.offer.type === "loan" ||
    deal.offer.type === "loan-option" ||
    deal.offer.type === "loan-obligation"
  );
}

function groupIncomingOffersByPlayer(deals: UserDeal[]): Array<[string, UserDeal[]]> {
  const groups = new Map<string, UserDeal[]>();
  for (const deal of deals) {
    const key = deal.playerId || deal.playerName;
    const current = groups.get(key);
    if (current) current.push(deal);
    else groups.set(key, [deal]);
  }
  return Array.from(groups.entries());
}

function TransfersPage() {
  const navigate = useNavigate();
  const { q: initialQuery, player: initialPlayerId, tab: urlTab } = Route.useSearch();
  const { loading, ready } = usePlayersReady();
  const budget = usePlayersStore((s) => s.budget);
  const wageBudget = usePlayersStore((s) => s.wageBudget);
  const wageBill = usePlayersStore((s) => s.wageBill);
  const setWageBudget = usePlayersStore((s) => s.setWageBudget);
  const totalEconomicBudget = budget;
  const myTeamId = usePlayersStore((s) => s.myTeamId);
  const currentDate = usePlayersStore((s) => s.currentDate);
  const playerStats = usePlayersStore((s) => s.stats);
  const transferBudget = Math.max(0, totalEconomicBudget - wageBudget);
  const wageRoom = Math.max(0, wageBudget - wageBill);
  const wageBudgetRange = userWageBudgetBounds(totalEconomicBudget, wageBill, wageBudget);
  const rawPlayers = useMemo(
    () => usePlayersStore.getState().getRawPlayers?.() || [],
    [playerStats, currentDate],
  );
  const setMyTeam = usePlayersStore((s) => s.setMyTeam);
  const rosterIds = usePlayersStore((s) => s.rosterIds);
  const { isMarketOpen, windowLabel } = useTransferMarket();
  const market = useUserMarket(ready);

  const pinnedIncomingDeals = useMemo(
    () =>
      market.incoming
        .filter((deal) => deal.pinnedAt !== undefined)
        .slice()
        .sort((a, b) => (a.pinnedAt ?? 0) - (b.pinnedAt ?? 0) || a.id.localeCompare(b.id)),
    [market.incoming],
  );
  const unpinnedIncomingDeals = useMemo(
    () => market.incoming.filter((deal) => deal.pinnedAt === undefined),
    [market.incoming],
  );
  const incomingTransferGroups = useMemo(
    () => groupIncomingOffersByPlayer(unpinnedIncomingDeals.filter((deal) => !isLoanOffer(deal))),
    [unpinnedIncomingDeals],
  );
  const incomingLoanGroups = useMemo(
    () => groupIncomingOffersByPlayer(unpinnedIncomingDeals.filter((deal) => isLoanOffer(deal))),
    [unpinnedIncomingDeals],
  );

  const [save, setSave] = useState<SaveGame | null>(null);
  const [search, setSearch] = useState(initialQuery);
  const [showFilters, setShowFilters] = useState(false);
  const [positionPickerOpen, setPositionPickerOpen] = useState(false);
  const [tab, setTab] = useState<MarketTab>(urlTab ?? "market");
  // En pantallas estrechas la vista por defecto es Tarjetas; si ya elegiste una, se respeta.
  const [view, setView] = useState<ListView>(() =>
    readPref(
      "market.view",
      ["table", "cards"] as const,
      typeof window !== "undefined" && window.innerWidth < 640 ? "cards" : "table",
    ),
  );
  const markSectionRead = useNotificationsStore((s) => s.markSectionRead);

  useEffect(() => {
    try {
      window.localStorage.setItem("market.view", view);
    } catch {
      /* preferencia visual */
    }
  }, [view]);

  // Si la URL cambia de sección (p. ej. desde una notificación), la seguimos.
  useEffect(() => {
    if (urlTab) setTab(urlTab);
  }, [urlTab]);

  /** Cambia de sección y la deja en la URL para poder enlazarla o volver a ella. */
  function selectTab(next: MarketTab) {
    setTab(next);
    navigate({
      to: "/transfers",
      search: { q: initialQuery, tab: next === "market" ? undefined : next },
      replace: true,
    });
  }

  useEffect(() => {
    if (tab === "offers") markSectionRead("offers");
    if (tab === "deals") markSectionRead("deals");
  }, [tab, markSectionRead]);

  // Jugador seleccionado para negociar y su informe de ojeadores.
  const [target, setTarget] = useState<FcPlayer | null>(null);
  const [report, setReport] = useState<ScoutingReport | null>(null);
  const [scoutingDetailsPlayer, setScoutingDetailsPlayer] = useState<FcPlayer | null>(null);
  const [scoutingDetailsReport, setScoutingDetailsReport] = useState<ScoutingReport | null>(null);
  const [removeScoutingId, setRemoveScoutingId] = useState<string | null>(null);
  const [detailsRecord, setDetailsRecord] = useState<TransferRecord | null>(null);
  const [detailsDirection, setDetailsDirection] = useState<"in" | "out">("in");
  const selectedMarketPlayer = target ? getPlayer(String(target.ID)) : null;
  const selectedClauseEligibility =
    selectedMarketPlayer && myTeamId
      ? releaseClauseCanBePaid(String(target?.ID), myTeamId, market.currentDate)
      : null;

  const [filters, setFilters] = useState<FilterState>(EMPTY_FILTERS);
  const [historyWindowFilter, setHistoryWindowFilter] = useState<HistoryWindowFilter>("all");
  const [historyOperationFilter, setHistoryOperationFilter] =
    useState<HistoryOperationFilter>("all");
  // Año natural de los fichajes (Actualidad/Entradas/Salidas), combinable
  // con ventana y tipo de operación.
  const [historyYearFilter, setHistoryYearFilter] = useState<HistoryYearFilter>("all");

  useEffect(() => {
    setFilters((prev) => ({ ...prev, team: "all" }));
  }, [filters.league]);

  useEffect(() => {
    if (filters.clubStatus === "free") {
      setFilters((prev) => ({ ...prev, league: "all", team: "all" }));
    }
  }, [filters.clubStatus]);

  useEffect(() => {
    const s = loadSave();
    if (!s) {
      // Sin partida: la raíz muestra NoSaveState (fase J), sin redirección silenciosa.
      return;
    }
    setSave(s);
    if (!myTeamId) setMyTeam(s.myTeamId);
  }, [navigate, myTeamId, setMyTeam]);

  const squadMates = useMemo<SquadMate[]>(() => {
    const byId = new Map((rawPlayers as FcPlayer[]).map((p) => [String(p.ID), p]));
    return (rosterIds as string[]).flatMap((id) => {
        const p = byId.get(String(id));
        if (!p) return [];
        return [
          {
            id: String(id),
            name: p.Name,
            ovr: Math.round(Number(p.OVR) || 0),
            positions: buildPositions(p.Position, p["Alternative positions"]),
            age: Math.round(Number(p.Age) || 0),
          },
        ];
      });
  }, [rosterIds, rawPlayers]);
  const inRoster = useMemo(() => new Set<string>(rosterIds as string[]), [rosterIds]);

  const scoutingMap = useMemo(() => {
    const map = new Map<string, ScoutingEntry>();
    for (const entry of market.scouting) map.set(entry.playerId, entry);
    return map;
  }, [market.scouting]);

  // Si llegamos desde Equipos con un jugador concreto, abrimos su negociación.
  const autoOpened = useRef(false);
  useEffect(() => {
    if (!ready || autoOpened.current || !initialPlayerId) return;
    const found = (rawPlayers as FcPlayer[]).find((p) => String(p.ID) === initialPlayerId);
    if (!found) return;
    autoOpened.current = true;
    setTab("market");
    setTarget(found);
    const scoutingEntry = scoutingMap.get(String(found.ID));
    setReport(scoutingEntry?.status === "completed" ? market.scout(String(found.ID)) : null);
  }, [ready, initialPlayerId, rawPlayers, market]);

  // Carga rápida: teclear no bloquea (valor diferido) y una sola pasada
  // sobre el catálogo da resultados y conteos por línea (antes dos).
  const deferredSearch = useDeferredValue(search);
  const { searchResults, lineCounts } = useMemo(() => {
    const counts: Record<Position, number> = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
    if (!ready)
      return { searchResults: { list: [] as FcPlayer[], total: 0 }, lineCounts: counts };
    const base = applyFilters(
      rawPlayers,
      { ...filters, line: "all" },
      inRoster,
      deferredSearch.trim().toLowerCase(),
    );
    for (const p of base) counts[mapEaPosition(p.Position)]++;
    const filtered =
      filters.line === "all" ? base : base.filter((p) => mapEaPosition(p.Position) === filters.line);
    const sorted = [...filtered].sort((a, b) => {
      const comparison = filters.sortField === "age" ? a.Age - b.Age : a.OVR - b.OVR;
      return filters.sortOrder === "asc" ? comparison : -comparison;
    });
    return {
      searchResults: { list: sorted.slice(0, RESULT_LIMIT), total: sorted.length },
      lineCounts: counts,
    };
  }, [ready, filters, inRoster, deferredSearch, rawPlayers]);
  const players = searchResults.list;

  const scoutedPlayers = useMemo(() => {
    const playersById = new Map(
      (rawPlayers as FcPlayer[]).map((player) => [String(player.ID), player]),
    );
    return market.scouting
      .map((entry) => ({ entry, player: playersById.get(entry.playerId) }))
      .filter((item): item is { entry: ScoutingEntry; player: FcPlayer } => Boolean(item.player));
  }, [market.scouting, rawPlayers]);

  const hiredScout = market.ready ? getClubScout(market.currentDate) : null;

  const negotiatingIds = useMemo(() => {
    const ids = new Set<string>();
    for (const d of market.deals) {
      if (d.stage !== "completed" && d.stage !== "failed") ids.add(d.playerId);
    }
    return ids;
  }, [market.deals]);

  /** Todo lo que la lista necesita de un jugador. La lógica de bloqueo es la de siempre. */
  function buildRow(p: FcPlayer): MarketRow {
    const id = String(p.ID);
    const currentClub = resolveCurrentPlayerClub(id, p);
    const negotiating = negotiatingIds.has(id);
    const blocked = !!myTeamId && hasRejectedDealFor(id, myTeamId, market.currentDate);
    const scout = scoutingMap.get(id);
    const pending = scout?.status === "pending";
    const noScout = !hiredScout && !scout;
    const atCapacity = !!hiredScout && !scout && market.activeScouts >= market.maxActiveScouts;
    return {
      p,
      id,
      line: mapEaPosition(p.Position),
      positions: buildPositions(p.Position, p["Alternative positions"]),
      clubName: currentClub.teamName,
      isFree: currentClub.isFreeAgent,
      scout,
      scoutDisabled: !market.ready || noScout || atCapacity || pending,
      scoutTitle: noScout
        ? "Contrata primero un ojeador en Mi equipo → Ojeador"
        : atCapacity
          ? "Has alcanzado la capacidad de tu ojeador"
          : pending
            ? "El informe aún está en preparación"
            : "Abrir o solicitar informe de ojeador",
      scoutLocked: noScout || atCapacity,
      negotiating,
      blocked,
      moved: !canPlayerMoveAgain(id, market.currentDate),
      negotiateDisabled: !isMarketOpen || negotiating || !market.ready || blocked,
    };
  }

  const searchRows = useMemo(
    () => players.map(buildRow),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      players,
      negotiatingIds,
      scoutingMap,
      hiredScout,
      market.activeScouts,
      market.maxActiveScouts,
      market.ready,
      market.currentDate,
      isMarketOpen,
      myTeamId,
    ],
  );
  const trackingRows = useMemo(
    () => scoutedPlayers.map(({ player }) => buildRow(player)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      scoutedPlayers,
      negotiatingIds,
      scoutingMap,
      hiredScout,
      market.activeScouts,
      market.maxActiveScouts,
      market.ready,
      market.currentDate,
      isMarketOpen,
      myTeamId,
    ],
  );

  const activeFiltersCount = useMemo(() => {
    return (
      (filters.positions.length > 0 ? 1 : 0) +
      (filters.league !== "all" ? 1 : 0) +
      (filters.team !== "all" ? 1 : 0) +
      (filters.clubStatus !== "all" ? 1 : 0) +
      (filters.ageMin !== "" || filters.ageMax !== "" ? 1 : 0) +
      (filters.ratingMin !== "" || filters.ratingMax !== "" ? 1 : 0)
    );
  }, [filters]);

  const leagueOptions = useMemo(() => getLeaguesFromTeams(), []);
  const teamOptions = useMemo(() => getTeamsForLeague(filters.league), [filters.league]);

  const historyFilter = useMemo<HistoryFilter>(
    () => ({
      year: historyYearFilter,
      window: historyWindowFilter,
      operation: historyOperationFilter,
    }),
    [historyYearFilter, historyWindowFilter, historyOperationFilter],
  );
  const historyMatches = useMemo(
    () => (record: TransferRecord) => matchesTransferHistory(record, historyFilter),
    [historyFilter],
  );
  // Años con fichajes en esta partida (el historial se conserva entre
  // temporadas), del más reciente al más antiguo, con su nº de operaciones.
  const historyYears = useMemo(() => {
    const counts = new Map<number, number>();
    for (const record of market.history) {
      const year = Number(record.date.slice(0, 4));
      if (Number.isInteger(year)) counts.set(year, (counts.get(year) ?? 0) + 1);
    }
    return availableHistoryYears(market.history.map((record) => record.date)).map((year) => ({
      year,
      count: counts.get(year) ?? 0,
    }));
  }, [market.history]);
  const historyPeriod = historyPeriodLabel(historyFilter);
  const userEntries = useMemo(
    () =>
      market.history.filter(
        (record) =>
          record.toClubId === myTeamId && record.fromClubId !== myTeamId && historyMatches(record),
      ),
    [market.history, myTeamId, historyMatches],
  );
  const userExits = useMemo(
    () =>
      market.history.filter(
        (record) =>
          record.fromClubId === myTeamId && record.toClubId !== myTeamId && historyMatches(record),
      ),
    [market.history, myTeamId, historyMatches],
  );
  const filteredMarketHistory = useMemo(
    () => market.history.filter(historyMatches),
    [market.history, historyMatches],
  );
  const filteredMarketRumors = useMemo(
    () => market.rumors.filter((rumor) => matchesHistoryDate(rumor.date, historyFilter)),
    [market.rumors, historyFilter],
  );
  const filteredWindowRumors = useMemo(
    () => market.windowRumors.filter((rumor) => matchesHistoryDate(rumor.date, historyFilter)),
    [market.windowRumors, historyFilter],
  );
  // Las negociaciones del usuario también respetan año/ventana en Actualidad.
  const filteredUserDeals = useMemo(
    () => market.deals.filter((deal) => matchesHistoryDate(deal.updatedOn, historyFilter)),
    [market.deals, historyFilter],
  );
  // Resumen del periodo elegido, no de toda la partida.
  const filteredMarketSummary = useMemo(
    () => summarize(filteredMarketHistory),
    [filteredMarketHistory],
  );
  const ledger = useMemo(() => {
    const spent = userEntries.reduce((sum, r) => sum + Math.max(0, r.fee), 0);
    const income = userExits.reduce((sum, r) => sum + Math.max(0, r.fee), 0);
    return { spent, income, balance: income - spent };
  }, [userEntries, userExits]);

  const resetFilters = () => {
    setFilters(EMPTY_FILTERS);
    setSearch("");
    setPositionPickerOpen(false);
  };

  /** Abre la negociación con el informe real del motor de mercado. */
  function openNegotiation(player: FcPlayer) {
    const id = String(player.ID);
    if (myTeamId && hasRejectedDealFor(id, myTeamId, market.currentDate)) return;
    setTarget(player);
    const scoutingEntry = scoutingMap.get(id);
    setReport(scoutingEntry?.status === "completed" ? market.scout(id) : null);
  }

  function openScoutingDetails(player: FcPlayer) {
    const id = String(player.ID);
    const entry = scoutingMap.get(id);
    if (!entry || entry.status !== "completed" || !myTeamId) return;
    try {
      setScoutingDetailsPlayer(player);
      setScoutingDetailsReport(market.scout(id));
    } catch {
      setScoutingDetailsReport(null);
      toast.error("No se ha podido generar el informe de ojeador.");
    }
  }

  function startOrOpenScouting(player: FcPlayer) {
    const id = String(player.ID);
    const entry = scoutingMap.get(id);
    if (entry?.status === "completed") {
      openScoutingDetails(player);
      return;
    }
    if (entry?.status === "pending") return;
    if (!hiredScout) {
      toast.error("Tu club no dispone de ningún ojeador.", {
        description: "Contrata un ojeador en Mi equipo → Ojeador.",
      });
      return;
    }
    if (market.activeScouts >= market.maxActiveScouts) {
      toast.error("Has alcanzado el límite de ojeos simultáneos.");
      return;
    }
    market.startScouting(id);
  }

  const myTeam = myTeamId ? teamById(myTeamId) : null;
  const openDeals = market.outgoing.filter((d) => d.stage !== "completed" && d.stage !== "failed");
  const openOffers = market.incoming.filter((d) => d.stage !== "completed" && d.stage !== "failed");
  const dealsToAnswer = openDeals.filter((d) => dealTone(d) === "action").length;
  const sortedOutgoing = useMemo(
    () => market.outgoing.slice().sort((a, b) => dealPriority(a) - dealPriority(b)),
    [market.outgoing],
  );

  const marketBadgeIds: Record<MarketBadgeSection, string[]> = {
    scouted: scoutedPlayers.map(({ entry }) => `${entry.playerId}:${entry.startedAt}`),
    deals: openDeals.map((deal) => deal.id),
    offers: openOffers.map((offer) => offer.id),
  };

  useEffect(() => {
    if (tab !== "scouted" && tab !== "deals" && tab !== "offers") return;
    writeMarketBadgeSeen(tab, marketBadgeIds[tab]);
  }, [
    tab,
    marketBadgeIds.scouted.join("|"),
    marketBadgeIds.deals.join("|"),
    marketBadgeIds.offers.join("|"),
  ]);

  // Contadores de las pestañas: dorado si hay novedades que piden respuesta,
  // gris con el total en el resto de casos.
  const tabBadges: Partial<Record<MarketTab, TabBadge>> = {};
  for (const section of ["scouted", "deals", "offers"] as const) {
    const unseen = tab !== section ? unseenMarketBadgeCount(section, marketBadgeIds[section]) : 0;
    const total =
      section === "scouted"
        ? scoutedPlayers.length
        : section === "deals"
          ? openDeals.length
          : openOffers.length;
    tabBadges[section] =
      unseen > 0
        ? { count: unseen, tone: section === "scouted" ? undefined : "action" }
        : { count: total };
  }

  if (!save) return null;
  if (loading || !myTeam) {
    return (
      <div className="ct-page mk-page">
        <div className="ct-shell">
          <PlayersLoading message="Cargando mercado de fichajes…" />
        </div>
      </div>
    );
  }

  const windowDay = daysIntoTransferWindow(market.currentDate);
  const windowLength = transferWindowLengthDays(market.currentDate);
  const daysLeft = windowLength > 0 && windowDay > 0 ? Math.max(0, windowLength - windowDay) : null;

  const positionsSummary =
    filters.positions.length === 1
      ? POS_SHORT[filters.positions[0]]
      : `${filters.positions.length} posiciones`;
  const rangeLabel = (min: NumericFilterValue, max: NumericFilterValue, unit: string) =>
    min !== "" && max !== ""
      ? `${unit} ${min}–${max}`
      : min !== ""
        ? `${unit} ≥ ${min}`
        : `${unit} ≤ ${max}`;
  const filterChips: Array<{ key: string; label: string; clear: () => void }> = [];
  if (filters.positions.length > 0)
    filterChips.push({
      key: "pos",
      label: positionsSummary,
      clear: () => setFilters((f) => ({ ...f, positions: [] })),
    });
  if (filters.clubStatus === "free")
    filterChips.push({
      key: "free",
      label: "Agentes libres",
      clear: () => setFilters((f) => ({ ...f, clubStatus: "all" })),
    });
  if (filters.league !== "all")
    filterChips.push({
      key: "league",
      label: LEAGUES[filters.league]?.name ?? String(filters.league),
      clear: () => setFilters((f) => ({ ...f, league: "all" })),
    });
  if (filters.team !== "all")
    filterChips.push({
      key: "team",
      label: filters.team,
      clear: () => setFilters((f) => ({ ...f, team: "all" })),
    });
  if (filters.ageMin !== "" || filters.ageMax !== "")
    filterChips.push({
      key: "age",
      label: rangeLabel(filters.ageMin, filters.ageMax, "Edad"),
      clear: () => setFilters((f) => ({ ...f, ageMin: "", ageMax: "" })),
    });
  if (filters.ratingMin !== "" || filters.ratingMax !== "")
    filterChips.push({
      key: "ovr",
      label: rangeLabel(filters.ratingMin, filters.ratingMax, "Media"),
      clear: () => setFilters((f) => ({ ...f, ratingMin: "", ratingMax: "" })),
    });

  const listHandlers = {
    onScout: (row: MarketRow) => startOrOpenScouting(row.p),
    onRemove: (row: MarketRow) => setRemoveScoutingId(row.id),
    onNegotiate: (row: MarketRow) => openNegotiation(row.p),
  };

  const dealHandlers = {
    onImprove: market.improveOffer,
    onAcceptDemand: market.acceptDemand,
    onImproveWage: market.improveWage,
    onConfirm: market.confirmDeal,
    onAbandon: market.abandonDeal,
    onAcceptIncoming: market.acceptIncoming,
    onCounterIncoming: market.counterIncoming,
    onCounterOutgoing: market.counterOutgoing,
    onRejectIncoming: market.rejectIncoming,
  };

  const viewToggle = (
    <div className="sq-seg" role="group" aria-label="Vista">
      <button
        type="button"
        aria-pressed={view === "table"}
        onClick={() => setView("table")}
        title="Tabla"
      >
        <Rows3 aria-hidden="true" />
        <span>Tabla</span>
      </button>
      <button
        type="button"
        aria-pressed={view === "cards"}
        onClick={() => setView("cards")}
        title="Tarjetas"
      >
        <LayoutGrid aria-hidden="true" />
        <span>Tarjetas</span>
      </button>
    </div>
  );

  /** Grupo de ofertas recibidas por un mismo jugador de tu plantilla. */
  const renderOfferGroup = (playerId: string, deals: UserDeal[], kind: "transfer" | "loan") => {
    const player = fcPlayerById(playerId);
    const playerName = deals[0]?.playerName ?? playerId;
    const role = playerStats[playerId]?.squadRole;
    const best = deals.reduce((max, deal) => Math.max(max, deal.offer.amount), 0);
    return (
      <section key={`${kind}-group-${playerId}`} className="mk-group">
        <div className="mk-group__head">
          <PlayerFace
            name={playerName}
            image={player?.card}
            role={roleFromPosition(player?.Position ?? "MID")}
            size={46}
            showRing={false}
          />
          <div className="min-w-0 flex-1">
            <p className="mk-group__name truncate">{playerName}</p>
            <p className="mk-group__meta">
              {player && <span>{player.Age} años</span>}
              {role && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{ROLE_LABEL[role]}</span>
                </>
              )}
              <span aria-hidden="true">·</span>
              <span>
                <b>{plural(deals.length, "oferta", "ofertas")}</b>
                {kind === "transfer" && best > 0 ? ` · la mejor, ${formatMoney(best)}` : ""}
              </span>
            </p>
          </div>
          {player && <OvrBadge value={player.OVR} size="sm" />}
        </div>
        <div className="mk-group__body">
          {deals.map((deal) => (
            <DealCard
              key={deal.id}
              deal={deal}
              compactHeader
              pinned={Boolean(deal.pinnedAt)}
              onTogglePin={market.setOfferPinned}
              {...dealHandlers}
            />
          ))}
        </div>
      </section>
    );
  };

  return (
    <div className="ct-page mk-page">
      <RoomBackdrop image={MARKET_ROOM_IMAGE} />
      <div className="ct-shell">
        <MarketHeader
          team={myTeam}
          season={save.season ?? ""}
          isMarketOpen={isMarketOpen}
          windowLabel={windowLabel}
          daysLeft={daysLeft}
          deadlineDay={market.deadlineDay}
          transferBudget={transferBudget}
          wageRoom={wageRoom}
          wageBill={wageBill}
          openDeals={openDeals.length}
          dealsToAnswer={dealsToAnswer}
          openOffers={openOffers.length}
          activeScouts={market.activeScouts}
          maxScouts={market.maxActiveScouts}
        />

        <MarketBudgetCard
          total={totalEconomicBudget}
          wageBudget={wageBudget}
          wageBill={wageBill}
          transferBudget={transferBudget}
          range={wageBudgetRange}
          onWageBudget={setWageBudget}
        />

        <MarketNav tab={tab} onTab={selectTab} badges={tabBadges} />

        {/* ---------------- Buscar jugadores ---------------- */}
        {tab === "market" && (
          <section className="mk-section" aria-label="Buscar jugadores">
            <div className="sq-toolbar">
              <div className="sq-toolbar__row">
                <label className="sq-search">
                  <Search aria-hidden="true" />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Buscar por nombre…"
                    aria-label="Buscar jugador por nombre"
                  />
                  {search && (
                    <button
                      type="button"
                      onClick={() => setSearch("")}
                      aria-label="Borrar búsqueda"
                    >
                      <X />
                    </button>
                  )}
                </label>
                <button
                  type="button"
                  className="mk-filter-btn"
                  aria-expanded={showFilters}
                  aria-controls="mk-filters"
                  onClick={() => setShowFilters(!showFilters)}
                >
                  <SlidersHorizontal aria-hidden="true" />
                  Filtros
                  {activeFiltersCount > 0 && (
                    <span className="mk-count" data-tone="action">
                      {activeFiltersCount}
                    </span>
                  )}
                </button>
                <label className="sq-sort">
                  <ArrowDownUp aria-hidden="true" />
                  <select
                    value={`${filters.sortField}-${filters.sortOrder}`}
                    onChange={(e) => {
                      const [field, order] = e.target.value.split("-") as [SortField, SortOrder];
                      setFilters((prev) => ({ ...prev, sortField: field, sortOrder: order }));
                    }}
                    aria-label="Ordenar resultados"
                  >
                    {SORT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>
                {viewToggle}
              </div>

              <div className="sq-toolbar__row">
                <div className="sq-seg sq-seg--lines" role="group" aria-label="Línea">
                  <button
                    type="button"
                    aria-pressed={filters.line === "all"}
                    onClick={() => setFilters((f) => ({ ...f, line: "all" }))}
                  >
                    Todas
                  </button>
                  {LINE_ORDER.map((l) => (
                    <button
                      key={l}
                      type="button"
                      data-line={l}
                      aria-pressed={filters.line === l}
                      onClick={() => setFilters((f) => ({ ...f, line: f.line === l ? "all" : l }))}
                      title={LINE_META[l].label}
                    >
                      {LINE_META[l].short} <b>{lineCounts[l].toLocaleString("es-ES")}</b>
                    </button>
                  ))}
                </div>
                <div className="mk-presets" role="group" aria-label="Atajos">
                  {PRESETS.map((preset) => {
                    const active = preset.isActive(filters);
                    return (
                      <button
                        key={preset.key}
                        type="button"
                        className="mk-preset"
                        aria-pressed={active}
                        onClick={() => setFilters((f) => preset.apply(f, active))}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {(filterChips.length > 0 || search) && (
                <div className="sq-toolbar__row">
                  <div className="mk-chips">
                    {filterChips.map((chip) => (
                      <span key={chip.key} className="sq-chip">
                        {chip.label}
                        <button
                          type="button"
                          onClick={chip.clear}
                          aria-label={`Quitar filtro ${chip.label}`}
                        >
                          <X />
                        </button>
                      </span>
                    ))}
                    <button type="button" className="mk-clear" onClick={resetFilters}>
                      Limpiar todo
                    </button>
                  </div>
                  <span className="sq-toolbar__count">
                    {searchResults.total > players.length
                      ? `Mostrando ${players.length} de ${searchResults.total.toLocaleString("es-ES")}`
                      : plural(searchResults.total, "jugador", "jugadores")}
                  </span>
                </div>
              )}
            </div>

            {showFilters && (
              <div id="mk-filters" className="ct-card ct-card__body">
                <div className="mk-filters">
                  <MultiPositionField
                    positions={filters.positions}
                    open={positionPickerOpen}
                    onOpenChange={setPositionPickerOpen}
                    onChange={(positions) => setFilters((prev) => ({ ...prev, positions }))}
                  />

                  <div className="mk-field">
                    <span className="mk-field__label">Edad</span>
                    <div className="mk-field__pair">
                      <NumberFilterField
                        label="Edad mínima"
                        placeholder="Mín."
                        value={filters.ageMin}
                        min={0}
                        max={100}
                        onChange={(value) => setFilters((prev) => ({ ...prev, ageMin: value }))}
                      />
                      <NumberFilterField
                        label="Edad máxima"
                        placeholder="Máx."
                        value={filters.ageMax}
                        min={0}
                        max={100}
                        onChange={(value) => setFilters((prev) => ({ ...prev, ageMax: value }))}
                      />
                    </div>
                  </div>

                  <div className="mk-field">
                    <span className="mk-field__label">Media</span>
                    <div className="mk-field__pair">
                      <NumberFilterField
                        label="Media mínima"
                        placeholder="Mín."
                        value={filters.ratingMin}
                        min={0}
                        max={99}
                        onChange={(value) => setFilters((prev) => ({ ...prev, ratingMin: value }))}
                      />
                      <NumberFilterField
                        label="Media máxima"
                        placeholder="Máx."
                        value={filters.ratingMax}
                        min={0}
                        max={99}
                        onChange={(value) => setFilters((prev) => ({ ...prev, ratingMax: value }))}
                      />
                    </div>
                  </div>

                  <label className="mk-field">
                    <span className="mk-field__label">Situación</span>
                    <select
                      className="mk-select"
                      value={filters.clubStatus}
                      onChange={(e) => {
                        const value = e.target.value as ClubStatus;
                        setFilters((prev) => ({
                          ...prev,
                          clubStatus: value,
                          league: value === "free" ? "all" : prev.league,
                          team: value === "free" ? "all" : prev.team,
                        }));
                      }}
                    >
                      <option value="all">Todos los jugadores</option>
                      <option value="free">Solo agentes libres</option>
                    </select>
                  </label>

                  <div className="mk-field">
                    <span className="mk-field__label">Liga</span>
                    <Select
                      value={filters.league}
                      disabled={filters.clubStatus === "free"}
                      onValueChange={(value) =>
                        setFilters((prev) => ({ ...prev, league: value as LeagueId | "all" }))
                      }
                    >
                      <SelectTrigger className="w-full" aria-label="Liga">
                        <SelectValue placeholder="Todas las ligas" />
                      </SelectTrigger>
                      <SelectContent>
                        {leagueOptions.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.value === "all" ? (
                              <span>{opt.label}</span>
                            ) : (
                              <div className="flex items-center gap-2">
                                <LeagueLogo
                                  league={LEAGUES[opt.value as LeagueId]?.name || ""}
                                  size="sm"
                                />
                                <span>{LEAGUES[opt.value as LeagueId]?.name || opt.label}</span>
                              </div>
                            )}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="mk-field">
                    <span className="mk-field__label">Equipo</span>
                    <Select
                      value={filters.team}
                      disabled={filters.league === "all" || filters.clubStatus === "free"}
                      onValueChange={(value) => setFilters((prev) => ({ ...prev, team: value }))}
                    >
                      <SelectTrigger className="w-full" aria-label="Equipo">
                        <SelectValue placeholder="Todos los equipos" />
                      </SelectTrigger>
                      <SelectContent className="max-h-80">
                        {teamOptions.map((opt) => (
                          <SelectItem key={opt.value} value={opt.value}>
                            {opt.value === "all" ? (
                              <span>{opt.label}</span>
                            ) : (
                              <span className="flex items-center gap-2">
                                <TeamLogo
                                  teamName={opt.label}
                                  leagueName={LEAGUES[filters.league as LeagueId]?.name || ""}
                                  size={18}
                                />
                                <span className="truncate">{opt.label}</span>
                              </span>
                            )}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              </div>
            )}

            {!isMarketOpen && (
              <p className="mk-note">
                <span className="mk-note__label">Mercado cerrado</span>
                <span>
                  Puedes seguir buscando y pidiendo informes, pero no podrás negociar hasta que se
                  abra la próxima ventana.
                </span>
              </p>
            )}
            {market.ready && !hiredScout && (
              <p className="mk-note" data-tone="action">
                <span className="mk-note__label">Sin ojeador</span>
                <span>
                  Sin informe no verás el valor, el salario ni el precio que piden. Puedes contratar
                  uno en <b>Mi equipo · Ojeador</b>.
                </span>
              </p>
            )}
            {market.ready && !!hiredScout && market.activeScouts >= market.maxActiveScouts && (
              <p className="mk-note">
                <span className="mk-note__label">Ojeador ocupado</span>
                <span>
                  {market.activeScouts} de {market.maxActiveScouts} informes en curso. Podrás pedir
                  otro cuando termine alguno.
                </span>
              </p>
            )}

            {players.length === 0 ? (
              <div className="ct-card ct-card__body ct-empty">
                <span className="ct-empty__icon" aria-hidden="true">
                  <SearchX className="h-5 w-5" />
                </span>
                <div>
                  <p className="ct-empty__title">Ningún jugador coincide</p>
                  <p className="ct-empty__text">Prueba con otro nombre o quita algún filtro.</p>
                </div>
              </div>
            ) : view === "table" ? (
              <MarketPlayerTable
                rows={searchRows}
                mode="search"
                today={market.currentDate}
                {...listHandlers}
              />
            ) : (
              <MarketPlayerCards
                rows={searchRows}
                mode="search"
                today={market.currentDate}
                {...listHandlers}
              />
            )}
          </section>
        )}

        {/* ---------------- Seguimiento ---------------- */}
        {tab === "scouted" && (
          <section className="mk-section" aria-label="Seguimiento">
            <div className="mk-section__head">
              <div className="mk-section__title">
                <span className="ct-card__icon" aria-hidden="true">
                  <Radar className="h-4 w-4" />
                </span>
                <div>
                  <h2>Seguimiento</h2>
                  <p>
                    {scoutedPlayers.length === 0
                      ? "Jugadores con informe pedido o terminado."
                      : `${plural(scoutedPlayers.length, "jugador", "jugadores")} · ${market.activeScouts}/${market.maxActiveScouts} informes en curso`}
                  </p>
                </div>
              </div>
              {scoutedPlayers.length > 0 && viewToggle}
            </div>

            {scoutedPlayers.length === 0 ? (
              <div className="ct-card ct-card__body ct-empty">
                <span className="ct-empty__icon" aria-hidden="true">
                  <Radar className="h-5 w-5" />
                </span>
                <div className="flex-1">
                  <p className="ct-empty__title">Todavía no sigues a ningún jugador</p>
                  <p className="ct-empty__text">
                    Pide un informe desde Buscar jugadores y aparecerá aquí.
                  </p>
                </div>
                <button
                  type="button"
                  className="ct-btn ct-btn--ghost ct-btn--sm"
                  onClick={() => selectTab("market")}
                >
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  Buscar jugadores
                </button>
              </div>
            ) : view === "table" ? (
              <MarketPlayerTable
                rows={trackingRows}
                mode="tracking"
                today={market.currentDate}
                {...listHandlers}
              />
            ) : (
              <MarketPlayerCards
                rows={trackingRows}
                mode="tracking"
                today={market.currentDate}
                {...listHandlers}
              />
            )}
          </section>
        )}

        {/* ---------------- Mis negociaciones ---------------- */}
        {tab === "deals" && (
          <section className="mk-section" aria-label="Mis negociaciones">
            <div className="mk-section__head">
              <div className="mk-section__title">
                <span className="ct-card__icon" aria-hidden="true">
                  <Handshake className="h-4 w-4" />
                </span>
                <div>
                  <h2>Mis negociaciones</h2>
                  <p>
                    {openDeals.length === 0
                      ? "Las operaciones que abras aparecerán aquí."
                      : dealsToAnswer > 0
                        ? `${plural(dealsToAnswer, "operación espera", "operaciones esperan")} tu respuesta · ${plural(openDeals.length, "abierta", "abiertas")} en total`
                        : `${plural(openDeals.length, "operación abierta", "operaciones abiertas")} · ninguna espera tu respuesta`}
                  </p>
                </div>
              </div>
            </div>
            {market.outgoing.length === 0 ? (
              <div className="ct-card ct-card__body ct-empty">
                <span className="ct-empty__icon" aria-hidden="true">
                  <Handshake className="h-5 w-5" />
                </span>
                <div className="flex-1">
                  <p className="ct-empty__title">No tienes negociaciones abiertas</p>
                  <p className="ct-empty__text">Busca un jugador y envía una oferta a su club.</p>
                </div>
                <button
                  type="button"
                  className="ct-btn ct-btn--ghost ct-btn--sm"
                  onClick={() => selectTab("market")}
                >
                  <Search className="h-3.5 w-3.5" aria-hidden="true" />
                  Buscar jugadores
                </button>
              </div>
            ) : (
              sortedOutgoing.map((deal) => <DealCard key={deal.id} deal={deal} {...dealHandlers} />)
            )}
          </section>
        )}

        {/* ---------------- Ofertas recibidas ---------------- */}
        {tab === "offers" && (
          <div className="flex flex-col gap-6">
            {pinnedIncomingDeals.length > 0 && (
              <section className="mk-section" aria-label="Ofertas fijadas">
                <div className="mk-section__head">
                  <div className="mk-section__title">
                    <span className="ct-card__icon" aria-hidden="true">
                      <Pin className="h-4 w-4" />
                    </span>
                    <div>
                      <h2>Fijadas</h2>
                      <p>Se quedan aquí, en el mismo orden, hasta que las desfijes o caduquen.</p>
                    </div>
                  </div>
                  <span className="mk-count">{pinnedIncomingDeals.length}</span>
                </div>
                {pinnedIncomingDeals.map((deal) => (
                  <DealCard
                    key={deal.id}
                    deal={deal}
                    pinned
                    onTogglePin={market.setOfferPinned}
                    {...dealHandlers}
                  />
                ))}
              </section>
            )}

            <section className="mk-section" aria-label="Traspasos recibidos">
              <div className="mk-section__head">
                <div className="mk-section__title">
                  <span className="ct-card__icon" aria-hidden="true">
                    <Inbox className="h-4 w-4" />
                  </span>
                  <div>
                    <h2>Ofertas de traspaso</h2>
                    <p>Agrupadas por jugador para comparar a los clubes interesados.</p>
                  </div>
                </div>
                <span className="mk-count">
                  {market.incoming.filter((deal) => !isLoanOffer(deal)).length}
                </span>
              </div>
              {incomingTransferGroups.length === 0 ? (
                <div className="ct-card ct-card__body ct-empty">
                  <span className="ct-empty__icon" aria-hidden="true">
                    <Inbox className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="ct-empty__title">Ninguna oferta de traspaso</p>
                    <p className="ct-empty__text">
                      Pon jugadores en venta desde Plantilla para recibir ofertas antes.
                    </p>
                  </div>
                </div>
              ) : (
                incomingTransferGroups.map(([playerId, deals]) =>
                  renderOfferGroup(playerId, deals, "transfer"),
                )
              )}
            </section>

            <section className="mk-section" aria-label="Cesiones recibidas">
              <div className="mk-section__head">
                <div className="mk-section__title">
                  <span className="ct-card__icon" aria-hidden="true">
                    <Handshake className="h-4 w-4" />
                  </span>
                  <div>
                    <h2>Ofertas de cesión</h2>
                    <p>Separadas de los traspasos y agrupadas por jugador.</p>
                  </div>
                </div>
                <span className="mk-count">
                  {market.incoming.filter((deal) => isLoanOffer(deal)).length}
                </span>
              </div>
              {incomingLoanGroups.length === 0 ? (
                <div className="ct-card ct-card__body ct-empty">
                  <span className="ct-empty__icon" aria-hidden="true">
                    <Handshake className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="ct-empty__title">Ninguna oferta de cesión</p>
                    <p className="ct-empty__text">
                      Los clubes interesados en una cesión aparecerán aquí.
                    </p>
                  </div>
                </div>
              ) : (
                incomingLoanGroups.map(([playerId, deals]) =>
                  renderOfferGroup(playerId, deals, "loan"),
                )
              )}
            </section>
          </div>
        )}

        {/* ---------------- Registro: filtros comunes ---------------- */}
        {(tab === "entries" || tab === "exits" || tab === "feed") && (
          <div className="sq-toolbar">
            <div className="sq-toolbar__row">
              <label className="mk-field" style={{ flex: "0 1 13rem" }}>
                <span className="mk-field__label">Año</span>
                <select
                  className="mk-select"
                  aria-label="Año de los fichajes"
                  value={historyYearFilter === "all" ? "all" : String(historyYearFilter)}
                  onChange={(e) =>
                    setHistoryYearFilter(
                      e.target.value === "all" ? "all" : Number(e.target.value),
                    )
                  }
                >
                  <option value="all">Todos los años</option>
                  {historyYears.map(({ year, count }) => (
                    <option key={year} value={year}>
                      {year} · {count} {count === 1 ? "fichaje" : "fichajes"}
                    </option>
                  ))}
                </select>
              </label>
              <div className="sq-seg" role="group" aria-label="Ventana de mercado">
                {(
                  [
                    ["all", "Todo"],
                    ["summer", "Verano"],
                    ["winter", "Invierno"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={historyWindowFilter === value}
                    onClick={() => setHistoryWindowFilter(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="sq-seg" role="group" aria-label="Tipo de operación">
                {(
                  [
                    ["all", "Todas"],
                    ["permanent", "Traspasos"],
                    ["loan", "Cesiones"],
                    ["free", "Libres"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={historyOperationFilter === value}
                    onClick={() => setHistoryOperationFilter(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {(tab === "entries" || tab === "exits") && (
          <dl className="mk-ledger-sum ct-reveal" style={{ ["--i" as string]: 3 }}>
            <div>
              <dt>Operaciones</dt>
              <dd>{userEntries.length + userExits.length}</dd>
            </div>
            <div>
              <dt>Gastado</dt>
              <dd>{formatMoney(ledger.spent)}</dd>
            </div>
            <div>
              <dt>Ingresado</dt>
              <dd>{formatMoney(ledger.income)}</dd>
            </div>
            <div>
              <dt>Balance</dt>
              <dd data-tone={ledger.balance > 0 ? "ok" : ledger.balance < 0 ? "bad" : undefined}>
                {ledger.balance < 0 ? "−" : ledger.balance > 0 ? "+" : ""}
                {formatMoney(Math.abs(ledger.balance))}
              </dd>
            </div>
          </dl>
        )}

        {tab === "entries" && (
          <LedgerSection
            title="Entradas"
            icon={<ArrowDownToLine className="h-4 w-4" />}
            subtitle="Jugadores que han llegado a tu club."
            records={userEntries}
            direction="in"
            onDetails={(r) => {
              setDetailsRecord(r);
              setDetailsDirection("in");
            }}
          />
        )}

        {tab === "exits" && (
          <LedgerSection
            title="Salidas"
            icon={<ArrowUpFromLine className="h-4 w-4" />}
            subtitle="Jugadores que han dejado tu club."
            records={userExits}
            direction="out"
            onDetails={(r) => {
              setDetailsRecord(r);
              setDetailsDirection("out");
            }}
          />
        )}

        {tab === "feed" && (
          <MarketFeed
            rumors={filteredMarketRumors}
            windowRumors={filteredWindowRumors}
            history={filteredMarketHistory}
            summary={filteredMarketSummary}
            userDeals={filteredUserDeals}
            myTeamId={myTeamId}
            periodLabel={historyPeriod}
            externalFilterActive={isHistoryFilterActive(historyFilter)}
          />
        )}
      </div>

      <AlertDialog
        open={!!removeScoutingId}
        onOpenChange={(open) => !open && setRemoveScoutingId(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Quitar del seguimiento?</AlertDialogTitle>
            <AlertDialogDescription>
              {(() => {
                const player = removeScoutingId
                  ? (rawPlayers as FcPlayer[]).find(
                      (candidate) => String(candidate.ID) === removeScoutingId,
                    )
                  : null;
                return player
                  ? `${player.Name} saldrá de tu lista de seguimiento y se descartará su informe.`
                  : "Este jugador saldrá de tu lista de seguimiento y se descartará su informe.";
              })()}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (removeScoutingId) market.removeScouting(removeScoutingId);
                setRemoveScoutingId(null);
              }}
            >
              Quitar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {scoutingDetailsPlayer && scoutingMap.get(String(scoutingDetailsPlayer.ID)) && (
        <ScoutDossier
          player={scoutingDetailsPlayer}
          entry={scoutingMap.get(String(scoutingDetailsPlayer.ID))!}
          report={scoutingDetailsReport}
          squad={squadMates}
          scoutName={scoutNameForEntry(
            scoutingMap.get(String(scoutingDetailsPlayer.ID))!,
            market.currentDate,
          )}
          onClose={() => {
            setScoutingDetailsPlayer(null);
            setScoutingDetailsReport(null);
          }}
          onDiscard={() => {
            setRemoveScoutingId(String(scoutingDetailsPlayer.ID));
            setScoutingDetailsPlayer(null);
            setScoutingDetailsReport(null);
          }}
        />
      )}

      {detailsRecord && (
        <NegotiationDetailsModal
          record={detailsRecord}
          direction={detailsDirection}
          onClose={() => setDetailsRecord(null)}
        />
      )}

      {target && (
        <NegotiationModal
          playerName={target.Name}
          playerCard={target.card}
          position={target.Position}
          ovr={target.OVR}
          age={target.Age}
          clubName={target ? resolveCurrentPlayerClub(String(target.ID), target).teamName : ""}
          isFreeAgent={
            target ? resolveCurrentPlayerClub(String(target.ID), target).isFreeAgent : false
          }
          importantFreeAgent={
            target
              ? resolveCurrentPlayerClub(String(target.ID), target).isFreeAgent &&
                target.OVR >= FREE_AGENT_IMPORTANT_OVR
              : false
          }
          report={report}
          scoutingEntry={target ? (scoutingMap.get(String(target.ID)) ?? null) : null}
          budget={budget}
          wageBudget={wageBudget}
          wageBill={wageBill}
          currentWage={target ? getPlayerAnnualWage(String(target.ID)) : 0}
          transferLocked={target ? isPlayerSettled(String(target.ID)) : false}
          movementBlocked={
            target ? !canPlayerMoveAgain(String(target.ID), market.currentDate) : false
          }
          currentDate={market.currentDate}
          releaseClause={isMarketOpen ? (selectedMarketPlayer?.contract.releaseClause ?? 0) : 0}
          releaseClauseDisabledReason={
            selectedMarketPlayer?.contract.releaseClause
              ? !isMarketOpen
                ? "La ventana de mercado está cerrada."
                : selectedClauseEligibility?.success
                  ? null
                  : (selectedClauseEligibility?.reason ?? "No se puede pagar esta cláusula.")
              : null
          }
          onStartReleaseClauseNegotiation={() => {
            if (market.startReleaseClauseNegotiation(String(target.ID))) {
              setTarget(null);
              selectTab("deals");
            }
          }}
          onClose={() => setTarget(null)}
          onSubmit={({ amount, wageOffer, type, clauses }) => {
            market.makeOffer({ playerId: String(target.ID), amount, wageOffer, type, clauses });
            setTarget(null);
          }}
        />
      )}
    </div>
  );
}

/** Lista del registro (entradas o salidas) con su vacío. */
function LedgerSection({
  title,
  subtitle,
  icon,
  records,
  direction,
  onDetails,
}: {
  title: string;
  subtitle: string;
  icon: React.ReactNode;
  records: TransferRecord[];
  direction: "in" | "out";
  onDetails: (record: TransferRecord) => void;
}) {
  return (
    <section className="mk-section" aria-label={title}>
      <div className="mk-section__head">
        <div className="mk-section__title">
          <span className="ct-card__icon" aria-hidden="true">
            {icon}
          </span>
          <div>
            <h2>{title}</h2>
            <p>{subtitle}</p>
          </div>
        </div>
        <span className="mk-count">{records.length}</span>
      </div>
      {records.length === 0 ? (
        <div className="ct-card ct-card__body ct-empty">
          <span className="ct-empty__icon" aria-hidden="true">
            {icon}
          </span>
          <div>
            <p className="ct-empty__title">
              {direction === "in" ? "Todavía no hay entradas" : "Todavía no hay salidas"}
            </p>
            <p className="ct-empty__text">
              Las operaciones cerradas aparecerán aquí automáticamente.
            </p>
          </div>
        </div>
      ) : (
        <div className="mk-ledger">
          {records.map((record) => (
            <TransferHistoryCard
              key={record.id}
              record={record}
              direction={direction}
              onDetails={onDetails}
            />
          ))}
        </div>
      )}
    </section>
  );
}

function NumberFilterField({
  label,
  placeholder,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  placeholder: string;
  value: NumericFilterValue;
  min: number;
  max: number;
  onChange: (value: NumericFilterValue) => void;
}) {
  return (
    <input
      type="number"
      inputMode="numeric"
      className="mk-input"
      aria-label={label}
      value={value}
      min={min}
      max={max}
      placeholder={placeholder}
      onChange={(e) => {
        const raw = e.target.value;
        if (raw === "") {
          onChange("");
          return;
        }
        const next = Number(raw);
        if (!Number.isFinite(next)) return;
        onChange(Math.min(max, Math.max(min, next)));
      }}
    />
  );
}

function MultiPositionField({
  positions,
  open,
  onOpenChange,
  onChange,
}: {
  positions: PosCode[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (positions: PosCode[]) => void;
}) {
  const togglePosition = (position: PosCode) => {
    onChange(
      positions.includes(position)
        ? positions.filter((item) => item !== position)
        : [...positions, position],
    );
  };

  const summary =
    positions.length === 0
      ? "Todas"
      : positions.length <= 3
        ? positions.map((p) => POS_SHORT[p]).join(", ")
        : `${positions.length} posiciones`;

  return (
    <div className="mk-field">
      <span className="mk-field__label">Posición</span>
      <div className="mk-pos-picker">
        <button
          type="button"
          onClick={() => onOpenChange(!open)}
          className="mk-select mk-pos-picker__trigger"
          style={{ backgroundImage: "none" }}
          aria-expanded={open}
          aria-haspopup="listbox"
        >
          <span className="truncate">{summary}</span>
          <ChevronDown aria-hidden="true" />
        </button>

        {open && (
          <div className="mk-pos-picker__menu">
            <button
              type="button"
              onClick={() => onChange([])}
              className="mk-pos-picker__all"
              aria-selected={positions.length === 0}
            >
              Todas las posiciones
            </button>

            <div
              className="mk-pos-picker__grid"
              role="listbox"
              aria-label="Posiciones específicas"
              aria-multiselectable="true"
            >
              {POSITION_OPTIONS.map((position) => (
                <button
                  key={position}
                  type="button"
                  onClick={() => togglePosition(position)}
                  role="option"
                  aria-selected={positions.includes(position)}
                >
                  {POS_SHORT[position] ?? position}
                </button>
              ))}
            </div>

            <div className="mk-pos-picker__foot">
              <span>
                {positions.length > 0
                  ? `${positions.length} seleccionadas`
                  : "Ninguna seleccionada"}
              </span>
              <button type="button" onClick={() => onOpenChange(false)}>
                Hecho
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
