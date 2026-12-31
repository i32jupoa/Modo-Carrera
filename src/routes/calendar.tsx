import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { warnOnce } from "@/lib/fixtureFallback";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  loadSave,
  saveSave,
  beginSaveBatch,
  checkpointSaveBatchDay,
  isSaveBatchCheckpointDueNextDay,
  endSaveBatch,
  abortSaveBatch,
  persistCalendarJumpMarketState,
  commitCalendarScheduleResults,
  repairPlaceholderCalendarResults,
  applyCupDraw,
  autoDrawForeignCups,
  simulateRemainingCupMatches,
  simulateNationalCupsThroughDate,
  advanceNationalCupsToDate,
  completeCompetitionsThroughDate,
  getCurrentCupRound,
  getRoundNameByTeamCount,
  getSurvivingCupTeams,
  simulateCupMatchday,
  simulateCupMatchdayLayered,
  simulateBackgroundLeaguesOnly,
  scheduleBackgroundCupsOnly,
  processScheduledBackgroundSims,
  fixCupDraws,
  isGlobalNationalCupRoundComplete,
  applyUCLLeagueDraw,
  applyUCLPlayoffDraw,
  applyUCLKnockoutDraw,
  simulatePendingUCLThroughDay,
  simulatePendingEuropeanThroughDay,
  simulateUCLMatchday,
  simulateUCLKnockoutMatchday,
  processUCLKnockoutProgress,
  applyEuropeanLeagueDraw,
  applyEuropeanPlayoffDraw,
  applyEuropeanKnockoutDraw,
  simulateEuropeanLeagueMatchday,
  simulateEuropeanKnockoutMatchday,
  processEuropeanKnockoutProgress,
  initializeEuropeanCompetition,
  simulatePromotionPlayoffsThroughDate,
} from "@/lib/store";

import {
  startCalendarJumpProfile,
  finishCalendarJumpProfile,
  isCalendarJumpProfileActive,
  recordCalendarJumpCounter,
  recordCalendarJumpDuration,
  measureCalendarJumpPhase,
} from "@/lib/calendarJumpProfiler";
import { setCalendarJumpActive } from "@/lib/calendarJumpState";
import { maxJumpIterations, planCalendarJump } from "@/lib/calendarJumpPlan";
import {
  advanceSeasonIfDue,
  canAdvanceToNextSeason,
  isSeasonRolloverDue,
} from "@/lib/season/seasonRollover";
import { getSeasonRolloverDates } from "@/lib/season/seasonRolloverCore";

import { getSeasonCalendarAnchors, getSeasonStartYear } from "@/lib/season/calendarFactory";
import { ensurePromotionPlayoffFixtures } from "@/lib/season/promotionPlayoffs";

import { getCupStructureForCountry, initCup } from "@/lib/cups";

import { usePlayersStore, clearCalendarJumpBackgroundErrors } from "@/store/playersStore";

import { snapshotTransferSystem, applyTransferSnapshot } from "@/lib/transfers/Persistence";

import { useTransferMarket } from "@/hooks/useTransferMarket";

import { MarketStatusBanner } from "@/components/MarketStatusBanner";

import { TeamLogo } from "@/components/TeamLogo";
import { TeamBadge } from "@/components/TeamBadge";
import type { Fixture } from "@/lib/season";

import { CupDrawModal } from "@/components/CupDrawModal";

import { UCLDrawModal } from "@/components/UCLDrawModal";
import { EuropeanDrawModal } from "@/components/EuropeanDrawModal";
import { DrawCeremonyModal } from "@/components/DrawCeremonyModal";
import {
  getDrawCeremonies,
  isDrawCeremonyDone,
  isDrawFixtureRevealed,
  markDrawCeremony,
  type DrawCeremony,
} from "@/lib/drawCeremonies";

import { uclStartForSeason, uclCalendarForSeason, UCL_SEASON1_IDS, uclDayOffset } from "@/data/ucl";
import { getEuropeanParticipantsForSave } from "@/lib/season/europeanQualification";
import { runSwissDraw } from "@/lib/uclDraw";
import { EUROPEAN_CONFIGS, europeanCalendar } from "@/data/europeanCompetitions";

import { teamById, LEAGUES, getPrimaryLeagueForCountry, type LeagueId } from "@/data/teams";

import {
  isSummerTransferWindow,
  isWinterTransferWindow,
  isTransferWindowDay,
  parseDateOnly,
  toDateOnly,
  addDaysToIso,
} from "@/lib/transferWindows";

import { involvesTeam, unplayedOnDate } from "@/lib/matchEngine";

import { opponentLabel, scheduleFixturesByDate, userFixtures } from "@/lib/leagueSchedule";
import { getCupFixtureDateIso, getEuropeanFixtureDateIso } from "@/lib/fixtureDates";

import { LockerRoom } from "@/components/calendar/LockerRoom";
import {
  DeskCalendar,
  DayDetailCard,
  type CompKey,
  type DrawCompKey,
  type DayInfo,
  type DayMatch,
  type DayDraw,
} from "@/components/calendar/DeskCalendar";

// Helper to get league name from league ID

function getLeagueName(leagueId: string): string {
  return LEAGUES[leagueId as LeagueId]?.name || leagueId;
}

function CalendarTeamLogo({ teamId, size = 14 }: { teamId: string; size?: number }) {
  try {
    const team = teamById(teamId);
    return <TeamLogo teamName={team.name} leagueName={getLeagueName(team.league)} size={size} />;
  } catch {
    return <TeamBadge teamId={teamId} size={size} />;
  }
}

function calendarResultLabel(result: Fixture["result"]): string | null {
  if (!result) return null;
  const home = Number(result.homeGoals ?? 0) + Number(result.extraTime?.homeGoals ?? 0);
  const away = Number(result.awayGoals ?? 0) + Number(result.extraTime?.awayGoals ?? 0);
  if (result.penalties)
    return `${home} (${result.penalties.homeGoals})–(${result.penalties.awayGoals}) ${away}`;
  return `${home}–${away}`;
}

function EuropeanCalendarChip({
  fixture,
  label,
  color,
  title,
}: {
  fixture: Fixture;
  label: string;
  color: string;
  title: string;
}) {
  const result = calendarResultLabel(fixture.result);
  const detail = fixture.result?.penalties
    ? " · decidido por penaltis"
    : fixture.result?.extraTime
      ? " · prórroga"
      : "";
  return (
    <div
      key={fixture.id}
      className={`flex items-center justify-center gap-1 w-full min-w-0 text-[0.62rem] leading-tight font-bold px-0.5 py-0.5 rounded ${color} text-white ring-1 ring-inset ring-primary/70`}
      title={`${title}${result ? ` · ${result}${detail}` : " · Pendiente"}`}
    >
      <CalendarTeamLogo teamId={fixture.homeId} size={12} />
      <span className="truncate">{result ?? label}</span>
      <CalendarTeamLogo teamId={fixture.awayId} size={12} />
    </div>
  );
}

type CalendarSearch = {
  /** Día que se abre ya seleccionado como destino del salto (Central → "Avanzar hasta la víspera"). */
  ir?: string;
  /** Día que solo se abre para consultarlo, sin preparar ningún salto. */
  ver?: string;
};

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;

export const Route = createFileRoute("/calendar")({
  component: CalendarPage,
  validateSearch: (search: Record<string, unknown>): CalendarSearch => ({
    ...(typeof search.ir === "string" && ISO_DAY.test(search.ir) ? { ir: search.ir } : {}),
    ...(typeof search.ver === "string" && ISO_DAY.test(search.ver) ? { ver: search.ver } : {}),
  }),
});

function CalendarPage() {
  const renderStartedAtRef = useRef(
    typeof performance !== "undefined" ? performance.now() : Date.now(),
  );
  renderStartedAtRef.current = typeof performance !== "undefined" ? performance.now() : Date.now();
  // Contador y duración de render/commit: solo tienen coste apreciable si se
  // activa el profiler opt-in durante un salto.
  recordCalendarJumpCounter("calendar.reactRenders");
  useLayoutEffect(() => {
    if (!isCalendarJumpProfileActive()) return;
    const endedAt = typeof performance !== "undefined" ? performance.now() : Date.now();
    recordCalendarJumpDuration("calendar.reactRenderCommit", endedAt - renderStartedAtRef.current);
  });
  const navigate = useNavigate();

  const currentDateIso = usePlayersStore((s) => s.currentDate);

  const advanceTime = usePlayersStore((s) => s.advanceTime);

  const pendingCupDraw = usePlayersStore((s) => s.pendingCupDraw);
  const clearPendingCupDraw = usePlayersStore((s) => s.clearPendingCupDraw);

  const myTeamId = usePlayersStore((s) => s.myTeamId);

  const fixtures = usePlayersStore((s) => s.fixtures);

  const ensureLeagueSchedule = usePlayersStore((s) => s.ensureLeagueSchedule);

  const pendingMatch = usePlayersStore((s) => s.pendingUserMatch);

  const { isMarketOpen } = useTransferMarket();

  const [save, setSave] = useState(loadSave());
  const seasonStartYear = getSeasonStartYear(save?.season);
  const calendarAnchors = getSeasonCalendarAnchors(seasonStartYear);
  const uclStart = uclStartForSeason(seasonStartYear);
  const uclCalendar = useMemo(() => uclCalendarForSeason(seasonStartYear), [seasonStartYear]);

  const [showCupDrawModal, setShowCupDrawModal] = useState(false);

  const [isAdvancing, setIsAdvancing] = useState(false);
  const jumpInProgressRef = useRef(false);
  const cancelJumpRequestedRef = useRef(false);
  const [jumpStartDate, setJumpStartDate] = useState<string | null>(null);
  const [selectedJumpDate, setSelectedJumpDate] = useState<string | null>(null);
  // Día consultado en la ficha lateral (por defecto, el día actual del juego).
  const [inspectDate, setInspectDate] = useState<string | null>(null);
  const [jumpMessage, setJumpMessage] = useState<string | null>(null);
  const { ir: requestedDate, ver: requestedInspectDate } = Route.useSearch();
  const requestedDateHandledRef = useRef<string | null>(null);

  const pendingUclDraw = usePlayersStore((s) => s.pendingUclDraw);
  const pendingDrawQueue = usePlayersStore((s) => s.pendingDrawQueue ?? []);

  const finishPendingDraw = usePlayersStore((s) => s.finishPendingDraw);

  const [showUclDrawModal, setShowUclDrawModal] = useState(false);
  const [viewingCeremony, setViewingCeremony] = useState<{
    ceremony: DrawCeremony;
    auto: boolean;
  } | null>(null);
  const [viewingEuropeanDraw, setViewingEuropeanDraw] = useState<{
    competition: "ucl" | "uel" | "uecl";
    type: "league" | "playoff" | "knockout";
  } | null>(null);
  const [viewingCupDraw, setViewingCupDraw] = useState<{
    round: string;
    pairings: Array<[string, string]>;
    date: string;
    participants: string[];
  } | null>(null);

  const activePendingDraw = pendingDrawQueue[0] ?? (pendingCupDraw ? "cup" : pendingUclDraw);
  const activeCeremonyKey =
    typeof activePendingDraw === "string" && activePendingDraw.startsWith("ceremony:")
      ? activePendingDraw.slice("ceremony:".length)
      : null;
  const activeCeremony =
    activeCeremonyKey && save
      ? (getDrawCeremonies(save as never, seasonStartYear).find(
          (ceremony) => ceremony.key === activeCeremonyKey,
        ) ?? null)
      : null;

  // Open exactly one draw modal at a time. When several draws fall on the same
  // date, finishing one advances the queue to the next without advancing the day.
  useEffect(() => {
    if (activePendingDraw === "cup") {
      setShowCupDrawModal(true);
      setShowUclDrawModal(false);
    } else if (activePendingDraw && !String(activePendingDraw).startsWith("ceremony:")) {
      setShowUclDrawModal(true);
      setShowCupDrawModal(false);
    } else {
      setShowUclDrawModal(false);
      setShowCupDrawModal(false);
    }
  }, [activePendingDraw]);

  const gameDate = useMemo(
    () => parseDateOnly(currentDateIso),

    [currentDateIso],
  );

  const [browseMonth, setBrowseMonth] = useState<{
    year: number;

    month: number;
  } | null>(null);

  useEffect(() => {
    const s = loadSave();

    if (!s) {
      // Sin partida: la raíz muestra NoSaveState (fase J), sin redirección silenciosa.

      return;
    }

    ensureLeagueSchedule();

    // Repair legacy national-cup draws, but never let a malformed historical
    // result break the calendar route. The original save remains untouched if
    // a repair cannot be completed.
    try {
      // Al entrar al calendario, materializamos los playoffs de ascenso/permanencia
      // si la temporada regular ya terminó. Antes solo se generaban al avanzar
      // un día, así que una carrera podía acabar la liga sin ver los cruces ni la
      // notificación del partido.
      let preparedSave = ensurePromotionPlayoffFixtures(s, s.currentDate);
      preparedSave = fixCupDraws(preparedSave);
      // Save antiguo con la copa parada: puesta al día al entrar (sorteo
      // que falte y partidos vencidos ajenos, sin tocar el del usuario);
      // si sigue vivo manda su ceremonia hasta el día del partido.
      // La fecha buena es la del reloj del store: save.currentDate puede
      // quedarse atrás tras un salto y la puesta al día no llegaba nunca.
      const cupCutoff =
        String(s.currentDate ?? "") > currentDateIso ? String(s.currentDate) : currentDateIso;
      preparedSave = advanceNationalCupsToDate(preparedSave, cupCutoff);
      if (preparedSave !== s) saveSave(preparedSave);
      setSave(preparedSave);
    } catch (error) {
      console.error(
        "[CalendarPage] No se pudo reparar un resultado antiguo de copa; se conserva el guardado original",
        error,
      );
      setSave(s);
    }
  }, [navigate, ensureLeagueSchedule]);

  useEffect(() => {
    const refreshSaveAfterTransaction = () => {
      const latest = loadSave();
      if (latest) setSave(latest);
    };
    window.addEventListener("fcsim:save-updated", refreshSaveAfterTransaction);
    return () => window.removeEventListener("fcsim:save-updated", refreshSaveAfterTransaction);
  }, []);

  // El motor de playoffs también avanza en los saltos de un solo día. Los
  // partidos de otros clubes se simulan; el del usuario queda sin resultado y
  // se presenta como una notificación jugable en la fecha correspondiente.
  useEffect(() => {
    if (!currentDateIso) return;
    const latest = loadSave();
    if (!latest) return;
    try {
      const prepared = simulatePromotionPlayoffsThroughDate(latest, currentDateIso, false);
      if (prepared !== latest) {
        saveSave(prepared);
        setSave(prepared);
      }
    } catch (error) {
      console.error("[CalendarPage] No se pudieron procesar los playoffs de esta fecha", error);
    }
  }, [currentDateIso]);

  const pendingPlayoffFixture = useMemo(() => {
    if (!save || !myTeamId) return null;
    const date = String(currentDateIso ?? "").slice(0, 10);
    if (!date) return null;
    return (
      Object.values(save.cupFixtures ?? {})
        .filter((list): list is Fixture[] => Array.isArray(list))
        .flat()
        .find(
          (fixture) =>
            fixture.promotionPlayoff &&
            !fixture.result &&
            (fixture.homeId === myTeamId || fixture.awayId === myTeamId) &&
            getCupFixtureDateIso(fixture, seasonStartYear) === date,
        ) ?? null
    );
  }, [save, myTeamId, currentDateIso, seasonStartYear]);

  // Check for cup draw pending after save changes

  useEffect(() => {
    // Los sorteos intermedios se procesan en el motor del salto. Este efecto
    // solo administra los modales de la fecha actual cuando no hay salto activo.
    if (!save || isAdvancing) return;

    try {
      const userCountry = LEAGUES[save.myLeague]?.country;

      const primaryLeague = userCountry ? getPrimaryLeagueForCountry(userCountry) : save.myLeague;

      const cupKey = (primaryLeague || save.myLeague) as LeagueId;

      // Get the dynamic cup structure for the user's country

      const cupStructure =
        (save.cupFixtures as any)[`${cupKey}_structure`] ||
        getCupStructureForCountry(userCountry || "", seasonStartYear);

      const cupSchedule = cupStructure.schedule;

      // Get user's team to filter relevant rounds

      const myTeamId = save.myTeamId;

      let isInPreliminary = false;

      let preliminaryTeams: string[] = [];

      try {
        const cupData = initCup(userCountry || "", seasonStartYear);

        isInPreliminary = cupData.preliminaryParticipants?.includes(myTeamId) || false;

        preliminaryTeams = cupData.preliminaryParticipants || [];
      } catch (err) {
        console.error("Error checking preliminary participants:", err);
      }

      // Filter schedule to only include rounds relevant to user's team

      const relevantSchedule = cupSchedule.filter((step: any) => {
        if (step.round === "Preliminar") return isInPreliminary;

        return true; // All other rounds are relevant
      });

      const firstScheduleRound = cupSchedule[0]; // Use full schedule to check for prelim

      // Convert drawMatchdays to actual dates (cup starts July 7, 2026)

      // drawMatchday = days offset from July 7th (0=Jul7, 1=Jul8, etc.)

      const cupStart = new Date(`${calendarAnchors.nationalCupStart}T00:00:00Z`);

      const today = currentDateIso; // already an ISO string like "2026-07-07"

      // Check if today is a cup draw day

      const isDrawDay = relevantSchedule.some((s: any) => {
        const drawDate = new Date(cupStart.getTime() + s.drawMatchday * 86400000);

        const drawDateOnly = toDateOnly(drawDate);

        return drawDateOnly === today;
      });

      const cupFixtures = save.cupFixtures[cupKey] || [];

      // For draw day check: only block if the CURRENT draw day's round already has fixtures

      const currentDrawRound = relevantSchedule.find((s: any) => {
        const drawDate = new Date(
          new Date(`${calendarAnchors.nationalCupStart}T00:00:00Z`).getTime() +
            s.drawMatchday * 86400000,
        );

        return toDateOnly(drawDate) === today;
      });

      const hasCurrentRoundFixtures = currentDrawRound
        ? cupFixtures.some((f) => f.round === currentDrawRound.round)
        : false;

      // Check if user is eliminated from cup (team not in any unplayed cup fixture)

      const userInCup = cupFixtures.some(
        (f) => (f.homeId === myTeamId || f.awayId === myTeamId) && !f.result,
      );

      // Check if today is a cup match day

      const isCupMatchDay = cupSchedule.some((s: any) => {
        const matchDate = new Date(cupStart.getTime() + s.matchday * 86400000);

        return toDateOnly(matchDate) === today;
      });

      // Get the matchday for today if it's a cup match day

      const currentCupMatchday = cupSchedule.find((s: any) => {
        const matchDate = new Date(cupStart.getTime() + s.matchday * 86400000);

        return toDateOnly(matchDate) === today;
      })?.matchday;

      // Los partidos de copa se simulan desde el store/background scheduler.
      // El calendario solo presenta las fechas y los sorteos; no ejecuta una
      // segunda simulación al renderizar.

      // A draw is shown on its calendar date, but if some country
      // finishes the previous global round later, the draw waits until the
      // whole worldwide round is complete. The calendar date remains the
      // planned draw date.
      const drawReadyRound = relevantSchedule.find((s: any) => {
        const drawDate = new Date(
          new Date(`${calendarAnchors.nationalCupStart}T00:00:00Z`).getTime() +
            s.drawMatchday * 86400000,
        );
        const drawDue = toDateOnly(drawDate) <= today;
        if (!drawDue) return false;
        if (cupFixtures.some((f) => f.round === s.round)) return false;

        // A bye only removes the user's own match, never the global round
        // dependency. The previous global round must be complete in every
        // country before this draw can appear.
        const previousStep = cupSchedule.find(
          (candidate: any) => candidate.globalSlot === s.globalSlot - 1,
        );
        return previousStep
          ? isGlobalNationalCupRoundComplete(save, previousStep.globalSlot)
          : true;
      });

      // Show notification when the planned date has arrived and the global
      // previous round is complete. This can therefore fire a few days late
      // only if a background cup simulation had to finish its final batch.
      if (drawReadyRound && !hasCurrentRoundFixtures && !save.cupDrawPending) {
        const cupData = initCup(userCountry || "", seasonStartYear);

        const preliminaryTeams = cupData.preliminaryParticipants || [];

        // Get the round for this specific draw day

        const currentRound =
          drawReadyRound ||
          relevantSchedule.find((s: any) => {
            const drawDate = new Date(
              new Date(`${calendarAnchors.nationalCupStart}T00:00:00Z`).getTime() +
                s.drawMatchday * 86400000,
            );

            return toDateOnly(drawDate) === today;
          });

        if (currentRound) {
          const updated = loadSave();

          if (!updated) return;

          // Use surviving teams if available, otherwise use initial participants

          const survivingTeams = getSurvivingCupTeams(updated, cupKey);

          // The first non-preliminary round in the schedule (R32, R16, Octavos, etc.)

          const firstMainRound = relevantSchedule.find((s: any) => s.round !== "Preliminar");

          let drawTeams: string[];

          if (currentRound.round === "Preliminar") {
            drawTeams = preliminaryTeams;
          } else if (
            firstScheduleRound?.round === "Preliminar" &&
            currentRound.round === firstMainRound?.round
          ) {
            // First main round after prelim: combine prelim winners with bye teams

            const prelimWinners = getSurvivingCupTeams(updated, cupKey);

            const mainBracketTeams = cupData.participants.filter(
              (id) => !preliminaryTeams.includes(id),
            );

            drawTeams = [...prelimWinners, ...mainBracketTeams];
          } else {
            // For all subsequent rounds (QF, SF, Final), use surviving teams from previous round

            drawTeams = survivingTeams.length > 0 ? survivingTeams : cupData.participants;
          }

          updated.cupDrawPending = { league: cupKey, round: currentRound.round, teams: drawTeams };

          saveSave(updated);

          setSave(updated);
        }
      }

      // Show modal if cupDrawPending is set

      if (save.cupDrawPending) {
        try {
          const withForeignDraws = autoDrawForeignCups(save, currentDateIso);

          saveSave(withForeignDraws);
        } catch (err) {
          console.error("Error en auto-draw de copas:", err);
        }

        setShowCupDrawModal(true);
      }
    } catch (err) {
      console.error("Error in cup draw check:", err);
    }
  }, [save?.cupDrawPending, currentDateIso, isAdvancing]); // Re-run outside automated jumps

  useEffect(() => {
    // Durante el salto cada día se procesa en memoria y se persiste por el motor;
    // releer todo el JSON en cada cambio de fecha solo ralentiza la animación.
    // La partida visible se refresca una vez al terminar el salto.
    if (isAdvancing) return;
    const latest = loadSave();
    if (latest) setSave(latest);
  }, [currentDateIso, isAdvancing]);

  useLayoutEffect(() => {
    setBrowseMonth(null);
  }, [currentDateIso]);

  // Llegada desde Central con un día concreto: se abre su mes y queda listo
  // el salto, que el usuario confirma como siempre.
  useEffect(() => {
    if (requestedDate) {
      if (requestedDateHandledRef.current === requestedDate) return;
      if (!currentDateIso || requestedDate <= currentDateIso) return;
      requestedDateHandledRef.current = requestedDate;
      setInspectDate(requestedDate);
      setSelectedJumpDate(requestedDate);
      setJumpMessage(null);
    } else if (requestedInspectDate && requestedDateHandledRef.current !== requestedInspectDate) {
      requestedDateHandledRef.current = requestedInspectDate;
      setInspectDate(requestedInspectDate);
    }
  }, [requestedDate, requestedInspectDate, currentDateIso]);

  // Mientras el salto pedido desde Central siga seleccionado, la hoja abierta
  // por defecto es la de ese día (aunque la fecha del juego se rehidrate).
  const defaultView =
    requestedDate && selectedJumpDate === requestedDate
      ? parseDateOnly(requestedDate)
      : requestedInspectDate && inspectDate === requestedInspectDate
        ? parseDateOnly(requestedInspectDate)
        : gameDate;

  const viewYear = browseMonth?.year ?? defaultView.getFullYear();

  const viewMonth = browseMonth?.month ?? defaultView.getMonth();

  const myFixtures = useMemo(
    () => (myTeamId ? userFixtures(fixtures, myTeamId) : []),

    [fixtures, myTeamId],
  );

  const fixturesByDate = useMemo(
    () => scheduleFixturesByDate(myFixtures),

    [myFixtures],
  );

  // Add cup fixtures for the user's team

  const myCupFixtures = useMemo(() => {
    if (!save || !myTeamId) return [];

    try {
      // Get the primary league for the user's country (the league that holds the cup)

      const userCountry = LEAGUES[save.myLeague]?.country;

      const primaryLeague = userCountry ? getPrimaryLeagueForCountry(userCountry) : save.myLeague;

      const cupKey = (primaryLeague || save.myLeague) as LeagueId;

      const domesticCup =
        save.cupFixtures[cupKey]?.filter(
          (f) => !f.promotionPlayoff && (f.homeId === myTeamId || f.awayId === myTeamId),
        ) || [];
      // Los playoffs se guardan bajo la liga que los disputa (p. ej. laliga2),
      // mientras que la copa nacional suele vivir bajo la primera división
      // (laliga). Reunirlos aquí evita que desaparezcan del calendario visual.
      const playoffFixtures = Object.values(save.cupFixtures ?? {})
        .filter((list): list is Fixture[] => Array.isArray(list))
        .flat()
        .filter((f) => f.promotionPlayoff && (f.homeId === myTeamId || f.awayId === myTeamId));
      const unique = new Map<string, Fixture>();
      [...domesticCup, ...playoffFixtures].forEach((fixture) => unique.set(fixture.id, fixture));
      return [...unique.values()];
    } catch (err) {
      console.error("Error al cargar fixtures de copa:", err);

      return [];
    }
  }, [save, myTeamId]);

  const cupFixturesByDate = useMemo(() => {
    const map = new Map<string, typeof myCupFixtures>();

    // Cup matchday is an offset from the current season cup-start anchor.

    const cupStart = new Date(`${calendarAnchors.nationalCupStart}T00:00:00Z`);

    for (const f of myCupFixtures) {
      const dateIso = getCupFixtureDateIso(f, seasonStartYear);
      if (!dateIso) continue;

      const list = map.get(dateIso) ?? [];

      list.push(f);

      map.set(dateIso, list);
    }

    return map;
  }, [myCupFixtures]);

  // Combine league and cup fixtures for calendar display

  const allFixturesByDate = useMemo(() => {
    const combined = new Map<
      string,
      Array<{
        competition: "Liga" | "cup" | "league";
        matchday: number;
        homeTeam?: string;
        awayTeam?: string;
        homeId?: string;
        awayId?: string;
        id: string;
        isPlayed?: boolean;
        homeScore?: number | null;
        awayScore?: number | null;
        result?: Fixture["result"];
      }>
    >();

    // Add league fixtures

    for (const [date, fixtures] of fixturesByDate.entries()) {
      combined.set(date, fixtures as any);
    }

    // Add cup fixtures

    for (const [date, fixtures] of cupFixturesByDate.entries()) {
      const existing = combined.get(date) || [];

      combined.set(date, [...existing, ...fixtures] as any);
    }

    return combined;
  }, [fixturesByDate, cupFixturesByDate]);

  // Calculate cup draw days based on July 7th schedule

  const cupDrawDays = useMemo(() => {
    if (!save) return new Map<string, string[]>();

    const drawDays = new Map<string, string[]>();

    // Cup schedule uses the current season start; draw/match days are offsets from that anchor.

    // drawMatchday is measured from the current season cup-start anchor.

    const cupStart = new Date(`${calendarAnchors.nationalCupStart}T12:00:00Z`);

    const userCountry = LEAGUES[save.myLeague]?.country;

    if (!userCountry) return drawDays;

    const primaryLeague = getPrimaryLeagueForCountry(userCountry) || save.myLeague;

    const cupKey = primaryLeague as LeagueId;

    try {
      const cupStructure =
        (save.cupFixtures as any)[`${cupKey}_structure`] ||
        getCupStructureForCountry(userCountry, seasonStartYear);

      const cupSchedule = cupStructure.schedule || [];

      const myTeamId = save.myTeamId;

      let isInPreliminary = false;
      let isCupEntrant = true;

      try {
        const cupData = initCup(userCountry, seasonStartYear);

        isInPreliminary = cupData.preliminaryParticipants?.includes(myTeamId) || false;
        isCupEntrant =
          isInPreliminary || (cupData.participants?.includes(myTeamId) ?? false);
      } catch {}

      // Solo sorteos de tu club: sin entrada en la copa no hay sorteos de
      // copa, y la preliminar solo si tu club la juega (con bye, no).
      if (!isCupEntrant) return drawDays;
      for (const s of cupSchedule) {
        if (String(s.round) === "Preliminar" && !isInPreliminary) continue;
        const drawDate = new Date(cupStart.getTime() + s.drawMatchday * 86400000);
        const iso = toDateOnly(drawDate);
        drawDays.set(iso, [...(drawDays.get(iso) ?? []), String(s.round)]);
      }
    } catch (err) {
      console.error("Error calculating cup draw days:", err);
    }

    return drawDays;
  }, [save?.myLeague, save?.myTeamId, save?.cupFixtures, save?.season, seasonStartYear]);

  // UCL draw days (3 sorteos: liga, playoff, knockout)

  const uclDrawDays = useMemo(() => {
    const days = new Map<string, Array<"league" | "playoff" | "knockout">>();
    const start = new Date(uclStart + "T00:00:00Z");
    const add = (offset: number, type: "league" | "playoff" | "knockout") => {
      const iso = toDateOnly(new Date(start.getTime() + offset * 86400000));
      days.set(iso, [...(days.get(iso) ?? []), type]);
    };
    add(uclCalendar.leagueDraw, "league");
    add(uclCalendar.playoffDraw, "playoff");
    add(uclCalendar.knockoutDraw, "knockout");
    return days;
  }, [uclStart, uclCalendar, seasonStartYear]);

  // UCL match days for the user's team

  const uclMyFixtures = useMemo(() => {
    if (!save?.myTeamId) return [];

    return (save.uclFixtures ?? []).filter(
      (f) => f.homeId === save!.myTeamId || f.awayId === save!.myTeamId,
    );
  }, [save?.uclFixtures, save?.myTeamId]);

  const uclMatchDays = useMemo(() => {
    const map = new Map<string, typeof uclMyFixtures>();

    for (const f of uclMyFixtures) {
      const iso = getEuropeanFixtureDateIso(f, "ucl", seasonStartYear);
      if (!iso) continue;
      const list = map.get(iso) ?? [];
      list.push(f);
      map.set(iso, list);
    }

    return map;
  }, [uclMyFixtures, seasonStartYear]);

  const europeanCalendars = useMemo(() => europeanCalendar(seasonStartYear), [seasonStartYear]);
  const uelMyFixtures = useMemo(
    () =>
      (save?.uelFixtures ?? []).filter(
        (f) => f.homeId === save!.myTeamId || f.awayId === save!.myTeamId,
      ),
    [save?.uelFixtures, save?.myTeamId],
  );
  const ueclMyFixtures = useMemo(
    () =>
      (save?.ueclFixtures ?? []).filter(
        (f) => f.homeId === save!.myTeamId || f.awayId === save!.myTeamId,
      ),
    [save?.ueclFixtures, save?.myTeamId],
  );
  const makeEuropeanMatchDays = (list: typeof uelMyFixtures) => {
    const map = new Map<string, typeof uelMyFixtures>();
    for (const f of list) {
      const competition = f.europeanCompetition === "uecl" ? "uecl" : "uel";
      const iso = getEuropeanFixtureDateIso(f, competition, seasonStartYear);
      if (!iso) continue;
      const group = map.get(iso) ?? [];
      group.push(f);
      map.set(iso, group);
    }
    return map;
  };
  const uelMatchDays = useMemo(
    () => makeEuropeanMatchDays(uelMyFixtures),
    [uelMyFixtures, seasonStartYear],
  );
  const southAmericanMatchDays = useMemo(() => {
    const map = new Map<
      string,
      {
        fixture: any;
        comp:
          | "libertadores"
          | "sudamericana"
          | "afc"
          | "ucl"
          | "uel"
          | "uecl"
          | "supercup"
          | "concacaf"
          | "intercontinental";
        code: string;
      }[]
    >();
    if (!save?.myTeamId) return map;
    const lists = [
      {
        fixtures: (save as any).libertadoresFixtures ?? [],
        comp: "libertadores" as const,
        code: "LIB",
      },
      {
        fixtures: (save as any).sudamericanaFixtures ?? [],
        comp: "sudamericana" as const,
        code: "SUD",
      },
      { fixtures: (save as any).afcFixtures ?? [], comp: "afc" as const, code: "AFC" },
      { fixtures: (save as any).faseL?.fixtures ?? [], comp: "supercup" as const, code: "SUP" },
    ];
    for (const { fixtures, comp, code } of lists) {
      for (const f of fixtures) {
        if (f.homeId !== save.myTeamId && f.awayId !== save.myTeamId) continue;
        if (!f.date) continue;
        // Anti-spoiler: el cruce precalculado no se pinta en el calendario
        // hasta que su sorteo se celebra o se resuelve automáticamente.
        if (
          !isDrawFixtureRevealed(
            save as never,
            { ...f, league: f.league ?? comp },
            seasonStartYear,
            currentDateIso,
          )
        ) {
          continue;
        }
        const list = map.get(f.date) ?? [];
        const isFaseL = Boolean(f.faseLKind);
        const fixtureComp = isFaseL
          ? f.faseLKind === "concacaf"
            ? ("concacaf" as const)
            : f.faseLKind === "clubworld"
              ? ("intercontinental" as const)
              : f.faseLKind === "qualifying"
                ? ((f.europeanCompetition ?? "ucl") as "ucl" | "uel" | "uecl")
                : ("supercup" as const)
          : comp;
        const fixtureCode = isFaseL
          ? f.faseLKind === "concacaf"
            ? "CONCACAF"
            : f.faseLKind === "clubworld"
              ? "INTERCONT."
              : f.faseLKind === "qualifying"
                ? "CLASIF."
                : "SUPERCOPA"
          : code;
        list.push({ fixture: f, comp: fixtureComp, code: fixtureCode });
        map.set(f.date, list);
      }
    }
    return map;
  }, [save, currentDateIso, seasonStartYear]);
  const ueclMatchDays = useMemo(
    () => makeEuropeanMatchDays(ueclMyFixtures),
    [ueclMyFixtures, seasonStartYear],
  );
  const europeanDrawDays = useMemo(() => {
    const days = new Map<
      string,
      Array<{ comp: "uel" | "uecl"; type: "league" | "playoff" | "knockout"; label: string }>
    >();
    const start = new Date(uclStart + "T00:00:00Z");
    for (const [comp, cfg] of Object.entries(EUROPEAN_CONFIGS)) {
      for (const key of ["leagueDraw", "playoffDraw", "knockoutDraw"] as const) {
        const iso = toDateOnly(new Date(start.getTime() + europeanCalendars[key] * 86400000));
        const type =
          key === "leagueDraw" ? "league" : key === "playoffDraw" ? "playoff" : "knockout";
        const entries = days.get(iso) ?? [];
        entries.push({
          comp: comp as "uel" | "uecl",
          type,
          label: `Sorteo ${cfg.shortName} · ${type === "league" ? "Liga" : type === "playoff" ? "Play-off" : "Octavos"}`,
        });
        days.set(iso, entries);
      }
    }
    return days;
  }, [europeanCalendars, seasonStartYear]);

  const drawCeremonies = useMemo(
    () => (save ? getDrawCeremonies(save as never, seasonStartYear) : []),
    [save, seasonStartYear],
  );

  // Leyenda: Liga, Copa y solo competiciones del club esta temporada.
  const legendCompetitions = useMemo<CompKey[]>(() => {
    const comps: CompKey[] = ["league", "cup"];
    if (!save?.myTeamId) return comps;
    const mine = save.myTeamId;
    const add = (comp: CompKey) => {
      if (!comps.includes(comp)) comps.push(comp);
    };
    const inEuropean = (comp: "ucl" | "uel" | "uecl") => {
      if ((save as any)[comp]?.participants?.includes(mine)) return true;
      if (save.faseL?.competitions?.[`qualifying-${comp}`]?.participants?.includes(mine))
        return true;
      // Temporada 1: save.ucl/uel/uecl nacen null hasta visitar la página;
      // sin este respaldo el Madrid perdería el sorteo Champions del
      // calendario y de la leyenda.
      if (!(save as any)[comp]) {
        try {
          return getEuropeanParticipantsForSave(save as never, comp).includes(mine);
        } catch {
          return false;
        }
      }
      return false;
    };
    if (inEuropean("ucl")) add("ucl");
    if (inEuropean("uel")) add("uel");
    if (inEuropean("uecl")) add("uecl");
    if (save.libertadores?.participants?.includes(mine)) add("libertadores");
    if (save.sudamericana?.participants?.includes(mine)) add("sudamericana");
    if (save.afc?.participants?.includes(mine)) add("afc");
    for (const comp of Object.values(save.faseL?.competitions ?? {})) {
      if (!comp.participants?.includes(mine)) continue;
      if (comp.kind === "supercup") add("supercup");
      if (comp.kind === "concacaf") add("concacaf");
      if (comp.kind === "clubworld") add("intercontinental");
    }
    const hasPlayoff = fixtures.some(
      (fixture: any) =>
        (fixture.promotionPlayoff || fixture.leaguePlayoff) &&
        (fixture.homeId === mine || fixture.awayId === mine),
    );
    if (hasPlayoff) add("playoff");
    return comps;
  }, [save, fixtures]);

  // Sorteos del calendario y de la leyenda: solo competiciones en las que
  // participa el club del usuario (Madrid: Copa y Champions; nada de
  // Europa/Conference/Libertadores ajenas). La supercopa solo cuenta si es
  // una de las que sortean semifinales y el club está en ella. Consultar
  // sorteos ajenos sigue siendo posible desde cada competición.
  const drawCompetitions = useMemo<DrawCompKey[]>(() => {
    const withDraw: DrawCompKey[] = [
      "cup",
      "ucl",
      "uel",
      "uecl",
      "libertadores",
      "sudamericana",
      "afc",
      "concacaf",
    ];
    const comps = withDraw.filter((comp) => legendCompetitions.includes(comp));
    if (
      drawCeremonies.some((ceremony) => ceremony.comp === "supercup" && ceremony.userParticipates)
    ) {
      comps.push("supercup");
    }
    return comps;
  }, [legendCompetitions, drawCeremonies]);

  const seasonSpecials = useMemo(() => {
    const map = new Map<string, string[]>();
    const add = (iso: string, label: string) => map.set(iso, [...(map.get(iso) ?? []), label]);
    const anchors = getSeasonCalendarAnchors(seasonStartYear);
    add(anchors.gameStartDate, "Inicio de temporada");
    add(anchors.leagueKickoffSaturday, "Arranca la liga");
    add(`${seasonStartYear + 1}-06-30`, "Cierre de temporada");
    return map;
  }, [seasonStartYear]);

  const getDay = useCallback(
    (iso: string, day: Date): DayInfo => {
      const matches: DayMatch[] = [];
      if (myTeamId) {
        for (const f of allFixturesByDate.get(iso) ?? []) {
          const homeId = f.homeId || f.homeTeam;
          const awayId = f.awayId || f.awayTeam;
          if (!homeId || !awayId) continue;
          const isCup = f.competition === "cup";
          const isPlayoff = Boolean((f as any).promotionPlayoff || (f as any).leaguePlayoff);
          const savedResult = (f as any).result;
          const scheduleResult =
            (f as any).isPlayed && (f as any).homeScore != null && (f as any).awayScore != null
              ? `${(f as any).homeScore}–${(f as any).awayScore}`
              : null;
          matches.push({
            id: String(f.id),
            comp: isPlayoff ? "playoff" : isCup ? "cup" : "league",
            code: isPlayoff ? "Playoff" : isCup ? "Copa" : `J${f.matchday}`,
            round: isPlayoff
              ? ((f as any).phaseLabel ?? (f as any).round ?? "Playoff")
              : isCup
                ? (f as any).round
                : `Jornada ${f.matchday}`,
            homeId,
            awayId,
            isHome: homeId === myTeamId,
            score: calendarResultLabel(savedResult) ?? scheduleResult,
            note: savedResult?.penalties
              ? "Decidido por penaltis"
              : savedResult?.extraTime
                ? "Con prórroga"
                : undefined,
          });
        }
        const pushEuropean = (
          map: Map<string, Fixture[]>,
          comp: "ucl" | "uel" | "uecl",
          code: string,
        ) => {
          for (const f of map.get(iso) ?? []) {
            matches.push({
              id: String(f.id),
              comp,
              code,
              round: (f as any).round,
              homeId: f.homeId,
              awayId: f.awayId,
              isHome: f.homeId === myTeamId,
              score: calendarResultLabel(f.result),
              note: f.result?.penalties
                ? "Decidido por penaltis"
                : f.result?.extraTime
                  ? "Con prórroga"
                  : undefined,
            });
          }
        };
        pushEuropean(uclMatchDays, "ucl", "UCL");
        pushEuropean(uelMatchDays, "uel", "UEL");
        pushEuropean(ueclMatchDays, "uecl", "UECL");
        for (const { fixture: f, comp, code } of southAmericanMatchDays.get(iso) ?? []) {
          matches.push({
            id: String(f.id),
            comp,
            code,
            round: f.faseLName ? `${f.faseLName} · ${f.round}` : f.round,
            homeId: f.homeId,
            awayId: f.awayId,
            isHome: f.homeId === myTeamId,
            score: calendarResultLabel(f.result),
            note: f.result?.penalties ? "Decidido por penaltis" : undefined,
          });
        }
      }

      const draws: DayDraw[] = [];
      if (drawCompetitions.includes("cup")) {
        for (const round of cupDrawDays.get(iso) ?? []) {
          draws.push({ comp: "cup", label: `Sorteo de copa · ${round}`, id: `cup:${round}` });
        }
      }
      for (const type of drawCompetitions.includes("ucl") ? (uclDrawDays.get(iso) ?? []) : []) {
        draws.push({
          comp: "ucl",
          label: `Sorteo Champions League · ${type === "league" ? "Liga" : type === "playoff" ? "Play-off" : "Octavos"}`,
          id: `ucl:${type}`,
          auto: !(save?.ucl?.participants?.includes(myTeamId ?? "") ?? false),
        });
      }
      for (const entry of europeanDrawDays.get(iso) ?? []) {
        if (!drawCompetitions.includes(entry.comp)) continue;
        draws.push({
          comp: entry.comp,
          label: entry.label,
          id: `${entry.comp}:${entry.type}`,
          auto: !((save as any)?.[entry.comp]?.participants?.includes(myTeamId ?? "") ?? false),
        });
      }
      for (const ceremony of drawCeremonies) {
        if (ceremony.date !== iso) continue;
        // Solo sorteos del club: clasificatorias/supercopa/Concacaf exigen
        // estar en el sorteo; el de octavos continentales se anuncia si el
        // club juega la competición y aún no se conocen los clasificados.
        const knockoutPending =
          ceremony.key.endsWith("-knockout") &&
          ceremony.participants.length === 0 &&
          drawCompetitions.includes(ceremony.comp);
        if (!ceremony.userParticipates && !knockoutPending) continue;
        draws.push({
          comp: ceremony.comp,
          label: ceremony.label,
          id: `ceremony:${ceremony.key}`,
          auto: !ceremony.userParticipates,
        });
      }

      const inWindow = (d: Date) => isSummerTransferWindow(d) || isWinterTransferWindow(d);
      let market: DayInfo["market"] = null;
      if (inWindow(day)) {
        const prev = new Date(day.getFullYear(), day.getMonth(), day.getDate() - 1);
        const next = new Date(day.getFullYear(), day.getMonth(), day.getDate() + 1);
        const first = !inWindow(prev);
        const last = !inWindow(next);
        market = first && last ? "single" : first ? "start" : last ? "end" : "open";
      }

      return {
        iso,
        matches,
        draws,
        market,
        specials: seasonSpecials.get(iso) ?? [],
        isToday: iso === currentDateIso,
        isPast: iso < currentDateIso,
      };
    },
    [
      myTeamId,
      allFixturesByDate,
      uclMatchDays,
      uelMatchDays,
      ueclMatchDays,
      southAmericanMatchDays,
      cupDrawDays,
      uclDrawDays,
      europeanDrawDays,
      drawCeremonies,
      drawCompetitions,
      save,
      seasonSpecials,
      currentDateIso,
    ],
  );

  const handleSelectDay = useCallback(
    (iso: string) => {
      setInspectDate(iso);
      // Durante un salto no se toca el destino: el motor lo está usando.
      if (isAdvancing) return;
      setSelectedJumpDate(iso > currentDateIso ? iso : null);
      setJumpMessage(null);
    },
    [isAdvancing, currentDateIso],
  );

  const handleOpenDraw = useCallback(
    (draw: DayDraw) => {
      if (!save || !draw.id) return;
      if (draw.id.startsWith("ceremony:")) {
        const key = draw.id.slice("ceremony:".length);
        const ceremony = getDrawCeremonies(save as never, seasonStartYear).find(
          (item) => item.key === key,
        );
        if (ceremony) {
          setViewingCeremony({
            ceremony,
            auto:
              !ceremony.userParticipates ||
              isDrawCeremonyDone(save as never, ceremony, seasonStartYear, currentDateIso),
          });
        }
        return;
      }
      if (draw.id.startsWith("cup:")) {
        const round = draw.id.slice("cup:".length);
        const country = LEAGUES[save.myLeague]?.country;
        const cupLeague = (
          country ? getPrimaryLeagueForCountry(country) || save.myLeague : save.myLeague
        ) as LeagueId;
        const fixturesForRound = (save.cupFixtures?.[cupLeague] ?? []).filter(
          (fixture: any) => fixture.round === round,
        );
        const seen = new Set<string>();
        const pairings: Array<[string, string]> = [];
        for (const fixture of fixturesForRound) {
          const key = [fixture.homeId, fixture.awayId].sort().join(":");
          if (seen.has(key)) continue;
          seen.add(key);
          pairings.push([fixture.homeId, fixture.awayId]);
        }
        // Anti-spoiler: antes de la fecha solo clasificados y fecha; los
        // cruces existen únicamente si el sorteo ya se aplicó.
        const cupStructure =
          (save.cupFixtures as any)?.[`${cupLeague}_structure`] ||
          (country ? getCupStructureForCountry(country, seasonStartYear) : null);
        const step = (cupStructure?.schedule ?? []).find(
          (candidate: any) => candidate.round === round,
        );
        const drawDate = step
          ? toDateOnly(
              new Date(
                parseDateOnly(calendarAnchors.nationalCupStart).getTime() +
                  Number(step.drawMatchday) * 86400000,
              ),
            )
          : currentDateIso;
        let participants = [...new Set(pairings.flat())];
        if (participants.length === 0 && country) {
          try {
            const cupData = initCup(country, seasonStartYear);
            const surviving = getSurvivingCupTeams(save, cupLeague);
            participants =
              round === "Preliminar"
                ? cupData.preliminaryParticipants
                : surviving.length > 0
                  ? surviving
                  : cupData.participants;
          } catch {
            participants = [];
          }
        }
        setViewingCupDraw({
          round,
          pairings: currentDateIso < drawDate ? [] : pairings,
          date: drawDate,
          participants,
        });
        return;
      }
      const [competition, type] = draw.id.split(":") as [
        "ucl" | "uel" | "uecl",
        "league" | "playoff" | "knockout",
      ];
      setViewingEuropeanDraw({ competition, type });
    },
    [save, seasonStartYear, currentDateIso],
  );

  const renderCrest = useCallback(
    (teamId: string, size: number) => <CalendarTeamLogo teamId={teamId} size={size} />,
    [],
  );

  const teamNameOf = useCallback((teamId: string) => {
    try {
      return teamById(teamId)?.name ?? teamId;
    } catch {
      return teamId;
    }
  }, []);

  function prevMonth() {
    if (viewMonth === 0) {
      setBrowseMonth({ year: viewYear - 1, month: 11 });
    } else {
      setBrowseMonth({ year: viewYear, month: viewMonth - 1 });
    }
  }

  function nextMonth() {
    if (viewMonth === 11) {
      setBrowseMonth({ year: viewYear + 1, month: 0 });
    } else {
      setBrowseMonth({ year: viewYear, month: viewMonth + 1 });
    }
  }

  function goToToday() {
    setBrowseMonth({ year: gameDate.getFullYear(), month: gameDate.getMonth() });
  }

  const handleAdvanceDay = async () => {
    if (!save || isAdvancing || jumpInProgressRef.current) return;

    setIsAdvancing(true);
    try {
      const currentSave = loadSave();
      const clockDate = usePlayersStore.getState().currentDate;
      if (
        currentSave &&
        isSeasonRolloverDue({
          ...currentSave,
          currentDate:
            clockDate > String(currentSave.currentDate ?? "")
              ? clockDate
              : String(currentSave.currentDate ?? ""),
        })
      ) {
        const nextSave = await advanceSeasonIfDue(currentSave);
        if (nextSave) setSave(nextSave);
        return;
      }

      // The store owns day simulation. It cannot cross 30 June; when it lands
      // on the cutoff this handler immediately performs the transactional
      // rollover rather than leaving the career stuck on the boundary.
      advanceTime(1);
      await waitForCalendarEffects();
      const afterSave = loadSave();
      const afterDate = usePlayersStore.getState().currentDate;
      if (afterSave && isSeasonRolloverDue({ ...afterSave, currentDate: afterDate })) {
        const nextSave = await advanceSeasonIfDue({ ...afterSave, currentDate: afterDate });
        if (nextSave) setSave(nextSave);
      } else if (afterSave) {
        setSave(afterSave);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(
        "[Calendar] Error al avanzar el día:",
        err instanceof Error ? err.stack || err.message : err,
      );
      setSave(loadSave());
      setJumpMessage(`No se pudo avanzar el calendario: ${message}`);
    } finally {
      setIsAdvancing(false);
    }
  };

  // Cede el control un instante para que React/navegador puedan pintar la fecha
  // nueva, sin esperar un fotograma completo (~16 ms) por día. La simulación sigue
  // ejecutándose en orden, pero el salto largo tarda mucho menos.
  const waitForCalendarEffects = () =>
    new Promise<void>((resolve) => {
      if (typeof window !== "undefined" && typeof window.setTimeout === "function") {
        window.setTimeout(resolve, 0);
      } else {
        resolve();
      }
    });

  function shuffledMatchups(teams: string[]): [string, string][] {
    const shuffled = [...teams];
    for (let index = shuffled.length - 1; index > 0; index -= 1) {
      const other = Math.floor(Math.random() * (index + 1));
      [shuffled[index], shuffled[other]] = [shuffled[other], shuffled[index]];
    }
    const matchups: [string, string][] = [];
    for (let index = 0; index + 1 < shuffled.length; index += 2) {
      matchups.push([shuffled[index], shuffled[index + 1]]);
    }
    return matchups;
  }

  function resolveNationalCupDraw(currentSave: ReturnType<typeof loadSave>, date: string) {
    if (!currentSave?.myTeamId) return null;
    const country = LEAGUES[currentSave.myLeague]?.country;
    if (!country) return currentSave;
    const cupLeague = (getPrimaryLeagueForCountry(country) || currentSave.myLeague) as LeagueId;

    // El salto no debe abrir modales. Primero cerramos cualquier partido de copa
    // anterior que haya quedado pendiente en un guardado antiguo; así el sorteo
    // global no se bloquea por un resultado omitido de otra asociación.
    let workingSave = simulateNationalCupsThroughDate(currentSave, date, true);
    const storedPending = workingSave.cupDrawPending;
    if (
      storedPending &&
      storedPending.league === cupLeague &&
      Array.isArray(storedPending.teams) &&
      storedPending.teams.length >= 2
    ) {
      return applyCupDraw(
        workingSave,
        cupLeague,
        storedPending.round,
        shuffledMatchups(storedPending.teams),
      );
    }
    if (storedPending) {
      // El campo pudo quedarse obsoleto en un guardado anterior; jamás debe
      // resucitar el modal después de haber confirmado un salto automático.
      workingSave = { ...workingSave, cupDrawPending: null };
    }

    const cupData = initCup(country, getSeasonStartYear(workingSave.season));
    const fullSchedule = ((workingSave.cupFixtures as any)?.[`${cupLeague}_structure`]?.schedule ??
      getCupStructureForCountry(country, getSeasonStartYear(workingSave.season)).schedule) as any[];
    const isInPreliminary = !!cupData.preliminaryParticipants?.includes(workingSave.myTeamId);
    const relevantSchedule = fullSchedule.filter(
      (step) => step.round !== "Preliminar" || isInPreliminary,
    );
    const cupFixtures = Array.isArray(workingSave.cupFixtures?.[cupLeague])
      ? workingSave.cupFixtures[cupLeague]
      : [];
    const cupStart = parseDateOnly(calendarAnchors.nationalCupStart);

    // Si hay una ronda vencida que ya se sorteó, no volvemos a sortearla. Si la
    // ronda anterior aún no está completa, devolvemos el estado actualizado sin
    // bloquear el reloj: advanceTime volverá a encolar el sorteo al día siguiente.
    const dueStep = relevantSchedule.find((step) => {
      const drawDate = new Date(cupStart.getTime() + Number(step.drawMatchday) * 86400000);
      const drawIso = toDateOnly(drawDate);
      if (drawIso > date || cupFixtures.some((fixture: any) => fixture.round === step.round))
        return false;
      const previousStep = fullSchedule.find(
        (candidate) => candidate.globalSlot === step.globalSlot - 1,
      );
      return (
        !previousStep || isGlobalNationalCupRoundComplete(workingSave, previousStep.globalSlot)
      );
    });
    if (!dueStep) {
      // El evento pudo quedar en cola aunque la ronda ya se hubiera sorteado o
      // todavía no se pueda sortear por una ronda global pendiente. Limpiamos el
      // indicador de modal y dejamos que advanceTime vuelva a comprobarlo mañana.
      return workingSave.cupDrawPending ? { ...workingSave, cupDrawPending: null } : workingSave;
    }

    let drawTeams: string[];
    const firstFullStep = fullSchedule[0];
    const firstMainRound = relevantSchedule.find((step) => step.round !== "Preliminar");
    if (dueStep.round === "Preliminar") {
      drawTeams = [...(cupData.preliminaryParticipants ?? [])];
    } else if (firstFullStep?.round === "Preliminar" && dueStep.round === firstMainRound?.round) {
      const preliminaryWinners = getSurvivingCupTeams(workingSave, cupLeague);
      const mainBracketTeams = cupData.participants.filter(
        (id) => !cupData.preliminaryParticipants?.includes(id),
      );
      drawTeams = [...preliminaryWinners, ...mainBracketTeams];
    } else {
      const survivingTeams = getSurvivingCupTeams(workingSave, cupLeague);
      drawTeams = survivingTeams.length > 0 ? survivingTeams : [...cupData.participants];
    }
    if (drawTeams.length < 2) {
      console.warn(
        `[Calendar] Sorteo de copa pospuesto para ${date}: no hay suficientes equipos elegibles.`,
      );
      return workingSave.cupDrawPending ? { ...workingSave, cupDrawPending: null } : workingSave;
    }
    return applyCupDraw(workingSave, cupLeague, dueStep.round, shuffledMatchups(drawTeams));
  }

  /**
   * A selected destination date takes a lightweight path through advanceTime, so
   * the store intentionally does not enqueue that day's draw modal. Resolve the
   * user's domestic-cup draw from its persisted schedule instead; this also
   * repairs late draws whose previous worldwide round only finished a day later.
   */
  function resolveDueNationalCupDrawForJump(date: string): boolean {
    const currentSave = loadSave();
    if (!currentSave?.myTeamId) return false;

    const country = LEAGUES[currentSave.myLeague]?.country;
    if (!country) return false;
    const cupLeague = (getPrimaryLeagueForCountry(country) || currentSave.myLeague) as LeagueId;
    const seasonStartYear = getSeasonStartYear(currentSave.season);
    const cupData = initCup(country, seasonStartYear);
    const fullSchedule = ((currentSave.cupFixtures as any)?.[`${cupLeague}_structure`]?.schedule ??
      getCupStructureForCountry(country, seasonStartYear).schedule) as any[];
    const relevantSchedule = fullSchedule.filter(
      (step) =>
        step.round !== "Preliminar" ||
        cupData.preliminaryParticipants?.includes(currentSave.myTeamId),
    );
    const cupFixtures = Array.isArray(currentSave.cupFixtures?.[cupLeague])
      ? currentSave.cupFixtures[cupLeague]
      : [];
    const cupStart = parseDateOnly(getSeasonCalendarAnchors(seasonStartYear).nationalCupStart);
    const hasDueUndrawnRound = relevantSchedule.some((step) => {
      const drawDate = toDateOnly(
        new Date(cupStart.getTime() + Number(step.drawMatchday) * 86400000),
      );
      return drawDate <= date && !cupFixtures.some((fixture: any) => fixture.round === step.round);
    });

    // Don't scan/simulate the entire cup system on ordinary calendar days.
    if (!hasDueUndrawnRound && !currentSave.cupDrawPending) return false;

    const updatedSave = resolveNationalCupDraw(currentSave, date);
    if (!updatedSave) {
      warnOnce(
        `calendar-cup-draw:${date}`,
        `[calendario] no se pudo resolver el sorteo de copa del ${date}; se continúa y se reintentará.`,
      );
      return false;
    }

    const state = usePlayersStore.getState();
    const pendingQueue = (state.pendingDrawQueue ?? []).filter((draw: any) => draw !== "cup");
    usePlayersStore.setState({ pendingDrawQueue: pendingQueue, pendingCupDraw: false });

    if (updatedSave !== currentSave) {
      saveSave(updatedSave);
      setSave(updatedSave);
      return true;
    }
    return false;
  }

  function resolvePendingDrawsForJump(date: string): boolean {
    // En modo salto los sorteos son automáticos y nunca deben dejar una cola
    // pendiente que bloquee el siguiente tick del calendario.
    const store = usePlayersStore.getState();
    const queue = [...(store.pendingDrawQueue ?? [])];
    let currentSave = loadSave();
    if (!currentSave) return false;
    if (queue.length === 0) {
      if (store.pendingCupDraw || currentSave.cupDrawPending) queue.push("cup");
      if (store.pendingUclDraw) queue.push(store.pendingUclDraw as any);
    }
    if (queue.length === 0) return false;

    for (const draw of queue) {
      try {
        if (String(draw).startsWith("ceremony:")) {
          const key = String(draw).slice("ceremony:".length);
          const ceremony = getDrawCeremonies(currentSave as never, seasonStartYear).find(
            (item) => item.key === key,
          );
          if (ceremony) markDrawCeremony(currentSave as never, ceremony, seasonStartYear, true);
          saveSave(currentSave);
          usePlayersStore.getState().finishPendingDraw();
        } else if (draw === "cup") {
          const resolvedCupDraw = resolveNationalCupDraw(currentSave, date);
          if (!resolvedCupDraw) {
            warnOnce(
              `calendar-cup-draw-prepare:${date}`,
              `[calendario] no se pudo preparar el sorteo de copa del ${date}; se continúa el salto.`,
            );
          } else {
            currentSave = resolvedCupDraw;
          }
        } else if (draw === "league") {
          if (!currentSave.ucl?.drawState?.leagueDone) {
            currentSave = applyUCLLeagueDraw(
              currentSave,
              runSwissDraw(
                currentSave.ucl?.participants?.length === 36
                  ? currentSave.ucl.participants
                  : UCL_SEASON1_IDS,
              ),
            );
          }
          currentSave = simulatePendingUCLThroughDay(
            currentSave,
            uclDayOffset(date, seasonStartYear),
            currentSave.myTeamId,
          );
        } else if (draw === "playoff") {
          if (currentSave.ucl && !currentSave.ucl.drawState.playoffDone)
            currentSave = applyUCLPlayoffDraw(currentSave);
          currentSave = simulatePendingUCLThroughDay(
            currentSave,
            uclDayOffset(date, seasonStartYear),
            currentSave.myTeamId,
          );
        } else if (draw === "knockout") {
          if (currentSave.ucl && !currentSave.ucl.drawState.knockoutDone)
            currentSave = applyUCLKnockoutDraw(currentSave);
          currentSave = simulatePendingUCLThroughDay(
            currentSave,
            uclDayOffset(date, seasonStartYear),
            currentSave.myTeamId,
          );
        } else {
          const [competition, phase] = draw.split("-") as [
            "uel" | "uecl",
            "league" | "playoff" | "knockout",
          ];
          currentSave = initializeEuropeanCompetition(currentSave, competition);
          const europeanState = (currentSave as any)[competition];
          if (phase === "league" && !europeanState?.drawState?.leagueDone) {
            currentSave = applyEuropeanLeagueDraw(
              currentSave,
              competition,
              runSwissDraw(
                Array.isArray(europeanState?.participants) &&
                  europeanState.participants.length === 36
                  ? europeanState.participants
                  : getEuropeanParticipantsForSave(currentSave, competition),
              ),
            );
          } else if (phase === "playoff" && !europeanState?.drawState?.playoffDone) {
            currentSave = applyEuropeanPlayoffDraw(currentSave, competition);
          } else if (phase === "knockout" && !europeanState?.drawState?.knockoutDone) {
            currentSave = applyEuropeanKnockoutDraw(currentSave, competition);
          }
          currentSave = simulatePendingEuropeanThroughDay(
            currentSave,
            competition,
            Math.floor(
              (parseDateOnly(date).getTime() - parseDateOnly(uclStart).getTime()) / 86400000,
            ),
            currentSave.myTeamId,
          );
        }
        saveSave(currentSave);
        usePlayersStore.getState().finishPendingDraw();
      } catch (error) {
        // Anti-bloqueo: el sorteo fallido se registra una vez, se limpia
        // su aviso y el salto continúa; podrá resolverse al entrar en la
        // competición o en el siguiente auto-sorteo.
        warnOnce(
          `calendar-draw:${String(draw)}:${date}`,
          `[calendario] no se pudo resolver el sorteo ${String(draw)} del ${date}; se continúa el salto.`,
          error,
        );
        try {
          usePlayersStore.getState().finishPendingDraw();
        } catch {
          // La limpieza de la cola se fuerza al salir de la función.
        }
      }
    }
    // Publicar los cruces ya sorteados para que el calendario se actualice en
    // cuanto avanza esa fecha, pero mantener los avisos visuales silenciados.
    usePlayersStore.setState({ pendingDrawQueue: [], pendingCupDraw: false, pendingUclDraw: null });
    setSave(currentSave);
    return true;
  }

  function persistScheduledLeagueResults(date: string): any | null {
    // Primero filtrar el pequeño calendario en memoria. En un día normal no hay
    // resultados pendientes aquí, así que no hace falta leer/parsing del guardado.
    const candidates = usePlayersStore
      .getState()
      .fixtures.filter(
        (fixture) =>
          fixture.date === date &&
          fixture.isPlayed &&
          fixture.homeScore != null &&
          fixture.awayScore != null,
      );
    if (candidates.length === 0) return null;

    const currentSave = loadSave();
    if (!currentSave) return null;

    const officialFixtures = currentSave.fixtures?.[currentSave.myLeague] ?? [];
    const officialPendingIds = new Set(
      officialFixtures.filter((fixture: any) => !fixture.result).map((fixture: any) => fixture.id),
    );
    const scheduledResults = candidates
      .filter((fixture) => officialPendingIds.has(fixture.id))
      .map((fixture) => ({
        fixtureId: fixture.id,
        date: fixture.date,
        result: {
          homeGoals: Number(fixture.homeScore) || 0,
          awayGoals: Number(fixture.awayScore) || 0,
          events: [],
          cards: [],
          injuries: [],
          xgHome: 0,
          xgAway: 0,
          highlights: [],
          ratings: [],
          substitutions: [],
        },
        scoreOnly: true,
      }));

    if (scheduledResults.length === 0) return null;

    const updatedSave = commitCalendarScheduleResults(currentSave, scheduledResults);
    saveSave(updatedSave);
    // Si el commit cerró la fase regular, traer el split al calendario.
    usePlayersStore.getState().ensureLeagueSchedule();
    return updatedSave;
  }

  async function resolveIntermediateDate(date: string): Promise<boolean> {
    const store = usePlayersStore.getState();
    const teamId = store.myTeamId;
    if (!teamId) return false;
    let handled = false;
    // Suprimir primero cualquier modal del día intermedio; el partido sigue en
    // el calendario y se simulará justo después por el mismo motor rápido.
    const pendingAtStart = usePlayersStore.getState().pendingUserMatch;
    if (pendingAtStart) {
      usePlayersStore.getState().dismissMatch(pendingAtStart.id);
      handled = true;
    }
    if (
      measureCalendarJumpPhase("simulation.drawResolution", () => resolvePendingDrawsForJump(date))
    )
      handled = true;
    if (
      measureCalendarJumpPhase("simulation.dueNationalCupDraw", () =>
        resolveDueNationalCupDrawForJump(date),
      )
    )
      handled = true;

    // En días normales advanceTime ya resuelve los partidos de IA. Si un sorteo
    // bloqueó ese tick, aquí recuperamos también cualquier partido de liga que
    // quedara sin procesar. Primero IA y después el equipo del usuario.
    const scheduleMatches = usePlayersStore
      .getState()
      .fixtures.filter((fixture) => fixture.date === date && !fixture.isPlayed)
      .sort(
        (a, b) =>
          Number(involvesTeam(a, teamId)) - Number(involvesTeam(b, teamId)) ||
          a.id.localeCompare(b.id),
      );
    for (const fixture of scheduleMatches) {
      if (usePlayersStore.getState().simulateMatchForCalendarJump(fixture.id)) handled = true;
    }
    const unresolvedLeagueMatches = usePlayersStore
      .getState()
      .fixtures.filter((fixture) => fixture.date === date && !fixture.isPlayed);
    if (unresolvedLeagueMatches.length > 0) {
      const examples = unresolvedLeagueMatches
        .slice(0, 4)
        .map((fixture) => `${fixture.id} (${fixture.homeTeam}–${fixture.awayTeam})`)
        .join(", ");
      warnOnce(`calendar-unresolved-league:${date}`, `[calendario] quedan partidos de liga sin completar el ${date}; se continúa el salto y se reintentarán.`);
    }

    const persistedSave = persistScheduledLeagueResults(date);
    if (persistedSave) handled = true;
    let currentSave = persistedSave ?? loadSave();
    if (currentSave) {
      const beforePlayoffs = currentSave;
      // Esto solo corre dentro de un salto confirmado: el playoff del
      // usuario se simula como el resto, también en la fecha destino.
      // En avance normal sigue pendiente para abrirlo y jugarlo.
      currentSave = simulatePromotionPlayoffsThroughDate(currentSave, date, true);
      if (currentSave !== beforePlayoffs) {
        saveSave(currentSave);
        handled = true;
      }
      const country = LEAGUES[currentSave.myLeague]?.country;
      const cupLeague = (
        country ? getPrimaryLeagueForCountry(country) : currentSave.myLeague
      ) as LeagueId;
      const countryCup = currentSave.cupFixtures?.[cupLeague];
      if (Array.isArray(countryCup)) {
        const cupMatchdays = new Set<number>(
          countryCup
            .filter(
              (fixture: any) =>
                !fixture.promotionPlayoff &&
                !fixture.result &&
                (fixture.homeId === teamId || fixture.awayId === teamId),
            )
            .filter((fixture: any) => getCupFixtureDateIso(fixture, seasonStartYear) === date)
            .map((fixture: any) => Number(fixture.matchday)),
        );
        for (const matchday of cupMatchdays) {
          currentSave = await simulateCupMatchdayLayered(
            currentSave,
            matchday,
            undefined,
            cupLeague,
          );
          saveSave(currentSave);
          handled = true;
        }
        let unresolvedCupMatches = (currentSave?.cupFixtures?.[cupLeague] ?? []).filter(
          (fixture: any) =>
            !fixture.promotionPlayoff &&
            !fixture.result &&
            (fixture.homeId === teamId || fixture.awayId === teamId) &&
            getCupFixtureDateIso(fixture, seasonStartYear) === date,
        );
        if (unresolvedCupMatches.length > 0) {
          // Recuperación para partidas antiguas: el planificador general de copas
          // resuelve también fechas atrasadas y la copa del equipo controlado.
          currentSave = simulateNationalCupsThroughDate(currentSave, date, true);
          saveSave(currentSave);
          unresolvedCupMatches = (currentSave?.cupFixtures?.[cupLeague] ?? []).filter(
            (fixture: any) =>
              !fixture.promotionPlayoff &&
              !fixture.result &&
              (fixture.homeId === teamId || fixture.awayId === teamId) &&
              getCupFixtureDateIso(fixture, seasonStartYear) === date,
          );
          if (unresolvedCupMatches.length > 0) {
            warnOnce(`calendar-unresolved-copa:${date}`, `[calendario] quedan partidos de copa sin completar el ${date}; se continúa el salto.`);
          }
          handled = true;
        }
      }

      const uclMatchdays = new Set<number>(
        (currentSave.uclFixtures ?? [])
          .filter((fixture: any) => !fixture.result)
          .filter(
            (fixture: any) => getEuropeanFixtureDateIso(fixture, "ucl", seasonStartYear) === date,
          )
          .map((fixture: any) => Number(fixture.matchday)),
      );
      for (const matchday of uclMatchdays) {
        const dayFixtures = (currentSave.uclFixtures ?? []).filter(
          (fixture: any) => fixture.matchday === matchday && !fixture.result,
        );
        const isLeaguePhase = dayFixtures.some((fixture: any) =>
          /^Jornada\s+\d+$/i.test(String(fixture.round ?? "")),
        );
        currentSave = isLeaguePhase
          ? simulateUCLMatchday(currentSave, matchday)
          : simulateUCLKnockoutMatchday(currentSave, matchday);
        currentSave = processUCLKnockoutProgress(currentSave, uclDayOffset(date, seasonStartYear));
        saveSave(currentSave);
        handled = true;
      }
      const unresolvedUclMatches = (currentSave.uclFixtures ?? []).filter(
        (fixture: any) =>
          !fixture.result &&
          (fixture.homeId === teamId || fixture.awayId === teamId) &&
          getEuropeanFixtureDateIso(fixture, "ucl", seasonStartYear) === date,
      );
      if (unresolvedUclMatches.length > 0) {
        warnOnce(`calendar-unresolved-champions:${date}`, `[calendario] quedan partidos de Champions sin completar el ${date}; se continúa el salto.`);
      }

      for (const competition of ["uel", "uecl"] as const) {
        const fixtureKey = competition === "uel" ? "uelFixtures" : "ueclFixtures";
        const europeanMatchdays = new Set<number>(
          (((currentSave as any)[fixtureKey] ?? []) as any[])
            .filter((fixture: any) => !fixture.result)
            .filter(
              (fixture: any) =>
                getEuropeanFixtureDateIso(fixture, competition, seasonStartYear) === date,
            )
            .map((fixture: any) => Number(fixture.matchday)),
        );
        for (const matchday of europeanMatchdays) {
          const list = (((currentSave as any)[fixtureKey] ?? []) as any[]).filter(
            (fixture: any) => Number(fixture.matchday) === matchday && !fixture.result,
          );
          const isLeaguePhase = list.some((fixture: any) =>
            /^Jornada\s+\d+$/i.test(String(fixture.round ?? "")),
          );
          currentSave = isLeaguePhase
            ? simulateEuropeanLeagueMatchday(currentSave, competition, matchday)
            : simulateEuropeanKnockoutMatchday(currentSave, competition, matchday);
          const europeanOffset = Math.floor(
            (parseDateOnly(date).getTime() - parseDateOnly(uclStart).getTime()) / 86400000,
          );
          currentSave = processEuropeanKnockoutProgress(currentSave, competition, europeanOffset);
          saveSave(currentSave);
          handled = true;
        }
        const finalList = ((currentSave as any)[fixtureKey] ?? []) as any[];
        const unresolvedEuropeanMatches = finalList.filter(
          (fixture: any) =>
            !fixture.result &&
            (fixture.homeId === teamId || fixture.awayId === teamId) &&
            getEuropeanFixtureDateIso(fixture, competition, seasonStartYear) === date,
        );
        if (unresolvedEuropeanMatches.length > 0) {
          const label = competition === "uel" ? "Europa League" : "Conference League";
          warnOnce(`calendar-unresolved-europe:${competition}:${date}`, `[calendario] quedan partidos de ${label} sin completar el ${date}; se continúa el salto.`);
        }
      }
    }

    // advanceTime deja el día destino sin partidos para que el store no abra
    // interacciones manuales. En el salto se completa también esa fecha: se
    // resuelven las copas nacionales de todos los países antes de confirmar.
    if (currentSave && date === selectedJumpDate) {
      const beforeCupCount = Object.values(currentSave.cupFixtures ?? {})
        .flatMap((list: any) => (Array.isArray(list) ? list : []))
        .filter(
          (fixture: any) =>
            !fixture.result && getCupFixtureDateIso(fixture, seasonStartYear) === date,
        ).length;
      currentSave = simulateNationalCupsThroughDate(currentSave, date, true);
      if (beforeCupCount > 0) handled = true;
      saveSave(currentSave);
    }

    // Suprimir los avisos de partido que correspondían a eventos ya resueltos.
    const latest = usePlayersStore.getState();
    if (latest.pendingUserMatch) {
      const pendingId = latest.pendingUserMatch.id;
      latest.dismissMatch(pendingId);
      handled = true;
    }

    if (handled && currentSave) {
      // Los resultados europeos y de copa se reflejan en la UI tras cada fecha
      // procesada; los efectos de modal ya están bloqueados por isAdvancing/jumpActive.
      setSave(currentSave);
    }
    return handled;
  }

  const handleJumpToDate = async () => {
    const targetDate = selectedJumpDate;
    let initialDate = usePlayersStore.getState().currentDate;
    if (!targetDate || targetDate <= initialDate || jumpInProgressRef.current) return;

    // Recover legacy saves whose date crossed 30 June while season stayed old.
    // Do this before opening a calendar batch so the rollover transaction can
    // checkpoint all storage domains without racing the jump's seven-day batch.
    const saveBeforeJump = loadSave();
    if (saveBeforeJump) {
      const effectiveDate =
        initialDate > String(saveBeforeJump.currentDate ?? "")
          ? initialDate
          : String(saveBeforeJump.currentDate ?? "");
      if (isSeasonRolloverDue({ ...saveBeforeJump, currentDate: effectiveDate })) {
        try {
          setIsAdvancing(true);
          const rolled = await advanceSeasonIfDue(
            { ...saveBeforeJump, currentDate: effectiveDate },
            { allowIncompleteCompetitions: true },
          );
          if (rolled) setSave(rolled);
          initialDate = usePlayersStore.getState().currentDate;
        } catch (rolloverError) {
          const message =
            rolloverError instanceof Error ? rolloverError.message : String(rolloverError);
          console.error(
            "[Calendar] No se pudo reparar/cerrar la temporada antes del salto:",
            rolloverError,
          );
          setJumpMessage(
            `No se puede iniciar el salto hasta cerrar la temporada anterior: ${message}`,
          );
          setIsAdvancing(false);
          return;
        } finally {
          setIsAdvancing(false);
        }
      }
    }
    if (targetDate <= initialDate) {
      setJumpMessage(
        `La carrera ya está en ${initialDate} después del cierre automático de temporada.`,
      );
      return;
    }

    cancelJumpRequestedRef.current = false;
    // Cadencia de checkpoint adaptativa: serializar el save (~20 MB)
    // dominaba el salto largo (perfil 29-12-2026: 15 flushes = 22,6 s de
    // 188 s en harness). En saltos de más de 270 días se espacian a 120 (90 si pasan de 180);
    // cancelar sigue guardando el estado final en la fecha alcanzada,
    // cerrar la pestaña fuerza flush por pagehide y la frontera de
    // temporada guarda el suyo. Solo un crash/kill pierde hasta el
    // último checkpoint, con la partida intacta en ese punto y el
    // mercado/academias persistidos a la misma cadencia.
    const jumpDays = Math.max(
      0,
      Math.round((Date.parse(`${targetDate}T00:00:00Z`) - Date.parse(`${initialDate}T00:00:00Z`)) / 86_400_000),
    );
    const checkpointEveryDays = jumpDays > 270 ? 120 : jumpDays > 180 ? 90 : jumpDays > 90 ? 30 : 7;
    // Salto largo (>800 días): se encadena solo en tramos seguros de
    // ≤700 días guardando al cerrar cada uno, en vez del antiguo límite
    // fijo de 800 iteraciones que revertía al checkpoint perdiendo días
    // en silencio. La interfaz ya avisó antes de confirmar.
    const jumpPlan = planCalendarJump(initialDate, targetDate);
    const profileEnabled = startCalendarJumpProfile(initialDate, targetDate);
    let batchOpen = false;
    let outcome: "ok" | "error" = "error";
    let lastCheckpointState: any = null;
    let lastCheckpointMarketState: any = null;

    const restoreCheckpointMarketState = async () => {
      if (!lastCheckpointMarketState) return;
      try {
        applyTransferSnapshot(lastCheckpointMarketState);
        const persisted = await persistCalendarJumpMarketState();
        if (!persisted) {
          console.error(
            "[Calendar] No se pudo persistir la restauración del mercado tras el rollback.",
          );
        }
      } catch (marketRollbackError) {
        console.error(
          "[Calendar] Falló la restauración del mercado durante el rollback:",
          marketRollbackError,
        );
      }
    };

    const captureRollbackState = () => {
      const state = usePlayersStore.getState();
      return {
        ...state,
        squad: state.squad.map((player: any) => ({
          ...player,
          dynamicStats: player.dynamicStats ? { ...player.dynamicStats } : player.dynamicStats,
        })),
        fixtures: state.fixtures.map((fixture: any) => ({
          ...fixture,
          result: fixture.result ? { ...fixture.result } : fixture.result,
        })),
        stats: Object.fromEntries(
          Object.entries(state.stats ?? {}).map(([id, stat]: [string, any]) => [
            id,
            {
              ...stat,
              formHistory: Array.isArray(stat.formHistory)
                ? [...stat.formHistory]
                : stat.formHistory,
            },
          ]),
        ),
        dismissedMatchIds: [...(state.dismissedMatchIds ?? [])],
        pendingDrawQueue: (state.pendingDrawQueue ?? []).map((item: any) => ({ ...item })),
        loanedPlayers: { ...(state.loanedPlayers ?? {}) },
        clubOverrides: { ...(state.clubOverrides ?? {}) },
        dynamicPlayers: Object.fromEntries(
          Object.entries(state.dynamicPlayers ?? {}).map(([id, player]: [string, any]) => [
            id,
            {
              ...player,
              dynamicStats: player.dynamicStats ? { ...player.dynamicStats } : player.dynamicStats,
            },
          ]),
        ),
      };
    };

    // Reparación única de placeholders históricos. Se hace antes de iniciar el
    // batch, de forma que la reparación válida no dependa de cómo termine el salto.
    try {
      const officialBeforeJump = loadSave();
      if (officialBeforeJump) {
        const repaired = measureCalendarJumpPhase("calendar.repairPlaceholderResults", () =>
          repairPlaceholderCalendarResults(officialBeforeJump),
        );
        if (typeof performance !== "undefined") {
          recordCalendarJumpCounter(
            "calendar.placeholderResultsRepaired",
            repaired.repairedIds.length,
          );
        }
        if (repaired.repairedIds.length > 0) {
          saveSave(repaired.save);
          const leagueResults = new Map(
            (repaired.save.fixtures?.[repaired.save.myLeague] ?? []).map((fixture: any) => [
              fixture.id,
              fixture,
            ]),
          );
          usePlayersStore.setState((state: any) => ({
            fixtures: state.fixtures.map((fixture: any) => {
              if (!repaired.repairedIds.includes(fixture.id)) return fixture;
              const official: any = leagueResults.get(fixture.id);
              if (!official?.result) return fixture;
              return {
                ...fixture,
                isPlayed: true,
                homeScore: Number(official.result.homeGoals) || 0,
                awayScore: Number(official.result.awayGoals) || 0,
              };
            }),
          }));
        }
      }
    } catch (repairError) {
      console.warn("[Calendar] No se pudieron reparar resultados antiguos vacíos:", repairError);
    }

    // Bloquea nuevos clics mientras terminan posibles tareas del avance manual
    // anterior. Ese drenaje ocurre ANTES de abrir el batch de persistencia.
    jumpInProgressRef.current = true;
    setCalendarJumpActive(true);
    setIsAdvancing(true);
    setShowCupDrawModal(false);
    setShowUclDrawModal(false);
    setJumpStartDate(initialDate);
    setJumpMessage(null);
    clearCalendarJumpBackgroundErrors();
    try {
      await measureCalendarJumpPhase("calendar.awaitInitialBackgroundTasks", () =>
        usePlayersStore.getState().waitForCalendarBackgroundTasks(),
      );
    } catch (backgroundError) {
      setJumpMessage(
        backgroundError instanceof Error
          ? backgroundError.message
          : "No se pudieron completar las tareas previas al salto.",
      );
      jumpInProgressRef.current = false;
      setCalendarJumpActive(false);
      setJumpStartDate(null);
      setIsAdvancing(false);
      if (profileEnabled)
        finishCalendarJumpProfile(usePlayersStore.getState().currentDate, "error");
      return;
    }

    try {
      const marketPersisted = await persistCalendarJumpMarketState();
      if (!marketPersisted)
        warnOnce(
          "calendar-jump:market-initial",
          "[calendario] el mercado no confirmó el guardado inicial; el salto continúa igual.",
        );
      lastCheckpointMarketState = snapshotTransferSystem();
    } catch (marketError) {
      warnOnce(
        "calendar-jump:market-initial-error",
        "[calendario] no se pudo guardar el mercado antes del salto; el salto continúa igual.",
        marketError,
      );
    }

    batchOpen = beginSaveBatch({ checkpointEveryDays });
    if (!batchOpen)
      warnOnce(
        "calendar-jump:batch-initial",
        "[calendario] no se pudo abrir el guardado por lotes; el salto continúa con guardado directo.",
      );

    let iterations = 0;
    let lastRolledFromSeason: string | null = null;
    try {
      await usePlayersStore.getState().beginCalendarJumpAcademyAiBatch();
      lastCheckpointState = captureRollbackState();

      const performBoundaryRollover = async (): Promise<boolean> => {
        const storeState = usePlayersStore.getState();
        const stored = loadSave();
        if (!stored) throw new Error("No hay una partida activa para cerrar la temporada.");
        const effectiveDate =
          storeState.currentDate > String(stored.currentDate ?? "")
            ? storeState.currentDate
            : String(stored.currentDate ?? "");
        const effectiveSave =
          effectiveDate === stored.currentDate ? stored : { ...stored, currentDate: effectiveDate };
        if (!isSeasonRolloverDue(effectiveSave)) return false;
        // Keep the existing checkpoint cadence, but split the storage batch at
        // the season boundary. Rollover itself writes a transaction checkpoint.
        await measureCalendarJumpPhase("calendar.rollover.awaitBackgroundTasks", () =>
          usePlayersStore.getState().waitForCalendarBackgroundTasks(),
        );
        await measureCalendarJumpPhase("calendar.rollover.flushAcademyAi", () =>
          usePlayersStore.getState().flushCalendarJumpAcademyAiChanges(),
        );
        const marketPersisted = await persistCalendarJumpMarketState();
        if (!marketPersisted)
          warnOnce(
            "calendar-jump:market-boundary",
            "[calendario] el mercado no confirmó el guardado antes del cierre; se cierra la temporada igual.",
          );
        lastCheckpointMarketState = snapshotTransferSystem();
        saveSave(effectiveSave);
        if (batchOpen) {
          if (!endSaveBatch())
            warnOnce(
              "calendar-jump:checkpoint-boundary",
              "[calendario] no se confirmó el checkpoint del 30 de junio; se cierra la temporada igual.",
            );
          batchOpen = false;
        }
        await usePlayersStore.getState().finishCalendarJumpAcademyAiBatch();

        const readiness = canAdvanceToNextSeason(effectiveSave);
        if (!readiness.ok) {
          // En un salto confirmado la temporada cambia SIEMPRE: lo que
          // quede pendiente se archiva como fondo, nunca bloquea el cierre.
          warnOnce(
            `calendar-jump:readiness:${effectiveSave.season}`,
            `[calendario] cierre con competiciones pendientes (${readiness.reason ?? "sin detalle"}); se cambia de temporada igual.`,
          );
        }

        const closedSeason = effectiveSave.season;
        const nextSave = await measureCalendarJumpPhase("calendar.seasonRollover", () =>
          advanceSeasonIfDue(effectiveSave, {
            allowIncompleteCompetitions: true,
            onProgress: (progress) => setJumpMessage(progress.message),
          }),
        );
        if (!nextSave || nextSave.season === closedSeason) {
          throw new Error(`El cierre de ${closedSeason} no generó la temporada siguiente.`);
        }
        lastRolledFromSeason = closedSeason;
        setSave(nextSave);
        setJumpMessage(`Temporada ${closedSeason} cerrada; continuando con ${nextSave.season}…`);

        // The new season is now a valid rollback point. Open a fresh seven-day
        // batch instead of carrying the old season's pending writes across.
        lastCheckpointState = captureRollbackState();
        lastCheckpointMarketState = snapshotTransferSystem();
        batchOpen = beginSaveBatch({ checkpointEveryDays });
        if (!batchOpen)
          warnOnce(
            "calendar-jump:batch-resume",
            `[calendario] temporada ${nextSave.season} cerrada sin reanudar el guardado por lotes; el salto continúa.`,
          );
        await usePlayersStore.getState().beginCalendarJumpAcademyAiBatch();
        lastCheckpointState = captureRollbackState();
        lastCheckpointMarketState = snapshotTransferSystem();
        return true;
      };

      // Cierre de tramo en saltos largos: fuerza un checkpoint completo
      // (partida + mercado + academias) para que un fallo posterior solo
      // pueda revertir hasta aquí, nunca perder el tramo entero.
      let jumpSegmentIndex = 0;
      const commitJumpSegmentIfDue = async () => {
        if (jumpPlan.segments.length < 2) return;
        const segment = jumpPlan.segments[jumpSegmentIndex];
        if (!segment) return;
        const now = usePlayersStore.getState().currentDate;
        if (now < segment.to || now >= targetDate) return;
        await measureCalendarJumpPhase("calendar.awaitSegmentBackgroundTasks", () =>
          usePlayersStore.getState().waitForCalendarBackgroundTasks(),
        );
        await measureCalendarJumpPhase("calendar.flushAcademyAiSegment", () =>
          usePlayersStore.getState().flushCalendarJumpAcademyAiChanges(),
        );
        const marketPersisted = await persistCalendarJumpMarketState();
        if (!marketPersisted)
          warnOnce(
            "calendar-jump:market-segment",
            `[calendario] mercado sin confirmar al cerrar el tramo ${segment.index}; el salto continúa.`,
          );
        let checkpoint = checkpointSaveBatchDay();
        let guard = 0;
        while (!checkpoint.checkpointed && guard++ < checkpointEveryDays) {
          checkpoint = checkpointSaveBatchDay();
        }
        if (!checkpoint.persisted) {
          warnOnce(
            "calendar-jump:segment-save",
            `[calendario] tramo ${segment.index} sin confirmar; se reintentará al día siguiente.`,
          );
          return;
        }
        lastCheckpointState = captureRollbackState();
        lastCheckpointMarketState = snapshotTransferSystem();
        jumpSegmentIndex += 1;
        setJumpMessage(
          `Tramo ${segment.index} de ${jumpPlan.segments.length} guardado hasta el ${parseDateOnly(now).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" })}; continuando el salto…`,
        );
      };

      while (
        usePlayersStore.getState().currentDate < targetDate &&
        iterations < maxJumpIterations(jumpDays) &&
        !cancelJumpRequestedRef.current
      ) {
        // This also handles a legacy save that entered the loop already at 30 June.
        const beforeBoundarySave = loadSave();
        if (
          beforeBoundarySave &&
          isSeasonRolloverDue({
            ...beforeBoundarySave,
            currentDate:
              usePlayersStore.getState().currentDate > String(beforeBoundarySave.currentDate ?? "")
                ? usePlayersStore.getState().currentDate
                : String(beforeBoundarySave.currentDate ?? ""),
          })
        ) {
          const rolled = await performBoundaryRollover();
          if (rolled) continue;
          throw new Error(
            `La temporada ${beforeBoundarySave.season} llegó a su fecha de cierre, pero no se pudo ejecutar la transición.`,
          );
        }

        iterations += 1;
        recordCalendarJumpCounter("calendar.loopIterations");
        const before = usePlayersStore.getState().currentDate;
        setJumpMessage(
          `${jumpPlan.segments.length > 1 ? `Tramo ${Math.min(jumpSegmentIndex + 1, jumpPlan.segments.length)} de ${jumpPlan.segments.length} · ` : ""}Procesando ${parseDateOnly(before).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" })}…`,
        );

        // Modo jump avanza día a día. advanceTime actualiza el reloj y sus tareas
        // base; resolveIntermediateDate cierra todos los partidos/sorteos de la
        // fecha recién alcanzada, también la fecha destino.
        const advanced = measureCalendarJumpPhase("calendar.advanceTime", () =>
          advanceTime(1, { simulateAllLeagues: true, mode: "jump", targetDate }),
        );
        const after = usePlayersStore.getState().currentDate;
        recordCalendarJumpCounter("calendar.advanceTime.calls");

        if (after === before || advanced === 0) {
          // El reloj se puede detener para un sorteo o un partido del usuario.
          // Resolvemos el evento y repetimos el mismo día hasta que el pipeline
          // normal pueda continuar; no se descarta ni se salta el bloqueo.
          const dateToResolve = after === before ? before : after;
          const handled = await measureCalendarJumpPhase("calendar.resolveIntermediateDate", () =>
            resolveIntermediateDate(dateToResolve),
          );
          if (!handled && usePlayersStore.getState().currentDate === before) {
            // Evento imposible de resolver: se fuerza el reloj un día y se
            // sigue el salto; un partido/sorteo suelto nunca revierte el
            // salto entero ni deja la carrera atrapada en una fecha.
            warnOnce(
              `calendar-jump:stuck:${before}`,
              `[calendario] evento sin resolver el ${before}; se fuerza el avance al día siguiente.`,
            );
            usePlayersStore.setState({
              currentDate: addDaysToIso(before, 1),
              pendingUserMatch: null,
              pendingCupDraw: false,
              pendingUclDraw: null,
              pendingDrawQueue: [],
            } as never);
          }

          const currentAfterResolve = usePlayersStore.getState().currentDate;
          await measureCalendarJumpPhase("calendar.yieldToBrowser", waitForCalendarEffects);
          if (currentAfterResolve > before) {
            recordCalendarJumpCounter("calendar.daysAdvanced");
            const checkpointDue = isSaveBatchCheckpointDueNextDay();
            if (checkpointDue) {
              await measureCalendarJumpPhase("calendar.awaitCheckpointBackgroundTasks", () =>
                usePlayersStore.getState().waitForCalendarBackgroundTasks(),
              );
              await measureCalendarJumpPhase("calendar.flushAcademyAiCheckpoint", () =>
                usePlayersStore.getState().flushCalendarJumpAcademyAiChanges(),
              );
              const marketPersisted = await persistCalendarJumpMarketState();
              if (!marketPersisted)
                warnOnce(
                  "calendar-jump:market-checkpoint",
                  `[calendario] mercado sin confirmar en el checkpoint del ${currentAfterResolve}; el salto continúa.`,
                );
            }
            const checkpoint = checkpointSaveBatchDay();
            if (!checkpoint.persisted)
              warnOnce(
                "calendar-jump:checkpoint-save",
                `[calendario] checkpoint del ${currentAfterResolve} sin confirmar; el salto continúa y se reintentará en el siguiente.`,
              );
            if (checkpoint.checkpointed) {
              lastCheckpointState = captureRollbackState();
              lastCheckpointMarketState = snapshotTransferSystem();
            }
          }
          await commitJumpSegmentIfDue();
          continue;
        }

        // Cerrar los partidos/sorteos de la fecha que acaba de abrirse,
        // incluida la fecha destino. En un salto confirmado no debe quedar un
        // partido de copa/Europa convertido en un modal manual al terminar.
        await measureCalendarJumpPhase("calendar.resolveIntermediateDate", () =>
          resolveIntermediateDate(after),
        );

        recordCalendarJumpCounter("calendar.daysAdvanced");
        await measureCalendarJumpPhase("calendar.yieldToBrowser", waitForCalendarEffects);
        const checkpointDue = isSaveBatchCheckpointDueNextDay();
        if (checkpointDue) {
          await measureCalendarJumpPhase("calendar.awaitCheckpointBackgroundTasks", () =>
            usePlayersStore.getState().waitForCalendarBackgroundTasks(),
          );
          await measureCalendarJumpPhase("calendar.flushAcademyAiCheckpoint", () =>
            usePlayersStore.getState().flushCalendarJumpAcademyAiChanges(),
          );
          const marketPersisted = await persistCalendarJumpMarketState();
          if (!marketPersisted)
            warnOnce(
              "calendar-jump:market-checkpoint",
              `[calendario] mercado sin confirmar en el checkpoint del ${after}; el salto continúa.`,
            );
        }

        const checkpoint = checkpointSaveBatchDay();
        if (!checkpoint.persisted)
          warnOnce(
            "calendar-jump:checkpoint-save",
            `[calendario] checkpoint del ${after} sin confirmar; el salto continúa y se reintentará en el siguiente.`,
          );
        if (checkpoint.checkpointed) {
          lastCheckpointState = captureRollbackState();
          lastCheckpointMarketState = snapshotTransferSystem();
        }
        await commitJumpSegmentIfDue();
      }

      // If the selected target itself is 30 June, the loop exits on that day;
      // close the season before reporting success (the visible clock becomes 1 July).
      const saveAfterLoop = loadSave();
      const dateAfterLoop = usePlayersStore.getState().currentDate;
      if (saveAfterLoop && isSeasonRolloverDue({ ...saveAfterLoop, currentDate: dateAfterLoop })) {
        await performBoundaryRollover();
      }

      const finalLoopDate = usePlayersStore.getState().currentDate;
      const targetWasRolloverDay = Boolean(
        lastRolledFromSeason &&
        targetDate === getSeasonRolloverDates(lastRolledFromSeason).endDate &&
        finalLoopDate === addDaysToIso(targetDate, 1),
      );
      // Garantía de cierre del salto: ninguna competición con sorteo,
      // ceremonia o eliminatoria puede quedar parada aunque un día
      // intermedio se hubiera forzado o una ceremonia hubiera quedado en
      // cola: copas nacionales, Champions/Europa/Conference (sorteo y
      // partidos del usuario incluidos), previas, supercopas, Concacaf,
      // Intercontinental, Libertadores/Sudamericana/AFC y playoffs de
      // ascenso/descenso con el club vivo. Si el salto cruzó de temporada,
      // lo viejo ya se archivó en el rollover y no se toca la temporada
      // nueva con la fecha antigua.
      try {
        const cupSave = loadSave();
        if (cupSave) {
          const seasonYear = getSeasonStartYear(cupSave.season);
          const cupDate = finalLoopDate < targetDate ? finalLoopDate : targetDate;
          if (cupDate >= `${seasonYear}-07-01` && cupDate <= `${seasonYear + 1}-06-30`) {
            const completed = measureCalendarJumpPhase("simulation.cups.finalGuarantee", () =>
              completeCompetitionsThroughDate(cupSave, cupDate),
            );
            saveSave(completed);
            usePlayersStore.setState({
              pendingCupDraw: false,
              pendingUclDraw: null,
              pendingDrawQueue: [],
            } as never);
            setSave(completed);
          }
        }
      } catch (cupError) {
        warnOnce(
          `calendar-jump:cups-final:${targetDate}`,
          "[calendario] no se pudo cerrar la puesta al día de competiciones al terminar el salto; se reintentará al avanzar.",
          cupError,
        );
      }

      const cancelledByUser = cancelJumpRequestedRef.current;
      if (!cancelledByUser && finalLoopDate !== targetDate && !targetWasRolloverDay) {
        throw new Error(
          iterations >= maxJumpIterations(jumpDays)
            ? `El salto se detuvo por seguridad en ${finalLoopDate}, antes de la fecha solicitada ${targetDate}.`
            : `El calendario se detuvo en ${finalLoopDate}, antes de la fecha solicitada ${targetDate}.`,
        );
      }

      await measureCalendarJumpPhase("calendar.awaitBackgroundTasks", () =>
        usePlayersStore.getState().waitForCalendarBackgroundTasks(),
      );
      await measureCalendarJumpPhase("calendar.flushAcademyAiFinal", () =>
        usePlayersStore.getState().flushCalendarJumpAcademyAiChanges(),
      );
      await measureCalendarJumpPhase("calendar.finalYield", waitForCalendarEffects);

      // El mercado vive en IndexedDB separado; se persiste y confirma ANTES del
      // commit final del SaveGame para evitar declarar éxito con ese sidecar pendiente.
      const finalMarketPersisted = await persistCalendarJumpMarketState();
      if (!finalMarketPersisted)
        warnOnce(
          "calendar-jump:market-final",
          "[calendario] el mercado no confirmó el guardado final; el salto se confirma con el SaveGame.",
        );

      // Una única persistencia final, salvo checkpoints de seguridad cada 7 días.
      if (!endSaveBatch()) {
        // endSaveBatch conserva su snapshot si el guardado final falla; abort lo
        // restaura en memoria para que la carrera no parezca completada sin guardarse.
        const checkpointSave = abortSaveBatch();
        batchOpen = false;
        if (lastCheckpointState) {
          usePlayersStore.setState(lastCheckpointState, true);
          usePlayersStore.getState().init();
        }
        if (checkpointSave) setSave(checkpointSave);
        throw new Error(
          "No se pudo guardar el estado final del salto. Se ha restaurado el último checkpoint válido.",
        );
      }
      batchOpen = false;
      await usePlayersStore.getState().finishCalendarJumpAcademyAiBatch();

      const finalDate = usePlayersStore.getState().currentDate;
      setSave(loadSave());
      setSelectedJumpDate(null);
      setJumpMessage(
        cancelledByUser
          ? `Salto cancelado. La carrera se ha guardado en el ${parseDateOnly(finalDate).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" })}.`
          : `Calendario avanzado hasta el ${parseDateOnly(finalDate).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" })}. Se han simulado los partidos y resuelto los sorteos hasta esa fecha, incluido el día destino.`,
      );
      outcome = "ok";
    } catch (error) {
      const errorDetails =
        error instanceof Error
          ? `${error.name}: ${error.message || "(sin mensaje)"}${error.stack ? `\n${error.stack}` : ""}`
          : typeof error === "string"
            ? error
            : (() => {
                try {
                  return JSON.stringify(error);
                } catch {
                  return String(error);
                }
              })();
      console.error(
        "[Calendar] Error al saltar hasta la fecha seleccionada:\n" + errorDetails,
        error,
      );
      try {
        await usePlayersStore.getState().waitForCalendarBackgroundTasks();
      } catch (backgroundError) {
        console.warn(
          "[Calendar] No se pudieron drenar todas las tareas de fondo antes del rollback:",
          backgroundError,
        );
      }
      try {
        await usePlayersStore.getState().discardCalendarJumpAcademyAiChanges();
      } catch (academyRollbackError) {
        console.error(
          "[Calendar] No se pudieron descartar las academias de IA pendientes:",
          academyRollbackError,
        );
      }
      try {
        await usePlayersStore.getState().finishCalendarJumpAcademyAiBatch();
      } catch (academyBatchError) {
        console.error(
          "[Calendar] No se pudo cerrar el modo batch de academias IA:",
          academyBatchError,
        );
      }
      clearCalendarJumpBackgroundErrors();
      let restoredDate: string | null = null;
      if (batchOpen) {
        const checkpointSave = abortSaveBatch();
        batchOpen = false;
        if (lastCheckpointState) {
          usePlayersStore.setState(lastCheckpointState, true);
          usePlayersStore.getState().init();
        }
        if (checkpointSave) setSave(checkpointSave);
        else setSave(loadSave());
        restoredDate =
          lastCheckpointState?.currentDate ??
          checkpointSave?.currentDate ??
          usePlayersStore.getState().currentDate;
      }
      await restoreCheckpointMarketState();
      const baseMessage =
        error instanceof Error && error.message
          ? error.message
          : typeof error === "string" && error
            ? error
            : "No se ha podido completar el salto de calendario. Consulta la consola para ver el error exacto.";
      // Ninguna reversión en silencio: se dice la fecha exacta restaurada.
      setJumpMessage(
        restoredDate
          ? `${baseMessage} Se ha restaurado el último tramo guardado, con la carrera en el ${parseDateOnly(restoredDate).toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" })}.`
          : baseMessage,
      );
    } finally {
      const finalDate = usePlayersStore.getState().currentDate;
      jumpInProgressRef.current = false;
      setCalendarJumpActive(false);
      setJumpStartDate(null);
      setIsAdvancing(false);
      cancelJumpRequestedRef.current = false;
      if (profileEnabled) finishCalendarJumpProfile(finalDate, outcome);
    }
  };

  const handleCupDrawComplete = (matchups: [string, string][]) => {
    if (!save?.cupDrawPending) return;

    // Get the primary league for the user's country (the league that holds the cup)

    const userCountry = LEAGUES[save.myLeague]?.country;

    const primaryLeague = userCountry ? getPrimaryLeagueForCountry(userCountry) : save.myLeague;

    const cupKey = (primaryLeague || save.myLeague) as LeagueId;

    const next = applyCupDraw(save, cupKey, save.cupDrawPending.round, matchups);

    saveSave(next);

    // Reload the save to ensure UI updates

    const reloaded = loadSave();

    if (reloaded) {
      setSave(reloaded);
    }
    ensureLeagueSchedule();

    setShowCupDrawModal(false);

    clearPendingCupDraw();

    // Clear the notification flag so it can show again for future rounds

    sessionStorage.removeItem("cupDrawNotified");
  };

  const onCurrentMonth = viewYear === gameDate.getFullYear() && viewMonth === gameDate.getMonth();

  return (
    <div className="lr-page">
      <LockerRoom />
      <div className="relative p-4 md:p-6 max-w-7xl mx-auto">
        <div className="flex flex-wrap items-start justify-between gap-4 mb-6">
          <div>
            <h1 className="text-2xl font-black">Calendario</h1>

            <p className="text-xs text-muted-foreground mt-1 capitalize">
              Día actual del juego · avanza el tiempo para abrir ventanas de mercado
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!!pendingMatch || isAdvancing}
              onClick={handleAdvanceDay}
              className="px-4 py-2.5 rounded-lg bg-primary text-primary-foreground text-sm font-bold hover:brightness-110 transition shadow-[0_0_12px_hsl(var(--primary)/0.35)] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {isAdvancing ? "Simulando..." : "Avanzar día"}
            </button>
          </div>
        </div>

        <MarketStatusBanner variant="desk" className="mb-7" />

        {pendingPlayoffFixture && (
          <div
            className="mb-6 rounded-xl border border-primary/50 bg-primary/10 p-4 flex flex-wrap items-center justify-between gap-3"
            role="status"
          >
            <div>
              <p className="font-black">Día de playoff: ¡tienes partido!</p>
              <p className="text-sm text-muted-foreground">
                {teamById(pendingPlayoffFixture.homeId)?.name ?? pendingPlayoffFixture.homeId}
                {" vs "}
                {teamById(pendingPlayoffFixture.awayId)?.name ?? pendingPlayoffFixture.awayId}
                {" · "}
                {pendingPlayoffFixture.round || "Playoff de ascenso/permanencia"}
              </p>
            </div>
            <button
              type="button"
              onClick={() =>
                navigate({
                  to: "/match",
                  state: {
                    matchType: "CUP",
                    cupRound: pendingPlayoffFixture.round,
                    fixtureId: pendingPlayoffFixture.id,
                  } as any,
                })
              }
              className="px-4 py-2 rounded-lg bg-primary text-primary-foreground text-sm font-bold hover:brightness-110"
            >
              Jugar partido
            </button>
          </div>
        )}

        <div className="grid gap-8 xl:grid-cols-[minmax(0,1fr)_19rem] xl:items-start">
          <DeskCalendar
            year={viewYear}
            month={viewMonth}
            onPrev={prevMonth}
            onNext={nextMonth}
            onToday={goToToday}
            showToday={!onCurrentMonth}
            getDay={getDay}
            selectedIso={inspectDate ?? selectedJumpDate}
            onSelect={handleSelectDay}
            renderCrest={renderCrest}
            clubCrest={myTeamId ? <CalendarTeamLogo teamId={myTeamId} size={28} /> : undefined}
            clubName={myTeamId ? teamNameOf(myTeamId) : undefined}
            seasonLabel={`Temporada ${seasonStartYear}/${String((seasonStartYear + 1) % 100).padStart(2, "0")}`}
            legendCompetitions={legendCompetitions}
            legendDrawCompetitions={drawCompetitions}
          />

          <aside className="flex flex-col gap-4 xl:sticky xl:top-4">
            {(() => {
              const iso = inspectDate ?? currentDateIso;
              if (!iso) return null;
              const date = parseDateOnly(iso);
              return (
                <DayDetailCard
                  date={date}
                  info={getDay(iso, date)}
                  renderCrest={renderCrest}
                  teamName={teamNameOf}
                  onOpenDraw={handleOpenDraw}
                >
                  {selectedJumpDate && selectedJumpDate > currentDateIso && (
                    <div className="mt-4 flex flex-col gap-3 rounded-xl border border-primary/30 bg-primary/5 p-4">
                      <div>
                        <p className="text-sm font-bold">
                          Saltar al{" "}
                          {parseDateOnly(selectedJumpDate).toLocaleDateString("es-ES", {
                            day: "numeric",
                            month: "long",
                            year: "numeric",
                          })}
                        </p>
                        {isAdvancing ? (
                          <p className="mt-1 text-xs text-muted-foreground" aria-live="polite">
                            Procesando{" "}
                            {parseDateOnly(currentDateIso).toLocaleDateString("es-ES", {
                              day: "numeric",
                              month: "short",
                              year: "numeric",
                            })}{" "}
                            · quedan{" "}
                            {Math.max(
                              0,
                              Math.round(
                                (parseDateOnly(selectedJumpDate).getTime() -
                                  parseDateOnly(currentDateIso).getTime()) /
                                  86400000,
                              ),
                            )}{" "}
                            días
                          </p>
                        ) : (
                          <p className="mt-1 text-xs text-muted-foreground">
                            Se simularán los días intermedios en orden, incluidos partidos, sorteos,
                            estadísticas, sanciones, lesiones y eventos del mercado. Los eventos del
                            propio día seleccionado quedarán pendientes como de costumbre.
                          </p>
                        )}
                        {(() => {
                          const plan = planCalendarJump(currentDateIso, selectedJumpDate);
                          if (!plan.needsNotice) return null;
                          return (
                            <p
                              className="mt-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs font-semibold"
                              role="alert"
                            >
                              Salto largo de {plan.days} días: se hará en {plan.segments.length}{" "}
                              tramos seguros, guardando al terminar cada uno, hasta llegar al{" "}
                              {parseDateOnly(selectedJumpDate).toLocaleDateString("es-ES", {
                                day: "numeric",
                                month: "long",
                                year: "numeric",
                              })}
                              . Tardará un buen rato; si lo detienes, se guardará lo avanzado.
                            </p>
                          );
                        })()}
                        {isAdvancing && jumpStartDate && (
                          <div
                            className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-muted"
                            aria-label="Progreso del salto"
                          >
                            <div
                              className="h-full rounded-full bg-primary transition-[width] duration-100"
                              style={{
                                width: `${Math.max(0, Math.min(100, ((parseDateOnly(currentDateIso).getTime() - parseDateOnly(jumpStartDate).getTime()) / Math.max(1, parseDateOnly(selectedJumpDate).getTime() - parseDateOnly(jumpStartDate).getTime())) * 100))}%`,
                              }}
                            />
                          </div>
                        )}
                      </div>
                      <div className="flex shrink-0 gap-2">
                        <button
                          type="button"
                          disabled={false}
                          onClick={() => {
                            if (isAdvancing) {
                              cancelJumpRequestedRef.current = true;
                              setJumpMessage("Cancelando el salto al terminar el día en curso…");
                            } else {
                              setSelectedJumpDate(null);
                            }
                          }}
                          className="rounded-lg border border-border px-3 py-2 text-xs font-bold hover:bg-muted disabled:opacity-50"
                        >
                          {isAdvancing ? "Detener avance" : "Cancelar"}
                        </button>
                        <button
                          type="button"
                          disabled={
                            isAdvancing || !selectedJumpDate || selectedJumpDate <= currentDateIso
                          }
                          onClick={handleJumpToDate}
                          className="rounded-lg bg-primary px-4 py-2 text-xs font-black text-primary-foreground shadow-sm hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {isAdvancing
                            ? `Simulando ${Math.max(0, Math.round((parseDateOnly(selectedJumpDate).getTime() - parseDateOnly(currentDateIso).getTime()) / 86400000))} días…`
                            : planCalendarJump(currentDateIso, selectedJumpDate).needsNotice
                              ? `Confirmar salto en ${planCalendarJump(currentDateIso, selectedJumpDate).segments.length} tramos`
                              : "Confirmar salto"}
                        </button>
                      </div>
                    </div>
                  )}
                </DayDetailCard>
              );
            })()}

            {jumpMessage && (
              <div className="rounded-lg border border-border bg-card/70 px-4 py-3 text-xs text-muted-foreground">
                <p>{jumpMessage}</p>
                {/temporada|competiciones pendientes|partidos pendientes|cierre/i.test(
                  jumpMessage,
                ) && (
                  <Link
                    to="/season"
                    className="mt-2 inline-flex font-bold text-primary underline underline-offset-2"
                  >
                    Abrir gestión y cierre de temporada
                  </Link>
                )}
              </div>
            )}
          </aside>
        </div>

        {showUclDrawModal &&
          activePendingDraw &&
          activePendingDraw !== "cup" &&
          (activePendingDraw.startsWith("uel-") || activePendingDraw.startsWith("uecl-") ? (
            <EuropeanDrawModal
              type={activePendingDraw.split("-")[1] as "league" | "playoff" | "knockout"}
              competition={activePendingDraw.startsWith("uel-") ? "uel" : "uecl"}
              save={save!}
              onClose={() => {
                setShowUclDrawModal(false);
                setSave(loadSave());
              }}
              onComplete={(updated) => {
                const comp = activePendingDraw.startsWith("uel-") ? "uel" : "uecl";
                const offset = uclDayOffset(
                  usePlayersStore.getState().currentDate,
                  seasonStartYear,
                );
                const synced = simulatePendingEuropeanThroughDay(
                  updated,
                  comp,
                  offset,
                  updated.myTeamId,
                );
                saveSave(synced);
                setSave(loadSave());
                ensureLeagueSchedule();
                setShowUclDrawModal(false);
                finishPendingDraw();
              }}
            />
          ) : (
            <UCLDrawModal
              type={activePendingDraw as "league" | "playoff" | "knockout"}
              save={save!}
              onClose={() => {
                setShowUclDrawModal(false);
                setSave(loadSave());
              }}
              onComplete={(updated) => {
                const offset = uclDayOffset(
                  usePlayersStore.getState().currentDate,
                  seasonStartYear,
                );
                const synced = simulatePendingUCLThroughDay(updated, offset, updated.myTeamId);
                saveSave(synced);
                setSave(loadSave());
                ensureLeagueSchedule();
                setShowUclDrawModal(false);
                finishPendingDraw();
              }}
            />
          ))}

        {activeCeremony && save && (
          <DrawCeremonyModal
            ceremony={activeCeremony}
            myTeamId={save.myTeamId}
            currentDate={currentDateIso}
            onClose={() => {
              // Cerrar sin completar no pierde el sorteo: sigue en cola y
              // el acceso del calendario/GameDayBar lo reabre.
              setSave(loadSave());
            }}
            onComplete={() => {
              const updated = loadSave();
              if (updated) {
                markDrawCeremony(updated as never, activeCeremony, seasonStartYear, false);
                saveSave(updated);
                setSave(updated);
              }
              finishPendingDraw();
            }}
          />
        )}

        {viewingCeremony && save && (
          <DrawCeremonyModal
            ceremony={viewingCeremony.ceremony}
            myTeamId={save.myTeamId}
            auto={viewingCeremony.auto}
            currentDate={currentDateIso}
            onClose={() => setViewingCeremony(null)}
            onComplete={() => setViewingCeremony(null)}
          />
        )}

        {viewingEuropeanDraw && save && viewingEuropeanDraw.competition === "ucl" && (
          <UCLDrawModal
            type={viewingEuropeanDraw.type}
            save={save}
            readOnly
            currentDate={currentDateIso}
            onClose={() => setViewingEuropeanDraw(null)}
            onComplete={() => setViewingEuropeanDraw(null)}
          />
        )}
        {viewingEuropeanDraw && save && viewingEuropeanDraw.competition !== "ucl" && (
          <EuropeanDrawModal
            type={viewingEuropeanDraw.type}
            competition={viewingEuropeanDraw.competition}
            save={save}
            readOnly
            currentDate={currentDateIso}
            onClose={() => setViewingEuropeanDraw(null)}
            onComplete={() => setViewingEuropeanDraw(null)}
          />
        )}

        {viewingCupDraw && save && (
          <DrawCeremonyModal
            ceremony={{
              key: "cup",
              comp: "cup",
              label: `Sorteo de copa · ${viewingCupDraw.round}`,
              date: viewingCupDraw.date,
              participants: viewingCupDraw.participants,
              userParticipates: viewingCupDraw.participants.includes(save.myTeamId),
              pairings: viewingCupDraw.pairings,
              note:
                viewingCupDraw.pairings.length > 0
                  ? "Cruces de esta ronda de copa."
                  : "Esta ronda aún no se ha sorteado; el acceso queda en el calendario.",
            }}
            myTeamId={save.myTeamId}
            auto
            currentDate={currentDateIso}
            onClose={() => setViewingCupDraw(null)}
            onComplete={() => setViewingCupDraw(null)}
          />
        )}

        {save?.cupDrawPending && (
          <CupDrawModal
            isOpen={showCupDrawModal}
            onClose={() => {
              setShowCupDrawModal(false);

              clearPendingCupDraw();

              const updated = loadSave();

              if (updated) {
                updated.cupDrawPending = null;

                saveSave(updated);

                setSave(updated);
              }
            }}
            round={save.cupDrawPending.round}
            teams={save.cupDrawPending.teams}
            league={save.cupDrawPending.league}
            onComplete={(matchups) => {
              const updated = loadSave();

              if (updated && save.cupDrawPending) {
                const withDraw = applyCupDraw(
                  updated,
                  save.cupDrawPending.league,
                  save.cupDrawPending.round,
                  matchups,
                );
                withDraw.cupDrawPending = null;

                saveSave(withDraw);

                setSave(withDraw);
                ensureLeagueSchedule();
                setShowCupDrawModal(false);
                finishPendingDraw();
              }
            }}
          />
        )}
      </div>
    </div>
  );
}
