import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { SearchX } from "lucide-react";
import { toast } from "sonner";
import { loadSave, saveSave } from "@/lib/store";
import { teamById } from "@/data/teams";
import type { Position } from "@/data/players";
import { usePlayersStore, type FcPlayer } from "@/store/playersStore";
import { PlayersLoading, usePlayersReady } from "@/components/PlayersLoading";
import { useTransferMarket } from "@/hooks/useTransferMarket";
import { useUserMarket } from "@/hooks/useUserMarket";
import { PlayerDetailDialog } from "@/components/PlayerDetailDialogLazy";
import { LoanSearchModal } from "@/components/LoanSearchModal";
import { ContractNegotiationModal } from "@/components/contracts/ContractNegotiationModal";
import { RoomBackdrop } from "@/components/RoomBackdrop";
import {
  getPlayer,
  getPlayerAnnualWage,
  listForTransfer,
  unlistFromTransfer,
} from "@/lib/transfers";
import { saveTransferSystem } from "@/lib/transfers/Persistence";
import { SquadHeader } from "@/components/squad/SquadHeader";
import { SquadNotices } from "@/components/squad/SquadNotices";
import { SquadToolbar, type SquadView } from "@/components/squad/SquadToolbar";
import { LineHeader, SquadPlayerCard, SquadTable } from "@/components/squad/SquadList";
import { LockerRoomCard } from "@/components/squad/LockerRoomCard";
import {
  buildSquadRow,
  compareRows,
  LINE_ORDER,
  matchesNotice,
  SORT_LABEL,
  type NoticeFilter,
  type SortKey,
} from "@/components/squad/squadUtils";

export const Route = createFileRoute("/squad")({ component: SquadPage });

function readPref<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  if (typeof window === "undefined") return fallback;
  const value = window.localStorage.getItem(key) as T | null;
  return value && allowed.includes(value) ? value : fallback;
}

const SORT_KEYS = Object.keys(SORT_LABEL) as SortKey[];
const VIEWS: readonly SquadView[] = ["cards", "table"];
const SQUAD_ROOM_IMAGE = "/plantilla/sala.webp";

function SquadPage() {
  const navigate = useNavigate();
  const { loading } = usePlayersReady();
  const myTeamId = usePlayersStore((s) => s.myTeamId);
  const currentDate = usePlayersStore((s) => s.currentDate);
  const squad = usePlayersStore((s) => s.squad);
  const playerStats = usePlayersStore((s) => s.stats);
  const fixtures = usePlayersStore((s) => s.fixtures);
  const budget = usePlayersStore((s) => s.budget);
  const wageBudget = usePlayersStore((s) => s.wageBudget);
  const transferBudget = Math.max(0, budget - wageBudget);
  const setMyTeam = usePlayersStore((s) => s.setMyTeam);
  const hydrate = usePlayersStore((s) => s.hydrateMyTeam);
  const renewPlayerContract = usePlayersStore((s) => s.renewPlayerContract);
  const syncWageStateFromMarket = usePlayersStore((s) => s.syncWageStateFromMarket);
  const { isMarketOpen } = useTransferMarket();
  const market = useUserMarket(!!myTeamId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [renewalPlayerId, setRenewalPlayerId] = useState<string | null>(null);
  const [loanSearchPlayerId, setLoanSearchPlayerId] = useState<string | null>(null);
  const [loanSearchListed, setLoanSearchListed] = useState(false);
  const [listed, setListed] = useState<Set<string>>(() => new Set());

  const [query, setQuery] = useState("");
  const [line, setLine] = useState<Position | "all">("all");
  const [notice, setNotice] = useState<NoticeFilter | null>(null);
  const [sort, setSort] = useState<SortKey>(() => readPref("squad.sort", SORT_KEYS, "position"));
  const [view, setView] = useState<SquadView>(() => readPref("squad.view2", VIEWS, "table"));

  useEffect(() => {
    window.localStorage.setItem("squad.sort", sort);
  }, [sort]);
  useEffect(() => {
    window.localStorage.setItem("squad.view2", view);
  }, [view]);

  useEffect(() => {
    const save = loadSave();
    if (!save) {
      // Sin partida: la raíz muestra NoSaveState (fase J), sin redirección silenciosa.
      return;
    }
    if (!myTeamId) {
      setMyTeam(save.myTeamId);
    } else {
      hydrate();
    }
  }, [myTeamId, squad.length, navigate, setMyTeam, hydrate, syncWageStateFromMarket]);

  useEffect(() => {
    syncWageStateFromMarket();
    setListed(
      new Set(
        squad
          .filter((player) => getPlayer(String(player.ID))?.transferListed)
          .map((player) => String(player.ID)),
      ),
    );
  }, [myTeamId, squad, syncWageStateFromMarket]);

  // Temporada y sanciones viven en la partida guardada; se releen al cambiar de día.
  const saveInfo = useMemo(() => {
    const save = loadSave();
    const suspended = new Map<string, number>();
    for (const s of save?.suspensions?.[myTeamId ?? ""] ?? []) {
      if ((s.matchdaysRemaining ?? 0) > 0) {
        suspended.set(s.playerId, Math.max(suspended.get(s.playerId) ?? 0, s.matchdaysRemaining));
      }
    }
    return { season: save?.season ?? "", suspended };
  }, [myTeamId, currentDate, fixtures]);

  const rows = useMemo(
    () =>
      squad.map((p) =>
        buildSquadRow(p, playerStats[String(p.ID)], {
          listed: listed.has(String(p.ID)),
          suspendedMatches: saveInfo.suspended.get(String(p.ID)) ?? 0,
          currentDate,
        }),
      ),
    [squad, playerStats, listed, saveInfo, currentDate],
  );

  const teamMatches = useMemo(() => rows.reduce((max, r) => Math.max(max, r.apps), 0), [rows]);

  const noticeCounts = useMemo(() => {
    const counts = {
      expiring: 0,
      injured: 0,
      suspended: 0,
      unhappy: 0,
      market: 0,
      idle: 0,
    } as Record<NoticeFilter, number>;
    for (const row of rows) {
      for (const key of Object.keys(counts) as NoticeFilter[]) {
        if (matchesNotice(row, key, teamMatches)) counts[key]++;
      }
    }
    return counts;
  }, [rows, teamMatches]);

  const lineCounts = useMemo(() => {
    const counts: Record<Position, number> = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
    for (const row of rows) counts[row.line]++;
    return counts;
  }, [rows]);

  const shownRows = useMemo(() => {
    const q = query
      .trim()
      .toLocaleLowerCase("es")
      .normalize("NFD")
      .replace(/\p{Diacritic}/gu, "");
    return rows
      .filter((row) => line === "all" || row.line === line)
      .filter((row) => !notice || matchesNotice(row, notice, teamMatches))
      .filter(
        (row) =>
          !q ||
          row.p.Name.toLocaleLowerCase("es")
            .normalize("NFD")
            .replace(/\p{Diacritic}/gu, "")
            .includes(q),
      )
      .sort((a, b) => compareRows(a, b, sort));
  }, [rows, line, notice, query, sort, teamMatches]);

  const reasons = useMemo(() => {
    const out: Record<string, string | undefined> = {};
    for (const row of rows) out[row.id] = playerStats[row.id]?.satisfactionLastReason;
    return out;
  }, [rows, playerStats]);

  const wageBill = useMemo(
    () => rows.reduce((sum, r) => sum + getPlayerAnnualWage(r.id), 0),
    [rows],
  );

  const selected = selectedId ? (squad.find((p) => String(p.ID) === selectedId) ?? null) : null;
  // Subscribe to the selected player's stats so the detail card always
  // refreshes immediately after a match updates appearances/minutes/etc.
  const selectedStats = usePlayersStore((s) => (selectedId ? s.stats[selectedId] : undefined));

  // Anterior / siguiente en la ficha, siguiendo el orden que se ve en pantalla.
  const navOrder = shownRows.some((r) => r.id === selectedId) ? shownRows : rows;
  const navIndex = navOrder.findIndex((r) => r.id === selectedId);
  const goTo = (offset: number) => {
    if (navIndex < 0 || navOrder.length < 2) return;
    const next = navOrder[(navIndex + offset + navOrder.length) % navOrder.length];
    setSelectedId(next.id);
  };

  function persistNegotiation(): void {
    const save = loadSave();
    if (save) saveSave(save);
  }

  function handleToggleListed(p: FcPlayer) {
    const id = String(p.ID);
    const marketPlayer = getPlayer(id);
    if (!marketPlayer) return;
    if (marketPlayer.transferListed) {
      unlistFromTransfer(id);
      setListed((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
      toast.info(`${p.Name} retirado del mercado`);
    } else {
      listForTransfer(id, "user");
      setListed((prev) => new Set(prev).add(id));
      toast.success(`${p.Name} puesto en venta`, {
        description: `Las ofertas aparecerán en Mercado → Ofertas recibidas.`,
      });
    }
    void saveTransferSystem();
  }

  function handleToggleLoanSearch(p: FcPlayer) {
    const id = String(p.ID);
    const next = !(getPlayer(id)?.loanListed ?? false);
    market.setLoanListed(id, next);
    setLoanSearchListed(next);
  }

  if (!myTeamId) return null;
  if (loading) {
    return (
      <div className="mx-auto max-w-6xl p-4 md:p-6">
        <PlayersLoading message="Cargando datos de jugadores…" />
      </div>
    );
  }
  const team = teamById(myTeamId);
  const grouped = sort === "position";

  return (
    <div className="ct-page sq-page">
      <RoomBackdrop image={SQUAD_ROOM_IMAGE} />
      <div className="ct-shell">
        <SquadHeader
          team={team}
          season={saveInfo.season}
          rows={rows}
          wageBill={wageBill}
          transferBudget={transferBudget}
        />

        {rows.length > 0 && (
          <SquadNotices
            counts={noticeCounts}
            active={notice}
            onToggle={(key) => setNotice((cur) => (cur === key ? null : key))}
          />
        )}

        {rows.length === 0 ? (
          <div className="ct-card ct-card__body">
            <p className="text-sm text-muted-foreground">
              No hay jugadores en la base de datos local para <strong>{team.name}</strong>.
            </p>
          </div>
        ) : (
          <div className="ct-grid sq-grid" data-view={view}>
            <div className="ct-col">
              <section
                className="ct-slot ct-reveal"
                style={{ order: 1, ["--i" as string]: 2 }}
                aria-label="Jugadores"
              >
                <SquadToolbar
                  query={query}
                  onQuery={setQuery}
                  line={line}
                  onLine={setLine}
                  lineCounts={lineCounts}
                  total={rows.length}
                  sort={sort}
                  onSort={setSort}
                  view={view}
                  onView={setView}
                  notice={notice}
                  onClearNotice={() => setNotice(null)}
                  shown={shownRows.length}
                />

                {shownRows.length === 0 ? (
                  <div className="ct-card ct-card__body ct-empty">
                    <span className="ct-empty__icon" aria-hidden="true">
                      <SearchX className="h-5 w-5" />
                    </span>
                    <div>
                      <p className="ct-empty__title">Ningún jugador coincide</p>
                      <p className="ct-empty__text">Prueba con otro nombre o quita los filtros.</p>
                    </div>
                  </div>
                ) : view === "table" ? (
                  <SquadTable rows={shownRows} onOpen={setSelectedId} />
                ) : grouped ? (
                  LINE_ORDER.map((l) => {
                    const lineRows = shownRows.filter((r) => r.line === l);
                    if (!lineRows.length) return null;
                    return (
                      <section key={l} className="sq-group">
                        <LineHeader line={l} rows={lineRows} />
                        <div className="sq-cards">
                          {lineRows.map((row) => (
                            <SquadPlayerCard
                              key={row.id}
                              row={row}
                              onOpen={() => setSelectedId(row.id)}
                            />
                          ))}
                        </div>
                      </section>
                    );
                  })
                ) : (
                  <div className="sq-cards">
                    {shownRows.map((row) => (
                      <SquadPlayerCard
                        key={row.id}
                        row={row}
                        onOpen={() => setSelectedId(row.id)}
                      />
                    ))}
                  </div>
                )}
              </section>
            </div>
            <aside className="ct-col">
              <div className="ct-slot sq-side" style={{ order: 2 }}>
                <LockerRoomCard rows={rows} reasons={reasons} onOpen={setSelectedId} />
              </div>
            </aside>
          </div>
        )}
      </div>

      <PlayerDetailDialog
        open={!!selected}
        onClose={() => setSelectedId(null)}
        player={selected}
        team={team}
        stats={selectedStats}
        privateMode
        fixtures={fixtures}
        myTeamId={myTeamId}
        isListed={selected ? listed.has(String(selected.ID)) : false}
        isMarketOpen={isMarketOpen}
        suspendedMatches={selectedId ? (saveInfo.suspended.get(selectedId) ?? 0) : 0}
        onPrev={navOrder.length > 1 ? () => goTo(-1) : undefined}
        onNext={navOrder.length > 1 ? () => goTo(1) : undefined}
        navLabel={navIndex >= 0 ? `${navIndex + 1} de ${navOrder.length}` : undefined}
        onRenew={() => selected && setRenewalPlayerId(String(selected.ID))}
        onToggleListed={() => selected && handleToggleListed(selected)}
        onListLoan={() => {
          if (!selected) return;
          setLoanSearchPlayerId(String(selected.ID));
          setLoanSearchListed(getPlayer(String(selected.ID))?.loanListed ?? false);
        }}
      />

      {loanSearchPlayerId &&
        (() => {
          const loanPlayer = squad.find((player) => String(player.ID) === loanSearchPlayerId);
          if (!loanPlayer) return null;
          return (
            <LoanSearchModal
              p={loanPlayer}
              listed={loanSearchListed}
              onClose={() => setLoanSearchPlayerId(null)}
              onToggle={() => handleToggleLoanSearch(loanPlayer)}
            />
          );
        })()}

      {renewalPlayerId &&
        (() => {
          const renewalPlayer = squad.find((p) => String(p.ID) === renewalPlayerId) ?? null;
          if (!renewalPlayer || !myTeamId) return null;
          const marketPlayer = getPlayer(String(renewalPlayer.ID));
          if (!marketPlayer) return null;
          const stats = playerStats[String(renewalPlayer.ID)];
          return (
            <ContractNegotiationModal
              player={renewalPlayer}
              clubId={myTeamId}
              kind="renewal"
              currentDate={currentDate}
              currentContract={marketPlayer.contract}
              context={{
                morale: stats?.morale ?? 70,
                satisfaction: Math.max(
                  0,
                  Math.min(
                    100,
                    80 -
                      Number(stats?.satisfactionMissStreak ?? 0) * 8 -
                      Number(stats?.satisfactionBenchStreak ?? 0) * 4 -
                      Number(stats?.satisfactionNotCalledStreak ?? 0) * 5,
                  ),
                ),
                currentRole: stats?.squadRole ?? "rotation",
                yearsAtClub: renewalPlayer.academyPromotionYear
                  ? Math.max(
                      0,
                      Number(currentDate.slice(0, 4)) - Number(renewalPlayer.academyPromotionYear),
                    )
                  : 0,
                homegrown: !!renewalPlayer.academyPromotionYear,
                cacheKey: currentDate.slice(0, 10),
              }}
              onClose={() => setRenewalPlayerId(null)}
              onPersist={persistNegotiation}
              onAccepted={async (offer) => {
                const result = renewPlayerContract({
                  playerId: String(renewalPlayer.ID),
                  years: offer.years,
                  wage: offer.wage,
                  releaseClause: offer.releaseClause,
                  signingBonus: offer.signingBonus,
                  squadRole: offer.squadRole,
                });
                if (!result.renewed) return { ok: false, reason: result.message };
                setRenewalPlayerId(null);
                void saveTransferSystem();
                return { ok: true };
              }}
            />
          );
        })()}
    </div>
  );
}
