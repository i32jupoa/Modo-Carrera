/**
 * Fase M: página europea parametrizada única para Champions (UCL),
 * Europa League (UEL) y Conference League (UECL).
 *
 * Antes había tres rutas casi duplicadas (ucl.tsx 1.844 líneas,
 * europa-league.tsx y conference-league.tsx 1.954 cada una, estas dos
 * idénticas salvo ~20 tokens) y cada una arrastraba su copia muerta del
 * cuadro/resultados. Las rutas quedan como envoltorios finos que solo
 * fijan la competición; aquí vive toda la página con configuración por
 * competición (nombre, colores, claves del save, sincronización, fecha
 * de jornada y cuadro). Mismo aspecto y comportamiento que antes:
 *  - UCL no se inicializa al entrar y sincroniza con
 *    `simulatePendingUCLThroughDay`; UEL/UECL se inicializan si faltan
 *    y sincronizan con `simulatePendingEuropeanThroughDay`.
 *  - Tabla: UCL prefiere `leaguePhaseTable` si existe; UEL/UECL usan
 *    `table` en fase de liga y el snapshot después.
 *  - Cuadro: `EuropeanKnockoutBracket` en las tres.
 */
import { useEffect, useState } from "react";
import { Footprints, GitFork, ListOrdered, Milestone, Swords, Target } from "lucide-react";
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
import { teamById } from "@/data/teams";
import { MatchStatsModal } from "@/components/MatchStatsModal";
import {
  ChampionBanner,
  CompetitionEmpty,
  CompetitionHeader,
  CompetitionPage,
  CompetitionSteps,
  CompetitionTabs,
  MatchPanel,
  NextMatch,
  ScorersCard,
} from "@/components/competition/CompetitionUi";
import { continentalScorers } from "@/lib/continentalView";
import { competitionSkin } from "@/lib/competitionSkin";
import { FixtureRow } from "@/components/competition/FixtureRow";
import { KnockoutTieList } from "@/components/competition/KnockoutTieList";
import { EuropeanKnockoutBracket } from "@/components/competition/EuropeanKnockoutBracket";
import { EuropeanStandingsTable } from "@/components/competition/EuropeanStandingsTable";
import type { Fixture } from "@/lib/season";
import { normalizeFaseLNames } from "@/lib/faseL";
import { QualifyingRounds } from "@/components/competition/QualifyingRounds";

export type EuropeanPageCompetition = "ucl" | "uel" | "uecl";

type EuropeanPageConfig = {
  shortName: string;
  fullName: string;
  emptyText: string;
  eyebrow: string;
  /** Color del estado en la cabecera. */
  headerAccent: string;
};

export const EUROPEAN_PAGE_CONFIGS: Record<EuropeanPageCompetition, EuropeanPageConfig> = {
  ucl: {
    shortName: "Champions League",
    fullName: "UEFA Champions League",
    emptyText: "La Champions League comenzará el 3 de julio con el sorteo de la fase de liga.",
    eyebrow: "Máxima competición europea",
    headerAccent: "text-blue-300",
  },
  uel: {
    shortName: "Europa League",
    fullName: "UEFA Europa League",
    emptyText:
      "UEFA Europa League comparte el formato de la Champions: sorteo, fase de liga, play-offs, eliminatorias y final.",
    eyebrow: "Competición europea",
    headerAccent: "text-orange-300",
  },
  uecl: {
    shortName: "Conference League",
    fullName: "UEFA Conference League",
    emptyText:
      "UEFA Conference League comparte el formato de la Champions: sorteo, fase de liga, play-offs, eliminatorias y final.",
    eyebrow: "Competición europea",
    headerAccent: "text-green-300",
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

const ROUND_NAMES: Record<string, string> = {
  Playoff: "Play-offs",
  R16: "Octavos",
  QF: "Cuartos",
  SF: "Semifinales",
};

/** "R16-Leg1" → "Octavos · Ida". */
function roundLabel(round?: string): string {
  const [, stage, leg] = /^(.*?)(?:-Leg([12]))?$/.exec(round ?? "") ?? [];
  const name = ROUND_NAMES[stage] ?? stage ?? "";
  return leg ? `${name} · ${leg === "1" ? "Ida" : "Vuelta"}` : name;
}

/** Ganador de la final, con prórroga y penaltis. */
function finalWinner(fixtures: Fixture[]): string | null {
  const final = fixtures.find((fixture) => fixture.round === "Final" && fixture.result);
  if (!final?.result) return null;
  const { homeGoals, awayGoals, extraTime, penalties } = final.result;
  const home = penalties?.homeGoals ?? homeGoals + (extraTime?.homeGoals ?? 0);
  const away = penalties?.awayGoals ?? awayGoals + (extraTime?.awayGoals ?? 0);
  return home === away ? null : home > away ? final.homeId : final.awayId;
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
  const [save, setSave] = useState<SaveGame | null>(null);
  const [saveChecked, setSaveChecked] = useState(false);
  const [tab, setTab] = useState<Tab>("tabla");
  const [selectedRound, setSelectedRound] = useState<string | null>(null);
  const [phaseTab, setPhaseTab] = useState<PhaseTab | null>(null);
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
      <CompetitionPage skin={competitionSkin(competition)}>
        <CompetitionHeader
          emblem={<CompetitionLogo competition={competition} className="h-full w-full" />}
          eyebrow={config.eyebrow}
          title={config.fullName}
          stats={[{ label: "Equipos", value: 36 }]}
        />
        <CompetitionEmpty>{config.emptyText}</CompetitionEmpty>
      </CompetitionPage>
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
  // Se abre por donde va la competición: la primera jornada con algo por jugar.
  const currentRound = jornadas.find(([, info]) => info.fixtures.some((f) => !f.result))?.[0];
  const activeRound = selectedRound ?? currentRound ?? roundNames[roundNames.length - 1] ?? null;

  const phaseText: Record<string, string> = {
    league: "Fase de Liga — Sistema Suizo",
    playoff: "Play-offs — Previa de Octavos",
    r16: "Octavos de Final",
    qf: "Cuartos de Final",
    sf: "Semifinales",
    final: "Gran Final",
    done: "Temporada Finalizada",
  };
  const playedFixtures = fixtures.filter((fixture) => fixture.result);
  const goals = playedFixtures.reduce(
    (sum, fixture) =>
      sum +
      Number(fixture.result?.homeGoals ?? 0) +
      Number(fixture.result?.awayGoals ?? 0) +
      Number(fixture.result?.extraTime?.homeGoals ?? 0) +
      Number(fixture.result?.extraTime?.awayGoals ?? 0),
    0,
  );
  const scorers = continentalScorers(playedFixtures, 200);
  const iParticipate = ucl.participants.includes(save.myTeamId);
  const userEntry = userRank >= 0 ? sortedTable[userRank] : undefined;
  const nextFixture = bracketFixtures
    .filter(
      (fixture) =>
        !fixture.result &&
        fixture.matchday > 0 &&
        (fixture.homeId === save.myTeamId || fixture.awayId === save.myTeamId),
    )
    .sort((a, b) => a.matchday - b.matchday)[0];
  const champion = ucl.phase === "done" ? finalWinner(fixtures) : null;

  return (
    <CompetitionPage skin={competitionSkin(competition)}>
      <CompetitionHeader
        emblem={<CompetitionLogo competition={competition} className="h-full w-full" />}
        eyebrow={config.eyebrow}
        title={config.fullName}
        status={phaseText[ucl.phase]}
        statusClassName={config.headerAccent}
        meta={save.season ? `Temporada ${save.season}` : undefined}
        stats={[
          { label: "Equipos", value: pendingLeagueSlots > 0 ? 36 : ucl.participants.length },
          { label: "Partidos", value: playedFixtures.length },
          { label: "Goles", value: goals, tone: "accent" },
          {
            label: "Por partido",
            value: playedFixtures.length
              ? (goals / playedFixtures.length).toLocaleString("es-ES", {
                  maximumFractionDigits: 2,
                })
              : "—",
            hint: "Media de goles por partido",
          },
        ]}
        club={
          iParticipate
            ? {
                teamId: save.myTeamId,
                label: "Tu equipo",
                value:
                  drawState.leagueDone && userEntry
                    ? `${userRank + 1}.º en la fase de liga`
                    : "Clasificado",
                detail:
                  drawState.leagueDone && userEntry
                    ? `${userEntry.points} puntos en ${userEntry.played} partidos`
                    : "Pendiente del sorteo",
              }
            : {
                teamId: save.myTeamId,
                label: "Tu equipo",
                value: "No participa",
                detail: "Esta temporada",
                out: true,
              }
        }
      />

      {champion && <ChampionBanner teamId={champion} title={`Campeón de la ${config.shortName}`} />}

      {nextFixture && (
        <NextMatch
          homeId={nextFixture.homeId}
          awayId={nextFixture.awayId}
          round={roundLabel(nextFixture.round)}
          date={europeanPageFixtureDate(competition, nextFixture.matchday, seasonStartYear)}
        />
      )}

      <CompetitionTabs
        label="Secciones de la competición"
        value={tab}
        onChange={setTab}
        tabs={[
          { value: "tabla", label: "Tabla", icon: ListOrdered },
          { value: "clasificatorias", label: "Rondas clasificatorias", icon: Milestone },
          { value: "partidos", label: "Partidos", icon: Swords },
          ...(showBracket ? [{ value: "bracket" as const, label: "Cuadro", icon: GitFork }] : []),
        ]}
      />

      <div>
        {tab === "tabla" &&
          (drawState.leagueDone ? (
            <div className="cp-layout" data-side="">
              <EuropeanStandingsTable
                table={displayTable}
                userTeamId={save.myTeamId}
                save={save}
                competition={competition}
              />
              <aside className="cp-side">
                <ScorersCard
                  icon={Target}
                  title="Máximos goleadores"
                  rows={scorers.filter((row) => row.goals > 0)}
                  myTeamId={save.myTeamId}
                  emptyText="Aún no hay goles registrados."
                />
                <ScorersCard
                  icon={Footprints}
                  title="Máximos asistentes"
                  metric="assists"
                  rows={scorers
                    .filter((row) => row.assists > 0)
                    .sort((a, b) => b.assists - a.assists || b.goals - a.goals)}
                  myTeamId={save.myTeamId}
                  emptyText="Aún no hay asistencias registradas."
                />
              </aside>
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
                  <div className="cp-stack">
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
                      <CompetitionSteps
                        label="Fases"
                        value={activePhase?.key ?? null}
                        onChange={(key) => {
                          setPhaseTab(key as PhaseTab);
                          setSelectedRound(null);
                        }}
                        steps={phaseBuckets.map((bucket) => ({
                          id: bucket.key,
                          label: bucket.label,
                          done: bucket.fxs.every((fixture) => fixture.result),
                          detail: `${bucket.fxs.filter((fixture) => fixture.result).length}/${bucket.fxs.length} jugados`,
                          mine: bucket.fxs.some(
                            (fixture) =>
                              fixture.homeId === save.myTeamId || fixture.awayId === save.myTeamId,
                          ),
                        }))}
                      />
                    )}

                    {activePhase &&
                      (() => {
                        if (activePhase.key === "liga") {
                          // Jornada selector
                          return (
                            <div className="cp-stack">
                              {roundNames.length > 0 && (
                                <CompetitionSteps
                                  label="Jornadas"
                                  compact
                                  value={activeRound}
                                  onChange={setSelectedRound}
                                  steps={jornadas.map(([name, info]) => ({
                                    id: name,
                                    label: name,
                                    detail: europeanPageFixtureDate(
                                      competition,
                                      info.matchday,
                                      seasonStartYear,
                                    ),
                                    done: info.fixtures.every((fixture) => fixture.result),
                                  }))}
                                />
                              )}
                              {activeRound &&
                                (() => {
                                  const info = jornadas.find(([r]) => r === activeRound);
                                  if (!info) return null;
                                  const [, { matchday, fixtures: fxs }] = info;
                                  const played = fxs.filter((f) => f.result).length;
                                  return (
                                    <MatchPanel
                                      title={activeRound}
                                      detail={europeanPageFixtureDate(
                                        competition,
                                        matchday,
                                        seasonStartYear,
                                      )}
                                      aside={`${played}/${fxs.length} jugados`}
                                    >
                                      {[...fxs]
                                        .sort((a, b) => {
                                          const mine = (f: Fixture) =>
                                            f.homeId === save.myTeamId || f.awayId === save.myTeamId
                                              ? 1
                                              : 0;
                                          return mine(b) - mine(a);
                                        })
                                        .map((f) => (
                                          <FixtureRow
                                            key={f.id}
                                            fixture={f}
                                            myTeamId={save.myTeamId}
                                            onOpen={setSelectedFixture}
                                          />
                                        ))}
                                    </MatchPanel>
                                  );
                                })()}
                              {leagueFixtures.length === 0 && (
                                <CompetitionEmpty>
                                  Los partidos aparecerán aquí tras el sorteo de la fase de liga.
                                </CompetitionEmpty>
                              )}
                            </div>
                          );
                        }

                        return (
                          <KnockoutTieList
                            title={activePhase.label}
                            fixtures={activePhase.fxs}
                            myTeamId={save.myTeamId}
                            onOpenFixture={setSelectedFixture}
                          />
                        );
                      })()}
                  </div>
                );
              })())}

        {tab === "bracket" && (
          <EuropeanKnockoutBracket
            competitionName={config.shortName}
            bracket={bracketSlots}
            fixtures={bracketFixtures}
            myTeamId={save.myTeamId}
            onOpenFixture={setSelectedFixture}
          />
        )}
      </div>

      <MatchStatsModal fixture={selectedFixture} onClose={() => setSelectedFixture(null)} />
    </CompetitionPage>
  );
}
