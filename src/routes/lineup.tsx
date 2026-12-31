import { createFileRoute, Link, useNavigate, useSearch, useLocation } from "@tanstack/react-router";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  loadSave,
  SaveGame,
  saveSave,
  setLineup,
  setFormation,
  setSubstitutes,
  getMyNextFixtureAny,
} from "@/lib/store";
import { teamById, LEAGUES, type LeagueId } from "@/data/teams";
import { TeamLogo } from "@/components/TeamLogo";
import { bestStartingLineup, maximumWeightLineupAssignment, type Player } from "@/data/players";
import { PlayersLoading, usePlayersReady } from "@/components/PlayersLoading";
import {
  fcPlayerById,
  injuryRemainingDays,
  isPlayerInjuredAtDate,
  usePlayersStore,
} from "@/store/playersStore";
import { FootballPitch, PlayerNode, slotText } from "@/components/FootballPitch";
import { RoomBackdrop } from "@/components/RoomBackdrop";
import { LineupHeader, formationShort } from "@/components/lineup/LineupHeader";
import { PlayerFace } from "@/components/PlayerFace";
import { MoodFace } from "@/components/MoodFace";
import { SQUAD_ROLE_LABELS } from "@/lib/squadRoles";
import { faceUrl } from "@/lib/playerFaces";
import {
  ALL_FORMATIONS,
  FORMATION_COORDINATES,
  getFormationPositions,
  slotPosCode,
  type FormationName,
  type PositionRole,
} from "@/lib/formations";
import { formationDescription } from "@/lib/formationEffect";
import {
  canPlayPosition,
  formatPositions,
  isNaturalFor,
  playerPosCodes,
  POS_NAME,
  POSITION_GROUP_ORDER,
  positionGroupFromCode,
  type PositionGroup,
  type PosCode,
} from "@/lib/positions";
import { toast } from "sonner";
import {
  loadTactics,
  saveTactics,
  loadTacticPlans,
  saveTacticPlans,
  createTacticPlan,
  type TacticPlanState,
  type TeamTactics,
  type TacticalSystem,
  type TacticalMentality,
  DEFAULT_TACTICS,
  TACTICAL_SYSTEMS_FOR_UI,
  TACTICAL_MENTALITIES,
  TACTICAL_OPTIONS_BY_MENTALITY,
  TACTICAL_GAME_STYLES,
  setTacticalSystem,
  setTacticalGameStyle,
  PRESSING_OPTIONS,
  BALL_TEMPO_OPTIONS,
  setPressing,
  setBallTempo,
} from "@/lib/teamTactics";
import {
  Shield,
  Swords,
  Scale,
  ChevronsDown,
  ChevronsUp,
  Minus,
  Crown,
  Goal,
  Flag,
  CornerDownRight,
  ChevronDown,
  CalendarClock,
  Plus,
  Zap,
  CircleDot,
  ArrowUpRight,
  ArrowLeftRight,
  Ambulance,
  AlertTriangle,
  ArrowDownUp,
  Ban,
  Check,
  HeartPulse,
  HelpCircle,
  Lock,
  MousePointerClick,
  Wand2,
} from "lucide-react";
import { loadLive, saveLive, subLimits, isFreeWindow, type LiveMatchState } from "@/lib/liveMatch";
import { formatMatchMinuteWithMark } from "@/lib/matchTime";
import { btnPrimary, btnSecondary, infoChip } from "@/components/match/matchUi";
import { getCalledUpPlayers } from "@/lib/academy/academyRuntime";
import { useAcademyStore } from "@/lib/academy/academyStore";

// Demarcación exacta que exige cada hueco del 11 titular (GK, DFC, MI, ED...).
function emptySlotLabel(posKey: string): PosCode {
  return slotPosCode(posKey);
}

export const Route = createFileRoute("/lineup")({ component: LineupPage });

/** Foto de fondo de la sala (pizarra táctica). Mientras no exista, se ve el estadio. */
const LINEUP_ROOM_IMAGE = "/direccion/pizarra-tactica.webp";

type RosterSort = "position" | "ovr" | "energy";
const GROUP_SHORT: Record<PositionGroup, string> = {
  GK: "POR",
  DEF: "DEF",
  MID: "MED",
  FWD: "DEL",
};

/** Demarcaciones del jugador: principal y alternativas, todas al mismo nivel. */
function posCodesOf(player: { positions?: any; position?: string }): PosCode[] {
  return playerPosCodes(player as any);
}

function posLabelOf(player: { positions?: any; position?: string }): string {
  return formatPositions(posCodesOf(player));
}

type LineupCompetition = "league" | "cup" | "ucl" | "uel" | "uecl";

function competitionKeyForFixture(fixture: any): LineupCompetition {
  return (fixture?.europeanCompetition ?? fixture?.competition ?? "league") as LineupCompetition;
}

function competitionLabel(competition: LineupCompetition): string {
  switch (competition) {
    case "cup":
      return "Copa nacional";
    case "ucl":
      return "Champions League";
    case "uel":
      return "Europa League";
    case "uecl":
      return "Conference League";
    default:
      return "Liga";
  }
}

function playerOverall(player: any): number {
  const value = Number(player?.rating ?? player?.OVR ?? player?.overall ?? player?.overallRating);
  return Number.isFinite(value) && value > 0 ? Math.round(value) : 0;
}

/** ¿Puede este jugador ocupar un hueco que pide `slot`? */
function canPlayInSlot(player: { positions?: any; position?: string }, slot: PosCode): boolean {
  return canPlayPosition(posCodesOf(player), slot);
}

function invalidPositionMessage(
  player: { name: string; positions?: any; position?: string },
  slot: PosCode,
): string {
  return `Posición inválida: ${player.name} juega de ${posLabelOf(player)} y no puede jugar de ${POS_NAME[slot]} (${slot}).`;
}

function formatInjuryShort(player: any, currentDate: string, leagueMd: number): string {
  const days = injuryRemainingDays(player, currentDate, leagueMd);
  if (days <= 0) return "recuperado";
  if (days < 7) return `${days}d`;
  if (days < 14) return "1 semana";
  if (days < 28) return `${Math.round(days / 7)} semanas`;
  return `${Math.max(1, Math.round(days / 30))} ${Math.round(days / 30) === 1 ? "mes" : "meses"}`;
}

function LineupPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const search = useSearch({ from: "/lineup" });
  const { ready, loading } = usePlayersReady();
  const getSimSquad = usePlayersStore((s) => s.getSimSquad);
  // Suscripciones reactivas: `getSimSquad` es una referencia estable, así que
  // por sí sola nunca vuelve a ejecutar el `useMemo` de abajo. Al vender o
  // ceder a un jugador cambian `rosterIds` y `clubOverrides`, y es eso lo que
  // debe reconstruir la plantilla de Dirección de equipo en el acto.
  const rosterIds = usePlayersStore((s) => s.rosterIds);
  const currentDate = usePlayersStore((s) => s.currentDate);
  const clubOverrides = usePlayersStore((s) => s.clubOverrides);
  const dynamicPlayers = usePlayersStore((s) => s.dynamicPlayers);
  const playerStats = usePlayersStore((s) => s.stats);
  const uncallForUser = useAcademyStore((s) => s.uncallForUser);
  const ensureAcademyClub = useAcademyStore((s) => s.ensureClub);
  const [save, setSave] = useState<SaveGame | null>(null);
  const [selectedFormation, setSelectedFormation] = useState<FormationName>("Táctica 4-3-3");
  const [startingXI, setStartingXI] = useState<string[]>([]);
  const [bench, setBench] = useState<string[]>([]);
  const [selectedPlayer, setSelectedPlayer] = useState<string | null>(null);
  const [academyRefreshKey, setAcademyRefreshKey] = useState(0);
  // A normal empty slot (including an injury/🚑 slot) can be selected first and
  // then filled by a starter, substitute or reserve.
  const [selectedEmptySlot, setSelectedEmptySlot] = useState<string | null>(null);
  const [tacticPlanState, setTacticPlanState] = useState<TacticPlanState | null>(null);
  const initializedPlanTeamRef = useRef<string | null>(null);
  const processedForMdRef = useRef<number>(-1);
  const suspensionProcessedForMdRef = useRef<string>("");

  // Check if user navigated from "Temporada" screen
  const fromSeason = (search as any)?.from === "season";
  // Check if user navigated from "Match" screen
  const routerState = location.state as any;
  const fromMatch = routerState?.fromMatch === true;

  // Extract match metadata from router state (if passed from season or match page)
  const matchType = routerState?.matchType as "LEAGUE" | "CUP" | "UCL" | undefined;
  const cupRound = routerState?.cupRound as string | undefined;
  const fixtureId = routerState?.fixtureId as string | undefined;
  const returningFromLineupEdit = routerState?.returningFromLineupEdit === true;
  const liveFixture = useMemo(() => {
    if (!save || !fixtureId) return undefined;
    const leagueFixtures = Object.values(save.fixtures || {}).flatMap((list: any) =>
      Array.isArray(list) ? list : [],
    );
    const cupFixtures = Object.values(save.cupFixtures || {}).flatMap((list: any) =>
      Array.isArray(list) ? list : [],
    );
    const allFixtures = [
      ...leagueFixtures,
      ...cupFixtures,
      ...(Array.isArray((save as any).uclFixtures) ? (save as any).uclFixtures : []),
      ...(Array.isArray((save as any).uelFixtures) ? (save as any).uelFixtures : []),
      ...(Array.isArray((save as any).ueclFixtures) ? (save as any).ueclFixtures : []),
    ];
    return allFixtures.find((fixture: any) => fixture?.id === fixtureId);
  }, [save, fixtureId]);
  const europeanCompetition = useMemo(() => {
    if (!save || !fixtureId) return undefined as "uel" | "uecl" | undefined;
    if (
      Array.isArray((save as any).uelFixtures) &&
      (save as any).uelFixtures.some((f: any) => f.id === fixtureId)
    )
      return "uel" as const;
    if (
      Array.isArray((save as any).ueclFixtures) &&
      (save as any).ueclFixtures.some((f: any) => f.id === fixtureId)
    )
      return "uecl" as const;
    return undefined;
  }, [save, fixtureId]);
  // Live mode: the match is paused and we must come back to the exact minute.
  const liveMode = routerState?.liveMatch === true;
  const activeCompetition = useMemo<LineupCompetition>(() => {
    if (liveFixture) return competitionKeyForFixture(liveFixture);

    const upcoming = save ? getMyNextFixtureAny(save) : null;
    if (upcoming) return competitionKeyForFixture(upcoming);

    if (matchType === "CUP") return "cup";
    if (matchType === "UCL") return "ucl";
    return "league";
  }, [liveFixture, save, matchType]);
  const [live, setLive] = useState<LiveMatchState | null>(null);
  // En partido en directo, la energía del snapshot es la misma que usa el
  // minimapa. No se debe mostrar el 100% persistido antes del encuentro.
  const playerEnergy = (player: any) => {
    const liveEnergy = live?.stamina?.[player.id];
    const raw =
      liveEnergy !== undefined && Number.isFinite(Number(liveEnergy)) ? liveEnergy : player.energy;
    const value = Number(raw ?? player.energy ?? 100);
    return Math.max(0, Math.min(100, Number.isFinite(value) ? value : 100));
  };
  const liveBaseXIRef = useRef<string[]>([]);
  // Players taken off the pitch during this live edit (cannot come back).
  const liveGoneRef = useRef<string[]>([]);
  // Red cards leave a vacancy that the manager chooses explicitly. No formation
  // slot is assigned automatically; once chosen, the hole can be moved again by
  // rearranging a player already on the pitch.
  const liveGoneSlotIndexesRef = useRef<Record<string, number>>({});
  // Clicking a placed red-card hole arms a dedicated move mode. The manager
  // then clicks the player whose current position should become the new hole.
  const [selectedRedHolePlayerId, setSelectedRedHolePlayerId] = useState<string | null>(null);
  // Injury replacements are mandatory when a change is available.
  const livePendingForcedInjurySlotsRef = useRef<Record<string, number>>({});

  useEffect(() => {
    const s = loadSave();
    if (!s) {
      // Sin partida: la raíz muestra NoSaveState (fase J), sin redirección silenciosa.
      return;
    }
    setSave(s);

    // Reconstruir el runtime de convocatoria desde el save activo. Así
    // Dirección de equipo funciona correctamente incluso después de recargar
    // el navegador o cambiar desde otra partida sin visitar Cantera antes.
    void ensureAcademyClub(
      s.myTeamId,
      Number(s.season?.slice(0, 4) ?? currentDate.slice(0, 4)),
      currentDate,
    ).catch((error) => {
      console.warn("[lineup] academy load failed:", error);
    });

    if (liveMode) {
      const st = loadLive(fixtureId);
      if (st) {
        setLive(st);
        liveBaseXIRef.current = st.lineup;
        liveGoneRef.current = [...(st.gone || [])];
        liveGoneSlotIndexesRef.current = { ...((st as any).goneSlotIndexes || {}) };
        livePendingForcedInjurySlotsRef.current = {
          ...((st as any).pendingForcedInjurySlots || {}),
        };
        setStartingXI(st.lineup);
        setBench(st.bench);
        setSelectedFormation((st.formation || "Táctica 4-3-3") as FormationName);
        return;
      }
    }

    // Initialize lineup from save
    const savedLineup = (s.lineups[s.myTeamId] ?? []).slice(0, 11);
    if (savedLineup.length > 0) {
      setStartingXI(savedLineup);

      // IMPORTANT: the saved substitutes collection is the only source used
      // to hydrate the convocated bench. Older code rebuilt the bench as
      // "all squad minus XI", which immediately destroyed a valid
      // Reserva -> Suplente change when the page was reopened.
      const savedSubstitutes = Array.from(
        new Set(
          (s.substitutes?.[s.myTeamId] ?? []).filter((id) => id && !savedLineup.includes(id)),
        ),
      ).slice(0, 12);
      setBench(savedSubstitutes);
    } else {
      setStartingXI([]);
      setBench([]);
    }

    // Initialize formation from save
    const savedFormation = s.formations[s.myTeamId] ?? "Táctica 4-3-3";
    setSelectedFormation(savedFormation as FormationName);
  }, [navigate, getSimSquad, liveMode, fixtureId]);

  // Tactical plans are independent presets: each one stores its own XI,
  // formation, substitutes and match plan.
  useEffect(() => {
    if (liveMode || !save || !ready) return;
    if (initializedPlanTeamRef.current === save.myTeamId) return;

    const loaded = loadTacticPlans(save.myTeamId);
    const state =
      loaded && loaded.plans.length > 0
        ? loaded
        : {
            activeId: "plan-a",
            plans: [
              createTacticPlan({
                id: "plan-a",
                name: "Plan equilibrado",
                formation: save.formations[save.myTeamId] ?? "Táctica 4-3-3",
                lineup: save.lineups[save.myTeamId] ?? [],
                substitutes: save.substitutes?.[save.myTeamId] ?? [],
                tactics: (() => {
                  const savedTactics = loadTactics(save.myTeamId);
                  return savedTactics.aiManaged
                    ? { ...DEFAULT_TACTICS, aiManaged: false }
                    : { ...savedTactics, aiManaged: false };
                })(),
              }),
            ],
          };

    const active = state.plans.find((plan) => plan.id === state.activeId) ?? state.plans[0];
    if (!active) return;

    // SaveGame is the source of truth for the active plan. Older versions could
    // leave the local tactic-plan copy one edit behind (por ejemplo, un
    // Reserva -> Suplente que sí se guardaba en SaveGame). On re-entry that
    // stale local copy then overwrote the visible bench again. Reconcile the
    // active plan with the saved XI/substitutes before rendering it.
    const savedXI = (save.lineups[save.myTeamId] ?? []).slice(0, 11);
    const hasSavedSubs = Object.prototype.hasOwnProperty.call(
      save.substitutes ?? {},
      save.myTeamId,
    );
    const rawSavedSubs = hasSavedSubs ? (save.substitutes?.[save.myTeamId] ?? []) : [];
    // A few older careers contain `substitutes[teamId] = []` even though the
    // active tactic plan already has the real 12-man bench. Treat an empty
    // saved array as "not configured" and recover from the active plan instead
    // of wiping a valid bench on every re-entry.
    const savedSubs = (rawSavedSubs.length > 0 ? rawSavedSubs : active.substitutes)
      .filter((id) => id && !savedXI.includes(id))
      .slice(0, 12);
    const useSavedXI = savedXI.length > 0;
    const reconciledActive = {
      ...active,
      lineup: useSavedXI ? savedXI : active.lineup.slice(0, 11),
      substitutes: savedSubs,
      formation: save.formations[save.myTeamId] ?? active.formation ?? "Táctica 4-3-3",
    };
    const reconciledState: TacticPlanState = {
      activeId: active.id,
      plans: state.plans.map((plan) => (plan.id === active.id ? reconciledActive : plan)),
    };

    setTacticPlanState(reconciledState);
    setSelectedFormation(reconciledActive.formation as FormationName);
    setStartingXI(reconciledActive.lineup);
    setBench(reconciledActive.substitutes);
    setTactics(reconciledActive.tactics);

    // Persistir también la normalización táctica y refrescar la caché de equipo.
    // Así, la primera entrada ya deja guardado el Plan equilibrado cuando no
    // había configuración previa y el siguiente partido lee ese mismo plan.
    saveTacticPlans(save.myTeamId, reconciledState);

    initializedPlanTeamRef.current = save.myTeamId;
  }, [save, ready, liveMode]);

  const squad = useMemo(
    () => (save && ready ? getSimSquad(save.myTeamId) : []),
    [
      save,
      ready,
      getSimSquad,
      rosterIds,
      clubOverrides,
      dynamicPlayers,
      playerStats,
      academyRefreshKey,
    ],
  );
  const leagueMd = save ? save.currentMatchday[save.myLeague] : 0;
  const isCurrentlyInjured = (player: any) => isPlayerInjuredAtDate(player, currentDate, leagueMd);

  // Sincronización inmediata de Dirección de equipo con la plantilla real.
  // Una venta/cesión cambia `squad` en el store en el mismo evento que cierra
  // la operación; el XI y el banquillo locales también deben eliminar al
  // futbolista en ese mismo render, sin esperar a avanzar días. El hueco que
  // deja en el once queda libre a propósito.
  useEffect(() => {
    // Wait until the active tactic plan has hydrated the saved XI/bench.
    // Without this guard, the first render after navigation still carried the
    // old "all squad minus XI" bench and overwrote the just-loaded saved bench.
    if (liveMode || !save || !ready || squad.length === 0 || !tacticPlanState) return;
    const available = new Set(squad.map((player) => player.id));

    // Un jugador que ya no está en la plantilla deja su hueco VACÍO en la
    // pizarra: no se rellena solo con otro futbolista. El slot se conserva
    // como cadena vacía para no descolocar el resto del dibujo, y el usuario
    // decide a quién pone ahí.
    const formationSlots = Object.keys(FORMATION_COORDINATES[selectedFormation] ?? {});
    const nextXI = startingXI.map((id, index) => {
      if (!id || !available.has(id)) return "";
      const player = squad.find((p) => p.id === id);
      if (!player || isCurrentlyInjured(player)) return "";
      const requiredPosition = formationSlots[index] ? slotPosCode(formationSlots[index]) : null;
      // También sanea carreras antiguas: un jugador solo permanece en el
      // hueco si su posición principal o alternativa coincide exactamente.
      return requiredPosition && canPlayInSlot(player, requiredPosition) ? id : "";
    });

    const inXI = new Set(nextXI.filter((id) => id));
    // Only the manually selected maximum of 12 healthy players remain
    // convocados. Injured players are deliberately moved to Reservas.
    const nextBench = bench
      .filter((id) => {
        if (!available.has(id) || inXI.has(id)) return false;
        const player = squad.find((p) => p.id === id);
        return !!player && !isCurrentlyInjured(player);
      })
      .slice(0, 12);

    const sameArray = (a: string[], b: string[]) =>
      a.length === b.length && a.every((id, i) => id === b[i]);

    if (!sameArray(nextXI, startingXI)) setStartingXI(nextXI);
    if (!sameArray(nextBench, bench)) setBench(nextBench);
  }, [squad, liveMode, save, ready, startingXI, bench, selectedFormation]);

  useEffect(() => {
    if (liveMode) return;
    if (!save || !ready || squad.length === 0) return;
    if (startingXI.length === 0) {
      const fallbackSetup = bestStartingLineup(squad);
      setSelectedFormation(fallbackSetup.formation);
      setStartingXI(fallbackSetup.ids);
      return;
    }

    // Old saves did not distinguish convocados from reservas. On first load,
    // migrate them by taking the first 12 available players as the bench.
    const configured = save.substitutes?.[save.myTeamId];
    const activePlan = tacticPlanState?.plans.find((plan) => plan.id === tacticPlanState.activeId);
    const hasPlanSelection = !!activePlan && activePlan.substitutes.length > 0;
    if (bench.length === 0 && configured === undefined && !hasPlanSelection) {
      const defaults = squad
        .filter((player) => !startingXI.includes(player.id) && !isCurrentlyInjured(player))
        .sort((a, b) => b.rating - a.rating)
        .slice(0, 12)
        .map((player) => player.id);
      setBench(defaults);
    }
  }, [save, ready, squad, startingXI, bench.length, liveMode, tacticPlanState]);

  // Automated injury handling: an injured player is NEVER allowed in the XI
  // or in the 12 convocados. The player is left in Reservas until recovery.
  useEffect(() => {
    if (liveMode || !save || !ready || squad.length === 0) return;

    const injuredIds = new Set(squad.filter((p) => isCurrentlyInjured(p)).map((p) => p.id));
    if (injuredIds.size === 0) return;

    const nextXI = startingXI.map((id) => (id && injuredIds.has(id) ? "" : id));
    const nextBench = bench.filter((id) => !injuredIds.has(id)).slice(0, 12);

    const cleanedPlans = tacticPlanState
      ? tacticPlanState.plans.map((plan) => ({
          ...plan,
          lineup: plan.lineup.filter((id) => !injuredIds.has(id)),
          substitutes: plan.substitutes.filter((id) => !injuredIds.has(id)).slice(0, 12),
        }))
      : [];
    const plansChanged = tacticPlanState
      ? cleanedPlans.some(
          (plan, index) =>
            plan.lineup.length !== tacticPlanState.plans[index].lineup.length ||
            plan.lineup.some((id, i) => id !== tacticPlanState.plans[index].lineup[i]) ||
            plan.substitutes.length !== tacticPlanState.plans[index].substitutes.length ||
            plan.substitutes.some((id, i) => id !== tacticPlanState.plans[index].substitutes[i]),
        )
      : false;

    const lineupChanged =
      nextXI.length !== startingXI.length ||
      nextXI.some((id, index) => id !== startingXI[index]) ||
      nextBench.length !== bench.length ||
      nextBench.some((id, index) => id !== bench[index]);

    if (!lineupChanged && !plansChanged) return;

    setStartingXI(nextXI);
    setBench(nextBench);
    setSelectedPlayer((selected) => (selected && injuredIds.has(selected) ? null : selected));

    let nextSave = setLineup(save, save.myTeamId, nextXI.filter(Boolean));
    nextSave = setSubstitutes(nextSave, save.myTeamId, nextBench);
    saveSave(nextSave);
    setSave(nextSave);

    if (tacticPlanState && plansChanged) {
      const nextPlanState: TacticPlanState = {
        activeId: tacticPlanState.activeId,
        plans: cleanedPlans,
      };
      setTacticPlanState(nextPlanState);
      saveTacticPlans(save.myTeamId, nextPlanState);
    }
  }, [save, squad, startingXI, bench, currentDate, ready, liveMode, tacticPlanState]);

  // Automated suspension detection and handling
  useEffect(() => {
    if (liveMode) return;
    if (!save || startingXI.length === 0) return;
    const suspensionContextKey = `${leagueMd}:${activeCompetition}`;
    if (suspensionProcessedForMdRef.current === suspensionContextKey) return;

    const suspensions = save.suspensions[save.myTeamId] ?? [];
    const suspendedPlayerIds = new Set(
      suspensions
        .filter(
          (s) => s.matchdaysRemaining > 0 && (s.competition ?? "league") === activeCompetition,
        )
        .map((s) => s.playerId),
    );

    const suspendedPlayers = squad.filter(
      (p) => startingXI.includes(p.id) && suspendedPlayerIds.has(p.id),
    );

    if (suspendedPlayers.length > 0) {
      let newStartingXI = [...startingXI];
      let newBench = [...bench];

      // Process each suspended player
      suspendedPlayers.forEach((suspendedPlayer) => {
        // Find a healthy replacement from bench (not injured or suspended)
        const healthyBench = squad.filter(
          (p) =>
            newBench.includes(p.id) &&
            !isCurrentlyInjured(p) &&
            !suspendedPlayerIds.has(p.id) &&
            p.positions.some((pos) => suspendedPlayer.positions.includes(pos)),
        );

        if (healthyBench.length > 0) {
          const replacement = healthyBench[0];
          newStartingXI = newStartingXI.map((id) =>
            id === suspendedPlayer.id ? replacement.id : id,
          );
          newBench = newBench.map((id) => (id === replacement.id ? suspendedPlayer.id : id));
        } else {
          newStartingXI = newStartingXI.filter((id) => id !== suspendedPlayer.id);
          newBench = [...newBench, suspendedPlayer.id];
        }
      });

      setStartingXI(newStartingXI);
      setBench(newBench);
      suspensionProcessedForMdRef.current = suspensionContextKey;

      // Auto-save lineup exactly as if the user clicked Guardar
      if (save && newStartingXI.filter((id) => id && id.trim() !== "").length === 11) {
        const filteredXI = newStartingXI.filter((id) => !suspendedPlayerIds.has(id));
        const next = setLineup(save, save.myTeamId, filteredXI);
        const nextWithFormation = setFormation(next, save.myTeamId, selectedFormation);
        saveSave(nextWithFormation);
        setSave(nextWithFormation);
      }
    } else {
      suspensionProcessedForMdRef.current = suspensionContextKey;
    }
  }, [save, squad, startingXI, bench, leagueMd, activeCompetition, selectedFormation]);

  const startingPlayers = useMemo(() => {
    return startingXI.map((id) => squad.find((p) => p.id === id));
  }, [startingXI, squad]);

  const benchPlayers = useMemo(() => {
    return bench.map((id) => squad.find((p) => p.id === id)).filter(Boolean);
  }, [bench, squad]);

  const reservePlayers = useMemo(() => {
    const xiIds = new Set(startingXI.filter(Boolean));
    const benchIds = new Set(bench);
    return squad.filter((player) => !xiIds.has(player.id) && !benchIds.has(player.id));
  }, [squad, startingXI, bench]);

  const calledUpIds = useMemo(() => {
    if (!save?.myTeamId) return new Set<string>();
    return new Set(getCalledUpPlayers(save.myTeamId).map((player) => String(player.ID)));
  }, [save, playerStats, academyRefreshKey]);

  // Count only valid, non-null players in starting XI
  const activeStartersCount = useMemo(() => {
    return startingXI.filter((id) => id && id.trim() !== "").length;
  }, [startingXI]);

  const isLineupComplete = activeStartersCount === 11;
  const liveRedCardIds = useMemo<string[]>(() => {
    if (!liveMode || !live || !save) return [] as string[];
    const side = live.result?.homeId === save.myTeamId ? "home" : "away";
    return Array.from(
      new Set(
        (live.result?.cards || [])
          .filter(
            (card: any) =>
              card.team === side &&
              (card.cardType === "red" || card.isSecondYellow) &&
              Number(card.minute ?? 0) <= Number(live.minute ?? 0),
          )
          .map((card: any) => String(card.playerId ?? ""))
          .filter((id: string) => id.length > 0),
      ),
    );
  }, [liveMode, live, save]);

  const liveRedUnassignedIds = useMemo(() => {
    if (liveRedCardIds.length === 0) return [];
    return liveRedCardIds.filter(
      (id) =>
        !Number.isInteger(
          liveGoneSlotIndexesRef.current[id] ?? (live as any)?.goneSlotIndexes?.[id],
        ),
    );
  }, [liveRedCardIds, live, startingXI]);

  const liveNoChangeInjuryIds = useMemo(() => {
    if (!liveMode || !live || !save) return [] as string[];
    const side = live.result?.homeId === save.myTeamId ? "home" : "away";
    const pendingIds = new Set(Object.keys(livePendingForcedInjurySlotsRef.current));
    return Array.from(
      new Set(
        (live.result?.injuries || [])
          .filter(
            (injury: any) =>
              injury.team === side &&
              Number(injury.minute ?? 0) <= Number(live.minute ?? 0) &&
              !pendingIds.has(injury.playerId) &&
              !startingXI.includes(injury.playerId),
          )
          .map((injury: any) => injury.playerId)
          .filter(Boolean),
      ),
    );
  }, [liveMode, live, save, startingXI]);

  const intentionalLiveVacancyCount = useMemo(
    () =>
      new Set([
        ...liveRedCardIds,
        ...liveNoChangeInjuryIds,
        ...Object.keys(livePendingForcedInjurySlotsRef.current),
      ]).size,
    [liveRedCardIds, liveNoChangeInjuryIds, startingXI],
  );
  const liveCanRemainUnderfilled =
    liveMode && activeStartersCount < 11 && 11 - activeStartersCount <= intentionalLiveVacancyCount;

  const formationPositions = getFormationPositions(selectedFormation);

  // ---- Tácticas / planes de juego ---------------------------------------
  const [tactics, setTactics] = useState<TeamTactics>(() => loadTactics(save?.myTeamId ?? ""));

  /**
   * Commit the exact XI + substitutes currently visible in Dirección de equipo.
   * Normal lineup edits are persisted immediately, so there is never a second
   * source of truth that can resurrect an older bench after navigating away.
   * Match-only edits keep using the temporary router/live state and are not
   * written into the career save here.
   */
  function commitVisibleConvocation(nextXI: string[], nextBench: string[]) {
    if (!save || liveMode || fromMatch || fromSeason) return;

    // Conservar los huecos vacíos: compactar el array desplaza jugadores a
    // otras demarcaciones al volver a cargar la formación.
    const cleanXI = nextXI.slice(0, 11).map((id) => id || "");
    const cleanBench = Array.from(
      new Set(nextBench.filter((id) => id && !cleanXI.includes(id))),
    ).slice(0, 12);

    let nextSave = setLineup(save, save.myTeamId, cleanXI);
    nextSave = setFormation(nextSave, save.myTeamId, selectedFormation);
    nextSave = setSubstitutes(nextSave, save.myTeamId, cleanBench);

    // Update both persistence layers from the exact same snapshot.
    saveSave(nextSave);
    setSave(nextSave);

    if (tacticPlanState) {
      const nextPlanState: TacticPlanState = {
        activeId: tacticPlanState.activeId,
        plans: tacticPlanState.plans.map((plan) =>
          plan.id === tacticPlanState.activeId
            ? {
                ...plan,
                formation: selectedFormation,
                lineup: [...cleanXI],
                substitutes: [...cleanBench],
                tactics: { ...tactics },
              }
            : plan,
        ),
      };
      setTacticPlanState(nextPlanState);
      saveTacticPlans(save.myTeamId, nextPlanState);
    }
  }

  function persistCurrentPlan(commitSave = true) {
    if (!save || !tacticPlanState) {
      return { state: tacticPlanState, committedSave: save };
    }

    const selectedIds = Array.from(
      new Set(bench.filter((id) => id && !startingXI.includes(id))),
    ).slice(0, 12);
    const nextState: TacticPlanState = {
      activeId: tacticPlanState.activeId,
      plans: tacticPlanState.plans.map((plan) =>
        plan.id === tacticPlanState.activeId
          ? {
              ...plan,
              formation: selectedFormation,
              lineup: [...startingXI],
              substitutes: selectedIds,
              tactics: { ...tactics },
            }
          : plan,
      ),
    };

    setTacticPlanState(nextState);
    saveTacticPlans(save.myTeamId, nextState);

    let committedSave = save;
    if (commitSave && startingXI.filter(Boolean).length === 11) {
      committedSave = setLineup(committedSave, save.myTeamId, startingXI.filter(Boolean));
      committedSave = setFormation(committedSave, save.myTeamId, selectedFormation);
      committedSave = setSubstitutes(committedSave, save.myTeamId, selectedIds);
      saveSave(committedSave);
      setSave(committedSave);
    }

    return { state: nextState, committedSave };
  }

  function handlePlanSelect(planId: string) {
    if (!save || liveMode || !tacticPlanState) return;
    if (planId === tacticPlanState.activeId) return;

    const current = persistCurrentPlan(isLineupComplete);
    if (!current.state) return;

    const target = current.state.plans.find((plan) => plan.id === planId);
    if (!target) return;

    const healthyTargetXI = target.lineup
      .slice(0, 11)
      .map((id) => squad.find((p) => p.id === id))
      .filter((p): p is NonNullable<typeof p> => !!p && !isCurrentlyInjured(p))
      .map((p) => p.id);
    const healthyTargetBench = target.substitutes
      .slice(0, 12)
      .map((id) => squad.find((p) => p.id === id))
      .filter(
        (p): p is NonNullable<typeof p> =>
          !!p && !isCurrentlyInjured(p) && !healthyTargetXI.includes(p.id),
      )
      .map((p) => p.id);

    // Sanitise the plan itself so an injured player can never reappear by
    // switching A/B/C while the player is still unavailable.
    const nextState: TacticPlanState = {
      activeId: target.id,
      plans: current.state.plans.map((plan) =>
        plan.id === target.id
          ? {
              ...plan,
              lineup: healthyTargetXI.slice(0, 11),
              substitutes: healthyTargetBench.slice(0, 12),
            }
          : plan,
      ),
    };
    saveTacticPlans(save.myTeamId, nextState);
    setTacticPlanState(nextState);
    setSelectedFormation(target.formation as FormationName);
    setStartingXI(healthyTargetXI);
    setBench(healthyTargetBench);
    setTactics(target.tactics);

    const targetIsComplete = healthyTargetXI.length === 11;
    if (targetIsComplete) {
      let nextSave = current.committedSave ?? save;
      nextSave = setLineup(nextSave, save.myTeamId, healthyTargetXI);
      nextSave = setFormation(nextSave, save.myTeamId, target.formation);
      nextSave = setSubstitutes(nextSave, save.myTeamId, healthyTargetBench);
      saveSave(nextSave);
      setSave(nextSave);
    }

    toast.success(`${target.name} activado`);
  }

  function addTacticPlan() {
    if (!save || liveMode || !tacticPlanState) return;
    if (tacticPlanState.plans.length >= 3) {
      toast.info("Solo puedes tener hasta 3 planes de juego.");
      return;
    }

    const current = persistCurrentPlan(isLineupComplete);
    const basePlans = current.state?.plans ?? tacticPlanState.plans;
    const nextIndex = basePlans.length;
    const newPlan = createTacticPlan({
      id: `plan-${String.fromCharCode(97 + nextIndex)}`,
      name: `Plan ${String.fromCharCode(65 + nextIndex)}`,
      formation: selectedFormation,
      lineup: startingXI.filter((id) => {
        const player = squad.find((p) => p.id === id);
        return !!player && !isCurrentlyInjured(player);
      }),
      substitutes: bench.filter((id) => {
        const player = squad.find((p) => p.id === id);
        return !!player && !isCurrentlyInjured(player);
      }),
      tactics,
    });
    const nextState: TacticPlanState = {
      activeId: newPlan.id,
      plans: [...basePlans, newPlan].slice(0, 3),
    };

    saveTacticPlans(save.myTeamId, nextState);
    setTacticPlanState(nextState);
    setSelectedFormation(newPlan.formation as FormationName);
    setStartingXI(newPlan.lineup.slice(0, 11));
    setBench(newPlan.substitutes.slice(0, 12));
    setTactics(newPlan.tactics);
    toast.success(`${newPlan.name} creado. Ya puedes modificarlo libremente.`);
  }

  function updateTactics(patch: Partial<TeamTactics>) {
    const next = { ...tactics, ...patch };
    setTactics(next);
    if (save?.myTeamId) saveTactics(save.myTeamId, next);
    setTacticPlanState((state) =>
      state
        ? {
            ...state,
            plans: state.plans.map((plan) =>
              plan.id === state.activeId ? { ...plan, tactics: next } : plan,
            ),
          }
        : state,
    );
  }

  // Map players to formation positions
  const playerPositions = useMemo(() => {
    const positions: { [key: string]: any } = {};
    const positionKeys = Object.keys(FORMATION_COORDINATES[selectedFormation]);

    // Map directly from startingXI to position keys
    // startingXI maintains the correct order as built in handleFormationChange
    positionKeys.forEach((posKey, index) => {
      if (index < startingXI.length && startingXI[index]) {
        const player = squad.find((p) => p.id === startingXI[index]);
        if (player) {
          positions[posKey] = player;
        }
      }
    });

    return positions;
  }, [startingXI, selectedFormation, squad]);

  // Get the position key for a player on the pitch
  function getPlayerPositionKey(playerId: string): string | null {
    for (const [key, player] of Object.entries(playerPositions) as Array<[string, any]>) {
      if (player && player.id === playerId) {
        return key;
      }
    }
    return null;
  }

  // ---- XI summary metrics ----
  const xiPlayers = useMemo(
    () =>
      startingXI
        .map((id) => (id ? squad.find((p) => p.id === id) : null))
        .filter((p): p is NonNullable<typeof p> => !!p),
    [startingXI, squad],
  );

  // Next match: use the real next fixture across Liga, Copa and Champions so
  // the suspension state shown in this screen follows the competition that
  // will actually be played next.
  const nextMatch = useMemo(() => {
    if (!save) return null;
    const upcoming = getMyNextFixtureAny(save);
    if (!upcoming) return null;
    const myId = save.myTeamId;
    const isHome = upcoming.homeId === myId;
    const rivalId = isHome ? upcoming.awayId : upcoming.homeId;
    const competition = competitionLabel(competitionKeyForFixture(upcoming));
    return {
      rival: teamById(rivalId),
      isHome,
      matchday: upcoming.matchday,
      competition,
    };
  }, [save]);

  // Get the role for a position key in the current formation
  function getSlotCodeForKey(posKey: string): PosCode {
    return slotPosCode(posKey);
  }

  function handlePitchPlayerClick(playerId: string) {
    if (liveMode && selectedRedHolePlayerId) {
      moveLiveRedCardHole(selectedRedHolePlayerId, playerId);
      return;
    }

    if (liveMode && liveRedUnassignedIds.length > 0) {
      const posKey = getPlayerPositionKey(playerId);
      const index = posKey ? formationPositions.indexOf(posKey) : -1;
      if (index >= 0) {
        assignLiveRedHole(liveRedUnassignedIds[0], index);
      }
      return;
    }

    // Empty-first interaction: click a vacancy and then click the player on
    // the pitch who should move into it. The player's former slot becomes the
    // new vacancy (and keeps the injury marker if the selected vacancy was an
    // injury vacancy).
    if (selectedEmptySlot) {
      const emptySlot = selectedEmptySlot;
      setSelectedEmptySlot(null);
      handlePitchToEmptySwap(playerId, emptySlot);
      return;
    }

    if (selectedPlayer === null) {
      setSelectedPlayer(playerId);
    } else if (selectedPlayer === playerId) {
      setSelectedPlayer(null);
    } else {
      // Both players are on the pitch - internal swap
      if (startingXI.includes(selectedPlayer) && startingXI.includes(playerId)) {
        // Validate pitch-to-pitch swap
        const player1 = squad.find((p) => p.id === selectedPlayer);
        const player2 = squad.find((p) => p.id === playerId);

        if (!player1 || !player2) {
          setSelectedPlayer(null);
          return;
        }

        // Get position keys for both players
        const posKey1 = getPlayerPositionKey(selectedPlayer);
        const posKey2 = getPlayerPositionKey(playerId);

        if (!posKey1 || !posKey2) {
          setSelectedPlayer(null);
          return;
        }

        // Get required roles for both positions
        const slot1 = getSlotCodeForKey(posKey1);
        const slot2 = getSlotCodeForKey(posKey2);

        // Validate that player2 can play in player1's position
        if (!canPlayInSlot(player2, slot1)) {
          toast.error(invalidPositionMessage(player2, slot1));
          setSelectedPlayer(null);
          return;
        }

        // Validate that player1 can play in player2's position
        if (!canPlayInSlot(player1, slot2)) {
          toast.error(invalidPositionMessage(player1, slot2));
          setSelectedPlayer(null);
          return;
        }

        // Swap positions in startingXI array
        setStartingXI((prev) => {
          const newStarting = [...prev];
          const idx1 = newStarting.indexOf(selectedPlayer);
          const idx2 = newStarting.indexOf(playerId);
          [newStarting[idx1], newStarting[idx2]] = [newStarting[idx2], newStarting[idx1]];
          return newStarting;
        });
        setSelectedPlayer(null);
      } else if (bench.includes(selectedPlayer)) {
        // Bench player selected, pitch player clicked - swap
        handleBenchToPitchSwap(selectedPlayer, playerId);
      } else if (!liveMode && reservePlayers.some((p) => p.id === selectedPlayer)) {
        // Reserve player selected, pitch player clicked - direct exchange.
        // This is only allowed in Dirección de equipo; reserves never become
        // live-match substitutes through this interaction.
        handleReserveToPitchSwap(selectedPlayer, playerId);
      } else {
        // Pitch player selected, pitch player clicked - just change selection
        setSelectedPlayer(playerId);
      }
    }
  }

  function handleBenchPlayerClick(playerId: string) {
    if (liveMode && selectedRedHolePlayerId) {
      toast.error(
        "El hueco de la expulsión no puede rellenarse con un suplente. Solo puede moverse entre jugadores del 11 titular.",
      );
      return;
    }
    if (selectedRedHolePlayerId) setSelectedRedHolePlayerId(null);
    const player = squad.find((p) => p.id === playerId);
    if (!player) return;

    // Check if player is injured
    if (isCurrentlyInjured(player)) {
      toast.error(`${player.name} está lesionado y no puede jugar.`);
      return;
    }
    // Vuelta gradual: aviso claro antes de alinearlo; decide Álvaro.
    if ((player.relapseRisk ?? 0) > 0.03) {
      toast.warning(
        `${player.name} viene de una lesión larga y le falta ritmo (${(player.recoveryDelta ?? 0).toFixed(1)} de media). Si juega 90 minutos, riesgo de recaída de un ${Math.round((player.relapseRisk ?? 0) * 100)} %. Mejor minutos poco a poco.`,
      );
    }

    // Check if player is suspended
    const suspensions = save?.suspensions[save.myTeamId] ?? [];
    const suspendedPlayerIds = new Set(
      suspensions
        .filter(
          (s) => s.matchdaysRemaining > 0 && (s.competition ?? "league") === activeCompetition,
        )
        .map((s) => s.playerId),
    );
    if (suspendedPlayerIds.has(player.id)) {
      const suspension = suspensions.find((s) => s.playerId === player.id);
      const matchdays = suspension?.matchdaysRemaining || 0;
      toast.error(
        `${player.name} está suspendido por ${matchdays} partido${matchdays > 1 ? "s" : ""} y no puede jugar.`,
      );
      return;
    }

    if (selectedEmptySlot) {
      const emptySlot = selectedEmptySlot;
      setSelectedEmptySlot(null);
      handleBenchToPitchSwap(playerId, emptySlot);
      return;
    }

    if (selectedPlayer === null) {
      setSelectedPlayer(playerId);
    } else if (selectedPlayer === playerId) {
      setSelectedPlayer(null);
    } else if (startingXI.includes(selectedPlayer)) {
      // Pitch player selected, bench player clicked - swap
      handlePitchToBenchSwap(selectedPlayer, playerId);
    } else if (reservePlayers.some((p) => p.id === selectedPlayer)) {
      // Reserva -> Suplente: Camavinga ocupa exactamente la plaza de Güler y
      // Güler pasa a Reservas. Persistimos el resultado inmediatamente para
      // que el cambio no pueda perderse al volver a entrar en la pantalla.
      const reserveId = selectedPlayer;
      const nextBench = bench.map((id) => (id === playerId ? reserveId : id));
      setBench(nextBench);
      commitVisibleConvocation(startingXI, nextBench);
      setSelectedPlayer(null);
    } else {
      // Both are on the bench - swap their order.
      setBench((prev) => {
        const newBench = [...prev];
        const idx1 = newBench.indexOf(selectedPlayer);
        const idx2 = newBench.indexOf(playerId);
        [newBench[idx1], newBench[idx2]] = [newBench[idx2], newBench[idx1]];
        return newBench;
      });
      setSelectedPlayer(null);
    }
  }

  /** Players that already left the pitch in this match and cannot come back. */
  function liveGoneIds(): Set<string> {
    if (!live) return new Set<string>();
    return new Set<string>([
      ...(live.gone || []),
      ...(live.subs || []).map((s: any) => s.outId),
      ...liveGoneRef.current,
    ]);
  }

  function isKeeperForLiveLineup(player: any) {
    const positions = posCodesOf(player);
    return positions.some((p) => ["GK", "POR"].includes(String(p).toUpperCase()));
  }

  function liveRedCardPlayerAtSlot(slotIndex: number): string | null {
    if (!live || slotIndex < 0) return null;
    const side = live.result?.homeId === save?.myTeamId ? "home" : "away";
    const cards = live.result?.cards || [];
    for (const card of cards) {
      const isRed =
        card.team === side &&
        (card.cardType === "red" || card.isSecondYellow) &&
        Number(card.minute ?? 0) <= Number(live.minute ?? 0);
      if (!isRed) continue;
      const idx = Number(
        liveGoneSlotIndexesRef.current[card.playerId] ??
          (live as any).goneSlotIndexes?.[card.playerId],
      );
      if (Number.isInteger(idx) && idx === slotIndex) return card.playerId;
    }
    return null;
  }

  function isLiveRedCardHole(posKey: string) {
    if (!liveMode || !live) return false;
    const index = formationPositions.indexOf(posKey);
    return index >= 0 && liveRedCardPlayerAtSlot(index) !== null;
  }

  function assignLiveRedHole(redPlayerId: string, targetIndex: number) {
    if (!liveMode || !live) return;
    if (!liveRedUnassignedIds.includes(redPlayerId)) return;
    if (targetIndex < 0 || targetIndex >= formationPositions.length) return;

    const assignedIndexes = new Set(
      Object.values(liveGoneSlotIndexesRef.current).filter((value) => Number.isInteger(value)),
    );
    const injuryIndexes = new Set(
      Object.values(livePendingForcedInjurySlotsRef.current).filter((value) =>
        Number.isInteger(value),
      ),
    );
    if (assignedIndexes.has(targetIndex)) {
      toast.error("Ese hueco ya pertenece a otra expulsión.");
      return;
    }
    if (injuryIndexes.has(targetIndex)) {
      toast.error("Ese espacio está reservado para un jugador lesionado.");
      return;
    }
    if (!startingXI[targetIndex]) {
      toast.error("Elige una posición ocupada para colocar el hueco de la expulsión.");
      return;
    }

    const sourceIndex = startingXI.findIndex(
      (id, index) => !id && !assignedIndexes.has(index) && !injuryIndexes.has(index),
    );
    if (sourceIndex < 0) {
      toast.error("No se ha encontrado la vacante que dejó la expulsión.");
      return;
    }

    const targetPlayer = squad.find((p) => p.id === startingXI[targetIndex]);
    const sourceSlot = formationPositions[sourceIndex];
    if (
      targetPlayer &&
      isKeeperForLiveLineup(targetPlayer) &&
      getSlotCodeForKey(sourceSlot) !== "GK"
    ) {
      toast.error("El portero no puede desplazarse a una posición de jugador de campo.");
      return;
    }

    setStartingXI((prev) => {
      const next = [...prev];
      if (targetIndex !== sourceIndex) {
        next[sourceIndex] = next[targetIndex] || "";
        next[targetIndex] = "";
      }
      return next;
    });
    liveGoneSlotIndexesRef.current = {
      ...liveGoneSlotIndexesRef.current,
      [redPlayerId]: targetIndex,
    };
    setSelectedPlayer(null);
    setSelectedRedHolePlayerId(null);
    toast.success(
      `Hueco de ${"expulsión"} colocado en ${emptySlotLabel(formationPositions[targetIndex])}.`,
    );
  }

  function livePendingForcedInjurySlotAt(slotIndex: number): string | null {
    if (!live || slotIndex < 0) return null;
    for (const [playerId, index] of Object.entries(livePendingForcedInjurySlotsRef.current)) {
      if (Number(index) === slotIndex) return playerId;
    }
    return null;
  }

  function moveLiveRedCardHole(redPlayerId: string, targetPlayerId: string) {
    if (!liveMode || !live) return;
    const holeIndex = Number(
      liveGoneSlotIndexesRef.current[redPlayerId] ?? (live as any)?.goneSlotIndexes?.[redPlayerId],
    );
    const targetIndex = startingXI.indexOf(targetPlayerId);
    if (!Number.isInteger(holeIndex) || holeIndex < 0 || targetIndex < 0) return;

    if (livePendingForcedInjurySlotAt(targetIndex)) {
      toast.error("Ese jugador ocupa una vacante reservada para una lesión.");
      setSelectedRedHolePlayerId(null);
      return;
    }

    const targetPlayer = squad.find((p) => p.id === targetPlayerId);
    const holeSlot = formationPositions[holeIndex];
    const requiredHoleSlot = getSlotCodeForKey(holeSlot);
    if (targetPlayer && !canPlayInSlot(targetPlayer, requiredHoleSlot)) {
      toast.error(invalidPositionMessage(targetPlayer, requiredHoleSlot));
      setSelectedRedHolePlayerId(null);
      return;
    }

    setStartingXI((prev) => {
      const next = [...prev];
      next[holeIndex] = next[targetIndex] || "";
      next[targetIndex] = "";
      return next;
    });
    liveGoneSlotIndexesRef.current = {
      ...liveGoneSlotIndexesRef.current,
      [redPlayerId]: targetIndex,
    };
    setSelectedRedHolePlayerId(null);
    setSelectedPlayer(null);
    toast.success(
      `Hueco de expulsión desplazado a ${emptySlotLabel(formationPositions[targetIndex])}.`,
    );
  }

  function liveForcedInjuryIds(): Set<string> {
    if (!live) return new Set<string>();
    return new Set(Object.keys(livePendingForcedInjurySlotsRef.current));
  }

  function pendingForcedInjuryAssignments(): Array<{
    playerId: string;
    slotIndex: number;
    replacementId: string | null;
  }> {
    if (!live) return [];
    return Object.entries(livePendingForcedInjurySlotsRef.current).map(([playerId, slotIndex]) => {
      const index = Number(slotIndex);
      return {
        playerId,
        slotIndex: index,
        replacementId: startingXI[index] || null,
      };
    });
  }

  function hasUnresolvedLiveInjury(): boolean {
    // The ambulance marker represents an ordinary movable vacancy. Filling it
    // from the bench is optional; moving a starter through it simply moves the
    // vacancy to the starter's previous slot.
    return false;
  }

  /**
   * In live mode the number of substitutions (and windows) is limited: block any
   * bench -> XI move once there are no changes/windows left. A player who has
   * already been substituted off can never return to the pitch.
   */
  function liveSubBlocked(benchPlayerId: string, pitchPlayerId?: string): boolean {
    if (!liveMode || !live) return false;
    if (liveGoneIds().has(benchPlayerId)) {
      toast.error("Ese jugador ya ha sido sustituido y no puede volver al campo.");
      setSelectedPlayer(null);
      return true;
    }

    // Calculate the substitution count AFTER the proposed swap. This matters
    // when the manager undoes a pending change (e.g. Mbappé → Güler → Mbappé):
    // the temporary change must return to zero instead of consuming another
    // substitution or window.
    const currentOut = liveBaseXIRef.current.filter((id) => !startingXI.includes(id));
    const currentIn = startingXI.filter((id) => !liveBaseXIRef.current.includes(id));
    const currentChanges = Math.min(currentOut.length, currentIn.length);
    const nextXI = pitchPlayerId
      ? startingXI.map((id) => (id === pitchPlayerId ? benchPlayerId : id))
      : startingXI;
    const nextOut = liveBaseXIRef.current.filter((id) => !nextXI.includes(id));
    const nextIn = nextXI.filter((id) => !liveBaseXIRef.current.includes(id));
    const nextChanges = Math.min(nextOut.length, nextIn.length);

    const limits = subLimits(live.isExtraTime);
    const free = isFreeWindow(live.phase);
    if (live.subsUsed + nextChanges > limits.maxSubs) {
      toast.error(
        `No te quedan cambios disponibles (${live.subsUsed + nextChanges}/${limits.maxSubs}).`,
      );
      setSelectedPlayer(null);
      return true;
    }

    // A pending edit that already created a window can keep being edited inside
    // that same window. Only a transition from 0 pending changes to >0 consumes
    // a new window. Returning to the base XI therefore always remains legal.
    if (!free && nextChanges > 0 && currentChanges === 0 && live.windowsUsed >= limits.maxWindows) {
      toast.error(`No te quedan ventanas de cambio (${live.windowsUsed}/${limits.maxWindows}).`);
      setSelectedPlayer(null);
      return true;
    }
    return false;
  }

  function handlePitchToBenchSwap(pitchPlayerId: string, benchPlayerId: string) {
    const pitchPlayer = squad.find((p) => p.id === pitchPlayerId);
    const benchPlayer = squad.find((p) => p.id === benchPlayerId);

    if (!pitchPlayer || !benchPlayer) return;
    if (liveSubBlocked(benchPlayerId, pitchPlayerId)) return;

    // Check if bench player is injured
    if (isCurrentlyInjured(benchPlayer)) {
      toast.error(`${benchPlayer.name} está lesionado y no puede jugar.`);
      setSelectedPlayer(null);
      return;
    }

    // Check if bench player is suspended
    const suspensions = save?.suspensions[save.myTeamId] ?? [];
    const suspendedPlayerIds = new Set(
      suspensions
        .filter(
          (s) => s.matchdaysRemaining > 0 && (s.competition ?? "league") === activeCompetition,
        )
        .map((s) => s.playerId),
    );
    if (suspendedPlayerIds.has(benchPlayer.id)) {
      const suspension = suspensions.find((s) => s.playerId === benchPlayer.id);
      const matchdays = suspension?.matchdaysRemaining || 0;
      toast.error(
        `${benchPlayer.name} está suspendido por ${matchdays} partido${matchdays > 1 ? "s" : ""} y no puede jugar.`,
      );
      setSelectedPlayer(null);
      return;
    }

    // Get the position key where the pitch player is currently
    const posKey = getPlayerPositionKey(pitchPlayerId);
    if (!posKey) return;

    // Get the role required for this position
    const requiredSlot = getSlotCodeForKey(posKey);

    // Validate that the bench player can play in this role
    if (!canPlayInSlot(benchPlayer, requiredSlot)) {
      toast.error(invalidPositionMessage(benchPlayer, requiredSlot));
      setSelectedPlayer(null);
      return;
    }

    // Perform the swap. In live mode this is only a TEMPORARY edit: the
    // outgoing player stays selectable until the manager presses
    // “Guardar cambios y volver”. Only that final action makes the change
    // permanent and blocks the outgoing player from returning.
    setStartingXI((prev) => prev.map((id) => (id === pitchPlayerId ? benchPlayerId : id)));
    if (liveMode) {
      setBench((prev) => {
        const withoutIn = prev.filter((id) => id !== benchPlayerId);
        return withoutIn.includes(pitchPlayerId) ? withoutIn : [...withoutIn, pitchPlayerId];
      });
    } else {
      setBench((prev) => prev.map((id) => (id === benchPlayerId ? pitchPlayerId : id)));
    }
    setSelectedPlayer(null);
  }

  function handlePitchToEmptySwap(playerId: string, emptyPosKey: string) {
    const player = squad.find((p) => p.id === playerId);
    if (!player) return;

    // Check if player is injured
    if (isCurrentlyInjured(player)) {
      toast.error(`${player.name} está lesionado y no puede jugar.`);
      setSelectedPlayer(null);
      return;
    }

    // Check if player is suspended
    const suspensions = save?.suspensions[save.myTeamId] ?? [];
    const suspendedPlayerIds = new Set(
      suspensions
        .filter(
          (s) => s.matchdaysRemaining > 0 && (s.competition ?? "league") === activeCompetition,
        )
        .map((s) => s.playerId),
    );
    if (suspendedPlayerIds.has(player.id)) {
      const suspension = suspensions.find((s) => s.playerId === player.id);
      const matchdays = suspension?.matchdaysRemaining || 0;
      toast.error(
        `${player.name} está suspendido por ${matchdays} partido${matchdays > 1 ? "s" : ""} y no puede jugar.`,
      );
      setSelectedPlayer(null);
      return;
    }

    const emptyPosIndex = formationPositions.indexOf(emptyPosKey);
    const redCardHole = isLiveRedCardHole(emptyPosKey);

    // A red-card hole can only be filled by rearranging a player who is already
    // on the pitch. A goalkeeper may not be moved into an outfield red-card hole.
    if (redCardHole && isKeeperForLiveLineup(player) && getSlotCodeForKey(emptyPosKey) !== "GK") {
      toast.error("El hueco de la expulsión no puede cubrirse colocando al portero ahí.");
      setSelectedPlayer(null);
      return;
    }

    // Every player must remain in a valid natural position. A red-card hole
    // is movable, but it is not a free-position exception: the player who
    // moves into the hole must be able to play that exact role.
    const requiredSlot = getSlotCodeForKey(emptyPosKey);
    if (!canPlayInSlot(player, requiredSlot)) {
      toast.error(invalidPositionMessage(player, requiredSlot));
      setSelectedPlayer(null);
      return;
    }

    // Get the current position key of the player
    const currentPlayerPosKey = getPlayerPositionKey(playerId);
    if (!currentPlayerPosKey) return;

    // Get the indices of both positions
    const currentPlayerPosIndex = formationPositions.indexOf(currentPlayerPosKey);
    if (emptyPosIndex < 0 || currentPlayerPosIndex < 0) {
      setSelectedPlayer(null);
      return;
    }

    if (redCardHole && live) {
      const redPlayerId = liveRedCardPlayerAtSlot(emptyPosIndex);
      if (redPlayerId) {
        liveGoneSlotIndexesRef.current = {
          ...liveGoneSlotIndexesRef.current,
          [redPlayerId]: currentPlayerPosIndex,
        };
      }
    }

    const injuryHolePlayerId = liveMode ? livePendingForcedInjurySlotAt(emptyPosIndex) : null;
    if (injuryHolePlayerId && liveMode) {
      // Exactly like a normal empty slot: when a starter moves into the injury
      // vacancy, the vacancy moves to the starter's previous position.
      livePendingForcedInjurySlotsRef.current = {
        ...livePendingForcedInjurySlotsRef.current,
        [injuryHolePlayerId]: currentPlayerPosIndex,
      };
    }

    // Swap: move player to empty position, make old position empty
    setStartingXI((prev) => {
      const newStarting = [...prev];
      newStarting[emptyPosIndex] = playerId;
      newStarting[currentPlayerPosIndex] = "";
      return newStarting;
    });

    setSelectedPlayer(null);
  }

  function handleBenchToPitchSwap(benchPlayerId: string, pitchTarget: string) {
    const benchPlayer = squad.find((p) => p.id === benchPlayerId);
    if (!benchPlayer) return;
    if (liveSubBlocked(benchPlayerId)) return;

    // Check if player is injured
    if (isCurrentlyInjured(benchPlayer)) {
      toast.error(`${benchPlayer.name} está lesionado y no puede jugar.`);
      return;
    }

    // Check if player is suspended
    const suspensions = save?.suspensions[save.myTeamId] ?? [];
    const suspendedPlayerIds = new Set(
      suspensions
        .filter(
          (s) => s.matchdaysRemaining > 0 && (s.competition ?? "league") === activeCompetition,
        )
        .map((s) => s.playerId),
    );
    if (suspendedPlayerIds.has(benchPlayer.id)) {
      const suspension = suspensions.find((s) => s.playerId === benchPlayer.id);
      const matchdays = suspension?.matchdaysRemaining || 0;
      toast.error(
        `${benchPlayer.name} está suspendido por ${matchdays} partido${matchdays > 1 ? "s" : ""} y no puede jugar.`,
      );
      return;
    }

    // Check if pitchTarget is a position key (empty position) or a player ID
    const isPositionKey = formationPositions.includes(pitchTarget);
    if (isPositionKey && isLiveRedCardHole(pitchTarget)) {
      toast.error(
        "La plaza está bloqueada por una expulsión. Solo puedes mover a otro jugador del campo a ese hueco.",
      );
      setSelectedPlayer(null);
      return;
    }
    let posKey: string | null = null;

    if (isPositionKey) {
      // Empty position - use the position key directly
      posKey = pitchTarget;
    } else {
      // Existing player - get their position key
      posKey = getPlayerPositionKey(pitchTarget);
    }

    if (!posKey) return;

    // Get the role required for this position
    const requiredSlot = getSlotCodeForKey(posKey);

    // Validate that the bench player can play in this role
    if (!canPlayInSlot(benchPlayer, requiredSlot)) {
      toast.error(invalidPositionMessage(benchPlayer, requiredSlot));
      setSelectedPlayer(null);
      return;
    }

    if (isPositionKey) {
      // Empty position (including an injury vacancy): a substitute may fill it exactly like
      // any other vacancy. If it was an injury vacancy, the ambulance marker
      // disappears because the slot has been filled.
      const posIndex = formationPositions.indexOf(posKey);
      const newStartingXI = [...startingXI];

      while (newStartingXI.length <= posIndex) {
        newStartingXI.push("");
      }

      newStartingXI[posIndex] = benchPlayerId;
      setStartingXI(newStartingXI);
      setBench((prev) => prev.filter((id) => id !== benchPlayerId));

      if (liveMode) {
        const injuryPlayerId = livePendingForcedInjurySlotAt(posIndex);
        if (injuryPlayerId) {
          const next = { ...livePendingForcedInjurySlotsRef.current };
          delete next[injuryPlayerId];
          livePendingForcedInjurySlotsRef.current = next;
        }
      }
    } else {
      // Swap with an existing player. In live mode this is a TEMPORARY edit:
      // the player who leaves is not blocked yet, so the manager can undo the
      // move before saving.
      setStartingXI((prev) => prev.map((id) => (id === pitchTarget ? benchPlayerId : id)));
      if (liveMode) {
        setBench((prev) => {
          const withoutIn = prev.filter((id) => id !== benchPlayerId);
          return withoutIn.includes(pitchTarget) ? withoutIn : [...withoutIn, pitchTarget];
        });
      } else {
        setBench((prev) => prev.map((id) => (id === benchPlayerId ? pitchTarget : id)));
      }
    }
    setSelectedPlayer(null);
  }

  function handleReserveToPitchSwap(reservePlayerId: string, pitchPlayerId: string) {
    if (liveMode) return;

    const reservePlayer = squad.find((p) => p.id === reservePlayerId);
    const pitchPlayer = squad.find((p) => p.id === pitchPlayerId);
    if (!reservePlayer || !pitchPlayer || !startingXI.includes(pitchPlayerId)) {
      setSelectedPlayer(null);
      return;
    }

    if (isCurrentlyInjured(reservePlayer)) {
      toast.error(`${reservePlayer.name} está lesionado y no puede entrar en el 11.`);
      setSelectedPlayer(null);
      return;
    }

    const suspensions = save?.suspensions[save.myTeamId] ?? [];
    const suspended = suspensions.some(
      (s) =>
        s.playerId === reservePlayerId &&
        s.matchdaysRemaining > 0 &&
        (s.competition ?? "league") === activeCompetition,
    );
    if (suspended) {
      const suspension = suspensions.find((s) => s.playerId === reservePlayerId);
      const matchdays = suspension?.matchdaysRemaining || 0;
      toast.error(
        `${reservePlayer.name} está suspendido por ${matchdays} partido${matchdays > 1 ? "s" : ""} y no puede jugar.`,
      );
      setSelectedPlayer(null);
      return;
    }

    const posKey = getPlayerPositionKey(pitchPlayerId);
    if (!posKey) {
      setSelectedPlayer(null);
      return;
    }

    const requiredSlot = getSlotCodeForKey(posKey);
    if (!canPlayInSlot(reservePlayer, requiredSlot)) {
      toast.error(invalidPositionMessage(reservePlayer, requiredSlot));
      setSelectedPlayer(null);
      return;
    }

    // The reserve takes exactly the starter's slot. The former starter becomes
    // a reserve automatically because the reserve list is derived from the
    // squad minus XI and substitutes. The substitutes list is untouched.
    setStartingXI((prev) => prev.map((id) => (id === pitchPlayerId ? reservePlayerId : id)));
    setSelectedPlayer(null);
  }

  async function handleUncallPlayer(playerId: string) {
    if (liveMode) return;

    // Dirección de equipo es la fuente visual de verdad para el once y
    // banquillo. Una partida antigua podía conservar el ID en `save.substitutes`
    // aunque ya se mostrara en Reservas, bloqueando la desconvocatoria.
    if (save) {
      let reconciledSave = setLineup(save, save.myTeamId, startingXI.filter(Boolean));
      reconciledSave = setSubstitutes(reconciledSave, save.myTeamId, bench.filter(Boolean));
      saveSave(reconciledSave);
      setSave(reconciledSave);
    }

    const result = await uncallForUser(playerId, currentDate);
    if (!result.ok) {
      toast.error(result.reason);
      return;
    }
    setSelectedPlayer(null);
    setSelectedEmptySlot(null);
    // `CALLED_UP_BY_TEAM` vive en un runtime no-reactivo. Forzamos una nueva
    // lectura de getSimSquad para que desaparezca de Dirección de equipo en el acto.
    setAcademyRefreshKey((value) => value + 1);
    toast.success("Canterano desconvocado", {
      description: "Su progreso del primer equipo se ha sincronizado con la cantera.",
    });
  }

  function handleCallUpPlayer(playerId: string) {
    if (liveMode || bench.length >= 12) return;

    const player = squad.find((p) => p.id === playerId);
    if (!player) return;
    if (bench.includes(playerId) || startingXI.includes(playerId)) return;

    if (isCurrentlyInjured(player)) {
      toast.error(`${player.name} está lesionado y no puede ser convocado.`);
      return;
    }

    const suspensions = save?.suspensions[save.myTeamId] ?? [];
    const suspended = suspensions.some(
      (s) =>
        s.playerId === playerId &&
        s.matchdaysRemaining > 0 &&
        (s.competition ?? "league") === activeCompetition,
    );
    if (suspended) {
      toast.error(`${player.name} está suspendido y no puede ser convocado.`);
      return;
    }

    setBench((prev) => {
      if (prev.length >= 12 || prev.includes(playerId) || startingXI.includes(playerId)) {
        return prev;
      }
      return [...prev, playerId];
    });
    setSelectedPlayer(null);
  }

  function handleReserveToEmptySwap(reservePlayerId: string, emptyPosKey: string) {
    if (liveMode) return;

    const reservePlayer = squad.find((p) => p.id === reservePlayerId);
    if (!reservePlayer) {
      setSelectedPlayer(null);
      return;
    }

    if (isCurrentlyInjured(reservePlayer)) {
      toast.error(`${reservePlayer.name} está lesionado y no puede entrar en el 11.`);
      setSelectedPlayer(null);
      return;
    }

    const suspensions = save?.suspensions[save.myTeamId] ?? [];
    const suspended = suspensions.some(
      (s) =>
        s.playerId === reservePlayerId &&
        s.matchdaysRemaining > 0 &&
        (s.competition ?? "league") === activeCompetition,
    );
    if (suspended) {
      const suspension = suspensions.find((s) => s.playerId === reservePlayerId);
      const matchdays = suspension?.matchdaysRemaining || 0;
      toast.error(
        `${reservePlayer.name} está suspendido por ${matchdays} partido${matchdays > 1 ? "s" : ""} y no puede jugar.`,
      );
      setSelectedPlayer(null);
      return;
    }

    const posIndex = formationPositions.indexOf(emptyPosKey);
    if (posIndex < 0) {
      setSelectedPlayer(null);
      return;
    }

    const requiredSlot = getSlotCodeForKey(emptyPosKey);
    if (!canPlayInSlot(reservePlayer, requiredSlot)) {
      toast.error(invalidPositionMessage(reservePlayer, requiredSlot));
      setSelectedPlayer(null);
      return;
    }

    setStartingXI((prev) => {
      const next = [...prev];
      while (next.length <= posIndex) next.push("");
      next[posIndex] = reservePlayerId;
      return next;
    });
    setSelectedPlayer(null);
  }

  function handleReservePlayerClick(playerId: string) {
    if (liveMode) return;

    const player = squad.find((p) => p.id === playerId);
    if (!player) return;

    if (isCurrentlyInjured(player)) {
      toast.error(`${player.name} está lesionado y no puede ser convocado.`);
      return;
    }

    const suspensions = save?.suspensions[save.myTeamId] ?? [];
    const suspended = suspensions.some(
      (s) =>
        s.playerId === playerId &&
        s.matchdaysRemaining > 0 &&
        (s.competition ?? "league") === activeCompetition,
    );
    if (suspended) {
      toast.error(`${player.name} está suspendido y no puede ser convocado.`);
      return;
    }

    if (selectedEmptySlot) {
      const emptySlot = selectedEmptySlot;
      setSelectedEmptySlot(null);
      handleReserveToEmptySwap(playerId, emptySlot);
      return;
    }

    if (selectedPlayer === null) {
      setSelectedPlayer(playerId);
      return;
    }

    if (selectedPlayer === playerId) {
      setSelectedPlayer(null);
      return;
    }

    if (bench.includes(selectedPlayer)) {
      const selectedBenchId = selectedPlayer;
      // Suplente -> Reserva: el jugador de Reservas ocupa exactamente la plaza
      // del suplente y el suplente anterior vuelve a Reservas.
      const nextBench = bench.map((id) => (id === selectedBenchId ? playerId : id));
      setBench(nextBench);
      commitVisibleConvocation(startingXI, nextBench);
      setSelectedPlayer(null);
      return;
    }

    if (startingXI.includes(selectedPlayer)) {
      // Direct exchange between a starter and a reserve.
      handleReserveToPitchSwap(playerId, selectedPlayer);
      return;
    }

    // Si había otro jugador de reservas seleccionado, simplemente cambiamos
    // la selección para que el siguiente clic sea el segundo jugador.
    setSelectedPlayer(playerId);
  }

  function save_() {
    if (!save) return;
    if (!isLineupComplete) {
      toast.error("Plantilla incompleta. Faltan jugadores titulares.");
      return;
    }

    // Never persist an injured player in the XI or convocados, even if an
    // injury was registered between renders.
    if (
      startingXI.some((id) => {
        const player = squad.find((p) => p.id === id);
        return !!player && isCurrentlyInjured(player);
      })
    ) {
      toast.error("Hay un jugador lesionado en el 11. Debe quedar en Reservas hasta recuperarse.");
      return;
    }

    // Filter out suspended players from the lineup before saving.
    const suspensions = save.suspensions[save.myTeamId] ?? [];
    const suspendedPlayerIds = new Set(
      suspensions
        .filter(
          (s) => s.matchdaysRemaining > 0 && (s.competition ?? "league") === activeCompetition,
        )
        .map((s) => s.playerId),
    );
    const filteredStartingXI = startingXI.filter((playerId) => !suspendedPlayerIds.has(playerId));
    const selectedSubstitutes = Array.from(
      new Set(
        bench.filter((id) => {
          if (!id || filteredStartingXI.includes(id)) return false;
          const player = squad.find((p) => p.id === id);
          return !!player && !isCurrentlyInjured(player);
        }),
      ),
    ).slice(0, 12);

    commitVisibleConvocation(filteredStartingXI, selectedSubstitutes);
    setSelectedEmptySlot(null);
    setSelectedPlayer(null);

    toast.success("Plan de juego guardado correctamente");
  }

  function handleFormationChange(newFormation: FormationName) {
    setSelectedFormation(newFormation);
    setSelectedEmptySlot(null);
    setSelectedRedHolePlayerId(null);

    const newFormationPositions = getFormationPositions(newFormation);

    if (liveMode) {
      // Rebuild with every player who is still on the pitch first. Then assign
      // the existing special vacancies (red/ambulance) to the resulting empty
      // slots. This prevents a formation change from turning unrelated empty
      // positions into 🚑 holes.
      const availableIds = startingXI.filter(Boolean);
      const nextStartingXI: string[] = [];

      const takePlayer = (predicate: (player: any) => boolean) => {
        const idx = availableIds.findIndex((id) => {
          const player = squad.find((p) => p.id === id);
          return !!player && predicate(player);
        });
        if (idx < 0) return "";
        return availableIds.splice(idx, 1)[0] || "";
      };

      for (const posKey of newFormationPositions) {
        const slot = slotPosCode(posKey);
        // Match Dirección de equipo: changing the formation may leave a slot
        // empty, but it must never place a player outside one of his declared
        // positions. Any displaced player goes to the bench/substitutes.
        const chosen = takePlayer((player) => isNaturalFor(posCodesOf(player), slot)) || "";
        nextStartingXI.push(chosen);
      }

      const redEntries = Object.entries(liveGoneSlotIndexesRef.current)
        .filter(([playerId, index]) => liveRedCardIds.includes(playerId) && Number.isInteger(index))
        .sort((a, b) => Number(a[1]) - Number(b[1]));
      const injuryEntries = Object.entries(livePendingForcedInjurySlotsRef.current)
        .filter(([, index]) => Number.isInteger(index))
        .sort((a, b) => Number(a[1]) - Number(b[1]));
      const markerEntries = [
        ...redEntries.map(([playerId, index]) => ({
          kind: "red" as const,
          playerId,
          oldIndex: Number(index),
        })),
        ...injuryEntries.map(([playerId, index]) => ({
          kind: "injury" as const,
          playerId,
          oldIndex: Number(index),
        })),
      ].sort((a, b) => a.oldIndex - b.oldIndex);

      const emptyIndexes = nextStartingXI
        .map((id, index) => (!id ? index : -1))
        .filter((index) => index >= 0);
      const nextRedSlots: Record<string, number> = {};
      const nextInjurySlots: Record<string, number> = {};
      const remainingEmpty = [...emptyIndexes];

      for (const marker of markerEntries) {
        if (remainingEmpty.length === 0) break;
        let best = 0;
        let bestDistance = Infinity;
        for (let i = 0; i < remainingEmpty.length; i++) {
          const distance = Math.abs(remainingEmpty[i] - marker.oldIndex);
          if (distance < bestDistance) {
            bestDistance = distance;
            best = i;
          }
        }
        const [slotIndex] = remainingEmpty.splice(best, 1);
        if (marker.kind === "red") nextRedSlots[marker.playerId] = slotIndex;
        else nextInjurySlots[marker.playerId] = slotIndex;
      }

      liveGoneSlotIndexesRef.current = nextRedSlots;
      livePendingForcedInjurySlotsRef.current = nextInjurySlots;
      setStartingXI(nextStartingXI);

      const displacedStarters = startingXI.filter((id) => id && !nextStartingXI.includes(id));
      setBench(
        Array.from(
          new Set([...bench.filter((id) => !nextStartingXI.includes(id)), ...displacedStarters]),
        ).slice(0, 12),
      );
      return;
    }

    const availableIds = startingXI.filter(Boolean);
    const nextStartingXI: string[] = [];
    newFormationPositions.forEach((posKey) => {
      const slot = slotPosCode(posKey);
      const pick = (predicate: (codes: PosCode[]) => boolean) =>
        availableIds.find((id) => {
          const player = squad.find((p) => p.id === id);
          return player ? predicate(posCodesOf(player)) : false;
        });
      const chosen = pick((codes) => isNaturalFor(codes, slot));
      if (chosen) {
        availableIds.splice(availableIds.indexOf(chosen), 1);
        nextStartingXI.push(chosen);
      } else {
        nextStartingXI.push("");
      }
    });

    setStartingXI(nextStartingXI);
    const displacedStarters = startingXI.filter((id) => id && !nextStartingXI.includes(id));
    setBench(
      Array.from(
        new Set([...bench.filter((id) => !nextStartingXI.includes(id)), ...displacedStarters]),
      ).slice(0, 12),
    );
  }

  // ---- Interfaz: pestañas, filtros y estado de guardado -------------------
  const [rosterTab, setRosterTab] = useState<"bench" | "reserves">("bench");
  const [lineFilter, setLineFilter] = useState<PositionGroup | "all">("all");
  const [rosterSort, setRosterSort] = useState<RosterSort>("position");

  /** Sanción vigente del jugador en la competición del próximo partido. */
  function suspensionFor(playerId: string) {
    return (save?.suspensions[save.myTeamId] ?? []).find(
      (s) =>
        s.playerId === playerId &&
        s.matchdaysRemaining > 0 &&
        (s.competition ?? "league") === activeCompetition,
    );
  }

  // Fuera de partido, el once y el banquillo se confirman con «Guardar». Este
  // indicador compara lo que ves con lo guardado en la partida.
  const editsPersistImmediately = !liveMode && !fromSeason && !fromMatch;
  const hasUnsavedChanges = (() => {
    if (!save || !editsPersistImmediately) return false;
    const savedXI = save.lineups[save.myTeamId] ?? [];
    const savedBench = new Set((save.substitutes?.[save.myTeamId] ?? []).filter(Boolean));
    const savedFormation = save.formations[save.myTeamId] ?? "Táctica 4-3-3";
    if (savedFormation !== selectedFormation) return true;
    for (let i = 0; i < 11; i++) {
      if ((startingXI[i] || "") !== (savedXI[i] || "")) return true;
    }
    const visibleBench = bench.filter(Boolean);
    const savedBenchOrder = (save.substitutes?.[save.myTeamId] ?? []).filter(Boolean);
    return (
      visibleBench.length !== savedBench.size ||
      visibleBench.some((id, index) => savedBenchOrder[index] !== id)
    );
  })();

  /** Vuelve al once, banquillo y formación guardados. */
  function discardChanges() {
    if (!save) return;
    const savedXI = (save.lineups[save.myTeamId] ?? []).slice(0, 11);
    setSelectedFormation((save.formations[save.myTeamId] ?? "Táctica 4-3-3") as FormationName);
    setStartingXI(savedXI);
    setBench(
      (save.substitutes?.[save.myTeamId] ?? [])
        .filter((id) => id && !savedXI.includes(id))
        .slice(0, 12),
    );
    setSelectedPlayer(null);
    setSelectedEmptySlot(null);
    toast.message("Cambios descartados");
  }

  /**
   * Mejor once: coloca en cada hueco de la formación actual al mejor jugador
   * disponible que pueda jugar ahí (sin lesionados ni sancionados). Los
   * titulares que salen pasan al banquillo si queda sitio.
   */
  function pickBestEleven() {
    if (liveMode || !save) return;
    const available = squad.filter((p) => !isCurrentlyInjured(p) && !suspensionFor(p.id));
    const slots = formationPositions;
    const weights = slots.map((posKey) => {
      const required = slotPosCode(posKey);
      return [
        ...available.map((p) => {
          const codes = posCodesOf(p);
          if (!codes.includes(required)) return -1_000_000_000;
          return 1_000_000 + playerOverall(p) * 100 + (codes[0] === required ? 4 : 2);
        }),
        ...new Array(slots.length).fill(0),
      ];
    });
    const assignment = maximumWeightLineupAssignment(weights);
    const nextXI = slots.map((posKey, index) => {
      const playerIndex = assignment[index];
      const player =
        playerIndex >= 0 && playerIndex < available.length ? available[playerIndex] : undefined;
      return player && posCodesOf(player).includes(slotPosCode(posKey)) ? player.id : "";
    });
    const displaced = startingXI.filter((id) => {
      if (!id || nextXI.includes(id)) return false;
      const player = squad.find((p) => p.id === id);
      return !!player && !isCurrentlyInjured(player);
    });
    const nextBench = Array.from(
      new Set([...bench.filter((id) => id && !nextXI.includes(id)), ...displaced]),
    ).slice(0, 12);
    setStartingXI(nextXI);
    setBench(nextBench);
    setSelectedPlayer(null);
    setSelectedEmptySlot(null);
    const filled = nextXI.filter(Boolean).length;
    if (filled < 11) {
      toast.warning(`Solo hay jugadores disponibles para ${filled} de los 11 puestos.`);
    } else {
      toast.success("Mejor once colocado", {
        description: editsPersistImmediately ? "Pulsa «Guardar» para confirmarlo." : undefined,
      });
    }
  }

  function clearSelection() {
    setSelectedPlayer(null);
    setSelectedEmptySlot(null);
    setSelectedRedHolePlayerId(null);
  }

  function startMatch() {
    if (!isLineupComplete) {
      toast.error("Plantilla incompleta. Faltan jugadores titulares.");
      return;
    }

    // Filter out suspended players from the lineup before passing to match
    const suspensions = save?.suspensions[save.myTeamId] ?? [];
    const suspendedPlayerIds = new Set(
      suspensions
        .filter(
          (s) => s.matchdaysRemaining > 0 && (s.competition ?? "league") === activeCompetition,
        )
        .map((s) => s.playerId),
    );
    const filteredStartingXI = startingXI.filter((playerId) => !suspendedPlayerIds.has(playerId));

    // Persist the active plan itself even when this screen is editing
    // a one-off match configuration. The global SaveGame is still left
    // untouched until the match flow decides to restore it.
    persistCurrentPlan(false);

    // Pass temporary lineup to match engine via router state.
    // This allows one-off changes for this specific match only and forwards
    // all match metadata (matchType, cupRound, fixtureId).
    navigate({
      to: "/match",
      state: {
        matchLineup: filteredStartingXI,
        matchFormation: selectedFormation,
        matchSubstitutes: bench.filter((id) => id && !filteredStartingXI.includes(id)).slice(0, 12),
        matchType: matchType || "LEAGUE",
        cupRound,
        fixtureId,
        returningFromLineupEdit: returningFromLineupEdit,
        europeanCompetition,
      } as any,
    });
  }

  if (!save) return null;
  if (loading) {
    return (
      <div className="p-4 md:p-6 max-w-5xl mx-auto">
        <PlayersLoading message="Cargando datos de jugadores…" />
      </div>
    );
  }

  const myTeam = teamById(save.myTeamId);

  if (squad.length === 0) {
    return (
      <div className="p-4 md:p-6 max-w-5xl mx-auto">
        <p className="text-sm text-muted-foreground text-center py-12">
          No hay jugadores en la base de datos para <strong>{myTeam.name}</strong>.
        </p>
      </div>
    );
  }

  const leagueName = LEAGUES[myTeam.league as LeagueId]?.name || myTeam.league;
  const suspendedIds = new Set(
    (save.suspensions[save.myTeamId] ?? [])
      .filter((s) => s.matchdaysRemaining > 0 && (s.competition ?? "league") === activeCompetition)
      .map((s) => s.playerId),
  );
  const startersOk = isLineupComplete || liveCanRemainUnderfilled;

  // Jugador seleccionado en la lista (suplente o reserva): marca en el campo
  // los puestos que puede ocupar.
  const selectedOutsider =
    selectedPlayer && !startingXI.includes(selectedPlayer)
      ? (squad.find((p) => p.id === selectedPlayer) ?? null)
      : null;
  const selectedAny = selectedPlayer ? (squad.find((p) => p.id === selectedPlayer) ?? null) : null;
  const selectedSlotCode = selectedEmptySlot ? slotPosCode(selectedEmptySlot) : null;

  const selectionText = (() => {
    if (selectedRedHolePlayerId) {
      return "Hueco de la expulsión seleccionado: pulsa al titular cuya posición quieres dejar libre.";
    }
    if (selectedAny) {
      const where = startingXI.includes(selectedAny.id)
        ? "titular"
        : bench.includes(selectedAny.id)
          ? "suplente"
          : "reserva";
      return `${selectedAny.name} (${where}): pulsa otro jugador o un hueco del campo para cambiarlo.`;
    }
    if (selectedSlotCode) {
      return `Hueco de ${POS_NAME[selectedSlotCode]} (${slotText(selectedSlotCode)}): elige quién lo ocupa.`;
    }
    return null;
  })();

  const groupOf = (player: any): PositionGroup =>
    positionGroupFromCode(posCodesOf(player)[0] ?? player.position);
  const sortRoster = (list: any[]) => {
    const filtered = list.filter((p) => lineFilter === "all" || groupOf(p) === lineFilter);
    return filtered.slice().sort((a, b) => {
      if (rosterSort === "ovr") return playerOverall(b) - playerOverall(a);
      if (rosterSort === "energy") return playerEnergy(b) - playerEnergy(a);
      return (
        POSITION_GROUP_ORDER[groupOf(a)] - POSITION_GROUP_ORDER[groupOf(b)] ||
        playerOverall(b) - playerOverall(a)
      );
    });
  };
  const showReserves = !liveMode && rosterTab === "reserves";
  const rosterSource = showReserves ? reservePlayers : (benchPlayers as any[]);
  const rosterList = sortRoster(rosterSource.filter(Boolean));
  const liveAvailableBench = bench.filter((id) => {
    const p = squad.find((q) => q.id === id);
    return !!p && !liveGoneIds().has(id) && !isCurrentlyInjured(p);
  }).length;
  const liveInjuredBench = bench.filter((id) => {
    const p = squad.find((q) => q.id === id);
    return !!p && (isCurrentlyInjured(p) || liveForcedInjuryIds().has(id));
  }).length;

  /** Fila de la convocatoria (suplente o reserva) con su estado y acciones. */
  const renderRosterRow = (player: any, kind: "bench" | "reserve") => {
    const isInjured = isCurrentlyInjured(player);
    const suspension = suspensionFor(player.id);
    const isSuspended = !!suspension;
    const isForcedOut = kind === "bench" && liveMode && liveGoneIds().has(player.id);
    const isLiveForcedInjury = isForcedOut && liveForcedInjuryIds().has(player.id);
    const redHoleSelected = kind === "bench" && liveMode && !!selectedRedHolePlayerId;
    const blocked = isInjured || isSuspended || isForcedOut || redHoleSelected;
    const energy = Math.round(playerEnergy(player));
    const codes = posCodesOf(player);
    const group = groupOf(player);
    const fits = !!selectedSlotCode && codes.includes(selectedSlotCode);
    const isCalledUp = calledUpIds.has(String(player.id));
    const status =
      isLiveForcedInjury || (isInjured && kind === "bench")
        ? {
            icon: HeartPulse,
            text:
              isLiveForcedInjury && !isInjured
                ? "Lesionado"
                : `Lesionado · ${formatInjuryShort(player, currentDate, leagueMd)}`,
            tone: "bad",
          }
        : isInjured
          ? {
              icon: HeartPulse,
              text: `${player.injuryReason || "Lesión"} · ${formatInjuryShort(player, currentDate, leagueMd)}`,
              tone: "bad",
            }
          : isSuspended
            ? {
                icon: Ban,
                text: `Sancionado · ${suspension!.matchdaysRemaining} ${suspension!.matchdaysRemaining === 1 ? "partido" : "partidos"}`,
                tone: "muted",
              }
            : isForcedOut
              ? { icon: Lock, text: "Ya ha salido del campo", tone: "muted" }
              : null;
    const onSelect = () => {
      if (blocked) return;
      if (kind === "bench") handleBenchPlayerClick(player.id);
      else handleReservePlayerClick(player.id);
    };
    return (
      <li key={player.id}>
        <div
          role="button"
          tabIndex={blocked ? -1 : 0}
          aria-disabled={blocked || undefined}
          aria-pressed={selectedPlayer === player.id}
          className="lu-row"
          data-selected={selectedPlayer === player.id || undefined}
          data-blocked={blocked || undefined}
          data-fit={fits || undefined}
          onClick={onSelect}
          onKeyDown={(event) => {
            if (event.key === "Enter" || event.key === " ") {
              event.preventDefault();
              onSelect();
            }
          }}
        >
          <span className="sq-pos lu-row__pos" data-line={group}>
            {slotText(codes[0])}
          </span>
          <span className="lu-row__face">
            <PlayerFace
              name={player.name}
              image={faceUrl(player.id, player.cardImage)}
              size={34}
              showRing={false}
            />
          </span>
          <span className="lu-row__main">
            <span className="lu-row__name flex items-center gap-1.5">
              {player.name}
              {isCalledUp && <span className="lu-tag">Cantera</span>}
            </span>
            <span className="lu-row__meta">
              {codes.slice(1).length > 0 && <span>{codes.slice(1).map(slotText).join(" · ")}</span>}
              <span>{player.age} años</span>
              {status && (
                <span className="lu-row__status" data-tone={status.tone}>
                  <status.icon aria-hidden="true" />
                  {status.text}
                </span>
              )}
            </span>
          </span>
          <span className="lu-row__ovr" title="Media">
            {playerOverall(player) || "—"}
          </span>
          <span
            className="lu-energy"
            data-level={energy < 35 ? "critical" : energy < 60 ? "low" : "ok"}
            title={`Energía ${energy}% · Recupera +5 por día de descanso; descansar un partido no la devuelve a 100`}
          >
            <span className="lu-energy__bar">
              <span style={{ width: `${Math.max(4, energy)}%` }} />
            </span>
            <span className="lu-energy__value">{energy}%</span>
          </span>
          <span className="lu-row__action">
            {kind === "reserve" && !blocked && isCalledUp && (
              <button
                type="button"
                className="ct-btn ct-btn--ghost ct-btn--sm"
                onClick={(event) => {
                  event.stopPropagation();
                  void handleUncallPlayer(player.id);
                }}
                title="Vuelve a la cantera y conserva el progreso del primer equipo"
              >
                Desconvocar
              </button>
            )}
            {kind === "reserve" && !blocked && !isCalledUp && bench.length < 12 && (
              <button
                type="button"
                className="ct-btn ct-btn--ghost ct-btn--sm"
                onClick={(event) => {
                  event.stopPropagation();
                  handleCallUpPlayer(player.id);
                }}
              >
                Al banquillo
              </button>
            )}
            {selectedPlayer === player.id && (
              <Check className="lu-row__check" aria-label="Seleccionado" />
            )}
          </span>
        </div>
      </li>
    );
  };

  return (
    <div className="ct-page lu-page">
      <RoomBackdrop image={LINEUP_ROOM_IMAGE} />
      <div className="ct-shell">
        <LineupHeader
          teamName={myTeam.name}
          leagueName={leagueName}
          nextMatch={
            nextMatch
              ? {
                  rivalName: nextMatch.rival.name,
                  rivalLeague:
                    LEAGUES[nextMatch.rival.league as LeagueId]?.name || nextMatch.rival.league,
                  isHome: nextMatch.isHome,
                  competition: nextMatch.competition,
                  matchday: nextMatch.matchday,
                }
              : null
          }
        />

        {/* Formación, planes de juego, mejor once y estado del guardado */}
        <div id="tactics-plans" className="lu-toolbar ct-reveal" style={{ ["--i" as string]: 1 }}>
          <label className="lu-select">
            <span className="ct-label">Formación</span>
            <span className="lu-select__box">
              <select
                value={selectedFormation}
                onChange={(e) => handleFormationChange(e.target.value as FormationName)}
              >
                {ALL_FORMATIONS.map((f) => (
                  <option key={f} value={f}>
                    {formationShort(f)}
                  </option>
                ))}
              </select>
              <ChevronDown aria-hidden="true" />
            </span>
            <span className="ct-label" style={{ textTransform: "none", letterSpacing: 0 }}>
              A favor: {formationDescription(selectedFormation).advantage} A cambio:{" "}
              {formationDescription(selectedFormation).risk}
            </span>
          </label>

          {!liveMode && tacticPlanState && (
            <div className="lu-plans">
              <span className="ct-label">Plan de juego</span>
              <div className="lu-plans__row" role="group" aria-label="Planes de juego">
                {tacticPlanState.plans.map((plan) => {
                  const active = plan.id === tacticPlanState.activeId;
                  return (
                    <button
                      key={plan.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => handlePlanSelect(plan.id)}
                      title={`${formationShort(plan.formation)} · ${plan.lineup.filter(Boolean).length}/11 titulares · ${plan.substitutes.length}/12 suplentes`}
                    >
                      {plan.name}
                    </button>
                  );
                })}
                <button
                  type="button"
                  className="lu-plans__add"
                  onClick={addTacticPlan}
                  disabled={tacticPlanState.plans.length >= 3}
                  title={
                    tacticPlanState.plans.length >= 3
                      ? "Máximo 3 planes"
                      : "Añadir plan: guarda formación, once, suplentes y estilo"
                  }
                  aria-label="Añadir plan"
                >
                  <Plus aria-hidden="true" />
                </button>
              </div>
            </div>
          )}

          <div className="lu-toolbar__end">
            {!liveMode && (
              <button
                type="button"
                className="ct-btn ct-btn--ghost ct-btn--sm"
                onClick={pickBestEleven}
              >
                <Wand2 className="h-4 w-4" aria-hidden="true" />
                Mejor once
              </button>
            )}
            <span
              className="lu-savestate"
              data-state={
                liveMode
                  ? "live"
                  : !editsPersistImmediately
                    ? "match"
                    : hasUnsavedChanges
                      ? "dirty"
                      : "saved"
              }
              aria-live="polite"
            >
              {liveMode ? (
                <>
                  <CalendarClock aria-hidden="true" />
                  Partido en pausa
                </>
              ) : !editsPersistImmediately ? (
                <>
                  <CalendarClock aria-hidden="true" />
                  Solo para este partido
                </>
              ) : hasUnsavedChanges ? (
                <>
                  <CircleDot aria-hidden="true" />
                  Cambios sin guardar
                </>
              ) : (
                <>
                  <Check aria-hidden="true" />
                  Todo guardado
                </>
              )}
            </span>
          </div>
        </div>

        {(!startersOk || liveCanRemainUnderfilled) && (
          <p
            className="lu-alert"
            data-tone={liveCanRemainUnderfilled ? "muted" : "warn"}
            role="status"
          >
            <AlertTriangle aria-hidden="true" />
            {liveCanRemainUnderfilled
              ? `Se permite jugar con ${activeStartersCount} por la expulsión.`
              : `Faltan ${11 - activeStartersCount} titulares: pulsa un hueco del campo o usa «Mejor once».`}
          </p>
        )}

        <div id="tactics-lineup" className="lu-grid scroll-mt-4">
          {/* Campo */}
          <section className="lu-pitch-col" aria-label="Once titular">
            <div className="lu-pitch-card">
              <header className="lu-pitch-card__head">
                <h2>Once titular</h2>
                <span>
                  {formationShort(selectedFormation)} · {activeStartersCount}/11
                </span>
              </header>
              <FootballPitch>
                {formationPositions.map((posKey, index) => {
                  const player = playerPositions[posKey];
                  const coords = FORMATION_COORDINATES[selectedFormation][posKey];
                  if (!coords) return null;
                  const slotCode = getSlotCodeForKey(posKey);

                  if (player) {
                    const isSuspended = suspendedIds.has(player.id);
                    const liveForcedInjury = liveMode && liveForcedInjuryIds().has(player.id);
                    return (
                      <PlayerNode
                        key={player.id}
                        player={{
                          id: player.id,
                          name: player.name,
                          rating: player.rating,
                          energy: playerEnergy(player),
                          position: player.position,
                          slotLabel: slotCode,
                          otherPositions: posCodesOf(player).filter((c) => c !== slotCode),
                          injured: isCurrentlyInjured(player) && !liveForcedInjury,
                          forcedInjury: liveForcedInjury,
                          suspended: isSuspended,
                          cardImage: player.cardImage,
                          nation: fcPlayerById(player.id)?.Nation ?? "",
                          morale: playerStats[player.id]?.morale ?? 70,
                          squadRole: playerStats[player.id]?.squadRole,
                        }}
                        coordinates={coords}
                        showFlags={false}
                        isSelected={selectedPlayer === player.id}
                        isTarget={!!selectedOutsider && canPlayInSlot(selectedOutsider, slotCode)}
                        onClick={() => handlePitchPlayerClick(player.id)}
                      />
                    );
                  }

                  const redCardHole = isLiveRedCardHole(posKey);
                  const injuryHolePlayerId = liveMode ? livePendingForcedInjurySlotAt(index) : null;
                  const injuryHole = !!injuryHolePlayerId;
                  const pendingRedHole = liveMode && liveRedUnassignedIds.length > 0 && !injuryHole;
                  const slotSelected =
                    (selectedRedHolePlayerId && redCardHole) || selectedEmptySlot === posKey;
                  const slotTarget = !!selectedAny && canPlayInSlot(selectedAny, slotCode);
                  const slotTitle = redCardHole
                    ? `Hueco por expulsión: ${slotText(slotCode)} · pulsa para moverlo`
                    : pendingRedHole
                      ? `Colocar aquí el hueco de la expulsión (${slotText(slotCode)})`
                      : injuryHole
                        ? `Hueco por lesión (${slotText(slotCode)})`
                        : `Hueco vacío: ${POS_NAME[slotCode]} (${slotText(slotCode)})`;

                  // During a live match every real vacancy is visible. The
                  // ambulance only marks an injury-caused hole; functionally it
                  // is the same as a normal empty slot. A red-card vacancy can
                  // only be moved using another starter.
                  return (
                    <button
                      key={posKey}
                      type="button"
                      className="lu-slot"
                      data-kind={
                        redCardHole || pendingRedHole ? "red" : injuryHole ? "injury" : "empty"
                      }
                      data-selected={slotSelected || undefined}
                      data-target={slotTarget || undefined}
                      style={{ top: `${coords.top}%`, left: `${coords.left}%` }}
                      title={slotTitle}
                      aria-label={slotTitle}
                      onClick={() => {
                        if (pendingRedHole) {
                          assignLiveRedHole(liveRedUnassignedIds[0], index);
                          return;
                        }

                        if (redCardHole) {
                          const redPlayerId = liveRedCardPlayerAtSlot(index);
                          if (redPlayerId) {
                            setSelectedRedHolePlayerId(redPlayerId);
                            setSelectedEmptySlot(null);
                            setSelectedPlayer(null);
                          }
                          return;
                        }

                        if (selectedPlayer) {
                          if (bench.includes(selectedPlayer)) {
                            setSelectedEmptySlot(null);
                            handleBenchToPitchSwap(selectedPlayer, posKey);
                          } else if (startingXI.includes(selectedPlayer)) {
                            setSelectedEmptySlot(null);
                            handlePitchToEmptySwap(selectedPlayer, posKey);
                          } else if (reservePlayers.some((p) => p.id === selectedPlayer)) {
                            setSelectedEmptySlot(null);
                            handleReserveToEmptySwap(selectedPlayer, posKey);
                          }
                          return;
                        }

                        setSelectedEmptySlot(posKey);
                        setSelectedRedHolePlayerId(null);
                      }}
                    >
                      <span className="lu-slot__ring">
                        {redCardHole || pendingRedHole ? (
                          <span className="lu-slot__red" aria-hidden="true" />
                        ) : injuryHole ? (
                          <Ambulance aria-hidden="true" />
                        ) : (
                          <Plus aria-hidden="true" />
                        )}
                      </span>
                      <span className="lu-slot__code">{slotText(slotCode)}</span>
                    </button>
                  );
                })}
              </FootballPitch>
            </div>
          </section>

          {/* Convocatoria */}
          {/* Columna derecha: convocatoria y plan de partido. El campo de la
              izquierda se queda fijo mientras se recorre. */}
          <div className="lu-side">
            <section
              className="lu-roster"
              aria-label={liveMode ? "Suplentes disponibles" : "Convocatoria"}
            >
              <div className="lu-roster__head">
                {liveMode ? (
                  <div className="lu-roster__title">
                    <h2>Suplentes disponibles</h2>
                    <span>
                      {liveAvailableBench}/12 disponibles
                      {liveInjuredBench ? ` · ${liveInjuredBench} lesionado(s)` : ""}
                    </span>
                  </div>
                ) : (
                  <div className="lu-tabs" role="tablist" aria-label="Convocatoria">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={rosterTab === "bench"}
                      onClick={() => setRosterTab("bench")}
                    >
                      Suplentes <b>{bench.length}/12</b>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={rosterTab === "reserves"}
                      onClick={() => setRosterTab("reserves")}
                    >
                      Reservas <b>{reservePlayers.length}</b>
                    </button>
                  </div>
                )}
                <span
                  className="lu-help"
                  title={
                    liveMode
                      ? "Los movimientos son provisionales mientras editas. Los jugadores que salgan quedan bloqueados solo después de pulsar «Guardar cambios y volver»."
                      : "Pulsa un jugador y después otro jugador o un hueco del campo para cambiarlos. Reservas son los que no están ni en el once ni en el banquillo; los canteranos convocados esperan aquí hasta que los subas."
                  }
                  aria-label="Ayuda"
                >
                  <HelpCircle aria-hidden="true" />
                </span>
              </div>

              <div className="lu-roster__tools">
                <div className="sq-seg sq-seg--lines" role="group" aria-label="Línea">
                  <button
                    type="button"
                    aria-pressed={lineFilter === "all"}
                    onClick={() => setLineFilter("all")}
                  >
                    Todos
                  </button>
                  {(["GK", "DEF", "MID", "FWD"] as PositionGroup[]).map((group) => (
                    <button
                      key={group}
                      type="button"
                      data-line={group}
                      aria-pressed={lineFilter === group}
                      onClick={() => setLineFilter(lineFilter === group ? "all" : group)}
                    >
                      {GROUP_SHORT[group]}
                    </button>
                  ))}
                </div>
                <label className="sq-sort">
                  <ArrowDownUp aria-hidden="true" />
                  <span className="sr-only">Ordenar por</span>
                  <select
                    value={rosterSort}
                    onChange={(e) => setRosterSort(e.target.value as RosterSort)}
                  >
                    <option value="position">Posición</option>
                    <option value="ovr">Media</option>
                    <option value="energy">Energía</option>
                  </select>
                </label>
              </div>

              <p className="lu-empty" style={{ textAlign: "left" }}>
                Energía: recupera +5 por día de descanso; descansar un partido no la
                devuelve a 100.
                {(() => {
                  const tired = (xiPlayers as any[])
                    .filter((pl) => pl && playerEnergy(pl) < 60)
                    .map((pl) => `${pl.name} (${Math.round(playerEnergy(pl))}%)`);
                  return tired.length
                    ? ` Titulares justos: ${tired.join(", ")}.`
                    : "";
                })()}
              </p>
              {rosterList.length > 0 ? (
                <ul className="lu-list">
                  {rosterList.map((player) =>
                    renderRosterRow(player, showReserves ? "reserve" : "bench"),
                  )}
                </ul>
              ) : (
                <p className="lu-empty">
                  {lineFilter !== "all"
                    ? "No hay jugadores de esta línea aquí."
                    : showReserves
                      ? "No hay jugadores en reservas."
                      : `No hay suplentes convocados.${liveMode ? "" : " Añádelos desde Reservas."}`}
                </p>
              )}
            </section>

            {liveMode &&
              live &&
              (() => {
                const unassignedRedIds = liveRedUnassignedIds;
                if (unassignedRedIds.length === 0) return null;

                const assignHole = (redPlayerId: string, targetIndex: number) => {
                  assignLiveRedHole(redPlayerId, targetIndex);
                };

                return (
                  <div className="ct-card ct-card__body lu-redcard">
                    <div className="mb-3 flex items-center justify-between gap-3">
                      <div>
                        <p className="text-xs font-black uppercase tracking-wider text-destructive">
                          Posición del hueco por expulsión
                        </p>
                        <p className="mt-1 text-[0.7rem] text-muted-foreground">
                          El hueco no se fija automáticamente. Elige dónde quieres reorganizarlo.
                        </p>
                      </div>
                      <span aria-label="Expulsión" className="lu-slot__red" />
                    </div>
                    {unassignedRedIds.map((redId) => {
                      const redCard = (live.result?.cards || []).find(
                        (c: any) =>
                          c.playerId === redId && (c.cardType === "red" || c.isSecondYellow),
                      );
                      return (
                        <div
                          key={redId}
                          className="mb-2 rounded-lg border border-border/60 bg-card/50 p-3 last:mb-0"
                        >
                          <div className="mb-2 text-xs font-bold">
                            {redCard?.playerName || "Jugador expulsado"}
                          </div>
                          <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
                            {formationPositions.map((posKey, index) => (
                              <button
                                key={posKey}
                                type="button"
                                onClick={() => assignHole(redId, index)}
                                disabled={isLiveRedCardHole(posKey)}
                                className="rounded-md border border-destructive/30 bg-destructive/5 px-2 py-1.5 text-[0.62rem] font-black text-destructive hover:bg-destructive/15 disabled:cursor-not-allowed disabled:opacity-35"
                                title={`Dejar hueco en ${slotText(emptySlotLabel(posKey))}`}
                              >
                                {slotText(emptySlotLabel(posKey))}
                              </button>
                            ))}
                          </div>
                        </div>
                      );
                    })}
                    <p className="mt-2 text-[0.62rem] text-muted-foreground">
                      Para mover un hueco ya colocado, pulsa el indicador de expulsión en el campo y
                      después pulsa el jugador cuya posición quieres dejar vacía.
                    </p>
                  </div>
                );
              })()}

            {/* Plan de partido */}
            <div id="tactics-advanced" className="scroll-mt-4">
              <TacticsPanel
                tactics={tactics}
                updateTactics={updateTactics}
                xiPlayers={xiPlayers as any}
              />
            </div>
          </div>
        </div>

        {liveMode &&
          live &&
          (() => {
            const limits = subLimits(live.isExtraTime);
            const baseOutIds = liveBaseXIRef.current.filter((id) => id && !startingXI.includes(id));
            const baseInIds = startingXI.filter((id) => id && !liveBaseXIRef.current.includes(id));
            const pendingInjuryAssignments = pendingForcedInjuryAssignments();
            const pendingReplacementIds = new Set(
              pendingInjuryAssignments
                .map((item) => item.replacementId)
                .filter(Boolean) as string[],
            );
            const resolvedInjuryAssignments = pendingInjuryAssignments.filter(
              (item) =>
                item.replacementId &&
                !liveGoneIds().has(item.replacementId) &&
                !liveBaseXIRef.current.includes(item.replacementId),
            );
            const normalOutIds = baseOutIds.filter(
              (id) => !pendingInjuryAssignments.some((item) => item.playerId === id),
            );
            const normalInIds = baseInIds.filter((id) => !pendingReplacementIds.has(id));
            const forcedOutIds = (live.gone || []).filter(
              (id: string) =>
                !normalOutIds.includes(id) &&
                !pendingInjuryAssignments.some((item) => item.playerId === id) &&
                !startingXI.includes(id),
            );
            const effectiveOutIds = [
              ...normalOutIds,
              ...forcedOutIds.filter((id) => !normalOutIds.includes(id)),
            ];
            const normalChanges = Math.min(effectiveOutIds.length, normalInIds.length);
            const injuryChanges = resolvedInjuryAssignments.length;
            const changes = normalChanges + injuryChanges;
            const intentionalVacancies =
              !isLineupComplete && 11 - activeStartersCount <= intentionalLiveVacancyCount;
            const free = isFreeWindow(live.phase);
            const overSubs = live.subsUsed + changes > limits.maxSubs;
            const overWindows = changes > 0 && !free && live.windowsUsed >= limits.maxWindows;
            const unresolvedInjury = hasUnresolvedLiveInjury();
            const blocked =
              overSubs ||
              overWindows ||
              unresolvedInjury ||
              (!isLineupComplete && !intentionalVacancies);
            return (
              <div className="match-substitution-panel panel mt-7 p-4 sm:p-5">
                <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
                  <div>
                    <div className="text-[0.58rem] font-black uppercase tracking-[0.18em] text-primary">
                      Dirección de equipo
                    </div>
                    <h3 className="mt-1 text-base font-black tracking-tight sm:text-lg">
                      Cambios y ajustes tácticos
                    </h3>
                    <p className="mt-1 text-[0.65rem] text-muted-foreground">
                      El partido permanece pausado mientras preparas los cambios.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={infoChip}>
                      Partido en pausa · {formatMatchMinuteWithMark(live.minute, live)}
                    </span>
                    <span className={infoChip}>
                      Cambios {live.subsUsed + changes}/{limits.maxSubs}
                    </span>
                    <span className={infoChip}>
                      Ventanas {live.windowsUsed + (changes > 0 && !free ? 1 : 0)}/
                      {limits.maxWindows}
                    </span>
                    {free && <span className={infoChip}>Descanso · no gasta ventana</span>}
                  </div>
                </div>
                <p className="text-xs text-muted-foreground mb-4">
                  Cambia la táctica libremente. Si mueves jugadores del banquillo al once se
                  contarán como sustituciones. Al volver, el partido sigue exactamente en el minuto{" "}
                  {live.minute}.
                </p>
                {overSubs && (
                  <p className="text-xs text-destructive mb-3">
                    Has superado el límite de sustituciones permitidas.
                  </p>
                )}
                {overWindows && (
                  <p className="text-xs text-destructive mb-3">
                    No te quedan ventanas de cambio: solo puedes ajustar la táctica.
                  </p>
                )}
                {unresolvedInjury && (
                  <p className="text-xs font-semibold text-destructive mb-3">
                    Hay una lesión pendiente. Debes cubrir el hueco con un suplente antes de volver
                    al partido.
                  </p>
                )}
                <div className="flex justify-end">
                  <button
                    disabled={blocked}
                    className={btnPrimary}
                    onClick={() => {
                      // Commit permanent departures only now. A player moved out
                      // during editing is not blocked until the manager saves. If the
                      // move was undone before saving, that player is still in the
                      // original live XI and therefore does not enter `gone`.
                      const goneList = Array.from(
                        new Set([
                          ...(live.gone || []),
                          ...(live.subs || []).map((s: any) => s.outId),
                          ...effectiveOutIds,
                        ]),
                      );

                      // A player who was forced off through injury remains visible
                      // on the bench as a blocked/lesionado entry. Healthy players
                      // that have already left the pitch stay out of the bench.
                      const forcedInjuryIds = new Set<string>(
                        (live.result?.injuries || [])
                          .filter((i: any) => Number(i.minute ?? 0) <= Number(live.minute ?? 0))
                          .map((i: any) => i.playerId),
                      );
                      // Every player who has already left the pitch remains
                      // visible on the live bench as a blocked entry. This applies
                      // equally to normal substitutions, injuries and no-change
                      // forced exits.
                      const nextBench = Array.from(
                        new Set([
                          ...bench.filter((id) => !startingXI.includes(id)),
                          ...goneList.filter((id) => id && !startingXI.includes(id)),
                        ]),
                      );

                      // Keep injured players visible even if the injury has not yet
                      // propagated into the normal player store.
                      for (const injuredId of forcedInjuryIds) {
                        if (!nextBench.includes(injuredId) && !startingXI.includes(injuredId)) {
                          nextBench.push(injuredId);
                        }
                      }

                      const stamina = { ...(live.stamina || {}) };
                      const subs = [...(live.subs || [])];
                      const mySide = liveFixture?.homeId === save?.myTeamId ? "home" : "away";
                      const opponentSide = mySide === "home" ? "away" : "home";
                      const opponentSubsDone = Array.isArray((live as any).opponentSubsDone)
                        ? [...((live as any).opponentSubsDone || [])]
                        : Array.isArray(live.result?.substitutions)
                          ? live.result.substitutions
                              .filter(
                                (s: any) =>
                                  s.team === opponentSide &&
                                  Number(s.minute ?? 0) <= Number(live.minute ?? 0),
                              )
                              .map((s: any) => ({
                                minute: Number(s.minute) || 0,
                                team: opponentSide,
                                inName: s.playerInName ?? s.inName ?? "",
                                outName: s.playerOutName ?? s.outName ?? "",
                                playerInId: s.playerInId ?? s.inId,
                                playerOutId: s.playerOutId ?? s.outId,
                              }))
                          : [];
                      const recordedForcedOutIds = new Set(subs.map((s: any) => s.outId));

                      for (const assignment of resolvedInjuryAssignments) {
                        if (
                          !assignment.replacementId ||
                          recordedForcedOutIds.has(assignment.playerId)
                        )
                          continue;
                        const outId = assignment.playerId;
                        const inId = assignment.replacementId;
                        stamina[inId] =
                          stamina[inId] ?? squad.find((p) => p.id === inId)?.energy ?? 100;
                        subs.push({
                          minute: live.minute,
                          outId,
                          outName: squad.find((p) => p.id === outId)?.name ?? outId,
                          inId,
                          inName: squad.find((p) => p.id === inId)?.name ?? inId,
                        });
                        recordedForcedOutIds.add(outId);
                      }

                      for (let i = 0; i < normalChanges; i++) {
                        const outId = effectiveOutIds[i];
                        const inId = normalInIds[i];
                        if (!outId || !inId) continue;
                        stamina[inId] =
                          stamina[inId] ?? squad.find((p) => p.id === inId)?.energy ?? 100;
                        subs.push({
                          minute: live.minute,
                          outId,
                          outName: squad.find((p) => p.id === outId)?.name ?? outId,
                          inId,
                          inName: squad.find((p) => p.id === inId)?.name ?? inId,
                        });
                      }
                      const nextLive: LiveMatchState = {
                        ...live,
                        phase: live.phase,
                        lineup: startingXI,
                        bench: nextBench,
                        gone: goneList,
                        goneSlotIndexes: { ...liveGoneSlotIndexesRef.current },
                        pendingForcedInjurySlots: {},
                        formation: selectedFormation,
                        stamina,
                        subs,
                        subsUsed: live.subsUsed + changes,
                        windowsUsed: live.windowsUsed + (changes > 0 && !free ? 1 : 0),
                        opponentSubsDone,
                      };
                      livePendingForcedInjurySlotsRef.current = {};
                      setSelectedRedHolePlayerId(null);
                      saveLive(nextLive);
                      navigate({
                        to: "/match",
                        state: {
                          resumeLive: true,
                          fixtureId: live.fixtureId,
                          // Persist the Continue action across the route unmount.
                          // The live phase stays at halftime, so the next-half clock
                          // remains stopped until the manager starts it explicitly.
                          dismissHalftimeOverlayOnReturn: [
                            "halftime",
                            "et_halftime",
                            "et_break",
                          ].includes(live.phase),
                        } as any,
                      });
                    }}
                  >
                    {free
                      ? `Aplicar cambios y volver al partido (${formatMatchMinuteWithMark(live.minute, live)}) →`
                      : `Guardar cambios y volver (${formatMatchMinuteWithMark(live.minute, live)}) →`}
                  </button>
                </div>
              </div>
            );
          })()}

        {(selectionText ||
          (editsPersistImmediately && hasUnsavedChanges) ||
          (!liveMode && (fromSeason || fromMatch))) && (
          <div className="lu-actionbar" role="region" aria-label="Acciones de la alineación">
            {selectionText && (
              <div className="lu-actionbar__row lu-actionbar__row--select">
                <MousePointerClick aria-hidden="true" />
                <span className="lu-actionbar__text" aria-live="polite">
                  {selectionText}
                </span>
                <button
                  type="button"
                  className="ct-btn ct-btn--ghost ct-btn--sm"
                  onClick={clearSelection}
                >
                  Cancelar
                </button>
              </div>
            )}
            {editsPersistImmediately && hasUnsavedChanges && (
              <div className="lu-actionbar__row">
                <span className="lu-actionbar__text">
                  {isLineupComplete
                    ? "Tienes cambios sin guardar en el once o el banquillo."
                    : "Completa los 11 titulares para poder guardar."}
                </span>
                <button
                  type="button"
                  className="ct-btn ct-btn--ghost ct-btn--sm"
                  onClick={discardChanges}
                >
                  Descartar
                </button>
                <button
                  type="button"
                  className="ct-btn ct-btn--primary ct-btn--sm"
                  onClick={save_}
                  disabled={!isLineupComplete}
                >
                  Guardar
                </button>
              </div>
            )}
            {!liveMode && (fromSeason || fromMatch) && (
              <div className="lu-actionbar__row">
                <span className="lu-actionbar__text">
                  {isLineupComplete
                    ? "Los cambios valen solo para este partido."
                    : "Faltan titulares para empezar el partido."}
                </span>
                <button
                  type="button"
                  className="ct-btn ct-btn--primary ct-btn--sm"
                  onClick={startMatch}
                  disabled={!isLineupComplete}
                >
                  Iniciar partido →
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

// ============================================================
// Plan de partido: tres mentalidades, nueve tácticas y estilo independiente.
// ============================================================
type XiPlayer = Player & { position?: string };

const TACTIC_ICONS: Record<TacticalSystem, any> = {
  gegenpress: Zap,
  possession: CircleDot,
  low_block_counter: Shield,
  vertical_transition: ArrowUpRight,
  wing_play: ArrowLeftRight,
  direct_play: Goal,
  offside_trap: Shield,
  inside_overload: CircleDot,
  set_piece: Goal,
  close_out: Shield,
  mid_block_press: Shield,
  build_up: CircleDot,
};

function TacticsPanel({
  tactics,
  updateTactics,
  xiPlayers,
}: {
  tactics: TeamTactics;
  updateTactics: (patch: Partial<TeamTactics>) => void;
  xiPlayers: XiPlayer[];
}) {
  const selected =
    TACTICAL_SYSTEMS_FOR_UI.find((item) => item.id === tactics.system) ??
    TACTICAL_SYSTEMS_FOR_UI.find((item) => item.id === "possession")!;
  // La mentalidad abierta empieza en la del sistema activo: sus opciones se
  // ven siempre sin tener que desplegar nada.
  const [openMentality, setOpenMentality] = useState<TacticalMentality>(
    (tactics.mentality as TacticalMentality) ?? "balanced",
  );
  const currentStyle = TACTICAL_GAME_STYLES.find((item) => item.id === tactics.gameStyle);
  const currentPressing = PRESSING_OPTIONS.find((item) => item.id === tactics.pressing);
  const currentTempo = BALL_TEMPO_OPTIONS.find((item) => item.id === tactics.ballTempo);

  const renderTaker = (
    label: string,
    Icon: typeof Crown,
    value: string | null,
    onChange: (id: string | null) => void,
  ) => {
    const chosen = value ? xiPlayers.find((player) => player.id === value) : undefined;
    return (
      <label className="lu-taker" data-empty={!chosen || undefined}>
        <span className="lu-taker__head">
          <Icon aria-hidden="true" />
          {label}
        </span>
        <span className="lu-taker__body">
          <span className="lu-taker__face">
            {chosen ? (
              <PlayerFace
                name={chosen.name}
                image={faceUrl(chosen.id, (chosen as any).cardImage)}
                size={34}
                showRing={false}
              />
            ) : (
              <AlertTriangle aria-hidden="true" />
            )}
          </span>
          <span className="lu-select__box lu-taker__select">
            <select
              value={chosen ? (value ?? "") : ""}
              onChange={(event) => onChange(event.target.value || null)}
              aria-label={label}
            >
              <option value="">Sin asignar</option>
              {xiPlayers.map((player) => (
                <option key={player.id} value={player.id}>
                  {player.name} · {slotText(playerPosCodes(player as any)[0] ?? player.position)} ·{" "}
                  {playerOverall(player)}
                </option>
              ))}
            </select>
            <ChevronDown aria-hidden="true" />
          </span>
        </span>
      </label>
    );
  };

  return (
    <section
      className="ct-card lu-tac ct-reveal"
      style={{ ["--i" as string]: 3 }}
      aria-labelledby="lu-tac-title"
    >
      <header className="ct-card__head">
        <div className="ct-card__title-wrap">
          <span className="ct-card__icon" aria-hidden="true">
            <Swords className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 id="lu-tac-title" className="ct-card__title">
              Plan de partido
            </h2>
            <p className="ct-card__subtitle">Cómo defiendes, cómo atacas y quién lanza.</p>
          </div>
        </div>
        <span className="lu-tac__current">
          {selected.name}
          {currentStyle ? ` · ${currentStyle.name}` : ""}
          {currentPressing ? ` · ${currentPressing.name}` : ""}
          {currentTempo ? ` · ${currentTempo.name}` : ""}
        </span>
      </header>

      <div className="ct-card__body lu-tac__body">
        {/* Mentalidad y sistema */}
        <div className="lu-tac__block">
          <div className="lu-tac__label">
            <h3>Mentalidad</h3>
            <p>{TACTICAL_MENTALITIES.find((item) => item.id === openMentality)?.description}</p>
          </div>
          <div className="lu-seg3" role="tablist" aria-label="Mentalidad">
            {TACTICAL_MENTALITIES.map((mentality) => {
              const Icon =
                mentality.id === "defensive"
                  ? ChevronsDown
                  : mentality.id === "offensive"
                    ? ChevronsUp
                    : Minus;
              return (
                <button
                  key={mentality.id}
                  type="button"
                  role="tab"
                  aria-selected={openMentality === mentality.id}
                  data-current={tactics.mentality === mentality.id || undefined}
                  onClick={() => setOpenMentality(mentality.id)}
                >
                  <Icon aria-hidden="true" />
                  {mentality.name}
                  {tactics.mentality === mentality.id && (
                    <span className="lu-dot" aria-label="Mentalidad actual" />
                  )}
                </button>
              );
            })}
          </div>

          <div className="lu-systems">
            {TACTICAL_OPTIONS_BY_MENTALITY[openMentality].map((system) => {
              const active = tactics.system === system.id;
              const Icon = TACTIC_ICONS[system.id];
              return (
                <button
                  key={system.id}
                  type="button"
                  aria-pressed={active}
                  className="lu-option"
                  onClick={() => updateTactics(setTacticalSystem(tactics, system.id))}
                >
                  <span className="lu-option__head">
                    <span className="lu-option__icon">
                      <Icon aria-hidden="true" />
                    </span>
                    <span className="lu-option__name">{system.name}</span>
                    {active && <span className="lu-option__badge">Activa</span>}
                  </span>
                  <span className="lu-option__desc">{system.description}</span>
                  <span className="lu-tradeoff">
                    <span>
                      <b>A favor</b>
                      {system.advantages[0]}
                    </span>
                    <span>
                      <b>A cambio</b>
                      {system.risks[0]}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Estilo de juego */}
        <div className="lu-tac__block">
          <div className="lu-tac__label">
            <h3>Estilo de juego</h3>
            <p>Cómo quieres mover el balón y atacar. Se elige aparte de la mentalidad.</p>
          </div>
          <div className="lu-styles">
            {TACTICAL_GAME_STYLES.map((style) => {
              const active = tactics.gameStyle === style.id;
              const Icon =
                style.id === "possession"
                  ? CircleDot
                  : style.id === "counter"
                    ? ArrowUpRight
                    : style.id === "wide"
                      ? ArrowLeftRight
                      : style.id === "direct"
                        ? Goal
                        : Scale;
              return (
                <button
                  key={style.id}
                  type="button"
                  aria-pressed={active}
                  className="lu-option lu-option--sm"
                  onClick={() => updateTactics(setTacticalGameStyle(tactics, style.id))}
                >
                  <span className="lu-option__head">
                    <span className="lu-option__icon">
                      <Icon aria-hidden="true" />
                    </span>
                    <span className="lu-option__name">{style.name}</span>
                  </span>
                  <span className="lu-option__desc">{style.description}</span>
                </button>
              );
            })}
          </div>
          {currentStyle && (
            <p className="lu-tradeoff lu-tradeoff--wide">
              <span>
                <b>A favor</b>
                {currentStyle.advantage}
              </span>
              <span>
                <b>A cambio</b>
                {currentStyle.risk}
              </span>
            </p>
          )}
        </div>

        {/* Presión y ritmo de tu equipo */}
        <div className="lu-tac__block">
          <div className="lu-tac__label">
            <h3>Presión</h3>
            <p>Dónde defiendes sin balón. Apretar arriba genera más, pero deja la espalda y cansa a los tuyos.</p>
          </div>
          <div className="lu-styles">
            {PRESSING_OPTIONS.map((option) => {
              const active = tactics.pressing === option.id;
              const Icon =
                option.id === "high" ? ChevronsUp : option.id === "low" ? ChevronsDown : Minus;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  className="lu-option lu-option--sm"
                  onClick={() => updateTactics(setPressing(tactics, option.id))}
                >
                  <span className="lu-option__head">
                    <span className="lu-option__icon">
                      <Icon aria-hidden="true" />
                    </span>
                    <span className="lu-option__name">{option.name}</span>
                    {active && <span className="lu-option__badge">Activa</span>}
                  </span>
                  <span className="lu-option__desc">{option.description}</span>
                </button>
              );
            })}
          </div>
          {currentPressing && (
            <p className="lu-tradeoff lu-tradeoff--wide">
              <span>
                <b>A favor</b>
                {currentPressing.advantage}
              </span>
              <span>
                <b>A cambio</b>
                {currentPressing.risk}
              </span>
            </p>
          )}
        </div>

        <div className="lu-tac__block">
          <div className="lu-tac__label">
            <h3>Ritmo con balón</h3>
            <p>A qué velocidad mueves el balón. Ritmo alto abre el partido; pausado lo controla.</p>
          </div>
          <div className="lu-styles">
            {BALL_TEMPO_OPTIONS.map((option) => {
              const active = tactics.ballTempo === option.id;
              const Icon =
                option.id === "high" ? Zap : option.id === "slow" ? CalendarClock : Minus;
              return (
                <button
                  key={option.id}
                  type="button"
                  aria-pressed={active}
                  className="lu-option lu-option--sm"
                  onClick={() => updateTactics(setBallTempo(tactics, option.id))}
                >
                  <span className="lu-option__head">
                    <span className="lu-option__icon">
                      <Icon aria-hidden="true" />
                    </span>
                    <span className="lu-option__name">{option.name}</span>
                    {active && <span className="lu-option__badge">Activo</span>}
                  </span>
                  <span className="lu-option__desc">{option.description}</span>
                </button>
              );
            })}
          </div>
          {currentTempo && (
            <p className="lu-tradeoff lu-tradeoff--wide">
              <span>
                <b>A favor</b>
                {currentTempo.advantage}
              </span>
              <span>
                <b>A cambio</b>
                {currentTempo.risk}
              </span>
            </p>
          )}
        </div>

        {/* Capitán y lanzadores */}
        <div className="lu-tac__block">
          <div className="lu-tac__label">
            <h3>Capitán y lanzadores</h3>
            <p>Solo puedes elegir entre los titulares.</p>
          </div>
          <div className="lu-takers">
            {renderTaker("Capitán", Crown, tactics.captainId, (id) =>
              updateTactics({ captainId: id }),
            )}
            {renderTaker("Penaltis", Goal, tactics.penaltyTakerId, (id) =>
              updateTactics({ penaltyTakerId: id }),
            )}
            {renderTaker("Faltas", Flag, tactics.freekickTakerId, (id) =>
              updateTactics({ freekickTakerId: id }),
            )}
            {renderTaker("Córners", CornerDownRight, tactics.cornerTakerId, (id) =>
              updateTactics({ cornerTakerId: id }),
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
