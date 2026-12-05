import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { UserSearch } from "lucide-react";
import { toast } from "sonner";
import { loadSave } from "@/lib/store";
import { teamById, type LeagueId } from "@/data/teams";
import { PlayersLoading, usePlayersReady } from "@/components/PlayersLoading";
import { RoomBackdrop } from "@/components/RoomBackdrop";
import { formatEuro, mapEaPosition, usePlayersStore, type FcPlayer } from "@/store/playersStore";
import { useUserMarket } from "@/hooks/useUserMarket";
import { useTransferMarket } from "@/hooks/useTransferMarket";
import { resolveCurrentPlayerClub } from "@/lib/playerClub";
import { buildPositions } from "@/lib/positions";
import { canPlayerMoveAgain, hasRejectedDealFor } from "@/lib/transfers";
import {
  activeScoutingCount,
  dismissHiredScout,
  getScoutCapacity,
  getScoutingState,
  getScoutSlots,
  hireScout,
  releaseHiredScout,
  scoutNameForEntry,
  type ScoutCandidate,
  type ScoutingEntry,
  type ScoutingReport,
} from "@/lib/transfers";
import { getYouthScoutingState } from "@/lib/transfers/YouthScouting";
import { useAcademyStore } from "@/lib/academy/academyStore";
import { ACADEMY_LIMITS } from "@/lib/academy/academyConstants";
import { ScoutingDetailsModal } from "@/components/market/ScoutingDetailsModal";
import type { MarketRow } from "@/components/market/marketUtils";
import { ScoutingHeader } from "@/components/scouting/ScoutingHeader";
import { ScoutingNav, type ScoutTabBadge } from "@/components/scouting/ScoutingNav";
import { ScoutProfile } from "@/components/scouting/ScoutProfile";
import {
  ScoutCandidateCard,
  ScoutLevelsTable,
  type CandidateState,
} from "@/components/scouting/ScoutCatalog";
import { ScoutSearch, type ListView } from "@/components/scouting/ScoutSearch";
import { ScoutAssignments, type AssignmentItem } from "@/components/scouting/ScoutAssignments";
import { YouthNetwork, YouthReports } from "@/components/scouting/YouthScouting";
import {
  compareWithHired,
  daysUntilNextCatalog,
  initViewedReports,
  markReportViewed,
  monthLabel,
  nextCatalogDateLabel,
  plural,
  readPref,
  SCOUT_TABS,
  standardReportKey,
  standardScoutTerms,
  writePref,
  youthReportKey,
  type ScoutTab,
} from "@/components/scouting/scoutingUtils";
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

export const Route = createFileRoute("/scouting")({ component: ScoutingPage });

/** Foto de fondo de la sección: la sala del departamento de ojeadores. */
const SCOUTING_ROOM_IMAGE = "/ojeadores/sala.webp";
const VIEWS: readonly ListView[] = ["table", "cards"];

type RemoveTarget = { playerId: string; name: string; pending: boolean };

function ScoutingPage() {
  const navigate = useNavigate();
  const { loading, ready } = usePlayersReady();
  const myTeamId = usePlayersStore((s) => s.myTeamId);
  const budget = usePlayersStore((s) => s.budget);
  const currentDate = usePlayersStore((s) => s.currentDate);
  const rosterIds = usePlayersStore((s) => s.rosterIds);
  const playerStats = usePlayersStore((s) => s.stats);
  const spendBudget = usePlayersStore((s) => s.spendBudget);
  const rawPlayers = useMemo(
    () => (usePlayersStore.getState().getRawPlayers?.() || []) as FcPlayer[],
    [playerStats, currentDate, ready],
  );
  const market = useUserMarket(!!myTeamId);
  const { isMarketOpen } = useTransferMarket();
  const ensureAcademyClub = useAcademyStore((s) => s.ensureClub);
  const clubAcademy = useAcademyStore((s) => (myTeamId ? s.clubs[myTeamId] : undefined));

  const [tab, setTab] = useState<ScoutTab>(() => readPref("scouting.tab", SCOUT_TABS, "scout"));
  const [view, setView] = useState<ListView>(() => readPref("scouting.view", VIEWS, "table"));
  const [refresh, setRefresh] = useState(0);
  const [youthRefresh, setYouthRefresh] = useState(0);
  const [viewed, setViewed] = useState<Set<string>>(() => new Set());
  const [viewedReady, setViewedReady] = useState(false);
  const [dismissOpen, setDismissOpen] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<RemoveTarget | null>(null);
  const [reportPlayer, setReportPlayer] = useState<FcPlayer | null>(null);
  const [reportEntry, setReportEntry] = useState<ScoutingEntry | null>(null);
  const [reportData, setReportData] = useState<ScoutingReport | null>(null);

  useEffect(() => {
    if (!loadSave()) navigate({ to: "/" });
  }, [navigate]);

  useEffect(() => writePref("scouting.tab", tab), [tab]);
  useEffect(() => writePref("scouting.view", view), [view]);

  useEffect(() => {
    if (!myTeamId) return;
    const year = Number(currentDate.slice(0, 4)) || 2026;
    void ensureAcademyClub(myTeamId, year, currentDate).catch(() => undefined);
  }, [currentDate, ensureAcademyClub, myTeamId]);

  // ---- Estado del ojeador estándar ----
  const scoutingState = useMemo(
    () => (ready ? getScoutingState(currentDate) : null),
    // market.scouting cambia al pedir o quitar encargos desde el hook del mercado.
    [ready, currentDate, refresh, market.scouting],
  );
  const hiredScout = scoutingState?.hiredScout ?? null;
  const catalog = scoutingState?.catalog ?? [];
  const activeScouts = useMemo(
    () => (ready ? activeScoutingCount(currentDate) : 0),
    [ready, currentDate, refresh, market.scouting],
  );
  const maxScouts = ready && hiredScout ? getScoutCapacity(currentDate) : 0;

  // ---- Estado de cantera ----
  const youthState = useMemo(
    () => (ready ? getYouthScoutingState(currentDate) : null),
    [ready, currentDate, youthRefresh],
  );
  const academyCount =
    clubAcademy?.players.filter((player) =>
      ["academy", "loaned", "called-up", "listed"].includes(player.status),
    ).length ?? 0;

  // ---- Informes abiertos ("Nuevo") ----
  useEffect(() => {
    if (!ready || !youthState || viewedReady) return;
    const existing = [
      ...market.scouting.filter((entry) => entry.status === "completed").map(standardReportKey),
      ...youthState.reports
        .filter((report) => report.status === "completed")
        .map((report) => youthReportKey(report.id)),
    ];
    setViewed(initViewedReports(existing));
    setViewedReady(true);
  }, [ready, youthState, market.scouting, viewedReady]);

  const markViewed = useCallback((key: string) => {
    markReportViewed(key);
    setViewed((current) => (current.has(key) ? current : new Set(current).add(key)));
  }, []);

  // ---- Filas compartidas con el Mercado ----
  const playersById = useMemo(
    () => new Map(rawPlayers.map((p) => [String(p.ID), p])),
    [rawPlayers],
  );
  const scoutingMap = useMemo(
    () => new Map(market.scouting.map((entry) => [entry.playerId, entry])),
    [market.scouting],
  );
  const negotiatingIds = useMemo(() => {
    const ids = new Set<string>();
    for (const deal of market.deals)
      if (deal.stage !== "completed" && deal.stage !== "failed") ids.add(deal.playerId);
    return ids;
  }, [market.deals]);

  const buildRow = useCallback(
    (p: FcPlayer): MarketRow => {
      const id = String(p.ID);
      const club = resolveCurrentPlayerClub(id, p);
      const negotiating = negotiatingIds.has(id);
      const blocked = !!myTeamId && hasRejectedDealFor(id, myTeamId, currentDate);
      const scout = scoutingMap.get(id);
      const pending = scout?.status === "pending";
      const noScout = !hiredScout && !scout;
      const atCapacity = !!hiredScout && !scout && activeScouts >= maxScouts;
      return {
        p,
        id,
        line: mapEaPosition(p.Position),
        positions: buildPositions(p.Position, p["Alternative positions"]),
        clubName: club.teamName,
        isFree: club.isFreeAgent,
        scout,
        scoutDisabled: !market.ready || noScout || atCapacity || pending,
        scoutTitle: noScout
          ? "Contrata primero un ojeador en Mi ojeador"
          : atCapacity
            ? "Tu ojeador no admite más encargos ahora mismo"
            : pending
              ? "El informe aún está en preparación"
              : scout
                ? "Abrir informe"
                : "Encargar un informe a tu ojeador",
        scoutLocked: noScout || atCapacity,
        negotiating,
        blocked,
        moved: !canPlayerMoveAgain(id, currentDate),
        negotiateDisabled: !isMarketOpen || negotiating || !market.ready || blocked,
      };
    },
    [
      negotiatingIds,
      myTeamId,
      currentDate,
      scoutingMap,
      hiredScout,
      activeScouts,
      maxScouts,
      market.ready,
      isMarketOpen,
    ],
  );

  const assignmentItems = useMemo<AssignmentItem[]>(() => {
    if (!ready) return [];
    return market.scouting.flatMap((entry) => {
      const player = playersById.get(entry.playerId);
      if (!player) return [];
      return [
        {
          entry,
          row: buildRow(player),
          scoutName: scoutNameForEntry(entry, currentDate),
          formerScout: entry.scoutId !== hiredScout?.id,
          isNew:
            entry.status === "completed" && viewedReady && !viewed.has(standardReportKey(entry)),
        },
      ];
    });
  }, [ready, market.scouting, playersById, buildRow, currentDate, hiredScout, viewed, viewedReady]);

  const standardToReview = assignmentItems.filter((item) => item.isNew).length;
  const youthToReview = viewedReady
    ? (youthState?.reports.filter(
        (report) => report.status === "completed" && !viewed.has(youthReportKey(report.id)),
      ).length ?? 0)
    : 0;
  const youthPending =
    youthState?.reports.filter((report) => report.status === "pending").length ?? 0;
  const pendingAssignments = assignmentItems.filter(
    (item) => item.entry.status === "pending",
  ).length;

  const badges: Partial<Record<ScoutTab, ScoutTabBadge>> = {
    assignments:
      standardToReview > 0
        ? { count: standardToReview, tone: "action" }
        : { count: pendingAssignments },
    "youth-reports":
      youthToReview > 0 ? { count: youthToReview, tone: "action" } : { count: youthPending },
  };

  // ---- Acciones ----
  function refreshScouting() {
    setRefresh((value) => value + 1);
  }

  function handleHire(scout: ScoutCandidate) {
    if (hiredScout) {
      toast.error(`Ya tienes contratado a ${hiredScout.name}.`, {
        description: "Despídelo primero si quieres cambiar de ojeador.",
      });
      return;
    }
    if (budget < scout.cost) {
      toast.error("No tienes presupuesto suficiente para contratar a este ojeador.", {
        description: `Necesitas ${formatEuro(scout.cost)} y dispones de ${formatEuro(budget)}.`,
      });
      return;
    }
    const result = hireScout(scout.id, currentDate);
    if (!result.ok) {
      toast.error(result.reason);
      return;
    }
    if (!spendBudget(scout.cost)) {
      releaseHiredScout();
      toast.error("No se pudo descontar el coste de contratación.");
      return;
    }
    toast.success(`${scout.name} se incorpora al club`, {
      description: `Puede llevar ${plural(getScoutSlots(scout.id, scout.rating), "encargo", "encargos")} a la vez.`,
    });
    refreshScouting();
  }

  function handleDismiss() {
    const scout = dismissHiredScout();
    setDismissOpen(false);
    if (!scout) return;
    toast.success(`${scout.name} deja el club`, {
      description:
        "No podrás volver a contratarlo. Sus encargos en curso se entregarán igualmente.",
    });
    refreshScouting();
  }

  function openReport(entry: ScoutingEntry, player: FcPlayer) {
    const report = market.scout(entry.playerId);
    if (!report) {
      toast.error("No se ha podido generar el informe de ojeador.", {
        description: "Vuelve a intentarlo en unos segundos.",
      });
      return;
    }
    setReportPlayer(player);
    setReportEntry(entry);
    setReportData(report);
    markViewed(standardReportKey(entry));
  }

  function handleScout(row: MarketRow) {
    const entry = scoutingMap.get(row.id);
    if (entry?.status === "completed") return openReport(entry, row.p);
    if (entry) return;
    if (!hiredScout) {
      toast.error("Tu club no tiene ojeador.", { description: "Contrata uno en Mi ojeador." });
      return;
    }
    if (activeScouts >= maxScouts) {
      toast.error("Tu ojeador no admite más encargos ahora mismo.", {
        description: "Espera a que entregue alguno o quita uno de la lista.",
      });
      return;
    }
    market.startScouting(row.id);
  }

  function askRemove(playerId: string, name: string) {
    const entry = scoutingMap.get(playerId);
    setRemoveTarget({ playerId, name, pending: entry?.status === "pending" });
  }

  function confirmRemove() {
    if (removeTarget) market.removeScouting(removeTarget.playerId);
    setRemoveTarget(null);
  }

  function negotiate(playerId: string) {
    navigate({ to: "/transfers", search: { q: "", player: playerId } });
  }

  function candidateState(candidate: ScoutCandidate): CandidateState {
    if (hiredScout?.id === candidate.id) return "hired";
    if (scoutingState?.dismissedScoutIds.includes(candidate.id)) return "dismissed";
    if (hiredScout) return "blocked";
    if (budget < candidate.cost) return "unaffordable";
    return "available";
  }

  if (!myTeamId) return null;
  if (loading || !ready || !scoutingState || !youthState) {
    return (
      <div className="mx-auto max-w-6xl p-4 md:p-6">
        <PlayersLoading message="Cargando el departamento de ojeadores…" />
      </div>
    );
  }

  const team = teamById(myTeamId);
  const season = loadSave()?.season ?? "";
  const academyFull = academyCount >= ACADEMY_LIMITS.maxPlayers;

  return (
    <div className="ct-page mk-page sc-page">
      <RoomBackdrop image={SCOUTING_ROOM_IMAGE} />
      <div className="ct-shell">
        <ScoutingHeader
          team={team}
          season={season}
          scoutName={hiredScout?.name ?? null}
          budget={budget}
          activeScouts={activeScouts}
          maxScouts={maxScouts}
          toReview={standardToReview + youthToReview}
          youthScouts={youthState.hiredScouts.length}
          academyCount={academyCount}
          academyMax={ACADEMY_LIMITS.maxPlayers}
          catalogDays={daysUntilNextCatalog(currentDate)}
          currentDate={currentDate}
        />

        <ScoutingNav tab={tab} onTab={setTab} badges={badges} />

        {/* ---------------- Mi ojeador ---------------- */}
        {tab === "scout" && (
          <div className="mk-section">
            <ScoutProfile
              scout={hiredScout}
              activeScouts={activeScouts}
              maxScouts={maxScouts}
              readyReports={standardToReview}
              onDismiss={() => setDismissOpen(true)}
              onSearch={() => setTab("search")}
              onAssignments={() => setTab("assignments")}
            />

            <div className="mk-section__head">
              <div className="mk-section__title">
                <span className="ct-card__icon" aria-hidden="true">
                  <UserSearch className="h-4 w-4" />
                </span>
                <div>
                  <h2>Catálogo de {monthLabel(currentDate)}</h2>
                  <p>
                    Cinco ojeadores disponibles este mes. El catálogo se renueva el{" "}
                    {nextCatalogDateLabel(currentDate)}.
                    {hiredScout
                      ? " Solo puedes tener uno: para cambiar, despide antes al actual."
                      : ""}
                  </p>
                </div>
              </div>
            </div>
            <div className="sc-catalog">
              {catalog.map((candidate) => (
                <ScoutCandidateCard
                  key={candidate.id}
                  scout={candidate}
                  kind="standard"
                  terms={standardScoutTerms(candidate)}
                  diffs={compareWithHired(candidate, hiredScout)}
                  state={candidateState(candidate)}
                  blockedLabel="Ya tienes ojeador"
                  onHire={() => handleHire(candidate)}
                />
              ))}
            </div>
            <ScoutLevelsTable />
          </div>
        )}

        {/* ---------------- Buscar jugadores ---------------- */}
        {tab === "search" && (
          <ScoutSearch
            players={rawPlayers}
            rosterIds={rosterIds}
            myLeagueId={(team?.league as LeagueId | undefined) ?? null}
            buildRow={buildRow}
            today={currentDate}
            view={view}
            onView={setView}
            onScout={handleScout}
            onRemove={(row) => askRemove(row.id, row.p.Name)}
            onNegotiate={(row) => negotiate(row.id)}
            notice={
              !hiredScout ? (
                <p className="mk-note" data-tone="action">
                  <span className="mk-note__label">Sin ojeador</span>
                  <span>
                    Puedes buscar, pero para pedir informes necesitas un ojeador. Contrátalo en{" "}
                    <b>Mi ojeador</b>.
                  </span>
                </p>
              ) : activeScouts >= maxScouts ? (
                <p className="mk-note">
                  <span className="mk-note__label">Ojeador ocupado</span>
                  <span>
                    {activeScouts} de {maxScouts} encargos en curso. Podrás pedir otro cuando
                    entregue alguno.
                  </span>
                </p>
              ) : !isMarketOpen ? (
                <p className="mk-note">
                  <span className="mk-note__label">Mercado cerrado</span>
                  <span>
                    Puedes pedir informes, pero no negociar hasta que se abra la próxima ventana.
                  </span>
                </p>
              ) : null
            }
          />
        )}

        {/* ---------------- Encargos ---------------- */}
        {tab === "assignments" && (
          <ScoutAssignments
            items={assignmentItems}
            today={currentDate}
            view={view}
            onView={setView}
            activeScouts={activeScouts}
            maxScouts={maxScouts}
            hasScout={!!hiredScout}
            onSearch={() => setTab("search")}
            onOpen={(item) => openReport(item.entry, item.row.p)}
            onRemove={(item) => askRemove(item.row.id, item.row.p.Name)}
            onNegotiate={(item) => negotiate(item.row.id)}
          />
        )}

        {/* ---------------- Cantera ---------------- */}
        {tab === "youth-network" && (
          <YouthNetwork
            state={youthState}
            currentDate={currentDate}
            budget={budget}
            onChange={() => setYouthRefresh((value) => value + 1)}
            onOpenReports={() => setTab("youth-reports")}
          />
        )}

        {tab === "youth-reports" && (
          <YouthReports
            state={youthState}
            currentDate={currentDate}
            teamId={myTeamId}
            budget={budget}
            academyFull={academyFull}
            viewed={viewed}
            onViewed={markViewed}
            onChange={() => setYouthRefresh((value) => value + 1)}
            onOpenNetwork={() => setTab("youth-network")}
          />
        )}
      </div>

      <AlertDialog open={dismissOpen} onOpenChange={setDismissOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Despedir a {hiredScout?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Dejará el club y no podrás volver a contratarlo.
              {activeScouts > 0
                ? ` Sus ${plural(activeScouts, "encargo en curso se entregará", "encargos en curso se entregarán")} igualmente en su fecha.`
                : ""}{" "}
              El dinero de la contratación no se recupera.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleDismiss}>Despedir ojeador</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!removeTarget} onOpenChange={(value) => !value && setRemoveTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Quitar a {removeTarget?.name} de los encargos?</AlertDialogTitle>
            <AlertDialogDescription>
              {removeTarget?.pending
                ? "El informe todavía no está terminado: se perderán los días de trabajo y el hueco quedará libre para otro jugador."
                : "Perderás el informe. Si más adelante quieres volver a verlo tendrás que encargarlo de nuevo."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmRemove}>Quitar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {reportPlayer && reportEntry && (
        <ScoutingDetailsModal
          player={reportPlayer}
          report={reportData}
          scoutingEntry={reportEntry}
          open
          onClose={() => {
            setReportPlayer(null);
            setReportEntry(null);
            setReportData(null);
          }}
        />
      )}
    </div>
  );
}
