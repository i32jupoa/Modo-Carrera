import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { GraduationCap, SearchX } from "lucide-react";
import { toast } from "sonner";
import { teamById, LEAGUES } from "@/data/teams";
import type { Position } from "@/data/players";
import { PlayerDetailDialog } from "@/components/PlayerDetailDialogLazy";
import { ContractNegotiationModal } from "@/components/contracts/ContractNegotiationModal";
import { LoanSearchModal } from "@/components/LoanSearchModal";
import { RoomBackdrop } from "@/components/RoomBackdrop";
import { loadSave, saveSave } from "@/lib/store";
import { usePlayersStore } from "@/store/playersStore";
import {
  academyPlayerToFcPlayer,
  academyPlayerToStats,
  academyContract,
} from "@/lib/academy/academyAdapters";
import { useAcademyStore } from "@/lib/academy/academyStore";
import { ACADEMY_FACILITIES, ACADEMY_LIMITS } from "@/lib/academy/academyConstants";
import { analyzeSquad } from "@/lib/transfers/SquadAnalyzer";
import { getPlayer } from "@/lib/transfers";
import { useTransferMarket } from "@/hooks/useTransferMarket";
import { AcademyHeader } from "@/components/academy/AcademyHeader";
import { AcademyNotices } from "@/components/academy/AcademyNotices";
import { AcademyToolbar, type AcademyView } from "@/components/academy/AcademyToolbar";
import {
  AcademyLineHeader,
  AcademyPlayerCard,
  AcademyTable,
} from "@/components/academy/AcademyList";
import { AcademyTabs, type AcademyTab } from "@/components/academy/AcademyTabs";
import { IntakeDialog, ReleaseDialog, UpgradeDialog } from "@/components/academy/AcademyDialogs";
import {
  buildAcademyRow,
  compareRows,
  LINE_ORDER,
  lineTargets,
  matchesNotice,
  seasonFromDate,
  SORT_LABEL,
  STATUS_LABEL,
  VISIBLE_STATUS,
  type NoticeFilter,
  type SortKey,
  type StatusFilter,
} from "@/components/academy/academyUtils";

export const Route = createFileRoute("/cantera")({ component: AcademyPage });

const ACADEMY_ROOM_IMAGE = "/cantera/sala.webp";
const SORT_KEYS = Object.keys(SORT_LABEL) as SortKey[];
const VIEWS: readonly AcademyView[] = ["cards", "table"];

function readPref<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  if (typeof window === "undefined") return fallback;
  const value = window.localStorage.getItem(key) as T | null;
  return value && allowed.includes(value) ? value : fallback;
}

const normalize = (value: string) =>
  value
    .trim()
    .toLocaleLowerCase("es")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");

function AcademyPage() {
  const navigate = useNavigate();
  const myTeamId = usePlayersStore((state) => state.myTeamId);
  const currentDate = usePlayersStore((state) => state.currentDate);
  const team = myTeamId ? teamById(myTeamId) : null;
  const userSquad = usePlayersStore((state) => state.squad);
  const allStats = usePlayersStore((state) => state.stats);
  const academy = useAcademyStore((state) => (myTeamId ? state.clubs[myTeamId] : undefined));
  const ensureClub = useAcademyStore((state) => state.ensureClub);
  const promoteForUser = useAcademyStore((state) => state.promoteForUser);
  const callUpForUser = useAcademyStore((state) => state.callUpForUser);
  const uncallForUser = useAcademyStore((state) => state.uncallForUser);
  const prepareForInternalContractNegotiation = useAcademyStore(
    (state) => state.prepareForInternalContractNegotiation,
  );
  const releaseForUser = useAcademyStore((state) => state.releaseForUser);
  const renewYouthContract = useAcademyStore((state) => state.renewYouthContract);
  const addAnnualIntake = useAcademyStore((state) => state.addAnnualIntake);
  const upgradeFacilities = useAcademyStore((state) => state.upgradeFacilities);
  const upgradeYouthCoach = useAcademyStore((state) => state.upgradeYouthCoach);
  const assignMentor = useAcademyStore((state) => state.assignMentor);
  const setLoanSearchForUser = useAcademyStore((state) => state.setLoanSearchForUser);
  const toggleTransferListForUser = useAcademyStore((state) => state.toggleTransferListForUser);
  const { isMarketOpen } = useTransferMarket();

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [actionPlayerId, setActionPlayerId] = useState<number | null>(null);
  const [contractKind, setContractKind] = useState<"promotion" | "youth-renewal" | null>(null);
  const [loanSearchPlayerId, setLoanSearchPlayerId] = useState<number | null>(null);
  const [loanSearchListed, setLoanSearchListed] = useState(false);
  const [upgradeType, setUpgradeType] = useState<"facility" | "coach" | null>(null);
  const [intakeOpen, setIntakeOpen] = useState(false);
  const [releaseConfirmId, setReleaseConfirmId] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);

  const [query, setQuery] = useState("");
  const [line, setLine] = useState<Position | "all">("all");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [notice, setNotice] = useState<NoticeFilter | null>(null);
  const [sort, setSort] = useState<SortKey>(() => readPref("cantera.sort", SORT_KEYS, "position"));
  const [tab, setTab] = useState<AcademyTab>("roster");
  const [view, setView] = useState<AcademyView>(() => readPref("cantera.view", VIEWS, "table"));

  useEffect(() => {
    window.localStorage.setItem("cantera.sort", sort);
  }, [sort]);
  useEffect(() => {
    window.localStorage.setItem("cantera.view", view);
  }, [view]);

  useEffect(() => {
    // Sin partida no se redirige en silencio: la raíz muestra NoSaveState (fase J).
  }, [navigate]);

  useEffect(() => {
    if (!myTeamId) return;
    let cancelled = false;
    setLoading(true);
    void ensureClub(myTeamId, seasonFromDate(currentDate), currentDate).finally(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [currentDate, ensureClub, myTeamId]);

  const players = useMemo(
    () => academy?.players.filter((player) => VISIBLE_STATUS.includes(player.status)) ?? [],
    [academy?.players],
  );

  const leagueName = team ? (LEAGUES[team.league]?.name ?? team.league) : "";
  const targets = useMemo(() => lineTargets(userSquad, allStats), [userSquad, allStats]);
  const rows = useMemo(
    () =>
      team
        ? players.map((p) =>
            buildAcademyRow(p, { stats: allStats, teamName: team.name, leagueName, targets }),
          )
        : [],
    [players, allStats, team, leagueName, targets],
  );

  const teamMatches = useMemo(() => rows.reduce((max, r) => Math.max(max, r.apps), 0), [rows]);

  const noticeCounts = useMemo(() => {
    const counts = {
      ready: 0,
      highPot: 0,
      loaned: 0,
      calledUp: 0,
      listed: 0,
      expiring: 0,
      idle: 0,
    } as Record<NoticeFilter, number>;
    for (const row of rows) {
      for (const key of Object.keys(counts) as NoticeFilter[])
        if (matchesNotice(row, key, teamMatches)) counts[key]++;
    }
    return counts;
  }, [rows, teamMatches]);

  const lineCounts = useMemo(() => {
    const counts: Record<Position, number> = { GK: 0, DEF: 0, MID: 0, FWD: 0 };
    for (const row of rows) counts[row.line]++;
    return counts;
  }, [rows]);

  const shownRows = useMemo(() => {
    const q = normalize(query);
    return rows
      .filter((row) => line === "all" || row.line === line)
      .filter((row) => status === "all" || row.status === status)
      .filter((row) => !notice || matchesNotice(row, notice, teamMatches))
      .filter((row) => !q || normalize(row.p.name).includes(q))
      .sort((a, b) => compareRows(a, b, sort));
  }, [rows, line, status, notice, query, sort, teamMatches]);

  const selected =
    selectedId == null ? null : (players.find((player) => player.id === selectedId) ?? null);
  const actionPlayer =
    actionPlayerId == null
      ? null
      : (players.find((player) => player.id === actionPlayerId) ?? null);
  const selectedStats = usePlayersStore((state) =>
    selectedId != null ? (state.stats[String(selectedId)] ?? undefined) : undefined,
  );
  const selectedUncallBlocked = useMemo(() => {
    if (!selected || selected.status !== "called-up" || !myTeamId) return false;
    const save = loadSave();
    const xi = save?.lineups?.[myTeamId] ?? [];
    const bench = save?.substitutes?.[myTeamId] ?? [];
    return xi.includes(String(selected.id)) || bench.includes(String(selected.id));
  }, [myTeamId, selected, currentDate]);
  const selectedFc =
    selected && team
      ? academyPlayerToFcPlayer(
          {
            ...selected,
            ovr:
              selected.status === "called-up"
                ? Math.round(Number(selectedStats?.dynamicStats?.currentOVR ?? selected.ovr))
                : Math.round(Number(selected.internalOvr ?? selected.ovr)),
            potential:
              selected.status === "called-up"
                ? Math.round(
                    Number(selectedStats?.dynamicStats?.potentialOVR ?? selected.potential),
                  )
                : Math.round(selected.potential),
            attributes:
              selected.status === "called-up"
                ? (selectedStats?.dynamicStats?.attributes ?? selected.attributes)
                : selected.attributes,
          },
          team.name,
          leagueName,
        )
      : null;

  const needsReport = useMemo(() => {
    if (!myTeamId) return null;
    try {
      return analyzeSquad(myTeamId, currentDate || "academy");
    } catch {
      return null;
    }
  }, [myTeamId, currentDate, loading, userSquad.length]);

  // Anterior / siguiente en la ficha, siguiendo el orden que se ve en pantalla.
  const navOrder = shownRows.some((r) => r.id === selectedId) ? shownRows : rows;
  const navIndex = navOrder.findIndex((r) => r.id === selectedId);
  const goTo = (offset: number) => {
    if (navIndex < 0 || navOrder.length < 2) return;
    setSelectedId(navOrder[(navIndex + offset + navOrder.length) % navOrder.length].id);
  };

  const handleAssignMentor = async (playerId: number, mentorId: number | null) => {
    const result = await assignMentor(playerId, mentorId);
    if (!result.ok) toast.error(result.reason);
    else
      toast.success(
        mentorId === null ? "Mentor retirado." : "Mentor asignado.",
        mentorId === null ? undefined : { description: "Mejora su progresión y su ánimo." },
      );
  };

  const openContractNegotiation = (kind: "promotion" | "youth-renewal") => {
    if (!selected) return;
    if (kind === "promotion" && selected.age < ACADEMY_LIMITS.professionalPromotionMinAge) {
      toast.error("El canterano todavía no puede firmar un contrato profesional.");
      return;
    }
    prepareForInternalContractNegotiation(selected.id, currentDate);
    setActionPlayerId(selected.id);
    setContractKind(kind);
    setSelectedId(null);
  };

  const handleCallUp = async () => {
    if (!selected) return;
    const player = selected;
    setSelectedId(null);
    const result = await callUpForUser(player.id);
    if (!result.ok) toast.error(result.reason);
    else
      toast.success(`${player.name} ha sido convocado al primer equipo.`, {
        description:
          "Aparecerá en Reservas de Dirección de equipo sin ocupar una plaza de plantilla.",
      });
  };

  const handleUncall = async () => {
    if (!selected) return;
    const player = selected;
    const result = await uncallForUser(player.id, currentDate);
    if (!result.ok) toast.error(result.reason);
    else {
      toast.success(`${player.name} vuelve a la cantera.`, {
        description: "Su progreso del primer equipo se ha sincronizado y se conserva.",
      });
      setSelectedId(null);
    }
  };

  const handleLoan = () => {
    if (!selected) return;
    if (!isMarketOpen) {
      toast.error(
        "El mercado está cerrado. La búsqueda de cesión estará disponible en la próxima ventana.",
      );
      return;
    }
    const playerId = selected.id;
    const listed = Boolean(getPlayer(String(playerId))?.loanListed);
    setSelectedId(null);
    setLoanSearchPlayerId(playerId);
    setLoanSearchListed(listed);
  };

  const toggleLoanSearch = async () => {
    if (loanSearchPlayerId == null) return;
    const next = !loanSearchListed;
    const result = await setLoanSearchForUser(loanSearchPlayerId, next, currentDate);
    if (!result.ok) {
      toast.error(result.reason);
      return;
    }
    setLoanSearchListed(next);
    toast.success(next ? "Búsqueda de cesión activada." : "Búsqueda de cesión cancelada.");
  };

  const handleSale = async () => {
    if (!selected) return;
    if (!isMarketOpen) {
      toast.error("El mercado está cerrado. La salida estará disponible en la próxima ventana.");
      return;
    }
    const player = selected;
    const result = await toggleTransferListForUser(player.id, currentDate);
    if (!result.ok) {
      toast.error(result.reason);
      return;
    }
    setSelectedId(null);
    if (result.listed)
      toast.success(`${player.name} puesto en venta.`, {
        description: "Las ofertas aparecerán en Mercado → Ofertas recibidas.",
      });
    else toast.info(`${player.name} retirado de la lista de transferibles.`);
  };

  const handleRelease = () => {
    if (!selected) return;
    setSelectedId(null);
    setReleaseConfirmId(selected.id);
  };

  const handleConfirmRelease = async () => {
    if (releaseConfirmId == null) return;
    const player = players.find((candidate) => candidate.id === releaseConfirmId);
    if (!player) {
      setReleaseConfirmId(null);
      return;
    }
    const result = await releaseForUser(player.id);
    if (!result.ok) {
      toast.error(result.reason);
      return;
    }
    setReleaseConfirmId(null);
    setSelectedId(null);
    toast.success(`${player.name} ha sido liberado de la cantera.`);
  };

  const handleFacilityUpgrade = async () => {
    if (!myTeamId) return;
    const result = await upgradeFacilities(myTeamId);
    if (!result.ok) toast.error(result.reason);
    else
      toast.success(`Instalaciones mejoradas al nivel ${result.level}.`, {
        description: `Inversión de ${result.cost.toLocaleString("es-ES")} € confirmada.`,
      });
    setUpgradeType(null);
  };

  const handleCoachUpgrade = async () => {
    if (!myTeamId) return;
    const result = await upgradeYouthCoach(myTeamId);
    if (!result.ok) toast.error(result.reason);
    else
      toast.success(`Entrenador juvenil mejorado al nivel ${result.level}.`, {
        description: `Inversión de ${result.cost.toLocaleString("es-ES")} € confirmada.`,
      });
    setUpgradeType(null);
  };

  const handleNewIntake = async () => {
    if (!myTeamId) return;
    const result = await addAnnualIntake(myTeamId, seasonFromDate(currentDate));
    if (!result.ok) toast.error(result.reason);
    else
      toast.success(`Nueva promoción generada: ${result.added} jugadores.`, {
        description: "Los nuevos canteranos ya están disponibles en la academia.",
      });
    setIntakeOpen(false);
  };

  if (!myTeamId) return null;
  if (!team)
    return <div className="p-6 text-sm text-muted-foreground">No hay una partida activa.</div>;

  const facilityLevel = academy?.facilityLevel ?? ACADEMY_FACILITIES.default;
  const coachLevel = academy?.youthCoach?.level ?? 1;
  const coachSpecialty = academy?.youthCoach?.specialty ?? "MID";
  const seasonLabel = loadSave()?.season ?? String(seasonFromDate(currentDate));
  const intakeFull = players.length >= ACADEMY_LIMITS.maxPlayers;
  const intakeDone = academy?.manualPromotionAvailable === false;
  const grouped = sort === "position";

  return (
    <div className="ct-page sq-page cn-page">
      <RoomBackdrop image={ACADEMY_ROOM_IMAGE} />
      <div className="ct-shell">
        <AcademyHeader
          team={team}
          season={seasonLabel}
          rows={rows}
          facilityLevel={facilityLevel}
          loading={loading}
          intakeLabel={
            intakeFull ? "Cantera llena" : intakeDone ? "Promoción generada" : "Nueva promoción"
          }
          intakeDisabled={intakeFull || intakeDone}
          onIntake={() => setIntakeOpen(true)}
        />

        {rows.length > 0 && (
          <AcademyNotices
            counts={noticeCounts}
            active={notice}
            onToggle={(key) => {
              setNotice((cur) => (cur === key ? null : key));
              setTab("roster");
            }}
          />
        )}

        {loading && rows.length === 0 ? (
          <div
            className="ct-card ct-card__body cn-skeleton"
            aria-busy="true"
            aria-label="Cargando la cantera"
          >
            {[0, 1, 2, 3, 4].map((i) => (
              <span key={i} />
            ))}
          </div>
        ) : rows.length === 0 ? (
          <div className="ct-card ct-card__body ct-empty">
            <span className="ct-empty__icon" aria-hidden="true">
              <GraduationCap className="h-5 w-5" />
            </span>
            <div>
              <p className="ct-empty__title">La cantera está vacía</p>
              <p className="ct-empty__text">
                Genera una nueva promoción desde la cabecera para empezar a trabajar con jóvenes
                talentos.
              </p>
            </div>
          </div>
        ) : (
          <section className="ct-reveal" style={{ ["--i" as string]: 2 }} aria-label="Cantera">
            <AcademyTabs
              tab={tab}
              onTab={setTab}
              rows={rows}
              academy={academy}
              squad={userSquad}
              report={needsReport}
              facilityLevel={facilityLevel}
              coachLevel={coachLevel}
              coachSpecialty={coachSpecialty}
              onOpen={setSelectedId}
              onUpgrade={setUpgradeType}
              onAssignMentor={handleAssignMentor}
              roster={
                <>
                  <AcademyToolbar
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
                    status={status}
                    onStatus={setStatus}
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
                        <p className="ct-empty__title">Ningún canterano coincide</p>
                        <p className="ct-empty__text">
                          Prueba con otro nombre o quita los filtros.
                        </p>
                      </div>
                    </div>
                  ) : view === "table" ? (
                    <AcademyTable rows={shownRows} onOpen={setSelectedId} />
                  ) : grouped ? (
                    LINE_ORDER.map((l) => {
                      const lineRows = shownRows.filter((r) => r.line === l);
                      if (!lineRows.length) return null;
                      return (
                        <section key={l} className="sq-group">
                          <AcademyLineHeader line={l} rows={lineRows} />
                          <div className="sq-cards">
                            {lineRows.map((row) => (
                              <AcademyPlayerCard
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
                        <AcademyPlayerCard
                          key={row.id}
                          row={row}
                          onOpen={() => setSelectedId(row.id)}
                        />
                      ))}
                    </div>
                  )}
                </>
              }
            />
          </section>
        )}
      </div>

      <PlayerDetailDialog
        open={!!selected && !!selectedFc}
        onClose={() => setSelectedId(null)}
        player={selectedFc}
        team={team}
        stats={selectedStats ?? (selected ? academyPlayerToStats(selected) : undefined)}
        academyStats={selected?.academyStats}
        academyCareerSeasons={selected?.academyCareerSeasons}
        privateMode
        myTeamId={myTeamId}
        isMarketOpen={isMarketOpen}
        academyMode
        academyPotentialEstimate={selected?.potentialEstimate}
        onPrev={navOrder.length > 1 ? () => goTo(-1) : undefined}
        onNext={navOrder.length > 1 ? () => goTo(1) : undefined}
        navLabel={navIndex >= 0 ? `${navIndex + 1} de ${navOrder.length}` : undefined}
        onPromote={
          selected && ["academy", "called-up"].includes(selected.status)
            ? () => openContractNegotiation("promotion")
            : undefined
        }
        onLoan={selected?.status === "academy" ? handleLoan : undefined}
        onSellAcademy={
          selected && ["academy", "listed"].includes(selected.status) ? handleSale : undefined
        }
        onCallUp={selected?.status === "academy" ? handleCallUp : undefined}
        onUncall={selected?.status === "called-up" ? handleUncall : undefined}
        onUncallDisabled={selectedUncallBlocked}
        onRenewYouth={
          selected?.status === "academy"
            ? () => openContractNegotiation("youth-renewal")
            : undefined
        }
        onRelease={selected?.status === "academy" ? handleRelease : undefined}
        academyStatusLabel={selected ? (STATUS_LABEL[selected.status] ?? "Cantera") : "Cantera"}
      />

      {loanSearchPlayerId != null &&
        (() => {
          const player = players.find((candidate) => candidate.id === loanSearchPlayerId);
          if (!player) return null;
          const fc = academyPlayerToFcPlayer(
            player,
            team.name,
            LEAGUES[team.league]?.name ?? team.league,
          );
          return (
            <LoanSearchModal
              p={fc}
              listed={loanSearchListed}
              onClose={() => setLoanSearchPlayerId(null)}
              onToggle={() => void toggleLoanSearch()}
            />
          );
        })()}

      {contractKind &&
        actionPlayer &&
        team &&
        myTeamId &&
        (() => {
          const stats = usePlayersStore.getState().stats[String(actionPlayer.id)];
          const negotiationPlayer = academyPlayerToFcPlayer(
            {
              ...actionPlayer,
              ovr: Math.round(Number(stats?.dynamicStats?.currentOVR ?? actionPlayer.ovr)),
              potential: Math.round(
                Number(stats?.dynamicStats?.potentialOVR ?? actionPlayer.potential),
              ),
              attributes: stats?.dynamicStats?.attributes ?? actionPlayer.attributes,
            },
            team.name,
            LEAGUES[team.league]?.name ?? team.league,
          );
          const marketPlayer = getPlayer(String(actionPlayer.id));
          if (!marketPlayer) return null;
          return (
            <ContractNegotiationModal
              player={negotiationPlayer}
              clubId={myTeamId}
              kind={contractKind}
              currentDate={currentDate}
              currentContract={academyContract(actionPlayer)}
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
                currentRole: "prospect",
                yearsAtClub: Math.max(0, seasonFromDate(currentDate) - actionPlayer.joinedSeason),
                homegrown: true,
                cacheKey: currentDate.slice(0, 10),
              }}
              onClose={() => {
                setContractKind(null);
                setActionPlayerId(null);
              }}
              onPersist={() => {
                const save = loadSave();
                if (save) saveSave(save);
              }}
              onAccepted={async (offer) => {
                if (contractKind === "promotion") {
                  const result = promoteForUser(actionPlayer.id, {
                    years: offer.years,
                    wage: offer.wage,
                    releaseClause: offer.releaseClause,
                    signingBonus: offer.signingBonus,
                    squadRole: offer.squadRole,
                  });
                  if (!result.ok) return { ok: false, reason: result.reason };
                } else {
                  const result = await renewYouthContract(
                    actionPlayer.id,
                    offer.years,
                    offer.squadRole,
                  );
                  if (!result.ok) return { ok: false, reason: result.reason };
                }
                setContractKind(null);
                setActionPlayerId(null);
                setSelectedId(null);
                const save = loadSave();
                if (save) saveSave(save);
                return { ok: true };
              }}
            />
          );
        })()}

      {releaseConfirmId != null &&
        (() => {
          const player = players.find((candidate) => candidate.id === releaseConfirmId);
          if (!player) return null;
          return (
            <ReleaseDialog
              player={player}
              onCancel={() => setReleaseConfirmId(null)}
              onConfirm={() => void handleConfirmRelease()}
            />
          );
        })()}

      {upgradeType && (
        <UpgradeDialog
          type={upgradeType}
          facilityLevel={facilityLevel}
          coachLevel={coachLevel}
          coachSpecialty={coachSpecialty}
          onCancel={() => setUpgradeType(null)}
          onConfirm={() =>
            void (upgradeType === "facility" ? handleFacilityUpgrade() : handleCoachUpgrade())
          }
        />
      )}

      {intakeOpen && (
        <IntakeDialog
          count={players.length}
          onCancel={() => setIntakeOpen(false)}
          onConfirm={() => void handleNewIntake()}
        />
      )}
    </div>
  );
}
