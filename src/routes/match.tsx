// @ts-nocheck
// Fase M: se midió sin nocheck = 56 errores de tipos en el directo
// (any/posiblemente-undefined/forma de Fixture-Player). Se conservó el
// nocheck por seguridad, pero se arreglaron los 2 bugs runtime que tapaba:
// fx fuera de ámbito en el catch de reanudación y aggregateTied sin
// declarar al acabar la prórroga. Retirarlo exige tipar el estado live.
import { createFileRoute, useNavigate, useLocation } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { AnimatePresence } from "framer-motion";
import { toast } from "sonner";
import {
  getMyNextFixture,
  loadSave,
  playMyNextMatch,
  playMyNextCupMatch,
  SaveGame,
  saveSaveWithRetry,
  setLineup,
  setFormation,
  setSubstitutes,
  getMyNextFixtureAny,
  playSpecificFixture,
  simulateCupMatchday,
  simulateUCLMatchday,
  simulateUCLKnockoutMatchday,
  advanceMatchdayLayered,
  simulateCupMatchdayLayered,
  getStartersWithFormation,
  getSuspendedPlayerIdsForCompetition,
  getSuspensionForPlayer,
  commitLiveFixtureDiscipline,
  simulateUserPhaseUCLDay,
  processUCLKnockoutProgress,
  commitLiveFixtureResult,
  simulateSouthAmericanThroughDate,
  simulateAfcThroughDate,
  simulateFaseLThroughDate,
} from "@/lib/store";
import {
  faseLFixtureLabel,
  isContinentalOrFaseLFixture,
  liveStatsCompetition,
} from "@/lib/faseL";
import { uclDayOffset, isUCLLeaguePhaseFixture } from "@/data/ucl";
import { getSeasonStartYear } from "@/lib/season/calendarFactory";
import { applyResult, Fixture } from "@/lib/season";
import type { FormationName } from "@/lib/formations";
import { teamById, LEAGUES, getPrimaryLeagueForCountry, type LeagueId } from "@/data/teams";
import { TeamBadge } from "@/components/TeamBadge";
import { TeamLogo } from "@/components/TeamLogo";
import { getCompetitionLogo, getNationalCup, logoHaloFilter } from "@/lib/competitionLogos";
import {
  MatchEvent,
  CardEvent,
  isExpulsionCard,
  simulateExtraTime,
  simulatePenaltyShootout,
  selectDeadBallTaker,
  selectPenaltyTaker,
  type HighlightEvent,
} from "@/lib/simulation";
import { accumulateStats, computePlayerRatings, type MatchStats } from "@/lib/matchStats";
import { MatchStatsPanel } from "@/components/match/MatchStatsPanel";
import { MatchIntroPanel, MatchFinalSummary } from "@/components/match/MatchShowcase";
import { MatchChronicle } from "@/components/match/MatchChronicle";
import { buildMatchPreviewAnalysis } from "@/lib/matchPreviewAnalysis";
import { MatchPlayerDetailsModal } from "@/components/match/MatchPlayerDetailsModal";
import { HalftimeOverlay } from "@/components/match/HalftimeOverlay";
import { MatchTimeline } from "@/components/match/MatchTimeline";
import { markExtraTimeEvent } from "@/lib/matchTime";
import { matchContextForFixture } from "@/lib/matchContext";
import { resolveMatchTeamColors } from "@/lib/matchPresentation";
import { PlayerRatingsPanel } from "@/components/match/PlayerRatingsPanel";
import {
  MATCH_TICK_MS,
  MATCH_START_DELAY_MS,
  EXTRA_TIME_TICK_MS,
  saveMatchSnapshot,
  loadMatchSnapshot,
  clearMatchSnapshot,
} from "@/lib/matchPlayback";
import {
  saveLive,
  loadLive,
  LIVE_VERSION,
  clearLive,
  liveEntryAction,
  isLiveResultCommitted,
  subLimits,
  isFreeWindow,
  canSubstitute,
  drainPerMinute,
  STAMINA_START,
  type LiveMatchState,
  type LivePhase,
} from "@/lib/liveMatch";
import {
  loadTactics,
  DEFAULT_TACTICS,
  normalizeTactics,
  tacticsModifiers,
  tacticalMatchupMultiplier,
  resolveMatchTactics,
  TACTICAL_SYSTEMS,
  TACTICAL_GAME_STYLES,
  type TeamTactics,
} from "@/lib/teamTactics";
import {
  btnPrimary,
  btnSecondary,
  btnGhost,
  infoChip,
  segmentBase,
  segmentItem,
} from "@/components/match/matchUi";
import {
  Pause,
  Play,
  FastForward,
  ClipboardList,
  Trophy,
  ChevronUp,
  ChevronDown,
} from "lucide-react";
import { isPlayerInjuredAtDate, usePlayersStore, withPlayerStatsBatch } from "@/store/playersStore";
import { addDaysToIso } from "@/lib/transferWindows";
import { getPlayerShootingStats } from "@/data/players";
import { MiniPitch } from "@/components/MiniPitch";
import { PlayerFace } from "@/components/PlayerFace";
import { faceUrl } from "@/lib/playerFaces";
import { CountryFlag } from "@/components/CountryFlag";
import { LeagueLogo } from "@/components/LeagueLogo";
import { LiveEventOverlay } from "@/components/match/LiveEventOverlay";
import { CoachDecisionCard } from "@/components/match/CoachDecisionCard";
import { LiveCommentary, type CommentaryEntry } from "@/components/match/LiveCommentary";
import {
  PenaltyDecisionModal,
  type PendingPenalty,
  type PenaltyZoneId,
} from "@/components/match/PenaltyDecisionModal";
import {
  DEFAULT_MANAGER_EFFECTS,
  avg as averageNumbers,
  buildMomentFromEvent,
  buildMomentFromHighlight,
  buildGoalPrelude,
  buildSavePrelude,
  buildDangerPreludeFromHighlight,
  buildMissDetail,
  buildNarrativeCommentary,
  buildSyntheticMoment,
  updateMomentum,
  buildCoachDecision,
  type LiveManagerEffects,
  type LiveMoment,
  type CoachDecision,
} from "@/lib/liveMatchEngine";

import {
  getLeagueName,
  getLineupPlayerIds,
  DEFAULT_FORMATION,
  normalizeFormation,
  normalizeStoppageTimes,
  aggregateGoalsAtScores,
  decisiveTieResolution,
  getEuropeanFixtureList,
  findFixtureAnywhere,
  findFixtureInEuropeanCompetitions,
  findFixtureInContinental,
  isLiveKnockoutFixture,
  isGoalEventType,
  europeanCompetitionOf,
  isEuropeanFixture,
  normalizeLiveArray,
  mergeMatchSubstitutions,
  normalizeLiveResult,
  type AddedTimePeriod,
  type StoppageTimes,
  type Phase,
} from "@/components/match/matchPageHelpers";

export const Route = createFileRoute("/match")({ component: MatchPage });

function MatchPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const [save, setSave] = useState<SaveGame | null>(null);
  const [phase, setPhase] = useState<Phase>("preview");
  const [selectedMatchPlayer, setSelectedMatchPlayer] = useState<{
    player: any;
    side: "home" | "away";
  } | null>(null);
  const [minute, setMinute] = useState(0);
  const [homeScore, setHomeScore] = useState(0);
  const [awayScore, setAwayScore] = useState(0);
  const homeScoreRef = useRef(0);
  const awayScoreRef = useRef(0);
  const [extraTimeHomeScore, setExtraTimeHomeScore] = useState(0);
  const [extraTimeAwayScore, setExtraTimeAwayScore] = useState(0);
  const [penaltyHomeScore, setPenaltyHomeScore] = useState(0);
  const [penaltyAwayScore, setPenaltyAwayScore] = useState(0);
  const [feed, setFeed] = useState<MatchEvent[]>([]);
  const [cardFeed, setCardFeed] = useState<CardEvent[]>([]);
  const allEventsRef = useRef<MatchEvent[]>([]);
  const allCardsRef = useRef<CardEvent[]>([]);
  const extraTimeEventsRef = useRef<MatchEvent[]>([]);
  const extraTimeSubsRef = useRef<any[]>([]);
  const fixtureRef = useRef<Fixture | null>(null);

  const clockTimeoutRef = useRef<number | null>(null);
  const extraTimeHomeScoreRef = useRef(0);
  const extraTimeAwayScoreRef = useRef(0);
  const homeXIRef = useRef<any[]>([]);
  const awayXIRef = useRef<any[]>([]);
  const fixtures = usePlayersStore((s) => s.fixtures);
  const getSimSquad = usePlayersStore((s) => s.getSimSquad);
  const pendingUserMatch = usePlayersStore((s) => s.pendingUserMatch);
  const [isCupMatch, setIsCupMatch] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);
  const [matchType, setMatchType] = useState<"LEAGUE" | "CUP" | "UCL">("LEAGUE");
  const currentMatchCompetition = () => {
    const fixture = fixtureRef.current;
    if (fixture && isContinentalOrFaseLFixture(fixture)) return liveStatsCompetition(fixture);
    if (fixture?.europeanCompetition) return fixture.europeanCompetition;
    const fixtureCompetition = fixture?.competition;
    if (fixtureCompetition) return fixtureCompetition;
    return matchType === "CUP" ? "cup" : matchType === "UCL" ? "ucl" : "league";
  };
  const [cupRound, setCupRound] = useState<string | undefined>(undefined);
  const [returningFromLineupEdit, setReturningFromLineupEdit] = useState(false);
  const [penaltyShootoutIndex, setPenaltyShootoutIndex] = useState(0);
  const [penaltyShootoutData, setPenaltyShootoutData] = useState<any[]>([]);
  // El reloj de la tanda nace en el mismo handler que fija el estado:
  // su cierre veía penaltyShootoutData vacío y la tanda se guardaba
  // sin lanzamientos (solo el marcador). El ref lleva la tanda real.
  const penaltyShootoutDataRef = useRef<any[]>([]);
  const [penaltyOrderIds, setPenaltyOrderIds] = useState<string[]>([]);
  const [pendingPenaltyShootout, setPendingPenaltyShootout] = useState<{
    homeXI: any[];
    awayXI: any[];
    userIsHome: boolean;
    injuries: any[];
  } | null>(null);
  const [highlightFeed, setHighlightFeed] = useState<HighlightEvent[]>([]);
  const allHighlightsRef = useRef<HighlightEvent[]>([]);
  const [isPaused, setIsPaused] = useState(false);
  // The halftime intro can be dismissed without resuming the match. The actual
  // second-half clock only starts from the persistent "Comenzar 2ª parte" control.
  const [halftimeOverlayDismissed, setHalftimeOverlayDismissed] = useState(false);
  const minuteRef = useRef(0);

  // ---- living match layer --------------------------------------------------
  const [momentum, setMomentum] = useState(50);
  const momentumRef = useRef(50);
  const momentumHistoryRef = useRef<Array<{ minute: number; value: number }>>([]);
  const [liveMoment, setLiveMoment] = useState<LiveMoment | null>(null);
  const momentTimerRef = useRef<number | null>(null);
  const [managerEffects, setManagerEffects] = useState<LiveManagerEffects>(DEFAULT_MANAGER_EFFECTS);
  const managerEffectsRef = useRef<LiveManagerEffects>({ ...DEFAULT_MANAGER_EFFECTS });
  const [activeTactics, setActiveTactics] = useState<TeamTactics>(() => loadTactics(""));
  const activeTacticsRef = useRef<TeamTactics>(activeTactics);
  const lastTacticChangeMinuteRef = useRef(-99);
  const lastCoachDecisionRef = useRef<{ id: string; minute: number; kind?: string } | null>(null);
  const [pendingCoachDecision, setPendingCoachDecision] = useState<CoachDecision | null>(null);
  const pendingCoachDecisionRef = useRef<CoachDecision | null>(null);
  // The live decision is computed below the initial-save guard; keep its value in a ref
  // so the effect that pauses the match can be declared with the other unconditional hooks.
  const liveCoachDecisionRef = useRef<CoachDecision | null>(null);
  const [commentaryEntries, setCommentaryEntries] = useState<CommentaryEntry[]>([]);
  const commentaryEntriesRef = useRef<CommentaryEntry[]>([]);
  const lastNarrativeMinuteRef = useRef(-99);
  const lastMajorMomentMinuteRef = useRef(-99);
  const [keyMoments, setKeyMoments] = useState<LiveMoment[]>([]);
  const keyMomentsRef = useRef<LiveMoment[]>([]);
  const [pendingPenalty, setPendingPenalty] = useState<PendingPenalty | null>(null);
  const pendingPenaltySourceRef = useRef<any>(null);
  const pendingPenaltyZoneRef = useRef<PenaltyZoneId | null>(null);
  const pendingSceneRef = useRef<{
    kind: "prelude" | "resolution" | "var" | "penalty_intro" | "card";
    moment?: any;
    resolution?: any;
    source?: any;
  } | null>(null);
  const clockRunIdRef = useRef(0);
  const [clockLabelOverride, setClockLabelOverride] = useState<string | null>(null);
  const stoppageTimesRef = useRef<StoppageTimes>({
    firstHalf: 1,
    secondHalf: 2,
    extraFirstHalf: 1,
    extraSecondHalf: 2,
  });
  const stoppagePeriodRef = useRef<AddedTimePeriod | null>(null);
  const stoppageElapsedRef = useRef(0);
  const outcomeBiasRef = useRef(0);

  // ---- live match control (pause / subs / stamina) ----
  const pausedRef = useRef(false);
  const pauseReasonRef = useRef<
    | null
    | "manual"
    | "halftime"
    | "injury"
    | "et_break"
    | "et_halftime"
    | "moment"
    | "coach"
    | "penalty"
  >(null);
  const finishScheduledRef = useRef(false);
  const halftimePendingAfterMomentRef = useRef(false);
  const scheduleRef = useRef<null | (() => void)>(null);
  const [pauseReason, setPauseReason] = useState<
    | null
    | "manual"
    | "halftime"
    | "injury"
    | "et_break"
    | "et_halftime"
    | "moment"
    | "coach"
    | "penalty"
  >(null);
  // Velocidad inicial fija 1x; el selector 1x/2x/4x solo acelera la
  // reproducción del partido en curso, no es una dificultad.
  const [speed, setSpeed] = useState<number>(1);
  const speedRef = useRef(speed);
  const [subsUsed, setSubsUsed] = useState(0);
  const [windowsUsed, setWindowsUsed] = useState(0);
  const [subsMade, setSubsMade] = useState<any[]>([]);
  const [stamina, setStamina] = useState<Record<string, number>>({});
  const staminaRef = useRef<Record<string, number>>({});
  const [myXI, setMyXI] = useState<string[]>([]);
  const myXIRef = useRef<string[]>([]);
  const initialMyXIRef = useRef<string[]>([]);
  const finalPerformanceRecordedRef = useRef(false);
  const playerScoringStatsRecordedRef = useRef(false);
  const [myBench, setMyBench] = useState<string[]>([]);
  const myBenchRef = useRef<string[]>([]);
  const [goneIds, setGoneIds] = useState<string[]>([]);
  const goneRef = useRef<string[]>([]);
  const goneSlotIndexesRef = useRef<Record<string, number>>({});
  // Injuries with an available replacement must be resolved in the lineup editor.
  const pendingForcedInjurySlotsRef = useRef<Record<string, number>>({});
  const lastDangerAttackerRef = useRef<Record<"home" | "away", string | null>>({
    home: null,
    away: null,
  });
  const [forcedOutId, setForcedOutId] = useState<string | null>(null);
  const handledInjuriesRef = useRef<string[]>([]);
  // Lesiones ocurridas en un minuto cuya jugada principal está en una escena
  // interactiva (previa, gol/VAR o penalti). Se muestran al cerrar esa secuencia.
  const deferredInjuryMinuteRef = useRef<number | null>(null);
  const isExtraTimeRef = useRef(false);
  const halftimeDoneRef = useRef(false);
  const etHalftimeDoneRef = useRef(false);
  const extraTimePlayedRef = useRef(false);
  const [liveFormation, setLiveFormation] = useState<string | null>(null);
  const restoredRef = useRef(false);
  // When returning from Dirección de equipo, the live snapshot is hydrated
  // during an effect. The clock must NOT start from that first render because
  // the render-local fixture/team objects (home/away) are still empty. Keep a
  // tiny pending token and consume it from a second effect after React has
  // rendered the restored save + fixture. This is the same safe ordering for
  // league, cup, Champions, Europa League and Conference League.
  const resumeClockRef = useRef<{ minute: number; isExtraTime: boolean } | null>(null);
  const [resumeClockPending, setResumeClockPending] = useState(false);
  const myTeamIdRef = useRef<string>("");
  const subsUsedRef = useRef(0);
  const windowsUsedRef = useRef(0);
  const subsRef = useRef<any[]>([]);
  // Planned substitutions used only when the manager chooses "Saltar al final".
  // Keeping the plan per match makes the count/timings vary instead of replaying
  // the same 61'/71'/80' pattern on every simulated match.
  const autoSubPlanRef = useRef<number[]>([]);
  // Substitutions (mine and the rival's) shown inside the match chronicle.
  const [subFeed, setSubFeed] = useState<any[]>([]);
  // Rival (CPU) live lineup + planned substitutions.
  const oppCacheRef = useRef<{ key: string; formation: any } | null>(null);
  const oppXIRef = useRef<any[]>([]);
  const oppBenchRef = useRef<any[]>([]);
  const oppPlanRef = useRef<{ minute: number; outId: string; inId: string }[]>([]);
  // Rival substitutions actually shown during the match.
  const oppSubsDoneRef = useRef<any[]>([]);
  // Rival substitutions that share a minute with an injury are deferred until
  // the injury notification has been shown/resolved. This keeps the chronology
  // faithful: injury first, forced change immediately after.
  const deferredOpponentSubMinutesRef = useRef<Set<number>>(new Set());
  // The chronicle as it really happened (after remapping events to the players
  // that were on the pitch at that minute).
  const playedEventsRef = useRef<any[]>([]);
  const playedCardsRef = useRef<any[]>([]);
  const playedHighlightsRef = useRef<any[]>([]);
  const routerResumeLive = (location.state as any)?.resumeLive === true;

  // Extract temporary lineup from router state (if passed from lineup page).
  // Returning from the live lineup editor during a break should behave exactly
  // like pressing "Continuar" on the break overlay: keep the match paused, but
  // do not display the break overlay a second time.
  const routerState = location.state as any;
  const dismissHalftimeOverlayOnReturn = routerState?.dismissHalftimeOverlayOnReturn === true;
  const matchLineup = routerState?.matchLineup as string[] | undefined;
  const matchFormation = routerState?.matchFormation as string | undefined;
  const returningFromLineup = routerState?.returningFromLineupEdit === true;
  const fixtureId = routerState?.fixtureId as string | undefined;

  // Entrada a /match, refresco incluido (29-12-2026): al refrescar, el
  // estado del router es el de temporada, sin resumeLive (eso solo lo pasa
  // la vuelta de Cambios), y antes se volvía al previo perdiendo el minuto
  // y los cambios, o rejugar tras el final sumando goles otra vez. La
  // decisión se toma una vez al montar, del snapshot vivo y de si el
  // fixture ya está confirmado en la partida: reanudar / final / previo.
  const [entryDecision] = useState(() => {
    const snapshot = loadLive(fixtureId);
    const entrySave = loadSave();
    const entryFixtureId = fixtureId ?? snapshot?.fixtureId;
    const entryFixture =
      entrySave && entryFixtureId ? findFixtureAnywhere(entrySave, entryFixtureId) : null;
    const action = liveEntryAction({
      snapshot,
      fixtureId: entryFixtureId,
      fixture: entryFixture,
      season: entrySave?.season,
      saveId: (entrySave as any)?.saveId,
    });
    return { action, fixtureId: entryFixtureId };
  });
  const resumeLive = entryDecision.action === "resume";

  // Resume a paused match after editing the lineup / tactics: same minute, same
  // score, same feed, same substitutions and same energy levels.
  useEffect(() => {
    if (!resumeLive || restoredRef.current) return;

    const st = loadLive(fixtureId);
    if (!st) return;
    const s = loadSave();
    if (!s) return;

    // Fase M: fx fuera del try; el catch de abajo lo usa y antes estaba
    // fuera de ámbito (ReferenceError en el propio fallback).
    let fx: any = null;
    try {
      // IMPORTANT: do not assume the live snapshot is perfectly shaped. Older
      // saves and the different match engines (league/cup/UCL/UEL/UECL) have
      // produced slightly different result payloads over time. A malformed
      // array/object here used to throw before the MatchPage could render again.
      fx = findFixtureAnywhere(s, st.fixtureId);
      if (!fx) return;

      const restoredResult = normalizeLiveResult(st.result ?? fx.result ?? {});
      restoredResult.stoppageTime = normalizeStoppageTimes(restoredResult);
      stoppageTimesRef.current = restoredResult.stoppageTime;
      const storedStoppagePeriod = [
        "firstHalf",
        "secondHalf",
        "extraFirstHalf",
        "extraSecondHalf",
      ].includes(String((st as any).stoppagePeriod))
        ? (String((st as any).stoppagePeriod) as AddedTimePeriod)
        : null;
      stoppagePeriodRef.current = storedStoppagePeriod;
      stoppageElapsedRef.current = Math.max(0, Number((st as any).stoppageElapsed) || 0);
      if (storedStoppagePeriod) {
        const baseMinute =
          storedStoppagePeriod === "firstHalf"
            ? 45
            : storedStoppagePeriod === "secondHalf"
              ? 90
              : storedStoppagePeriod === "extraFirstHalf"
                ? 105
                : 120;
        const elapsed = stoppageElapsedRef.current;
        setClockLabelOverride(elapsed > 0 ? `${baseMinute}+${elapsed}'` : `${baseMinute}'`);
      } else {
        setClockLabelOverride(null);
      }
      const safeLineup = (Array.isArray(st.lineup) ? st.lineup : [])
        .map((id: any) => String(id ?? ""))
        .slice(0, 11);
      const savedXI = normalizeLiveArray(s.lineups?.[s.myTeamId])
        .map((id: any) => String(id))
        .filter(Boolean)
        .slice(0, 11);
      const finalXI = safeLineup.length > 0 ? safeLineup : savedXI;
      const safeBench = normalizeLiveArray(st.bench)
        .map((id: any) => String(id))
        .filter((id: string) => id && !finalXI.includes(id))
        .slice(0, 12);
      const savedBench = normalizeLiveArray(s.substitutes?.[s.myTeamId])
        .map((id: any) => String(id))
        .filter((id: string) => id && !finalXI.includes(id))
        .slice(0, 12);
      const finalBench = safeBench.length > 0 ? safeBench : savedBench;
      const safeSubs = normalizeLiveArray(st.subs);
      const safeGone = normalizeLiveArray(st.gone)
        .map((id: any) => String(id))
        .filter(Boolean);
      const safeHandledInjuries = normalizeLiveArray(st.handledInjuries)
        .map((id: any) => String(id))
        .filter(Boolean);
      const safeFeed = normalizeLiveArray(st.feed);
      const safeCardFeed = normalizeLiveArray(st.cardFeed);
      const safeHighlightFeed = normalizeLiveArray(st.highlightFeed);
      const safePlayedEvents = normalizeLiveArray((st as any).playedEvents);
      const safePlayedCards = normalizeLiveArray((st as any).playedCards);
      const safePlayedHighlights = normalizeLiveArray((st as any).playedHighlights);
      const safeOpponentXI = Array.isArray((st as any).opponentXI)
        ? (st as any).opponentXI.slice(0, 11)
        : [];
      const safeOpponentBench = normalizeLiveArray((st as any).opponentBench);
      const safeOpponentPlan = normalizeLiveArray((st as any).opponentPlan)
        .map((p: any) => ({
          minute: Number(p?.minute) || 0,
          outId: String(p?.outId ?? p?.playerOutId ?? ""),
          inId: String(p?.inId ?? p?.playerInId ?? ""),
        }))
        .filter((p: any) => p.outId && p.inId);
      const safeOpponentSubsDone = normalizeLiveArray((st as any).opponentSubsDone);
      const safeStamina =
        st.stamina && typeof st.stamina === "object" && !Array.isArray(st.stamina)
          ? st.stamina
          : {};

      restoredRef.current = true;
      fixtureRef.current = { ...fx, result: restoredResult };
      setSave(s);
      myTeamIdRef.current = s.myTeamId;
      const savedTactics = normalizeTactics(loadTactics(s.myTeamId));
      const snapshotTactics = normalizeTactics(st.activeTactics ?? savedTactics);
      const tacticalFields = [
        "system",
        "mentality",
        "gameStyle",
        "pressure",
        "defenseLine",
        "tempo",
        "width",
        "attackingWidth",
        "passingStyle",
        "counterAttack",
        "timeWasting",
        "marking",
        "aggressionLevel",
        "captainId",
        "penaltyTakerId",
        "freekickTakerId",
        "cornerTakerId",
        "aiManaged",
      ] as const;
      // Solo la vuelta de Cambios puede traer una táctica nueva; al
      // refrescar manda la del snapshot, sin coste de ajuste otra vez.
      const lineupEditorChangedTactic =
        routerResumeLive &&
        (tacticalFields.some((field) => snapshotTactics[field] !== savedTactics[field]) ||
          snapshotTactics.secondaryInstructions.join("|") !==
            savedTactics.secondaryInstructions.join("|"));
      const restoredTactics = resolveMatchTactics(
        lineupEditorChangedTactic ? savedTactics : snapshotTactics,
        finalXI.map((id: string) => playerById(id)).filter(Boolean) as any[],
        s.myTeamId,
        { minute: Number(st.minute ?? 0) },
      );
      activeTacticsRef.current = restoredTactics;
      setActiveTactics(restoredTactics);
      lastTacticChangeMinuteRef.current = lineupEditorChangedTactic
        ? Number(st.minute ?? 0)
        : Number(st.lastTacticChangeMinute ?? -99);
      lastCoachDecisionRef.current = st.lastCoachDecision ?? null;
      pendingCoachDecisionRef.current = st.coachDecision ?? null;
      setPendingCoachDecision(pendingCoachDecisionRef.current);

      allEventsRef.current = restoredResult.events;
      allCardsRef.current = restoredResult.cards;
      allHighlightsRef.current = restoredResult.highlights;

      playedEventsRef.current =
        safePlayedEvents.length > 0
          ? safePlayedEvents
          : restoredResult.events.filter(
              (e: any) => Number(e?.minute ?? 0) <= Number(st.minute ?? 0),
            );
      playedCardsRef.current =
        safePlayedCards.length > 0
          ? safePlayedCards
          : restoredResult.cards.filter(
              (c: any) => Number(c?.minute ?? 0) <= Number(st.minute ?? 0),
            );
      playedHighlightsRef.current =
        safePlayedHighlights.length > 0
          ? safePlayedHighlights
          : restoredResult.highlights.filter(
              (h: any) => Number(h?.minute ?? 0) <= Number(st.minute ?? 0),
            );
      const m = Math.max(0, Number(st.minute) || 0);
      const resumeMySideForSubs = fx.homeId === s.myTeamId ? "home" : "away";
      const resumeOpponentSideForSubs = resumeMySideForSubs === "home" ? "away" : "home";
      const restoredOpponentSubsDone =
        safeOpponentSubsDone.length > 0
          ? safeOpponentSubsDone
          : normalizeLiveArray(restoredResult.substitutions)
              .filter(
                (sb: any) => sb.team === resumeOpponentSideForSubs && Number(sb.minute ?? 0) <= m,
              )
              .map((sb: any) => ({
                minute: Number(sb.minute) || 0,
                team: resumeOpponentSideForSubs,
                inName: sb.playerInName ?? sb.inName ?? "",
                outName: sb.playerOutName ?? sb.outName ?? "",
                playerInId: sb.playerInId ?? sb.inId,
                playerOutId: sb.playerOutId ?? sb.outId,
              }));
      oppSubsDoneRef.current = restoredOpponentSubsDone;

      setFeed(
        allEventsRef.current
          .filter((e: any) => Number(e?.minute ?? 0) <= m)
          .slice()
          .reverse(),
      );
      setCardFeed(
        allCardsRef.current
          .filter((c: any) => Number(c?.minute ?? 0) <= m)
          .slice()
          .reverse(),
      );
      setHighlightFeed(
        allHighlightsRef.current
          .filter((h: any) => Number(h?.minute ?? 0) <= m)
          .slice()
          .reverse(),
      );
      homeScoreRef.current = Number(st.homeScore) || 0;
      awayScoreRef.current = Number(st.awayScore) || 0;
      setHomeScore(homeScoreRef.current);
      setAwayScore(awayScoreRef.current);
      setMinute(m);
      minuteRef.current = m;

      const resumeMySide = fx.homeId === s.myTeamId ? "home" : "away";
      const storedInitialXI = normalizeLiveArray(
        resumeMySide === "home" ? restoredResult.homeLineup : restoredResult.awayLineup,
      )
        .map((p: any) => (typeof p === "string" ? p : p?.id))
        .filter(Boolean)
        .slice(0, 11);
      initialMyXIRef.current = storedInitialXI.length > 0 ? storedInitialXI : finalXI.slice(0, 11);
      // Prórroga reanudada: los 90' ya registraron goles/rendimiento y el
      // marcador persistido lo dice; no se vuelve a sumar al cerrar.
      const regularStatsCommitted = (fx.result as any)?.liveStatsCommitted === true;
      finalPerformanceRecordedRef.current = regularStatsCommitted;
      playerScoringStatsRecordedRef.current = regularStatsCommitted;
      myXIRef.current = finalXI;
      setMyXI(finalXI);
      myBenchRef.current = finalBench;
      setMyBench(finalBench);
      const resumedStamina = { ...safeStamina };
      if (lineupEditorChangedTactic) {
        const changeCost = ["halftime", "et_halftime", "et_break"].includes(String(st.phase))
          ? 1.7
          : 2.6;
        for (const id of finalXI)
          resumedStamina[id] = Math.max(0, (resumedStamina[id] ?? STAMINA_START) - changeCost);
        toast.info(`Ajuste táctico aplicado: -${changeCost.toFixed(1)} de energía al once.`);
      }
      staminaRef.current = resumedStamina;
      setStamina(resumedStamina);

      const restoredMomentum = Number(st.momentum ?? 50);
      momentumRef.current = restoredMomentum;
      setMomentum(restoredMomentum);
      const restoredMomentumHistory = Array.isArray(st.momentumHistory) ? st.momentumHistory : [];
      momentumHistoryRef.current = restoredMomentumHistory;
      const restoredEffects = {
        ...DEFAULT_MANAGER_EFFECTS,
        ...(st.managerEffects && typeof st.managerEffects === "object" ? st.managerEffects : {}),
      };
      managerEffectsRef.current = restoredEffects;
      setManagerEffects(restoredEffects);
      outcomeBiasRef.current = Number(st.outcomeBias ?? 0) || 0;

      if (Array.isArray(st.narrative)) {
        commentaryEntriesRef.current = st.narrative;
        setCommentaryEntries(st.narrative);
      }
      const restoredMoments = Array.isArray(st.keyMoments) ? st.keyMoments : [];
      keyMomentsRef.current = restoredMoments.filter(isChronicleMoment).slice(-200);
      setKeyMoments(keyMomentsRef.current);
      goneRef.current = safeGone;
      setGoneIds(safeGone);
      goneSlotIndexesRef.current = { ...((st as any).goneSlotIndexes || {}) };
      pendingForcedInjurySlotsRef.current = {
        ...((st as any).pendingForcedInjurySlots || {}),
      };
      subsUsedRef.current = Number(st.subsUsed) || 0;
      setSubsUsed(subsUsedRef.current);
      windowsUsedRef.current = Number(st.windowsUsed) || 0;
      setWindowsUsed(windowsUsedRef.current);
      subsRef.current = safeSubs;
      setSubsMade(safeSubs);

      const mySide = fx.homeId === s.myTeamId ? "home" : "away";
      const restoredMySubs = safeSubs.map((sb: any) => ({
        minute: Number(sb?.minute) || 0,
        team: mySide,
        inName: sb?.inName ?? sb?.playerInName ?? "",
        outName: sb?.outName ?? sb?.playerOutName ?? "",
        playerInId: sb?.inId ?? sb?.playerInId,
        playerOutId: sb?.outId ?? sb?.playerOutId,
      }));
      const opponentSide = mySide === "home" ? "away" : "home";
      const restoredOpponentSubs = restoredOpponentSubsDone.map((sb: any) => ({
        minute: Number(sb?.minute) || 0,
        team: opponentSide,
        inName: sb?.inName ?? sb?.playerInName ?? "",
        outName: sb?.outName ?? sb?.playerOutName ?? "",
        playerInId: sb?.inId ?? sb?.playerInId,
        playerOutId: sb?.outId ?? sb?.playerOutId,
      }));
      setSubFeed(
        [...restoredMySubs, ...restoredOpponentSubs].sort(
          (a: any, b: any) => Number(b.minute ?? 0) - Number(a.minute ?? 0),
        ),
      );

      handledInjuriesRef.current = safeHandledInjuries;
      // Minute 45/105 is not proof that the break has actually happened: a
      // card, injury, VAR or other scene may pause the game immediately before
      // added time. Mark a half complete only after its boundary has passed or
      // the persisted phase explicitly says the match is at the break.
      halftimeDoneRef.current =
        m > 45 || st.phase === "halftime" || st.phase === "et_halftime" || st.phase === "et_break";
      etHalftimeDoneRef.current = m > 105 || st.phase === "et_halftime" || st.phase === "et_break";
      isExtraTimeRef.current = !!st.isExtraTime;
      extraTimePlayedRef.current = !!st.isExtraTime;
      extraTimeEventsRef.current = normalizeLiveArray((st as any).extraTimeEvents);
      extraTimeSubsRef.current = normalizeLiveArray((st as any).extraTimeSubs);
      extraTimeHomeScoreRef.current = Number((st as any).extraTimeHomeScore) || 0;
      extraTimeAwayScoreRef.current = Number((st as any).extraTimeAwayScore) || 0;
      setExtraTimeHomeScore(extraTimeHomeScoreRef.current);
      setExtraTimeAwayScore(extraTimeAwayScoreRef.current);
      setMatchType(st.matchType === "CUP" ? "CUP" : st.matchType === "UCL" ? "UCL" : "LEAGUE");
      setCupRound(st.cupRound);
      setLiveFormation(st.formation || "Táctica 4-4-2");
      setIsCupMatch(st.matchType === "CUP");

      // Restore rival state from the live snapshot when available. This keeps
      // all competition types on the same path and avoids re-generating an
      // opponent after leaving the lineup editor.
      if (safeOpponentXI.length > 0) {
        oppXIRef.current = safeOpponentXI
          .map((p: any) => (typeof p === "string" ? playerById(p) : p))
          .filter(Boolean);
        oppBenchRef.current = safeOpponentBench
          .map((p: any) => (typeof p === "string" ? playerById(p) : p))
          .filter(Boolean);
        oppPlanRef.current = safeOpponentPlan;
        oppCacheRef.current = {
          key: `${fx.id}:${fx.homeId === s.myTeamId ? fx.awayId : fx.homeId}`,
          formation: normalizeFormation((st as any).opponentFormation),
        };
      }

      const restoredPhase = st.phase || (st.isExtraTime ? "et_playing" : "playing");
      const atBreak = ["halftime", "et_halftime", "et_break"].includes(restoredPhase);
      setPhase(st.isExtraTime ? "extra_time" : "playing");
      finishScheduledRef.current = false;
      halftimePendingAfterMomentRef.current = false;
      pendingSceneRef.current = (st.scene as any) || null;

      if (st.scene?.moment)
        setLiveMoment(withCurrentMatchClockContext(st.scene.moment) as LiveMoment);

      if (atBreak) {
        setHalftimeOverlayDismissed(dismissHalftimeOverlayOnReturn);
        pausedRef.current = true;
        const restoredBreakReason =
          restoredPhase === "et_halftime"
            ? "et_halftime"
            : restoredPhase === "et_break"
              ? "et_break"
              : "halftime";
        pauseReasonRef.current = restoredBreakReason;
        setIsPaused(true);
        setPauseReason(restoredBreakReason);
        resumeClockRef.current = null;
        setResumeClockPending(false);
        return;
      }

      if (st.scene?.moment) {
        pausedRef.current = true;
        pauseReasonRef.current = "moment";
        setIsPaused(true);
        setPauseReason("moment");
        resumeClockRef.current = null;
        setResumeClockPending(false);
        return;
      }

      // Snapshot de la versión interactiva (retirada el 27-12-2026): si el
      // partido quedó parado en un momento interactivo, su jugada se resuelve
      // por el camino original (previa de peligro -> resolución) sin ofrecer
      // la elección retirada y sin perder el evento de ese minuto. Si ya
      // había elegido, se respeta la jugada transformada que guardó.
      const legacyInteractive = (st as any).pendingInteractive;
      if (legacyInteractive?.source) {
        const legacySource = legacyInteractive.transformedSource ?? legacyInteractive.source;
        const legacyMinute = Number(legacySource.minute ?? legacyInteractive.minute ?? m);
        if (legacyMinute === 45 && !st.isExtraTime) halftimePendingAfterMomentRef.current = true;
        const legacySide =
          legacyInteractive.kind === "parada-rival" || legacyInteractive.kind === "falta-rival"
            ? legacyInteractive.mySide === "home"
              ? "away"
              : "home"
            : legacyInteractive.mySide;
        const legacyMoment = {
          id: `legacy-interactive-${legacyMinute}`,
          type: "danger_chance",
          minute: legacyMinute,
          kicker: "⚽ Partido en directo",
          title: "ACCIÓN EN MARCHA",
          body: `${legacyInteractive.playerName ?? "El equipo"} participa en una acción que acelera el partido. Los dos equipos ajustan sus posiciones.`,
          playerName: legacyInteractive.playerName,
          playerId: legacyInteractive.playerId,
          teamName: teamById(legacySide === "home" ? fx.homeId : fx.awayId)?.name ?? "",
          teamSide: legacySide,
          emoji: "⚽",
          hardPause: true,
        } as LiveMoment;
        pendingSceneRef.current = { kind: "prelude", source: legacySource, moment: legacyMoment };
        setLiveMoment(withCurrentMatchClockContext(legacyMoment) as LiveMoment);
        pausedRef.current = true;
        pauseReasonRef.current = "moment";
        setIsPaused(true);
        setPauseReason("moment");
        resumeClockRef.current = null;
        setResumeClockPending(false);
        return;
      }

      if (st.coachDecision) {
        pausedRef.current = true;
        pauseReasonRef.current = "coach";
        setIsPaused(true);
        setPauseReason("coach");
        resumeClockRef.current = null;
        setResumeClockPending(false);
        return;
      }

      pausedRef.current = false;
      pauseReasonRef.current = null;
      setIsPaused(false);
      setPauseReason(null);
      resumeClockRef.current = { minute: m, isExtraTime: !!st.isExtraTime };
      setResumeClockPending(true);
    } catch (error) {
      // Never let a legacy/live-snapshot shape crash the whole route. Recover
      // the simplest playable state from the persisted fixture instead.
      console.error("Live match resume failed; using safe fallback", error, {
        fixtureId,
        liveVersion: (st as any)?.v,
      });

      const fallbackResult = normalizeLiveResult((st as any)?.result ?? fx?.result ?? {});
      const fallbackXI = normalizeLiveArray(s.lineups?.[s.myTeamId])
        .map((id: any) => String(id))
        .filter(Boolean)
        .slice(0, 11);
      const fallbackBench = normalizeLiveArray(s.substitutes?.[s.myTeamId])
        .map((id: any) => String(id))
        .filter((id: string) => id && !fallbackXI.includes(id))
        .slice(0, 12);

      restoredRef.current = true;
      fixtureRef.current = { ...fx, result: fallbackResult };
      setSave(s);
      myTeamIdRef.current = s.myTeamId;
      myXIRef.current = fallbackXI;
      setMyXI(fallbackXI);
      myBenchRef.current = fallbackBench;
      setMyBench(fallbackBench);
      homeScoreRef.current =
        Number((st as any)?.homeScore) || Number(fallbackResult.homeGoals) || 0;
      awayScoreRef.current =
        Number((st as any)?.awayScore) || Number(fallbackResult.awayGoals) || 0;
      setHomeScore(homeScoreRef.current);
      setAwayScore(awayScoreRef.current);
      const fallbackMinute = Math.max(0, Number((st as any)?.minute) || 0);
      minuteRef.current = fallbackMinute;
      setMinute(fallbackMinute);
      setPhase("playing");
      pausedRef.current = false;
      setIsPaused(false);
      setPauseReason(null);
      resumeClockRef.current = {
        minute: fallbackMinute,
        isExtraTime: !!(st as any)?.isExtraTime,
      };
      setResumeClockPending(true);
    }
  }, [resumeLive, routerResumeLive, fixtureId, dismissHalftimeOverlayOnReturn]);

  // Start a restored live match only after the restored save/fixture has made
  // it through a React render. Starting it from the hydration effect above can
  // capture undefined `home`/`away` bindings and crash MatchPage as soon as a
  // non-league match hits its first highlight/card/halftime scene.
  useEffect(() => {
    if (!resumeLive || !resumeClockPending || !save) return;
    const pending = resumeClockRef.current;
    const fx = fixtureRef.current;
    if (!pending || !fx) return;

    resumeClockRef.current = null;
    setResumeClockPending(false);

    if (pausedRef.current) return;

    // Defer one macrotask so the restored fixture/team bindings are committed
    // before the existing clock engine starts. Reuse the normal clock timeout
    // ref instead of introducing a second timer lifecycle.
    clockTimeoutRef.current = window.setTimeout(() => {
      if (pausedRef.current || !resumeLive) return;
      if (stoppagePeriodRef.current) {
        runAddedTimeTicks(stoppagePeriodRef.current, stoppageElapsedRef.current);
      } else if (!pending.isExtraTime && pending.minute === 45 && !halftimeDoneRef.current) {
        // A scene at 45' can send the manager to the lineup editor before the
        // first-half stoppage ticks have started. Resume those ticks instead of
        // advancing straight to 46', which used to strand the pause controls.
        runAddedTimeTicks("firstHalf");
      } else if (pending.isExtraTime && pending.minute === 105 && !etHalftimeDoneRef.current) {
        runAddedTimeTicks("extraFirstHalf");
      } else if (pending.isExtraTime) {
        runExtraTimeClock(pending.minute);
      } else {
        runClock(pending.minute);
      }
    }, 0);
  }, [resumeLive, resumeClockPending, save]);

  // Show injury/red card notifications when match ends
  useEffect(() => {
    if (phase !== "done" || !fixtureRef.current?.result || !save) return;
    const result = fixtureRef.current.result;
    const myTeamId = save.myTeamId;
    const fixture = fixtureRef.current;
    const isHome = fixture.homeId === myTeamId;
    const myTeam = isHome ? "home" : "away";

    for (const inj of result.injuries || []) {
      if (inj.team === myTeam) {
        toast.error(`${inj.playerName} se ha lesionado (${inj.reason})`);
      }
    }

    for (const card of result.cards || []) {
      if (isExpulsionCard(card) && card.team === myTeam) {
        const susp = getSuspensionForPlayer(
          save,
          myTeamId,
          card.playerId,
          currentMatchCompetition(),
        );
        const matchdays = susp?.matchdaysRemaining ?? 1;
        const competitionLabel =
          currentMatchCompetition() === "cup"
            ? "Copa"
            : currentMatchCompetition() === "ucl"
              ? "Champions"
              : currentMatchCompetition() === "uel"
                ? "Europa League"
                : currentMatchCompetition() === "uecl"
                  ? "Conference League"
                  : "Liga";
        toast.error(
          `${card.playerName} expulsado — suspensión de ${matchdays} partido${matchdays > 1 ? "s" : ""} en ${competitionLabel}`,
        );
      }
    }
  }, [phase]);

  // Extract match type from router state (if passed from season page)
  useEffect(() => {
    if (routerState?.matchType) {
      setMatchType(routerState.matchType);
      setCupRound(routerState.cupRound);
      setIsCupMatch(routerState.matchType === "CUP");
    }
  }, [routerState]);

  // Store original lineup BEFORE applying temporary changes
  const originalLineupRef = useRef<string[] | null>(null);
  const originalFormationRef = useRef<string | null>(null);

  async function handleReturnToSeason() {
    if (!save || isSimulating) return;

    setIsSimulating(true);

    try {
      // Reload the persisted career so the final live result (and the
      // standings updated with it) is always the source of truth. React state
      // updates are asynchronous, and clicking the button immediately after
      // the final chronicle could otherwise pass the provisional SaveGame.
      const latestSave = loadSave() ?? save;
      let next: SaveGame;

      // STRICT BRANCHING by matchType - ensure correct simulation for each competition
      if (isContinentalOrFaseLFixture(fixture)) {
        // Continental/fase L en vivo: el commit ya progresó la competición;
        // aquí solo se cierra la fecha (resto de partidos y siguiente ronda).
        const throughDate = fixture.date ?? usePlayersStore.getState().currentDate;
        next = fixture.faseLCompetition
          ? simulateFaseLThroughDate(latestSave, throughDate)
          : String(fixture.league) === "afc"
            ? simulateAfcThroughDate(latestSave, throughDate)
            : simulateSouthAmericanThroughDate(latestSave, throughDate);
      } else if (matchType === "CUP") {
        // IMPORTANT: when the user is playing a national cup match, only the
        // user's own country is resolved here. Foreign national cups follow
        // the exact same calendar days as they would when using "Avanzar día"
        // and are already handled by the background scheduler.
        const userCountry = LEAGUES[latestSave.myLeague]?.country;
        const userCupLeague = userCountry
          ? (getPrimaryLeagueForCountry(userCountry) as LeagueId)
          : latestSave.myLeague;

        console.log(
          "Post-match: Simulating ONLY user's national cup:",
          userCupLeague,
          "matchday:",
          fixture.matchday,
        );

        next = await simulateCupMatchdayLayered(
          latestSave,
          fixture.matchday,
          (done, total) => {
            console.log(`User-country cup matches: ${done}/${total}`);
          },
          userCupLeague,
        );
      } else if (isEuropeanFixture(fixture)) {
        const europeanCompetition = europeanCompetitionOf(fixture)!;
        const { processEuropeanKnockoutProgress } = await import("@/lib/store");
        // The fixture matchday is already the absolute UEFA calendar offset
        // (e.g. 78 for UEL MD1). Do not derive it from the current date: after
        // a browser refresh the two can temporarily differ by one day.
        // Same behaviour as Champions League when the user returns from a
        // watched match: simulate the OTHER fixtures of this exact European
        // matchday, while keeping the user's already-committed result intact.
        // The previous code used simulatePendingEuropeanThroughDay(), whose
        // background path intentionally skips AI matches whenever the user
        // participates in the competition. That is correct for calendar
        // catch-up, but wrong immediately after the user's match.
        const { simulateEuropeanUserPhaseDay } = await import("@/lib/store");
        next = simulateEuropeanUserPhaseDay(
          latestSave,
          europeanCompetition,
          Number(fixture.matchday),
          latestSave.myTeamId,
        );
        next = processEuropeanKnockoutProgress(next, europeanCompetition, Number(fixture.matchday));
      } else if (matchType === "UCL") {
        next = simulateUserPhaseUCLDay(latestSave, fixture.matchday, latestSave.myTeamId);
        next = processUCLKnockoutProgress(
          next,
          uclDayOffset(
            usePlayersStore.getState().currentDate,
            getSeasonStartYear(loadSave()?.season),
          ),
        );
      } else {
        // LEAGUE: Execute the league matchday simulation
        console.log("Post-match: Simulating LEAGUE matches");
        next = await advanceMatchdayLayered(latestSave, (done, total) => {
          console.log(`Matches: ${done}/${total}`);
        });
      }

      const persisted = saveSaveWithRetry(next);
      setSave(next);

      if (!persisted) {
        // El mercado (lo que más pesaba, con diferencia) ya no vive en
        // localStorage, así que esto ya casi nunca debería fallar por cuota.
        // Si aun así falla (disco realmente lleno, modo privado muy
        // restrictivo...) avisamos sin bloquear: el resultado ya está
        // aplicado en memoria (`setSave(next)` de arriba) y bloquear aquí
        // sólo dejaría al jugador atascado sin poder seguir la partida.
        toast.error(
          "No se pudo guardar en el dispositivo (almacenamiento lleno). El partido se ha jugado igualmente, pero conviene liberar espacio pronto.",
        );
      }

      navigate({ to: "/season" });
    } catch (err) {
      console.error("Error al simular jornada:", err);
      toast.error("Error al simular: " + (err instanceof Error ? err.message : String(err)));
    } finally {
      setIsSimulating(false);
    }
  }

  function handleGoToExtraTime() {
    if (!save || !fixtureRef.current) return;

    const fixture = fixtureRef.current;

    // Check if fixture already has extra time result - don't allow going to extra time again.
    // Se mira también la partida guardada: el fixture en memoria puede
    // venir de antes de registrar la prórroga.
    const persisted = loadSave();
    const persistedFixture = persisted ? findFixtureAnywhere(persisted, fixture.id) : null;
    if (fixture.result?.extraTime || persistedFixture?.result?.extraTime) {
      if (persistedFixture) fixtureRef.current = persistedFixture;
      console.log("Fixture already has extra time result, cannot go to extra time again");
      return;
    }

    const home = teamById(fixture.homeId);
    const away = teamById(fixture.awayId);
    if (!home || !away) return;

    // Use the actual lineups currently on the pitch. The user's side keeps
    // manual control of its extra-time changes; the CPU side receives its
    // additional simulation allowance automatically.
    const userId = myTeamIdRef.current || save.myTeamId;
    const userIsHome = fixture.homeId === userId;
    const homeXI = userIsHome
      ? myXIRef.current.length
        ? myXIRef.current.map((id) => (id ? playerById(id) : null)).filter(Boolean)
        : getSimSquad(fixture.homeId)
      : oppXIRef.current;
    const awayXI = userIsHome
      ? oppXIRef.current
      : myXIRef.current.length
        ? myXIRef.current.map((id) => playerById(id)).filter(Boolean)
        : getSimSquad(fixture.awayId);
    const homeBench = userIsHome ? [] : oppBenchRef.current;
    const awayBench = userIsHome ? oppBenchRef.current : [];
    const regularSubstitutions = [
      ...subsRef.current.map((s: any) => ({
        minute: Number(s.minute) || 0,
        team: userIsHome ? "home" : "away",
        playerOutId: s.outId ?? s.playerOutId,
        playerOutName: s.outName ?? s.playerOutName,
        playerInId: s.inId ?? s.playerInId,
        playerInName: s.inName ?? s.playerInName,
      })),
      ...oppSubsDoneRef.current.map((s: any) => ({
        minute: Number(s.minute) || 0,
        team: userIsHome ? "away" : "home",
        playerOutId: s.outId ?? s.playerOutId,
        playerOutName: s.outName ?? s.playerOutName,
        playerInId: s.inId ?? s.playerInId,
        playerInName: s.inName ?? s.playerInName,
      })),
    ];
    const regularCards =
      playedCardsRef.current.length > 0 ? playedCardsRef.current : fixture.result?.cards || [];

    const etResult = simulateExtraTime(home, away, homeXI as any[], awayXI as any[], {
      homeBench,
      awayBench,
      regularSubstitutions,
      regularCards,
      homeFormation: (fixture.result as any)?.homeFormation,
      awayFormation: (fixture.result as any)?.awayFormation,
      matchContext: matchContextForFixture(fixture, home, away),
    });

    // Store only the CPU side's preplanned extra-time substitutions. The user
    // can make the additional change(s) manually through Dirección de equipo.
    const cpuSide = userIsHome ? "away" : "home";
    extraTimeSubsRef.current = (etResult.substitutions || [])
      .filter((s: any) => s.team === cpuSide)
      .map((substitution: any) => markExtraTimeEvent(substitution));
    extraTimeEventsRef.current = (etResult.events || []).map((event: any) =>
      markExtraTimeEvent(event),
    );

    // Reset minute to 90 for extra time playback. El marcador de la
    // prórroga también nace a cero: si por cualquier camino se volviera
    // a entrar, los goles no se acumulan sobre la prórroga anterior.
    extraTimeHomeScoreRef.current = 0;
    extraTimeAwayScoreRef.current = 0;
    setExtraTimeHomeScore(0);
    setExtraTimeAwayScore(0);
    etHalftimeDoneRef.current = false;
    extraTimePlayedRef.current = true;
    setMinute(90);
    minuteRef.current = 90;
    isExtraTimeRef.current = true;
    pausedRef.current = false;
    setIsPaused(false);
    setPauseReason(null);
    setPhase("extra_time");
    // Snapshot de prórroga desde el 90': refrescar en la prórroga la
    // reanuda con sus eventos, no la regenera ni vuelve al previo.
    persistLive();

    // Start the clock for extra time (90-120)
    runExtraTimeClock();
  }

  function runExtraTimeClock(startMinute = 90) {
    const runId = ++clockRunIdRef.current;
    let m = Math.max(90, startMinute);
    const scheduleEt = (delay?: number) => {
      if (pausedRef.current || runId !== clockRunIdRef.current) return;
      clockTimeoutRef.current = window.setTimeout(
        tick,
        delay ?? Math.max(40, Math.round(EXTRA_TIME_TICK_MS / speedRef.current)),
      );
    };
    const tick = () => {
      if (pausedRef.current || runId !== clockRunIdRef.current) return;
      m += 1;
      setMinute(m);
      minuteRef.current = m;

      // Apply the CPU's extra-time substitutions at their planned minutes.
      const etSubsAtMinute = extraTimeSubsRef.current.filter((s: any) => Number(s.minute) === m);
      if (etSubsAtMinute.length > 0) {
        const fx = fixtureRef.current;
        const userId = myTeamIdRef.current || save?.myTeamId;
        const cpuSide = fx && fx.homeId === userId ? "away" : "home";
        const xi = [...oppXIRef.current];
        const made: any[] = [];
        for (const s of etSubsAtMinute) {
          if (s.team !== cpuSide) continue;
          const outIndex = xi.findIndex((p: any) => p?.id === (s.playerOutId ?? s.outId));
          const incoming = oppBenchRef.current.find((p: any) => p?.id === (s.playerInId ?? s.inId));
          if (outIndex < 0 || !incoming) continue;
          const outgoing = xi[outIndex];
          xi[outIndex] = incoming;
          oppBenchRef.current = oppBenchRef.current.filter((p: any) => p.id !== incoming.id);
          const entry = {
            ...markExtraTimeEvent({ minute: m }),
            minute: m,
            team: cpuSide,
            inName: incoming.name,
            outName: outgoing.name,
            playerInId: incoming.id,
            playerOutId: outgoing.id,
          };
          made.push(entry);
        }
        if (made.length > 0) {
          oppXIRef.current = xi;
          oppSubsDoneRef.current = [...oppSubsDoneRef.current, ...made];
          setSubFeed((prev) => [...made.slice().reverse(), ...prev]);
        }
      }

      // Check for events at this minute
      const etBoundaryLabel = m === 105 ? "105+1'" : m === 120 ? "120+1'" : undefined;
      const eventsAtMinute = extraTimeEventsRef.current
        .filter((e) => e.minute === m)
        .map((event: any) =>
          etBoundaryLabel ? { ...event, displayMinuteLabel: etBoundaryLabel } : event,
        );
      if (eventsAtMinute.length > 0) {
        setFeed((prev) => [
          ...prev,
          ...eventsAtMinute.map((event: any) => markExtraTimeEvent(event)),
        ]);

        // Update scores using refs for immediate access
        eventsAtMinute.forEach((ev) => {
          if (isGoalEventType(ev.type)) {
            console.log(`Goal at minute ${m}: ${ev.team} team scores`);
            if (ev.team === "home") {
              extraTimeHomeScoreRef.current += 1;
              setExtraTimeHomeScore(extraTimeHomeScoreRef.current);
              console.log(
                `Extra time home score: ${extraTimeHomeScoreRef.current - 1} -> ${extraTimeHomeScoreRef.current}`,
              );
            } else {
              extraTimeAwayScoreRef.current += 1;
              setExtraTimeAwayScore(extraTimeAwayScoreRef.current);
              console.log(
                `Extra time away score: ${extraTimeAwayScoreRef.current - 1} -> ${extraTimeAwayScoreRef.current}`,
              );
            }
          }
        });
      }

      persistLive();
      if (m < 120) {
        if (m === 105 && !etHalftimeDoneRef.current) {
          runAddedTimeTicks("extraFirstHalf");
          return;
        }
        scheduleEt();
      } else {
        // The extra-time second half also receives its own added-time ticks.
        if (clockTimeoutRef.current !== null) {
          window.clearTimeout(clockTimeoutRef.current);
          clockTimeoutRef.current = null;
        }
        runAddedTimeTicks("extraSecondHalf");
      }
    };

    scheduleRef.current = () => scheduleEt();
    scheduleEt();
  }

  function handleExtraTimeFinished() {
    const totalHomeScore = homeScore + extraTimeHomeScoreRef.current;
    const totalAwayScore = awayScore + extraTimeAwayScoreRef.current;

    console.log(
      `Extra time finished: Home: ${homeScore} + ${extraTimeHomeScoreRef.current} = ${totalHomeScore}, Away: ${awayScore} + ${extraTimeAwayScoreRef.current} = ${totalAwayScore}`,
    );
    console.log(
      `Comparison: ${totalHomeScore} === ${totalAwayScore} = ${totalHomeScore === totalAwayScore}`,
    );
    console.log(
      `Type check: typeof totalHomeScore = ${typeof totalHomeScore}, typeof totalAwayScore = ${typeof totalAwayScore}`,
    );

    // In a promotion/relegation playoff, extra time is adjudicated on the tie aggregate.
    // Fase M: aggregateTied estaba sin declarar (ReferenceError al acabar la
    // prórroga). Inicial = empate del partido; playoff/ida-vuelta recalculan.
    const currentFixture = fixtureRef.current;
    // Global por equipo con la ida de cualquier competición a doble
    // partido (Europa, playoff, fase L/continental): antes solo se
    // miraba playoff y vuelta europea, y el resto decidía por el
    // marcador del partido.
    const aggregate = currentFixture
      ? aggregateGoalsAtScores(save, currentFixture, totalHomeScore, totalAwayScore)
      : { home: totalHomeScore, away: totalAwayScore };
    const aggregateTied = aggregate.home === aggregate.away;

    const advantageRule =
      currentFixture?.promotionPlayoff?.tiebreak === "advantage-after-extra-time" ||
      currentFixture?.promotionPlayoff?.tiebreak === "advantage-no-extra-time";
    if (aggregateTied && !advantageRule) {
      // Go to penalties (con ventaja deportiva pasa el mejor clasificado)
      console.log("Scores are tied, going to penalties");
      handlePenaltyShootout();
    } else {
      // Match ended in extra time
      console.log("Match ended in extra time with a winner");
      handleMatchEndWithExtraTime();
    }
  }

  function handlePenaltyShootout() {
    if (!save || !fixtureRef.current) return;

    const fixture = fixtureRef.current;
    const userId = myTeamIdRef.current || save.myTeamId;
    const userIsHome = fixture.homeId === userId;
    const homeXI = userIsHome
      ? myXIRef.current.length
        ? myXIRef.current.map((id) => playerById(id)).filter(Boolean)
        : getSimSquad(fixture.homeId)
      : oppXIRef.current.filter(Boolean);
    const awayXI = userIsHome
      ? oppXIRef.current.filter(Boolean)
      : myXIRef.current.length
        ? myXIRef.current.map((id) => (id ? playerById(id) : null)).filter(Boolean)
        : getSimSquad(fixture.awayId);
    const injuries = fixture.result?.injuries ?? [];
    homeXIRef.current = homeXI as any[];
    awayXIRef.current = awayXI as any[];
    setPendingPenaltyShootout({
      homeXI: homeXI as any[],
      awayXI: awayXI as any[],
      userIsHome,
      injuries,
    });

    const userXI = (userIsHome ? homeXI : awayXI) as any[];
    const injuredIds = new Set(
      injuries
        .filter((injury: any) => injury.team === (userIsHome ? "home" : "away"))
        .map((injury: any) => injury.playerId),
    );
    const tactics = activeTacticsRef.current;
    const designatedId = tactics.penaltyTakerId;
    const available = userXI.filter((player) => player?.id && !injuredIds.has(player.id));
    const ordered = [...available].sort((a, b) => {
      if (a.id === designatedId) return -1;
      if (b.id === designatedId) return 1;
      return (
        Number(b.attributes?.SHO ?? b.rating ?? 0) - Number(a.attributes?.SHO ?? a.rating ?? 0)
      );
    });
    setPenaltyOrderIds(ordered.map((player) => player.id));
    setPhase("penalty_order");
  }

  function movePenaltyTaker(index: number, direction: -1 | 1) {
    setPenaltyOrderIds((current) => {
      const nextIndex = index + direction;
      if (nextIndex < 0 || nextIndex >= current.length) return current;
      const next = [...current];
      [next[index], next[nextIndex]] = [next[nextIndex], next[index]];
      return next;
    });
  }

  function confirmPenaltyOrder() {
    if (!pendingPenaltyShootout) return;
    const { homeXI, awayXI, userIsHome, injuries } = pendingPenaltyShootout;
    const userId = myTeamIdRef.current || save?.myTeamId;
    const fixture = fixtureRef.current;
    if (!fixture) return;
    const userOrder = penaltyOrderIds;
    const penaltyResult = simulatePenaltyShootout(homeXI, awayXI, {
      injuries,
      homePenaltyTakerId:
        fixture.homeId === userId
          ? activeTacticsRef.current.penaltyTakerId
          : loadTactics(fixture.homeId).penaltyTakerId,
      awayPenaltyTakerId:
        fixture.awayId === userId
          ? activeTacticsRef.current.penaltyTakerId
          : loadTactics(fixture.awayId).penaltyTakerId,
      homePenaltyOrderIds: userIsHome ? userOrder : undefined,
      awayPenaltyOrderIds: userIsHome ? undefined : userOrder,
    });
    penaltyShootoutDataRef.current = penaltyResult.shootout;
    setPenaltyShootoutData(penaltyResult.shootout);
    setPenaltyShootoutIndex(0);
    setPendingPenaltyShootout(null);
    setPhase("penalties");
    runPenaltyShootoutClock(penaltyResult.shootout, homeXI, awayXI);
  }

  function runPenaltyShootoutClock(shootout: any[], homeXI: any[], awayXI: any[]) {
    let idx = 0;
    const tick = () => {
      if (idx >= shootout.length) {
        // Shootout complete - calculate final scores and finish
        const finalHomeScore = shootout.filter((s) => s.team === "home" && s.scored).length;
        const finalAwayScore = shootout.filter((s) => s.team === "away" && s.scored).length;
        handlePenaltyShootoutFinished(finalHomeScore, finalAwayScore);
        return;
      }

      const shot = shootout[idx];

      // Get player name from the appropriate XI
      const playerXI = shot.team === "home" ? homeXI : awayXI;
      const player = playerXI.find((p) => p.id === shot.playerId);
      const playerName = player ? player.name : "Unknown";

      // Add penalty event to feed with scored/missed information
      const penaltyEvent: MatchEvent = {
        minute: 120 + idx,
        team: shot.team === "home" ? "home" : "away",
        type: "penalty" as any,
        scorerId: shot.playerId,
        scorerName: playerName,
        assistName: shot.scored ? "✅ Anotado" : "❌ Fallado",
      };
      setFeed((prev) => [...prev, penaltyEvent]);

      // Update penalty scores
      if (shot.team === "home") {
        if (shot.scored) setPenaltyHomeScore((s) => s + 1);
      } else {
        if (shot.scored) setPenaltyAwayScore((s) => s + 1);
      }

      setPenaltyShootoutIndex(idx + 1);

      // Check if shootout should end early (traditional format)
      const homeGoals = shootout
        .slice(0, idx + 1)
        .filter((s) => s.team === "home" && s.scored).length;
      const awayGoals = shootout
        .slice(0, idx + 1)
        .filter((s) => s.team === "away" && s.scored).length;
      const roundsPlayed = Math.ceil((idx + 1) / 2);

      // Check if winner is determined after 5 rounds or in sudden death
      if (roundsPlayed >= 5) {
        const remainingShots = shootout.length - (idx + 1);
        const maxPossibleHome = homeGoals + Math.ceil(remainingShots / 2);
        const maxPossibleAway = awayGoals + Math.floor(remainingShots / 2);

        if (homeGoals > maxPossibleAway || awayGoals > maxPossibleHome) {
          // Winner determined, calculate final scores and stop shootout
          const finalHomeScore = shootout.filter((s) => s.team === "home" && s.scored).length;
          const finalAwayScore = shootout.filter((s) => s.team === "away" && s.scored).length;
          setTimeout(() => handlePenaltyShootoutFinished(finalHomeScore, finalAwayScore), 500);
          return;
        }
      }

      idx++;
      clockTimeoutRef.current = window.setTimeout(tick, 2000);
    };

    clockTimeoutRef.current = window.setTimeout(tick, 2000);
  }

  function handlePenaltyShootoutFinished(homePenaltyScore?: number, awayPenaltyScore?: number) {
    if (!save || !fixtureRef.current) return;

    const fixture = fixtureRef.current;

    // Use provided scores or current state
    const finalHomePenaltyScore =
      homePenaltyScore !== undefined ? homePenaltyScore : penaltyHomeScore;
    const finalAwayPenaltyScore =
      awayPenaltyScore !== undefined ? awayPenaltyScore : penaltyAwayScore;

    console.log(
      `handlePenaltyShootoutFinished: finalHomePenaltyScore=${finalHomePenaltyScore}, finalAwayPenaltyScore=${finalAwayPenaltyScore}`,
    );

    // Save result with penalties
    updateFixtureInStore(
      fixture.id,
      homeScore + extraTimeHomeScoreRef.current,
      awayScore + extraTimeAwayScoreRef.current,
      true,
      // Penaltis directos (vuelta fase L/continental, playoff sin
      // prórroga): no registrar una prórroga 0-0 que no se jugó.
      extraTimePlayedRef.current
        ? { homeGoals: extraTimeHomeScoreRef.current, awayGoals: extraTimeAwayScoreRef.current }
        : undefined,
      { homeGoals: finalHomePenaltyScore, awayGoals: finalAwayPenaltyScore },
      matchType === "UCL" || isEuropeanFixture(fixture),
    );
    clearMatchSnapshot();
    clearLive();

    // Recargar el fixture guardado en TODAS las colecciones: la copia
    // anterior solo asignaba fixtureRef en la rama de copa, así que en
    // Champions/Europa/continental el fixture en memoria quedaba sin
    // prórroga ni tanda, el botón «Ir a la prorroga» reaparecía y la
    // prórroga se rejuega acumulando goles sin poder salir del partido
    // (auditoría vuelta 21-12-2026).
    const s = loadSave();
    if (s) {
      const found = findFixtureAnywhere(s, fixture.id);
      if (found) fixtureRef.current = found;

      // Update the save state with the reloaded save
      setSave(s);

      // Clear pending match after simulation
      usePlayersStore.setState({ pendingUserMatch: null });

      // Clear clock timeout
      if (clockTimeoutRef.current !== null) {
        window.clearTimeout(clockTimeoutRef.current);
        clockTimeoutRef.current = null;
      }

      // Set phase to done immediately, then simulate remaining matches in background
      setPhase("done");
      if (!fixture.promotionPlayoff) simulateRemainingCupMatches(fixture.matchday, s);
    } else {
      // Clear pending match after simulation
      usePlayersStore.setState({ pendingUserMatch: null });

      // Clear clock timeout
      if (clockTimeoutRef.current !== null) {
        window.clearTimeout(clockTimeoutRef.current);
        clockTimeoutRef.current = null;
      }

      // Set phase to done immediately, then simulate remaining matches in background
      setPhase("done");
      if (!fixture.promotionPlayoff) simulateRemainingCupMatches(fixture.matchday, save);
    }
  }

  function handleMatchEndWithExtraTime() {
    if (!save || !fixtureRef.current) return;

    const fixture = fixtureRef.current;

    console.log(
      `handleMatchEndWithExtraTime called: homeScore=${homeScore}, extraTimeHomeScoreRef=${extraTimeHomeScoreRef.current}, awayScore=${awayScore}, extraTimeAwayScoreRef=${extraTimeAwayScoreRef.current}`,
    );

    // Save result with extra time
    updateFixtureInStore(
      fixture.id,
      homeScore + extraTimeHomeScoreRef.current,
      awayScore + extraTimeAwayScoreRef.current,
      true,
      { homeGoals: extraTimeHomeScoreRef.current, awayGoals: extraTimeAwayScoreRef.current },
      undefined,
      matchType === "UCL" || isEuropeanFixture(fixture),
    );
    clearMatchSnapshot();
    clearLive();

    // Recargar el fixture guardado en TODAS las colecciones: la copia
    // anterior solo asignaba fixtureRef en la rama de copa, así que en
    // Champions/Europa/continental el fixture en memoria quedaba sin
    // prórroga ni tanda, el botón «Ir a la prorroga» reaparecía y la
    // prórroga se rejuega acumulando goles sin poder salir del partido
    // (auditoría vuelta 21-12-2026).
    const s = loadSave();
    if (s) {
      const found = findFixtureAnywhere(s, fixture.id);
      if (found) fixtureRef.current = found;

      // Update the save state with the reloaded save
      setSave(s);

      // Clear pending match after simulation
      usePlayersStore.setState({ pendingUserMatch: null });

      // Set phase to done immediately, then simulate remaining matches in background
      console.log("Setting phase to done in handleMatchEndWithExtraTime");
      setPhase("done");
      if (!fixture.promotionPlayoff) simulateRemainingCupMatches(fixture.matchday, s);
    } else {
      // Clear pending match after simulation
      usePlayersStore.setState({ pendingUserMatch: null });

      // Set phase to done immediately, then simulate remaining matches in background
      console.log("Setting phase to done in handleMatchEndWithExtraTime");
      setPhase("done");
      if (!fixture.promotionPlayoff) simulateRemainingCupMatches(fixture.matchday, save);
    }
  }

  async function simulateRemainingCupMatches(matchday: number, saveToUse: SaveGame | null = null) {
    try {
      const currentSave = saveToUse || save;
      const liveFixture = fixtureRef.current;
      if (liveFixture && isContinentalOrFaseLFixture(liveFixture)) {
        const throughDate = liveFixture.date ?? usePlayersStore.getState().currentDate;
        const updatedSave = liveFixture.faseLCompetition
          ? simulateFaseLThroughDate(currentSave, throughDate)
          : String(liveFixture.league) === "afc"
            ? simulateAfcThroughDate(currentSave, throughDate)
            : simulateSouthAmericanThroughDate(currentSave, throughDate);
        saveSaveWithRetry(updatedSave);
        setSave(updatedSave);
        return;
      }
      // Europeo y playoff de liga: el resto de su jornada lo simula la
      // vuelta a la temporada; simular aquí la copa nacional con ese
      // matchday era un resto de cuando solo la copa iba a prórroga.
      if (
        liveFixture &&
        (isEuropeanFixture(liveFixture) ||
          liveFixture.competition === "ucl" ||
          liveFixture.competition === "uel" ||
          liveFixture.competition === "uecl" ||
          liveFixture.leaguePlayoff)
      ) {
        return;
      }
      const userCountry = LEAGUES[currentSave.myLeague]?.country;
      const userCupLeague = userCountry
        ? (getPrimaryLeagueForCountry(userCountry) as LeagueId)
        : currentSave.myLeague;

      console.log(
        "Post-match: Simulating ONLY user's national cup:",
        userCupLeague,
        "matchday:",
        matchday,
      );

      const updatedSave = await simulateCupMatchdayLayered(
        currentSave,
        matchday,
        (done, total) => {
          console.log(`User-country cup matches: ${done}/${total}`);
        },
        userCupLeague,
      );
      saveSaveWithRetry(updatedSave);
      setSave(updatedSave);
      console.log("User-country cup simulation complete, setting phase to done");
    } catch (err) {
      console.error("Error simulating user's remaining cup matches:", err);
    }
  }

  /**
   * Builds the formation, lineups, player ratings and MVP for a match the
   * user just played live (Cup / UCL), so the post-match screen shows the
   * same information as an AI-simulated match instead of leaving those
   * fields empty.
   */
  function buildLiveMatchExtras(s: SaveGame, homeId: string, awayId: string) {
    const homeData = getStartersWithFormation(s, homeId);
    const awayData = getStartersWithFormation(s, awayId);

    const events = allEventsRef.current || [];
    const cards = allCardsRef.current || [];

    const goals = events
      .filter(
        (e) =>
          e.type === "goal" ||
          e.type === "penalty_goal" ||
          e.type === "free_kick_goal" ||
          e.type === "own_goal",
      )
      .map((e) => ({
        team: e.team,
        scorerId: e.scorerId,
        assistId: e.assistId,
        ownGoal: e.type === "own_goal",
      }));

    const ratingCards = cards.map((c) => ({
      team: c.team,
      playerId: c.playerId,
      cardType: c.cardType,
      minute: c.minute,
    }));

    const minutesPlayed: Record<string, number> = {};
    for (const p of [...homeData.players, ...awayData.players]) {
      minutesPlayed[p.id] = 90;
    }

    // `team` always represents the team credited with the goal. For an own
    // goal, only `scorerId` belongs to the opposite team.
    const homeGoalsCount = goals.filter((g) => g.team === "home").length;
    const awayGoalsCount = goals.filter((g) => g.team === "away").length;

    const { ratings, mvp } = computePlayerRatings({
      homeXI: homeData.players,
      awayXI: awayData.players,
      homeGoals: homeGoalsCount,
      awayGoals: awayGoalsCount,
      goals,
      cards: ratingCards,
      minutesPlayed,
      homeSaves: 0,
      awaySaves: 0,
    });

    return {
      homeFormation: homeData.formation,
      awayFormation: awayData.formation,
      homeLineup: homeData.players,
      awayLineup: awayData.players,
      ratings,
      mvp,
    };
  }

  function updateFixtureInStore(
    fixtureId: string,
    homeScore: number,
    awayScore: number,
    isCup: boolean = false,
    extraTimeData?: { homeGoals: number; awayGoals: number },
    penaltyData?: { homeGoals: number; awayGoals: number },
    isUCL: boolean = false,
  ) {
    // One authoritative substitution list for the whole match. Extra-time
    // changes are merged into the top-level list as well as stored inside
    // result.extraTime, so every competition (Copa/UCL/UEL/UECL) can render
    // them in Alineación and the match chronicle.
    const liveSubstitutions = buildPlayedSubstitutions();
    const extraTimeSubstitutions = liveSubstitutions
      .filter((sub: any) => sub.matchPeriod === "extraTime")
      .map((sub: any) => markExtraTimeEvent(sub));

    // Esta función se llama al saque inicial (resultado provisional, sin
    // prórroga ni tanda) y al cerrar prórroga/tanda. Solo el cierre es
    // oficial: registra los goles/asistencias de la prórroga una sola vez
    // (marcador persistido) y marca el resultado como confirmado. Antes
    // continental se confirmaba ya al saque inicial y los goles de la
    // prórroga no se registraban en ninguna competición.
    const isFinalUpdate = Boolean(extraTimeData || penaltyData);
    const persistedAtUpdate = (() => {
      const s = loadSave();
      return s ? findFixtureAnywhere(s, fixtureId) : null;
    })();
    if (
      extraTimeData &&
      (persistedAtUpdate?.result as any)?.liveExtraTimeStatsCommitted !== true &&
      fixtureRef.current
    ) {
      const statsCompetition = liveStatsCompetition(fixtureRef.current);
      const store = usePlayersStore.getState();
      const scoringEvents = extraTimeEventsRef.current.filter(
        (ev: any) =>
          ev && ["goal", "penalty_goal", "free_kick_goal"].includes(ev.type) && ev.scorerId,
      );
      withPlayerStatsBatch(() => {
        for (const ev of scoringEvents) {
          store.recordGoal(ev.scorerId, statsCompetition);
          if (ev.assistId) store.recordAssist(ev.assistId, statsCompetition);
        }
      });
    }
    const applyUpdateFlags = (result: any) => {
      if (isFinalUpdate) {
        result.liveCommitted = true;
        result.liveStatsCommitted = true;
        if (extraTimeData) result.liveExtraTimeStatsCommitted = true;
      }
      return result;
    };

    if (fixtureRef.current && isContinentalOrFaseLFixture(fixtureRef.current)) {
      const s = loadSave();
      const fx = s ? findFixtureInContinental(s, fixtureId) : null;
      if (s && fx) {
        const result: any = {
          ...(fx.result ?? {}),
          homeGoals: homeScore - (extraTimeData?.homeGoals || 0),
          awayGoals: awayScore - (extraTimeData?.awayGoals || 0),
          events: allEventsRef.current,
          cards: allCardsRef.current,
          injuries: fx.result?.injuries ?? [],
          xgHome: Number.isFinite(fx.result?.xgHome) ? fx.result.xgHome : 0,
          xgAway: Number.isFinite(fx.result?.xgAway) ? fx.result.xgAway : 0,
          substitutions: liveSubstitutions.length
            ? liveSubstitutions
            : mergeMatchSubstitutions(fx.result),
        };
        try {
          Object.assign(result, buildLiveMatchExtras(s, fx.homeId, fx.awayId));
        } catch (err) {
          console.error("Error building live match extras (continental):", err);
        }
        if (extraTimeData) {
          result.extraTime = {
            homeGoals: extraTimeData.homeGoals,
            awayGoals: extraTimeData.awayGoals,
            events: extraTimeEventsRef.current,
            substitutions: extraTimeSubstitutions,
          };
          result.substitutions = mergeMatchSubstitutions({
            substitutions: result.substitutions,
            extraTime: result.extraTime,
          });
        }
        if (penaltyData) {
          result.penalties = {
            homeGoals: penaltyData.homeGoals,
            awayGoals: penaltyData.awayGoals,
            shootout: penaltyShootoutDataRef.current,
          };
        }
        applyUpdateFlags(result);
        if (isFinalUpdate) {
          commitLiveInjuriesToPlayersStore(fx, result);
          persistResultToSave(fixtureId, result);
        } else {
          // Saque inicial: resultado provisional guardado sin confirmar.
          // Confirmarlo aquí hacía que un refresco pareciera final y que
          // el registro de goles quedara a medias.
          const lists: Array<[string, any[]]> = [
            ["libertadoresFixtures", s.libertadoresFixtures ?? []],
            ["sudamericanaFixtures", s.sudamericanaFixtures ?? []],
            ["afcFixtures", s.afcFixtures ?? []],
            ["faseLFixtures", s.faseL?.fixtures ?? []],
          ];
          let nextSave: any = s;
          for (const [key, list] of lists) {
            if (!list.some((f: any) => f.id === fixtureId)) continue;
            const updated = list.map((f: any) => (f.id === fixtureId ? { ...f, result } : f));
            nextSave =
              key === "faseLFixtures" && s.faseL
                ? { ...s, faseL: { ...s.faseL, fixtures: updated } }
                : { ...s, [key]: updated };
            break;
          }
          saveSaveWithRetry(nextSave);
        }
      }
    } else if (isUCL) {
      const s = loadSave();
      const europeanCompetition = fixtureRef.current?.europeanCompetition as
        "uel" | "uecl" | undefined;
      const fixtureList = europeanCompetition
        ? getEuropeanFixtureList(s, europeanCompetition)
        : (s?.uclFixtures ?? []);
      if (s && fixtureList) {
        const fx = fixtureList.find((f) => f.id === fixtureId);
        // For UCL matches, homeGoals and awayGoals should be regular time only
        // extraTime.homeGoals and extraTime.awayGoals are the additional goals in extra time
        const result: any = {
          // Keep the original simulation payload (especially match statistics)
          // and replace only the parts that the live chronicle actually changed.
          // playSpecificFixture() pre-simulates the fixture once, so its stats
          // are already coherent and should not disappear when the manager
          // chooses "Saltar al final" or finishes the live match.
          ...(fx?.result ?? {}),
          homeGoals: homeScore - (extraTimeData?.homeGoals || 0),
          awayGoals: awayScore - (extraTimeData?.awayGoals || 0),
          events: allEventsRef.current,
          cards: allCardsRef.current,
          injuries: fx?.result?.injuries ?? [],
          xgHome: Number.isFinite(fx?.result?.xgHome) ? fx.result.xgHome : 0,
          xgAway: Number.isFinite(fx?.result?.xgAway) ? fx.result.xgAway : 0,
          substitutions: liveSubstitutions.length
            ? liveSubstitutions
            : mergeMatchSubstitutions(fx?.result),
        };

        if (fx) {
          try {
            const extras = buildLiveMatchExtras(s, fx.homeId, fx.awayId);
            Object.assign(result, extras);
          } catch (err) {
            console.error("Error building live match extras (UCL):", err);
          }
        }

        if (extraTimeData) {
          result.extraTime = {
            homeGoals: extraTimeData.homeGoals,
            awayGoals: extraTimeData.awayGoals,
            events: extraTimeEventsRef.current,
            substitutions: extraTimeSubstitutions,
          };
          result.substitutions = mergeMatchSubstitutions({
            substitutions: result.substitutions,
            extraTime: result.extraTime,
          });
        }

        if (penaltyData) {
          result.penalties = {
            homeGoals: penaltyData.homeGoals,
            awayGoals: penaltyData.awayGoals,
            shootout: penaltyShootoutDataRef.current,
          };
        }

        applyUpdateFlags(result);
        if (isFinalUpdate) commitLiveInjuriesToPlayersStore(fx, result);

        const updated = fixtureList.map((f) =>
          f.id === fixtureId
            ? { ...f, result, europeanCompetition: europeanCompetition ?? f.europeanCompetition }
            : f,
        );
        const newSave = europeanCompetition
          ? { ...s, [europeanCompetition === "uel" ? "uelFixtures" : "ueclFixtures"]: updated }
          : { ...s, uclFixtures: updated };
        saveSaveWithRetry(newSave as any);
        console.log(
          europeanCompetition
            ? `${europeanCompetition} result saved successfully`
            : "UCL result saved successfully",
        );
      }
    } else if (isCup) {
      const s = loadSave();
      if (s) {
        // Find the cup fixture across all leagues first, so we know home/away teams.
        let cupFx: Fixture | undefined;
        for (const fxs of Object.values(s.cupFixtures)) {
          if (!Array.isArray(fxs)) continue;
          cupFx = fxs.find((f) => f.id === fixtureId);
          if (cupFx) break;
        }

        // Playoff de liga (MLS/liguilla): el fixture vive en la lista de
        // liga, no en cupFixtures, pero el cierre de prórroga/tanda entra
        // por esta rama isCup. Sin este fallback el resultado con la tanda
        // no se guardaba en ningún sitio y la cabina volvía a ofrecer
        // «Ir a penaltis» en bucle acumulando lanzamientos (cazado al
        // aplicar moral/forma: el playoff sembrado pasó a empatar).
        const fallbackFx = cupFx ?? findFixtureAnywhere(s, fixtureId);
        // For cup matches, homeGoals and awayGoals should be regular time only
        // extraTime.homeGoals and extraTime.awayGoals are the additional goals in extra time
        const result: any = {
          ...(fallbackFx?.result ?? {}),
          homeGoals: homeScore - (extraTimeData?.homeGoals || 0),
          awayGoals: awayScore - (extraTimeData?.awayGoals || 0),
          events: allEventsRef.current,
          cards: allCardsRef.current,
          injuries: fallbackFx?.result?.injuries ?? [],
          xgHome: Number.isFinite(fallbackFx?.result?.xgHome) ? fallbackFx.result.xgHome : 0,
          xgAway: Number.isFinite(fallbackFx?.result?.xgAway) ? fallbackFx.result.xgAway : 0,
          substitutions: liveSubstitutions.length
            ? liveSubstitutions
            : mergeMatchSubstitutions(fallbackFx?.result),
        };

        if (fallbackFx) {
          try {
            const extras = buildLiveMatchExtras(s, fallbackFx.homeId, fallbackFx.awayId);
            Object.assign(result, extras);
          } catch (err) {
            console.error("Error building live match extras (Cup):", err);
          }
        }

        if (extraTimeData) {
          result.extraTime = {
            homeGoals: extraTimeData.homeGoals,
            awayGoals: extraTimeData.awayGoals,
            events: extraTimeEventsRef.current,
            substitutions: extraTimeSubstitutions,
          };
          result.substitutions = mergeMatchSubstitutions({
            substitutions: result.substitutions,
            extraTime: result.extraTime,
          });
        }

        if (penaltyData) {
          result.penalties = {
            homeGoals: penaltyData.homeGoals,
            awayGoals: penaltyData.awayGoals,
            shootout: penaltyShootoutDataRef.current,
          };
        }

        applyUpdateFlags(result);
        if (isFinalUpdate) commitLiveInjuriesToPlayersStore(fallbackFx, result);

        if (!cupFx) {
          if (isFinalUpdate) {
            // No es copa: commit por la ruta única que busca en todas las
            // colecciones (liga incluida) y registra estadísticas una vez.
            persistResultToSave(fixtureId, result);
          } else {
            // Saque inicial de playoff: provisional sin confirmar, igual
            // que copa/Europa/continental; confirmar aquí hacía que un
            // refresco pareciera final.
            const leagueList = s.fixtures?.[s.myLeague] ?? [];
            if (leagueList.some((f: any) => f.id === fixtureId)) {
              saveSaveWithRetry({
                ...s,
                fixtures: {
                  ...s.fixtures,
                  [s.myLeague]: leagueList.map((f: any) =>
                    f.id === fixtureId ? { ...f, result } : f,
                  ),
                },
              });
            }
          }
          console.log("Result saved successfully (non-cup knockout)");
          return;
        }

        // Find the fixture to determine which league it belongs to
        let fixtureLeague = s.myLeague;
        for (const [league, fixtures] of Object.entries(s.cupFixtures)) {
          if (!Array.isArray(fixtures)) continue;
          const found = fixtures.find((f) => f.id === fixtureId);
          if (found) {
            fixtureLeague = league;
            break;
          }
        }

        const leagueFixtures = s.cupFixtures[fixtureLeague];
        if (!leagueFixtures) {
          console.error(`No cup fixtures found for league: ${fixtureLeague}`);
          return;
        }

        const updated = leagueFixtures.map((f) => (f.id === fixtureId ? { ...f, result } : f));
        const newSave = { ...s, cupFixtures: { ...s.cupFixtures, [fixtureLeague]: updated } };
        saveSaveWithRetry(newSave);
        console.log("Result saved successfully");
      }
    } else {
      const updated = fixtures.map((f) =>
        f.id === fixtureId ? { ...f, isPlayed: true, homeScore, awayScore } : f,
      );
      usePlayersStore.setState({ fixtures: updated });
    }
  }

  useEffect(() => {
    const s = loadSave();
    if (!s) {
      // Sin partida: la raíz muestra NoSaveState (fase J), sin redirección silenciosa.
      return;
    }
    if (resumeLive) return; // handled by the live-resume effect

    // Check if this is a cup match from pendingUserMatch
    const isCup = pendingUserMatch?.competition === "cup";
    setIsCupMatch(!!isCup);

    // Store original lineup BEFORE applying temporary changes
    if (matchLineup && matchFormation) {
      originalLineupRef.current = s.lineups?.[s.myTeamId] ?? [];
      originalFormationRef.current = s.formations?.[s.myTeamId] ?? DEFAULT_FORMATION;
    }

    // Prioritize router state temporary lineup over global store
    let saveToUse = s;
    const usedTemporaryLineup = !!matchLineup && !!matchFormation;

    if (usedTemporaryLineup) {
      // Apply temporary lineup as absolute source of truth for this match
      saveToUse = setLineup(s, s.myTeamId, matchLineup);
      saveToUse = setFormation(saveToUse, s.myTeamId, matchFormation);
    }

    setSave(saveToUse);

    // Get the fixture based on match type. Un fixture ya confirmado
    // (refresco tras el final) entra directo al final, nunca al previo.
    if (isCup && pendingUserMatch && !returningFromLineup && entryDecision.action !== "done") {
      // Find cup fixture (only if not returning from lineup edit)
      let cupFixture: any = null;
      for (const list of Object.values(s.cupFixtures || {})) {
        if (!Array.isArray(list)) continue;
        cupFixture =
          list.find((f: any) => f.id === pendingUserMatch.id) ??
          list.find(
            (f: any) =>
              f.homeId === pendingUserMatch.homeTeam &&
              f.awayId === pendingUserMatch.awayTeam &&
              !f.result,
          );
        if (cupFixture) break;
      }
      fixtureRef.current = cupFixture || null;
    } else if ((returningFromLineup || entryDecision.action === "done") && entryDecision.fixtureId) {
      // Returning from lineup edit, o refresco tras el final con el fixture
      // ya confirmado: load the specific fixture by ID y pintar el final.
      // Misma búsqueda que la entrada directa: la copia anterior no
      // miraba uclFixtures y editar alineación antes de la prórroga de
      // Champions te echaba a /season (auditoría 20-12-2026).
      const foundFixture = findFixtureAnywhere(s, entryDecision.fixtureId);
      fixtureRef.current = foundFixture || null;

      // If fixture has a result, load it into the UI
      if (foundFixture?.result) {
        console.log("Has extraTime:", !!foundFixture.result.extraTime);
        console.log("Has penalties:", !!foundFixture.result.penalties);

        const savedExtraTimeEvents = (foundFixture.result.extraTime?.events || []).map(
          (event: any) => markExtraTimeEvent(event),
        );
        const sameSavedGoal = (a: any, b: any) =>
          Number(a.minute) === Number(b.minute) &&
          a.team === b.team &&
          a.type === b.type &&
          String(a.scorerId ?? a.playerName ?? "") === String(b.scorerId ?? b.playerName ?? "");
        const storedEvents = [
          ...(foundFixture.result.events || []).map((event: any) =>
            savedExtraTimeEvents.some((extra: any) => sameSavedGoal(event, extra))
              ? markExtraTimeEvent(event)
              : event,
          ),
          ...savedExtraTimeEvents.filter(
            (extra: any) =>
              !(foundFixture.result.events || []).some((event: any) => sameSavedGoal(event, extra)),
          ),
        ];
        allEventsRef.current = storedEvents;
        allCardsRef.current = foundFixture.result.cards || [];
        allHighlightsRef.current = foundFixture.result.highlights || [];
        const storedSubstitutions = mergeMatchSubstitutions(foundFixture.result);
        setSubFeed(
          storedSubstitutions
            .map((sb: any) => ({
              ...sb,
              minute: sb.minute,
              team: sb.team,
              inName: sb.playerInName ?? sb.inName,
              outName: sb.playerOutName ?? sb.outName,
              playerInId: sb.playerInId ?? sb.inId,
              playerOutId: sb.playerOutId ?? sb.outId,
            }))
            .reverse(),
        );
        homeScoreRef.current = Number(foundFixture.result.homeGoals) || 0;
        awayScoreRef.current = Number(foundFixture.result.awayGoals) || 0;
        setHomeScore(homeScoreRef.current);
        setAwayScore(awayScoreRef.current);
        setFeed(storedEvents.slice().reverse());
        setCardFeed((foundFixture.result.cards || []).slice().reverse());
        setMinute(90);

        // Load extra time data with its distinct clock phase.
        if (foundFixture.result.extraTime) {
          setExtraTimeHomeScore(foundFixture.result.extraTime.homeGoals);
          setExtraTimeAwayScore(foundFixture.result.extraTime.awayGoals);
          extraTimeHomeScoreRef.current = foundFixture.result.extraTime.homeGoals;
          extraTimeAwayScoreRef.current = foundFixture.result.extraTime.awayGoals;
          extraTimeEventsRef.current = savedExtraTimeEvents;
          setMinute(120);
        }

        // Load penalty data if present
        if (foundFixture.result.penalties) {
          setPenaltyHomeScore(foundFixture.result.penalties.homeGoals);
          setPenaltyAwayScore(foundFixture.result.penalties.awayGoals);
          setPenaltyShootoutData(foundFixture.result.penalties.shootout || []);
        }

        // Ya registrado: ningún cierre posterior vuelve a sumar goles,
        // asistencias ni rendimiento de este partido.
        playerScoringStatsRecordedRef.current = true;
        finalPerformanceRecordedRef.current = true;
        minuteRef.current = foundFixture.result.extraTime ? 120 : 90;
        playedEventsRef.current = storedEvents;
        playedCardsRef.current = foundFixture.result.cards || [];
        playedHighlightsRef.current = foundFixture.result.highlights || [];
        // Once al final de los 90' y cambios hechos, por si tras refrescar
        // en el final toca ir a la prórroga: no se regenera otro once.
        const doneMySide = foundFixture.homeId === s.myTeamId ? "home" : "away";
        const doneLineupRaw =
          foundFixture.result[doneMySide === "home" ? "homeFinalLineup" : "awayFinalLineup"] ??
          foundFixture.result[doneMySide === "home" ? "homeStartingLineup" : "awayStartingLineup"] ??
          foundFixture.result[doneMySide === "home" ? "homeLineup" : "awayLineup"];
        const doneXI = normalizeLiveArray(doneLineupRaw)
          .map((p: any) => (typeof p === "string" ? p : p?.id))
          .filter(Boolean)
          .slice(0, 11);
        if (doneXI.length > 0) {
          myXIRef.current = doneXI;
          setMyXI(doneXI);
          initialMyXIRef.current = doneXI;
        }
        const doneSubs = storedSubstitutions.filter((sb: any) => sb.team === doneMySide);
        subsRef.current = doneSubs.map((sb: any) => ({
          minute: Number(sb.minute) || 0,
          outId: sb.playerOutId ?? sb.outId,
          outName: sb.playerOutName ?? sb.outName ?? "",
          inId: sb.playerInId ?? sb.inId,
          inName: sb.playerInName ?? sb.inName ?? "",
        }));
        subsUsedRef.current = subsRef.current.length;
        setSubsUsed(subsUsedRef.current);
        setSubsMade(subsRef.current);
        oppSubsDoneRef.current = storedSubstitutions.filter(
          (sb: any) => sb.team !== doneMySide,
        );
        myTeamIdRef.current = s.myTeamId;
        const doneBench = normalizeLiveArray(s.substitutes?.[s.myTeamId])
          .map((id: any) => String(id))
          .filter((id: string) => id && !doneXI.includes(id))
          .slice(0, 12);
        myBenchRef.current = doneBench;
        setMyBench(doneBench);
        setLiveFormation(
          foundFixture.result[doneMySide === "home" ? "homeFormation" : "awayFormation"] ||
            s.formations?.[s.myTeamId] ||
            null,
        );

        setPhase("done");
        setIsCupMatch(isLiveKnockoutFixture(foundFixture));
        console.log("Phase set to done, isCupMatch:", isLiveKnockoutFixture(foundFixture));
      }
    } else {
      // Open the fixture explicitly selected from the Season page. Falling
      // back to getMyNextFixtureAny is only for legacy navigation without an id.
      if (fixtureId) {
        fixtureRef.current = findFixtureAnywhere(saveToUse, fixtureId);
      } else {
        fixtureRef.current = getMyNextFixtureAny(saveToUse);
      }

      // Set isCupMatch based on fixture competition
      if (fixtureRef.current) {
        setIsCupMatch(isLiveKnockoutFixture(fixtureRef.current));
      }
    }

    if (!fixtureRef.current) {
      console.error("No fixture found, navigating to season");
      navigate({ to: "/season" });
      return;
    }

    // Sin matchType en el estado del router (refresco o entrada directa a
    // /match), el tipo se deriva del propio fixture: si no, un partido de
    // copa se pintaba como liga («Liga · Jornada 92», el matchday de copa
    // es un offset de días) y al volver a la temporada se simulaba la
    // jornada de liga en vez de la ronda de copa.
    if (!routerState?.matchType) {
      const fixture = fixtureRef.current as any;
      // Fase L y continental van ANTES que copa: sus fixtures nacen con
      // competition "cup" (supercopas, Intercontinental, Concacaf y
      // rondas clasificatorias) y la entrada normal (FaseLPage) pasa
      // UCL. Derivarlos a CUP pintaba «Copa Nacional» y marcaba
      // isCupMatch en ida y vuelta, donde un empate en la ida no debe
      // ir a prórroga (auditoría 20-12-2026).
      if (
        fixture.faseLCompetition ||
        ["libertadores", "sudamericana", "afc"].includes(String(fixture.league ?? ""))
      ) {
        setMatchType("UCL");
        setIsCupMatch(isLiveKnockoutFixture(fixture));
      } else if (fixture.competition === "cup") {
        setMatchType("CUP");
        setCupRound(fixture.round);
        setIsCupMatch(true);
      } else if (fixture.competition === "ucl" || fixture.europeanCompetition) {
        setMatchType("UCL");
      }
    }
  }, [navigate, matchLineup, matchFormation, pendingUserMatch, returningFromLineup, entryDecision]);

  async function startMatch(shouldSkipToEnd = false) {
    if (!save) return;

    if (!fixtureRef.current) return;

    // Check if we used a temporary lineup for this match
    const usedTemporaryLineup = !!matchLineup && !!matchFormation;
    // Use the stored original lineup/formation from refs (saved before temporary changes)
    const originalLineup = originalLineupRef.current;
    const originalFormation = originalFormationRef.current;

    // Always simulate from the freshest persisted save, not from a potentially
    // stale SeasonPage React snapshot. This guarantees the XI selected in
    // Alineación (e.g. Lunin instead of Courtois) is the XI the match engine
    // actually receives. A one-off lineup passed through router state remains
    // authoritative for this match only.
    let simulationSave = loadSave() ?? save;
    // Ya confirmado en la partida (refresco tras el final o doble entrada):
    // nunca se rejuega, se pinta el final. Rejugar sumaba goles otra vez.
    const alreadyConfirmed = findFixtureAnywhere(simulationSave, fixtureRef.current.id);
    if (isLiveResultCommitted(alreadyConfirmed?.result)) {
      fixtureRef.current = alreadyConfirmed;
      playerScoringStatsRecordedRef.current = true;
      finalPerformanceRecordedRef.current = true;
      setSave(simulationSave);
      setPhase("done");
      return;
    }
    if (usedTemporaryLineup && matchLineup?.length && matchFormation) {
      simulationSave = setLineup(simulationSave, simulationSave.myTeamId, matchLineup);
      simulationSave = setFormation(simulationSave, simulationSave.myTeamId, matchFormation);
      const temporarySubs = Array.isArray(routerState?.matchSubstitutes)
        ? routerState.matchSubstitutes.filter(Boolean).slice(0, 12)
        : undefined;
      if (temporarySubs) {
        simulationSave = setSubstitutes(simulationSave, simulationSave.myTeamId, temporarySubs);
      }
    }

    const { save: newSave, fixture } = playSpecificFixture(simulationSave, fixtureRef.current.id);

    if (!fixture || !fixture.result) return;
    fixture.result.stoppageTime = normalizeStoppageTimes(fixture.result);
    stoppageTimesRef.current = fixture.result.stoppageTime;
    stoppagePeriodRef.current = null;
    stoppageElapsedRef.current = 0;
    setClockLabelOverride(null);
    allEventsRef.current = fixture.result.events;
    allCardsRef.current = fixture.result.cards || [];
    allHighlightsRef.current = fixture.result.highlights || [];
    // The chronicle starts empty: MY substitutions are decided by the manager
    // (or by the assistant only when the match is simulated to the end), and the
    // rival ones are revealed as the clock reaches their minute.
    setSubFeed([]);

    // Rival lineup and substitutions: use exactly the ones the engine used for
    // this result, so his changes happen at their minute and every goal belongs
    // to a player that is really on the pitch.
    {
      const myId = myTeamIdRef.current || save.myTeamId;
      const oppSide = fixture.homeId === myId ? "away" : "home";
      const oppId = oppSide === "home" ? fixture.homeId : fixture.awayId;
      const planned = (fixture.result.substitutions || [])
        .filter((sb: any) => sb.team === oppSide)
        .map((sb: any) => ({ minute: sb.minute, outId: sb.playerOutId, inId: sb.playerInId, reason: sb.reason }))
        .sort((a: any, b: any) => a.minute - b.minute);

      const simLineup: any[] =
        (oppSide === "home" ? fixture.result.homeLineup : fixture.result.awayLineup) || [];
      if (simLineup.length > 0) {
        const oppSquad = getSimSquad(oppId);
        const onPitch = new Set(simLineup.map((p: any) => p.id));
        const plannedIn = planned
          .map((s: any) => oppSquad.find((p: any) => p.id === s.inId))
          .filter((p: any) => p && !onPitch.has(p.id));
        const rest = oppSquad
          .filter(
            (p: any) =>
              !onPitch.has(p.id) &&
              !isPlayerInjuredAtDate(p, usePlayersStore.getState().currentDate) &&
              !plannedIn.some((q: any) => q.id === p.id),
          )
          .sort((a: any, b: any) => b.rating - a.rating)
          .slice(0, Math.max(0, 12 - plannedIn.length));
        oppXIRef.current = simLineup;
        oppBenchRef.current = [...plannedIn, ...rest];
        oppCacheRef.current = {
          key: `${fixture.id}:${oppId}`,
          formation:
            (oppSide === "home" ? fixture.result.homeFormation : fixture.result.awayFormation) ||
            oppCacheRef.current?.formation ||
            "Táctica 4-4-2",
        };
      }
      if (planned.length > 0) oppPlanRef.current = planned;
      else planOpponentSubs();
    }
    fixtureRef.current = fixture;
    homeScoreRef.current = 0;
    awayScoreRef.current = 0;
    setHomeScore(0);
    setAwayScore(0);

    // Eliminatoria decisiva empatada en el global (o partido único
    // empatado): el resultado queda provisional hasta la prórroga o la
    // tanda. La regla por competición vive en decisiveTieResolution:
    // antes solo copa/playoff dejaban el resultado provisional y una
    // vuelta europea o de fase L se confirmaba al arrancar.
    const tieResolution = decisiveTieResolution(
      newSave,
      fixture,
      fixture.result.homeGoals,
      fixture.result.awayGoals,
    );
    const isCupDraw = tieResolution !== null && tieResolution !== "advantage";

    if (!isCupDraw) {
      // If we used a temporary lineup, restore the original base lineup before saving
      // This ensures only stats/results are saved, not the temporary lineup changes
      if (usedTemporaryLineup && originalLineup && originalFormation) {
        const saveWithOriginalLineup = setLineup(newSave, newSave.myTeamId, originalLineup);
        const saveWithOriginalFormation = setFormation(
          saveWithOriginalLineup,
          newSave.myTeamId,
          originalFormation,
        );
        setSave(saveWithOriginalFormation);
        saveSaveWithRetry(saveWithOriginalFormation);
      } else {
        setSave(newSave);
        saveSaveWithRetry(newSave);
      }

      if (fixture.result) {
        updateFixtureInStore(
          fixture.id,
          fixture.result.homeGoals,
          fixture.result.awayGoals,
          isCupMatch,
          undefined,
          undefined,
          matchType === "UCL" || isEuropeanFixture(fixture),
        );

        // The European save path is isolated from `uclFixtures`. Reload the
        // exact fixture we just committed so the live route cannot continue
        // with a stale pre-match result object.
        const committed = loadSave();
        if (committed) {
          const comp = europeanCompetitionOf(fixture);
          const committedFixture = comp
            ? findFixtureInEuropeanCompetitions(committed, fixture.id)
            : committed.uclFixtures?.find((f) => f.id === fixture.id);
          if (committedFixture) fixtureRef.current = committedFixture;
          setSave(committed);
        }
      }

      // Clear the pending match for both national cups and promotion playoffs.
      if (isCupMatch) {
        usePlayersStore.setState({ pendingUserMatch: null });
      }

      // Promotion fixtures must never be folded into the national-cup round engine.
      // Tampoco fase L/continental: isCupMatch es true en su partido
      // único eliminatorio (prórroga si empata), pero arrancar una
      // semifinal de Supercopa no debe simular la ronda de copa nacional
      // con ese matchday (auditoría 20-12-2026).
      if (isCupMatch && !fixture.promotionPlayoff && !isContinentalOrFaseLFixture(fixture)) {
        // Simulate remaining cup matches for the matchday
        try {
          const userCountry = LEAGUES[newSave.myLeague]?.country;
          const userCupLeague = userCountry
            ? (getPrimaryLeagueForCountry(userCountry) as LeagueId)
            : newSave.myLeague;

          console.log(
            "Post-match: Simulating ONLY user's national cup:",
            userCupLeague,
            "matchday:",
            fixture.matchday,
          );

          const updatedSave = await simulateCupMatchdayLayered(
            newSave,
            fixture.matchday,
            (done, total) => {
              console.log(`User-country cup matches: ${done}/${total}`);
            },
            userCupLeague,
          );
          saveSaveWithRetry(updatedSave);
          setSave(updatedSave);
        } catch (err) {
          console.error("Error simulating remaining cup matches:", err);
        }
      }
    } else {
      // Cup/return-playoff match needs extra time. Keep the provisional result
      // visible without committing the tie until extra time or penalties finish.
      setSave(newSave);
      // Keep isCupMatch true so the UI shows the correct buttons
      setIsCupMatch(true);
    }

    initLiveMatch();
    if (oppPlanRef.current.length === 0) planOpponentSubs();
    // Snapshot desde el saque inicial: refrescar en la espera del primer
    // minuto también reanuda el partido, no vuelve al previo.
    minuteRef.current = 0;
    persistLive();

    if (shouldSkipToEnd) {
      // Do NOT start the real-time clock before fast-forwarding. Starting a
      // timeout here created a race with `skipToEnd()` and could leave the match
      // visually parked at 0' while the scheduled clock was immediately
      // cancelled. Fast-forward now owns the whole resolution path.
      setPhase("playing");
      try {
        skipToEnd(true);
      } catch (error) {
        // "Saltar al final" is allowed to recover from malformed legacy match
        // data. Never leave the route in an unfinished state or reject the
        // async startMatch promise.
        console.error("startMatch: skipToEnd failed", error);
        const current = fixtureRef.current;
        if (current?.result) {
          persistResultToSave(current.id, current.result);
        }
        clearMatchSnapshot();
        clearLive();
        setMinute(90);
        minuteRef.current = 90;
        setPhase("done");
      }
    } else {
      setPhase("playing");
      runClock();
    }
  }

  // ------------------------------------------------------------------ live

  function tickMs() {
    return Math.max(40, Math.round(MATCH_TICK_MS / speedRef.current));
  }

  function mySquad() {
    const id = myTeamIdRef.current || save?.myTeamId;
    return id ? getSimSquad(id) : [];
  }

  function playerById(id: string) {
    return mySquad().find((p) => p.id === id);
  }

  function initLiveMatch() {
    const s = loadSave();
    if (!s) return;
    myTeamIdRef.current = s.myTeamId;
    const squad = getSimSquad(s.myTeamId);
    const ids = (matchLineup || s.lineups?.[s.myTeamId] || []).filter(Boolean).slice(0, 11);
    const initialXIPlayers = ids
      .map((id) => squad.find((player: any) => player.id === id))
      .filter(Boolean) as any[];
    const initialTactics = resolveMatchTactics(
      loadTactics(s.myTeamId),
      initialXIPlayers,
      s.myTeamId,
    );
    activeTacticsRef.current = initialTactics;
    setActiveTactics(initialTactics);
    lastTacticChangeMinuteRef.current = -99;
    lastCoachDecisionRef.current = null;
    pendingCoachDecisionRef.current = null;
    setPendingCoachDecision(null);

    // IMPORTANT: only players explicitly registered as substitutes can enter
    // during this match. Everyone else remains in "Reservas" and is never
    // eligible for an automatic or manual in-match change.
    const configuredSubstitutes = Array.isArray(routerState?.matchSubstitutes)
      ? routerState.matchSubstitutes
      : Array.isArray(s.substitutes?.[s.myTeamId])
        ? s.substitutes[s.myTeamId]
        : [];
    const suspendedIds = getSuspendedPlayerIdsForCompetition(
      s,
      s.myTeamId,
      currentMatchCompetition(),
    );
    const matchDate = (fixtureRef.current as any)?.date ?? usePlayersStore.getState().currentDate;
    const matchday = Number((fixtureRef.current as any)?.matchday ?? 1);
    const benchIds = configuredSubstitutes
      .map((id) => String(id))
      .filter((id) => !ids.includes(id))
      .map((id) => squad.find((p) => p.id === id))
      .filter((p): p is any => !!p)
      .filter((p) => !suspendedIds.has(p.id) && !isPlayerInjuredAtDate(p, matchDate, matchday))
      .slice(0, 12)
      .map((p) => p.id);

    // IMPORTANT: an empty/forkless substitute list means there are NO legal
    // in-match substitutes. Never promote players from Reservas here. Only
    // players explicitly saved in `substitutes[myTeamId]` can appear on the
    // match bench and enter the field.
    const st: Record<string, number> = {};
    squad.forEach((p) => {
      // Toda la plantilla arrastra su energía persistente: el suplente que
      // entra no parte de 100 si venía cansado (energía real, 29-12-2026).
      st[p.id] = Math.max(0, Math.min(100, Number(p.energy ?? STAMINA_START)));
    });
    initialMyXIRef.current = ids.slice();
    finalPerformanceRecordedRef.current = false;
    playerScoringStatsRecordedRef.current = false;
    myXIRef.current = ids;
    setMyXI(ids);
    myBenchRef.current = benchIds;
    setMyBench(benchIds);
    staminaRef.current = st;
    setStamina(st);
    momentumRef.current = 50;
    setMomentum(50);
    momentumHistoryRef.current = [{ minute: 0, value: 50 }];
    managerEffectsRef.current = { ...DEFAULT_MANAGER_EFFECTS };
    setManagerEffects(managerEffectsRef.current);
    outcomeBiasRef.current = 0;
    setPendingPenalty(null);
    setLiveMoment(null);
    pendingSceneRef.current = null;
    commentaryEntriesRef.current = [];
    setCommentaryEntries([]);
    keyMomentsRef.current = [];
    setKeyMoments([]);
    lastNarrativeMinuteRef.current = -99;
    lastMajorMomentMinuteRef.current = -99;
    goneRef.current = [];
    goneSlotIndexesRef.current = {};
    pendingForcedInjurySlotsRef.current = {};
    setGoneIds([]);
    oppSubsDoneRef.current = [];
    deferredOpponentSubMinutesRef.current = new Set();
    playedEventsRef.current = [];
    playedCardsRef.current = [];
    playedHighlightsRef.current = [];
    subsUsedRef.current = 0;
    setSubsUsed(0);
    windowsUsedRef.current = 0;
    setWindowsUsed(0);
    subsRef.current = [];
    setSubsMade([]);
    autoSubPlanRef.current = [];
    handledInjuriesRef.current = [];
    halftimeDoneRef.current = false;
    etHalftimeDoneRef.current = false;
    pausedRef.current = false;
    pauseReasonRef.current = null;
    finishScheduledRef.current = false;
    setIsPaused(false);
    setPauseReason(null);
    setHalftimeOverlayDismissed(false);
    setLiveFormation(matchFormation || s.formations?.[s.myTeamId] || null);
  }

  function currentLivePhase(): LivePhase {
    const activePauseReason = pauseReasonRef.current ?? pauseReason;
    if (activePauseReason === "halftime") return "halftime";
    if (activePauseReason === "et_break") return "et_break";
    if (activePauseReason === "et_halftime") return "et_halftime";
    return isExtraTimeRef.current ? "et_playing" : "playing";
  }

  const CHRONICLE_ONLY_TYPES = new Set([
    "save",
    "woodwork",
    "big_chance",
    "penalty_missed",
    "penalty_save",
    "penalty_goal",
    "injury",
    "injury_substitution",
    "forced_sub",
    "var",
    "var_disallowed",
    "red_card",
  ]);

  const isChronicleMoment = (moment: Partial<LiveMoment> | null | undefined) =>
    !!moment && CHRONICLE_ONLY_TYPES.has(String(moment.type ?? ""));

  function withCurrentMatchClockContext<T extends Record<string, any>>(item: T): T {
    const eventMinute = Number(item.minute ?? minuteRef.current);
    const isExtraTime = isExtraTimeRef.current;
    const periodBase =
      stoppagePeriodRef.current === "firstHalf"
        ? 45
        : stoppagePeriodRef.current === "secondHalf"
          ? 90
          : stoppagePeriodRef.current === "extraFirstHalf"
            ? 105
            : stoppagePeriodRef.current === "extraSecondHalf"
              ? 120
              : null;
    const boundaryLabel =
      eventMinute === 45
        ? "45+1"
        : eventMinute === 90
          ? "90+1"
          : eventMinute === 105 && isExtraTime
            ? "105+1"
            : eventMinute === 120 && isExtraTime
              ? "120+1"
              : null;
    return {
      ...item,
      matchPeriod: item.matchPeriod ?? (isExtraTime ? "extraTime" : "regular"),
      ...(stoppagePeriodRef.current
        ? {
            stoppagePeriod: item.stoppagePeriod ?? stoppagePeriodRef.current,
            stoppageElapsed: item.stoppageElapsed ?? stoppageElapsedRef.current,
          }
        : {}),
      ...(!item.minuteLabel && !item.displayMinuteLabel && boundaryLabel
        ? { displayMinuteLabel: boundaryLabel }
        : {}),
      ...(periodBase !== null && item.addedTimeBase === undefined
        ? { addedTimeBase: periodBase }
        : {}),
    };
  }

  function recordChronicleMoment(moment: LiveMoment) {
    // Prelude/presentation scenes (e.g. "SE CARGA EL DISPARO") pause the
    // match but must never become a permanent chronicle entry. The chronicle
    // is reserved for the resolved football event.
    if (!isChronicleMoment(moment)) return;
    const normalized = withCurrentMatchClockContext(moment) as LiveMoment;
    const same = (a: LiveMoment, b: LiveMoment) =>
      a.id === b.id ||
      (Number(a.minute ?? -1) === Number(b.minute ?? -2) &&
        String((a as any).type ?? "") === String((b as any).type ?? "") &&
        String((a as any).playerId ?? "") === String((b as any).playerId ?? "") &&
        String((a as any).title ?? "") === String((b as any).title ?? ""));
    const withoutDuplicate = keyMomentsRef.current.filter((item) => !same(item, normalized));
    keyMomentsRef.current = [...withoutDuplicate, normalized].slice(-200);
    setKeyMoments(keyMomentsRef.current);
  }

  function buildCardMoment(card: any): LiveMoment {
    const isSecondYellow = Boolean(card?.isSecondYellow);
    const isRed = card?.cardType === "red" || isSecondYellow;
    const team = card?.team === "home" ? home : away;
    return {
      id: `${isRed ? "red" : "yellow"}-${card?.minute ?? minuteRef.current}-${card?.playerId ?? "unknown"}`,
      type: isRed ? "red_card" : "yellow_card",
      minute: Number(card?.minute) || minuteRef.current,
      kicker: isRed ? "🟥 Tarjeta roja" : "🟨 Tarjeta amarilla",
      title: isSecondYellow ? "SEGUNDA AMARILLA" : isRed ? "ROJA" : "AMARILLA",
      body: isRed
        ? `${card?.playerName ?? "Jugador"} es expulsado. ${team.name} se queda con uno menos.`
        : `${card?.playerName ?? "Jugador"} ve la tarjeta amarilla.`,
      playerName: card?.playerName,
      playerId: card?.playerId,
      teamName: team.name,
      emoji: isRed ? "🟥" : "🟨",
      detail: card?.reason,
      hardPause: true,
      teamSide: card?.team,
    };
  }

  function enterHalftimeBreak(extraTime = false) {
    // Do not add a transient live-event popup here: the dedicated halftime
    // screen is the single notification shown when each half ends.
    setLiveMoment(null);
    pendingSceneRef.current = null;
    pauseMatch(extraTime ? "et_halftime" : "halftime");
  }

  function persistLive() {
    const fx = fixtureRef.current;
    if (!fx?.result) return;
    saveLive({
      v: LIVE_VERSION,
      fixtureId: fx.id,
      fixtureDate: fx.date,
      season: save?.season,
      saveId: (save as any)?.saveId,
      minute: minuteRef.current,
      phase: currentLivePhase(),
      homeScore: homeScoreRef.current,
      awayScore: awayScoreRef.current,
      result: fx.result,
      stoppageTime: stoppageTimesRef.current,
      stoppagePeriod: stoppagePeriodRef.current,
      stoppageElapsed: stoppageElapsedRef.current,
      feed: [],
      cardFeed: [],
      highlightFeed: [],
      lineup: myXIRef.current,
      bench: myBenchRef.current,
      formation: liveFormation || "Táctica 4-4-2",
      gone: goneRef.current,
      goneSlotIndexes: { ...goneSlotIndexesRef.current },
      pendingForcedInjurySlots: { ...pendingForcedInjurySlotsRef.current },
      subsUsed: subsUsedRef.current,
      windowsUsed: windowsUsedRef.current,
      subs: subsRef.current,
      extraTimeEvents: extraTimeEventsRef.current.slice(),
      extraTimeSubs: extraTimeSubsRef.current.slice(),
      extraTimeHomeScore: extraTimeHomeScoreRef.current,
      extraTimeAwayScore: extraTimeAwayScoreRef.current,
      stamina: staminaRef.current,
      isExtraTime: isExtraTimeRef.current,
      matchType,
      cupRound,
      handledInjuries: handledInjuriesRef.current,
      momentum: momentumRef.current,
      momentumHistory: momentumHistoryRef.current,
      managerEffects: managerEffectsRef.current,
      outcomeBias: outcomeBiasRef.current,
      activeTactics: activeTacticsRef.current,
      lastTacticChangeMinute: lastTacticChangeMinuteRef.current,
      coachDecision: pendingCoachDecisionRef.current ?? undefined,
      lastCoachDecision: lastCoachDecisionRef.current ?? undefined,
      narrative: commentaryEntries.slice(0, 12),
      keyMoments: keyMomentsRef.current.slice(-200),
      playedEvents: playedEventsRef.current.slice(),
      playedCards: playedCardsRef.current.slice(),
      playedHighlights: playedHighlightsRef.current.slice(),
      opponentXI: oppXIRef.current.slice(),
      opponentBench: oppBenchRef.current.slice(),
      opponentFormation: oppCacheRef.current?.formation || "Táctica 4-4-2",
      opponentPlan: oppPlanRef.current.slice(),
      opponentSubsDone: oppSubsDoneRef.current.slice(),
      scene: pendingSceneRef.current,
    });
  }

  function pauseMatch(
    reason:
      | "manual"
      | "halftime"
      | "injury"
      | "et_break"
      | "et_halftime"
      | "moment"
      | "coach"
      | "penalty",
  ) {
    clockRunIdRef.current += 1;
    pausedRef.current = true;
    pauseReasonRef.current = reason;
    if (reason === "halftime" || reason === "et_halftime" || reason === "et_break") {
      setHalftimeOverlayDismissed(false);
    }
    setIsPaused(true);
    setPauseReason(reason);
    if (clockTimeoutRef.current !== null) {
      window.clearTimeout(clockTimeoutRef.current);
      clockTimeoutRef.current = null;
    }
    persistLive();
  }

  function restartLiveClock() {
    const startMinute = minuteRef.current;
    const extraTime = isExtraTimeRef.current;
    const addedPeriod = stoppagePeriodRef.current;
    if (clockTimeoutRef.current !== null) {
      window.clearTimeout(clockTimeoutRef.current);
      clockTimeoutRef.current = null;
    }
    // Let React flush the decision/lineup state before the next clock run.
    // This prevents a synchronous state transition from racing with the old
    // timer and leaving the live match apparently frozen.
    window.setTimeout(() => {
      if (pausedRef.current) return;
      if (addedPeriod) runAddedTimeTicks(addedPeriod, stoppageElapsedRef.current);
      else if (!extraTime && startMinute === 45 && !halftimeDoneRef.current)
        runAddedTimeTicks("firstHalf");
      else if (extraTime && startMinute === 105 && !etHalftimeDoneRef.current)
        runAddedTimeTicks("extraFirstHalf");
      else if (extraTime) runExtraTimeClock(startMinute);
      else runClock(startMinute);
    }, 0);
  }

  function resumeMatch() {
    if (!pausedRef.current) return;
    const previousReason = pauseReasonRef.current ?? pauseReason;
    pausedRef.current = false;
    pauseReasonRef.current = null;
    setIsPaused(false);
    setPauseReason(null);

    // Every pause invalidates the old clock run id. Always create a fresh run
    // when continuing so decisions/events can never leave the match frozen.
    if (previousReason === "et_halftime" || previousReason === "et_break") {
      window.setTimeout(() => {
        if (!pausedRef.current) runExtraTimeClock(Math.min(105, minuteRef.current));
      }, 0);
      return;
    }
    restartLiveClock();
  }

  /*** Drain energy of the players currently on the pitch. */
  function drainStamina() {
    const tactics = activeTacticsRef.current;
    const pressure = (tactics?.pressure ?? "medium") as "low" | "medium" | "high";
    const xi = myXIRef.current.map((id) => playerById(id)).filter(Boolean) as any[];
    // El sistema principal y sus instrucciones modifican el desgaste minuto a minuto.
    const staminaMult = tacticsModifiers(tactics, xi, {
      minute: minuteRef.current,
      scoreDiff:
        homeScoreRef.current === awayScoreRef.current
          ? 0
          : mySideOf(fixtureRef.current) === "home"
            ? homeScoreRef.current - awayScoreRef.current
            : awayScoreRef.current - homeScoreRef.current,
      averageStamina: currentAvgStamina(),
    }).stamina;
    const next = { ...staminaRef.current };
    for (const id of myXIRef.current) {
      const p = playerById(id);
      if (!p) continue;
      next[id] = Math.max(
        0,
        (next[id] ?? STAMINA_START) -
          drainPerMinute(
            p.position,
            pressure,
            staminaMult * managerEffectsRef.current.staminaMultiplier,
          ),
      );
    }
    staminaRef.current = next;
    setStamina(next);
  }

  /**
   * Procesa todas las lesiones propias que ocurren en el mismo minuto. El
   * motor puede registrar una lesión para cada equipo a la vez; detenerse en
   * el primer `find()` ocultaba la segunda lesión y podía saltarse el cambio
   * forzado del rival al abrir el editor de alineación.
   */
  function checkInjuriesAt(m: number) {
    const fx = fixtureRef.current;
    if (!fx?.result) return false;
    const myId = myTeamIdRef.current || save?.myTeamId;
    const mySide = fx.homeId === myId ? "home" : "away";
    const opponentSide = mySide === "home" ? "away" : "home";
    const sameMinute = (injury: any) => Number(injury.minute ?? 60) === m;

    const ownInjuries = (fx.result.injuries ?? []).filter(
      (injury: any) =>
        injury.team === mySide &&
        sameMinute(injury) &&
        !handledInjuriesRef.current.includes(String(injury.playerId)) &&
        myXIRef.current.includes(String(injury.playerId)),
    );
    const opponentInjuries = (fx.result.injuries ?? []).filter(
      (injury: any) =>
        injury.team === opponentSide &&
        sameMinute(injury) &&
        !handledInjuriesRef.current.includes(`opponent:${injury.playerId}`) &&
        oppXIRef.current.some((player: any) => String(player?.id) === String(injury.playerId)),
    );
    if (ownInjuries.length === 0 && opponentInjuries.length === 0) return false;

    // El mismo snapshot puede contener lesiones de ambos equipos en el mismo
    // minuto: se marcan todas como atendidas antes de mostrar una única parada.
    handledInjuriesRef.current = Array.from(
      new Set([
        ...handledInjuriesRef.current,
        ...ownInjuries.map((injury: any) => String(injury.playerId)),
        ...opponentInjuries.map((injury: any) => `opponent:${injury.playerId}`),
      ]),
    );
    commitLiveInjuriesToPlayersStore(fx, fx.result);

    const legalBenchIds = () =>
      myBenchRef.current.filter(
        (id) =>
          !!id &&
          !goneRef.current.includes(id) &&
          !isPlayerInjuredAtDate(playerById(id), usePlayersStore.getState().currentDate),
      );
    const injuryNames: string[] = [];
    let canReplaceAny = false;

    ownInjuries.forEach((injury: any, index: number) => {
      const playerId = String(injury.playerId);
      const currentIndex = myXIRef.current.indexOf(playerId);
      if (currentIndex < 0) return;
      injuryNames.push(String(injury.playerName ?? playerById(playerId)?.name ?? "Jugador"));

      const check = canSubstitute(
        {
          subsUsed: subsUsedRef.current + index,
          windowsUsed: windowsUsedRef.current + (index > 0 ? 1 : 0),
          isExtraTime: isExtraTimeRef.current,
          phase: currentLivePhase(),
        },
        1,
      );
      const canReplace = check.ok && legalBenchIds().length > index;
      playWithOneLess(playerId, injury.playerName, "injury", false);
      if (canReplace) {
        pendingForcedInjurySlotsRef.current = {
          ...pendingForcedInjurySlotsRef.current,
          [playerId]: currentIndex,
        };
        canReplaceAny = true;
      }
    });

    const previousOpponentSubs = oppSubsDoneRef.current.length;
    if (opponentInjuries.length > 0) {
      applyOpponentForcedInjurySubsAt(m);
      const newlyApplied = oppSubsDoneRef.current.slice(previousOpponentSubs);
      if (newlyApplied.length > 0) {
        const forcedHighlights = newlyApplied.map((sub: any) => ({
          minute: m,
          team: opponentSide,
          type: "forced_sub",
          playerId: sub.playerInId,
          playerName: sub.inName,
          detail: `Entra por ${sub.outName} (cambio forzado por lesión)`,
        }));
        playedHighlightsRef.current = [...playedHighlightsRef.current, ...forcedHighlights];
        setHighlightFeed((previous) => [...forcedHighlights, ...previous]);
      }
    }

    const rivalDetails = opponentInjuries.map((injury: any) => {
      const outgoingId = String(injury.playerId);
      const sub = oppSubsDoneRef.current.find(
        (entry: any) =>
          Number(entry.minute) === m && String(entry.playerOutId ?? entry.outId) === outgoingId,
      );
      const name = String(injury.playerName ?? outgoingId);
      return sub
        ? `${name}: entra ${sub.inName}.`
        : `${name}: no quedaba un cambio de campo disponible y el equipo sigue con un jugador menos.`;
    });
    const bodyParts = [
      ...(ownInjuries.length > 0
        ? [
            canReplaceAny
              ? `${injuryNames.join(", ")} ${injuryNames.length > 1 ? "salen" : "sale"} por lesión. Puedes completar los huecos disponibles en la alineación antes de continuar.`
              : `${injuryNames.join(", ")} ${injuryNames.length > 1 ? "salen" : "sale"} por lesión y el equipo seguirá con menos jugadores porque no hay cambios legales disponibles.`,
          ]
        : []),
      ...(rivalDetails.length > 0
        ? [`Incidencia médica del rival: ${rivalDetails.join(" ")}`]
        : []),
    ];
    const mainInjury = ownInjuries[0] ?? opponentInjuries[0];
    const mainSide = ownInjuries.length > 0 ? mySide : opponentSide;
    const isRivalOnly = ownInjuries.length === 0;
    const moment = {
      id: `injury-${m}-${[...ownInjuries, ...opponentInjuries].map((injury: any) => injury.playerId).join("-")}`,
      type: isRivalOnly ? "injury" : "injury_substitution",
      minute: m,
      kicker: "🚑 Parte médico",
      title:
        ownInjuries.length > 1 ? "LESIONES MÚLTIPLES" : isRivalOnly ? "LESIÓN DEL RIVAL" : "LESIÓN",
      body: bodyParts.join(" "),
      playerName: String(mainInjury?.playerName ?? "Jugador lesionado"),
      playerId: String(mainInjury?.playerId ?? ""),
      teamName: mainSide === "home" ? home.name : away.name,
      teamSide: mainSide,
      teamLeagueName: getLeagueName(mainSide === "home" ? home.league : away.league),
      emoji: "🚑",
      detail: [...ownInjuries, ...opponentInjuries]
        .map((injury: any) => `${injury.playerName ?? "Jugador"}: ${injury.reason || "Lesión"}`)
        .join(" · "),
      forceLineupEdit: ownInjuries.length > 0 && canReplaceAny,
      hardPause: true,
    } as any;
    pendingSceneRef.current = null;
    showLiveMoment(moment, 3200);
    if (deferredInjuryMinuteRef.current === m) deferredInjuryMinuteRef.current = null;
    return true;
  }

  function deferInjuriesUntilMinuteSceneEnds(m: number) {
    const injuries = fixtureRef.current?.result?.injuries ?? [];
    if (injuries.some((injury: any) => Number(injury.minute ?? 60) === m)) {
      deferredInjuryMinuteRef.current = m;
    }
  }

  function processDeferredInjuriesAt(m: number) {
    if (deferredInjuryMinuteRef.current !== m) return false;
    deferredInjuryMinuteRef.current = null;
    return checkInjuriesAt(m);
  }

  function playWithOneLess(
    playerId: string,
    playerName?: string,
    reason: "red_card" | "injury" | "other" = "other",
    persistSnapshot = true,
  ) {
    const currentIndex = myXIRef.current.indexOf(playerId);
    // A player who leaves because of a red card or injury is permanently out
    // for the rest of this match. He must NOT be returned to the substitutes
    // list, otherwise the lineup editor could expose him as a legal replacement.
    if (currentIndex >= 0 && reason !== "red_card") {
      // Keep the old slot only through goneSlotIndexes/pending injury state.
      // The player itself is never re-added to the bench.
    }
    const nextXI = myXIRef.current.map((id) => (id === playerId ? "" : id));

    // A red card owns the exact slot vacated by the expelled player. Record it
    // immediately for both direct reds and second-yellow reds, so the lineup
    // editor can always render a movable red-card hole after returning.
    if (reason === "red_card" && currentIndex >= 0) {
      goneSlotIndexesRef.current = {
        ...goneSlotIndexesRef.current,
        [playerId]: currentIndex,
      };
    }

    myXIRef.current = nextXI;
    setMyXI(nextXI);

    // Keep players who have left the pitch visible in the match bench.
    // They are still blocked by `liveGoneIds()`, so they cannot return, but
    // they must not visually disappear from the substitutes panel.
    myBenchRef.current = Array.from(
      new Set([...myBenchRef.current.filter((id) => id !== playerId), playerId]),
    );
    setMyBench(myBenchRef.current);

    goneRef.current = Array.from(new Set([...goneRef.current, playerId]));
    setGoneIds(goneRef.current);
    if (persistSnapshot) persistLive();
  }

  // ------------------------------------- chronicle consistency (played match)

  function mySideOf(fx: any): "home" | "away" {
    return fx?.homeId === (myTeamIdRef.current || save?.myTeamId) ? "home" : "away";
  }

  /** My players that are really on the pitch right now. */
  function myOnPitchPlayers(): any[] {
    return myXIRef.current.map((id) => playerById(id)).filter(Boolean) as any[];
  }

  function isGkPlayer(p: any) {
    const pos = p?.position ?? "";
    return pos === "GK" || pos === "POR";
  }

  /** Random outfield player of a pool, weighted by rating. */
  function pickCredit(pool: any[], excludeIds: string[] = []) {
    const cands = pool.filter((p) => p && !isGkPlayer(p) && !excludeIds.includes(p.id));
    if (cands.length === 0) return null;
    const weights = cands.map((p) => Math.max(1, (p.rating ?? 70) - 50));
    let r = Math.random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < cands.length; i++) {
      r -= weights[i];
      if (r <= 0) return cands[i];
    }
    return cands[cands.length - 1];
  }

  /**
   * The result is simulated up front with its own substitutions, so a goal or
   * assist can end up credited to a player the manager already took off. This
   * re-credits the event to somebody actually on the pitch at that minute.
   */
  function remapEventToPitch(ev: any) {
    const fx = fixtureRef.current;
    if (!fx || !ev) return ev;
    if (ev.type === "own_goal") return normalizeOwnGoalEvent(ev);
    const pool = ev.team === mySideOf(fx) ? myOnPitchPlayers() : oppXIRef.current;
    if (!pool || pool.length === 0) return { ...ev };
    const activePool = pool.filter(Boolean);
    const onPitch = new Set(activePool.map((p: any) => p.id));
    let next: any = { ...ev, _origScorerId: ev.scorerId, _origAssistId: ev.assistId };
    if (next.scorerId && !onPitch.has(next.scorerId)) {
      const repl = pickCredit(activePool);
      if (repl) next = { ...next, scorerId: repl.id, scorerName: repl.name };
    }
    if (next.assistId && (!onPitch.has(next.assistId) || next.assistId === next.scorerId)) {
      const repl = pickCredit(activePool, [next.scorerId]);
      next = repl
        ? { ...next, assistId: repl.id, assistName: repl.name }
        : { ...next, assistId: undefined, assistName: undefined };
    }
    if (next.type === "free_kick_goal") {
      // Mantener al especialista designado; si ya no está, elegir al mejor
      // lanzador disponible para que el cambio de alineación no lo sustituya
      // por un jugador aleatorio.
      const taker = selectDeadBallTaker(
        activePool as any[],
        ev.setPieceTakerId ?? ev.scorerId,
        "freekick",
      );
      if (taker) {
        next.scorerId = taker.id;
        next.scorerName = taker.name;
        next.setPieceTakerId = taker.id;
        next.setPieceTakerName = taker.name;
      }
    } else if (next.detail === "A la salida de un córner") {
      // El lanzador del córner es quien pone el balón en juego; el goleador
      // sigue siendo el rematador y recibe el crédito del gol.
      const takerPool = activePool.filter((player: any) => player.id !== next.scorerId);
      const taker = selectDeadBallTaker(
        takerPool as any[],
        ev.setPieceTakerId ?? ev.assistId,
        "corner",
      );
      if (taker) {
        next.assistId = taker.id;
        next.assistName = taker.name;
        next.setPieceTakerId = taker.id;
        next.setPieceTakerName = taker.name;
      } else {
        next.assistId = undefined;
        next.assistName = undefined;
        next.setPieceTakerId = undefined;
        next.setPieceTakerName = undefined;
      }
    }
    return next;
  }

  /** Same idea for cards: nobody off the pitch can be booked. */
  function remapCardToPitch(c: any) {
    const fx = fixtureRef.current;
    if (!fx || !c) return null;
    const pool = c.team === mySideOf(fx) ? myOnPitchPlayers() : oppXIRef.current;
    const activePool = (pool || []).filter(Boolean);
    // A card belongs to the footballer who committed the offence. If a manual
    // substitution means he's no longer on the pitch, discard the stale event;
    // never transfer that yellow/red (especially a second-yellow red) to a
    // different player just to keep the timeline visually full.
    return activePool.some((player: any) => player.id === c.playerId) ? { ...c } : null;
  }

  /** Real substitutions of the match: mine plus the rival ones already shown. */
  function buildPlayedSubstitutions() {
    const fx = fixtureRef.current;
    const mySide = mySideOf(fx);
    const mine = subsRef.current.map((s: any) => ({
      ...s,
      minute: s.minute,
      team: mySide,
      playerOutId: s.outId,
      playerOutName: s.outName,
      playerInId: s.inId,
      playerInName: s.inName,
    }));
    const opp = oppSubsDoneRef.current.map((s: any) => ({
      ...s,
      minute: s.minute,
      team: s.team,
      playerOutId: s.playerOutId,
      playerOutName: s.outName,
      playerInId: s.playerInId,
      playerInName: s.inName,
    }));
    return [...mine, ...opp].sort((a, b) => a.minute - b.minute);
  }

  /**
   * The live match engine generates injury events up front, but they are only
   * match-result data until we commit the result. Earlier live matches forgot
   * this second step, so the injury disappeared from Dirección de equipo and
   * Lesiones as soon as the user returned to the season.
   *
   * Commit every injury for both teams. The operation is idempotent because
   * `recordInjury` stores the same absolute recovery date instead of adding a
   * new injury on top of an existing one.
   */
  function commitLiveInjuriesToPlayersStore(fixture: any, result: any) {
    if (!fixture || !result) return;
    const injuries = Array.isArray(result.injuries) ? result.injuries : [];
    if (injuries.length === 0) return;

    const playerStore = usePlayersStore.getState();
    const rawMatchDate = fixture.date || playerStore.currentDate;
    const matchDate =
      typeof rawMatchDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(rawMatchDate)
        ? rawMatchDate
        : playerStore.currentDate;

    for (const injury of injuries) {
      try {
        const playerId = injury?.playerId ? String(injury.playerId) : "";
        if (!playerId) continue;

        // `getSimPlayer` resolves the current club (including transfers), so the
        // injury is attached to the same player record that Dirección de equipo
        // and Lesiones read afterwards.
        const player = playerStore.getSimPlayer(playerId);
        if (!player) {
          console.warn(`[injuries] jugador no encontrado al cerrar ${fixture.id}: ${playerId}`);
          continue;
        }

        const requestedDays = Number(injury.durationDays);
        const requestedWeeks = Number(injury.weeks);
        const durationDays = Math.min(
          180,
          Number.isFinite(requestedDays) && requestedDays > 0
            ? requestedDays
            : Math.max(
                7,
                Number.isFinite(requestedWeeks) && requestedWeeks > 0 ? requestedWeeks * 7 : 7,
              ),
        );
        const safeDuration = Number.isFinite(durationDays) && durationDays > 0 ? durationDays : 7;
        const untilDate = addDaysToIso(matchDate, safeDuration);
        const teamLeague = teamById(player.teamId)?.league;
        const currentLeagueMd = teamLeague ? (save?.currentMatchday?.[teamLeague] ?? 1) : 1;
        const fallbackWeeks = Math.max(1, Math.ceil(safeDuration / 7));

        playerStore.recordInjury(
          playerId,
          currentLeagueMd +
            (Number.isFinite(requestedWeeks) && requestedWeeks > 0
              ? Math.ceil(requestedWeeks)
              : fallbackWeeks),
          injury.reason || injury.diagnosis || "Lesión",
          {
            startDate: matchDate,
            untilDate,
            durationDays: safeDuration,
            injuryType: injury.injuryType ?? injury.diagnosis,
            injuryArea: injury.bodyPart,
          },
        );
      } catch (error) {
        // Nunca dejes que un registro médico mal formado bloquee el cierre del
        // partido ni el guardado del resultado.
        console.error(`[injuries] no se pudo registrar una lesión en ${fixture.id}:`, error);
      }
    }
  }

  function persistResultToSave(fixtureId: string, result: any) {
    const current = loadSave();
    if (!current || !result) return current ?? null;

    // Todas las competiciones usan una única ruta de commit. Esto evita que
    // la vista de partido dependa de helpers internos del motor europeo y,
    // sobre todo, impide errores como `runEuropeanEngine is not defined` al
    // cerrar un partido de Europa League/Conference.
    const next = commitLiveFixtureResult(current, fixtureId, result);
    setSave(next);
    return next;
  }

  /**
   * When the match ends, the chronicle the manager just watched becomes the
   * official one: same goals, same scorers and the substitutions that really
   * happened (mine and the rival's). This is what "Jornadas" shows later.
   */
  function buildActualLivePerformance(result: any) {
    const fx = fixtureRef.current;
    if (!fx) return null;

    const myTeamId = myTeamIdRef.current || save?.myTeamId;
    const mySide: "home" | "away" = fx.homeId === myTeamId ? "home" : "away";

    const getTeamSquad = (teamId: string) => getSimSquad(teamId);

    const initialIdsForSide = (side: "home" | "away") => {
      if (side === mySide && initialMyXIRef.current.length > 0) {
        return initialMyXIRef.current.slice(0, 11);
      }
      const fallback =
        side === "home"
          ? (result.homeStartingLineup ?? result.homeLineup)
          : (result.awayStartingLineup ?? result.awayLineup);
      return Array.isArray(fallback)
        ? fallback
            .map((p: any) => p?.id ?? p)
            .filter(Boolean)
            .slice(0, 11)
        : [];
    };

    const initialPlayersForSide = (side: "home" | "away") => {
      const teamId = side === "home" ? fx.homeId : fx.awayId;
      const squad = getTeamSquad(teamId);
      return initialIdsForSide(side)
        .map((id: string) => squad.find((p: any) => p.id === id))
        .filter(Boolean) as any[];
    };

    const homeInitial = initialPlayersForSide("home");
    const awayInitial = initialPlayersForSide("away");

    const substitutions = [
      ...subsRef.current.map((s: any) => ({
        minute: Number(s.minute) || 0,
        team: mySide,
        playerOutId: s.outId,
        playerInId: s.inId,
      })),
      ...(oppSubsDoneRef.current || []).map((s: any) => ({
        minute: Number(s.minute) || 0,
        team: s.team,
        playerOutId: s.outId ?? s.playerOutId,
        playerInId: s.inId ?? s.playerInId,
      })),
    ].sort((a, b) => a.minute - b.minute);

    const squadCache = new Map<string, any[]>([
      [fx.homeId, getTeamSquad(fx.homeId)],
      [fx.awayId, getTeamSquad(fx.awayId)],
    ]);

    const resolvePlayer = (side: "home" | "away", id: string) =>
      squadCache.get(side === "home" ? fx.homeId : fx.awayId)?.find((p: any) => p.id === id);

    // Final XI = who is actually on the pitch at full time.
    const finalLineup = (initial: any[], side: "home" | "away") => {
      const players = [...initial];
      for (const sub of substitutions.filter((x) => x.team === side)) {
        const outIndex = players.findIndex((p: any) => p.id === sub.playerOutId);
        const incoming = resolvePlayer(side, sub.playerInId);
        if (outIndex >= 0 && incoming) players[outIndex] = incoming;
      }
      return players.filter(Boolean);
    };

    // Participants = every player who actually appeared: every starter plus
    // every substitute who entered. A starter who was later substituted off
    // must remain in this collection so his appearance, minutes and rating are
    // retained. This is deliberately different from the final XI.
    const participants = (initial: any[], side: "home" | "away") => {
      const out = [...initial];
      const seen = new Set(initial.map((p) => p.id));
      for (const sub of substitutions.filter((x) => x.team === side)) {
        const incoming = resolvePlayer(side, sub.playerInId);
        if (incoming && !seen.has(incoming.id)) {
          out.push(incoming);
          seen.add(incoming.id);
        }
      }
      return out;
    };

    const homeParticipants = participants(homeInitial, "home");
    const awayParticipants = participants(awayInitial, "away");
    const homeFinalXI = finalLineup(homeInitial, "home");
    const awayFinalXI = finalLineup(awayInitial, "away");

    const calculateMinutes = (initial: any[], side: "home" | "away", endMinute: number) => {
      const minutes: Record<string, number> = {};
      const onPitch = new Set(initial.map((p) => p.id));
      const startAt = new Map<string, number>();
      for (const id of onPitch) startAt.set(id, 0);

      const addInterval = (id: string, end: number) => {
        const started = startAt.get(id);
        if (started === undefined) return;
        minutes[id] = (minutes[id] ?? 0) + Math.max(0, end - started);
        startAt.delete(id);
      };

      for (const sub of substitutions.filter((x) => x.team === side)) {
        if (onPitch.has(sub.playerOutId)) {
          addInterval(sub.playerOutId, sub.minute);
          onPitch.delete(sub.playerOutId);
        }
        if (!onPitch.has(sub.playerInId)) {
          onPitch.add(sub.playerInId);
          startAt.set(sub.playerInId, sub.minute);
        }
      }

      for (const card of result.cards ?? []) {
        if (card.team !== side || !isExpulsionCard(card)) continue;
        if (onPitch.has(card.playerId)) {
          addInterval(card.playerId, Number(card.minute) || 0);
          onPitch.delete(card.playerId);
        }
      }

      for (const injury of result.injuries ?? []) {
        if (injury.team !== side || injury.minute === undefined || injury.forcedSub) continue;
        if (onPitch.has(injury.playerId)) {
          addInterval(injury.playerId, Number(injury.minute) || 0);
          onPitch.delete(injury.playerId);
        }
      }

      for (const id of onPitch) addInterval(id, endMinute);

      const allParticipants = side === "home" ? homeParticipants : awayParticipants;
      for (const p of allParticipants) {
        minutes[p.id] = Math.max(0, Math.min(120, Math.round(minutes[p.id] ?? 0)));
      }

      // A late substitution still counts as an appearance even if the engine's
      // minute arithmetic gives it 0. Give it the minimum visible match minute.
      for (const sub of substitutions.filter((x) => x.team === side)) {
        if (minutes[sub.playerInId] === 0) minutes[sub.playerInId] = 1;
      }

      return minutes;
    };

    const endMinute = result.extraTime ? 120 : 90;
    const minutesPlayed = {
      ...calculateMinutes(homeInitial, "home", endMinute),
      ...calculateMinutes(awayInitial, "away", endMinute),
    };

    const events = (result.events ?? []).map((e: any) => ({
      team: e.team,
      scorerId: e.scorerId,
      assistId: e.assistId,
      ownGoal: e.type === "own_goal",
    }));
    const cards = (result.cards ?? []).map((c: any) => ({
      team: c.team,
      playerId: c.playerId,
      cardType: c.cardType,
      minute: Number(c.minute) || 0,
    }));
    const homeSaves = (result.highlights ?? []).filter(
      (h: any) => h.team === "home" && h.type === "save",
    ).length;
    const awaySaves = (result.highlights ?? []).filter(
      (h: any) => h.team === "away" && h.type === "save",
    ).length;
    const totalHomeGoals = (result.homeGoals ?? 0) + (result.extraTime?.homeGoals ?? 0);
    const totalAwayGoals = (result.awayGoals ?? 0) + (result.extraTime?.awayGoals ?? 0);

    const { ratings, mvp } = computePlayerRatings({
      homeXI: homeParticipants,
      awayXI: awayParticipants,
      homeGoals: totalHomeGoals,
      awayGoals: totalAwayGoals,
      goals: events,
      cards,
      minutesPlayed,
      homeSaves,
      awaySaves,
    });

    return {
      ratings,
      mvp,
      homeStartingXI: homeInitial,
      awayStartingXI: awayInitial,
      homeParticipants,
      awayParticipants,
      homeFinalXI,
      awayFinalXI,
      minutesPlayed,
    };
  }

  function recordFinalUserPerformance(result: any) {
    if (finalPerformanceRecordedRef.current) return null;
    const fx = fixtureRef.current;
    if (!fx) return null;
    // Marcador persistido, no solo el ref: apariciones/notas/porterías a
    // cero/MVP se registran una sola vez aunque se refresque y se reentre.
    const persistedSave = loadSave();
    const persistedFixture = persistedSave ? findFixtureAnywhere(persistedSave, fx.id) : null;
    if ((persistedFixture?.result as any)?.liveStatsCommitted === true) {
      finalPerformanceRecordedRef.current = true;
      return null;
    }
    const statsCompetition = liveStatsCompetition(fx);

    const performance = buildActualLivePerformance(result);
    if (!performance) return null;

    const store = usePlayersStore.getState();
    const participants = [...performance.homeParticipants, ...performance.awayParticipants];

    withPlayerStatsBatch(() => {
      // Every player who actually appeared gets one appearance, regardless of
      // whether he started or entered from the bench. Do this for BOTH teams.
      for (const p of participants) {
        store.recordAppearance(p.id, statsCompetition, performance.minutesPlayed[p.id] ?? 1);
      }

      // Persist match ratings for every player who actually appeared, including
      // starters who were later substituted and substitutes who entered.
      for (const pr of performance.ratings) {
        store.recordMatchRating(pr.playerId, pr.rating);
      }

      const finalHomeGoals = (result.homeGoals ?? 0) + (result.extraTime?.homeGoals ?? 0);
      const finalAwayGoals = (result.awayGoals ?? 0) + (result.extraTime?.awayGoals ?? 0);

      // Preserve the existing clean-sheet behaviour, but evaluate the goalkeeper
      // who was actually on the pitch at full time for each side.
      if (finalAwayGoals === 0) {
        const gk = performance.homeFinalXI.find((p: any) => p.positions?.includes("GK"));
        if (gk && performance.minutesPlayed[gk.id] > 0) {
          store.recordCleanSheet(gk.id, statsCompetition);
        }
        for (const defender of performance.homeParticipants.filter(
          (p: any) =>
            (p.positions?.[0] === "MCD" || p.positions?.some((pos: string) => ["DFC", "LD", "LI"].includes(pos))) &&
            performance.minutesPlayed[p.id] > 0,
        )) {
          store.recordDefensiveCleanSheet(defender.id);
        }
      }
      if (finalHomeGoals === 0) {
        const gk = performance.awayFinalXI.find((p: any) => p.positions?.includes("GK"));
        if (gk && performance.minutesPlayed[gk.id] > 0) {
          store.recordCleanSheet(gk.id, statsCompetition);
        }
        for (const defender of performance.awayParticipants.filter(
          (p: any) =>
            (p.positions?.[0] === "MCD" || p.positions?.some((pos: string) => ["DFC", "LD", "LI"].includes(pos))) &&
            performance.minutesPlayed[p.id] > 0,
        )) {
          store.recordDefensiveCleanSheet(defender.id);
        }
      }

      if (performance.mvp) {
        store.recordMotm(performance.mvp.playerId, statsCompetition);
      }
    });

    // Match energy is physical state, independent from form. Persist the
    // exact final stamina for the manager's XI and reconstruct the opponent's
    // energy from the substitutions that actually happened in the chronicle.
    // This avoids using the engine's pre-planned substitution list when the AI
    // changed its plan during the live match. Unused bench/reserve players are
    // reset to 100 by setTeamMatchEnergy.
    const myTeamId = myTeamIdRef.current || save?.myTeamId;
    const opponentTeamId = myTeamId && fx.homeId === myTeamId ? fx.awayId : fx.homeId;

    if (myTeamId) {
      store.setTeamMatchEnergy(myTeamId, { ...staminaRef.current }, fx.date);
    }

    if (opponentTeamId) {
      const opponentSide: "home" | "away" = fx.homeId === opponentTeamId ? "home" : "away";
      const opponentInitial =
        opponentSide === "home" ? performance.homeParticipants : performance.awayParticipants;
      const opponentSubstitutions = [
        ...(oppSubsDoneRef.current || [])
          .filter((sub: any) => sub.team === opponentSide)
          .map((sub: any) => ({
            minute: Number(sub.minute) || 0,
            playerOutId: sub.outId ?? sub.playerOutId,
            playerInId: sub.inId ?? sub.playerInId,
          })),
      ].sort((a, b) => a.minute - b.minute);
      const opponentScoreDiff =
        opponentSide === "home"
          ? homeScoreRef.current - awayScoreRef.current
          : awayScoreRef.current - homeScoreRef.current;
      const opponentStartingXI = opponentInitial.slice(0, 11) as any[];
      const opponentTactics = resolveMatchTactics(
        loadTactics(opponentTeamId),
        opponentStartingXI,
        opponentTeamId,
        { minute: 90, scoreDiff: opponentScoreDiff },
      );
      const opponentPressure = opponentTactics.pressure || "medium";
      const opponentStaminaMultiplier = tacticsModifiers(opponentTactics, opponentStartingXI, {
        minute: 90,
        scoreDiff: opponentScoreDiff,
      }).stamina;

      const opponentEnergy: Record<string, number> = {};
      for (const player of opponentInitial) {
        const mins = Number(performance.minutesPlayed[player.id] ?? 0);
        if (mins <= 0) {
          opponentEnergy[player.id] = STAMINA_START;
          continue;
        }
        // The opponent is CPU-controlled: every player starts this match
        // fully fresh, regardless of the energy stored on the player object.
        // CPU fatigue is only an in-match effect and is never carried into
        // their next fixture.
        const startEnergy = STAMINA_START;
        const drain = drainPerMinute(
          player.positions?.[0] ?? "MC",
          opponentPressure as "low" | "medium" | "high",
          opponentStaminaMultiplier,
        );
        opponentEnergy[player.id] =
          Math.round(Math.max(0, Math.min(100, startEnergy - mins * drain)) * 10) / 10;
      }

      store.setTeamMatchEnergy(opponentTeamId, opponentEnergy, fx.date);
    }

    finalPerformanceRecordedRef.current = true;
    return performance;
  }

  function finalizePlayedChronicle() {
    const fx = fixtureRef.current;
    if (!fx?.result) return;
    const comp = fx.competition;
    const statsCompetition = liveStatsCompetition(fx);
    const store = usePlayersStore.getState();

    // Idempotencia persistida (29-12-2026): el guardián ya no es solo un
    // ref en memoria, que un refresco reiniciaba. Si la partida ya marca
    // este partido como registrado, no se suma nada otra vez.
    const persistedSave = loadSave();
    const persistedFixture = persistedSave ? findFixtureAnywhere(persistedSave, fx.id) : null;
    if ((persistedFixture?.result as any)?.liveStatsCommitted === true) {
      playerScoringStatsRecordedRef.current = true;
      finalPerformanceRecordedRef.current = true;
      fixtureRef.current = persistedFixture;
      return;
    }

    // The live match is provisional until it ends, so its goals/assists must
    // be committed exactly once from the final chronicle. Previously we only
    // reconciled changed scorers against an imaginary provisional stat, which
    // meant unchanged scorers were never credited at all.
    const strip = (o: any) => {
      const { _origScorerId, _origAssistId, ...rest } = o;
      return rest;
    };
    if (!playerScoringStatsRecordedRef.current) {
      const scoringEvents = [
        ...playedEventsRef.current.map(strip),
        ...extraTimeEventsRef.current,
      ].filter(
        (ev: any) =>
          ev && ["goal", "penalty_goal", "free_kick_goal"].includes(ev.type) && ev.scorerId,
      );

      // Goal/assist mutations can touch the persisted player store several
      // times per match. Batch them so a 4-5 goal game still produces one
      // reactive/persisted stats update instead of a cascade of writes.
      withPlayerStatsBatch(() => {
        for (const ev of scoringEvents) {
          store.recordGoal(ev.scorerId, statsCompetition);
          if (ev.assistId) store.recordAssist(ev.assistId, statsCompetition);
        }
      });

      playerScoringStatsRecordedRef.current = true;
    }

    const events =
      playedEventsRef.current.length > 0
        ? playedEventsRef.current.map(strip).sort((a: any, b: any) => a.minute - b.minute)
        : fx.result.events;
    const cards =
      playedCardsRef.current.length > 0
        ? playedCardsRef.current.slice().sort((a: any, b: any) => a.minute - b.minute)
        : fx.result.cards;
    const mySide = mySideOf(fx);
    const highlights =
      playedHighlightsRef.current.length > 0
        ? playedHighlightsRef.current
            .filter((h: any) => !(h.type === "forced_sub" && h.team === mySide))
            .slice()
            .sort((a: any, b: any) => a.minute - b.minute)
        : (fx.result.highlights || []).filter(
            (h: any) => !(h.type === "forced_sub" && h.team === mySide),
          );
    const substitutions = buildPlayedSubstitutions();

    // The live chronicle is the source of truth for the final regular-time
    // score. The fixture can still contain the pre-simulated score from before
    // entering the live match (for example 1-0 at half-time), so spreading
    // fx.result here would resurrect that old score and ignore goals that were
    // actually played during the fast-forward.
    // The live score refs are the only authoritative score once the match has
    // started. Rebuilding the score from the pre-simulated events can resurrect
    // a discarded goal or miss an interactive penalty/VAR decision.
    const liveHomeGoals = Number(homeScoreRef.current || 0);
    const liveAwayGoals = Number(awayScoreRef.current || 0);

    homeScoreRef.current = liveHomeGoals;
    awayScoreRef.current = liveAwayGoals;
    setHomeScore(liveHomeGoals);
    setAwayScore(liveAwayGoals);

    const nextResult = {
      ...fx.result,
      // Goles/asistencias/rendimiento de la crónica ya registrados: el
      // marcador viaja en el resultado guardado y frena cualquier rejuego.
      liveStatsCommitted: true,
      homeGoals: liveHomeGoals,
      awayGoals: liveAwayGoals,
      events,
      cards,
      highlights,
      substitutions,
      // Persist the announced added-time durations so the final momentum chart
      // keeps its true endpoint after the live stoppage clock is cleared.
      stoppageTime: { ...stoppageTimesRef.current },
      // Resolved match moments are part of the official result. Keeping them
      // here lets Jornadas/Europa/Champions reproduce the exact live chronicle.
      keyMoments: keyMomentsRef.current.slice(-200),
      // Persist the exact momentum curve shown during the match so the same
      // dominance chart can be replayed in the post-match screen and history.
      momentumHistory: momentumHistoryRef.current.map((point) => ({
        minute: Number(point.minute) || 0,
        value: Math.max(0, Math.min(100, Number(point.value) || 50)),
      })),
      momentumUserSide: mySide,
      momentumFinalMinute: Math.max(
        90 + Math.max(0, Number(stoppageTimesRef.current?.secondHalf) || 0),
        Number(minuteRef.current) || 90,
        isExtraTimeRef.current || extraTimeEventsRef.current.length > 0
          ? 120 + Math.max(0, Number(stoppageTimesRef.current?.extraSecondHalf) || 0)
          : 0,
      ),
    };
    fixtureRef.current = { ...fx, result: nextResult } as any;
    allEventsRef.current = events;
    allCardsRef.current = cards;
    allHighlightsRef.current = highlights;

    // Goal/assist statistics are committed above for both teams before the
    // user-only performance pass. This keeps the final scorer table in sync
    // with the official live chronicle.
    const performance = recordFinalUserPerformance(nextResult);
    const finalResult = performance
      ? {
          ...nextResult,
          ratings: performance.ratings,
          mvp: performance.mvp,
          // `homeLineup` / `awayLineup` are the STARTING XI. Keep them stable
          // for the post-match lineup screen even when a starter was subbed
          // off. The final XI is persisted separately for consumers that need
          // the players on the pitch at the end.
          homeLineup: performance.homeStartingXI,
          awayLineup: performance.awayStartingXI,
          homeStartingLineup: performance.homeStartingXI,
          awayStartingLineup: performance.awayStartingXI,
          homeFinalLineup: performance.homeFinalXI,
          awayFinalLineup: performance.awayFinalXI,
          energyAtEnd: {
            ...(nextResult.energyAtEnd || {}),
            ...staminaRef.current,
          },
        }
      : nextResult;

    fixtureRef.current = { ...fx, result: finalResult } as any;
    commitLiveInjuriesToPlayersStore(fx, finalResult);
    persistResultToSave(fx.id, finalResult);
  }

  // ------------------------------------------------- rival (CPU) substitutions

  /** Plan 2-3 substitutions for the CPU side, spread across the second half. */
  function planOpponentSubs() {
    const xi = oppXIRef.current;
    const bench = oppBenchRef.current;
    if (xi.length === 0 || bench.length === 0) {
      oppPlanRef.current = [];
      return;
    }
    const count = Math.min(2 + Math.floor(Math.random() * 2), bench.length, xi.length - 1);
    const outPool = xi.filter((p: any) => p.position !== "GK" && p.position !== "POR");
    const plan: { minute: number; outId: string; inId: string }[] = [];
    const usedOut = new Set<string>();
    const usedIn = new Set<string>();
    const baseMinutes = [58, 68, 79];
    for (let i = 0; i < count; i++) {
      const out = outPool.find((p: any) => !usedOut.has(p.id));
      const inn = bench.find((p: any) => !usedIn.has(p.id));
      if (!out || !inn) break;
      usedOut.add(out.id);
      usedIn.add(inn.id);
      plan.push({
        minute: baseMinutes[i] + Math.floor(Math.random() * 5),
        outId: out.id,
        inId: inn.id,
      });
    }
    oppPlanRef.current = plan;
  }

  function applyOpponentForcedInjurySubsAt(m: number) {
    const fx = fixtureRef.current;
    if (!fx?.result) return;
    const myId = myTeamIdRef.current || save?.myTeamId;
    const oppSide = fx.homeId === myId ? "away" : "home";
    const alreadyDone = new Set(
      oppSubsDoneRef.current.map(
        (sub: any) => `${sub.minute}|${sub.outId ?? sub.playerOutId}|${sub.inId ?? sub.playerInId}`,
      ),
    );
    // An opponent's injury always removes that player from the pitch. If the
    // precomputed result has a legal replacement, use it; otherwise leave a
    // real empty slot instead of letting the injured player keep playing.
    const injuries = (fx.result.injuries || []).filter(
      (injury: any) => injury?.team === oppSide && Number(injury?.minute ?? -1) === m,
    );
    if (injuries.length === 0) return;

    const xi = [...oppXIRef.current];
    let bench = [...oppBenchRef.current];
    const made: any[] = [];

    for (const injury of injuries) {
      const outIndex = xi.findIndex((player: any) => player?.id === injury.playerId);
      if (outIndex < 0) continue;
      const outgoing = xi[outIndex];
      const outgoingIsKeeper = isGkPlayer(outgoing);
      const replacementId = injury?.replacementId ? String(injury.replacementId) : "";
      const key = `${m}|${injury.playerId}|${replacementId}`;
      if (alreadyDone.has(key)) continue;

      // La simulación precomputada no siempre añade `forcedSub` o `replacementId`
      // para lesiones rivales. Seleccionamos igualmente a un suplente real del
      // banquillo; si cae el portero y no queda otro POR, un jugador de campo
      // ocupa la portería de emergencia para que nunca quede vacía.
      const currentPitchIds = new Set(xi.filter(Boolean).map((player: any) => String(player.id)));
      const eligibleBench = bench.filter(
        (player: any) =>
          player &&
          String(player.id) !== String(injury.playerId) &&
          !currentPitchIds.has(String(player.id)),
      );
      const keeperCandidates = eligibleBench.filter((player: any) => isGkPlayer(player));
      const fieldCandidates = eligibleBench.filter((player: any) => !isGkPlayer(player));
      const outgoingPosition = String(outgoing?.position ?? "").toUpperCase();
      const groupForPosition = (position: string) => {
        if (["GK", "POR", "GOALKEEPER", "PORTERO"].includes(position)) return "GK";
        if (/^(CB|LCB|RCB|LB|RB|LWB|RWB|DEF|LI|LD|DFC|CAI|CAD)/.test(position)) return "DEF";
        if (/^(CDM|DM|MCD|CM|MC|CAM|AM|MCO|LM|RM|MI|MD|MID)/.test(position)) return "MID";
        if (/^(ST|CF|FW|LW|RW|EI|ED|DEL)/.test(position)) return "FWD";
        return "OTHER";
      };
      const outgoingGroup = groupForPosition(outgoingPosition);
      const rankCandidates = (pool: any[]) =>
        pool.slice().sort((a: any, b: any) => {
          const samePosition = (player: any) => {
            const positions = [
              player?.position,
              ...(Array.isArray(player?.positions) ? player.positions : []),
            ]
              .filter(Boolean)
              .map((value: any) => String(value).toUpperCase());
            if (positions.includes(outgoingPosition)) return 0;
            if (positions.some((value: string) => groupForPosition(value) === outgoingGroup))
              return 1;
            return 2;
          };
          return (
            samePosition(a) - samePosition(b) ||
            Number(b.rating ?? b.OVR ?? 0) - Number(a.rating ?? a.OVR ?? 0)
          );
        });
      let incoming = replacementId
        ? eligibleBench.find(
            (player: any) =>
              String(player.id) === replacementId &&
              (outgoingIsKeeper ? isGkPlayer(player) : !isGkPlayer(player)),
          )
        : undefined;
      if (!incoming) {
        const preferredPool = outgoingIsKeeper ? keeperCandidates : fieldCandidates;
        incoming = rankCandidates(preferredPool)[0];
      }
      let emergencyKeeper = false;
      if (!incoming && outgoingIsKeeper && fieldCandidates.length > 0) {
        incoming = rankCandidates(fieldCandidates)[0];
        emergencyKeeper = true;
      }

      if (!incoming) {
        // Sin sustituto legal, el lesionado abandona el campo y el equipo juega
        // en inferioridad; nunca mantenemos al futbolista lesionado en el XI.
        xi[outIndex] = null;
        oppPlanRef.current = oppPlanRef.current.filter((plan) => plan.outId !== injury.playerId);
        continue;
      }

      if (emergencyKeeper) {
        incoming = {
          ...incoming,
          position: "GK",
          positions: ["GK"],
          originalPosition: incoming.position,
          emergencyGoalkeeper: true,
        };
      }
      xi[outIndex] = incoming;
      bench = bench.filter((player: any) => String(player?.id) !== String(incoming.id));
      oppPlanRef.current = oppPlanRef.current.filter(
        (plan) =>
          !(plan.minute > m && (plan.inId === incoming.id || plan.outId === injury.playerId)),
      );
      made.push({
        minute: m,
        team: oppSide,
        inName: incoming.name,
        outName: outgoing?.name ?? injury.playerName,
        playerInId: incoming.id,
        playerOutId: outgoing?.id ?? injury.playerId,
        forcedInjury: true,
        emergencyGoalkeeper: emergencyKeeper,
      });
    }

    // Persist XI changes even when no replacement was available and the lineup
    // therefore has no substitution row to add to the chronicle.
    oppXIRef.current = xi;
    oppBenchRef.current = bench;
    if (made.length === 0) return;
    oppSubsDoneRef.current = [...oppSubsDoneRef.current, ...made];
    setSubFeed((prev) => [...made.slice().reverse(), ...prev]);
  }

  function applyOpponentSubsAt(m: number) {
    const alreadyDone = new Set(
      oppSubsDoneRef.current.map(
        (s: any) => `${s.minute}|${s.outId ?? s.playerOutId}|${s.inId ?? s.playerInId}`,
      ),
    );
    const fx = fixtureRef.current;
    if (!fx) return;
    const myId = myTeamIdRef.current || save?.myTeamId;
    const oppSide = fx.homeId === myId ? "away" : "home";
    const redIds = new Set(
      (fx.result?.cards || [])
        .filter((c: any) => c.team === oppSide && isExpulsionCard(c) && Number(c.minute ?? 0) <= m)
        .map((c: any) => c.playerId),
    );
    const due = oppPlanRef.current.filter(
      (s) =>
        s.minute === m &&
        !alreadyDone.has(`${s.minute}|${s.outId}|${s.inId}`) &&
        !redIds.has(s.outId),
    );
    if (due.length === 0) return;
    const xi = [...oppXIRef.current];
    const made: any[] = [];
    for (const s of due) {
      // Be resilient: if the planned player is not on the pitch (or the planned
      // substitute is not on the bench any more) use a valid one instead, so the
      // rival always makes his changes.
      let idx = xi.findIndex((p: any) => p?.id === s.outId);
      if (idx === -1) {
        idx = xi.findIndex((p: any) => p && !isGkPlayer(p));
      }
      const inn =
        oppBenchRef.current.find((p: any) => p.id === s.inId) ??
        oppBenchRef.current.find((p: any) => !isGkPlayer(p)) ??
        oppBenchRef.current[0];
      if (idx === -1 || !inn) continue;
      const out = xi[idx];
      if (!out) continue;
      xi[idx] = inn;
      oppBenchRef.current = oppBenchRef.current.filter((p: any) => p.id !== inn.id);
      made.push({
        minute: m,
        team: oppSide,
        inName: inn.name,
        outName: out.name,
        playerInId: inn.id,
        playerOutId: out.id,
        reason: (s as any).reason,
      });
    }
    if (made.length === 0) return;
    oppXIRef.current = xi;
    oppSubsDoneRef.current = [...oppSubsDoneRef.current, ...made];
    setSubFeed((prev) => [...made.slice().reverse(), ...prev]);
  }

  function goEditLineupLive() {
    if (!pausedRef.current) pauseMatch("manual");
    else persistLive();
    navigate({
      to: "/lineup",
      state: {
        fromMatch: true,
        liveMatch: true,
        matchType,
        cupRound,
        fixtureId: fixtureRef.current?.id,
      } as any,
    });
  }

  function pushCommentary(entry: CommentaryEntry) {
    const contextualEntry = withCurrentMatchClockContext(entry) as CommentaryEntry;
    const next = [contextualEntry, ...commentaryEntriesRef.current].slice(0, 12);
    commentaryEntriesRef.current = next;
    setCommentaryEntries(next);
  }

  function applyCoachOption(option: any, decision: any) {
    const effects = option?.effects ?? {};
    const current = { ...managerEffectsRef.current };
    for (const key of [
      "attack",
      "defense",
      "staminaMultiplier",
      "counter",
      "width",
      "central",
    ] as const) {
      if (Number.isFinite(Number(effects[key])))
        current[key] = Number(current[key] ?? 1) * Number(effects[key]);
    }
    current.risk = Math.max(
      0,
      Math.min(100, Number(current.risk ?? 50) + Number(effects.risk ?? 0)),
    );
    current.momentumBias = Number(current.momentumBias ?? 0) + Number(effects.momentumBias ?? 0);
    managerEffectsRef.current = current;
    setManagerEffects(current);
    const immediate = Number(effects.immediateStamina ?? 0);
    if (immediate) {
      const next = { ...staminaRef.current };
      for (const id of myXIRef.current)
        next[id] = Math.max(0, Math.min(100, (next[id] ?? STAMINA_START) + immediate));
      staminaRef.current = next;
      setStamina(next);
    }
    applyDecisionToUpcomingFootball(effects);
    lastCoachDecisionRef.current = {
      id: decision.id,
      minute: minuteRef.current,
      kind: decision.kind,
    };
    pushCommentary({
      id: `coach-${decision.id}-${option.id}`,
      minute: minuteRef.current,
      tone: "normal",
      text: `Decisión del banquillo: ${option.label}. ${option.description}`,
    });
    toast.success(`Decisión aplicada: ${option.label}`);
    persistLive();
  }

  function chooseCoachDecision(optionId: string) {
    const decision = pendingCoachDecisionRef.current;
    if (!decision) return;
    const option = decision.options.find((candidate) => candidate.id === optionId);
    if (!option) return;

    // Clear the pending prompt before persisting/applying it, so a reload or
    // detour through Cambios cannot show the same decision twice.
    pendingCoachDecisionRef.current = null;
    setPendingCoachDecision(null);
    applyCoachOption(option, decision);
    if (pauseReasonRef.current === "coach" || pauseReason === "coach") {
      resumeMatch();
    }
  }


  function showLiveMoment(moment: LiveMoment, _duration = 2200, recordKeyMoment = true) {
    // Key moments are deliberate stops: the manager must acknowledge the scene
    // before the clock is allowed to advance again. Every notification that is
    // actually shown to the manager is also stored in the match chronicle.
    if (momentTimerRef.current !== null) {
      window.clearTimeout(momentTimerRef.current);
      momentTimerRef.current = null;
    }
    const contextualMoment = withCurrentMatchClockContext(moment) as LiveMoment;
    setLiveMoment(contextualMoment);
    if (recordKeyMoment) {
      recordChronicleMoment(contextualMoment);
    }
    pausedRef.current = true;
    pauseReasonRef.current = "moment";
    setIsPaused(true);
    setPauseReason("moment");
    if (clockTimeoutRef.current !== null) {
      window.clearTimeout(clockTimeoutRef.current);
      clockTimeoutRef.current = null;
    }
    persistLive();
  }

  function continueLiveMoment() {
    const scene = pendingSceneRef.current;

    if (scene?.kind === "penalty_intro") {
      const source = scene.source;
      pendingSceneRef.current = null;
      setLiveMoment(null);
      openInteractivePenaltyModal(source);
      return;
    }

    if (scene?.kind === "prelude") {
      const source = scene.source || {};
      setLiveMoment(null);
      resolveDangerScene(source);
      return;
    }

    if (scene?.kind === "card") {
      const remainingCards = Array.isArray(scene.source?.remainingCards)
        ? scene.source.remainingCards
        : [];
      const currentMinute = minuteRef.current;
      if (remainingCards.length > 0) {
        const [card, ...restCards] = remainingCards;
        pendingSceneRef.current = {
          kind: "card",
          moment: buildCardMoment(card),
          source: {
            remainingCards: restCards,
            nextHalftime: restCards.length === 0 && currentMinute === 45 && !isExtraTimeRef.current,
            extraTime: false,
          },
        };
        setLiveMoment(withCurrentMatchClockContext(pendingSceneRef.current.moment) as LiveMoment);
        return;
      }

      pendingSceneRef.current = null;
      setLiveMoment(null);
      const myRedCardAtMinute = playedCardsRef.current.some(
        (card: any) =>
          card.team === mySideOf(fixtureRef.current) &&
          Number(card.minute ?? -1) === currentMinute &&
          isExpulsionCard(card),
      );
      if (myRedCardAtMinute) {
        // La edición obligatoria del once también permite resolver un hueco por
        // lesión que haya coincidido con la tarjeta roja en el mismo minuto.
        if (deferredInjuryMinuteRef.current === currentMinute) {
          const hasOwnInjury = (fixtureRef.current?.result?.injuries ?? []).some(
            (injury: any) =>
              Number(injury.minute ?? 60) === currentMinute &&
              injury.team === mySideOf(fixtureRef.current) &&
              myXIRef.current.includes(String(injury.playerId)),
          );
          if (hasOwnInjury && processDeferredInjuriesAt(currentMinute)) return;
        }
        goEditLineupLive();
        return;
      }
      if (processDeferredInjuriesAt(currentMinute)) return;
      if (scene.source?.nextHalftime || (currentMinute === 45 && !isExtraTimeRef.current)) {
        runAddedTimeTicks("firstHalf");
        return;
      }
      if (currentMinute >= 90 && !isExtraTimeRef.current) {
        runAddedTimeTicks("secondHalf");
        return;
      }
      if (currentMinute === 105 && isExtraTimeRef.current && !etHalftimeDoneRef.current) {
        runAddedTimeTicks("extraFirstHalf");
        return;
      }
      if (currentMinute >= 120 && isExtraTimeRef.current) {
        runAddedTimeTicks("extraSecondHalf");
        return;
      }
      pausedRef.current = false;
      pauseReasonRef.current = null;
      setIsPaused(false);
      setPauseReason(null);
      persistLive();
      restartLiveClock();
      return;
    }

    if (scene?.kind === "resolution") {
      const currentMinute = minuteRef.current;
      const nextVar = scene.source?.nextVar;
      if (nextVar) {
        const liveVarHighlight = remapHighlightToPitch(nextVar);
        const varMoment = buildMomentFromHighlight({
          highlight: liveVarHighlight,
          homeName: home.name,
          awayName: away.name,
        });
        pendingSceneRef.current = {
          kind: "var",
          moment: {
            ...varMoment,
            id: `${varMoment.id}-review`,
            kicker: "📺 VAR",
            title: "GOL ANULADO",
            body:
              nextVar.detail ||
              `El VAR revisa la acción y anula el gol de ${scene.source?.resolvedGoal?.scorerName || "la jugada"}.`,
            emoji: "📺",
            hardPause: true,
            teamSide: nextVar.team,
            teamName: nextVar.team === "home" ? home.name : away.name,
          },
          source: {
            varHighlight: nextVar,
            goalEvent: scene.source?.resolvedGoal,
            cards: scene.source?.cards || [],
          },
        };
        setLiveMoment(withCurrentMatchClockContext(pendingSceneRef.current.moment) as LiveMoment);
        persistLive();
        return;
      }

      const resolvedCards = Array.isArray(scene.source?.cards) ? scene.source.cards : [];
      if (resolvedCards.length > 0) {
        const [card, ...restCards] = resolvedCards;
        pendingSceneRef.current = {
          kind: "card",
          moment: buildCardMoment(card),
          source: {
            remainingCards: restCards,
            nextHalftime: restCards.length === 0 && currentMinute === 45 && !isExtraTimeRef.current,
            extraTime: false,
          },
        };
        setLiveMoment(withCurrentMatchClockContext(pendingSceneRef.current.moment) as LiveMoment);
        return;
      }

      const remainingPostCards = Array.isArray(scene.source?.remainingCards)
        ? scene.source.remainingCards
        : [];
      if (remainingPostCards.length > 0) {
        const [card, ...restCards] = remainingPostCards;
        pendingSceneRef.current = {
          kind: "card",
          moment: buildCardMoment(card),
          source: {
            remainingCards: restCards,
            nextHalftime: restCards.length === 0 && currentMinute === 45 && !isExtraTimeRef.current,
            extraTime: false,
          },
        };
        setLiveMoment(withCurrentMatchClockContext(pendingSceneRef.current.moment) as LiveMoment);
        return;
      }

      pendingSceneRef.current = null;
      setLiveMoment(null);
      if (processDeferredInjuriesAt(currentMinute)) return;
      if (currentMinute === 45 && !isExtraTimeRef.current) {
        halftimePendingAfterMomentRef.current = false;
        runAddedTimeTicks("firstHalf");
        return;
      }
      if (currentMinute >= 90 && !isExtraTimeRef.current) {
        runAddedTimeTicks("secondHalf");
        return;
      }
      if (currentMinute === 105 && isExtraTimeRef.current && !etHalftimeDoneRef.current) {
        runAddedTimeTicks("extraFirstHalf");
        return;
      }
      if (currentMinute >= 120 && isExtraTimeRef.current) {
        runAddedTimeTicks("extraSecondHalf");
        return;
      }
      pausedRef.current = false;
      pauseReasonRef.current = null;
      setIsPaused(false);
      setPauseReason(null);
      persistLive();
      restartLiveClock();
      return;
    }

    if (scene?.kind === "var") {
      cancelGoalForVAR(scene.source);
      const varCards = Array.isArray(scene.source?.cards) ? scene.source.cards : [];
      pendingSceneRef.current = null;
      setLiveMoment(null);
      const currentMinute = minuteRef.current;
      if (varCards.length > 0) {
        const [card, ...restCards] = varCards;
        pendingSceneRef.current = {
          kind: "card",
          moment: buildCardMoment(card),
          source: {
            remainingCards: restCards,
            nextHalftime: restCards.length === 0 && currentMinute === 45 && !isExtraTimeRef.current,
            extraTime: false,
          },
        };
        setLiveMoment(withCurrentMatchClockContext(pendingSceneRef.current.moment) as LiveMoment);
        return;
      }
      if (processDeferredInjuriesAt(currentMinute)) return;
      if (currentMinute >= 90 && !isExtraTimeRef.current) {
        runAddedTimeTicks("secondHalf");
        return;
      }
      if (currentMinute === 45 && !isExtraTimeRef.current) {
        runAddedTimeTicks("firstHalf");
        return;
      }
      pausedRef.current = false;
      pauseReasonRef.current = null;
      setIsPaused(false);
      setPauseReason(null);
      persistLive();
      restartLiveClock();
      return;
    }

    if (!liveMoment) return;
    const currentMinute = minuteRef.current;
    const wasUserInjury =
      ["injury", "injury_substitution"].includes(liveMoment.type) &&
      liveMoment.teamSide === mySideOf(fixtureRef.current);
    const shouldOpenLineupForInjury =
      wasUserInjury && (liveMoment as any).forceLineupEdit !== false;
    const wasOpponentInjury =
      liveMoment.type === "injury" &&
      liveMoment.teamSide &&
      liveMoment.teamSide !== mySideOf(fixtureRef.current);
    const wasMyRedCard =
      liveMoment.type === "red_card" && liveMoment.teamSide === mySideOf(fixtureRef.current);
    const wasHalftime = liveMoment.type === "halftime";
    setLiveMoment(null);
    pendingSceneRef.current = null;
    if (momentTimerRef.current !== null) {
      window.clearTimeout(momentTimerRef.current);
      momentTimerRef.current = null;
    }

    if (shouldOpenLineupForInjury) {
      goEditLineupLive();
      return;
    }

    // After a red card, the player is already off the pitch, but the manager
    // decides which formation slot becomes the visible vacancy. Open the live
    // lineup editor instead of silently choosing the old slot.
    if (wasMyRedCard) {
      goEditLineupLive();
      return;
    }

    // For an opponent injury, execute the forced substitution only after the
    // injury notification has been acknowledged. The chronicle therefore reads
    // naturally: 29' injury, then 29' change.
    if (wasOpponentInjury && deferredOpponentSubMinutesRef.current.has(currentMinute)) {
      deferredOpponentSubMinutesRef.current.delete(currentMinute);
      // The injury itself is authoritative for an emergency replacement.
      // Do it before ordinary tactical changes so a minute-8 injury can never
      // leave the rival playing a man down or wait for a later planned change.
      applyOpponentForcedInjurySubsAt(currentMinute);
      applyOpponentSubsAt(currentMinute);
      const deferredForced = (allHighlightsRef.current || []).filter(
        (h: any) =>
          h.minute === currentMinute &&
          h.type === "forced_sub" &&
          h.team !== mySideOf(fixtureRef.current),
      );
      if (deferredForced.length > 0) {
        const nextHighlights = [...playedHighlightsRef.current, ...deferredForced];
        playedHighlightsRef.current = nextHighlights.filter(
          (item, index, arr) =>
            arr.findIndex(
              (x) =>
                x.minute === item.minute &&
                x.type === item.type &&
                x.team === item.team &&
                x.playerId === item.playerId,
            ) === index,
        );
        setHighlightFeed((prev) => [
          ...deferredForced,
          ...prev.filter(
            (item: any) =>
              !deferredForced.some(
                (d: any) =>
                  d.minute === item.minute &&
                  d.type === item.type &&
                  d.team === item.team &&
                  d.playerId === item.playerId,
              ),
          ),
        ]);
      }
      persistLive();
    }

    if (wasHalftime && currentMinute === 45 && !isExtraTimeRef.current) {
      halftimePendingAfterMomentRef.current = false;
      pauseReasonRef.current = "halftime";
      setPauseReason("halftime");
      setHalftimeOverlayDismissed(false);
      pausedRef.current = true;
      setIsPaused(true);
      halftimeDoneRef.current = true;
      persistLive();
      return;
    }

    if (wasHalftime && currentMinute === 105 && isExtraTimeRef.current) {
      halftimePendingAfterMomentRef.current = false;
      pauseReasonRef.current = "et_halftime";
      setPauseReason("et_halftime");
      setHalftimeOverlayDismissed(false);
      pausedRef.current = true;
      setIsPaused(true);
      etHalftimeDoneRef.current = true;
      persistLive();
      return;
    }

    if (currentMinute >= 90 && !isExtraTimeRef.current) {
      runAddedTimeTicks("secondHalf");
      return;
    }
    if (currentMinute === 45 && !isExtraTimeRef.current && !wasUserInjury && !wasOpponentInjury) {
      halftimePendingAfterMomentRef.current = false;
      runAddedTimeTicks("firstHalf");
      return;
    }
    if (currentMinute === 105 && isExtraTimeRef.current && !etHalftimeDoneRef.current) {
      runAddedTimeTicks("extraFirstHalf");
      return;
    }
    if (currentMinute >= 120 && isExtraTimeRef.current) {
      runAddedTimeTicks("extraSecondHalf");
      return;
    }

    pausedRef.current = false;
    pauseReasonRef.current = null;
    setIsPaused(false);
    setPauseReason(null);
    persistLive();
    restartLiveClock();
  }

  function registerMomentum(next: number, m: number) {
    momentumRef.current = next;
    setMomentum(next);
    const periodBase =
      stoppagePeriodRef.current === "firstHalf"
        ? 45
        : stoppagePeriodRef.current === "secondHalf"
          ? 90
          : stoppagePeriodRef.current === "extraFirstHalf"
            ? 105
            : stoppagePeriodRef.current === "extraSecondHalf"
              ? 120
              : null;
    const elapsedMinute =
      periodBase !== null && stoppageElapsedRef.current > 0
        ? periodBase + stoppageElapsedRef.current
        : m;
    const point = { minute: elapsedMinute, value: next };
    momentumHistoryRef.current = [...momentumHistoryRef.current, point].slice(-130);
  }

  function currentAvgStamina() {
    const values = myXIRef.current.map((id) => staminaRef.current[id] ?? STAMINA_START);
    return averageNumbers(values);
  }

  function liveManagerEffectsWithTactics(minuteValue = minuteRef.current): LiveManagerEffects {
    const xi = myXIRef.current.map((id) => playerById(id)).filter(Boolean) as any[];
    const diff =
      mySideOf(fixtureRef.current) === "home"
        ? homeScoreRef.current - awayScoreRef.current
        : awayScoreRef.current - homeScoreRef.current;
    const mods = tacticsModifiers(activeTacticsRef.current, xi, {
      minute: minuteValue,
      scoreDiff: diff,
      averageStamina: currentAvgStamina(),
    });
    return {
      ...managerEffectsRef.current,
      attack: managerEffectsRef.current.attack * mods.attack,
      defense: managerEffectsRef.current.defense * mods.defense,
      staminaMultiplier: managerEffectsRef.current.staminaMultiplier * mods.stamina,
      counter: managerEffectsRef.current.counter * (1 + mods.counterThreat * 0.18),
      risk: Math.max(
        0,
        Math.min(100, managerEffectsRef.current.risk + (mods.defensiveRisk - 1) * 24),
      ),
    };
  }

  function pushContextualNarrative(m: number, decisionApplied: string | null = null) {
    const fx = fixtureRef.current;
    if (!fx) return;
    const myId = myTeamIdRef.current || save?.myTeamId;
    const mySide: "home" | "away" = fx.homeId === myId ? "home" : "away";
    const userTeam = mySide === "home" ? teamById(fx.homeId) : teamById(fx.awayId);
    const opponentTeam = mySide === "home" ? teamById(fx.awayId) : teamById(fx.homeId);
    if (!userTeam || !opponentTeam) return;

    const recentEvents = playedEventsRef.current.filter((e) => e.minute >= m - 8 && e.minute <= m);
    const recentHighlights = playedHighlightsRef.current.filter(
      (h) => h.minute >= m - 8 && h.minute <= m,
    );
    const recentSubs = [
      ...subsRef.current.map((x: any) => ({ ...x, team: mySide })),
      ...(oppSubsDoneRef.current || []),
    ].filter((x: any) => x.minute >= m - 8 && x.minute <= m);

    const entry = buildNarrativeCommentary({
      minute: m,
      userTeamName: userTeam.name,
      opponentName: opponentTeam.name,
      momentum: momentumRef.current,
      homeScore: homeScoreRef.current,
      awayScore: awayScoreRef.current,
      userSide: mySide,
      recentEvents,
      recentHighlights,
      recentSubs,
      decisionApplied,
      recentNarratives: commentaryEntriesRef.current,
      tacticalSystem: activeTacticsRef.current.system,
    });
    // Generic tactical narration is not tied to a footballer. Do not attach a
    // random face merely because another event happened in the same time window.
    // Player faces are reserved for comments explicitly generated about that player.
    pushCommentary({
      ...entry,
      playerId: entry.playerId,
      playerName: entry.playerName,
      teamSide: entry.teamSide,
    });
  }

  function getCurrentPitchPlayers(team: "home" | "away") {
    const fx = fixtureRef.current;
    const myId = myTeamIdRef.current || save?.myTeamId;
    let players: any[];
    if (fx?.homeId === myId) {
      players =
        team === "home"
          ? myXIRef.current.map((id) => playerById(id)).filter(Boolean)
          : (oppXIRef.current || []).filter(Boolean);
    } else if (fx?.awayId === myId) {
      players =
        team === "away"
          ? myXIRef.current.map((id) => playerById(id)).filter(Boolean)
          : (oppXIRef.current || []).filter(Boolean);
    } else {
      // Defensive fallback for older saves without a consistent myTeamId.
      players =
        team === mySideOf(fx)
          ? myXIRef.current.map((id) => playerById(id)).filter(Boolean)
          : (oppXIRef.current || []).filter(Boolean);
    }

    // Older live snapshots may contain a stale player in the XI after an injury.
    // The injury report is match-specific; any injured player is ineligible for
    // an in-play penalty and the shootout, even if a legacy snapshot is stale.
    const injuredIds = new Set(
      (fx?.result?.injuries ?? [])
        .filter(
          (injury: any) =>
            injury.team === team &&
            injury.playerId &&
            Number(injury.minute ?? 60) <= Number(minuteRef.current ?? 0),
        )
        .map((injury: any) => String(injury.playerId)),
    );
    return players.filter((player: any) => player?.id && !injuredIds.has(String(player.id)));
  }

  function openInteractivePenaltyModal(source: any) {
    const fx = fixtureRef.current;
    if (!fx) return;
    const myId = myTeamIdRef.current || save?.myTeamId;
    const mySide: "home" | "away" = fx.homeId === myId ? "home" : "away";
    const attackingPlayers = (getCurrentPitchPlayers(source.team) as any[]).filter(Boolean);
    const kickingTeamId = source.team === "home" ? fx.homeId : fx.awayId;
    const tactics = source.team === mySide ? activeTacticsRef.current : loadTactics(kickingTeamId);
    const designatedId = tactics.penaltyTakerId;
    const eventTakerId = source.scorerId ?? source.playerId;
    const preferred = selectPenaltyTaker(attackingPlayers as any[], designatedId ?? eventTakerId);
    const defendingPlayers = getCurrentPitchPlayers(
      source.team === "home" ? "away" : "home",
    ) as any[];
    const keeper = defendingPlayers.find((p) => isGoalkeeperForDanger(p));
    const attacking = source.team === mySide;

    pendingPenaltySourceRef.current = source;
    if ((Number(source.minute) || minuteRef.current) === 45)
      halftimePendingAfterMomentRef.current = true;
    pendingPenaltyZoneRef.current = null;
    setPendingPenalty({
      ...withCurrentMatchClockContext({ minute: Number(source.minute) || minuteRef.current }),
      minute: Number(source.minute) || minuteRef.current,
      teamName:
        source.team === "home"
          ? (fx.homeTeam?.name ?? "Local")
          : (fx.awayTeam?.name ?? "Visitante"),
      attacking,
      takerId: preferred?.id,
      takerName: preferred?.name,
      keeperName: keeper?.name,
      keeperId: keeper?.id,
      teamLeagueName:
        source.team === "home"
          ? getLeagueName(fx.homeTeam?.league ?? home.league)
          : getLeagueName(fx.awayTeam?.league ?? away.league),
      takerRating: preferred?.penaltyRating ?? preferred?.penalties ?? preferred?.rating,
      keeperRating: keeper?.rating,
      baselineScored: source.type === "penalty_goal",
      detail: source.detail,
    });
    pausedRef.current = true;
    pauseReasonRef.current = "penalty";
    setIsPaused(true);
    setPauseReason("penalty");
    if (clockTimeoutRef.current !== null) {
      window.clearTimeout(clockTimeoutRef.current);
      clockTimeoutRef.current = null;
    }
  }

  function queueInteractivePenalty(source: any) {
    const fx = fixtureRef.current;
    if (!fx) return;
    const attacking = source.team === mySideOf(fx);
    const teamName = source.team === "home" ? home.name : away.name;
    const kickerName = source.scorerName || (attacking ? "El lanzador" : "El rival");
    const intro: any = {
      id: `penalty-intro-${source.minute}-${source.team}-${source.scorerId || "unknown"}`,
      type: "penalty_intro",
      minute: Number(source.minute) || minuteRef.current,
      kicker: "🚨 Penalti",
      title: "PENALTI",
      body: attacking
        ? `${kickerName} se prepara desde los once metros. Esta vez tú decides dónde colocarlo.`
        : `${teamName} se prepara para lanzar. Lee el momento y decide dónde quieres lanzarte.`,
      playerName: kickerName,
      playerId: source.scorerId || undefined,
      teamName,
      teamLeagueName:
        source.team === "home"
          ? getLeagueName(fx.homeTeam?.league ?? home.league)
          : getLeagueName(fx.awayTeam?.league ?? away.league),
      emoji: "🚨",
      detail: attacking
        ? "Cinco zonas. Un instante para decidir."
        : "Elige una de las cinco zonas e intenta adivinar al lanzador.",
      hardPause: true,
      teamSide: source.team,
    };
    pendingPenaltySourceRef.current = source;
    pendingSceneRef.current = { kind: "penalty_intro", moment: intro, source };
    if ((Number(source.minute) || minuteRef.current) === 45)
      halftimePendingAfterMomentRef.current = true;
    showLiveMoment(intro, 2200, false);
  }

  function weightedPenaltyZone(weights: Record<PenaltyZoneId, number>): PenaltyZoneId {
    const entries = Object.entries(weights) as [PenaltyZoneId, number][];
    const total = entries.reduce((sum, [, weight]) => sum + Math.max(0.01, weight), 0);
    let roll = Math.random() * total;
    for (const [id, weight] of entries) {
      roll -= Math.max(0.01, weight);
      if (roll <= 0) return id;
    }
    return entries[entries.length - 1]?.[0] ?? "center";
  }

  function penaltyZoneLabel(zone: PenaltyZoneId) {
    return {
      "top-left": "arriba izquierda",
      "top-right": "arriba derecha",
      center: "centro",
      "bottom-left": "abajo izquierda",
      "bottom-right": "abajo derecha",
    }[zone];
  }

  function resolveInteractivePenalty(zoneId: PenaltyZoneId) {
    const pending = pendingPenalty;
    const source = pendingPenaltySourceRef.current;
    const fx = fixtureRef.current;
    if (!pending || !source || !fx || pending.resolution) return;

    const attackingSide = source.team as "home" | "away";
    const attackingPlayers = getCurrentPitchPlayers(attackingSide) as any[];
    const selected =
      attackingPlayers.find((p) => p.id === pending.takerId) ??
      attackingPlayers
        .filter((p) => p && !isGoalkeeperForDanger(p))
        .slice()
        .sort((a, b) => {
          const score = (p: any) => {
            const s = getPlayerShootingStats(p?.id, p?.attributes);
            const penalties = Number(p?.penaltyRating ?? p?.penalties ?? s.penalties ?? 0);
            return (
              penalties * 0.45 +
              s.finishing * 0.22 +
              s.shooting * 0.13 +
              s.composure * 0.1 +
              s.shotPower * 0.05 +
              s.volleys * 0.03 +
              s.longShots * 0.02
            );
          };
          return score(b) - score(a) || Number(b.rating ?? 0) - Number(a.rating ?? 0);
        })[0];
    const defendingPlayers = getCurrentPitchPlayers(
      attackingSide === "home" ? "away" : "home",
    ) as any[];
    const keeper = defendingPlayers.find((p) => isGoalkeeperForDanger(p));

    const takerRating = Number(
      selected?.penaltyRating ?? selected?.penalties ?? selected?.rating ?? 74,
    );
    const keeperRating = Number(keeper?.rating ?? 72);
    const baselineBias = pending.baselineScored ? 0.02 : -0.015;
    const zoneDifficulty: Record<PenaltyZoneId, number> = {
      "top-left": 0.09,
      "top-right": 0.09,
      center: -0.11,
      "bottom-left": 0.08,
      "bottom-right": 0.08,
    };

    const keeperWeights: Record<PenaltyZoneId, number> = {
      "top-left": 1.08,
      "top-right": 1.08,
      center: 0.9,
      "bottom-left": 1.2,
      "bottom-right": 1.2,
    };
    const strikerWeights: Record<PenaltyZoneId, number> = {
      "top-left": 1.15,
      "top-right": 1.15,
      center: 0.68,
      "bottom-left": 1.08,
      "bottom-right": 1.08,
    };

    let scored = false;
    let actualTargetZone: PenaltyZoneId;
    if (pending.attacking) {
      // The selected cell is the actual shot location. The keeper independently
      // chooses a dive cell. If both are the same physical zone, the keeper
      // always gets there: a shot cannot be a goal when the goalkeeper correctly
      // dives to that exact cell.
      actualTargetZone = weightedPenaltyZone(keeperWeights);
      const keeperGuessed = actualTargetZone === zoneId;
      const accuracy = (takerRating - 70) * 0.0055 + baselineBias;
      const keeperFactor = (keeperRating - 75) * 0.0028;
      if (keeperGuessed) {
        scored = false;
      } else {
        const chance = Math.max(
          0.62,
          Math.min(0.985, 0.86 + accuracy + zoneDifficulty[zoneId] - keeperFactor),
        );
        scored = Math.random() < chance;
      }
    } else {
      // The CPU striker secretly chooses a physical target zone. The manager
      // controls only the goalkeeper's dive. Matching the exact zone always
      // produces a save; a different zone normally produces a goal, with
      // goalkeeper/taker quality adding only a small secondary swing.
      actualTargetZone = weightedPenaltyZone(strikerWeights);
      const guessed = actualTargetZone === zoneId;
      // En los penaltis que lanza la CPU, la decisión del portero del usuario
      // tiene que ser determinante: solo hay parada si ambas direcciones
      // coinciden. Si el portero se lanza a otra zona, no puede aparecer una
      // parada "por suerte" porque eso contradice la decisión visual tomada.
      if (guessed) {
        scored = false;
      } else {
        scored = true;
      }
    }

    pendingPenaltyZoneRef.current = zoneId;
    const playerName = selected?.name ?? pending.takerName ?? source.scorerName ?? "Lanzador";
    const finalEvent: any = {
      minute: Number(source.minute) || minuteRef.current,
      team: attackingSide,
      type: "penalty_goal",
      scorerId: selected?.id ?? source.scorerId,
      scorerName: playerName,
      detail: source.detail || "Penalti",
    };

    const correctedResult: any = { ...fx.result };
    let correctedEvents = [...(correctedResult.events || [])];
    let correctedHighlights = [...(correctedResult.highlights || [])];
    correctedEvents = correctedEvents.filter((e: any) => e !== source);
    correctedHighlights = correctedHighlights.filter((h: any) => h !== source);

    if (scored) {
      playedEventsRef.current = [...playedEventsRef.current, finalEvent];
      setFeed((prev) => [finalEvent, ...prev]);
      correctedEvents.push(finalEvent);
      if (attackingSide === "home") {
        homeScoreRef.current += 1;
        setHomeScore(homeScoreRef.current);
      } else {
        awayScoreRef.current += 1;
        setAwayScore(awayScoreRef.current);
      }
    } else {
      const missHighlight: any = {
        minute: Number(source.minute) || minuteRef.current,
        team: attackingSide,
        type: "penalty_missed",
        playerId: selected?.id ?? source.scorerId,
        playerName,
        detail: pending.attacking
          ? `El portero se lanza a ${penaltyZoneLabel(actualTargetZone)} y evita el gol.`
          : `${playerName} tira a ${penaltyZoneLabel(actualTargetZone)} y el portero lo detiene.`,
      };
      playedHighlightsRef.current = [...playedHighlightsRef.current, missHighlight];
      setHighlightFeed((prev) => [missHighlight, ...prev]);
      correctedHighlights.push(missHighlight);
    }

    correctedResult.events = correctedEvents.sort((a: any, b: any) => a.minute - b.minute);
    correctedResult.highlights = correctedHighlights.sort((a: any, b: any) => a.minute - b.minute);
    correctedResult.homeGoals = homeScoreRef.current;
    correctedResult.awayGoals = awayScoreRef.current;
    fixtureRef.current = { ...fx, result: correctedResult } as any;
    allEventsRef.current = correctedResult.events;
    allHighlightsRef.current = correctedResult.highlights;

    const success = pending.attacking ? scored : !scored;
    applyLiveMomentumForResolvedAction(
      Number(source.minute) || minuteRef.current,
      scored ? [finalEvent] : [],
      [],
      scored
        ? []
        : [
            {
              minute: Number(source.minute) || minuteRef.current,
              team: attackingSide,
              type: "penalty_missed",
              playerId: selected?.id ?? source.scorerId,
              playerName: playerName,
              detail: pending.attacking
                ? `El portero evita el lanzamiento en ${penaltyZoneLabel(actualTargetZone)}.`
                : `${playerName} lanza a ${penaltyZoneLabel(actualTargetZone)} y el portero detiene el penalti.`,
            },
          ],
    );
    const resolution = {
      success,
      selectedZone: zoneId,
      actualTargetZone,
      label: pending.attacking
        ? scored
          ? "¡GOOOL!"
          : "¡PARADA DEL PORTERO!"
        : !scored
          ? "¡PENALTI PARADO!"
          : "¡GOL! NO LO HAS PARADO",
      detail: pending.attacking
        ? `Jugador tiró: ${penaltyZoneLabel(zoneId)} · Portero se lanzó: ${penaltyZoneLabel(actualTargetZone)}.`
        : `Jugador tiró: ${penaltyZoneLabel(actualTargetZone)} · Portero se lanzó: ${penaltyZoneLabel(zoneId)}.`,
    } satisfies PendingPenalty["resolution"];

    recordChronicleMoment({
      id: `penalty-resolution-${source.minute}-${attackingSide}-${selected?.id ?? source.scorerId ?? "unknown"}-${zoneId}-${actualTargetZone}-${scored}`,
      type: scored ? "penalty_goal" : "penalty_save",
      minute: Number(source.minute) || minuteRef.current,
      kicker: "🥅 Penalti",
      title: resolution.label,
      body: `${playerName} · ${pending.attacking ? "Lanzamiento" : "Parada desde la portería"}. ${resolution.detail}`,
      detail: resolution.detail,
      playerId: selected?.id ?? source.scorerId,
      playerName,
      teamSide: attackingSide,
      teamName: attackingSide === "home" ? home.name : away.name,
      emoji: scored ? "⚽" : "🧤",
      hardPause: true,
    } as any);

    setPendingPenalty((current) => (current ? { ...current, resolution } : current));
    persistLive();
  }

  function continueInteractivePenalty() {
    const source = pendingPenaltySourceRef.current;
    pendingPenaltySourceRef.current = null;
    pendingPenaltyZoneRef.current = null;
    setPendingPenalty(null);
    pendingSceneRef.current = null;
    const currentMinute = minuteRef.current;
    if (processDeferredInjuriesAt(currentMinute)) return;
    if (currentMinute >= 90 && !isExtraTimeRef.current) {
      runAddedTimeTicks("secondHalf");
      return;
    }
    if (currentMinute === 45 && !isExtraTimeRef.current) {
      runAddedTimeTicks("firstHalf");
      return;
    }
    pausedRef.current = false;
    pauseReasonRef.current = null;
    setIsPaused(false);
    setPauseReason(null);
    if (source) persistLive();
    restartLiveClock();
  }

  /** A manager order can tip one real upcoming moment without inventing football from thin air. */
  function applyDecisionToUpcomingFootball(effects: any) {
    const fx = fixtureRef.current;
    if (!fx?.result) return;
    const myId = myTeamIdRef.current || save?.myTeamId;
    const mySide: "home" | "away" = fx.homeId === myId ? "home" : "away";
    const attackPush = Number(effects.attack ?? 1) - 1;
    const counterPush = Number(effects.counter ?? 1) - 1;
    const defensePush = Number(effects.defense ?? 1) - 1;
    const staminaCost = Number(effects.staminaMultiplier ?? 1) - 1;
    const riskPush = Number(effects.risk ?? 0) / 100;
    const widthPush = Number(effects.width ?? 1) - 1;
    const centralPush = Number(effects.central ?? 1) - 1;
    const longBallPush = Number(effects.longBall ?? 1) - 1;
    const actionProfilePush = widthPush * 0.35 + centralPush * 0.3 + longBallPush * 0.35;
    const delta =
      attackPush * 1.15 +
      counterPush * 0.65 +
      actionProfilePush * 0.45 -
      defensePush * 0.95 +
      riskPush * 0.35 -
      staminaCost * 0.45;
    outcomeBiasRef.current = Math.max(-0.45, Math.min(0.45, outcomeBiasRef.current + delta));
    const bias = outcomeBiasRef.current;
    const minute = minuteRef.current;
    const futureEnd = Math.min(90, minute + 20);
    if (Math.abs(bias) < 0.035) return;

    const events = [...(allEventsRef.current || [])];
    const highlights = [...(allHighlightsRef.current || [])];
    const isGoal = (type: any) => ["goal", "free_kick_goal", "own_goal"].includes(type);

    if (bias > 0 && Math.random() < Math.min(0.84, 0.28 + bias * 0.95)) {
      const candidate = highlights.find(
        (h: any) =>
          h.minute > minute &&
          h.minute <= futureEnd &&
          h.team === mySide &&
          h.type === "big_chance" &&
          !events.some((e: any) => e.minute === h.minute && isGoal(e.type)),
      );
      if (candidate) {
        const goal: any = {
          minute: candidate.minute,
          team: mySide,
          type: "goal",
          scorerId: candidate.playerId,
          scorerName: candidate.playerName,
          detail: "La orden acelera la jugada y la gran ocasión se convierte en gol.",
        };
        allEventsRef.current = [...events.filter((e: any) => e !== candidate), goal].sort(
          (a: any, b: any) => a.minute - b.minute,
        );
        allHighlightsRef.current = highlights.filter((h: any) => h !== candidate);
        fixtureRef.current = {
          ...fx,
          result: {
            ...fx.result,
            events: allEventsRef.current,
            highlights: allHighlightsRef.current,
          },
        } as any;
        outcomeBiasRef.current *= 0.35;
        return;
      }
    }

    if (bias < 0 && Math.random() < Math.min(0.8, 0.25 + Math.abs(bias) * 0.9)) {
      const candidate = events.find(
        (e: any) =>
          e.minute > minute &&
          e.minute <= futureEnd &&
          e.team !== mySide &&
          ["goal", "free_kick_goal", "own_goal"].includes(e.type),
      );
      if (candidate) {
        const chance: any = {
          minute: candidate.minute,
          team: candidate.team,
          type: "big_chance",
          playerId: candidate.scorerId,
          playerName: candidate.scorerName,
          detail: "El ajuste defensivo evita el golpe definitivo, pero el susto sigue ahí.",
        };
        allEventsRef.current = events.filter((e: any) => e !== candidate);
        allHighlightsRef.current = [...highlights, chance].sort(
          (a: any, b: any) => a.minute - b.minute,
        );
        fixtureRef.current = {
          ...fx,
          result: {
            ...fx.result,
            events: allEventsRef.current,
            highlights: allHighlightsRef.current,
          },
        } as any;
        outcomeBiasRef.current *= 0.35;
      }
    }
  }

  function remapHighlightToPitch(h: any) {
    const fx = fixtureRef.current;
    if (!fx || !h) return h;

    // Highlights are generated before the live manager can change the XI.
    // Re-anchor the protagonist to whoever is ACTUALLY on the pitch when the
    // minute is reached. This is especially important for goalkeeper saves:
    // a keeper who was replaced before the highlight must never appear as the
    // player making the save.
    const highlightTeam = h.team as "home" | "away";
    const players = (getCurrentPitchPlayers(highlightTeam) as any[]).filter(Boolean);
    if (!players.length) return { ...h };

    if (h.type === "save") {
      const keeper = players.find((p) => isGoalkeeperForDanger(p));
      if (!keeper) return { ...h };
      if (h.playerId === keeper.id && h.playerName === keeper.name) return { ...h };
      return {
        ...h,
        playerId: keeper.id,
        playerName: keeper.name,
      };
    }

    // For all other player-based highlights, keep the original footballer when
    // he is still on the pitch; otherwise replace it with a valid outfield
    // player from that team.
    if (h.playerId && players.some((p) => p.id === h.playerId)) return { ...h };
    const repl = pickCredit(players);
    return repl ? { ...h, playerId: repl.id, playerName: repl.name } : { ...h };
  }

  function applyMinuteOutcome(m: number, rawEvents: any[], rawCards: any[], rawHighlights: any[]) {
    const fx = fixtureRef.current;
    const mySide = mySideOf(fx);
    const opponentSide = mySide === "home" ? "away" : "home";
    const hasOpponentInjury = rawHighlights.some(
      (h: any) => h.type === "injury" && h.team === opponentSide,
    );
    if (hasOpponentInjury) {
      deferredOpponentSubMinutesRef.current.add(m);
    }

    const boundaryLabel =
      m === 45
        ? "45+1'"
        : m === 90
          ? "90+1'"
          : m === 105
            ? "105+1'"
            : m === 120
              ? "120+1'"
              : undefined;
    const withBoundaryLabel = (item: any) => {
      const contextual = isExtraTimeRef.current ? markExtraTimeEvent(item) : item;
      return boundaryLabel ? { ...contextual, displayMinuteLabel: boundaryLabel } : contextual;
    };
    const events = rawEvents.map((event) => withBoundaryLabel(remapEventToPitch(event)));
    const cards = rawCards
      .map((card) => remapCardToPitch(card))
      .filter(Boolean)
      .map((card) => withBoundaryLabel(card));
    const hls = rawHighlights
      .filter((h: any) => {
        if (h.type === "penalty_missed") return false;
        // Forced opponent changes are shown only after the injury interruption.
        if (h.type === "forced_sub" && hasOpponentInjury && h.team === opponentSide) return false;
        return h.type !== "forced_sub";
      })
      .map((highlight) => withBoundaryLabel(remapHighlightToPitch(highlight)));

    if (hls.length > 0) {
      playedHighlightsRef.current = [...playedHighlightsRef.current, ...hls];
      setHighlightFeed((prev) => [...hls, ...prev]);
    }
    if (events.length > 0) {
      playedEventsRef.current = [...playedEventsRef.current, ...events];
      setFeed((prev) => [...events, ...prev]);
      for (const ev of events) {
        if (!["goal", "penalty_goal", "free_kick_goal", "own_goal"].includes(ev.type)) continue;
        if (ev.team === "home") {
          homeScoreRef.current += 1;
          setHomeScore(homeScoreRef.current);
        } else {
          awayScoreRef.current += 1;
          setAwayScore(awayScoreRef.current);
        }
      }
    }
    if (cards.length > 0) {
      playedCardsRef.current = [...playedCardsRef.current, ...cards];
      setCardFeed((prev) => [...cards, ...prev]);
      const mySide =
        fixtureRef.current?.homeId === (myTeamIdRef.current || save?.myTeamId) ? "home" : "away";
      for (const c of cards) {
        if (c.team === mySide && isExpulsionCard(c) && myXIRef.current.includes(c.playerId)) {
          // A red card removes the player immediately, but the vacant formation
          // slot is deliberately left unassigned. The manager chooses the hole
          // position in the live lineup editor after the notification.
          playWithOneLess(c.playerId, c.playerName, "red_card");
        }
      }
    }
    // Rival red cards remove the player from the minimap immediately, while
    // preserving his original formation slot as an actual empty space.
    for (const c of cards) {
      if (c.team !== opponentSide || !isExpulsionCard(c)) continue;
      const idx = oppXIRef.current.findIndex((p: any) => p?.id === c.playerId);
      if (idx >= 0) oppXIRef.current[idx] = null;
      oppPlanRef.current = oppPlanRef.current.filter((plan: any) => plan.outId !== c.playerId);
    }
    if (!hasOpponentInjury) {
      applyOpponentSubsAt(m);
    }
    return { events, cards, hls };
  }

  function playerPositionCodesForDanger(player: any): string[] {
    const raw = [
      ...(Array.isArray(player?.positions) ? player.positions : []),
      player?.position,
      player?.role,
    ].filter(Boolean);
    return Array.from(new Set(raw.map((p: any) => String(p).toUpperCase())));
  }

  function isGoalkeeperForDanger(player: any) {
    const positions = playerPositionCodesForDanger(player);
    return positions.some((p) => ["GK", "POR", "GOALKEEPER", "PORTERO"].includes(p));
  }

  function dangerRoleWeight(player: any) {
    const positions = playerPositionCodesForDanger(player);
    if (positions.some((p) => ["ST", "CF", "SS", "DC", "DEL", "DC9", "SD"].includes(p))) return 7.2;
    if (
      positions.some((p) => ["LW", "RW", "LM", "RM", "EI", "ED", "MI", "MD", "EXTREMO"].includes(p))
    )
      return 6.2;
    if (positions.some((p) => ["CAM", "AM", "MCO", "MP", "MCOF"].includes(p))) return 5.6;
    if (positions.some((p) => ["CM", "MC", "CDM", "MCD", "DM", "MDMC"].includes(p))) return 4.5;
    if (positions.some((p) => ["LB", "RB", "LWB", "RWB", "LI", "LD", "CAI", "CAD"].includes(p)))
      return 2.6;
    if (positions.some((p) => ["CB", "DFC", "DCB", "LIB", "D", "DEF"].includes(p))) return 1.8;
    return 2.4;
  }

  function pickWeightedDangerPlayer(
    players: any[],
    roleWeight: (p: any) => number,
    excludeIds: string[] = [],
  ) {
    const candidates = players.filter(
      (p) => p && p.id && !excludeIds.includes(p.id) && !isGoalkeeperForDanger(p),
    );
    if (!candidates.length) return null;
    const weighted = candidates.map((p) => {
      const rating = Number(p.rating ?? p.overall ?? 70);
      const stamina = Number(staminaRef.current[p.id] ?? STAMINA_START);
      const energyFactor = 0.68 + Math.max(0, Math.min(1, stamina / 100)) * 0.32;
      const ratingFactor = 0.7 + Math.max(0, Math.min(1, (rating - 45) / 55)) * 0.75;
      return { p, weight: Math.max(0.05, roleWeight(p) * energyFactor * ratingFactor) };
    });
    const total = weighted.reduce((sum, x) => sum + x.weight, 0);
    let roll = Math.random() * total;
    for (const entry of weighted) {
      roll -= entry.weight;
      if (roll <= 0) return entry.p;
    }
    return weighted[weighted.length - 1]?.p ?? candidates[0];
  }

  function getDangerAttacker(side: "home" | "away", preferredId?: string) {
    const players = (getCurrentPitchPlayers(side) as any[]).filter(
      (p) => p && !isGoalkeeperForDanger(p),
    );
    if (!players.length) return null;

    // Una atribución explícita (por ejemplo, un gol de Mbappé) manda siempre.
    // La variedad solo se aplica cuando NO existe un protagonista conocido.
    const preferred = players.find((p) => p.id === preferredId);
    if (preferred) {
      lastDangerAttackerRef.current[side] = preferred.id;
      return preferred;
    }

    const lastId = lastDangerAttackerRef.current[side];
    const chosen =
      pickWeightedDangerPlayer(players, dangerRoleWeight, lastId ? [lastId] : []) ?? players[0];

    lastDangerAttackerRef.current[side] = chosen?.id ?? lastId ?? null;
    return chosen;
  }

  function getDangerDefender(
    side: "home" | "away",
    preferredId?: string,
    excludeIds: string[] = [],
  ) {
    const players = (getCurrentPitchPlayers(side) as any[]).filter(
      (p) => p && !isGoalkeeperForDanger(p) && !excludeIds.includes(p.id),
    );
    if (!players.length) return null;
    const defenders = players.filter((p) => {
      const positions = playerPositionCodesForDanger(p);
      return positions.some((pos) =>
        [
          "CB",
          "DFC",
          "DCB",
          "LB",
          "RB",
          "LWB",
          "RWB",
          "LI",
          "LD",
          "CAI",
          "CAD",
          "CDM",
          "MCD",
        ].includes(pos),
      );
    });
    const pool = defenders.length ? defenders : players;
    return (
      (preferredId && pool.find((p) => p.id === preferredId)) ??
      pickWeightedDangerPlayer(pool, (p) => {
        const positions = playerPositionCodesForDanger(p);
        if (positions.some((pos) => ["CB", "DFC", "DCB"].includes(pos))) return 6.5;
        if (
          positions.some((pos) =>
            ["LB", "RB", "LWB", "RWB", "LI", "LD", "CAI", "CAD"].includes(pos),
          )
        )
          return 5;
        if (positions.some((pos) => ["CDM", "MCD"].includes(pos))) return 4;
        return 2;
      }) ??
      pool[0]
    );
  }

  function playerSideOnPitch(playerId?: string): "home" | "away" | null {
    if (!playerId) return null;
    const fx = fixtureRef.current;
    if (!fx) return null;
    const homePlayers = getCurrentPitchPlayers("home") as any[];
    const awayPlayers = getCurrentPitchPlayers("away") as any[];
    if (homePlayers.some((p) => p?.id === playerId)) return "home";
    if (awayPlayers.some((p) => p?.id === playerId)) return "away";
    return null;
  }

  function normalizeOwnGoalEvent(goal: any) {
    if (!goal || goal.type !== "own_goal") return goal;
    const originalScorerSide = playerSideOnPitch(goal.scorerId);
    let scoringTeam = goal.team as "home" | "away";
    if (originalScorerSide && originalScorerSide === scoringTeam) {
      scoringTeam = scoringTeam === "home" ? "away" : "home";
    }
    const defendingSide = scoringTeam === "home" ? "away" : "home";
    const preferred = originalScorerSide === defendingSide ? goal.scorerId : undefined;
    const defender = getDangerDefender(defendingSide, preferred);
    return {
      ...goal,
      team: scoringTeam,
      scorerId: defender?.id ?? goal.scorerId,
      scorerName: defender?.name ?? goal.scorerName,
      assistId: undefined,
      assistName: undefined,
      detail: `Gol en propia de ${defender?.name ?? goal.scorerName ?? "un defensor"}.`,
    };
  }

  function getDangerKeeper(side: "home" | "away") {
    return (getCurrentPitchPlayers(side) as any[]).find((p) => isGoalkeeperForDanger(p));
  }

  function projectedOpponentStamina(side: "home" | "away", minute: number) {
    const fx = fixtureRef.current;
    const teamId = side === "home" ? fx?.homeId : fx?.awayId;
    const squad = getCurrentPitchPlayers(side) as any[];
    if (!squad.length) return STAMINA_START;
    const scoreDiff = fx
      ? side === "home"
        ? homeScoreRef.current - awayScoreRef.current
        : awayScoreRef.current - homeScoreRef.current
      : 0;
    const tactics = teamId
      ? resolveMatchTactics(loadTactics(teamId), squad, teamId, { minute, scoreDiff })
      : DEFAULT_TACTICS;
    const mods = tacticsModifiers(tactics, squad, { minute, scoreDiff });
    const pressure = tactics.pressure ?? "medium";
    return averageNumbers(
      squad.map((p) =>
        Math.max(
          0,
          STAMINA_START -
            minute * drainPerMinute(p?.positions?.[0] ?? "MC", pressure, mods.stamina),
        ),
      ),
    );
  }

  function currentSideStamina(side: "home" | "away", minute: number) {
    if (side === mySideOf(fixtureRef.current)) return currentAvgStamina();
    return projectedOpponentStamina(side, minute);
  }

  /**
   * A pre-simulated goal is still subject to the actual match context when the
   * live chronicle reaches it. Ratings, current energy, momentum and tactics
   * can make a clear chance stand or disappear, while the underlying result
   * remains recognisably realistic instead of becoming arcade-like.
   */
  function goalStandsInLiveContext(
    team: "home" | "away",
    minute: number,
    preferredScorerId?: string,
  ) {
    const fx = fixtureRef.current;
    if (!fx) return true;
    const defending = team === "home" ? "away" : "home";
    const attackingPlayers = (getCurrentPitchPlayers(team) as any[]).filter(Boolean);
    const defendingPlayers = (getCurrentPitchPlayers(defending) as any[]).filter(Boolean);
    if (!attackingPlayers.length || !defendingPlayers.length) return true;

    const listedAttacker = getDangerAttacker(team, preferredScorerId);
    const teamAttackRating = averageNumbers(attackingPlayers.map((p) => Number(p.rating ?? 70)));
    const attackRating = listedAttacker
      ? teamAttackRating * 0.65 + Number(listedAttacker.rating ?? 70) * 0.35
      : teamAttackRating;
    const defenseRating = averageNumbers(defendingPlayers.map((p) => Number(p.rating ?? 70)));
    const attackEnergy = currentSideStamina(team, minute);
    const defenseEnergy = currentSideStamina(defending, minute);
    const mySide = mySideOf(fx);
    const teamMomentum = team === mySide ? momentumRef.current : 100 - momentumRef.current;
    const teamId = team === "home" ? fx.homeId : fx.awayId;
    const attackingScoreDiff =
      team === "home"
        ? homeScoreRef.current - awayScoreRef.current
        : awayScoreRef.current - homeScoreRef.current;
    const defendingScoreDiff = -attackingScoreDiff;
    const attackingTactics =
      team === mySide
        ? activeTacticsRef.current
        : resolveMatchTactics(loadTactics(teamId), attackingPlayers as any[], teamId, {
            minute,
            scoreDiff: attackingScoreDiff,
          });
    const defendingTactics =
      defending === mySide
        ? activeTacticsRef.current
        : resolveMatchTactics(
            loadTactics(defending === "home" ? fx.homeId : fx.awayId),
            defendingPlayers as any[],
            defending === "home" ? fx.homeId : fx.awayId,
            { minute, scoreDiff: defendingScoreDiff },
          );
    const mods = tacticsModifiers(attackingTactics, attackingPlayers as any[], {
      minute,
      averageStamina: attackEnergy,
    });
    const rivalMods = tacticsModifiers(defendingTactics, defendingPlayers as any[], {
      minute,
      averageStamina: defenseEnergy,
    });
    const styleEdge =
      (mods.attack - rivalMods.defense) * 0.8 +
      (attackingTactics.system
        ? (tacticalMatchupMultiplier(attackingTactics.system, defendingTactics.system) - 1) * 1.5
        : 0);
    const ratingEdge = (attackRating - defenseRating) * 0.004;
    const energyEdge = (attackEnergy - defenseEnergy) * 0.0025;
    const momentumEdge = (teamMomentum - 50) * 0.0028;
    const chance = Math.max(
      0.55,
      Math.min(0.97, 0.78 + ratingEdge + energyEdge + momentumEdge + styleEdge),
    );
    return Math.random() < chance;
  }

  function applyLiveMomentumForResolvedAction(
    minute: number,
    events: any[],
    cards: any[],
    highlights: any[],
  ) {
    const fx = fixtureRef.current;
    if (!fx) return;
    const mySide = mySideOf(fx);
    const nextMomentum = updateMomentum({
      previous: momentumRef.current,
      minute,
      userSide: mySide,
      homeScore: homeScoreRef.current,
      awayScore: awayScoreRef.current,
      events: events as any,
      cards: cards as any,
      highlights: highlights as any,
      managerEffects: liveManagerEffectsWithTactics(minute),
      timeline: fx.result?.stats?.timeline ?? [],
      avgUserStamina: currentAvgStamina(),
      tacticalSystem: activeTacticsRef.current.system,
    });
    registerMomentum(nextMomentum, minute);
  }

  function cancelGoalForVAR(source: any) {
    const fx = fixtureRef.current;
    const goal = source?.goalEvent;
    const varHighlight = source?.varHighlight;
    if (!fx || !goal) return;

    const sameGoal = (ev: any) =>
      ev &&
      ev.minute === goal.minute &&
      ev.team === goal.team &&
      ev.scorerId === goal.scorerId &&
      ["goal", "free_kick_goal", "penalty_goal", "own_goal"].includes(ev.type);

    playedEventsRef.current = playedEventsRef.current.filter((ev: any) => !sameGoal(ev));
    setFeed((prev) => prev.filter((ev: any) => !sameGoal(ev)));

    if (goal.team === "home") {
      homeScoreRef.current = Math.max(0, homeScoreRef.current - 1);
      setHomeScore(homeScoreRef.current);
    } else {
      awayScoreRef.current = Math.max(0, awayScoreRef.current - 1);
      setAwayScore(awayScoreRef.current);
    }

    if (varHighlight) {
      playedHighlightsRef.current = [
        ...playedHighlightsRef.current.filter(
          (h: any) =>
            !(
              h.type === "var_disallowed" &&
              h.minute === varHighlight.minute &&
              h.team === varHighlight.team &&
              h.playerId === varHighlight.playerId
            ),
        ),
        varHighlight,
      ];
      setHighlightFeed((prev) => [
        varHighlight,
        ...prev.filter(
          (h: any) =>
            !(
              h.type === "var_disallowed" &&
              h.minute === varHighlight.minute &&
              h.team === varHighlight.team &&
              h.playerId === varHighlight.playerId
            ),
        ),
      ]);
    }

    allEventsRef.current = (allEventsRef.current || []).filter((ev: any) => !sameGoal(ev));
    allHighlightsRef.current = (allHighlightsRef.current || []).filter(
      (h: any) =>
        !(
          h.type === "var_disallowed" &&
          h.minute === varHighlight?.minute &&
          h.team === varHighlight?.team &&
          h.playerId === varHighlight?.playerId
        ),
    );
    if (varHighlight && !allHighlightsRef.current.includes(varHighlight)) {
      allHighlightsRef.current = [...allHighlightsRef.current, varHighlight].sort(
        (a: any, b: any) => a.minute - b.minute,
      );
    }

    fixtureRef.current = {
      ...fx,
      result: {
        ...fx.result,
        homeGoals: homeScoreRef.current,
        awayGoals: awayScoreRef.current,
        events: allEventsRef.current,
        highlights: allHighlightsRef.current,
      },
    } as any;

    if (varHighlight) {
      applyLiveMomentumForResolvedAction(
        Number(goal.minute) || minuteRef.current,
        [],
        [],
        [varHighlight],
      );
    }

    pushCommentary({
      id: `var-cancel-${goal.minute}-${goal.scorerId}`,
      minute: Number(goal.minute) || minuteRef.current,
      tone: "dramatic",
      text: `${goal.scorerName} había puesto el ${goal.team === "home" ? home.name : away.name}, pero el VAR anula la acción. El marcador vuelve atrás.`,
    });
  }

  function resolveDangerScene(source: any) {
    const fx = fixtureRef.current;
    if (!fx) return;
    const minute = Number(source.minute) || minuteRef.current;
    const rawGoal = source.rawEvents?.find((e: any) =>
      ["goal", "free_kick_goal", "own_goal", "penalty_goal"].includes(e.type),
    );
    const goal = rawGoal?.type === "own_goal" ? normalizeOwnGoalEvent(rawGoal) : rawGoal;
    const keyHighlight = source.rawHighlights?.find((h: any) =>
      ["save", "woodwork", "big_chance", "penalty_awarded"].includes(h.type),
    );
    const varDecisionRaw = source.rawHighlights?.find((h: any) => h.type === "var_disallowed");

    if (goal) {
      // A normal goal belongs to an attacker from goal.team. An own goal is
      // different: goal.team is the team that receives the goal, while the
      // scorer belongs to the opposite team. Never replace the own-goal scorer
      // with an attacker from the scoring team, otherwise a defender/keeper
      // from the wrong side can appear as the scorer.
      const resolvedGoal =
        goal.type === "own_goal"
          ? { ...goal }
          : (() => {
              const attacker = getDangerAttacker(goal.team, goal.scorerId);
              return {
                ...goal,
                scorerId: attacker?.id ?? goal.scorerId,
                scorerName: attacker?.name ?? goal.scorerName,
              };
            })();

      // VAR must always reference the same scorer as the goal it reviews.
      // Older generated highlights could carry a different player id/name,
      // which is why a disallowed Mbappé goal could be displayed as Vinícius.
      const varDecision =
        varDecisionRaw && resolvedGoal
          ? {
              ...varDecisionRaw,
              team: resolvedGoal.team,
              playerId: resolvedGoal.scorerId,
              playerName: resolvedGoal.scorerName,
              detail: varDecisionRaw.detail || `Gol de ${resolvedGoal.scorerName} anulado por VAR`,
            }
          : varDecisionRaw;

      // The VAR-generated goal is intentionally shown first. Only its final
      // decision determines whether it remains in the official chronicle.
      const stays = varDecision ? true : goalStandsInLiveContext(goal.team, minute, goal.scorerId);
      if (!stays) {
        allEventsRef.current = (allEventsRef.current || []).filter(
          (e: any) =>
            !(
              Number(e.minute) === minute &&
              e.team === goal.team &&
              e.type === goal.type &&
              (e.scorerId === goal.scorerId || e.scorerName === goal.scorerName)
            ),
        );
        if (fixtureRef.current?.result) {
          fixtureRef.current = {
            ...fixtureRef.current,
            result: { ...fixtureRef.current.result, events: allEventsRef.current },
          } as any;
        }
        const attackingSide = goal.team as "home" | "away";
        const defendingSide = attackingSide === "home" ? "away" : "home";
        // El atacante debe pertenecer al equipo que estaba atacando y el
        // defensor al equipo contrario. No reutilizamos un nombre del mismo XI.
        const missAttacker = getDangerAttacker(attackingSide, resolvedGoal.scorerId);
        const missDefender = getDangerDefender(
          defendingSide,
          undefined,
          missAttacker ? [missAttacker.id] : [],
        );
        const missHighlight = {
          minute,
          team: attackingSide,
          type: "big_chance",
          playerId: missAttacker?.id ?? resolvedGoal.scorerId,
          playerName: missAttacker?.name ?? resolvedGoal.scorerName,
          detail: buildMissDetail({
            attackerName: missAttacker?.name ?? resolvedGoal.scorerName ?? "El atacante",
            defenderName: missDefender?.name,
            minute,
            eventType: goal.type,
          }),
        };
        const applied = applyMinuteOutcome(minute, [], source.rawCards || [], [missHighlight]);
        applyLiveMomentumForResolvedAction(minute, applied.events, applied.cards, applied.hls);
        const resolution = buildMomentFromHighlight({
          highlight: applied.hls[0] ?? missHighlight,
          homeName: home.name,
          awayName: away.name,
        });
        pendingSceneRef.current = { kind: "resolution", moment: resolution, source: { minute } };
        setLiveMoment(withCurrentMatchClockContext(resolution) as LiveMoment);
        persistLive();
        return;
      }

      if (rawGoal && fixtureRef.current?.result) {
        const currentEvents = [...(allEventsRef.current || [])];
        const replaceAt = currentEvents.findIndex(
          (event: any) =>
            Number(event.minute) === Number(rawGoal.minute) && event.type === rawGoal.type,
        );
        if (replaceAt >= 0) {
          currentEvents[replaceAt] = resolvedGoal;
        } else {
          currentEvents.push(resolvedGoal);
        }
        allEventsRef.current = currentEvents.sort((a: any, b: any) => a.minute - b.minute);
        fixtureRef.current = {
          ...fixtureRef.current,
          result: { ...fixtureRef.current.result, events: allEventsRef.current },
        } as any;
      }

      const applied = applyMinuteOutcome(minute, [resolvedGoal], source.rawCards || [], []);
      const finalGoal = applied.events[0] ?? resolvedGoal;
      if (!varDecision) {
        applyLiveMomentumForResolvedAction(minute, applied.events, applied.cards, applied.hls);
      }
      const resolution = buildMomentFromEvent({
        event: finalGoal,
        homeName: home.name,
        awayName: away.name,
      });
      pendingSceneRef.current = {
        kind: "resolution",
        moment: resolution,
        source: {
          minute,
          resolvedGoal: finalGoal,
          nextVar: varDecision,
          cards: applied.cards,
        },
      };
      setLiveMoment(withCurrentMatchClockContext(resolution) as LiveMoment);
      persistLive();
      return;
    }

    if (keyHighlight) {
      if (keyHighlight.type === "penalty_awarded") {
        queueInteractivePenalty({ ...keyHighlight, type: "penalty_awarded" });
        return;
      }
      const applied = applyMinuteOutcome(minute, [], source.rawCards || [], [keyHighlight]);
      applyLiveMomentumForResolvedAction(minute, applied.events, applied.cards, applied.hls);
      const h = applied.hls[0] ?? keyHighlight;
      const resolution = buildMomentFromHighlight({
        highlight: h,
        homeName: home.name,
        awayName: away.name,
      });
      pendingSceneRef.current = {
        kind: "resolution",
        moment: resolution,
        source: { minute, cards: applied.cards },
      };
      setLiveMoment(withCurrentMatchClockContext(resolution) as LiveMoment);
      persistLive();
      return;
    }

    // No resolvable action: continue the regular match clock.
    pendingSceneRef.current = null;
    pausedRef.current = false;
    pauseReasonRef.current = null;
    setIsPaused(false);
    setPauseReason(null);
    persistLive();
    restartLiveClock();
  }

  function stageDangerBeforeResolution(
    m: number,
    rawEvents: any[],
    rawCards: any[],
    rawHighlights: any[],
  ) {
    const fx = fixtureRef.current;
    if (!fx) return false;

    const rawGoal = rawEvents.find((e: any) =>
      ["goal", "free_kick_goal", "own_goal", "penalty_goal"].includes(e.type),
    );
    const goal = rawGoal?.type === "own_goal" ? normalizeOwnGoalEvent(rawGoal) : rawGoal;
    const keyHighlight = !goal
      ? rawHighlights.find((h: any) =>
          ["save", "woodwork", "big_chance", "penalty_awarded"].includes(h.type),
        )
      : null;
    if (!goal && !keyHighlight) return false;

    // The attacking protagonist must always come from the attacking side. A
    // save highlight is intentionally stored on the defending team because the
    // goalkeeper made the save, so the danger prelude must use the opposite side.
    const attackingSide = (goal?.team ??
      (keyHighlight?.type === "save"
        ? keyHighlight.team === "home"
          ? "away"
          : "home"
        : keyHighlight?.team)) as "home" | "away";

    let dangerBase: any;
    if (goal) {
      // The danger prelude needs an attacking protagonist from the team that
      // receives the goal. With an own goal, however, the actual scorer is a
      // player from the opposite team, so that player is only revealed in the
      // resolution and must never replace the attacking protagonist here.
      const attacker = getDangerAttacker(
        goal.team,
        goal.type === "own_goal" ? undefined : goal.scorerId,
      );
      const presentedGoal = attacker
        ? {
            ...goal,
            scorerId: attacker.id,
            scorerName: attacker.name,
            detail:
              goal.type === "own_goal"
                ? `${attacker.name} pone el balón en una zona de peligro y la defensa rival se ve obligada a intervenir.`
                : goal.detail,
          }
        : goal;
      dangerBase = buildGoalPrelude({
        event: presentedGoal,
        homeName: home.name,
        awayName: away.name,
      });
    } else if (keyHighlight?.type === "save") {
      const attacker = getDangerAttacker(attackingSide);
      const presentedHighlight = attacker
        ? { ...keyHighlight, playerId: attacker.id, playerName: attacker.name, team: attackingSide }
        : { ...keyHighlight, team: attackingSide };
      dangerBase = buildSavePrelude({
        highlight: presentedHighlight,
        homeName: home.name,
        awayName: away.name,
      });
    } else {
      // The highlight was generated from the pre-match simulation, but the
      // live match may have a different XI because the manager changed the
      // lineup or a substitution already happened. Re-anchor every visible
      // protagonist to a player who is actually on the pitch at this minute.
      const presentedHighlight = keyHighlight
        ? remapHighlightToPitch({ ...keyHighlight, team: attackingSide })
        : keyHighlight;
      dangerBase = buildDangerPreludeFromHighlight({
        highlight: presentedHighlight,
        homeName: home.name,
        awayName: away.name,
      });
    }

    const dangerTeamName = attackingSide === "home" ? home.name : away.name;
    const attacking = attackingSide === mySideOf(fx);
    // La previa no describe el resultado ni el tipo exacto de desenlace: todos
    // los textos pueden preceder a gol, parada, poste o fallo. La variedad se
    // elige de forma determinista por partido/minuto para que no se repita una
    // única plantilla y tampoco dependa del resultado que ya esté simulado.
    const actor = String(dangerBase?.playerName ?? "El equipo");
    const narratives = [
      [
        "CAMBIO DE RITMO",
        `${actor} participa en una acción que acelera el partido. Los dos equipos ajustan sus posiciones.`,
      ],
      [
        "EL PARTIDO SE ESTIRA",
        `La jugada gana metros y obliga a ambas líneas defensivas a reorganizarse.`,
      ],
      [
        "DUELO EN EL ÚLTIMO TERCIO",
        `${actor} entra en una zona decisiva y el rival se prepara para disputar cada balón.`,
      ],
      [
        "ESPACIO ENTRE LÍNEAS",
        `Aparece un pasillo por el que puede progresar la acción. La siguiente decisión será importante.`,
      ],
      [
        "ATAQUE EN MARCHA",
        `El equipo mueve el balón con intención y busca la mejor forma de continuar la jugada.`,
      ],
      [
        "PRESIÓN CERCA DEL ÁREA",
        `La defensa recibe presión y debe coordinar las coberturas sin perder las marcas.`,
      ],
      [
        "UNA DECISIÓN POR TOMAR",
        `${actor} interviene cerca de la zona de ataque. Hay varias opciones abiertas para continuar.`,
      ],
      [
        "SE ABRE UNA VÍA",
        `Un movimiento cambia las referencias defensivas y crea una nueva línea de pase.`,
      ],
      [
        "TRANSICIÓN EN CURSO",
        `El balón cambia de zona con rapidez y los dos equipos se recolocan sobre la marcha.`,
      ],
      [
        "EL BLOQUE SE MUEVE",
        `El equipo rival bascula para proteger los espacios mientras la posesión busca una salida.`,
      ],
      [
        "ACCIÓN POR LA BANDA",
        `La jugada se desplaza hacia un costado y aparecen compañeros para apoyar la continuación.`,
      ],
      [
        "COMBINACIÓN CORTA",
        `${actor} conecta con sus compañeros en una secuencia rápida que mueve a la defensa.`,
      ],
      [
        "BALÓN DIVIDIDO",
        `Ambos equipos se preparan para disputar una pelota que puede cambiar el sentido del ataque.`,
      ],
      [
        "ATAQUE CON PACIENCIA",
        `La posesión circula y espera el momento adecuado para encontrar un espacio.`,
      ],
      [
        "SE BUSCA PROFUNDIDAD",
        `El equipo intenta ganar terreno a la espalda de la línea rival, que vigila los desmarques.`,
      ],
      [
        "MOVIMIENTO SIN BALÓN",
        `${actor} cambia la referencia de marca y provoca ajustes en la defensa.`,
      ],
      [
        "SEGUNDA JUGADA",
        `El balón queda en una zona disputada y varios jugadores se acercan para ganar la siguiente acción.`,
      ],
      [
        "EL RIVAL SE REPLIEGA",
        `El equipo atacante se aproxima y encuentra una defensa que intenta cerrar los espacios interiores.`,
      ],
      [
        "APOYO CERCANO",
        `${actor} recibe ayuda de un compañero y la acción puede continuar por más de una vía.`,
      ],
      [
        "PASE ENTRE DEFENSAS",
        `Se intenta conectar con un compañero entre líneas, mientras la zaga protege el área.`,
      ],
      [
        "RITMO ALTO",
        `La acción se desarrolla con pocos toques y obliga a reaccionar rápido a los futbolistas cercanos.`,
      ],
      [
        "CAMBIO DE ORIENTACIÓN",
        `El balón busca otro sector del campo y la defensa debe ajustar distancias y referencias.`,
      ],
      [
        "MARCAJE AJUSTADO",
        `${actor} encuentra oposición cerca y debe decidir cómo seguir ante la presión rival.`,
      ],
      [
        "OPCIÓN POR DENTRO",
        `Una línea interior queda disponible durante un instante; el rival intenta anticiparse.`,
      ],
      [
        "APOYO POR FUERA",
        `Un compañero ofrece amplitud y la defensa valora si mantener la posición o salir a presionar.`,
      ],
      [
        "SE CARGA EL ÁREA",
        `Varios futbolistas se acercan a la zona de acción y preparan las posibles continuaciones.`,
      ],
      [
        "LA JUGADA CAMBIA",
        `Un toque altera la dirección de la acción y obliga a ambos equipos a reaccionar.`,
      ],
      [
        "VENTANA DE PASE",
        `Hay una posibilidad para avanzar, aunque las líneas de cobertura siguen muy cerca.`,
      ],
      [
        "DUELO TÁCTICO",
        `El movimiento ofensivo se encuentra con una respuesta defensiva y la jugada sigue abierta.`,
      ],
      [
        "BALÓN EN ZONA CLAVE",
        `La pelota llega a un sector importante del campo. Todavía no está decidido cómo acabará la acción.`,
      ],
      [
        "PROGRESIÓN POR DENTRO",
        `${actor} acompaña el avance y los defensores intentan impedir que el equipo gire hacia portería.`,
      ],
      [
        "APARECE UN APOYO",
        `La llegada de un compañero abre una alternativa y fuerza al rival a repartir responsabilidades.`,
      ],
      [
        "PUGNA POR LA POSESIÓN",
        `La presión aumenta alrededor del balón, con varias opciones de pase y recuperación.`,
      ],
      [
        "ATAQUE EN CONSTRUCCIÓN",
        `La posesión continúa cerca de la zona ofensiva y la defensa prepara el siguiente ajuste.`,
      ],
      [
        "MOVIMIENTO HACIA EL ESPACIO",
        `${actor} se desplaza para ofrecer una línea de pase mientras el rival intenta seguirle.`,
      ],
      [
        "UNA ACCIÓN ABIERTA",
        `La jugada está viva y puede resolverse de distintas maneras; los jugadores se preparan para el siguiente toque.`,
      ],
      [
        "EL JUEGO BUSCA CONTINUIDAD",
        `El equipo intenta enlazar una acción con la siguiente sin perder el orden colectivo.`,
      ],
      [
        "SE ABRE EL CAMPO",
        `Los jugadores ocupan nuevas zonas y aparece más de una alternativa para avanzar.`,
      ],
      [
        "COBERTURA A TIEMPO",
        `La defensa ajusta una marca y los apoyos cercanos siguen atentos a la segunda jugada.`,
      ],
      [
        "LECTURA DEL ESPACIO",
        `${actor} observa las opciones cercanas mientras el rival intenta cerrar los caminos.`,
      ],
      [
        "EL BALÓN VIAJA ENTRE LÍNEAS",
        `La posesión cambia de altura y los centrocampistas se preparan para la siguiente disputa.`,
      ],
      [
        "UN APOYO EN DIAGONAL",
        `Un compañero se mueve hacia dentro y obliga a reajustar las referencias defensivas.`,
      ],
      [
        "LA ZAGA AJUSTA DISTANCIAS",
        `Los defensores coordinan sus movimientos para proteger los espacios entre ellos.`,
      ],
      [
        "EL CENTRO DEL CAMPO SE ACTIVA",
        `Varios jugadores se acercan a la pelota y la siguiente decisión puede cambiar la orientación.`,
      ],
      [
        "CAMBIO DE REFERENCIAS",
        `El movimiento ofensivo altera los emparejamientos y el rival reorganiza sus coberturas.`,
      ],
      [
        "SE PREPARA UNA COMBINACIÓN",
        `${actor} dispone de apoyos próximos y la posesión busca una conexión limpia.`,
      ],
      [
        "LA PRESIÓN SE INTENSIFICA",
        `El espacio alrededor del balón se reduce y cada equipo prepara una respuesta inmediata.`,
      ],
      [
        "UN PASILLO QUE VIGILAR",
        `Se dibuja un espacio junto a la línea defensiva, aunque todavía hay coberturas por delante.`,
      ],
      [
        "EL BLOQUE BASCULA",
        `El rival desplaza su estructura para acompañar el balón y proteger el lado contrario.`,
      ],
      [
        "LA POSESIÓN CAMBIA DE ZONA",
        `El balón se mueve hacia otro sector y los jugadores reajustan sus posiciones.`,
      ],
      [
        "SE BUSCA EL TERCER HOMBRE",
        `Una combinación intenta encontrar un apoyo libre mientras las marcas siguen la circulación.`,
      ],
      [
        "DUELO EN EL CARRIL",
        `La acción se concentra en una banda y los apoyos de ambos equipos se aproximan.`,
      ],
      [
        "EL EQUIPO MIDE LOS RIESGOS",
        `Los jugadores valoran si acelerar o mantener la posesión ante la organización rival.`,
      ],
      [
        "SE MUEVE LA SEGUNDA LÍNEA",
        `Los centrocampistas acompañan la acción para ofrecer una salida y cubrir una posible pérdida.`,
      ],
      [
        "OPCIONES A AMBOS LADOS",
        `La posesión conserva alternativas por dentro y por fuera, y la defensa debe repartir atención.`,
      ],
      [
        "SE CIERRA UN CAMINO",
        `Una cobertura rival tapa una línea de pase y obliga a buscar otra solución.`,
      ],
      [
        "EL BALÓN REGRESA AL APOYO",
        `La acción vuelve a un compañero cercano para reorganizar el siguiente movimiento.`,
      ],
      [
        "CAMBIO DE ALTURA",
        `El equipo intenta progresar por otra línea mientras los rivales reajustan su presión.`,
      ],
      [
        "MARCAS EN MOVIMIENTO",
        `Los jugadores siguen los desmarques y buscan conservar las distancias entre líneas.`,
      ],
      [
        "EL PARTIDO SIGUE ABIERTO",
        `Ninguno de los equipos ha cerrado la jugada y varias continuaciones siguen siendo posibles.`,
      ],
    ] as const;
    let narrativeHash = 2166136261;
    const narrativeSeed = `${String(fx.id)}|${Number(m)}|${attackingSide}|${String(dangerBase?.playerId ?? "")}|${rawHighlights.length}`;
    for (let index = 0; index < narrativeSeed.length; index++) {
      narrativeHash ^= narrativeSeed.charCodeAt(index);
      narrativeHash = Math.imul(narrativeHash, 16777619);
    }
    const narrativeIndex = (narrativeHash >>> 0) % narratives.length;
    const narrative = narratives[narrativeIndex];
    const kickers = [
      "⚽ Partido en directo",
      "📍 Acción sobre el césped",
      "🏟️ Sigue el encuentro",
      "🔎 Atención a esta jugada",
      "⚡ Ritmo de partido",
      "🎯 Momento de decisión",
    ];
    const danger = {
      ...dangerBase,
      type: "danger_chance",
      kicker: kickers[narrativeIndex % kickers.length],
      title: narrative[0],
      body: narrative[1],
      detail: "",
      // No decision wheel/choice: this scene is pure match presentation.
      actionPrompt: undefined,
      choices: undefined,
      hardPause: true,
      teamSide: attackingSide,
      teamName: dangerTeamName,
    };

    lastMajorMomentMinuteRef.current = m;
    const stagedEvents = rawEvents.map((event: any) => (event === rawGoal && goal ? goal : event));
    if (rawGoal && goal && rawGoal !== goal) {
      allEventsRef.current = (allEventsRef.current || []).map((event: any) =>
        event === rawGoal ? goal : event,
      );
      fixtureRef.current = {
        ...fixtureRef.current,
        result: { ...fixtureRef.current.result, events: allEventsRef.current },
      } as any;
    }
    pendingSceneRef.current = {
      kind: "prelude",
      moment: danger,
      source: { rawEvents: stagedEvents, rawCards, rawHighlights, minute: m },
    };
    if (m === 45) halftimePendingAfterMomentRef.current = true;
    drainStamina();
    persistLive();
    showLiveMoment(danger, 2200, false);
    return true;
  }

  function completeAddedTimePeriod(period: AddedTimePeriod) {
    stoppagePeriodRef.current = null;
    stoppageElapsedRef.current = 0;
    setClockLabelOverride(null);
    persistLive();
    if (period === "firstHalf") {
      halftimeDoneRef.current = true;
      enterHalftimeBreak(false);
    } else if (period === "secondHalf") {
      finishRegularLiveMatch();
    } else if (period === "extraFirstHalf") {
      etHalftimeDoneRef.current = true;
      enterHalftimeBreak(true);
    } else {
      handleExtraTimeFinished();
    }
  }

  /** Simulates stoppage ticks at the period boundary and persists the clock. */
  function runAddedTimeTicks(period: AddedTimePeriod, alreadyElapsed = 0) {
    const total = Math.max(1, Math.min(10, Number(stoppageTimesRef.current[period]) || 1));
    const baseMinute =
      period === "firstHalf"
        ? 45
        : period === "secondHalf"
          ? 90
          : period === "extraFirstHalf"
            ? 105
            : 120;
    let elapsed = Math.max(0, Math.min(total, Math.floor(alreadyElapsed)));
    stoppagePeriodRef.current = period;
    stoppageElapsedRef.current = elapsed;
    const runId = ++clockRunIdRef.current;

    const schedule = () => {
      if (pausedRef.current || runId !== clockRunIdRef.current) return;
      clockTimeoutRef.current = window.setTimeout(tick, tickMs());
    };
    const tick = () => {
      if (pausedRef.current || runId !== clockRunIdRef.current) return;
      elapsed += 1;
      stoppageElapsedRef.current = elapsed;
      setClockLabelOverride(`${baseMinute}+${elapsed}'`);
      persistLive();
      if (elapsed >= total) {
        completeAddedTimePeriod(period);
        return;
      }
      schedule();
    };

    setClockLabelOverride(elapsed > 0 ? `${baseMinute}+${elapsed}'` : `${baseMinute}'`);
    if (elapsed >= total) {
      completeAddedTimePeriod(period);
      return;
    }
    schedule();
  }

  function finishRegularLiveMatch() {
    if (finishScheduledRef.current) return;
    clockRunIdRef.current += 1;
    finishScheduledRef.current = true;
    finalizePlayedChronicle();
    setPhase("done");
    pausedRef.current = true;
    pauseReasonRef.current = null;
    setIsPaused(false);
    setPauseReason(null);
    if (clockTimeoutRef.current !== null) {
      window.clearTimeout(clockTimeoutRef.current);
      clockTimeoutRef.current = null;
    }
    if (momentTimerRef.current !== null) {
      window.clearTimeout(momentTimerRef.current);
      momentTimerRef.current = null;
    }
    clearMatchSnapshot();
    clearLive();
  }

  function runClock(startMinute = 0) {
    const runId = ++clockRunIdRef.current;
    let m = startMinute;
    const schedule = (delay?: number) => {
      if (pausedRef.current || runId !== clockRunIdRef.current) return;
      clockTimeoutRef.current = window.setTimeout(tick, delay ?? tickMs());
    };
    scheduleRef.current = () => schedule();

    const selectMajorMoment = (events: any[], cards: any[], highlights: any[], minute: number) => {
      // Goals are staged separately: danger -> resolution -> celebration.
      const red = cards.find((c) => c.cardType === "red" || c.isSecondYellow);
      if (red) {
        return {
          moment: buildCardMoment(red),
          emergency: true,
          isCard: true,
        };
      }

      const yellow = cards.find((c) => c.cardType === "yellow");
      if (yellow) {
        return {
          moment: buildCardMoment(yellow),
          emergency: true,
          isCard: true,
        };
      }

      const priority: Record<string, number> = {
        var_disallowed: 100,
        injury: 95,
        woodwork: 90,
        big_chance: 85,
        save: 80,
      };
      const candidates = highlights
        .filter((h: any) => Object.prototype.hasOwnProperty.call(priority, h.type))
        .slice()
        .sort((a: any, b: any) => (priority[b.type] ?? 0) - (priority[a.type] ?? 0));
      const highlight = candidates[0];
      if (!highlight) return null;

      const emergency = ["var_disallowed", "injury"].includes(highlight.type);
      // A major moment is deliberately rare. Emergency incidents can interrupt
      // immediately; ordinary spectacular actions need a healthy gap.
      const requiredGap =
        highlight.type === "save"
          ? 24
          : highlight.type === "big_chance"
            ? 22
            : highlight.type === "woodwork"
              ? 20
              : 18;
      const enoughGap = minute - lastMajorMomentMinuteRef.current >= requiredGap;
      if (!emergency && !enoughGap) return null;
      // Major highlights are also generated before the live XI can change.
      // Never build a player-facing notification from a stale bench player.
      const liveHighlight = remapHighlightToPitch(highlight);
      const baseMoment = buildMomentFromHighlight({
        highlight: liveHighlight,
        homeName: home.name,
        awayName: away.name,
      });
      const userTeamMoment = liveHighlight.team === mySideOf(fixtureRef.current);
      const looksLikeCounter =
        liveHighlight.type === "big_chance" && userTeamMoment && momentumRef.current >= 67;
      const moment = looksLikeCounter
        ? {
            ...baseMoment,
            id: `${baseMoment.id}-counter`,
            type: "counter",
            kicker: "⚡ Contraataque",
            title: "CONTRAATAQUE",
            body: `${liveHighlight.playerName} recibe tras una recuperación y el ${liveHighlight.team === "home" ? home.name : away.name} ataca el espacio antes de que el rival pueda replegarse.`,
            emoji: "⚡",
          }
        : baseMoment;
      return { moment, emergency };
    };
    const tick = () => {
      if (pausedRef.current || runId !== clockRunIdRef.current) return;
      m += 1;
      setMinute(m);
      minuteRef.current = m;

      const rawEvents = allEventsRef.current.filter((e) => e.minute === m);
      const rawCards = allCardsRef.current.filter((c) => c.minute === m);
      const rawHighlights = allHighlightsRef.current
        .filter((h) => h.minute === m)
        .filter((h) => !(h.type === "forced_sub" && h.team === mySideOf(fixtureRef.current)));

      // Penalties are interactive scenes of their own. A penalty goal is not
      // credited to the scoreboard until the manager resolves the shootout.
      const penaltySource =
        rawEvents.find((e: any) => e.type === "penalty_goal") ??
        rawHighlights.find((h: any) => h.type === "penalty_missed");
      if (penaltySource) {
        deferInjuriesUntilMinuteSceneEnds(m);
        queueInteractivePenalty(penaltySource);
        return;
      }

      // The most memorable scoring moments start with a short danger scene.
      // This is the key MADFUT/Pacybits-like rhythm: anticipation -> resolution.
      if (stageDangerBeforeResolution(m, rawEvents, rawCards, rawHighlights)) {
        deferInjuriesUntilMinuteSceneEnds(m);
        return;
      }

      const applied = applyMinuteOutcome(m, rawEvents, rawCards, rawHighlights);
      const events = applied.events;
      const cards = applied.cards;
      const hls = applied.hls;

      const fx = fixtureRef.current;
      const mySide: "home" | "away" =
        fx?.homeId === (myTeamIdRef.current || save?.myTeamId) ? "home" : "away";
      const nextMomentum = updateMomentum({
        previous: momentumRef.current,
        minute: m,
        userSide: mySide,
        homeScore: homeScoreRef.current,
        awayScore: awayScoreRef.current,
        events,
        cards,
        highlights: hls,
        managerEffects: liveManagerEffectsWithTactics(m),
        timeline: fx?.result?.stats?.timeline ?? [],
        avgUserStamina: currentAvgStamina(),
        tacticalSystem: activeTacticsRef.current.system,
      });
      const momentumShift = Math.abs(nextMomentum - momentumRef.current);
      registerMomentum(nextMomentum, m);

      drainStamina();

      // Processar lesiones de ambos equipos antes de seleccionar cualquier otra
      // escena impide que la lesión de un equipo oculte la del otro en ese minuto.
      if (checkInjuriesAt(m)) return;

      const selected = selectMajorMoment(events, cards, rawHighlights, m);
      const importantMoment = selected?.moment ?? null;
      const isMajor = !!importantMoment;
      const isEmergency =
        !!selected?.emergency ||
        ["goal", "free_kick_goal", "own_goal", "red_card", "yellow_card", "halftime"].includes(
          importantMoment?.type ?? "",
        );

      if (importantMoment) {
        lastMajorMomentMinuteRef.current = m;
        if (m === 45) halftimePendingAfterMomentRef.current = true;
      }

      // Commentary is deliberately less noisy than the raw event feed. It is
      // produced for major scenes, meaningful momentum swings, substitutions,
      // or once every ~5 minutes when there is a real tactical story to tell.
      const lastCommentGap = m - lastNarrativeMinuteRef.current;
      const hasSub =
        subsRef.current.some((s: any) => s.minute === m) ||
        (oppSubsDoneRef.current || []).some((s: any) => s.minute === m);
      const shouldComment =
        isMajor || hasSub || momentumShift >= 8 || (lastCommentGap >= 5 && m % 5 === 0);
      if (shouldComment) {
        pushContextualNarrative(m);
        lastNarrativeMinuteRef.current = m;
      }

      persistLive();

      // A major scene is now a real stop. Nothing advances until the manager
      // presses “Continuar partido”. This also lets us catch a 45' or 90' scene
      // without accidentally running into 46' / 91'.
      if (importantMoment) {
        if (m === 45 && importantMoment.type !== "halftime")
          halftimePendingAfterMomentRef.current = true;
        // Cards and the halftime board are transient notifications. They are
        // already rendered from the dedicated card feed / match state and
        // should not create duplicate chronicle entries.
        const transientCardOrBreak =
          importantMoment.type === "yellow_card" ||
          importantMoment.type === "red_card" ||
          importantMoment.type === "halftime";
        showLiveMoment(importantMoment, isEmergency ? 3200 : 2600, !transientCardOrBreak);
        return;
      }

      if (m === 45 && !halftimeDoneRef.current) {
        runAddedTimeTicks("firstHalf");
        return;
      }

      if (pausedRef.current) return;

      if (m >= 90) {
        runAddedTimeTicks("secondHalf");
        return;
      }

      persistLive();
      schedule();
    };

    schedule(startMinute === 0 ? MATCH_START_DELAY_MS : tickMs());
  }

  /**
   * Resolve one of my injuries automatically during "Saltar al final".
   * The detailed engine already decides whether a compatible replacement exists
   * and stores that forced substitution in the fixture result; the fast-forward
   * layer must actually execute it, otherwise an injured player could remain on
   * the pitch for the rest of the simulated match.
   */
  function autoResolveMyInjuryAt(m: number): any[] {
    const fx = fixtureRef.current;
    if (!fx?.result) return [];
    const mySide = mySideOf(fx);
    const injury = (fx.result.injuries || []).find(
      (i: any) =>
        i.team === mySide &&
        Number(i.minute ?? 0) === m &&
        !handledInjuriesRef.current.includes(i.playerId),
    );
    if (!injury) return [];

    const currentIndex = myXIRef.current.indexOf(injury.playerId);
    if (currentIndex < 0) return [];
    handledInjuriesRef.current = [...handledInjuriesRef.current, injury.playerId];

    // The injured player always leaves the pitch, even when no legal change remains.
    // During "Saltar" we defer persistence until the final chronicle is committed;
    // writing localStorage once per injury makes fast-forward unnecessarily slow.
    const persistDuringFastForward = false;
    playWithOneLess(injury.playerId, injury.playerName, "injury", persistDuringFastForward);

    const check = canSubstitute(
      {
        subsUsed: subsUsedRef.current,
        windowsUsed: windowsUsedRef.current,
        isExtraTime: isExtraTimeRef.current,
        phase: "playing",
      },
      1,
    );
    if (!check.ok) return [];

    const planned = (fx.result.substitutions || []).find(
      (sub: any) =>
        sub.team === mySide && Number(sub.minute ?? 0) === m && sub.playerOutId === injury.playerId,
    );

    const benchPlayers = myBenchRef.current
      .filter((id) => !goneRef.current.includes(id))
      .map((id) => playerById(id))
      .filter(Boolean);
    const isGK = (p: any) => {
      const pos = [...(Array.isArray(p?.positions) ? p.positions : []), p?.position]
        .filter(Boolean)
        .map((x: any) => String(x).toUpperCase());
      return pos.some((x: string) => ["GK", "POR", "GOALKEEPER", "PORTERO"].includes(x));
    };
    const injuredPlayer = playerById(injury.playerId);
    const compatible = benchPlayers.filter((p: any) =>
      injuredPlayer ? isGK(p) === isGK(injuredPlayer) : true,
    );
    if (!compatible.length) return [];

    let playerIn = planned ? compatible.find((p: any) => p.id === planned.playerInId) : undefined;
    if (!playerIn) {
      const samePosition = injuredPlayer
        ? compatible.filter((p: any) => {
            const outPositions = new Set(
              [
                ...(Array.isArray(injuredPlayer.positions) ? injuredPlayer.positions : []),
                injuredPlayer.position,
              ].filter(Boolean),
            );
            return (Array.isArray(p.positions) ? p.positions : [p.position]).some((pos: any) =>
              outPositions.has(pos),
            );
          })
        : [];
      const pool = samePosition.length ? samePosition : compatible;
      playerIn = pool.slice().sort((a: any, b: any) => (b.rating ?? 70) - (a.rating ?? 70))[0];
    }
    if (!playerIn) return [];

    const xi = [...myXIRef.current];
    const emptyIndex = xi.findIndex((id) => !id);
    const targetIndex = emptyIndex >= 0 ? emptyIndex : currentIndex;
    if (targetIndex < 0) return [];
    xi[targetIndex] = playerIn.id;
    myXIRef.current = xi;
    setMyXI(xi);
    myBenchRef.current = Array.from(
      new Set([...myBenchRef.current.filter((id) => id !== playerIn.id), injury.playerId]),
    );
    setMyBench(myBenchRef.current);
    staminaRef.current = {
      ...staminaRef.current,
      [playerIn.id]: staminaRef.current[playerIn.id] ?? STAMINA_START,
    };
    setStamina(staminaRef.current);

    // The forced injury substitution uses one of the normal substitution
    // windows unless it shares a minute with another already-made change.
    const lastSub = subsRef.current[subsRef.current.length - 1];
    const sameWindow = lastSub && Number(lastSub.minute) === m;
    subsUsedRef.current += 1;
    setSubsUsed(subsUsedRef.current);
    if (!sameWindow) {
      windowsUsedRef.current += 1;
      setWindowsUsed(windowsUsedRef.current);
    }

    const entry = {
      ...withCurrentMatchClockContext({ minute: m }),
      minute: m,
      outId: injury.playerId,
      outName: injury.playerName,
      inId: playerIn.id,
      inName: playerIn.name,
    };
    subsRef.current = [...subsRef.current, entry];
    setSubsMade(subsRef.current);
    delete pendingForcedInjurySlotsRef.current[injury.playerId];

    return [
      {
        minute: m,
        team: mySide,
        inName: entry.inName,
        outName: entry.outName,
        playerInId: entry.inId,
        playerOutId: entry.outId,
        forcedInjury: true,
      },
    ];
  }

  /**
   * Build a varied automatic-substitution plan for "Saltar al final".
   * The number of changes is random within the legal 0-5 range and is grouped
   * into 1-3 substitution windows, so 2, 3, 4 or 5 are all possible.
   */
  function buildAutoSubPlan(fromMinute: number): number[] {
    const usableBench = myBenchRef.current.filter((id) => {
      const p = playerById(id);
      return (
        !!p &&
        !goneRef.current.includes(id) &&
        !isPlayerInjuredAtDate(p, usePlayersStore.getState().currentDate)
      );
    });
    const maxByRoster = Math.min(
      5,
      usableBench.length,
      Math.max(0, myXIRef.current.filter(Boolean).length - 1),
    );
    if (maxByRoster <= 0 || fromMinute >= 88) return [];

    // Realistic distribution: 2-3 changes are common, while 0/1 and 5 remain
    // possible. The late in the match we start, the fewer changes we can plan.
    const maxByTime = fromMinute >= 75 ? 1 : fromMinute >= 66 ? 2 : fromMinute >= 55 ? 4 : 5;
    const maxTotal = Math.min(maxByRoster, maxByTime);
    const weights = [0.06, 0.12, 0.27, 0.31, 0.18, 0.06];
    const usableWeight = weights.slice(0, maxTotal + 1).reduce((sum, weight) => sum + weight, 0);
    const roll = Math.random() * usableWeight;
    let total = 0;
    for (let i = 0; i <= maxTotal; i++) {
      total += weights[i];
      if (roll <= total) {
        const selected = i;
        if (selected === 0) return [];
        const minutes: number[] = [];
        const windows =
          selected >= 4
            ? 2 + Math.floor(Math.random() * 2)
            : selected >= 2
              ? 1 + Math.floor(Math.random() * 2)
              : 1;
        const counts = Array<number>(windows).fill(1);
        let remaining = selected - windows;
        while (remaining > 0) {
          counts[Math.floor(Math.random() * windows)] += 1;
          remaining -= 1;
        }

        const windowMinutes: number[] = [];
        for (let w = 0; w < windows; w++) {
          const minStart =
            w === 0
              ? Math.max(fromMinute + 3, 55)
              : windowMinutes[w - 1] + 6 + Math.floor(Math.random() * 7);
          const maxStart = w === 0 ? 69 : 84;
          if (minStart > maxStart) break;
          const minute = Math.min(maxStart, minStart + Math.floor(Math.random() * 6));
          windowMinutes.push(minute);
        }

        for (let w = 0; w < windowMinutes.length; w++) {
          for (let j = 0; j < counts[w]; j++) minutes.push(windowMinutes[w]);
        }
        return minutes.sort((a, b) => a - b);
      }
    }
    return [];
  }

  /**
   * Automatic substitution for MY team while the match is being fast-forwarded.
   * The outgoing and incoming player are selected dynamically, and only from
   * the real starting XI + the explicitly configured substitutes.
   */
  function autoSubMyTeamAt(m: number): any[] {
    const plannedForMinute = autoSubPlanRef.current.filter((minute) => minute === m).length;
    if (plannedForMinute <= 0) return [];

    const check = canSubstitute(
      {
        subsUsed: subsUsedRef.current,
        windowsUsed: windowsUsedRef.current,
        isExtraTime: isExtraTimeRef.current,
        phase: "playing",
      },
      1,
    );
    if (!check.ok || myBenchRef.current.length === 0) return [];

    const isGK = (p: any) => {
      const positions = Array.isArray(p?.positions)
        ? p.positions.map((x: any) => String(x).toUpperCase())
        : [];
      const position = String(p?.position ?? "").toUpperCase();
      return (
        position === "GK" ||
        position === "POR" ||
        positions.includes("GK") ||
        positions.includes("POR")
      );
    };
    const isInjured = (p: any) =>
      !!p && isPlayerInjuredAtDate(p, usePlayersStore.getState().currentDate);
    const alreadyEntered = new Set(subsRef.current.map((s: any) => s.inId));

    const candidatesOut = myXIRef.current
      .map((id) => ({ id, p: playerById(id), st: staminaRef.current[id] ?? STAMINA_START }))
      .filter((c) => c.p && !isGK(c.p) && !goneRef.current.includes(c.id));
    if (candidatesOut.length === 0) return [];

    // Do not always remove the exact same lowest-stamina player. Pick among the
    // tired/less-fresh group with a small random component.
    candidatesOut.sort(
      (a, b) => 100 - b.st + Math.random() * 14 - (100 - a.st + Math.random() * 14),
    );
    const outPool = candidatesOut.slice(0, Math.min(5, candidatesOut.length));
    const worst = outPool[Math.floor(Math.random() * outPool.length)];
    if (!worst?.p) return [];

    const benchPlayers = myBenchRef.current
      .filter((id) => !goneRef.current.includes(id) && !alreadyEntered.has(id))
      .map((id) => playerById(id))
      .filter((p): p is any => !!p && !isInjured(p));

    const roleCompatible = benchPlayers.filter((p) => isGK(p) === isGK(worst.p));
    if (roleCompatible.length === 0) return [];

    const samePosition = roleCompatible.filter((p) => {
      const outPositions = new Set(
        [...(Array.isArray(worst.p.positions) ? worst.p.positions : []), worst.p.position].filter(
          Boolean,
        ),
      );
      return (Array.isArray(p.positions) ? p.positions : [p.position]).some((pos: any) =>
        outPositions.has(pos),
      );
    });
    const inPool = (samePosition.length > 0 ? samePosition : roleCompatible).slice();
    inPool.sort(
      (a, b) => (b.rating ?? 70) + Math.random() * 6 - ((a.rating ?? 70) + Math.random() * 6),
    );
    const playerIn = inPool[Math.floor(Math.random() * Math.min(4, inPool.length))];
    if (!playerIn) return [];

    const xi = [...myXIRef.current];
    const outIndex = xi.indexOf(worst.id);
    if (outIndex < 0) return [];
    xi[outIndex] = playerIn.id;
    myXIRef.current = xi;
    setMyXI(xi);
    myBenchRef.current = Array.from(
      new Set([
        ...myBenchRef.current.filter((id) => id !== playerIn.id && id !== worst.id),
        worst.id,
      ]),
    );
    setMyBench(myBenchRef.current);
    goneRef.current = Array.from(new Set([...goneRef.current, worst.id]));
    setGoneIds(goneRef.current);
    staminaRef.current = {
      ...staminaRef.current,
      [playerIn.id]: staminaRef.current[playerIn.id] ?? STAMINA_START,
    };
    setStamina(staminaRef.current);
    subsUsedRef.current += 1;
    setSubsUsed(subsUsedRef.current);

    // Multiple substitutions in the same planned window count as ONE window.
    // This is why the manager can legally make 4-5 changes instead of being
    // accidentally capped at 3.
    const lastSub = subsRef.current[subsRef.current.length - 1];
    const sameWindow = lastSub && Number(lastSub.minute) === Number(m);
    if (!sameWindow) {
      windowsUsedRef.current += 1;
      setWindowsUsed(windowsUsedRef.current);
    }

    const entry = {
      ...withCurrentMatchClockContext({ minute: m }),
      minute: m,
      outId: worst.id,
      outName: worst.p.name,
      inId: playerIn.id,
      inName: playerIn.name,
    };
    subsRef.current = [...subsRef.current, entry];
    setSubsMade(subsRef.current);
    const mySide =
      fixtureRef.current?.homeId === (myTeamIdRef.current || save?.myTeamId) ? "home" : "away";
    return [
      {
        minute: m,
        team: mySide,
        inName: entry.inName,
        outName: entry.outName,
        playerInId: entry.inId,
        playerOutId: entry.outId,
      },
    ];
  }

  function skipToEnd(includeOpponentSubs = true) {
    // Fast-forward must be a single synchronous resolution, not a headless
    // replay of the live clock. The result has already been simulated by the
    // match engine before the user reaches this screen.
    if (clockTimeoutRef.current !== null) {
      window.clearTimeout(clockTimeoutRef.current);
      clockTimeoutRef.current = null;
    }
    clockRunIdRef.current += 1;
    pausedRef.current = true;
    pauseReasonRef.current = "manual";

    const fx = fixtureRef.current;
    if (!fx?.result) {
      console.error("skipToEnd: fixture has no simulated result", fx?.id);
      setMinute(90);
      minuteRef.current = 90;
      setPhase("done");
      return;
    }

    const currentMinute = Math.max(0, Math.min(94, Number(minuteRef.current) || 0));
    const result = fx.result;
    const mySide = mySideOf(fx);
    const opponentSide: "home" | "away" = mySide === "home" ? "away" : "home";

    const eventKey = (e: any) =>
      `${e?.minute}|${e?.team}|${e?.type}|${e?.scorerId ?? e?.playerId ?? ""}|${e?.assistId ?? ""}|${e?.detail ?? ""}`;
    const cardKey = (c: any) => `${c?.minute}|${c?.team}|${c?.cardType}|${c?.playerId}`;
    const highlightKey = (h: any) =>
      `${h?.minute}|${h?.team}|${h?.type}|${h?.playerId ?? ""}|${h?.detail ?? ""}`;

    const appendUnique = <T,>(target: T[], source: T[], key: (item: T) => string) => {
      const seen = new Set(target.map(key));
      for (const item of source) {
        const k = key(item);
        if (seen.has(k)) continue;
        seen.add(k);
        target.push(item);
      }
    };

    // Preserve what was already played interactively, then append the
    // authoritative pre-simulated remainder in one pass. No 90-minute loop,
    // no React state updates per minute, no repeated filtering.
    appendUnique(
      playedEventsRef.current,
      (feed || []).filter((e: any) => Number(e?.minute ?? 0) <= currentMinute),
      eventKey,
    );
    appendUnique(
      playedCardsRef.current,
      (cardFeed || []).filter((c: any) => Number(c?.minute ?? 0) <= currentMinute),
      cardKey,
    );
    appendUnique(
      playedHighlightsRef.current,
      (highlightFeed || []).filter((h: any) => Number(h?.minute ?? 0) <= currentMinute),
      highlightKey,
    );

    appendUnique(
      playedEventsRef.current,
      normalizeLiveArray(result.events).filter(
        (e: any) => Number(e?.minute ?? 0) > currentMinute && Number(e?.minute ?? 0) <= 94,
      ),
      eventKey,
    );
    appendUnique(
      playedCardsRef.current,
      normalizeLiveArray(result.cards).filter(
        (c: any) => Number(c?.minute ?? 0) > currentMinute && Number(c?.minute ?? 0) <= 94,
      ),
      cardKey,
    );
    appendUnique(
      playedHighlightsRef.current,
      normalizeLiveArray(result.highlights)
        .filter((h: any) => Number(h?.minute ?? 0) > currentMinute && Number(h?.minute ?? 0) <= 94)
        .filter((h: any) => !(h.type === "forced_sub" && h.team === mySide)),
      highlightKey,
    );

    // The live chronicle already contains any substitutions actually made by
    // the manager. Complete it with future engine substitutions in one pass.
    // We do not call autoSubMyTeamAt()/applyOpponentSubsAt() per minute: the
    // pre-simulated fixture already contains the authoritative planned changes.
    const existingMySubKeys = new Set(
      (subsRef.current || []).map(
        (s: any) =>
          `${Number(s.minute) || 0}|${s.outId ?? s.playerOutId}|${s.inId ?? s.playerInId}`,
      ),
    );
    const existingOppSubKeys = new Set(
      (oppSubsDoneRef.current || []).map(
        (s: any) =>
          `${Number(s.minute) || 0}|${s.outId ?? s.playerOutId}|${s.inId ?? s.playerInId}`,
      ),
    );

    const futureSubstitutions = normalizeLiveArray(result.substitutions)
      .filter((s: any) => Number(s?.minute ?? 0) > currentMinute && Number(s?.minute ?? 0) <= 94)
      .sort((a: any, b: any) => Number(a?.minute ?? 0) - Number(b?.minute ?? 0));

    const newMySubs: any[] = [];
    const newOppSubs: any[] = [];
    for (const sub of futureSubstitutions) {
      const normalized = {
        minute: Number(sub.minute) || 0,
        outId: sub.playerOutId ?? sub.outId,
        inId: sub.playerInId ?? sub.inId,
        outName: sub.playerOutName ?? sub.outName ?? "",
        inName: sub.playerInName ?? sub.inName ?? "",
        team: sub.team,
      };
      const key = `${normalized.minute}|${normalized.outId}|${normalized.inId}`;
      if (normalized.team === mySide) {
        if (!existingMySubKeys.has(key) && normalized.outId && normalized.inId) {
          existingMySubKeys.add(key);
          newMySubs.push(normalized);
        }
      } else if (includeOpponentSubs && normalized.team === opponentSide) {
        if (!existingOppSubKeys.has(key) && normalized.outId && normalized.inId) {
          existingOppSubKeys.add(key);
          newOppSubs.push(normalized);
        }
      }
    }

    if (newMySubs.length) {
      subsRef.current = [
        ...(subsRef.current || []),
        ...newMySubs.map((s) => ({
          minute: s.minute,
          outId: s.outId,
          outName: s.outName,
          inId: s.inId,
          inName: s.inName,
        })),
      ].sort((a, b) => Number(a.minute) - Number(b.minute));
    }
    if (newOppSubs.length) {
      oppSubsDoneRef.current = [
        ...(oppSubsDoneRef.current || []),
        ...newOppSubs.map((s) => ({
          minute: s.minute,
          team: opponentSide,
          playerOutId: s.outId,
          playerOutName: s.outName,
          playerInId: s.inId,
          playerInName: s.inName,
          outId: s.outId,
          outName: s.outName,
          inId: s.inId,
          inName: s.inName,
        })),
      ].sort((a, b) => Number(a.minute) - Number(b.minute));
    }

    const allNewSubs = [
      ...newMySubs.map((s) => ({ ...s, team: mySide })),
      ...newOppSubs.map((s) => ({ ...s, team: opponentSide })),
    ];
    if (allNewSubs.length) {
      setSubFeed((prev) => [
        ...allNewSubs
          .slice()
          .sort((a, b) => Number(b.minute) - Number(a.minute))
          .map((s) => ({
            minute: s.minute,
            team: s.team,
            inName: s.inName,
            outName: s.outName,
            playerInId: s.inId,
            playerOutId: s.outId,
          })),
        ...prev,
      ]);
    }

    // Update the current XIs once with the future substitutions. This keeps the
    // post-match lineup/stats coherent without firing React updates for every
    // simulated minute.
    const applySubsToXI = (initialXI: any[], subs: any[], side: "home" | "away") => {
      const xi = [...initialXI];
      for (const sub of subs.filter((s: any) => s.team === side)) {
        const outIndex = xi.findIndex((p: any) => p?.id === sub.outId);
        const incoming = playerById(sub.inId);
        if (outIndex >= 0 && incoming) xi[outIndex] = incoming;
      }
      return xi;
    };
    const allFutureSubs = allNewSubs.concat(
      (subsRef.current || []).map((s: any) => ({ ...s, team: mySide })),
      (oppSubsDoneRef.current || []).map((s: any) => ({
        ...s,
        team: opponentSide,
        outId: s.outId ?? s.playerOutId,
        inId: s.inId ?? s.playerInId,
      })),
    );
    myXIRef.current = applySubsToXI(myXIRef.current, allFutureSubs, mySide);
    oppXIRef.current = applySubsToXI(oppXIRef.current, allFutureSubs, opponentSide);

    // Compute stamina by intervals rather than subtracting it 90 times. The
    // number of substitutions/cards/injuries is tiny, so this is effectively O(events).
    const skipTactics = myTeamIdRef.current ? loadTactics(myTeamIdRef.current) : null;
    const skipPressure = (skipTactics?.pressure ?? "medium") as "low" | "medium" | "high";
    const skipStaminaMult =
      tacticsModifiers(skipTactics).stamina * managerEffectsRef.current.staminaMultiplier;
    const stamina = { ...staminaRef.current };
    const playerCache = new Map(mySquad().map((p: any) => [p.id, p]));
    const currentPlayers = new Map<string, any>();
    for (const id of myXIRef.current) {
      const p = playerCache.get(id) ?? playerById(id);
      if (p) currentPlayers.set(id, p);
    }

    const drainPlayers = (minutes: number) => {
      if (minutes <= 0) return;
      for (const [id, p] of currentPlayers) {
        const current = Number(stamina[id] ?? STAMINA_START);
        stamina[id] = Math.max(
          0,
          current - minutes * drainPerMinute(p.position, skipPressure, skipStaminaMult),
        );
      }
    };

    const myFutureSubsSorted = (subsRef.current || [])
      .filter((s: any) => Number(s.minute) > currentMinute && Number(s.minute) <= 94)
      .slice()
      .sort((a: any, b: any) => Number(a.minute) - Number(b.minute));
    let staminaMinute = currentMinute;
    for (const sub of myFutureSubsSorted) {
      const m = Math.max(staminaMinute, Number(sub.minute) || staminaMinute);
      drainPlayers(m - staminaMinute);
      staminaMinute = m;
      currentPlayers.delete(sub.outId);
      const incoming = playerCache.get(sub.inId) ?? playerById(sub.inId);
      if (incoming) {
        currentPlayers.set(sub.inId, incoming);
        stamina[sub.inId] = stamina[sub.inId] ?? STAMINA_START;
      }
    }
    drainPlayers(94 - staminaMinute);
    staminaRef.current = stamina;

    if (newMySubs.length || newOppSubs.length) {
      const myCount = (subsRef.current || []).length;
      subsUsedRef.current = Math.max(subsUsedRef.current, myCount);
    }

    // Score directly from the chronicle; no minute-by-minute score mutation.
    const regularGoalTypes = new Set(["goal", "penalty_goal", "free_kick_goal", "own_goal"]);
    const countChronicleGoals = (team: "home" | "away") =>
      playedEventsRef.current.filter((e: any) => e.team === team && regularGoalTypes.has(e.type))
        .length;

    // Compatibilidad con partidas antiguas que guardaban el marcador final
    // pero no guardaban ningún evento de gol. Si existe historial de goles,
    // incluida una decisión interactiva/VAR, NO se reconstruyen ni se resucitan
    // goles a partir del resultado precalculado.
    const goalTypes = new Set(["goal", "penalty_goal", "free_kick_goal", "own_goal"]);
    const hasAnyGoalEvent = playedEventsRef.current.some((event: any) =>
      goalTypes.has(event?.type),
    );
    if (!hasAnyGoalEvent) {
      for (const team of ["home", "away"] as const) {
        const expected = Math.max(
          0,
          Number(team === "home" ? result.homeGoals : result.awayGoals) || 0,
        );
        const sideXI = (team === "home" ? homeXIRef.current : awayXIRef.current).filter(Boolean);
        for (let i = 0; i < expected && sideXI.length; i++) {
          const player = sideXI[i % sideXI.length];
          playedEventsRef.current.push({
            minute: Math.min(90, Math.max(1, 5 + Math.floor((84 * (i + 1)) / (expected + 1)))),
            team,
            type: "goal",
            scorerId: player.id,
            scorerName: player.name,
            detail: "Gol recuperado de una partida antigua sin eventos de gol",
          });
        }
      }
    }

    // El registro cronológico es la única fuente de verdad. Nunca imponemos de
    // nuevo el resultado precalculado: eso perdía goles del directo y decisiones VAR.
    homeScoreRef.current = countChronicleGoals("home");
    awayScoreRef.current = countChronicleGoals("away");

    try {
      finalizePlayedChronicle();
    } catch (error) {
      console.error("skipToEnd: error closing chronicle", error);
      fixtureRef.current = { ...fx, result: { ...fx.result } } as any;
      persistResultToSave(fx.id, fx.result);
    }

    setHomeScore(homeScoreRef.current);
    setAwayScore(awayScoreRef.current);
    setFeed(playedEventsRef.current.slice().sort((a: any, b: any) => b.minute - a.minute));
    setCardFeed(playedCardsRef.current.slice().sort((a: any, b: any) => b.minute - a.minute));
    setHighlightFeed(
      playedHighlightsRef.current.slice().sort((a: any, b: any) => b.minute - a.minute),
    );
    setStamina(staminaRef.current);
    setMyXI(myXIRef.current);
    setMyBench(myBenchRef.current);
    setMinute(90);
    minuteRef.current = 90;
    setPhase("done");
    pausedRef.current = true;
    pauseReasonRef.current = null;
    setIsPaused(false);
    setPauseReason(null);
    clearMatchSnapshot();
    clearLive();
  }

  function skipPenaltyShootoutToEnd() {
    // Clear the running clock timeout immediately
    if (clockTimeoutRef.current !== null) {
      window.clearTimeout(clockTimeoutRef.current);
      clockTimeoutRef.current = null;
    }

    // Calculate final penalty scores
    let finalHomeScore = penaltyHomeScore;
    let finalAwayScore = penaltyAwayScore;

    // Add all remaining penalty events to feed
    const remainingShots = penaltyShootoutData.slice(penaltyShootoutIndex);
    remainingShots.forEach((shot, idx) => {
      // Get player name from the appropriate XI ref
      const playerXI = shot.team === "home" ? homeXIRef.current : awayXIRef.current;
      const player = playerXI.find((p) => p.id === shot.playerId);
      const playerName = player ? player.name : "Unknown";

      const penaltyEvent: MatchEvent = {
        minute: 120 + penaltyShootoutIndex + idx,
        team: shot.team === "home" ? "home" : "away",
        type: "penalty" as any,
        scorerId: shot.playerId,
        scorerName: playerName,
        assistName: shot.scored ? "✅ Anotado" : "❌ Fallado",
      };
      setFeed((prev) => [...prev, penaltyEvent]);

      // Update penalty scores
      if (shot.team === "home") {
        if (shot.scored) {
          setPenaltyHomeScore((s) => s + 1);
          finalHomeScore++;
        }
      } else {
        if (shot.scored) {
          setPenaltyAwayScore((s) => s + 1);
          finalAwayScore++;
        }
      }
    });

    // Finish shootout with calculated scores
    handlePenaltyShootoutFinished(finalHomeScore, finalAwayScore);
  }

  function skipExtraTimeToEnd() {
    // Clear the running clock timeout immediately
    if (clockTimeoutRef.current !== null) {
      window.clearTimeout(clockTimeoutRef.current);
      clockTimeoutRef.current = null;
    }

    // Apply all CPU extra-time substitutions immediately when fast-forwarding.
    const fx = fixtureRef.current;
    const userId = myTeamIdRef.current || save?.myTeamId;
    const cpuSide = fx && fx.homeId === userId ? "away" : "home";
    const pendingCpuSubs = extraTimeSubsRef.current.filter((s: any) => s.team === cpuSide);
    if (pendingCpuSubs.length > 0) {
      const xi = [...oppXIRef.current];
      const made: any[] = [];
      for (const s of pendingCpuSubs) {
        const outIndex = xi.findIndex((p: any) => p?.id === (s.playerOutId ?? s.outId));
        const incoming = oppBenchRef.current.find((p: any) => p?.id === (s.playerInId ?? s.inId));
        if (outIndex < 0 || !incoming) continue;
        const outgoing = xi[outIndex];
        xi[outIndex] = incoming;
        oppBenchRef.current = oppBenchRef.current.filter((p: any) => p.id !== incoming.id);
        made.push({
          minute: Number(s.minute) || 0,
          team: cpuSide,
          inName: incoming.name,
          outName: outgoing.name,
          playerInId: incoming.id,
          playerOutId: outgoing.id,
        });
      }
      if (made.length > 0) {
        oppXIRef.current = xi;
        const existingKeys = new Set(
          (oppSubsDoneRef.current || []).map(
            (s: any) => `${s.minute}|${s.playerOutId ?? s.outId}|${s.playerInId ?? s.inId}`,
          ),
        );
        oppSubsDoneRef.current = [
          ...(oppSubsDoneRef.current || []),
          ...made.filter((s) => !existingKeys.has(`${s.minute}|${s.playerOutId}|${s.playerInId}`)),
        ];
        setSubFeed((prev) => [...made.slice().reverse(), ...prev]);
      }
    }

    // Add all extra time events to feed
    setFeed((prev) => [...prev, ...extraTimeEventsRef.current]);

    // Set final extra time scores based on actual events
    const etHomeGoals = extraTimeEventsRef.current.filter(
      (e) => e.team === "home" && isGoalEventType(e.type),
    ).length;
    const etAwayGoals = extraTimeEventsRef.current.filter(
      (e) => e.team === "away" && isGoalEventType(e.type),
    ).length;
    // handleExtraTimeFinished lee los refs, no el estado: sin esto el
    // salto de prórroga decidía con el marcador parcial de antes.
    extraTimeHomeScoreRef.current = etHomeGoals;
    extraTimeAwayScoreRef.current = etAwayGoals;
    setExtraTimeHomeScore(etHomeGoals);
    setExtraTimeAwayScore(etAwayGoals);

    console.log(
      `Skip extra time: ET scores - Home: ${etHomeGoals}, Away: ${etAwayGoals}, Total Home: ${homeScore + etHomeGoals}, Total Away: ${awayScore + etAwayGoals}`,
    );

    setMinute(120);
    handleExtraTimeFinished();
  }

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      clockRunIdRef.current += 1;
      if (clockTimeoutRef.current !== null) {
        window.clearTimeout(clockTimeoutRef.current);
      }
      if (momentTimerRef.current !== null) window.clearTimeout(momentTimerRef.current);
    };
  }, []);

  // This effect must stay above the early return below: hooks cannot be conditional.
  // The decision itself is calculated later in the render and exposed via the ref.
  liveCoachDecisionRef.current = null;
  useEffect(() => {
    const decision = liveCoachDecisionRef.current;
    if (!decision || pendingCoachDecisionRef.current) return;
    if (phase !== "playing" && phase !== "extra_time") return;
    if (liveMoment || pendingPenalty || pausedRef.current) return;

    pendingCoachDecisionRef.current = decision;
    setPendingCoachDecision(decision);
    pauseMatch("coach");
  });

  if (!save || !fixtureRef.current) return null;
  const fixture = fixtureRef.current;
  const home = teamById(fixture.homeId);
  const away = teamById(fixture.awayId);
  const matchTeamColors = resolveMatchTeamColors(home, away);
  const myId = save.myTeamId || "";
  const isHome = fixture.homeId === myId;
  const isMe = (id: string) => id === myId;
  const injuries = fixture.result?.injuries ?? [];
  const savedFormations = save.formations ?? {};
  const savedLineups = save.lineups ?? {};

  // The preview must never fail just because a legacy save contains an
  // incomplete/missing squad. Keep rendering the match and fall back to an
  // empty squad when the store data is malformed.
  const safeGetSimSquad = (teamId: string) => {
    try {
      const squad = getSimSquad(teamId);
      return Array.isArray(squad) ? squad : [];
    } catch (error) {
      console.error("Error loading squad for MatchPage:", { teamId, error });
      return [];
    }
  };

  const homeSquad = safeGetSimSquad(fixture.homeId);
  const awaySquad = safeGetSimSquad(fixture.awayId);

  // Rival lineup is computed only once per fixture (and then mutated by the CPU
  // substitutions), so the mini pitch always shows who is actually on the pitch.
  const oppId = isMe(fixture.homeId) ? fixture.awayId : fixture.homeId;
  if (!oppCacheRef.current || oppCacheRef.current.key !== `${fixture.id}:${oppId}`) {
    let oppPlayers: any[] = [];
    let oppFmt: FormationName = DEFAULT_FORMATION;

    try {
      const generated = getStartersWithFormation(save, oppId, {
        randomFormation: true,
      });
      oppPlayers = Array.isArray(generated?.players) ? generated.players : [];
      oppFmt = normalizeFormation(generated?.formation);
    } catch (error) {
      console.error("Error generating rival lineup in MatchPage:", {
        fixtureId: fixture.id,
        oppId,
        error,
      });
      // Safe fallback: use the current squad, without asking the CPU lineup
      // generator to process a possibly inconsistent legacy save.
      oppPlayers = safeGetSimSquad(oppId).slice(0, 11);
      oppFmt = DEFAULT_FORMATION;
    }

    const oppSide = fixture.homeId === oppId ? "home" : "away";
    const storedOppLineup = normalizeLiveArray(
      phase !== "preview" ? fixture.result?.[oppSide === "home" ? "homeLineup" : "awayLineup"] : [],
    );
    const storedOppPlayers = storedOppLineup
      .map((p: any) => (typeof p === "string" ? playerById(p) : p))
      .filter(Boolean);
    if (oppPlayers.length === 0 && storedOppPlayers.length > 0) {
      oppPlayers = storedOppPlayers.slice(0, 11);
    }

    oppXIRef.current = oppPlayers;
    const oppSquad = safeGetSimSquad(oppId);
    const onPitchIds = new Set(oppPlayers.map((p: any) => p.id));
    const currentDate = usePlayersStore.getState().currentDate;
    oppBenchRef.current = oppSquad
      .filter(
        (p: any) =>
          !onPitchIds.has(p.id) && (!currentDate || !isPlayerInjuredAtDate(p, currentDate)),
      )
      .sort((a: any, b: any) => b.rating - a.rating)
      .slice(0, 12);
    oppCacheRef.current = { key: `${fixture.id}:${oppId}`, formation: oppFmt };
    const storedOppSubs = mergeMatchSubstitutions(fixture.result)
      .filter((sb: any) => sb.team === (fixture.homeId === oppId ? "home" : "away"))
      .map((sb: any) => ({
        minute: sb.minute,
        outId: sb.playerOutId ?? sb.outId,
        inId: sb.playerInId ?? sb.inId,
      }));
    oppPlanRef.current = storedOppSubs.length > 0 ? storedOppSubs : [];
  }
  const oppFormation = normalizeFormation(oppCacheRef.current?.formation);

  // Determine home team lineup and formation
  let homeLineup: any[] = [];
  let homeFormation: any = "Táctica 4-4-2";

  if (isMe(fixture.homeId)) {
    // User's team - use temporary lineup if available, otherwise use global
    const liveIds = phase !== "preview" && myXI.length > 0 ? myXI : null;
    const homeLineupIdsRaw = liveIds || matchLineup || savedLineups[fixture.homeId] || [];
    const homeLineupIds = Array.isArray(homeLineupIdsRaw) ? homeLineupIdsRaw : [];
    homeLineup = homeLineupIds
      .slice(0, 11)
      .map((id) => (id ? (homeSquad.find((p) => p.id === id) ?? null) : null));
    if (homeLineup.length < 11 && phase !== "preview") {
      const storedHome = normalizeLiveArray(fixture.result?.homeLineup);
      if (storedHome.length > 0) {
        homeLineup = storedHome
          .slice(0, 11)
          .map((p: any) =>
            typeof p === "string" ? (p ? (playerById(p) ?? null) : null) : (p ?? null),
          );
      }
    }
    homeFormation =
      (phase !== "preview" && liveFormation) ||
      matchFormation ||
      savedFormations[fixture.homeId] ||
      DEFAULT_FORMATION;
    homeFormation = normalizeFormation(homeFormation);
  } else {
    homeLineup = oppXIRef.current;
    homeFormation = oppFormation;
  }

  // Determine away team lineup and formation
  let awayLineup: any[] = [];
  let awayFormation: any = "Táctica 4-4-2";

  if (isMe(fixture.awayId)) {
    // User's team - use temporary lineup if available, otherwise use global
    const liveIdsAway = phase !== "preview" && myXI.length > 0 ? myXI : null;
    const awayLineupIdsRaw = liveIdsAway || matchLineup || savedLineups[fixture.awayId] || [];
    const awayLineupIds = Array.isArray(awayLineupIdsRaw) ? awayLineupIdsRaw : [];
    awayLineup = awayLineupIds
      .slice(0, 11)
      .map((id) => (id ? (awaySquad.find((p) => p.id === id) ?? null) : null));
    if (awayLineup.length < 11 && phase !== "preview") {
      const storedAway = normalizeLiveArray(fixture.result?.awayLineup);
      if (storedAway.length > 0) {
        awayLineup = storedAway
          .slice(0, 11)
          .map((p: any) =>
            typeof p === "string" ? (p ? (playerById(p) ?? null) : null) : (p ?? null),
          );
      }
    }
    awayFormation =
      (phase !== "preview" && liveFormation) ||
      matchFormation ||
      savedFormations[fixture.awayId] ||
      DEFAULT_FORMATION;
    awayFormation = normalizeFormation(awayFormation);
  } else {
    awayLineup = oppXIRef.current;
    awayFormation = oppFormation;
  }

  // Check if user's lineup is complete (11 players)
  const userLineup = isMe(fixture.homeId) ? homeLineup : awayLineup;
  const isUserLineupComplete = userLineup.length === 11;

  // Round names mapping for cup matches
  const roundNames: Record<string, string> = {
    R32: "Treintaidosavos",
    R16: "Dieciseisavos",
    Octavos: "Octavos de Final",
    QF: "Cuartos de Final",
    SF: "Semifinales",
    Final: "Final",
  };

  // Determine header text based on match type. In Europa/Conference,
  // `fixture.matchday` is the absolute UEFA calendar offset (e.g. 78), not
  // the competition round. The public label must use md1..md8 / playoff /
  // knockout instead of exposing that internal day counter.
  const europeanRoundLabel = (round: string | undefined, fallback: number | undefined) => {
    const rawRound = String(round ?? "").trim();
    const matchdayMatch =
      rawRound.match(/^(?:md|matchday|jornada)\s*[-_ ]?(\d+)$/i) ??
      rawRound.match(/^jornada\s+(\d+)$/i);
    if (matchdayMatch) return `Jornada ${matchdayMatch[1]}`;

    const leg = /leg\s*1|ida/i.test(rawRound)
      ? " · Ida"
      : /leg\s*2|vuelta/i.test(rawRound)
        ? " · Vuelta"
        : "";
    if (/play.?off/i.test(rawRound)) return `Playoff${leg}`;
    if (/^(r32|round.?of.?32|treintaidosavos)/i.test(rawRound)) return `Treintaidosavos${leg}`;
    if (/^(r16|round.?of.?16|octavos)/i.test(rawRound)) return `Octavos${leg}`;
    if (/^(qf|quarter.?final|cuartos)/i.test(rawRound)) return `Cuartos${leg}`;
    if (/^(sf|semi.?final|semifinales)/i.test(rawRound)) return `Semifinales${leg}`;
    if (/^final$/i.test(rawRound)) return "Final";

    // UCL/UEL calendar offsets can be much larger than the competition's actual
    // matchday (e.g. day 76). Only values 1–8 are valid league-phase matchdays.
    const fallbackDay = Number(fallback);
    if (Number.isFinite(fallbackDay) && fallbackDay >= 1 && fallbackDay <= 8)
      return `Jornada ${fallbackDay}`;
    if (Number.isFinite(fallbackDay) && fallbackDay > 8) return "Fase eliminatoria";
    return rawRound || "Competición europea";
  };

  // Fase L/continental con su nombre real («Supercopa de España»,
  // «Copa Libertadores»…): sin esto se pintaban «Champions League» en
  // entrada normal y «Copa Nacional» en entrada directa.
  const headerText =
    faseLFixtureLabel(fixture) ??
    (matchType === "CUP"
      ? fixture.promotionPlayoff
        ? `${fixture.promotionPlayoff.stage === "survival" ? "Playoff de permanencia" : "Playoff de ascenso"} · ${fixture.round || (fixture.promotionPlayoff.leg === 1 ? "Ida" : "Vuelta")}`
        : `Copa Nacional · ${cupRound || fixture.round || ""}`
      : isEuropeanFixture(fixture)
        ? `${europeanCompetitionOf(fixture) === "uel" ? "Europa League" : "Conference League"} · ${europeanRoundLabel(fixture.round, fixture.matchday)}`
        : matchType === "UCL"
          ? `Champions League · ${europeanRoundLabel(fixture.round, fixture.matchday)}`
          : fixture.phaseLabel && fixture.phaseId !== "regular"
            ? `${fixture.phaseLabel} · Jornada ${fixture.matchday}`
            : `Liga · Jornada ${fixture.matchday}`);

  // Marcador original; adaptación imprescindible: las competiciones nuevas
  // (Libertadores/Sudamericana/AFC/Concacaf/supercopas/Intercontinental) se
  // nombran con su etiqueta real ya existente en vez de «Liga»/copa nacional.
  const scorebarFaseLName = faseLFixtureLabel(fixture)?.split(" · ")[0] ?? null;
  const scorebarCompetitionKey = (() => {
    const key = String(currentMatchCompetition() ?? "league").toLowerCase();
    if (matchType === "UCL" || key === "ucl") return "ucl";
    if (key === "uel") return "uel";
    if (key === "uecl") return "uecl";
    if (["libertadores", "sudamericana", "afc"].includes(key)) return key;
    if (matchType === "CUP" || key === "cup") return "cup";
    return "league";
  })();
  const scorebarCompetitionName =
    scorebarFaseLName ??
    (scorebarCompetitionKey === "ucl"
      ? "Champions League"
      : scorebarCompetitionKey === "uel"
        ? "Europa League"
        : scorebarCompetitionKey === "uecl"
          ? "Conference League"
          : scorebarCompetitionKey === "cup"
            ? getNationalCup(LEAGUES[home.league as LeagueId]?.country).name
            : LEAGUES[home.league as LeagueId]?.name || "Liga");
  // Solo logo real si la competición lo tiene mapeado; una supercopa o la
  // Concacaf no deben heredar el logo de la copa nacional por llevar «copa»
  // en el nombre: el marcador original cae entonces a su trofeo genérico.
  const scorebarCompetitionInfo = scorebarFaseLName
    ? ["libertadores", "sudamericana", "afc"].includes(scorebarCompetitionKey)
      ? getCompetitionLogo(scorebarCompetitionKey, LEAGUES[home.league as LeagueId]?.country)
      : null
    : getCompetitionLogo(scorebarCompetitionKey, LEAGUES[home.league as LeagueId]?.country);
  const scorebarCompetitionLogo = scorebarCompetitionInfo?.logo ?? null;

  const getVacantSlots = (
    side: "home" | "away",
    lineup: any[],
  ): Record<number, "injury" | "red"> => {
    const result: Record<number, "injury" | "red"> = {};
    const isUserSide = side === mySideOf(fixture);
    const initialRaw =
      isUserSide && initialMyXIRef.current.length
        ? initialMyXIRef.current
        : side === "home"
          ? (fixture.result?.homeStartingLineup ?? fixture.result?.homeLineup)
          : (fixture.result?.awayStartingLineup ?? fixture.result?.awayLineup);
    const initialIds = Array.isArray(initialRaw)
      ? initialRaw
          .map((entry: any) => (typeof entry === "string" ? entry : (entry?.id ?? "")))
          .slice(0, 11)
      : [];
    for (let index = 0; index < lineup.length; index++) {
      if (lineup[index]) continue;
      const initialId = String(initialIds[index] ?? "");
      const redInUserSlot =
        isUserSide &&
        Object.values(goneSlotIndexesRef.current).some((slot) => Number(slot) === index);
      const redAlreadyPlayed = playedCardsRef.current.some(
        (card: any) =>
          card.team === side &&
          Number(card.minute ?? 0) <= minute &&
          isExpulsionCard(card) &&
          (!initialId || card.playerId === initialId),
      );
      if (redInUserSlot || redAlreadyPlayed) {
        result[index] = "red";
        continue;
      }
      const injuryAlreadyOccurred = injuries.some(
        (injury: any) =>
          injury.team === side &&
          Number(injury.minute ?? 60) <= minute &&
          (!initialId || injury.playerId === initialId),
      );
      const pendingInjurySlot =
        isUserSide &&
        Object.entries(pendingForcedInjurySlotsRef.current).some(
          ([id, slot]) =>
            Number(slot) === index &&
            Number(injuries.find((x: any) => x.playerId === id)?.minute ?? 60) <= minute,
        );
      if (injuryAlreadyOccurred || pendingInjurySlot) result[index] = "injury";
    }
    return result;
  };

  const liveMinuteLabel =
    phase === "preview"
      ? ""
      : phase === "penalty_order"
        ? "PEN"
        : phase === "penalties"
          ? "PEN"
          : phase === "done"
            ? "FINAL"
            : (clockLabelOverride ?? `${minute}'`);
  const matchScorebug = (() => {
    if (phase === "preview") return "– : –";
    const result = fixtureRef.current?.result;
    const finalHome =
      Number(result?.homeGoals ?? homeScore) + Number(result?.extraTime?.homeGoals ?? 0);
    const finalAway =
      Number(result?.awayGoals ?? awayScore) + Number(result?.extraTime?.awayGoals ?? 0);
    if (phase === "done" && result?.penalties) {
      return `${finalHome} (${result.penalties.homeGoals}) : (${result.penalties.awayGoals}) ${finalAway}`;
    }
    if (phase === "penalties") {
      return `${homeScore + extraTimeHomeScore} (${penaltyHomeScore}) : (${penaltyAwayScore}) ${awayScore + extraTimeAwayScore}`;
    }
    return `${phase === "done" ? finalHome : homeScore + extraTimeHomeScore} : ${phase === "done" ? finalAway : awayScore + extraTimeAwayScore}`;
  })();

  const liveStoppageBase =
    stoppagePeriodRef.current === "firstHalf"
      ? 45
      : stoppagePeriodRef.current === "secondHalf"
        ? 90
        : stoppagePeriodRef.current === "extraFirstHalf"
          ? 105
          : stoppagePeriodRef.current === "extraSecondHalf"
            ? 120
            : null;
  const currentStoppageElapsedMinute =
    liveStoppageBase !== null && stoppageElapsedRef.current > 0
      ? liveStoppageBase + stoppageElapsedRef.current
      : minute;
  const timelineMinute = Math.max(
    currentStoppageElapsedMinute,
    minute,
    phase === "done"
      ? fixture.result?.extraTime
        ? 120 + Math.max(0, Number(fixture.result?.stoppageTime?.extraSecondHalf) || 0)
        : 90 + Math.max(0, Number(fixture.result?.stoppageTime?.secondHalf) || 0)
      : 0,
    ...feed
      .filter((event: any) => event.type !== "penalty")
      .map((event: any) => Number(event.minute) || 0),
    ...cardFeed.map((event: any) => Number(event.minute) || 0),
    ...highlightFeed.map((event: any) => Number(event.minute) || 0),
    ...subFeed.map((event: any) => Number(event.minute) || 0),
    ...keyMoments.map((event: any) => Number(event.minute) || 0),
  );

  // Build a data-backed editorial preview only before kickoff. It reads the
  // career's real previous results, standings and registered tactical setups;
  // it does not simulate or mutate any match data.
  const matchPreviewAnalysis =
    phase === "preview"
      ? buildMatchPreviewAnalysis({
          save,
          fixture,
          home,
          away,
          homeFormation,
          awayFormation,
          competitionLabel: headerText,
          homePlayers: homeLineup.filter(Boolean),
          awayPlayers: awayLineup.filter(Boolean),
        })
      : null;

  const coachDiff = isHome ? homeScore - awayScore : awayScore - homeScore;
  const coachDecisionCoolingDown =
    !!lastCoachDecisionRef.current && minute - lastCoachDecisionRef.current.minute < 10;
  const liveCoachDecision =
    (phase === "playing" || phase === "extra_time") &&
    !coachDecisionCoolingDown &&
    !pendingCoachDecision
      ? buildCoachDecision({
          minute,
          homeScore,
          awayScore,
          userSide: isHome ? "home" : "away",
          userTeamName: home && away ? (isHome ? home.name : away.name) : "Tu equipo",
          opponentName: home && away ? (isHome ? away.name : home.name) : "el rival",
          momentum,
          avgStamina: currentAvgStamina(),
          tacticalSystem: activeTactics.system,
          lastDecisionKind: lastCoachDecisionRef.current?.kind as any,
        })
      : null;
  // Updated during render; the unconditional effect above reads this after commit.
  liveCoachDecisionRef.current = liveCoachDecision;

  return (
    <div
      className={`match-screen match-phase-${phase} w-full max-w-[1680px] mx-auto px-2 py-3 sm:px-4 md:px-5 xl:px-6 ${phase === "playing" ? "pb-24 md:pb-8" : "pb-6"}`}
      data-match-phase={phase}
    >
      {/* Marcador compacto durante el encuentro. El resumen final ocupa su lugar al terminar. */}
      {phase !== "done" && phase !== "preview" && <div className="match-scorebar sticky top-2 z-40 mb-3 flex justify-center">
        <div className="tv-scorebug flex w-full max-w-4xl items-stretch overflow-hidden rounded-xl">
          <div className="tv-scorebug-comp flex max-w-[2.8rem] shrink-0 items-center gap-2 px-2 sm:max-w-[13rem] sm:px-3">
            {scorebarCompetitionLogo ? (
              <img
                src={scorebarCompetitionLogo}
                alt={scorebarCompetitionName}
                className="h-6 w-6 shrink-0 object-contain sm:h-7 sm:w-7"
              />
            ) : (
              <LeagueLogo
                league={scorebarCompetitionName}
                size="sm"
                className="h-6 w-6 shrink-0 sm:h-7 sm:w-7"
                fallback={<Trophy className="h-4 w-4 shrink-0" aria-hidden="true" />}
              />
            )}
            <span className="hidden max-w-[9rem] truncate text-[0.58rem] font-black uppercase tracking-[0.1em] sm:block">
              {scorebarCompetitionName}
            </span>
          </div>
          <div className="match-score-team flex min-w-0 flex-1 items-center justify-end gap-1.5 px-1.5 py-1.5 sm:gap-2 sm:px-3" style={{ boxShadow: `inset 0 -2px 0 ${matchTeamColors.homeColor}` }}>
            <span className="max-w-[4.2rem] truncate text-[0.62rem] font-extrabold uppercase tracking-wide text-right sm:max-w-[7rem] sm:text-xs">{home.short}</span>
            <TeamLogo teamName={home.name} leagueName={getLeagueName(home.league)} size={19} />
          </div>
          <div className={`tv-scorebug-score scoreline flex shrink-0 items-center whitespace-nowrap px-2 text-sm font-black tabular-nums sm:px-3 sm:text-lg ${phase === "penalties" || (phase === "done" && fixtureRef.current?.result?.penalties) ? "match-score-penalties" : ""}`}>
            {matchScorebug}
          </div>
          <div className="match-score-team flex min-w-0 flex-1 items-center gap-1.5 px-1.5 py-1.5 sm:gap-2 sm:px-3" style={{ boxShadow: `inset 0 -2px 0 ${matchTeamColors.awayColor}` }}>
            <TeamLogo teamName={away.name} leagueName={getLeagueName(away.league)} size={19} />
            <span className="max-w-[4.2rem] truncate text-[0.62rem] font-extrabold uppercase tracking-wide sm:max-w-[7rem] sm:text-xs">{away.short}</span>
          </div>
          <div className="tv-scorebug-clock flex shrink-0 items-center gap-1 px-1.5 scoreline text-xs font-black tabular-nums sm:gap-1.5 sm:px-2.5 sm:text-sm">
            {phase !== "preview" && phase !== "done" && <span className="tv-live-dot" aria-hidden />}
            <span className="w-8 text-right sm:w-10">{liveMinuteLabel}</span>
          </div>
        </div>
      </div>}

      {phase === "preview" && (
        <MatchIntroPanel
          competition={headerText}
          home={{
            name: home.name,
            short: home.short,
            leagueName: getLeagueName(home.league),
            formation: homeFormation,
          }}
          away={{
            name: away.name,
            short: away.short,
            leagueName: getLeagueName(away.league),
            formation: awayFormation,
          }}
          homeColor={matchTeamColors.homeColor}
          awayColor={matchTeamColors.awayColor}
          analysis={matchPreviewAnalysis!}
        />
      )}
      {phase === "done" && (
        <MatchFinalSummary
          competition={headerText}
          home={{
            name: home.name,
            short: home.short,
            leagueName: getLeagueName(home.league),
            formation: homeFormation,
          }}
          away={{
            name: away.name,
            short: away.short,
            leagueName: getLeagueName(away.league),
            formation: awayFormation,
          }}
          homeScore={
            Number(fixture.result?.homeGoals ?? homeScore) +
            Number(fixture.result?.extraTime?.homeGoals ?? 0)
          }
          awayScore={
            Number(fixture.result?.awayGoals ?? awayScore) +
            Number(fixture.result?.extraTime?.awayGoals ?? 0)
          }
          homeColor={matchTeamColors.homeColor}
          awayColor={matchTeamColors.awayColor}
          result={fixture.result}
          goalEvents={[
            ...feed,
            ...((fixture.result?.extraTime?.events ?? []) as any[]).map((event: any) =>
              markExtraTimeEvent(event),
            ),
          ]}
          timelineEvents={[
            ...feed.map((event: any) => ({
              ...event,
              kind: "goal",
              playerName: event.scorerName ?? event.playerName,
            })),
            ...((fixture.result?.extraTime?.events ?? []) as any[]).map((event: any) => ({
              ...markExtraTimeEvent(event),
              kind: "goal",
              playerName: event.scorerName ?? event.playerName,
            })),
            ...cardFeed.map((event: any) => ({
              ...event,
              kind: "card",
              type: event.cardType === "red" || event.isSecondYellow ? "red_card" : "yellow_card",
            })),
            ...((fixture.result as any)?.cards ?? []).map((event: any) => ({
              ...event,
              kind: "card",
              type: event.cardType === "red" || event.isSecondYellow ? "red_card" : "yellow_card",
            })),
            ...highlightFeed.map((event: any) => ({ ...event, kind: "highlight" })),
            ...((fixture.result as any)?.highlights ?? []).map((event: any) => ({
              ...event,
              kind: "highlight",
            })),
            ...subFeed.map((event: any) => ({ ...event, kind: "substitution" })),
            ...((fixture.result as any)?.substitutions ?? []).map((event: any) => ({
              ...event,
              kind: "substitution",
            })),
            ...keyMoments.map((event: any) => ({
              ...event,
              kind: "moment",
              team: event.teamSide ?? event.team,
            })),
          ]}
        />
      )}
      {(phase === "playing" || phase === "extra_time" || phase === "penalties") && (
        <div className="match-live-strip mb-3 grid gap-2.5">
          <LiveCommentary
            latest={commentaryEntries[0] ?? null}
            entries={commentaryEntries.slice(0, 4)}
            compact
            homeTeam={{ name: home.name, leagueName: getLeagueName(home.league) }}
            awayTeam={{ name: away.name, leagueName: getLeagueName(away.league) }}
          />
        </div>
      )}

      {phase === "penalty_order" && pendingPenaltyShootout && (
        <section className="mx-auto mb-5 w-full max-w-2xl rounded-2xl border border-border/70 bg-card/90 p-4 shadow-xl sm:p-6">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <p className="text-[0.65rem] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                Tanda de penaltis
              </p>
              <h2 className="mt-1 text-xl font-black">Elige el orden de los lanzadores</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Organiza quién lanzará cada penalti. Puedes cambiar el orden antes de empezar.
              </p>
            </div>
            <span className="rounded-lg bg-muted px-2.5 py-1 text-xs font-bold">
              {penaltyOrderIds.length} jugadores
            </span>
          </div>
          <div className="space-y-2">
            {penaltyOrderIds.map((id, index) => {
              const player = pendingPenaltyShootout.userIsHome
                ? pendingPenaltyShootout.homeXI.find((p) => p.id === id)
                : pendingPenaltyShootout.awayXI.find((p) => p.id === id);
              if (!player) return null;
              return (
                <div
                  key={id}
                  className="flex items-center gap-3 rounded-xl border border-border/60 bg-background/70 px-3 py-2"
                >
                  <span className="w-7 text-center text-sm font-black tabular-nums text-muted-foreground">
                    {index + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-bold">{player.name}</div>
                    <div className="text-[0.68rem] text-muted-foreground">
                      {Array.isArray(player.positions)
                        ? player.positions.slice(0, 2).join(" / ")
                        : "Jugador"}
                    </div>
                  </div>
                  <span className="text-xs font-semibold text-muted-foreground">
                    {player.attributes?.SHO ?? player.rating ?? "—"}
                  </span>
                  <button
                    type="button"
                    aria-label={`Subir a ${player.name}`}
                    disabled={index === 0}
                    onClick={() => movePenaltyTaker(index, -1)}
                    className="rounded-lg border border-border p-2 text-muted-foreground transition hover:bg-muted disabled:opacity-25"
                  >
                    <ChevronUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Bajar a ${player.name}`}
                    disabled={index === penaltyOrderIds.length - 1}
                    onClick={() => movePenaltyTaker(index, 1)}
                    className="rounded-lg border border-border p-2 text-muted-foreground transition hover:bg-muted disabled:opacity-25"
                  >
                    <ChevronDown className="h-4 w-4" />
                  </button>
                </div>
              );
            })}
          </div>
          <div className="mt-5 flex justify-end">
            <button
              type="button"
              onClick={confirmPenaltyOrder}
              disabled={penaltyOrderIds.length === 0}
              className={btnPrimary}
            >
              Comenzar tanda
            </button>
          </div>
        </section>
      )}

      <div className="match-main-grid grid items-start gap-3.5 xl:grid-cols-[minmax(0,1.55fr)_minmax(320px,0.88fr)] 2xl:gap-4">
        <div className="min-w-0 space-y-3">
          <div className="match-pitch-panel panel-glow p-3 sm:p-4 xl:p-4">
            <div className="match-section-head mb-3 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[0.58rem] font-extrabold uppercase tracking-[0.18em] text-muted-foreground">
                  {phase === "preview"
                    ? "Centro táctico"
                    : phase === "done"
                      ? "Informe del encuentro"
                      : "Centro del partido"}
                </div>
                <h2 className="mt-0.5 truncate text-sm font-extrabold sm:text-base">
                  {phase === "preview"
                    ? "Alineaciones previstas"
                    : phase === "done"
                      ? "Alineaciones del encuentro"
                      : "Alineaciones en directo"}
                </h2>
                <div className="mt-0.5 truncate text-[0.58rem] font-semibold text-muted-foreground sm:hidden">
                  {headerText}
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <span className="chip hidden sm:inline-flex">FORMACIONES</span>
                <span
                  className={`match-phase-pill ${phase === "playing" || phase === "extra_time" ? "is-live" : phase === "done" ? "is-done" : ""}`}
                >
                  {phase === "preview"
                    ? "PREVIA"
                    : phase === "playing"
                      ? "EN JUEGO"
                      : phase === "extra_time"
                        ? "PRÓRROGA"
                        : phase === "penalty_order" || phase === "penalties"
                          ? "PENALTIS"
                          : "FINAL"}
                </span>
              </div>
            </div>

            <div className="match-pitches-grid grid grid-cols-[minmax(0,1fr)_34px_minmax(0,1fr)] items-start gap-1.5 text-center sm:gap-3">
              <div className="match-team-pitch min-w-0 flex flex-col items-center gap-2 rounded-xl border border-border/60 bg-background/30 p-2 sm:p-3">
                <div className="match-team-title flex w-full min-w-0 items-center justify-center gap-1.5 sm:gap-2">
                  <TeamLogo
                    teamName={home.name}
                    leagueName={getLeagueName(home.league)}
                    size={25}
                  />
                  <div className="min-w-0 text-left">
                    <div className="truncate text-[0.66rem] font-black leading-tight sm:text-sm">
                      {home.name}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1 text-[0.55rem] text-muted-foreground sm:text-[0.62rem]">
                      <LeagueLogo league={LEAGUES[home.league]?.name || ""} size="sm" />
                      <CountryFlag country={LEAGUES[home.league]?.country || ""} />
                      <span className="truncate">{homeFormation.replace("Táctica ", "")}</span>
                    </div>
                  </div>
                </div>
                <MiniPitch
                  startingXI={homeLineup}
                  formation={homeFormation}
                  teamId={fixture.homeId}
                  className="match-pitch-canvas mt-0.5"
                  compact
                  cards={cardFeed.filter((c) => c.team === "home")}
                  goals={feed}
                  assists={feed}
                  mvp={phase === "done" ? fixture.result?.mvp?.playerId : undefined}
                  substitutions={subFeed.filter((s: any) => s.team === "home")}
                  injuries={injuries}
                  currentMinute={minute}
                  revealAllInjuries={phase === "done"}
                  vacantSlots={getVacantSlots("home", homeLineup)}
                  stamina={isHome ? stamina : {}}
                  onPlayerSelect={
                    phase === "preview" || phase === "done"
                      ? (player) => setSelectedMatchPlayer({ player, side: "home" })
                      : undefined
                  }
                />
              </div>
              <div
                className="match-pitch-versus flex h-full min-h-20 items-center justify-center pt-12 sm:pt-16"
                aria-hidden="true"
              >
                <span className="rounded-full border border-border/70 bg-card/90 px-1.5 py-1 text-[0.55rem] font-black uppercase tracking-wider text-muted-foreground shadow-sm sm:px-2 sm:text-[0.62rem]">
                  VS
                </span>
              </div>
              <div className="match-team-pitch min-w-0 flex flex-col items-center gap-2 rounded-xl border border-border/60 bg-background/30 p-2 sm:p-3">
                <div className="match-team-title flex w-full min-w-0 items-center justify-center gap-1.5 sm:gap-2">
                  <TeamLogo
                    teamName={away.name}
                    leagueName={getLeagueName(away.league)}
                    size={25}
                  />
                  <div className="min-w-0 text-left">
                    <div className="truncate text-[0.66rem] font-black leading-tight sm:text-sm">
                      {away.name}
                    </div>
                    <div className="mt-0.5 flex items-center gap-1 text-[0.55rem] text-muted-foreground sm:text-[0.62rem]">
                      <LeagueLogo league={LEAGUES[away.league]?.name || ""} size="sm" />
                      <CountryFlag country={LEAGUES[away.league]?.country || ""} />
                      <span className="truncate">{awayFormation.replace("Táctica ", "")}</span>
                    </div>
                  </div>
                </div>
                <MiniPitch
                  startingXI={awayLineup}
                  formation={awayFormation}
                  teamId={fixture.awayId}
                  className="match-pitch-canvas mt-0.5"
                  compact
                  cards={cardFeed.filter((c) => c.team === "away")}
                  goals={feed}
                  assists={feed}
                  mvp={phase === "done" ? fixture.result?.mvp?.playerId : undefined}
                  substitutions={subFeed.filter((s: any) => s.team === "away")}
                  injuries={injuries}
                  currentMinute={minute}
                  revealAllInjuries={phase === "done"}
                  vacantSlots={getVacantSlots("away", awayLineup)}
                  stamina={!isHome ? stamina : {}}
                  onPlayerSelect={
                    phase === "preview" || phase === "done"
                      ? (player) => setSelectedMatchPlayer({ player, side: "away" })
                      : undefined
                  }
                />
              </div>
            </div>

            {phase !== "preview" && (
              <div className="match-minute-track mt-3 h-1.5 overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full bg-primary transition-all"
                  style={{ width: `${(minute / (phase === "extra_time" ? 120 : 90)) * 100}%` }}
                />
              </div>
            )}

            <div className="match-control-dock mt-3 flex flex-wrap items-center justify-center gap-1.5 border-t border-border/60 pt-3">
              {phase === "preview" && (
                <>
                  <button
                    onClick={() =>
                      navigate({
                        to: "/lineup",
                        state: {
                          fromMatch: true,
                          matchType,
                          cupRound,
                          fixtureId: fixture.id,
                        } as any,
                      })
                    }
                    className={btnSecondary}
                  >
                    <ClipboardList className="h-4 w-4" /> Editar alineación
                  </button>
                  <button
                    onClick={() => startMatch(false)}
                    disabled={!isUserLineupComplete}
                    className={
                      isUserLineupComplete
                        ? btnPrimary
                        : `${btnSecondary} opacity-40 pointer-events-none`
                    }
                  >
                    {isUserLineupComplete ? "INICIAR PARTIDO" : "ALINEACIÓN INCOMPLETA"}
                  </button>
                  <button
                    onClick={() => startMatch(true)}
                    disabled={!isUserLineupComplete}
                    className={
                      isUserLineupComplete
                        ? btnSecondary
                        : `${btnSecondary} opacity-40 pointer-events-none`
                    }
                  >
                    <FastForward className="h-4 w-4" /> SALTAR AL FINAL
                  </button>
                </>
              )}
              {phase === "playing" && (
                <div className="w-full space-y-2">
                  <div className="flex flex-wrap items-center justify-center gap-1.5">
                    <div className={segmentBase}>
                      {[1, 2, 4].map((value) => (
                        <button
                          key={value}
                          onClick={() => {
                            speedRef.current = value;
                            setSpeed(value);
                          }}
                          className={segmentItem(speed === value)}
                        >
                          {value}x
                        </button>
                      ))}
                    </div>
                    <button
                      onClick={() => {
                        if (!isPaused) {
                          pauseMatch("manual");
                          return;
                        }
                        // An active moment must be acknowledged in its modal. If
                        // the modal has disappeared but the pause reason remains,
                        // recover the saved scene (or resume the clock) instead of
                        // leaving the only visible control disabled forever.
                        if (pauseReason === "moment" && !liveMoment && !pendingPenalty) {
                          if (pendingSceneRef.current) continueLiveMoment();
                          else resumeMatch();
                          return;
                        }
                        resumeMatch();
                      }}
                      className={`${isPaused ? btnPrimary : btnSecondary} px-3 py-1.5 text-xs`}
                      disabled={
                        pauseReason === "injury" ||
                        pauseReason === "coach" ||
                        pauseReason === "penalty" ||
                        (pauseReason === "moment" && (!!liveMoment || !!pendingPenalty))
                      }
                    >
                      {isPaused ? (
                        <>
                          <Play className="h-3.5 w-3.5" />{" "}
                          {pauseReason === "halftime"
                            ? "Comenzar 2ª parte"
                            : pauseReason === "et_halftime"
                              ? "Continuar prórroga"
                              : "Reanudar"}
                        </>
                      ) : (
                        <>
                          <Pause className="h-3.5 w-3.5" /> Pausar
                        </>
                      )}
                    </button>
                    <button
                      onClick={goEditLineupLive}
                      title="Cambios y tácticas"
                      className={`${btnSecondary} px-3 py-1.5 text-xs`}
                    >
                      <ClipboardList className="h-3.5 w-3.5" /> Cambios
                    </button>
                    <button onClick={skipToEnd} className={`${btnGhost} px-3 py-1.5 text-xs`}>
                      <FastForward className="h-3.5 w-3.5" /> Saltar
                    </button>
                  </div>
                </div>
              )}
              {phase === "extra_time" && (
                <div className="w-full flex flex-wrap items-center justify-center gap-2">
                  <span className={infoChip}>Prórroga</span>
                  <button
                    onClick={() => (isPaused ? resumeMatch() : pauseMatch("manual"))}
                    className={isPaused ? btnPrimary : btnSecondary}
                  >
                    {isPaused ? (
                      <>
                        <Play className="h-4 w-4" /> Reanudar
                      </>
                    ) : (
                      <>
                        <Pause className="h-4 w-4" /> Pausar
                      </>
                    )}
                  </button>
                  <button
                    onClick={goEditLineupLive}
                    title="Cambios y tácticas"
                    className={btnSecondary}
                  >
                    <ClipboardList className="h-3.5 w-3.5" /> Cambios
                  </button>
                  <button onClick={skipExtraTimeToEnd} className={btnGhost}>
                    <FastForward className="h-3.5 w-3.5" /> Saltar al final
                  </button>
                </div>
              )}
              {phase === "penalties" && (
                <button onClick={skipPenaltyShootoutToEnd} className={btnSecondary}>
                  <FastForward className="h-4 w-4" /> Saltar al final
                </button>
              )}
              {phase === "done" && (
                <>
                  {(() => {
                    // Una sola regla para todas las eliminatorias: global
                    // empatado en la vuelta (o empate en partido único)
                    // según la competición — prórroga en Europa/copa/
                    // partido único, penaltis directos en vuelta fase
                    // L/continental, tiebreak en playoffs. Antes la
                    // vuelta fase L/continental no ofrecía nada y la
                    // tanda la inventaba la progresión.
                    const result = fixtureRef.current?.result;
                    const tieResolution = result
                      ? decisiveTieResolution(
                          save,
                          fixtureRef.current,
                          Number(result.homeGoals ?? 0) +
                            Number(result.extraTime?.homeGoals ?? 0),
                          Number(result.awayGoals ?? 0) +
                            Number(result.extraTime?.awayGoals ?? 0),
                        )
                      : null;
                    const directPenalties = tieResolution === "direct-penalties";
                    const shouldShowExtraTimeButton =
                      tieResolution === "extra-time" ||
                      tieResolution === "extra-time-advantage" ||
                      directPenalties;

                    return shouldShowExtraTimeButton ? (
                      // Cup/UCL knockout match ended in draw without extra time/penalties - show edit lineup and extra time buttons
                      <div className="flex gap-2">
                        <button
                          onClick={() =>
                            navigate({
                              to: "/lineup",
                              state: {
                                fromMatch: true,
                                returningFromLineupEdit: true,
                                matchType,
                                cupRound,
                                fixtureId: fixture.id,
                              },
                            })
                          }
                          className="px-6 py-3 rounded-lg bg-card border border-border text-sm font-semibold hover:border-accent transition"
                        >
                          Editar alineación
                        </button>
                        <button
                          onClick={directPenalties ? handlePenaltyShootout : handleGoToExtraTime}
                          className="px-6 py-3 rounded-lg bg-primary text-primary-foreground font-black glow-neon hover:brightness-110 transition"
                        >
                          {directPenalties ? "Ir a penaltis" : "Ir a la prorroga"}
                        </button>
                      </div>
                    ) : (
                      // Normal match or cup match with winner/resolved - show return to season button
                      <button
                        onClick={handleReturnToSeason}
                        disabled={isSimulating}
                        className={btnPrimary}
                      >
                        {isSimulating ? "Simulando..." : "Volver a la temporada →"}
                      </button>
                    );
                  })()}
                </>
              )}
            </div>
          </div>

          {(phase === "playing" || phase === "extra_time" || phase === "done") && (
            <div className="match-postgame-grid grid items-start gap-3 lg:grid-cols-2">
              {fixture?.result?.stats &&
                (() => {
                  const acc = accumulateStats(fixture.result.stats, phase === "done" ? 90 : minute);
                  return (
                    <MatchStatsPanel
                      home={acc.home}
                      away={acc.away}
                      homeColor={matchTeamColors.homeColor}
                      awayColor={matchTeamColors.awayColor}
                    />
                  );
                })()}
              {phase === "done" &&
                (fixtureRef.current?.result?.tacticalImpact ?? fixture?.result?.tacticalImpact) && (
                  <div className="rounded-xl border border-border/70 bg-card/70 p-3 panel-glow">
                    <div className="mb-1 text-xs font-black uppercase tracking-[0.14em]">
                      Lo que dejó tu plan
                    </div>
                    <p className="mb-2 text-[0.6rem] text-muted-foreground">
                      Acciones generadas durante el encuentro.
                    </p>
                    <div className="grid grid-cols-2 gap-3">
                      {(["home", "away"] as const).map((side) => {
                        const impact = (fixtureRef.current?.result?.tacticalImpact ??
                          fixture.result.tacticalImpact)[side];
                        const label =
                          side === "home" ? (home.name ?? "Local") : (away.name ?? "Visitante");
                        const definition = TACTICAL_SYSTEMS.find(
                          (item) => item.id === impact.system,
                        );
                        return (
                          <div key={side} className="rounded-lg bg-background/60 p-2">
                            <div className="truncate text-xs font-bold">{label}</div>
                            <div className="mt-0.5 text-xs font-black text-primary">
                              {definition?.name ?? impact.system}
                            </div>
                            <div className="mt-0.5 text-[0.6rem] font-semibold text-muted-foreground">
                              {impact.mentality === "defensive"
                                ? "Mentalidad defensiva"
                                : impact.mentality === "offensive"
                                  ? "Mentalidad ofensiva"
                                  : "Mentalidad equilibrada"}{" "}
                              ·{" "}
                              {TACTICAL_GAME_STYLES.find((item) => item.id === impact.gameStyle)
                                ?.name ?? "Mixto"}
                            </div>
                            <div className="mt-2 grid grid-cols-2 gap-1 text-[0.65rem] text-muted-foreground">
                              <span>
                                Robos altos{" "}
                                <b className="text-foreground">{impact.highRecoveries}</b>
                              </span>
                              <span>
                                Contras <b className="text-foreground">{impact.counterAttacks}</b>
                              </span>
                              <span>
                                Centros <b className="text-foreground">{impact.crosses}</b>
                              </span>
                              <span>
                                Contras recibidas{" "}
                                <b className="text-foreground">{impact.counterAttacksConceded}</b>
                              </span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
              {phase === "done" && fixture?.result && (
                <PlayerRatingsPanel
                  ratings={fixture.result.ratings ?? []}
                  mvp={fixture.result.mvp}
                  homeName={fixture.homeTeam?.name ?? "Local"}
                  awayName={fixture.awayTeam?.name ?? "Visitante"}
                  homeStartingIds={getLineupPlayerIds(
                    fixture.result?.homeStartingLineup ?? fixture.result?.homeLineup,
                  )}
                  awayStartingIds={getLineupPlayerIds(
                    fixture.result?.awayStartingLineup ?? fixture.result?.awayLineup,
                  )}
                  substitutions={subFeed}
                  finalMinute={fixture.result?.extraTime ? 120 : 90}
                />
              )}
            </div>
          )}
        </div>

        <div className="match-chronicle-column min-w-0">
          <div className="match-chronicle panel p-3.5 sm:p-4 xl:sticky xl:top-16">
            <div className="mb-3 flex items-center justify-between gap-3 border-b border-border/60 pb-3">
              <div>
                <div className="text-[0.58rem] font-extrabold uppercase tracking-[0.18em] text-muted-foreground">
                  {phase === "preview"
                    ? "Análisis previo"
                    : phase === "done"
                      ? "Informe final"
                      : "En directo"}
                </div>
                <h3 className="mt-0.5 text-sm font-extrabold">
                  {phase === "preview" ? "Lectura del encuentro" : "Crónica del partido"}
                </h3>
              </div>
              <span className="scoreline text-sm font-black text-primary tabular-nums">
                {phase === "preview" ? "PREVIA" : liveMinuteLabel}
              </span>
            </div>
            {phase !== "preview" && (
              <>
                <div className="match-timeline-shell mb-3">
                  <MatchTimeline
                    minute={timelineMinute}
                    homeLabel={home.short}
                    awayLabel={away.short}
                    homeName={home.name}
                    awayName={away.name}
                    events={feed}
                    cards={cardFeed}
                    highlights={highlightFeed}
                    substitutions={subFeed}
                    moments={keyMoments as any}
                    clockLabel={liveMinuteLabel}
                    matchPeriod={isExtraTimeRef.current ? "extraTime" : "regular"}
                    stoppagePeriod={stoppagePeriodRef.current}
                    stoppageElapsed={stoppageElapsedRef.current}
                    momentumHistory={momentumHistoryRef.current}
                    userSide={isHome ? "home" : "away"}
                    minuteStats={fixture.result?.stats?.timeline ?? []}
                    homeColor={matchTeamColors.homeColor}
                    awayColor={matchTeamColors.awayColor}
                  />
                </div>
              </>
            )}
            {phase === "preview" ? (
              <p className="text-sm text-muted-foreground">
                {home.name} recibe a {away.name}. Pulsa "Iniciar partido" para comenzar.
              </p>
            ) : feed.length === 0 &&
              cardFeed.length === 0 &&
              highlightFeed.length === 0 &&
              subFeed.length === 0 &&
              keyMoments.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Sin eventos aún... el partido está disputado.
              </p>
            ) : (
              <MatchChronicle
                home={home}
                away={away}
                events={feed}
                cards={cardFeed}
                highlights={highlightFeed}
                substitutions={subFeed}
                moments={keyMoments}
                className="match-event-list max-h-[min(68vh,760px)] space-y-0.5 overflow-y-auto pr-1"
                emptyMessage="Sin eventos aún... el partido está disputado."
              />
            )}

            {phase === "done" && fixture.result && (
              <>
                {injuries.length > 0 && (
                  <div className="mt-4 pt-4 border-t border-border/60">
                    <div className="text-xs uppercase tracking-wider text-muted-foreground mb-2">
                      Lesiones
                    </div>
                    {injuries.map((inj, i) => {
                      const team = inj.team === "home" ? home : away;
                      return (
                        <div key={i} className="text-sm">
                          <span className="font-bold">{inj.playerName}</span>
                          <span className="text-muted-foreground">
                            {" "}
                            ({team.short}) — {inj.reason}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
                <div className="match-xg-footer mt-3 grid grid-cols-2 gap-2 border-t border-border/60 pt-3 text-xs text-muted-foreground">
                  <div>
                    xG {home.short}:{" "}
                    <span className="text-foreground scoreline">
                      {fixture.result.xgHome.toFixed(2)}
                    </span>
                  </div>
                  <div className="text-right">
                    xG {away.short}:{" "}
                    <span className="text-foreground scoreline">
                      {fixture.result.xgAway.toFixed(2)}
                    </span>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      {isPaused &&
        !liveMoment &&
        !pendingPenalty &&
        !halftimeOverlayDismissed &&
        (pauseReason === "halftime" ||
          pauseReason === "et_halftime" ||
          pauseReason === "et_break") && (
          <HalftimeOverlay
            minute={minute}
            homeName={home.name}
            awayName={away.name}
            homeScore={homeScore + extraTimeHomeScore}
            awayScore={awayScore + extraTimeAwayScore}
            momentum={isHome ? momentum : 100 - momentum}
            isExtraTime={pauseReason === "et_halftime" || pauseReason === "et_break"}
            homeLeagueName={getLeagueName(home.league)}
            awayLeagueName={getLeagueName(away.league)}
            onContinue={() => setHalftimeOverlayDismissed(true)}
            onEdit={goEditLineupLive}
          />
        )}

      <AnimatePresence>
        {phase !== "preview" && liveMoment && (
          <LiveEventOverlay
            event={
              liveMoment
                ? (() => {
                    const currentTeamPlayers = liveMoment.teamSide
                      ? (getCurrentPitchPlayers(liveMoment.teamSide) as any[])
                      : [];
                    const currentPlayer = liveMoment.playerId
                      ? currentTeamPlayers.find((p: any) => p?.id === liveMoment.playerId)
                      : null;
                    return {
                      ...(liveMoment as any),
                      teamLeagueName:
                        liveMoment.teamSide === "home"
                          ? getLeagueName(home.league)
                          : getLeagueName(away.league),
                      playerImage: liveMoment.playerId
                        ? faceUrl(liveMoment.playerId, currentPlayer?.cardImage)
                        : undefined,
                    } as any;
                  })()
                : null
            }
            onContinue={continueLiveMoment}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {pendingCoachDecision && (phase === "playing" || phase === "extra_time") && (
          <CoachDecisionCard
            decision={pendingCoachDecision}
            team={{
              name: isHome ? home.name : away.name,
              leagueName: getLeagueName(isHome ? home.league : away.league),
            }}
            onChoose={chooseCoachDecision}
          />
        )}
      </AnimatePresence>
      <PenaltyDecisionModal
        penalty={pendingPenalty}
        onResolve={resolveInteractivePenalty}
        onContinue={continueInteractivePenalty}
      />
      <MatchPlayerDetailsModal
        player={selectedMatchPlayer?.player ?? null}
        teamName={selectedMatchPlayer?.side === "away" ? away.name : home.name}
        teamLeagueName={
          selectedMatchPlayer?.side === "away"
            ? getLeagueName(away.league)
            : getLeagueName(home.league)
        }
        phase={phase}
        energy={
          selectedMatchPlayer && selectedMatchPlayer.side === (isHome ? "home" : "away")
            ? stamina[selectedMatchPlayer.player.id]
            : undefined
        }
        matchInfo={
          selectedMatchPlayer
            ? {
                goals: feed.filter(
                  (event: any) =>
                    event.scorerId === selectedMatchPlayer.player.id && event.type !== "own_goal",
                ).length,
                assists: feed.filter(
                  (event: any) => event.assistId === selectedMatchPlayer.player.id,
                ).length,
                rating:
                  phase === "done"
                    ? fixture.result?.ratings?.find(
                        (rating: any) => rating.playerId === selectedMatchPlayer.player.id,
                      )?.rating
                    : undefined,
                hasYellow: cardFeed.some(
                  (card: any) =>
                    card.playerId === selectedMatchPlayer.player.id && card.cardType === "yellow",
                ),
                hasRed: cardFeed.some(
                  (card: any) =>
                    card.playerId === selectedMatchPlayer.player.id &&
                    (card.cardType === "red" || card.isSecondYellow),
                ),
              }
            : undefined
        }
        onOpenChange={(open) => {
          if (!open) setSelectedMatchPlayer(null);
        }}
      />
    </div>
  );
}
