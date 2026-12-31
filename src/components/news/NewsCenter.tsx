/**
 * Centro de novedades unificado (Fase J, P1-11).
 *
 * Reúne en una sola vista las tres fuentes que ya existían, sin duplicar
 * datos ni crear una cuarta:
 * - Buzón: comunicados de temporada del save (`seasonNotifications`).
 * - Mercado y chat: bandeja de `notificationsStore` (negociaciones,
 *   ofertas y mensajes), la misma que alimenta los badges del menú.
 * - Noticias: historias estructuradas del save (`save.news`), renderizadas
 *   con `renderNewsEvent` como en Central.
 *
 * Pestaña «Todo»: feed cronológico mezclado con el origen de cada
 * novedad. Los contadores de cada pestaña salen de la misma lista que se
 * pinta, y «Marcar todo como leído» actúa sobre las tres fuentes.
 *
 * Sustituye a los componentes huérfanos sin importadores que duplicaban
 * estas bandejas (NotificationCenter, richToast, MarketNotificationInbox
 * y NewsPanel, retirados en esta fase); reutiliza NotificationCard.
 */
import { useMemo, useState } from "react";
import {
  Activity,
  ArrowDownCircle,
  ArrowUpCircle,
  Bell,
  Briefcase,
  CalendarDays,
  CheckCheck,
  ChevronRight,
  Clock,
  Coins,
  FileText,
  HeartPulse,
  Newspaper,
  Trophy,
  UserRound,
} from "lucide-react";
import type { SaveGame } from "@/lib/store";
import { LEAGUES, teamById } from "@/data/teams";
import type { Player } from "@/data/players";
import { TeamLogo } from "@/components/TeamLogo";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { NotificationCard } from "@/components/notifications/NotificationCard";
import { faceUrl } from "@/lib/playerFaces";
import { renderNewsEvent } from "@/lib/news/newsText";
import { markNewsStoryRead, normalizeNewsState } from "@/lib/news/NewsEvents";
import { useNotificationsStore, type MarketNotification } from "@/store/notificationsStore";
import { usePlayersStore } from "@/store/playersStore";

type SeasonNotification = NonNullable<SaveGame["seasonNotifications"]>[number];
type TabKey = "todo" | "buzon" | "mercado" | "noticias";
type SourceKey = Exclude<TabKey, "todo">;

const SOURCE_LABEL: Record<SourceKey, string> = {
  buzon: "Buzón",
  mercado: "Mercado y chat",
  noticias: "Noticias",
};

type MessageMeta = {
  label: string;
  icon: typeof Bell;
  tone: string;
  accent: string;
  wash: string;
  kicker: string;
};

const META: Record<SeasonNotification["type"], MessageMeta> = {
  contract_expired: {
    label: "Contrato",
    icon: FileText,
    tone: "text-sky-300 bg-sky-400/10 border-sky-400/25",
    accent: "#38bdf8",
    wash: "from-sky-500/12 via-transparent to-transparent",
    kicker: "GESTIÓN DE PLANTILLA",
  },
  player_retired: {
    label: "Retirada",
    icon: UserRound,
    tone: "text-violet-300 bg-violet-400/10 border-violet-400/25",
    accent: "#a78bfa",
    wash: "from-violet-500/12 via-transparent to-transparent",
    kicker: "CARRERA DEL JUGADOR",
  },
  promoted: {
    label: "Ascenso",
    icon: ArrowUpCircle,
    tone: "text-lime-300 bg-lime-400/10 border-lime-400/25",
    accent: "#a3e635",
    wash: "from-lime-500/12 via-transparent to-transparent",
    kicker: "OBJETIVO CONSEGUIDO",
  },
  relegated: {
    label: "Descenso",
    icon: ArrowDownCircle,
    tone: "text-red-300 bg-red-400/10 border-red-400/25",
    accent: "#fb7185",
    wash: "from-rose-500/12 via-transparent to-transparent",
    kicker: "RESULTADO DE TEMPORADA",
  },
  season_started: {
    label: "Nueva temporada",
    icon: CalendarDays,
    tone: "text-indigo-300 bg-indigo-400/10 border-indigo-400/25",
    accent: "#818cf8",
    wash: "from-indigo-500/12 via-transparent to-transparent",
    kicker: "NUEVO CURSO",
  },
  player_injured: {
    label: "Lesión",
    icon: Activity,
    tone: "text-rose-300 bg-rose-400/10 border-rose-400/25",
    accent: "#fb7185",
    wash: "from-rose-500/12 via-transparent to-transparent",
    kicker: "PARTE MÉDICO",
  },
  lineup_completed: {
    label: "Once completado",
    icon: Activity,
    tone: "text-amber-300 bg-amber-400/10 border-amber-400/25",
    accent: "#fbbf24",
    wash: "from-amber-500/12 via-transparent to-transparent",
    kicker: "ALINEACIÓN",
  },
  player_recovered: {
    label: "Recuperación",
    icon: HeartPulse,
    tone: "text-teal-300 bg-teal-400/10 border-teal-400/25",
    accent: "#2dd4bf",
    wash: "from-teal-500/12 via-transparent to-transparent",
    kicker: "PARTE MÉDICO",
  },
  contract_one_year: {
    label: "Contrato: queda un año",
    icon: Clock,
    tone: "text-sky-300 bg-sky-400/10 border-sky-400/25",
    accent: "#38bdf8",
    wash: "from-sky-500/12 via-transparent to-transparent",
    kicker: "PLANIFICACIÓN · CONTRATOS",
  },
  contract_expiring_soon: {
    label: "Contrato: quedan tres meses",
    icon: Clock,
    tone: "text-sky-300 bg-sky-400/10 border-sky-400/25",
    accent: "#38bdf8",
    wash: "from-sky-500/12 via-transparent to-transparent",
    kicker: "ATENCIÓN · CONTRATOS",
  },
  player_of_round: {
    label: "Jugador de la jornada",
    icon: Trophy,
    tone: "text-amber-300 bg-amber-400/10 border-amber-400/25",
    accent: "#f59e0b",
    wash: "from-amber-500/12 via-transparent to-transparent",
    kicker: "MEJOR DE LA LIGA",
  },
  player_of_month: {
    label: "Jugador del mes",
    icon: Trophy,
    tone: "text-amber-300 bg-amber-400/10 border-amber-400/25",
    accent: "#f59e0b",
    wash: "from-amber-500/12 via-transparent to-transparent",
    kicker: "PREMIO MENSUAL",
  },
  player_of_european_round: {
    label: "Jugador de la jornada europea",
    icon: Trophy,
    tone: "text-amber-300 bg-amber-400/10 border-amber-400/25",
    accent: "#f59e0b",
    wash: "from-amber-500/12 via-transparent to-transparent",
    kicker: "COMPETICIONES UEFA",
  },
  release_clause_paid: {
    label: "Clausulazo",
    icon: Bell,
    tone: "text-fuchsia-300 bg-fuchsia-400/10 border-fuchsia-400/25",
    accent: "#e879f9",
    wash: "from-fuchsia-500/12 via-transparent to-transparent",
    kicker: "SALIDA POR CLÁUSULA",
  },
  financial_income: {
    label: "Ingreso del club",
    icon: Coins,
    tone: "text-emerald-300 bg-emerald-400/10 border-emerald-400/25",
    accent: "#34d399",
    wash: "from-emerald-500/12 via-transparent to-transparent",
    kicker: "INGRESOS Y PREMIOS",
  },
  club_life: {
    label: "Directiva",
    icon: Briefcase,
    tone: "text-violet-300 bg-violet-400/10 border-violet-400/25",
    accent: "#a78bfa",
    wash: "from-violet-500/12 via-transparent to-transparent",
    kicker: "VIDA DEL CLUB",
  },
};

function formatEuro(amount: number): string {
  return new Intl.NumberFormat("es-ES", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 0,
  }).format(amount);
}

function formatDate(date: string): string {
  const parsed = new Date(`${date}T12:00:00Z`);
  if (!Number.isFinite(parsed.getTime())) return date;
  return new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(parsed);
}

export type NewsCenterNavigate = (to: string, search?: Record<string, string>) => void;

export function NewsCenter({
  save,
  onPersistSave,
  onNavigate,
}: {
  save: SaveGame;
  /** Persiste el save modificado (buzón/noticias) y refresca la pantalla. */
  onPersistSave: (nextSave: SaveGame) => void;
  /** Navegación al abrir una novedad de mercado/chat. */
  onNavigate?: NewsCenterNavigate;
}) {
  const [tab, setTab] = useState<TabKey>("todo");
  const [expandedNewsId, setExpandedNewsId] = useState<string | null>(null);
  const [newsReadOverrides, setNewsReadOverrides] = useState<Set<string>>(() => new Set());

  const marketItems = useNotificationsStore((state) => state.items);
  const markMarketRead = useNotificationsStore((state) => state.markNotificationRead);
  const markAllMarketRead = useNotificationsStore((state) => state.markAllRead);

  const mailbox = useMemo(
    () =>
      [...(save.seasonNotifications ?? [])]
        // Compatibilidad con partidas que ya guardaron avisos de hat-trick:
        // se ocultan también los mensajes antiguos al migrar el buzón.
        .filter((item) => !["player_hat_trick", "player_of_match"].includes(item.type as string))
        .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id)),
    [save.seasonNotifications],
  );

  const news = useMemo(() => {
    const state = normalizeNewsState(save.news);
    return state.stories
      .map((story) => ({
        ...renderNewsEvent(story.event),
        read: story.read || newsReadOverrides.has(story.event.id),
      }))
      .sort((a, b) => b.event.date.localeCompare(a.event.date));
  }, [save.news, newsReadOverrides]);

  const unread: Record<SourceKey, number> = {
    buzon: mailbox.filter((item) => !item.read).length,
    mercado: marketItems.filter((item) => !item.read).length,
    noticias: news.filter((item) => !item.read).length,
  };
  const totalUnread = unread.buzon + unread.mercado + unread.noticias;

  const club = useMemo(() => {
    if (!save.myTeamId) return null;
    try {
      return teamById(save.myTeamId, { teamLeagueOverrides: save.teamLeagueOverrides });
    } catch {
      return null;
    }
  }, [save.myTeamId, save.teamLeagueOverrides]);
  const clubLeagueName = club ? (LEAGUES[String(club.league)]?.name ?? String(club.league)) : "";
  const squadById = useMemo(() => {
    if (!save.myTeamId) return new Map<string, Player>();
    try {
      const squad = usePlayersStore.getState().getSimSquad(save.myTeamId);
      return new Map<string, Player>(squad.map((player) => [String(player.id), player] as const));
    } catch {
      return new Map<string, Player>();
    }
  }, [save.myTeamId, save.seasonNotifications]);

  const persistMailbox = (next: SeasonNotification[]) => {
    onPersistSave({ ...save, seasonNotifications: next });
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("career-season-notifications-updated"));
    }
  };

  const markMailboxRead = (id: string) => {
    const current = save.seasonNotifications ?? [];
    if (!current.some((item) => item.id === id && !item.read)) return;
    persistMailbox(current.map((item) => (item.id === id ? { ...item, read: true } : item)));
  };

  const markNewsRead = (id: string) => {
    if (!save.news) return;
    setNewsReadOverrides((current) => new Set(current).add(id));
    onPersistSave({ ...save, news: markNewsStoryRead(normalizeNewsState(save.news), id) });
  };

  const markAllRead = () => {
    const currentMailbox = save.seasonNotifications ?? [];
    let nextSave: SaveGame = save;
    if (currentMailbox.some((item) => !item.read)) {
      nextSave = {
        ...nextSave,
        seasonNotifications: currentMailbox.map((item) =>
          item.read ? item : { ...item, read: true },
        ),
      };
    }
    if (save.news && news.some((item) => !item.read)) {
      const state = normalizeNewsState(save.news);
      nextSave = {
        ...nextSave,
        news: {
          ...state,
          stories: state.stories.map((story) => (story.read ? story : { ...story, read: true })),
        },
      };
      setNewsReadOverrides(new Set(news.map((item) => item.id)));
    }
    if (nextSave !== save) {
      onPersistSave(nextSave);
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("career-season-notifications-updated"));
      }
    }
    if (unread.mercado > 0) markAllMarketRead();
  };

  const openMarketItem = (item: MarketNotification) => {
    markMarketRead(item.id);
    if (!onNavigate) return;
    if (item.section === "mailbox" || item.kind === "mailbox") {
      onNavigate("/chat");
    } else {
      onNavigate("/transfers", {
        q: "",
        tab: item.section === "offers" ? "offers" : "deals",
      });
    }
  };

  const openNewsItem = (id: string) => {
    setExpandedNewsId((current) => (current === id ? null : id));
    markNewsRead(id);
  };

  const tabs: Array<{ key: TabKey; label: string; badge: number }> = [
    { key: "todo", label: "Todo", badge: totalUnread },
    { key: "buzon", label: SOURCE_LABEL.buzon, badge: unread.buzon },
    { key: "mercado", label: SOURCE_LABEL.mercado, badge: unread.mercado },
    { key: "noticias", label: SOURCE_LABEL.noticias, badge: unread.noticias },
  ];

  const feed = useMemo(() => {
    type Entry = {
      key: string;
      source: SourceKey;
      date: string;
      title: string;
      text: string;
      read: boolean;
      open: () => void;
    };
    const entries: Entry[] = [
      ...mailbox.map((item) => ({
        key: `buzon-${item.id}`,
        source: "buzon" as const,
        date: item.date,
        title: item.playerName ?? META[item.type]?.label ?? "Comunicado",
        text: item.message,
        read: Boolean(item.read),
        open: () => markMailboxRead(item.id),
      })),
      ...marketItems.map((item) => ({
        key: `mercado-${item.id}`,
        source: "mercado" as const,
        date: item.date,
        title: item.title ?? "Novedad de mercado",
        text: item.text,
        read: item.read,
        open: () => openMarketItem(item),
      })),
      ...news.map((item) => ({
        key: `noticias-${item.id}`,
        source: "noticias" as const,
        date: item.event.date,
        title: item.title,
        text: item.intro,
        read: item.read,
        open: () => {
          setTab("noticias");
          openNewsItem(item.id);
        },
      })),
    ];
    return entries.sort((a, b) => b.date.localeCompare(a.date) || a.key.localeCompare(b.key));
    // openMarketItem/markMailboxRead dependen del save actual; el feed se
    // recalcula cuando cambian las listas fuente.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mailbox, marketItems, news]);

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-6">
      <header className="relative overflow-hidden rounded-2xl border border-border/60 bg-card/70 p-5 shadow-lg shadow-black/5 sm:flex sm:items-center sm:justify-between">
        <div className="pointer-events-none absolute -right-12 -top-20 h-48 w-48 rounded-full bg-primary/10 blur-3xl" />
        <div className="relative flex min-w-0 items-center gap-4">
          <div className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl border border-primary/25 bg-primary/10 text-primary shadow-inner">
            <Bell className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-[0.6rem] font-black uppercase tracking-[0.22em] text-primary">
              Centro de comunicaciones
            </p>
            <h1 className="text-2xl font-black tracking-tight">Novedades</h1>
            <p className="mt-1 text-xs text-muted-foreground">
              Buzón, mercado, chat y noticias de tu carrera, reunidos en un solo lugar.
            </p>
          </div>
        </div>
        <div className="relative mt-4 flex items-center gap-3 sm:mt-0">
          {club && (
            <div className="flex min-w-0 items-center gap-2 rounded-xl border border-border/50 bg-background/50 px-3 py-2">
              <TeamLogo teamName={club.name} leagueName={clubLeagueName} size={30} />
              <div className="min-w-0">
                <p className="truncate text-xs font-black">{club.name}</p>
                <p className="text-[0.58rem] text-muted-foreground">Tu club</p>
              </div>
            </div>
          )}
          <div className="rounded-xl border border-border/60 bg-background/60 px-3 py-2 text-right">
            <p className="text-[0.55rem] font-bold uppercase tracking-wider text-muted-foreground">
              Sin leer
            </p>
            <p className="text-xl font-black">{totalUnread}</p>
          </div>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <nav
          aria-label="Fuentes de novedades"
          className="flex flex-wrap gap-1 rounded-xl border border-border/70 bg-card/50 p-1"
        >
          {tabs.map((item) => {
            const active = tab === item.key;
            return (
              <button
                key={item.key}
                type="button"
                aria-pressed={active}
                onClick={() => setTab(item.key)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-bold transition ${
                  active
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                }`}
              >
                {item.label}
                {item.badge > 0 && (
                  <span
                    className={`grid min-w-5 place-items-center rounded-full px-1 text-[0.62rem] font-black ${
                      active ? "bg-primary-foreground/20" : "bg-yellow-400 text-black"
                    }`}
                    aria-label={`${item.badge} sin leer`}
                  >
                    {item.badge > 99 ? "99+" : item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
        {totalUnread > 0 && (
          <button
            type="button"
            onClick={markAllRead}
            className="ml-auto inline-flex items-center gap-2 rounded-xl border border-border/60 bg-card/70 px-3.5 py-2 text-xs font-bold shadow-sm transition hover:border-primary/40 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <CheckCheck className="h-4 w-4" aria-hidden="true" />
            Marcar todo como leído
          </button>
        )}
      </div>

      {tab === "todo" && (
        <section aria-label="Todas las novedades" className="space-y-2.5">
          {feed.length === 0 ? (
            <EmptyState
              title="No hay novedades todavía"
              text="Aquí aparecerán los comunicados del club, las novedades de mercado y chat y las noticias de tu carrera."
            />
          ) : (
            feed.map((entry) => (
              <button
                key={entry.key}
                type="button"
                onClick={entry.open}
                className={`w-full rounded-2xl border p-3.5 text-left transition hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${
                  entry.read
                    ? "border-border/55 bg-card/50"
                    : "border-primary/30 bg-card/85 shadow-md shadow-black/5"
                }`}
              >
                <span className="flex flex-wrap items-center gap-2">
                  <span className="rounded-md border border-border/60 bg-background/50 px-2 py-0.5 text-[0.58rem] font-black uppercase tracking-wide text-muted-foreground">
                    {SOURCE_LABEL[entry.source]}
                  </span>
                  {!entry.read && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-[0.55rem] font-black uppercase tracking-wide text-red-500">
                      <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                      No leído
                    </span>
                  )}
                  <span className="ml-auto text-[0.62rem] text-muted-foreground">
                    {formatDate(entry.date)}
                  </span>
                </span>
                <span className="mt-1.5 block text-sm font-black leading-tight">{entry.title}</span>
                <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                  {entry.text}
                </span>
              </button>
            ))
          )}
        </section>
      )}

      {tab === "buzon" && (
        <section aria-label="Buzón" className="space-y-3">
          {mailbox.length === 0 ? (
            <EmptyState
              title="No hay comunicados todavía"
              text="Aquí aparecerán las noticias del equipo, los premios deportivos y todos los ingresos del club que no procedan de fichajes."
            />
          ) : (
            mailbox.map((item) => {
              const meta = META[item.type];
              const Icon = meta.icon;
              const player = item.playerId ? squadById.get(String(item.playerId)) : undefined;
              const playerName = item.playerName ?? player?.name ?? "Jugador";
              const playerImage = item.playerId
                ? faceUrl(item.playerId, player?.cardImage)
                : undefined;
              const playerRole = roleFromPosition(player?.positions?.[0] ?? "MID");
              const hasPlayer = Boolean(item.playerId || item.playerName);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => markMailboxRead(item.id)}
                  aria-label={`${item.read ? "Mensaje leído" : "Marcar como leído"}: ${item.message}`}
                  className={`group relative w-full overflow-hidden rounded-2xl border text-left transition duration-200 hover:-translate-y-px hover:border-primary/40 hover:shadow-xl hover:shadow-black/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${item.read ? "border-border/55 bg-card/50" : "border-primary/30 bg-card/85 shadow-md shadow-black/5"}`}
                >
                  <div
                    className={`pointer-events-none absolute inset-0 bg-gradient-to-br ${meta.wash}`}
                  />
                  <div className="relative flex items-stretch">
                    <div className="w-1 shrink-0" style={{ backgroundColor: meta.accent }} />
                    <div className="flex min-w-0 flex-1 flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:gap-4 sm:p-4">
                      <div className="flex min-w-0 flex-1 items-start gap-3">
                        <div
                          className={`mt-0.5 grid h-10 w-10 shrink-0 place-items-center rounded-xl border ${meta.tone}`}
                        >
                          <Icon className="h-[18px] w-[18px]" aria-hidden="true" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                            <span className="text-[0.56rem] font-black uppercase tracking-[0.16em] text-muted-foreground">
                              {meta.kicker}
                            </span>
                            {!item.read && (
                              <span className="inline-flex items-center gap-1 rounded-full border border-red-500/30 bg-red-500/10 px-2 py-0.5 text-[0.55rem] font-black uppercase tracking-wide text-red-500">
                                <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                                No leído
                              </span>
                            )}
                          </div>
                          <div className="mt-1 flex flex-wrap items-center gap-2">
                            <h2 className="text-sm font-black leading-tight sm:text-[0.95rem]">
                              {hasPlayer ? playerName : meta.label}
                            </h2>
                            <span
                              className={`rounded-md border px-2 py-0.5 text-[0.55rem] font-bold ${meta.tone}`}
                            >
                              {item.category ?? meta.label}
                            </span>
                            {Number.isFinite(Number(item.amount)) && Number(item.amount) > 0 && (
                              <span
                                className={`rounded-lg border px-2.5 py-1 text-xs font-black tabular-nums ${meta.tone}`}
                              >
                                +{formatEuro(Number(item.amount))}
                              </span>
                            )}
                          </div>
                          <p className="mt-1.5 max-w-2xl text-xs leading-relaxed text-muted-foreground sm:text-[0.8rem]">
                            {item.message}
                          </p>
                          <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-[0.61rem] text-muted-foreground/80">
                            <span>{formatDate(item.date)}</span>
                            <span className="opacity-50">·</span>
                            <span>Temporada {item.season}</span>
                            {club && (
                              <>
                                <span className="opacity-50">·</span>
                                <span className="font-semibold">{club.name}</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      {hasPlayer && (
                        <div
                          className={`relative order-first flex h-[92px] w-[92px] shrink-0 items-center justify-center self-center rounded-2xl border border-white/10 bg-gradient-to-br from-background/90 via-secondary/45 to-background/75 shadow-inner sm:h-[104px] sm:w-[104px] ${item.read ? "opacity-80" : ""}`}
                        >
                          <div
                            className="pointer-events-none absolute inset-2 rounded-full blur-xl"
                            style={{ backgroundColor: `${meta.accent}24` }}
                          />
                          <PlayerFace
                            name={playerName}
                            image={playerImage}
                            role={playerRole}
                            size={82}
                            showRing={false}
                            className="relative z-10 border-2 border-white/15 bg-secondary shadow-xl"
                          />
                        </div>
                      )}
                      <div className="hidden h-8 w-8 shrink-0 place-items-center rounded-full border border-border/50 bg-background/40 text-muted-foreground transition group-hover:translate-x-0.5 group-hover:text-foreground sm:grid">
                        <ChevronRight className="h-4 w-4" aria-hidden="true" />
                      </div>
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </section>
      )}

      {tab === "mercado" && (
        <section aria-label="Mercado y chat" className="space-y-2.5">
          {marketItems.length === 0 ? (
            <EmptyState
              title="Sin novedades de mercado ni chat"
              text="Aquí verás ofertas, negociaciones y mensajes de tus jugadores en cuanto se produzcan."
            />
          ) : (
            marketItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => openMarketItem(item)}
                className="block w-full text-left transition hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                aria-label={`${item.title ?? "Novedad"}: ${item.text}`}
              >
                <NotificationCard item={item} compact showUnread />
              </button>
            ))
          )}
        </section>
      )}

      {tab === "noticias" && (
        <section aria-label="Noticias" className="space-y-2.5">
          {news.length === 0 ? (
            <EmptyState
              title="Todavía no hay noticias"
              text="Aquí aparecerán hechos comprobados de tu carrera: resultados relevantes, cambios en la tabla, actuaciones individuales, lesiones y movimientos de mercado."
            />
          ) : (
            news.map((item) => {
              const expanded = expandedNewsId === item.id;
              return (
                <article
                  key={item.id}
                  className={`overflow-hidden rounded-2xl border ${
                    item.read
                      ? "border-border/55 bg-card/50"
                      : "border-primary/30 bg-card/85 shadow-md shadow-black/5"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => openNewsItem(item.id)}
                    aria-expanded={expanded}
                    className="w-full p-3.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-background/50 px-2 py-0.5 text-[0.58rem] font-black uppercase tracking-wide text-muted-foreground">
                        <Newspaper className="h-3 w-3" aria-hidden="true" />
                        {item.category}
                      </span>
                      {!item.read && (
                        <span className="rounded-full bg-yellow-300 px-2 py-0.5 text-[0.55rem] font-black uppercase tracking-wide text-black">
                          Nueva
                        </span>
                      )}
                      <span className="ml-auto text-[0.62rem] text-muted-foreground">
                        {formatDate(item.event.date)}
                      </span>
                    </span>
                    <span className="mt-1.5 block text-sm font-black leading-tight">
                      {item.title}
                    </span>
                    <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                      {item.intro}
                    </span>
                  </button>
                  {expanded && (
                    <p className="border-t border-border/50 px-3.5 py-3 text-sm leading-7 text-foreground/90">
                      {item.body}
                    </p>
                  )}
                </article>
              );
            })
          )}
        </section>
      )}
    </div>
  );
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return (
    <div className="flex min-h-[260px] flex-col items-center justify-center rounded-2xl border border-border/60 bg-card/40 px-6 text-center text-muted-foreground">
      <div className="grid h-16 w-16 place-items-center rounded-2xl border border-border/50 bg-background/60">
        <Bell className="h-7 w-7 opacity-50" aria-hidden="true" />
      </div>
      <p className="mt-4 font-bold text-foreground">{title}</p>
      <p className="mt-1 max-w-md text-xs">{text}</p>
    </div>
  );
}
