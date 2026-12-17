import { useMemo, useState } from "react";
import { ArrowRight, BadgeCheck } from "lucide-react";
import { teamById, getAllTeams, LEAGUES, type LeagueId } from "@/data/teams";
import { formatEuro } from "@/store/playersStore";
import {
  describeTransfer,
  getPlayer,
  type Rumor,
  type TransferRecord,
  type TransferSummary,
} from "@/lib/transfers";
import type { UserDeal } from "@/lib/transfers";
import { TeamLogo } from "@/components/TeamLogo";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { fcPlayerById } from "@/store/playersStore";
import { LeagueLogo } from "@/components/LeagueLogo";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

interface Props {
  rumors: Rumor[];
  /** Rumores de toda la ventana de mercado, para los filtros por club. */
  windowRumors?: Rumor[];
  history: TransferRecord[];
  summary: TransferSummary | null;
  /** Negociaciones del usuario, para el filtro "mi club". */
  userDeals?: UserDeal[];
  myTeamId?: string | null;
  /** Periodo elegido fuera (año/ventana), p. ej. «Verano 2026». */
  periodLabel?: string | null;
  /** Hay filtro externo de año/ventana/operación: se pinta más historial. */
  externalFilterActive?: boolean;
}

/** Ligas que forman las "5 grandes". */
const TOP5: LeagueId[] = ["premier", "laliga", "seriea", "bundesliga", "ligue1"] as LeagueId[];

type Scope = "all" | "top5" | LeagueId;

/** Orden de la lista de traspasos recientes. */
type HistorySort = "recent" | "fee-desc" | "fee-asc";

/** Precio mínimo del traspaso mostrado. */
type MinFee = "all" | "1" | "10" | "25" | "50" | "100";

const MIN_FEE_VALUES: Record<MinFee, number> = {
  all: 0,
  "1": 1_000_000,
  "10": 10_000_000,
  "25": 25_000_000,
  "50": 50_000_000,
  "100": 100_000_000,
};

const MIN_FEE_LABELS: Record<MinFee, string> = {
  all: "Cualquier precio",
  "1": "Desde 1M €",
  "10": "Desde 10M €",
  "25": "Desde 25M €",
  "50": "Desde 50M €",
  "100": "Desde 100M €",
};

function clubName(clubId: string | null): string {
  if (!clubId) return "Agente libre";
  try {
    return teamById(clubId)?.name ?? clubId;
  } catch {
    return clubId;
  }
}

function leagueOfClub(clubId: string | null): string | null {
  if (!clubId) return null;
  try {
    return teamById(clubId)?.league ?? null;
  } catch {
    return null;
  }
}

function getLeagueName(leagueId: string | undefined | null): string {
  if (!leagueId) return "";
  return LEAGUES[leagueId as LeagueId]?.name ?? leagueId;
}

/** Club actual del jugador de un rumor (para filtrar "quién sale de mi club"). */
function playerClubOf(playerId: string | null): string | null {
  if (!playerId) return null;
  try {
    return getPlayer(playerId)?.clubId ?? null;
  } catch {
    return null;
  }
}

/** Escudo de un club a partir de su id (null = agente libre: sin escudo). */
function ClubBadge({ clubId, size = 20 }: { clubId: string | null; size?: number }) {
  if (!clubId) return null;
  let team: ReturnType<typeof teamById> | null = null;
  try {
    team = teamById(clubId);
  } catch {
    team = null;
  }
  if (!team) return null;
  return (
    <TeamLogo
      teamName={team.name}
      leagueName={getLeagueName(team.league)}
      size={size}
      className="shrink-0"
    />
  );
}

/** Rumores del día y últimas operaciones cerradas por toda la liga. */
export function MarketFeed({
  rumors,
  windowRumors,
  history,
  summary,
  userDeals = [],
  myTeamId = null,
  periodLabel = null,
  externalFilterActive = false,
}: Props) {
  const [scope, setScope] = useState<Scope>("all");
  const [teamId, setTeamId] = useState<string>("all");
  // Orden y precio mínimo de la lista de traspasos recientes.
  const [historySort, setHistorySort] = useState<HistorySort>("recent");
  const [minFee, setMinFee] = useState<MinFee>("all");

  const leagueOptions = useMemo(
    () =>
      Object.values(LEAGUES).sort((a, b) => a.name.localeCompare(b.name, "es")) as {
        id: string;
        name: string;
        flag: string;
      }[],
    [],
  );

  // Equipos disponibles según el ámbito elegido.
  const teamOptions = useMemo(() => {
    const leagues: string[] =
      scope === "all" ? [] : scope === "top5" ? (TOP5 as string[]) : [scope as string];
    const teams = getAllTeams().filter((t) => leagues.length === 0 || leagues.includes(t.league));
    return teams
      .slice()
      .sort((a, b) => a.name.localeCompare(b.name, "es"))
      .map((t) => ({ id: t.id, name: t.name }));
  }, [scope]);

  /** ¿Está este club dentro del filtro activo? */
  const clubInScope = useMemo(() => {
    return (clubId: string | null): boolean => {
      if (!clubId) return false;
      if (teamId !== "all") return clubId === teamId;
      if (scope === "all") return true;
      const league = leagueOfClub(clubId);
      if (!league) return false;
      return scope === "top5" ? (TOP5 as string[]).includes(league) : league === scope;
    };
  }, [scope, teamId]);

  const noFilter = scope === "all" && teamId === "all";

  const baseHistory = useMemo(() => {
    // `history` ya llega del motor de más reciente a más antiguo. Reordenamos
    // por fecha descendente (estable) para que arriba salga siempre lo último.
    const ordered = history
      .map((record, index) => ({ record, index }))
      .sort((a, b) =>
        a.record.date === b.record.date
          ? a.index - b.index
          : a.record.date < b.record.date
            ? 1
            : -1,
      )
      .map((entry) => entry.record);
    if (noFilter) return ordered;
    // Con un filtro activo se muestra el historial completo de esa liga o
    // club en la ventana, no sólo las últimas operaciones.
    return ordered.filter((r) => clubInScope(r.fromClubId) || clubInScope(r.toClubId));
  }, [history, clubInScope, noFilter]);

  /**
   * Traspasos recientes con el orden elegido: por fecha o por precio, para
   * poder ver de un vistazo las operaciones más caras del mercado.
   */
  const filteredHistory = useMemo(() => {
    const threshold = MIN_FEE_VALUES[minFee];
    const filtered = threshold > 0 ? baseHistory.filter((r) => r.fee >= threshold) : baseHistory;
    const sorted =
      historySort === "recent"
        ? filtered
        : filtered
            .slice()
            .sort((a, b) => (historySort === "fee-desc" ? b.fee - a.fee : a.fee - b.fee));
    // El límite de aquí es sólo de renderizado (cuántas filas se pintan);
    // el orden y el filtro ya se han calculado sobre el historial completo,
    // así que el "récord" y el top por precio siempre son los reales.
    const limit =
      noFilter && !externalFilterActive && historySort === "recent" && minFee === "all"
        ? 60
        : 600;
    return sorted.slice(0, limit);
  }, [baseHistory, historySort, minFee, noFilter, externalFilterActive]);

  const filteredRumors = useMemo(() => {
    if (noFilter) return rumors;
    // Al filtrar se lee el histórico completo de la ventana (los rumores
    // "frescos" son sólo de los últimos días).
    const source = windowRumors && windowRumors.length > 0 ? windowRumors : rumors;
    return source.filter(
      (rumor) =>
        clubInScope(rumor.clubId) ||
        clubInScope(rumor.targetClubId ?? playerClubOf(rumor.playerId)),
    );
  }, [rumors, windowRumors, clubInScope, noFilter]);

  /**
   * Las negociaciones activas del usuario se muestran como noticias normales
   * dentro del mismo feed, no como un bloque fijado arriba. Así conservan la
   * misma jerarquía visual y respetan los filtros de club/liga.
   */
  const feedItems = useMemo(() => {
    const rumorItems = filteredRumors.map((rumor) => ({
      kind: "rumor" as const,
      date: rumor.date,
      rumor,
    }));

    const dealItems = userDeals
      .filter((deal) => deal.stage !== "failed")
      .filter((deal) => {
        if (teamId !== "all") {
          return deal.userClubId === teamId || deal.otherClubId === teamId;
        }
        if (scope === "all") return true;
        return clubInScope(deal.userClubId) || clubInScope(deal.otherClubId);
      })
      .map((deal) => ({
        kind: "deal" as const,
        date: deal.updatedOn,
        deal,
      }));

    // Tope sólo de renderizado: el filtro ya se calculó sobre la ventana
    // completa, así que filtrar por un club encuentra todas sus operaciones;
    // pintar miles de filas (filtro por liga) sólo haría la página lenta.
    return [...rumorItems, ...dealItems]
      .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1))
      .slice(0, 400);
  }, [filteredRumors, userDeals, teamId, scope, clubInScope]);

  const filteredSummary = useMemo(() => {
    if (noFilter || !summary) return summary;
    const scoped = history.filter((r) => clubInScope(r.fromClubId) || clubInScope(r.toClubId));
    const fees = scoped.reduce((sum, r) => sum + r.fee, 0);
    const record = scoped.reduce<TransferRecord | null>(
      (best, r) => (best === null || r.fee > best.fee ? r : best),
      null,
    );
    return { ...summary, total: scoped.length, totalFees: fees, record };
  }, [summary, history, clubInScope, noFilter]);

  const scopeLabel =
    teamId !== "all"
      ? clubName(teamId)
      : scope === "all"
        ? "Todas las ligas"
        : scope === "top5"
          ? "5 grandes ligas"
          : getLeagueName(scope);

  return (
    <div className="mk-section">
      {/* Filtros del feed */}
      <div className="sq-toolbar">
        <div className="sq-toolbar__row">
          <div className="mk-field" style={{ flex: "1 1 14rem", maxWidth: "18rem" }}>
            <Select
              value={scope}
              onValueChange={(value) => {
                setScope(value as Scope);
                setTeamId("all");
              }}
            >
              <SelectTrigger aria-label="Liga">
                <SelectValue placeholder="Todas las ligas" />
              </SelectTrigger>
              <SelectContent className="max-h-80">
                <SelectItem value="all">Todas las ligas</SelectItem>
                <SelectItem value="top5">5 grandes ligas</SelectItem>
                {leagueOptions.map((l) => (
                  <SelectItem key={l.id} value={l.id}>
                    <span className="flex items-center gap-2">
                      <LeagueLogo league={l.name} size="sm" fallback={<span>{l.flag}</span>} />
                      <span className="truncate">{l.name}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="mk-field" style={{ flex: "1 1 14rem", maxWidth: "18rem" }}>
            <Select value={teamId} onValueChange={setTeamId}>
              <SelectTrigger aria-label="Equipo">
                <SelectValue placeholder="Todos los equipos" />
              </SelectTrigger>
              <SelectContent className="max-h-80">
                <SelectItem value="all">Todos los equipos</SelectItem>
                {teamOptions.map((t) => (
                  <SelectItem key={t.id} value={t.id}>
                    <span className="flex items-center gap-2">
                      <ClubBadge clubId={t.id} size={18} />
                      <span className="truncate">{t.name}</span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          {(scope !== "all" || teamId !== "all") && (
            <button
              type="button"
              className="mk-clear"
              onClick={() => {
                setScope("all");
                setTeamId("all");
              }}
            >
              Quitar filtro
            </button>
          )}
        </div>
      </div>

      <div className="mk-feed">
        {/* Fichajes confirmados */}
        <section className="ct-card mk-confirmed" aria-labelledby="mk-closed-title">
          <div className="ct-card__head">
            <div className="ct-card__title-wrap">
              <span className="ct-card__icon" aria-hidden="true">
                <BadgeCheck className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h2 id="mk-closed-title" className="ct-card__title">
                  Fichajes confirmados
                </h2>
                <p className="ct-card__subtitle">
                  {periodLabel ? `${scopeLabel} · ${periodLabel}` : scopeLabel}
                </p>
              </div>
            </div>
          </div>
          <div className="ct-card__body flex flex-col gap-3">
            <div
              className="mk-fields"
              style={{ gridTemplateColumns: "repeat(auto-fill, minmax(9.5rem, 1fr))" }}
            >
              <label className="mk-field">
                <span className="mk-field__label">Orden</span>
                <select
                  className="mk-select"
                  value={historySort}
                  onChange={(e) => setHistorySort(e.target.value as HistorySort)}
                >
                  <option value="recent">Más recientes</option>
                  <option value="fee-desc">Más caros</option>
                  <option value="fee-asc">Más baratos</option>
                </select>
              </label>
              <label className="mk-field">
                <span className="mk-field__label">Importe</span>
                <select
                  className="mk-select"
                  value={minFee}
                  onChange={(e) => setMinFee(e.target.value as MinFee)}
                >
                  {(Object.keys(MIN_FEE_LABELS) as MinFee[]).map((key) => (
                    <option key={key} value={key}>
                      {MIN_FEE_LABELS[key]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            {filteredSummary && filteredSummary.total > 0 && (
              <dl className="mk-feed-sum">
                <div>
                  <dt>Operaciones</dt>
                  <dd>{filteredSummary.total}</dd>
                </div>
                <div>
                  <dt>Gasto total</dt>
                  <dd>{formatEuro(filteredSummary.totalFees)}</dd>
                </div>
                <div>
                  <dt>Récord</dt>
                  <dd>{filteredSummary.record ? formatEuro(filteredSummary.record.fee) : "—"}</dd>
                </div>
              </dl>
            )}

            {filteredHistory.length === 0 ? (
              <p className="ct-empty__text">
                {noFilter && !externalFilterActive
                  ? "Todavía no se ha cerrado ninguna operación."
                  : periodLabel
                    ? `Sin operaciones cerradas en ${periodLabel.toLowerCase()} para este filtro.`
                    : "Este filtro no tiene operaciones cerradas todavía."}
              </p>
            ) : (
              <ul className="mk-deals-list">
                {filteredHistory.map((record) => {
                  const rawPlayer = fcPlayerById(record.playerId);
                  const marketPlayer = getPlayer(record.playerId);
                  const playerPosition = rawPlayer?.Position ?? marketPlayer?.position ?? "MID";
                  return (
                    <li key={record.id}>
                      <PlayerFace
                        name={record.playerName}
                        image={rawPlayer?.card}
                        role={roleFromPosition(playerPosition)}
                        size={36}
                        showRing={false}
                      />
                      <span className="mk-route" aria-hidden="true">
                        <ClubBadge clubId={record.fromClubId} size={18} />
                        <ArrowRight />
                        <ClubBadge clubId={record.toClubId} size={18} />
                      </span>
                      <div className="min-w-0">
                        <p className="mk-deals-list__name">
                          <span className="mk-official">Oficial</span>
                          {record.playerName}
                        </p>
                        <p className="mk-deals-list__sub">
                          {record.isReleaseClause || record.fee <= 0
                            ? describeTransfer(record)
                            : `${clubName(record.fromClubId)} → ${clubName(record.toClubId)}`}
                        </p>
                      </div>
                      <span className="mk-deals-list__fee">
                        {record.fee > 0
                          ? formatEuro(record.fee)
                          : record.type.startsWith("loan")
                            ? "Cesión"
                            : record.type === "free"
                              ? "Libre"
                              : "—"}
                        <small>{record.date}</small>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </section>
        {/* Rumores: columna del periódico, a la derecha */}
        <section className="ct-paper" aria-labelledby="mk-paper-title">
          <div className="ct-paper__mast">
            <span className="ct-paper__rule" aria-hidden="true" />
            <div className="ct-paper__mast-row">
              <h2 id="mk-paper-title" className="ct-paper__name">
                Rumores del mercado
              </h2>
              <span className="ct-paper__edition">
                {periodLabel ? `${scopeLabel} · ${periodLabel}` : scopeLabel}
              </span>
            </div>
            <span className="ct-paper__rule" aria-hidden="true" />
          </div>

          {feedItems.length === 0 ? (
            <p className="mk-paper-empty">
              Sin rumores para este filtro. Prueba con otra liga u otro equipo.
            </p>
          ) : (
            <ul className="mk-paper-list">
              {feedItems.map((item) => {
                if (item.kind === "deal") {
                  const deal = item.deal;
                  const marketPlayer = getPlayer(deal.playerId);
                  const rawPlayer = fcPlayerById(deal.playerId);
                  const playerPosition = rawPlayer?.Position ?? marketPlayer?.position ?? "MID";
                  const isFreeAgentDeal = deal.offer.type === "free";
                  const sellerClubId = isFreeAgentDeal
                    ? null
                    : deal.direction === "in"
                      ? deal.otherClubId
                      : deal.userClubId;
                  const buyerClubId = deal.direction === "in" ? deal.userClubId : deal.otherClubId;
                  return (
                    <li key={`deal:${deal.id}`} className="mk-paper-item">
                      <PlayerFace
                        name={deal.playerName}
                        image={rawPlayer?.card}
                        role={roleFromPosition(playerPosition)}
                        size={44}
                        showRing={false}
                      />
                      <div className="min-w-0">
                        <p className="mk-paper-item__kicker">
                          <span data-mine>Tu club</span>
                          <span>{deal.updatedOn}</span>
                        </p>
                        <p className="mk-paper-item__head">
                          {deal.direction === "in"
                            ? isFreeAgentDeal
                              ? `Tu club negocia el fichaje de ${deal.playerName}, agente libre.`
                              : `Tu club negocia el fichaje de ${deal.playerName} con el ${clubName(deal.otherClubId)}.`
                            : `El ${clubName(deal.otherClubId)} negocia el fichaje de ${deal.playerName}.`}
                        </p>
                        <p className="mk-paper-item__route">
                          {sellerClubId ? (
                            <ClubBadge clubId={sellerClubId} size={16} />
                          ) : (
                            <span>Libre</span>
                          )}
                          <ArrowRight aria-hidden="true" />
                          <ClubBadge clubId={buyerClubId} size={16} />
                          <span>
                            {isFreeAgentDeal
                              ? `Agente libre → ${clubName(buyerClubId)}`
                              : `${clubName(sellerClubId!)} → ${clubName(buyerClubId)}`}
                          </span>
                        </p>
                      </div>
                    </li>
                  );
                }

                const rumor = item.rumor;
                const marketPlayer = rumor.playerId ? getPlayer(rumor.playerId) : null;
                const rawPlayer = rumor.playerId ? fcPlayerById(rumor.playerId) : undefined;
                const sellerClubId = rumor.targetClubId ?? marketPlayer?.clubId ?? null;
                const playerPosition = rawPlayer?.Position ?? marketPlayer?.position ?? "MID";
                const reliability = Math.round(rumor.reliability * 100);
                const bars = Math.max(1, Math.min(5, Math.round(rumor.reliability * 5)));

                return (
                  <li key={rumor.id} className="mk-paper-item">
                    <PlayerFace
                      name={marketPlayer?.name ?? "Jugador"}
                      image={rawPlayer?.card}
                      role={roleFromPosition(playerPosition)}
                      size={44}
                      showRing={false}
                    />
                    <div className="min-w-0">
                      <p className="mk-paper-item__kicker">
                        <span>{RUMOR_KIND_LABEL[rumor.kind] ?? "Rumor"}</span>
                        <span>{rumor.date}</span>
                        <span className="mk-reliability" title={`Fiabilidad ${reliability}%`}>
                          {Array.from({ length: 5 }, (_, i) => (
                            <i key={i} data-on={i < bars || undefined} />
                          ))}
                          <span className="sr-only">Fiabilidad {reliability}%</span>
                        </span>
                      </p>
                      <p className="mk-paper-item__head">{rumor.text}</p>
                      <p className="mk-paper-item__route">
                        <ClubBadge clubId={sellerClubId} size={16} />
                        {sellerClubId && <ArrowRight aria-hidden="true" />}
                        <ClubBadge clubId={rumor.clubId} size={16} />
                        <span>
                          {sellerClubId
                            ? `${clubName(sellerClubId)} → ${clubName(rumor.clubId)}`
                            : clubName(rumor.clubId)}
                        </span>
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

const RUMOR_KIND_LABEL: Record<string, string> = {
  interest: "Interés",
  "wants-out": "Quiere salir",
  searching: "Busca refuerzos",
  "bid-war": "Puja",
  renewal: "Renovación",
  confirmed: "Oficial",
  loan: "Cesión oficial",
  clause: "Clausulazo",
};
