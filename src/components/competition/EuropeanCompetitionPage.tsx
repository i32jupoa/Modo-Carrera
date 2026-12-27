/**
 * Fase M: página europea parametrizada única para Champions (UCL),
 * Europa League (UEL) y Conference League (UECL).
 *
 * Antes había tres rutas casi duplicadas (ucl.tsx 1.844 líneas,
 * europa-league.tsx y conference-league.tsx 1.954 cada una, estas dos
 * idénticas salvo ~20 tokens) y cada una arrastraba su copia muerta del
 * cuadro/resultados (en UEL/UECL el bracket vivo ya era
 * `EuropeanKnockoutBracket`; en UCL, el `BracketView` local, ahora
 * `UclBracketView`). Las rutas quedan como envoltorios finos que solo
 * fijan la competición; aquí vive toda la página con configuración por
 * competición (nombre, colores, claves del save, sincronización, fecha
 * de jornada y cuadro). Mismo aspecto y comportamiento que antes:
 *  - UCL no se inicializa al entrar y sincroniza con
 *    `simulatePendingUCLThroughDay`; UEL/UECL se inicializan si faltan
 *    y sincronizan con `simulatePendingEuropeanThroughDay`.
 *  - Tabla: UCL prefiere `leaguePhaseTable` si existe; UEL/UECL usan
 *    `table` en fase de liga y el snapshot después.
 *  - Cuadro: UCL usa `UclBracketView`; UEL/UECL, `EuropeanKnockoutBracket`.
 */
import { useEffect, useState } from "react";
import { Trophy } from "lucide-react";
import { NoSaveState } from "@/components/NoSaveState";
import { CompetitionLogo } from "@/components/CompetitionLogo";
import {
  initializeChampionsCompetition,
  initializeEuropeanCompetition,
  initializeFaseLCompetitions,
  loadSave,
  saveSave,
  simulatePendingEuropeanThroughDay,
  simulatePendingUCLThroughDay,
  type SaveGame,
} from "@/lib/store";
import {
  assignUCLPots,
  sortUCLTable,
  uclCalendarForSeason,
  uclDayOffset,
  uclStartForSeason,
} from "@/data/ucl";
import { europeanCalendar, europeanCalendarDate } from "@/data/europeanCompetitions";
import { isDrawRevealed } from "@/lib/drawCeremonies";
import { PreDrawPanel } from "@/components/PreDrawPanel";
import { getSeasonStartYear } from "@/lib/season/calendarFactory";
import { getEuropeanFixtureDateIso } from "@/lib/fixtureDates";
import { usePlayersStore } from "@/store/playersStore";
import { teamById, LEAGUES, type LeagueId } from "@/data/teams";
import { TeamBadge } from "@/components/TeamBadge";
import { TeamLogo } from "@/components/TeamLogo";
import { MatchStatsModal } from "@/components/MatchStatsModal";
import { KnockoutTieList } from "@/components/competition/KnockoutTieList";
import { EuropeanKnockoutBracket } from "@/components/competition/EuropeanKnockoutBracket";
import { EuropeanStandingsTable } from "@/components/competition/EuropeanStandingsTable";
import { UclBracketView } from "@/components/competition/UclBracketView";
import type { Fixture } from "@/lib/season";
import { normalizeFaseLNames } from "@/lib/faseL";
import { QualifyingRounds } from "@/components/competition/QualifyingRounds";

export type EuropeanPageCompetition = "ucl" | "uel" | "uecl";

type EuropeanPageTheme = {
  userRow: string;
  headerAccent: string;
  phaseActive: string;
  roundActive: string;
  userDot: string;
  roundHeaderBg: string;
  roundTitle: string;
  roundMeta: string;
};

type EuropeanPageConfig = {
  shortName: string;
  fullName: string;
  emptyTitle: string;
  emptyText: string;
  theme: EuropeanPageTheme;
};

export const EUROPEAN_PAGE_CONFIGS: Record<EuropeanPageCompetition, EuropeanPageConfig> = {
  ucl: {
    shortName: "Champions League",
    fullName: "UEFA Champions League",
    emptyTitle: "Champions League",
    emptyText: "La Champions League comenzará el 3 de julio con el sorteo de la fase de liga.",
    theme: {
      userRow: "bg-blue-950/20 border-l-2 border-blue-400",
      headerAccent: "text-blue-300",
      phaseActive: "bg-blue-700 text-white",
      roundActive: "bg-blue-600 text-white",
      userDot: "bg-blue-400",
      roundHeaderBg: "bg-blue-950/60",
      roundTitle: "text-blue-200",
      roundMeta: "text-blue-400",
    },
  },
  uel: {
    shortName: "Europa League",
    fullName: "UEFA Europa League",
    emptyTitle: "UEFA Europa League",
    emptyText:
      "UEFA Europa League comparte el formato de la Champions: sorteo, fase de liga, play-offs, eliminatorias y final.",
    theme: {
      userRow: "bg-orange-950/20 border-l-2 border-orange-400",
      headerAccent: "text-orange-300",
      phaseActive: "bg-orange-700 text-white",
      roundActive: "bg-orange-600 text-white",
      userDot: "bg-orange-400",
      roundHeaderBg: "bg-orange-950/60",
      roundTitle: "text-orange-200",
      roundMeta: "text-orange-400",
    },
  },
  uecl: {
    shortName: "Conference League",
    fullName: "UEFA Conference League",
    emptyTitle: "UEFA Conference League",
    emptyText:
      "UEFA Conference League comparte el formato de la Champions: sorteo, fase de liga, play-offs, eliminatorias y final.",
    theme: {
      userRow: "bg-green-950/20 border-l-2 border-green-400",
      headerAccent: "text-green-300",
      phaseActive: "bg-green-700 text-white",
      roundActive: "bg-green-600 text-white",
      userDot: "bg-green-400",
      roundHeaderBg: "bg-green-950/60",
      roundTitle: "text-green-200",
      roundMeta: "text-green-400",
    },
  },
};

// ── helpers ──────────────────────────────────────────────────────────────────

function teamName(id: string) {
  try {
    return teamById(id).name;
  } catch {
    return id;
  }
}

function getLeagueName(leagueId: string): string {
  return LEAGUES[leagueId as LeagueId]?.name || leagueId;
}

/**
 * Fecha de jornada tal como la pintaba cada ruta: UCL deriva del inicio
 * Champions; UEL/UECL, del calendario europeo (jueves) vía fixtureDates.
 */
function europeanPageFixtureDate(
  competition: EuropeanPageCompetition,
  matchday: number,
  seasonStartYear = 2026,
): string {
  if (competition === "ucl") {
    const start = new Date(uclStartForSeason(seasonStartYear) + "T00:00:00Z");
    const d = new Date(start.getTime() + matchday * 86400000);
    return d.toLocaleDateString("es-ES", { day: "numeric", month: "short", timeZone: "UTC" });
  }
  const iso = getEuropeanFixtureDateIso(
    { matchday, competition: "ucl", round: undefined, europeanCompetition: competition },
    competition,
    seasonStartYear,
  );
  if (iso)
    return new Date(`${iso}T00:00:00Z`).toLocaleDateString("es-ES", {
      day: "numeric",
      month: "short",
      timeZone: "UTC",
    });
  return "";
}

// ── Fixtures list ─────────────────────────────────────────────────────────────

function FixtureRow({
  f,
  myTeamId,
  fixtures,
  userRowClass,
  onClick,
}: {
  f: Fixture;
  myTeamId: string;
  fixtures: Fixture[];
  /** Resalte de la fila del usuario según competición (antes hardcodeado por ruta). */
  userRowClass: string;
  onClick?: (fixture: Fixture) => void;
}) {
  const isUser = f.homeId === myTeamId || f.awayId === myTeamId;
  const played = !!f.result;
  const roundPrefix = f.round?.replace(/-Leg[12]$/, "");
  const otherLeg =
    roundPrefix && f.round?.includes("-Leg")
      ? fixtures.find((candidate) => {
          if (
            candidate.id === f.id ||
            !candidate.result ||
            !candidate.round?.startsWith(`${roundPrefix}-Leg`)
          )
            return false;
          return (
            [candidate.homeId, candidate.awayId].sort().join("|") ===
            [f.homeId, f.awayId].sort().join("|")
          );
        })
      : undefined;
  const goalsForTeam = (fixture: Fixture, teamId: string) => {
    const result = fixture.result;
    if (!result) return 0;
    const regular = fixture.homeId === teamId ? result.homeGoals : result.awayGoals;
    const extra =
      fixture.homeId === teamId ? result.extraTime?.homeGoals : result.extraTime?.awayGoals;
    return Number(regular ?? 0) + Number(extra ?? 0);
  };
  const aggregate =
    f.result && otherLeg?.result
      ? {
          home: goalsForTeam(f, f.homeId) + goalsForTeam(otherLeg, f.homeId),
          away: goalsForTeam(f, f.awayId) + goalsForTeam(otherLeg, f.awayId),
        }
      : null;
  const isSecondLeg = /-Leg2$/.test(f.round ?? "");
  const advancingTeamId =
    aggregate && isSecondLeg
      ? aggregate.home > aggregate.away
        ? f.homeId
        : aggregate.away > aggregate.home
          ? f.awayId
          : f.result?.penalties
            ? f.result.penalties.homeGoals > f.result.penalties.awayGoals
              ? f.homeId
              : f.awayId
            : undefined
      : undefined;
  const advancementDetail = f.result?.penalties
    ? "por penaltis"
    : f.result?.extraTime
      ? "tras prórroga"
      : "por el global";
  let resultBg = "";
  if (played && isUser) {
    const myGoals = f.homeId === myTeamId ? f.result!.homeGoals : f.result!.awayGoals;
    const theirGoals = f.homeId === myTeamId ? f.result!.awayGoals : f.result!.homeGoals;
    resultBg =
      myGoals > theirGoals
        ? "bg-green-950/40 border-l-2 border-green-500"
        : myGoals < theirGoals
          ? "bg-red-950/40 border-l-2 border-red-500"
          : "bg-yellow-950/30 border-l-2 border-yellow-500";
  }

  function Logo({ id }: { id: string }) {
    try {
      const t = teamById(id);
      return <TeamLogo teamName={t.name} leagueName={getLeagueName(t.league)} size={20} />;
    } catch {
      return <TeamBadge teamId={id} size={20} />;
    }
  }

  return (
    <div
      className={`flex items-center gap-2 px-3 py-2 hover:bg-muted/30 text-sm ${isUser ? resultBg || userRowClass : ""} ${played ? "cursor-pointer" : ""}`}
      onClick={() => played && onClick?.(f)}
    >
      <div className="flex-1 flex items-center justify-end gap-2 min-w-0">
        <span
          className={`text-right truncate max-w-[130px] ${f.homeId === myTeamId ? "font-bold text-white" : ""}`}
        >
          {teamName(f.homeId)}
        </span>
        <Logo id={f.homeId} />
      </div>
      <div className="w-24 text-center shrink-0 py-1">
        {isUser && (
          <div className="mb-1">
            <span className="rounded-full border border-primary/40 bg-primary/15 px-2 py-0.5 text-[0.55rem] font-black uppercase tracking-wider text-primary">
              Tu partido
            </span>
          </div>
        )}
        {played ? (
          (() => {
            const { homeGoals, awayGoals, extraTime, penalties } = f.result!;
            if (penalties) {
              const totalHome = homeGoals + (extraTime?.homeGoals || 0);
              const totalAway = awayGoals + (extraTime?.awayGoals || 0);
              return (
                <span className="font-mono font-bold text-xs whitespace-nowrap">
                  {totalHome} ({penalties.homeGoals}) - ({penalties.awayGoals}) {totalAway}
                </span>
              );
            } else if (extraTime) {
              const totalHome = homeGoals + extraTime.homeGoals;
              const totalAway = awayGoals + extraTime.awayGoals;
              if (totalHome !== totalAway) {
                return (
                  <div className="flex flex-col items-center">
                    <span className="font-mono font-bold text-xs whitespace-nowrap">
                      {totalHome} - {totalAway}
                    </span>
                    <span className="text-[9px] text-muted-foreground">(prórroga)</span>
                  </div>
                );
              }
              return (
                <span className="font-mono font-bold text-xs whitespace-nowrap">
                  {totalHome} - {totalAway}
                </span>
              );
            }
            return (
              <span className="font-mono font-bold text-sm whitespace-nowrap">
                {homeGoals} – {awayGoals}
              </span>
            );
          })()
        ) : (
          <span className="text-muted-foreground text-xs font-medium">vs</span>
        )}
        {aggregate && (
          <div
            className="mt-1 text-[0.58rem] font-bold text-primary whitespace-nowrap"
            title="Marcador global de la eliminatoria"
          >
            <div>
              Global {aggregate.home}–{aggregate.away}
            </div>
            {advancingTeamId && (
              <div
                className="max-w-[150px] truncate text-[0.52rem]"
                title={`Clasifica ${teamName(advancingTeamId)} ${advancementDetail}`}
              >
                Clasifica: {teamName(advancingTeamId)} {advancementDetail}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="flex-1 flex items-center gap-2 min-w-0">
        <Logo id={f.awayId} />
        <span
          className={`truncate max-w-[130px] ${f.awayId === myTeamId ? "font-bold text-white" : ""}`}
        >
          {teamName(f.awayId)}
        </span>
      </div>
    </div>
  );
}

// ── Bracket view ──────────────────────────────────────────────────────────────

// Immutable bracket structure

type Tab = "tabla" | "clasificatorias" | "bracket" | "partidos";
type PhaseTab = "liga" | "playoff" | "r16" | "qf" | "sf" | "final";

const PHASE_TAB_ORDER: PhaseTab[] = ["liga", "playoff", "r16", "qf", "sf", "final"];

function uclPhaseToMaxTab(phase: string, playoffDone: boolean): PhaseTab {
  if (phase === "league") return playoffDone ? "playoff" : "liga";
  if (phase === "done") return "final";
  if (PHASE_TAB_ORDER.includes(phase as PhaseTab)) return phase as PhaseTab;
  return "liga";
}

const FIXTURE_KEYS = {
  ucl: "uclFixtures",
  uel: "uelFixtures",
  uecl: "ueclFixtures",
} as const;

export function EuropeanCompetitionPage({ competition }: { competition: EuropeanPageCompetition }) {
  const config = EUROPEAN_PAGE_CONFIGS[competition];
  const theme = config.theme;
  const [save, setSave] = useState<SaveGame | null>(null);
  const [saveChecked, setSaveChecked] = useState(false);
  const [tab, setTab] = useState<Tab>("tabla");
  const [selectedRound, setSelectedRound] = useState<string | null>(null);
  const [phaseTab, setPhaseTab] = useState<PhaseTab>("liga");
  const [selectedFixture, setSelectedFixture] = useState<Fixture | null>(null);

  const currentDate = usePlayersStore((s) => s.currentDate);
  const seasonStartYear = getSeasonStartYear(save?.season);

  useEffect(() => {
    let raw = loadSave();
    if (raw) {
      initializeFaseLCompetitions(raw);
      normalizeFaseLNames(raw.faseL);
      // Persistir siempre tras inicializar Fase L (auditoría 23-12-2026):
      // inicializar concede premios (participación/victoria/campeón) y el
      // presupuesto persiste aparte en playersStore; si el ledger de la
      // partida no se guardaba —solo se guardaba si faltaba el estado
      // europeo o el sorteo ya estaba hecho—, al reentrar con la partida
      // recargada se cobraba otra vez. Como en FaseLPage.
      saveSave(raw);
    }
    setSaveChecked(true);
    if (!raw) {
      setSave(raw);
      return;
    }
    if (!raw[competition]) {
      // Champions también se inicializa al entrar, igual que Europa y
      // Conference: sin estado no había clasificados que enseñar antes del
      // sorteo (solo el texto de «comenzará…»). Si las rondas clasificatorias
      // aún no cerraron, `applyEuropeanQualifyingResults` resincroniza los
      // participantes antes del sorteo.
      const previousFixtures = raw[FIXTURE_KEYS[competition]];
      raw =
        competition === "ucl"
          ? initializeChampionsCompetition(raw)
          : initializeEuropeanCompetition(raw, competition);
      // Save antiguo con partidos pero sin estado: no borrar lo jugado.
      if (Array.isArray(previousFixtures) && previousFixtures.length > 0) {
        raw = { ...raw, [FIXTURE_KEYS[competition]]: previousFixtures };
      }
      saveSave(raw);
    }
    const state = raw?.[competition];
    if (!raw || !state?.phase || !Array.isArray(state.participants)) {
      setSave(raw);
      return;
    }
    const fixtureKey = FIXTURE_KEYS[competition];
    const leagueFixtures = Array.isArray(raw[fixtureKey]) ? raw[fixtureKey] : [];
    const leagueDrawDone =
      state.phase !== "league" ||
      Boolean(state.drawState?.leagueDone) ||
      leagueFixtures.some(
        (fixture) => typeof fixture?.round === "string" && fixture.round.startsWith("Jornada"),
      );
    if (!leagueDrawDone) {
      setSave(raw);
      return;
    }
    const offset = uclDayOffset(currentDate, getSeasonStartYear(raw.season));
    const synced =
      competition === "ucl"
        ? simulatePendingUCLThroughDay(raw, offset, raw.myTeamId)
        : simulatePendingEuropeanThroughDay(raw, competition, offset, raw.myTeamId);
    saveSave(synced);
    setSave(synced);
  }, [competition, currentDate]);

  if (!save) {
    // Sin partida no es «cargando» eterno: estado compartido (fase J).
    if (saveChecked) {
      return (
        <NoSaveState
          title={`${config.shortName}: necesitas una partida`}
          description="Crea o continúa una carrera para seguir esta competición europea con su fase de liga, eliminatorias y goleadores."
        />
      );
    }
    return (
      <div className="p-6 text-sm text-muted-foreground" aria-busy="true">
        Cargando {config.shortName}…
      </div>
    );
  }

  const ucl = save[competition];
  const rawFixtures = save[FIXTURE_KEYS[competition]];
  const fixtures = Array.isArray(rawFixtures) ? rawFixtures : [];

  if (!ucl || !ucl.phase || !Array.isArray(ucl.participants)) {
    return (
      <div className="p-6 text-center space-y-2">
        <div className="text-4xl">
          <Trophy className="h-10 w-10 text-white/90" />
        </div>
        <h2 className="text-xl font-bold">{config.emptyTitle}</h2>
        <p className="text-muted-foreground">{config.emptyText}</p>
      </div>
    );
  }

  const drawState = {
    leagueDone:
      ucl.phase !== "league" ||
      Boolean(ucl.drawState?.leagueDone) ||
      fixtures.some(
        (fixture) => typeof fixture?.round === "string" && fixture.round.startsWith("Jornada"),
      ),
    playoffDone:
      ["playoff", "r16", "qf", "sf", "final", "done"].includes(ucl.phase) ||
      Boolean(ucl.drawState?.playoffDone),
    knockoutDone:
      ["r16", "qf", "sf", "final", "done"].includes(ucl.phase) ||
      Boolean(ucl.drawState?.knockoutDone),
  };
  const bracket = Array.isArray(ucl.bracket) ? ucl.bracket : [];
  // Anti-spoiler: el cuadro es resultado del sorteo de play-offs; antes de
  // ese sorteo no se enseña (salvo partidos ya jugados en saves antiguos).
  const showBracket =
    bracket.length > 0 &&
    (drawState.playoffDone ||
      fixtures.some(
        (fixture) => fixture.result && /Playoff|R16|QF|SF|Final/.test(fixture.round ?? ""),
      ));
  const phaseTable =
    competition === "ucl"
      ? Array.isArray(ucl.leaguePhaseTable)
        ? ucl.leaguePhaseTable
        : ucl.table
      : ucl.phase === "league"
        ? ucl.table
        : (ucl.leaguePhaseTable ?? ucl.table);
  const displayTable = Array.isArray(phaseTable) ? phaseTable : [];

  // ── Anti-spoiler de sorteos ──────────────────────────────────────────────
  // Liga/play-offs: la verdad es drawState (los fixtures nacen en el sorteo;
  // si el usuario participa y la ceremonia está pendiente, aún no existen).
  // Octavos: el cuadro completo nace en el sorteo de play-offs
  // (knockoutDone=true), así que los cruces de octavos se ocultan hasta la
  // fecha de su sorteo/ceremonia.
  const drawCalendar =
    competition === "ucl"
      ? uclCalendarForSeason(seasonStartYear)
      : europeanCalendar(seasonStartYear);
  const leagueDrawDate = europeanCalendarDate(drawCalendar.leagueDraw, seasonStartYear);
  const playoffDrawDate = europeanCalendarDate(drawCalendar.playoffDraw, seasonStartYear);
  const knockoutDrawDate = europeanCalendarDate(drawCalendar.knockoutDraw, seasonStartYear);
  const sortedTable = sortUCLTable(displayTable);
  const userRank = sortedTable.findIndex((entry) => entry.teamId === save.myTeamId);
  const knockoutRevealed =
    ["r16", "qf", "sf", "final", "done"].includes(ucl.phase) ||
    isDrawRevealed({
      date: knockoutDrawDate,
      currentDate,
      userParticipates: userRank >= 0 && userRank < 24,
      hasPlayed: fixtures.some((fixture) => fixture.result && fixture.round?.startsWith("R16")),
    });
  const bracketFixtures = knockoutRevealed
    ? fixtures
    : fixtures.filter((fixture) => fixture.round?.startsWith("Playoff") || fixture.result);
  const bracketSlots = knockoutRevealed
    ? bracket
    : bracket.filter((slot) => slot.round === "playoff");

  // Clasificados antes del sorteo de liga, igual en las tres competiciones:
  // si las rondas clasificatorias aún no cerraron, solo los directos son
  // seguros y el resto son plazas pendientes (la lista de 36 del estado es
  // provisional hasta que se aplican los resultados clasificatorios).
  const qualification = (save as { europeanQualification?: any }).europeanQualification;
  const qualifyingPending = Boolean(
    !save.faseL?.qualifyingFinalized &&
    qualification?.seasonStartYear === seasonStartYear &&
    Array.isArray(qualification.qualifying) &&
    qualification.qualifying.length > 0 &&
    Array.isArray(qualification.entrants),
  );
  const directEntrants: string[] = qualifyingPending
    ? qualification.entrants
        .filter((entrant: any) => entrant.competition === competition && entrant.entry === "direct")
        .map((entrant: any) => entrant.teamId)
    : [];
  const knownParticipants = qualifyingPending ? directEntrants : ucl.participants;
  const pendingLeagueSlots = qualifyingPending ? Math.max(0, 36 - directEntrants.length) : 0;
  const leaguePots =
    !qualifyingPending && new Set(knownParticipants).size === 36
      ? assignUCLPots(knownParticipants)
      : undefined;
  const leaguePreDrawPanel = (
    <PreDrawPanel
      title={`Clasificados · ${config.shortName}`}
      date={leagueDrawDate}
      participants={knownParticipants}
      myTeamId={save.myTeamId}
      pots={leaguePots}
      pendingSlots={pendingLeagueSlots}
      pendingLabel="Plaza de rondas clasificatorias"
      note={
        qualifyingPending
          ? "Clasificados directos a la fase de liga; las plazas restantes saldrán de las rondas clasificatorias (y de los perdedores de la competición superior, si aplica). Los bombos se cerrarán con los 36 equipos definitivos."
          : "Los 36 clasificados a la fase de liga, repartidos en bombos por media: los 9 mejores al Bombo 1."
      }
    />
  );

  // Group fixtures by round, sorted by matchday offset
  const leagueFixtures = fixtures.filter((f) => f.round?.startsWith("Jornada") && f.matchday > 0);

  // Sort jornadas by matchday offset
  const jornadas = [
    ...new Map<string, { matchday: number; fixtures: Fixture[] }>(
      leagueFixtures.reduce((acc, f) => {
        const r = f.round ?? "Sin ronda";
        if (!acc.has(r)) acc.set(r, { matchday: f.matchday, fixtures: [] });
        acc.get(r)!.fixtures.push(f);
        return acc;
      }, new Map<string, { matchday: number; fixtures: Fixture[] }>()),
    ).entries(),
  ].sort((a, b) => a[1].matchday - b[1].matchday);

  const roundNames = jornadas.map(([r]) => r);
  const activeRound = selectedRound ?? roundNames[0] ?? null;

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <div className="comp-hero px-4 md:px-6">
        <div className="flex items-center gap-3">
          <CompetitionLogo competition={competition} className="h-14 w-14" />
          <div>
            <h1 className="text-xl font-bold text-white">{config.fullName}</h1>
            <p className={`${theme.headerAccent} text-sm`}>
              {ucl.phase === "league" && "Fase de Liga — Sistema Suizo"}
              {ucl.phase === "playoff" && "Play-offs — Previa de Octavos"}
              {ucl.phase === "r16" && "Octavos de Final"}
              {ucl.phase === "qf" && "Cuartos de Final"}
              {ucl.phase === "sf" && "Semifinales"}
              {ucl.phase === "final" && "Gran Final"}
              {ucl.phase === "done" && "Temporada Finalizada"}
            </p>
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex gap-1 px-4 py-2 border-b border-border bg-card">
        {(
          ["tabla", "clasificatorias", "partidos", ...(showBracket ? ["bracket"] : [])] as Tab[]
        ).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`px-4 py-1.5 rounded text-sm font-medium transition-colors ${
              tab === t
                ? "bg-primary text-primary-foreground"
                : "text-muted-foreground hover:bg-muted"
            }`}
          >
            {t === "tabla"
              ? "Tabla"
              : t === "clasificatorias"
                ? "Rondas clasificatorias"
                : t === "partidos"
                  ? "Partidos"
                  : "Cuadro"}
          </button>
        ))}
      </div>

      {/* Content */}
      <div className="p-4">
        {tab === "tabla" &&
          (drawState.leagueDone ? (
            <div className="mx-auto w-full max-w-5xl">
              <EuropeanStandingsTable
                table={displayTable}
                userTeamId={save.myTeamId}
                save={save}
                competition={competition}
              />
            </div>
          ) : (
            leaguePreDrawPanel
          ))}

        {tab === "clasificatorias" && (
          <QualifyingRounds
            save={save}
            competition={competition}
            competitionName={config.shortName}
            currentDate={currentDate}
            onOpenFixture={setSelectedFixture}
          />
        )}

        {tab === "partidos" &&
          (!drawState.leagueDone
            ? leaguePreDrawPanel
            : (() => {
                // Build phase buckets
                const playoffFx = fixtures.filter(
                  (f) => f.round?.startsWith("Playoff") && f.matchday > 0,
                );
                const r16Fx = fixtures.filter((f) => f.round?.startsWith("R16") && f.matchday > 0);
                const qfFx = fixtures.filter((f) => f.round?.startsWith("QF") && f.matchday > 0);
                const sfFx = fixtures.filter((f) => f.round?.startsWith("SF") && f.matchday > 0);
                const finalFx = fixtures.filter((f) => f.round === "Final" && f.matchday > 0);

                const maxUnlockedTab = uclPhaseToMaxTab(ucl.phase, drawState.playoffDone);
                const maxUnlockedIdx = PHASE_TAB_ORDER.indexOf(maxUnlockedTab);

                const allPhaseBuckets: { key: PhaseTab; label: string; fxs: Fixture[] }[] = [
                  { key: "liga", label: "Fase de Liga", fxs: leagueFixtures },
                  { key: "playoff", label: "Play-offs", fxs: playoffFx },
                  { key: "r16", label: "Octavos", fxs: r16Fx },
                  { key: "qf", label: "Cuartos", fxs: qfFx },
                  { key: "sf", label: "Semifinales", fxs: sfFx },
                  { key: "final", label: "Final", fxs: finalFx },
                ];
                const phaseBuckets = allPhaseBuckets.filter((b) => {
                  if (b.fxs.length === 0) return false;
                  const idx = PHASE_TAB_ORDER.indexOf(b.key);
                  if (idx > maxUnlockedIdx) return false;
                  if (b.key === "playoff" && !drawState.playoffDone) return false;
                  return true;
                });

                const activePhase =
                  phaseBuckets.find((b) => b.key === phaseTab) ??
                  phaseBuckets[phaseBuckets.length - 1];

                return (
                  <div className="space-y-3">
                    {!drawState.playoffDone &&
                      leagueFixtures.length > 0 &&
                      leagueFixtures.every((fixture) => fixture.result) && (
                        <PreDrawPanel
                          title={`Clasificados para play-offs · ${config.shortName}`}
                          date={playoffDrawDate}
                          participants={sortedTable.slice(8, 24).map((entry) => entry.teamId)}
                          myTeamId={save.myTeamId}
                          note="Los clasificados 9º–24º de la fase de liga disputarán los play-offs a ida y vuelta."
                        />
                      )}
                    {drawState.playoffDone && !knockoutRevealed && (
                      <PreDrawPanel
                        title={`Clasificados para octavos · ${config.shortName}`}
                        date={knockoutDrawDate}
                        participants={sortedTable.slice(0, 24).map((entry) => entry.teamId)}
                        myTeamId={save.myTeamId}
                        note="Octavos directos (1º–8º) y ganadores de play-offs (9º–24º): los cruces se conocerán en el sorteo de octavos."
                      />
                    )}
                    {/* Phase sub-tabs */}
                    {phaseBuckets.length > 1 && (
                      <div className="flex gap-1 flex-wrap border-b border-border/50 pb-2">
                        {phaseBuckets.map((b) => {
                          const locked = PHASE_TAB_ORDER.indexOf(b.key) > maxUnlockedIdx;
                          return (
                            <button
                              key={b.key}
                              disabled={locked}
                              onClick={() => {
                                if (!locked) {
                                  setPhaseTab(b.key);
                                  setSelectedRound(null);
                                }
                              }}
                              className={`px-3 py-1 rounded text-xs font-semibold transition-colors ${
                                locked
                                  ? "bg-muted/40 text-muted-foreground/50 cursor-not-allowed"
                                  : activePhase?.key === b.key
                                    ? theme.phaseActive
                                    : "bg-muted text-muted-foreground hover:bg-muted/80"
                              }`}
                            >
                              {b.label}
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {activePhase &&
                      (() => {
                        if (activePhase.key === "liga") {
                          // Jornada selector
                          return (
                            <div className="space-y-3">
                              {roundNames.length > 0 && (
                                <div className="flex gap-1 flex-wrap">
                                  {roundNames.map((r) => {
                                    const info = jornadas.find(([name]) => name === r);
                                    const md = info ? info[1].matchday : 0;
                                    const hasUser = info
                                      ? info[1].fixtures.some(
                                          (f) =>
                                            f.homeId === save.myTeamId ||
                                            f.awayId === save.myTeamId,
                                        )
                                      : false;
                                    return (
                                      <button
                                        key={r}
                                        onClick={() => setSelectedRound(r)}
                                        className={`px-3 py-1 rounded text-xs font-medium transition-colors relative ${
                                          activeRound === r
                                            ? theme.roundActive
                                            : "bg-muted text-muted-foreground hover:bg-muted/80"
                                        }`}
                                      >
                                        {r}
                                        <span className="ml-1 text-[0.6rem] opacity-70">
                                          {europeanPageFixtureDate(
                                            competition,
                                            md,
                                            seasonStartYear,
                                          )}
                                        </span>
                                        {hasUser && (
                                          <span
                                            className={`absolute -top-1 -right-1 w-2 h-2 rounded-full ${theme.userDot}`}
                                          />
                                        )}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                              {activeRound &&
                                (() => {
                                  const info = jornadas.find(([r]) => r === activeRound);
                                  if (!info) return null;
                                  const [, { matchday, fixtures: fxs }] = info;
                                  const played = fxs.filter((f) => f.result).length;
                                  return (
                                    <div className="rounded-lg border border-border overflow-hidden">
                                      <div
                                        className={`${theme.roundHeaderBg} px-4 py-2.5 flex items-center justify-between`}
                                      >
                                        <div>
                                          <span className={`text-sm font-bold ${theme.roundTitle}`}>
                                            {activeRound}
                                          </span>
                                          <span className={`ml-2 text-xs ${theme.roundMeta}`}>
                                            {europeanPageFixtureDate(
                                              competition,
                                              matchday,
                                              seasonStartYear,
                                            )}
                                          </span>
                                        </div>
                                        <span className={`text-xs ${theme.roundMeta}`}>
                                          {played}/{fxs.length} jugados
                                        </span>
                                      </div>
                                      <div className="divide-y divide-border">
                                        {fxs
                                          .sort((a, b) => {
                                            const aUser =
                                              a.homeId === save.myTeamId ||
                                              a.awayId === save.myTeamId;
                                            const bUser =
                                              b.homeId === save.myTeamId ||
                                              b.awayId === save.myTeamId;
                                            return aUser === bUser ? 0 : aUser ? -1 : 1;
                                          })
                                          .map((f) => (
                                            <FixtureRow
                                              key={f.id}
                                              f={f}
                                              myTeamId={save.myTeamId}
                                              fixtures={fixtures}
                                              userRowClass={theme.userRow}
                                              onClick={setSelectedFixture}
                                            />
                                          ))}
                                      </div>
                                    </div>
                                  );
                                })()}
                              {leagueFixtures.length === 0 && (
                                <p className="text-muted-foreground text-sm text-center py-8">
                                  Los partidos aparecerán aquí tras el sorteo de la fase de liga.
                                </p>
                              )}
                            </div>
                          );
                        }

                        return (
                          <KnockoutTieList
                            fixtures={activePhase.fxs}
                            competition={competition}
                            onOpenFixture={setSelectedFixture}
                          />
                        );
                      })()}
                  </div>
                );
              })())}

        {tab === "bracket" &&
          (competition === "ucl" ? (
            <UclBracketView
              bracket={bracketSlots}
              fixtures={bracketFixtures}
              onOpenFixture={setSelectedFixture}
            />
          ) : (
            <EuropeanKnockoutBracket
              competition={competition}
              bracket={bracketSlots}
              fixtures={bracketFixtures}
              onOpenFixture={setSelectedFixture}
            />
          ))}
      </div>

      <MatchStatsModal fixture={selectedFixture} onClose={() => setSelectedFixture(null)} />
    </div>
  );
}
