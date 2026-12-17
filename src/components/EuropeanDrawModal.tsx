import { getEuropeanParticipantsForSave } from "@/lib/season/europeanQualification";
import { useCallback, useState, useEffect } from "react";
import { toast } from "sonner";
import { Pause, Play, SkipForward, Trophy } from "lucide-react";
import {
  SaveGame,
  applyEuropeanLeagueDraw,
  applyEuropeanPlayoffDraw,
  applyEuropeanKnockoutDraw,
} from "@/lib/store";
import { assignUCLPots, emptyTableEntry, sortUCLTable } from "@/data/ucl";
import {
  EUROPEAN_CONFIGS,
  europeanCalendar,
  europeanCalendarDate,
  type EuropeanStateKey,
} from "@/data/europeanCompetitions";
import { getSeasonStartYear } from "@/lib/season/calendarFactory";
import { isDrawRevealed } from "@/lib/drawCeremonies";
import { knownLeaguePhaseParticipants } from "@/lib/drawChronology";
import { PreDrawPanel } from "@/components/PreDrawPanel";
import {
  DrawExtractionStage,
  DrawPotsPanel,
  TeamMediaBadge,
  useAutoReveal,
} from "@/components/drawCeremonyShared";
import { teamById, LEAGUES, type LeagueId } from "@/data/teams";
import { TeamLogo } from "@/components/TeamLogo";
import { runSwissDraw } from "@/lib/uclDraw";
import type { Fixture } from "@/lib/season";

function safeTeam(id: string) {
  try {
    return teamById(id);
  } catch {
    return {
      id,
      name: id,
      short: id.slice(0, 3).toUpperCase(),
      city: "",
      league: "premier" as const,
      att: 75,
      mid: 75,
      def: 75,
      stars: [],
      color: "#334155",
    };
  }
}
function teamName(id: string) {
  return safeTeam(id).name;
}

function leagueDisplayName(leagueId: string): string {
  const entry = LEAGUES[leagueId as LeagueId];
  return entry?.name ?? leagueId;
}

function TeamIcon({ id, size = 32 }: { id: string; size?: number }) {
  const t = safeTeam(id);
  return <TeamLogo teamName={t.name} leagueName={leagueDisplayName(t.league)} size={size} />;
}

const POT_TEXT = ["text-yellow-400", "text-slate-300", "text-amber-400", "text-zinc-400"];

interface EuropeanDrawModalProps {
  type: "league" | "playoff" | "knockout";
  competition: EuropeanStateKey;
  save: SaveGame;
  onClose: () => void;
  onComplete: (updated: SaveGame) => void;
  /** Consulta del resultado ya sorteado (también sin participar): no re-sortea. */
  readOnly?: boolean;
  /** Fecha actual: en consulta previa al sorteo no se revelan cruces. */
  currentDate?: string;
}

export function EuropeanDrawModal({
  type,
  competition,
  save,
  onClose,
  onComplete,
  readOnly = false,
  currentDate,
}: EuropeanDrawModalProps) {
  const config = EUROPEAN_CONFIGS[competition];
  const activeState = competition === "uel" ? save.uel : save.uecl;
  // Sin duplicados: un clasificado repetido salía dos veces en los bombos.
  const participantIds = [
    ...new Set(
      activeState?.participants?.length === 36
        ? activeState.participants
        : getEuropeanParticipantsForSave(save, competition),
    ),
  ];
  const fixtureKey = competition === "uel" ? "uelFixtures" : "ueclFixtures";
  const [step, setStep] = useState<"intro" | "revealing" | "done">("intro");
  const [result, setResult] = useState<SaveGame | null>(null);
  const [myFixtures, setMyFixtures] = useState<Fixture[]>([]);
  const [fixturePotIdx, setFixturePotIdx] = useState<number[]>([]);
  const [drawPots, setDrawPots] = useState<string[][]>([]);
  const [drawMatrix, setDrawMatrix] = useState<boolean[][] | null>(null);
  const [drawTeamIndex, setDrawTeamIndex] = useState<Map<string, number> | null>(null);
  const [showMatrixModal, setShowMatrixModal] = useState(false);
  // How many fixtures revealed so far (manual button)
  const [visibleCount, setVisibleCount] = useState(0);
  const [allPairings, setAllPairings] = useState<Array<[string, string]>>([]);
  const [autoPlay, setAutoPlay] = useState(false);
  // Rivales reales del sorteo celebrado (nunca se re-sortea para pintar).
  const [drawAssignments, setDrawAssignments] = useState<Map<
    string,
    Array<{ teamId: string; isHome: boolean }>
  > | null>(null);

  // Rivales por equipo desde el sorteo real ya celebrado (o, en consulta,
  // desde los cruces guardados). Antes esto re-ejecutaba el sorteo en cada
  // render y la matriz enseñaba rivales distintos a los sorteados.
  const getTeamOpponents = () => {
    const pots = assignUCLPots(participantIds);
    const opponentsOf = (teamId: string) => {
      if (drawAssignments) return drawAssignments.get(teamId) ?? [];
      return allPairings.flatMap(([home, away]) =>
        home === teamId
          ? [{ teamId: away, isHome: true }]
          : away === teamId
            ? [{ teamId: home, isHome: false }]
            : [],
      );
    };
    return pots.map((pot, potIndex) =>
      pot.map((teamId) => ({
        team: teamId,
        pot: potIndex + 1,
        opponents: opponentsOf(teamId).map((opp) => ({
          opponent: opp.teamId,
          isHome: opp.isHome,
        })),
      })),
    );
  };

  const teamOpponents = getTeamOpponents();

  // Always use canonical IDs regardless of stale save
  function ensureEuropean(s: SaveGame): SaveGame {
    const participants = participantIds;
    return {
      ...s,
      [competition]: {
        phase: s[competition]?.phase ?? ("league" as const),
        seasonNumber: s[competition]?.seasonNumber ?? 1,
        participants,
        table:
          s[competition]?.table?.length === 36
            ? s[competition].table
            : participants.map(emptyTableEntry),
        drawState: s[competition]?.drawState ?? {
          leagueDone: false,
          playoffDone: false,
          knockoutDone: false,
        },
        leaguePhaseTable: s[competition]?.leaguePhaseTable ?? null,
        bracket: s[competition]?.bracket ?? [],
      },
    };
  }

  useEffect(() => {
    if (type === "playoff" && save[competition]?.drawState.playoffDone) {
      setResult(ensureEuropean(save));
      setMyFixtures([]);
      setStep("done");
    }
  }, [type, save]);

  useEffect(() => {
    if (!readOnly) return;
    const source =
      type === "league"
        ? save[fixtureKey].filter((f) => f.round?.startsWith("Jornada"))
        : type === "playoff"
          ? save[fixtureKey].filter((f) => f.round === "Playoff-Leg1")
          : save[fixtureKey].filter((f) => f.round === "R16-Leg1");
    const seen = new Set<string>();
    setAllPairings(
      source
        .filter((f) => {
          const key = [f.homeId, f.awayId].sort().join(":");
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .map((f) => [f.homeId, f.awayId] as [string, string]),
    );
    const mine = source.filter((f) => f.homeId === save.myTeamId || f.awayId === save.myTeamId);
    if (type === "league") {
      const potOf = new Map<string, number>();
      assignUCLPots(participantIds).forEach((pot, i) => pot.forEach((id) => potOf.set(id, i)));
      const sortedMine = [...mine].sort((a, b) => {
        const rA = a.homeId === save.myTeamId ? a.awayId : a.homeId;
        const rB = b.homeId === save.myTeamId ? b.awayId : b.homeId;
        return (potOf.get(rA) ?? 9) - (potOf.get(rB) ?? 9);
      });
      setMyFixtures(sortedMine);
      setFixturePotIdx(
        sortedMine.map((f) => potOf.get(f.homeId === save.myTeamId ? f.awayId : f.homeId) ?? 0),
      );
    } else {
      setMyFixtures(mine);
    }
    setVisibleCount(mine.length);
    setResult(ensureEuropean(save));
    setStep("done");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly]);

  const revealNext = useCallback(() => {
    setVisibleCount((c) => {
      const next = c + 1;
      if (next >= myFixtures.length) setStep("done");
      return next;
    });
  }, [myFixtures.length]);
  // Extracción automática paso a paso: pausable y saltable, nunca bloquea.
  useAutoReveal({
    active: autoPlay && step === "revealing",
    visible: visibleCount,
    total: myFixtures.length,
    onNext: revealNext,
    intervalMs: 1000,
  });

  function runDraw() {
    const currentSave = ensureEuropean(save);
    const myTeamId = currentSave.myTeamId;
    try {
      let updated: SaveGame;
      let fixtures: Fixture[];

      if (type === "league") {
        // Capture matrix from runSwissDraw before applying
        const drawResult = runSwissDraw(participantIds);
        setDrawAssignments(drawResult.assignments);
        setDrawMatrix(drawResult.matrix);
        setDrawTeamIndex(drawResult.teamIndex);

        updated = applyEuropeanLeagueDraw(currentSave, competition, drawResult);
        const pots = assignUCLPots(participantIds);
        setDrawPots(pots);
        const potOf = new Map<string, number>();
        pots.forEach((pot, i) => pot.forEach((id) => potOf.set(id, i)));
        fixtures = updated[fixtureKey].filter(
          (f) => (f.homeId === myTeamId || f.awayId === myTeamId) && f.round?.startsWith("Jornada"),
        );
        fixtures = [...fixtures].sort((a, b) => {
          const rA = a.homeId === myTeamId ? a.awayId : a.homeId;
          const rB = b.homeId === myTeamId ? b.awayId : b.homeId;
          return (potOf.get(rA) ?? 9) - (potOf.get(rB) ?? 9);
        });
        setFixturePotIdx(
          fixtures.map((f) => {
            const rival = f.homeId === myTeamId ? f.awayId : f.homeId;
            return potOf.get(rival) ?? 0;
          }),
        );
      } else if (type === "playoff") {
        updated = currentSave[competition]?.drawState.playoffDone
          ? currentSave
          : applyEuropeanPlayoffDraw(currentSave, competition);
        fixtures = updated[fixtureKey].filter(
          (f) => (f.homeId === myTeamId || f.awayId === myTeamId) && f.round === "Playoff-Leg1",
        );
      } else {
        updated = applyEuropeanKnockoutDraw(currentSave, competition);
        fixtures = updated[fixtureKey].filter(
          (f) => (f.homeId === myTeamId || f.awayId === myTeamId) && f.round === "R16-Leg1",
        );
      }

      {
        const source =
          type === "league"
            ? updated[fixtureKey].filter((f) => f.round?.startsWith("Jornada"))
            : type === "playoff"
              ? updated[fixtureKey].filter((f) => f.round === "Playoff-Leg1")
              : updated[fixtureKey].filter((f) => f.round === "R16-Leg1");
        const seen = new Set<string>();
        setAllPairings(
          source
            .filter((f) => {
              const key = [f.homeId, f.awayId].sort().join(":");
              if (seen.has(key)) return false;
              seen.add(key);
              return true;
            })
            .map((f) => [f.homeId, f.awayId] as [string, string]),
        );
      }
      if (fixtures.length === 0) {
        setResult(updated);
        setMyFixtures([]);
        setStep("done");
        return;
      }

      setResult(updated);
      setMyFixtures(fixtures);
      setVisibleCount(0);
      setStep("revealing");
      setAutoPlay(true);
    } catch (e) {
      console.error(e);
      toast.error(`Error en el sorteo: ${String(e)}`);
    }
  }

  // Pot panel shared between intro and reveal
  const introPots = assignUCLPots(participantIds);
  const potsToShow = drawPots.length === 4 ? drawPots : introPots;

  const titles = {
    league: `Sorteo · Fase de Liga ${config.shortName}`,
    playoff: `Sorteo · Play-offs ${config.shortName}`,
    knockout: `Sorteo · Octavos de Final ${config.shortName}`,
  };

  // Anti-spoiler en consulta: antes del sorteo (o con la ceremonia del
  // usuario pendiente) solo clasificados/bombos y fecha.
  const seasonStartYear = getSeasonStartYear(save.season);
  const drawCalendar = europeanCalendar(seasonStartYear);
  const drawDate = europeanCalendarDate(
    type === "league"
      ? drawCalendar.leagueDraw
      : type === "playoff"
        ? drawCalendar.playoffDraw
        : drawCalendar.knockoutDraw,
    seasonStartYear,
  );
  const sortedTable = sortUCLTable(activeState?.table ?? []);
  const known = knownLeaguePhaseParticipants(
    save as never,
    competition,
    seasonStartYear,
    participantIds,
  );
  const qualified =
    type === "league"
      ? known.participants
      : type === "playoff"
        ? sortedTable.slice(8, 24).map((entry) => entry.teamId)
        : sortedTable.slice(0, 24).map((entry) => entry.teamId);
  const relevantFixtures = ((save as any)[fixtureKey] ?? []).filter((fixture: Fixture) =>
    type === "league"
      ? fixture.round?.startsWith("Jornada")
      : type === "playoff"
        ? fixture.round?.startsWith("Playoff")
        : fixture.round?.startsWith("R16"),
  );
  const drawRevealed = isDrawRevealed({
    date: drawDate,
    currentDate,
    userParticipates: qualified.includes(save.myTeamId),
    recordDone:
      type === "league"
        ? activeState?.drawState?.leagueDone
        : type === "playoff"
          ? activeState?.drawState?.playoffDone
          : false,
    hasPlayed: relevantFixtures.some((fixture: Fixture) => fixture.result),
  });
  if (readOnly && !drawRevealed) {
    return (
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-2"
        role="dialog"
        aria-modal="true"
        aria-label={titles[type]}
      >
        <div className="max-h-[calc(100vh-1rem)] w-full max-w-3xl overflow-y-auto rounded-xl border border-border bg-card p-4 shadow-2xl">
          <PreDrawPanel
            title={titles[type]}
            date={drawDate}
            participants={qualified}
            myTeamId={save.myTeamId}
            pots={
              type === "league" && !known.qualifyingPending && qualified.length === 36
                ? introPots
                : undefined
            }
            pendingSlots={type === "league" ? known.pendingSlots : 0}
            pendingLabel="Plaza de rondas clasificatorias"
            note={
              type === "league" && known.qualifyingPending
                ? "Clasificados directos; el resto saldrá de las rondas clasificatorias, que terminan antes del sorteo."
                : undefined
            }
          />
          <div className="mt-4 flex justify-end">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg bg-primary px-5 py-2 text-sm font-black text-primary-foreground transition hover:brightness-110"
            >
              Cerrar
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-2"
        role="dialog"
        aria-modal="true"
        aria-label={titles[type]}
      >
        <div
          className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-5xl flex flex-col"
          style={{ height: "calc(100vh - 2rem)" }}
        >
          {/* Header */}
          <div
            className="px-6 py-3 rounded-t-xl flex items-center gap-3 shrink-0"
            style={{ background: `linear-gradient(90deg, ${config.primary}, #09090b 85%)` }}
          >
            <Trophy className="h-6 w-6 text-white/90" />
            <div>
              <h2 className="text-white font-bold text-base">{titles[type]}</h2>
              <p className="text-white/70 text-xs">{config.name}</p>
            </div>
          </div>

          {/* Body — two columns for league draw, single column for others */}
          <div className="flex-1 overflow-hidden flex gap-0 min-h-0">
            {/* LEFT: Pots panel (league draw always; others single col) */}
            {type === "league" && (
              <div className="w-80 shrink-0 border-r border-border overflow-y-auto p-3 bg-black/10">
                <DrawPotsPanel
                  pots={potsToShow}
                  myTeamId={save.myTeamId}
                  rivalIds={
                    new Set(
                      myFixtures
                        .slice(0, visibleCount)
                        .map((f) => (f.homeId === save.myTeamId ? f.awayId : f.homeId)),
                    )
                  }
                  compact
                />
              </div>
            )}

            {/* RIGHT: Main content */}
            <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3 min-h-0">
              {/* INTRO */}
              {step === "intro" && (
                <div className="flex flex-col gap-2 flex-1 justify-center items-center text-center">
                  <div className="text-5xl mb-2 opacity-80">Sorteo</div>
                  <h3 className="text-lg font-bold text-white">¿Listo para el sorteo?</h3>
                  <p className="text-sm text-muted-foreground max-w-xs">
                    {type === "league"
                      ? "Bombos ordenados por media: se sortearán 8 rivales para tu equipo, 2 de cada bombo, revelados uno a uno. Puedes pausar o saltar al resultado."
                      : type === "playoff"
                        ? "Los clasificados 9º–24º disputarán una eliminatoria a ida y vuelta."
                        : "Los 8 mejores se enfrentan a los ganadores del play-off."}
                  </p>
                </div>
              )}

              {/* REVEALING / DONE */}
              {(step === "revealing" || step === "done") && (
                <>
                  <p className="text-sm font-semibold shrink-0" style={{ color: config.primary }}>
                    {type === "league"
                      ? `Tus rivales — ${visibleCount} / ${myFixtures.length} revelados`
                      : type === "playoff"
                        ? "Tu eliminatoria de play-off:"
                        : "Tu eliminatoria de octavos:"}
                  </p>

                  <div
                    className="h-1.5 overflow-hidden rounded-full bg-muted shrink-0"
                    role="progressbar"
                    aria-valuemin={0}
                    aria-valuemax={myFixtures.length}
                    aria-valuenow={Math.min(visibleCount, myFixtures.length)}
                  >
                    <div
                      className="h-full rounded-full bg-primary transition-all duration-500"
                      style={{
                        width: `${myFixtures.length ? (Math.min(visibleCount, myFixtures.length) / myFixtures.length) * 100 : 100}%`,
                      }}
                    />
                  </div>

                  {!readOnly &&
                    visibleCount > 0 &&
                    myFixtures[Math.min(visibleCount, myFixtures.length) - 1] && (
                      <DrawExtractionStage
                        label={
                          type === "league"
                            ? `Rival ${Math.min(visibleCount, myFixtures.length)} de ${myFixtures.length} · Bombo ${(fixturePotIdx[Math.min(visibleCount, myFixtures.length) - 1] ?? 0) + 1}`
                            : "Tu eliminatoria"
                        }
                        teams={[
                          myFixtures[Math.min(visibleCount, myFixtures.length) - 1].homeId,
                          myFixtures[Math.min(visibleCount, myFixtures.length) - 1].awayId,
                        ]}
                        myTeamId={save.myTeamId}
                      />
                    )}

                  {/* League: group by pot */}
                  {type === "league" ? (
                    <div className="space-y-4">
                      {[0, 1, 2, 3].map((potIdx) => {
                        const group = myFixtures
                          .map((f, i) => ({ f, i }))
                          .filter(({ i }) => fixturePotIdx[i] === potIdx);
                        if (group.length === 0) return null;
                        return (
                          <div key={potIdx}>
                            <div
                              className={`text-xs font-bold uppercase tracking-widest mb-2 ${POT_TEXT[potIdx]}`}
                            >
                              Bombo {potIdx + 1}
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              {group.map(({ f, i }) => {
                                const isHome = f.homeId === save.myTeamId;
                                const rivalId = isHome ? f.awayId : f.homeId;
                                const visible = i < visibleCount;
                                return (
                                  <div
                                    key={f.id}
                                    className={`transition-all duration-500 ${visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-3 pointer-events-none"}`}
                                  >
                                    <div className="flex items-center gap-2 bg-muted/40 border border-border rounded-xl px-3 py-2.5">
                                      <div className="flex flex-col items-center gap-0.5 flex-1">
                                        <TeamIcon id={isHome ? save.myTeamId : rivalId} size={32} />
                                        <span className="text-[0.65rem] font-semibold text-center leading-tight max-w-[70px] truncate">
                                          {teamName(isHome ? save.myTeamId : rivalId)}
                                        </span>
                                        <TeamMediaBadge id={isHome ? save.myTeamId : rivalId} />
                                        {isHome && (
                                          <span
                                            className="text-[0.55rem] font-bold"
                                            style={{ color: config.secondary }}
                                          >
                                            TÚ
                                          </span>
                                        )}
                                      </div>
                                      <div className="flex flex-col items-center shrink-0">
                                        <span className="text-[0.65rem] font-bold text-muted-foreground">
                                          VS
                                        </span>
                                        <span className="text-[0.5rem] text-muted-foreground">
                                          {isHome ? "Local" : "Visit."}
                                        </span>
                                      </div>
                                      <div className="flex flex-col items-center gap-0.5 flex-1">
                                        <TeamIcon id={isHome ? rivalId : save.myTeamId} size={32} />
                                        <span className="text-[0.65rem] font-semibold text-center leading-tight max-w-[70px] truncate">
                                          {teamName(isHome ? rivalId : save.myTeamId)}
                                        </span>
                                        <TeamMediaBadge id={isHome ? rivalId : save.myTeamId} />
                                        {!isHome && (
                                          <span
                                            className="text-[0.55rem] font-bold"
                                            style={{ color: config.secondary }}
                                          >
                                            TÚ
                                          </span>
                                        )}
                                      </div>
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {myFixtures.map((f, i) => {
                        const isHome = f.homeId === save.myTeamId;
                        const rivalId = isHome ? f.awayId : f.homeId;
                        return (
                          <div
                            key={f.id}
                            className={`transition-all duration-500 ${i < visibleCount ? "opacity-100 translate-y-0" : "opacity-0 translate-y-3 pointer-events-none"}`}
                          >
                            <div className="flex items-center gap-3 bg-muted/40 border border-border rounded-xl px-4 py-3">
                              <div className="flex flex-col items-center gap-1 flex-1">
                                <TeamIcon id={isHome ? save.myTeamId : rivalId} size={36} />
                                <span className="text-xs font-semibold text-center max-w-[90px] truncate">
                                  {teamName(isHome ? save.myTeamId : rivalId)}
                                </span>
                                <TeamMediaBadge id={isHome ? save.myTeamId : rivalId} />
                                {isHome && (
                                  <span
                                    className="text-[0.6rem] font-bold"
                                    style={{ color: config.secondary }}
                                  >
                                    TÚ
                                  </span>
                                )}
                              </div>
                              <div className="flex flex-col items-center shrink-0">
                                <span className="text-xs font-bold text-muted-foreground">VS</span>
                                <span className="text-[0.55rem] text-muted-foreground">
                                  {isHome ? "Local" : "Visitante"}
                                </span>
                              </div>
                              <div className="flex flex-col items-center gap-1 flex-1">
                                <TeamIcon id={isHome ? rivalId : save.myTeamId} size={36} />
                                <span className="text-xs font-semibold text-center max-w-[90px] truncate">
                                  {teamName(isHome ? rivalId : save.myTeamId)}
                                </span>
                                <TeamMediaBadge id={isHome ? rivalId : save.myTeamId} />
                                {!isHome && (
                                  <span
                                    className="text-[0.6rem] font-bold"
                                    style={{ color: config.secondary }}
                                  >
                                    TÚ
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {step === "done" && type !== "league" && allPairings.length > 0 && (
                    <section aria-label="Todos los cruces" className="space-y-2">
                      <h3 className="text-xs font-black uppercase tracking-widest text-muted-foreground">
                        Todos los cruces
                      </h3>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {allPairings.map(([home, away], index) => {
                          const mine = home === save.myTeamId || away === save.myTeamId;
                          return (
                            <div
                              key={`${home}-${away}-${index}`}
                              className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm ${
                                mine
                                  ? "border-primary/70 bg-primary/10 font-black"
                                  : "border-border bg-muted/30"
                              }`}
                            >
                              <TeamIcon id={home} size={22} />
                              <span className="min-w-0 flex-1 truncate">{teamName(home)}</span>
                              <TeamMediaBadge id={home} />
                              <span className="text-[0.65rem] font-black text-muted-foreground">
                                VS
                              </span>
                              <TeamMediaBadge id={away} />
                              <span className="min-w-0 flex-1 truncate text-right">
                                {teamName(away)}
                              </span>
                              <TeamIcon id={away} size={22} />
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  )}
                  {step === "done" && (
                    <p className="text-sm text-green-400 font-semibold text-center py-2 shrink-0">
                      {type === "playoff" && myFixtures.length === 0
                        ? "✓ Clasificación directa a octavos — cuadro completo generado"
                        : type === "league"
                          ? `✓ Sorteo completado — tus ${myFixtures.length} rivales de la fase de liga`
                          : "✓ Sorteo completado — eliminatoria generada"}
                    </p>
                  )}
                </>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="px-5 py-3 border-t border-border flex justify-between items-center shrink-0">
            <button
              onClick={onClose}
              className="px-4 py-1.5 rounded text-sm text-muted-foreground hover:bg-muted transition"
            >
              {step === "done" ? "Cerrar" : "Cancelar"}
            </button>

            <div className="flex gap-2">
              {step === "intro" && (
                <button
                  onClick={runDraw}
                  className="px-5 py-2 rounded bg-primary text-primary-foreground text-sm font-bold hover:brightness-110 transition"
                >
                  Realizar sorteo
                </button>
              )}
              {step === "revealing" && visibleCount < myFixtures.length && (
                <button
                  onClick={() => setAutoPlay((value) => !value)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded border border-border text-sm font-bold hover:bg-muted transition"
                  aria-label={
                    autoPlay ? "Pausar extracción automática" : "Reanudar extracción automática"
                  }
                >
                  {autoPlay ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                  {autoPlay ? "Pausar" : "Automático"}
                </button>
              )}
              {step === "revealing" && visibleCount < myFixtures.length && (
                <button
                  onClick={() => {
                    setAutoPlay(false);
                    setVisibleCount(myFixtures.length);
                    setStep("done");
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded border border-border text-sm font-bold hover:bg-muted transition"
                >
                  <SkipForward className="h-4 w-4" aria-hidden="true" />
                  Saltar al resultado
                </button>
              )}
              {step === "revealing" && visibleCount < myFixtures.length && (
                <button
                  onClick={revealNext}
                  className="px-5 py-2 rounded text-white text-sm font-bold hover:brightness-110 transition"
                  style={{ backgroundColor: config.primary }}
                >
                  Revelar siguiente →
                </button>
              )}
              {step === "done" && type === "league" && !showMatrixModal && (
                <button
                  onClick={() => {
                    setShowMatrixModal(true);
                  }}
                  className="px-5 py-2 rounded text-white text-sm font-bold hover:brightness-110 transition"
                  style={{ backgroundColor: config.primary }}
                >
                  Ver todos los rivales
                </button>
              )}
              {step === "done" && result && (
                <button
                  onClick={() => onComplete(result)}
                  className="px-5 py-2 rounded bg-primary text-primary-foreground text-sm font-bold hover:brightness-110 transition"
                >
                  {readOnly ? "Cerrar" : "Continuar"}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Matrix Full-Screen Modal */}
      {showMatrixModal && drawMatrix && drawTeamIndex && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/90 backdrop-blur-sm p-4">
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-7xl h-[90vh] flex flex-col">
            {/* Header */}
            <div
              className="px-6 py-4 rounded-t-xl flex items-center justify-between shrink-0"
              style={{ background: `linear-gradient(90deg, ${config.primary}, #09090b 85%)` }}
            >
              <div>
                <h2 className="text-white font-bold text-lg">Matriz de Emparejamientos</h2>
                <p className="text-blue-300 text-xs">36 equipos × 36 equipos</p>
              </div>
              <button
                onClick={() => setShowMatrixModal(false)}
                className="px-4 py-2 rounded bg-muted text-muted-foreground hover:bg-muted/80 transition font-semibold"
              >
                Cerrar
              </button>
            </div>

            {/* Matrix Content - 2x2 Grid Layout */}
            <div className="flex-1 overflow-auto p-4 bg-gradient-to-br from-slate-900 via-blue-950 to-indigo-950">
              <div className="grid grid-cols-2 gap-4 h-full">
                {teamOpponents.map((pot, potIndex) => (
                  <div
                    key={potIndex}
                    className="bg-black/30 rounded-lg p-3 border border-blue-900/50"
                  >
                    <h3
                      className="font-bold text-sm mb-3 text-center"
                      style={{ color: config.secondary }}
                    >
                      Bombo {potIndex + 1}
                    </h3>
                    <div className="space-y-2">
                      {pot.map((teamData, teamIdx) => (
                        <div
                          key={teamData.team}
                          className="flex items-center gap-2 p-2 rounded hover:bg-white/5 transition cursor-pointer group"
                        >
                          {/* Team Logo (Left Column) */}
                          <div className="flex w-36 shrink-0 items-center gap-1.5">
                            <span className="grid h-10 w-10 shrink-0 place-items-center rounded border border-white/15 bg-white/10 shadow-lg">
                              <TeamIcon id={teamData.team} size={20} />
                            </span>
                            <span className="min-w-0 flex-1 truncate text-xs font-semibold text-white">
                              {teamName(teamData.team)}
                            </span>
                            <TeamMediaBadge id={teamData.team} />
                          </div>

                          {/* 8 Opponents (Right Columns) */}
                          <div className="flex gap-1 flex-1">
                            {teamData.opponents.map((opp, oppIdx) => (
                              <div key={oppIdx} className="relative w-10 h-10 shrink-0">
                                <div className="w-full h-full bg-slate-800 rounded flex items-center justify-center">
                                  <TeamIcon id={opp.opponent} size={20} />
                                </div>
                                {/* Home/Away Badge */}
                                <div className="absolute -top-0.5 -right-0.5 w-3.5 h-3.5 rounded-full flex items-center justify-center text-[0.5rem] font-bold shadow">
                                  {opp.isHome ? (
                                    <span className="bg-green-500 text-white">L</span>
                                  ) : (
                                    <span className="bg-blue-500 text-white">V</span>
                                  )}
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
