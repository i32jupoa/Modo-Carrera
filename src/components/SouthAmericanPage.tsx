/**
 * Pantalla continental: Copa Libertadores, Copa Sudamericana y AFC
 * Champions League Elite.
 *
 * Organización (antes era una lista infinita de partidos):
 * - Pestaña Grupos: tabla de cada grupo junto a sus partidos, agrupados
 *   por jornada en secciones colapsables.
 * - Pestaña Partidos: selector de jornada/ronda y tarjetas en rejilla
 *   (2 columnas en escritorio, 1 en móvil).
 * - Pestaña Eliminatorias: cuadro por rondas con llaves ida/vuelta,
 *   global y clasificado (con cruces provisionales antes de que existan).
 * - Pestaña Goleadores: goles y asistencias desde los eventos guardados.
 *
 * Al pulsar un partido jugado se abre el mismo detalle que en Champions
 * (`MatchStatsModal`: goleadores, asistencias, tarjetas, alineaciones y
 * valoraciones cuando la simulación los guardó). Al pulsar uno por jugar
 * se abre la previa (`ContinentalMatchPreview`).
 */
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ChevronDown, Eye, Play, Trophy } from "lucide-react";
import {
  loadSave,
  saveSave,
  initializeSouthAmericanCompetitions,
  initializeAfcCompetition,
  grantSouthAmericanParticipation,
  grantAfcParticipation,
} from "@/lib/store";
import { teamById, LEAGUES } from "@/data/teams";
import type { Fixture, Standing } from "@/lib/season";
import { TeamLogo } from "@/components/TeamLogo";
import { CompetitionLogo } from "@/components/CompetitionLogo";
import { MatchStatsModal } from "@/components/MatchStatsModal";
import { ContinentalMatchPreview, FormChips } from "@/components/ContinentalMatchPreview";
import { PlayerFace } from "@/components/PlayerFace";
import { computeGroupTables } from "@/lib/southAmerica";
import { computeAfcGroupTables } from "@/lib/afc";
import {
  CONTINENTAL_ACCENTS,
  CONTINENTAL_FORMAT,
  CONTINENTAL_NAMES,
  KNOCKOUT_ROUNDS,
  continentalPhaseLabel,
  continentalScorers,
  defaultMatchday,
  fixturesOfGroup,
  formatContinentalDate,
  groupMatchdays,
  knockoutTies,
  matchScorers,
  parseGroupRound,
  teamForm,
  type ContinentalKey,
  type KnockoutKey,
  type KnockoutTie,
} from "@/lib/continentalView";
import { usePlayersStore } from "@/store/playersStore";
import { getCeremonyReveal, type DrawCeremonyKey } from "@/lib/drawCeremonies";
import { getSeasonStartYear } from "@/lib/season/calendarFactory";
import { PreDrawPanel } from "@/components/PreDrawPanel";

export type { ContinentalKey };

function teamName(id: string): string {
  try {
    return teamById(id).name;
  } catch {
    return id;
  }
}
function leagueNameOf(id: string): string {
  try {
    const t = teamById(id);
    return LEAGUES[String(t.league)]?.name ?? String(t.league);
  } catch {
    return "";
  }
}

type TabKey = "grupos" | "partidos" | "eliminatorias" | "goleadores";
type RoundSelection = { kind: "md"; matchday: number } | { kind: "ko"; key: KnockoutKey };

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "grupos", label: "Grupos" },
  { key: "partidos", label: "Partidos" },
  { key: "eliminatorias", label: "Eliminatorias" },
  { key: "goleadores", label: "Goleadores" },
];

export function SouthAmericanPage({ comp }: { comp: ContinentalKey }) {
  const navigate = useNavigate();
  const [save, setSave] = useState<any>(null);
  const [tab, setTab] = useState<TabKey | null>(null);
  const [roundSel, setRoundSel] = useState<RoundSelection | null>(null);
  const [onlyMine, setOnlyMine] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const currentDate = usePlayersStore((s: any) => s.currentDate);

  useEffect(() => {
    setTab(null);
    setRoundSel(null);
    setOnlyMine(false);
    setSelectedId(null);
    const s = loadSave();
    if (s) {
      if (!s[comp]) {
        if (comp === "afc") initializeAfcCompetition(s);
        else initializeSouthAmericanCompetitions(s);
      }
      // Participación al entrar, idempotente por ledger (auditoría
      // 23-12-2026): antes la página creaba y persistía el estado sin
      // conceder, y al avanzar solo se concedía si el estado faltaba,
      // así que entrar antes de avanzar perdía el premio. Se concede y
      // se persiste también con estado presente (save heredado).
      if (comp === "afc") grantAfcParticipation(s);
      else grantSouthAmericanParticipation(s);
      saveSave(s);
      setSave({ ...s });
    } else {
      setSave(null);
    }
  }, [comp]);

  const state = save?.[comp];
  const fixtures: Fixture[] =
    save?.[
      comp === "libertadores"
        ? "libertadoresFixtures"
        : comp === "sudamericana"
          ? "sudamericanaFixtures"
          : "afcFixtures"
    ] ?? [];
  const tables: Standing[][] = useMemo(
    () =>
      state
        ? comp === "afc"
          ? computeAfcGroupTables(state, fixtures)
          : computeGroupTables(state, fixtures)
        : [],
    [state, fixtures],
  );
  const matchdays = useMemo(() => groupMatchdays(fixtures), [fixtures]);
  const ties = useMemo(() => knockoutTies(fixtures), [fixtures]);
  // Límite amplio: la lista de asistencias se reordena desde aquí y un
  // asistente puro no debe quedar fuera por no estar entre los goleadores.
  const scorers = useMemo(() => continentalScorers(fixtures, 200), [fixtures]);
  const myNext = fixtures.find(
    (f) => !f.result && (f.homeId === save?.myTeamId || f.awayId === save?.myTeamId),
  );

  // Anti-spoiler: grupos y cruces nacen calculados al crear la competición,
  // pero no se enseñan hasta su sorteo (fecha + registro de ceremonia).
  // Antes: clasificados/bombos y fecha. Lo jugado siempre se ve.
  const seasonStartYear = getSeasonStartYear(save?.season);
  const groupReveal = save
    ? getCeremonyReveal(
        save,
        `${comp}-groups` as DrawCeremonyKey,
        seasonStartYear,
        currentDate,
        fixtures.some((f) => f.result && parseGroupRound(f.round)),
      )
    : { ceremony: null, revealed: false };
  const knockoutReveal = save
    ? getCeremonyReveal(
        save,
        `${comp}-knockout` as DrawCeremonyKey,
        seasonStartYear,
        currentDate,
        fixtures.some((f) => f.result && /octavos|cuartos|semifinal|final/i.test(f.round ?? "")),
      )
    : { ceremony: null, revealed: false };
  const groupsRevealed = groupReveal.revealed;
  const knockoutRevealed = knockoutReveal.revealed;
  const myNextVisible = Boolean(
    myNext &&
    groupsRevealed &&
    (parseGroupRound(myNext.round) || knockoutRevealed || myNext.result),
  );
  // Bombos por fuerza: cada grupo recibe un equipo de cada bombo, así que el
  // bombo i es la columna i de los grupos (sin revelar qué grupo toca).
  const groupPots: string[][] = Array.isArray(state?.groups)
    ? [0, 1, 2, 3]
        .map((potIndex) =>
          (state.groups as string[][]).map((group) => group[potIndex]).filter(Boolean),
        )
        .filter((pot) => pot.length > 0)
    : [];
  const selected = fixtures.find((f) => f.id === selectedId) ?? null;
  const selectedGroup = selected ? parseGroupRound(selected.round) : null;
  const selectedGroupTable = selectedGroup
    ? {
        letter: selectedGroup.group,
        rows: tables[selectedGroup.group.charCodeAt(0) - 65] ?? [],
      }
    : null;

  // Fase L: continental en vivo. Al llegar la fecha, el partido se juega
  // minuto a minuto en /match (mismo motor que liga/Europa) y el commit
  // progresa llaves, premios y goleadores. Antes de la fecha no se puede
  // adelantar: hay que avanzar el calendario hasta ese día.
  const myNextDue = Boolean(myNext?.date && currentDate && myNext.date <= currentDate);
  const playMyMatch = () => {
    if (!myNext || !myNextDue) return;
    navigate({
      to: "/match",
      state: { matchType: "UCL", fixtureId: myNext.id } as never,
    });
  };

  if (!save) {
    return (
      <div className="p-6 text-muted-foreground">
        Crea o carga una partida para ver la {CONTINENTAL_NAMES[comp]}.
      </div>
    );
  }
  if (!state) {
    return (
      <div className="p-6 text-muted-foreground">
        La {CONTINENTAL_NAMES[comp]} aún no ha comenzado esta temporada.
      </div>
    );
  }

  const accent = CONTINENTAL_ACCENTS[comp];
  const effectiveTab: TabKey = tab ?? (state.phase === "groups" ? "grupos" : "eliminatorias");
  const effectiveRound: RoundSelection = roundSel ?? {
    kind: "md",
    matchday: defaultMatchday(fixtures),
  };
  const playedCount = fixtures.filter((f) => f.result).length;
  const goalsCount = fixtures.reduce(
    (sum, f) => sum + (f.result ? f.result.homeGoals + f.result.awayGoals : 0),
    0,
  );
  const iAmIn = state.participants?.includes(save.myTeamId);

  const roundFixtures: Fixture[] =
    effectiveRound.kind === "md"
      ? (matchdays.find((b) => b.matchday === effectiveRound.matchday)?.fixtures ?? [])
      : ties[effectiveRound.key]
          .flatMap((t) => t.legs)
          .filter((fixture) => knockoutRevealed || fixture.result);
  const visibleRoundFixtures = onlyMine
    ? roundFixtures.filter((f) => f.homeId === save.myTeamId || f.awayId === save.myTeamId)
    : roundFixtures;

  return (
    <div
      className="mx-auto max-w-6xl space-y-5 p-4 md:p-6"
      style={{ "--comp-accent": accent } as CSSProperties}
    >
      {/* Cabecera con la identidad de la competición */}
      <header
        className="relative overflow-hidden rounded-2xl border p-4 md:p-5"
        style={{
          borderColor: `color-mix(in srgb, ${accent} 45%, transparent)`,
          background: `linear-gradient(120deg, color-mix(in srgb, ${accent} 16%, transparent), transparent 55%)`,
        }}
      >
        <div className="flex flex-wrap items-center gap-4">
          <CompetitionLogo competition={comp} className="h-16 w-16 md:h-20 md:w-20" />
          <div className="min-w-0 flex-1">
            <h1 className="text-2xl font-black leading-tight md:text-3xl">
              {CONTINENTAL_NAMES[comp]}
            </h1>
            <p className="mt-0.5 text-sm text-muted-foreground">{CONTINENTAL_FORMAT[comp]}</p>
            <div className="mt-2 flex flex-wrap gap-1.5 text-[0.65rem] font-bold uppercase tracking-wide">
              <span
                className="rounded-full border px-2 py-0.5"
                style={{
                  borderColor: `color-mix(in srgb, ${accent} 60%, transparent)`,
                  color: accent,
                }}
              >
                {continentalPhaseLabel(state.phase)}
              </span>
              {groupsRevealed ? (
                <>
                  <span className="rounded-full border border-border px-2 py-0.5 text-muted-foreground">
                    {playedCount}/{fixtures.length} partidos
                  </span>
                  <span className="rounded-full border border-border px-2 py-0.5 text-muted-foreground">
                    {goalsCount} goles
                  </span>
                </>
              ) : (
                <span className="rounded-full border border-border px-2 py-0.5 text-muted-foreground">
                  {state.participants?.length ?? 0} clasificados · sorteo de grupos pendiente
                </span>
              )}
              {!iAmIn && (
                <span className="rounded-full border border-border px-2 py-0.5 text-muted-foreground">
                  Tu club no participa esta temporada
                </span>
              )}
            </div>
          </div>
          {myNext && myNextVisible && (
            <div className="flex w-full flex-col gap-2 sm:w-auto">
              <button
                type="button"
                onClick={() => setSelectedId(myNext.id)}
                className="rounded-lg border border-border/70 bg-card/60 px-3 py-2 text-left text-xs transition hover:bg-card"
              >
                <span className="font-bold uppercase tracking-wide" style={{ color: accent }}>
                  Tu próximo partido
                </span>
                <span className="mt-0.5 flex items-center gap-1.5 font-semibold">
                  <TeamLogo
                    teamName={teamName(myNext.homeId)}
                    leagueName={leagueNameOf(myNext.homeId)}
                    size={18}
                  />
                  {teamName(myNext.homeId)} vs {teamName(myNext.awayId)}
                  <TeamLogo
                    teamName={teamName(myNext.awayId)}
                    leagueName={leagueNameOf(myNext.awayId)}
                    size={18}
                  />
                </span>
                <span className="text-muted-foreground">
                  {myNext.round} · {formatContinentalDate(myNext.date)}
                </span>
              </button>
              <button
                type="button"
                onClick={playMyMatch}
                disabled={!myNextDue}
                className="flex items-center justify-center gap-2 rounded-lg px-4 py-2 text-sm font-black text-black transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                style={{ background: accent }}
              >
                <Play className="h-4 w-4" /> Jugar en vivo
              </button>
              <p className="text-center text-[0.65rem] leading-snug text-muted-foreground">
                {myNextDue
                  ? "Minuto a minuto, como la liga o Europa."
                  : `Se juega en vivo el ${formatContinentalDate(myNext.date)}: avanza el calendario hasta esa fecha.`}
              </p>
            </div>
          )}
        </div>
      </header>

      {state.champion && (
        <div
          className="flex items-center gap-3 rounded-xl border p-4"
          style={{
            borderColor: accent,
            background: `color-mix(in srgb, ${accent} 12%, transparent)`,
          }}
        >
          <Trophy className="h-6 w-6 shrink-0" style={{ color: accent }} />
          <TeamLogo
            teamName={teamName(state.champion)}
            leagueName={leagueNameOf(state.champion)}
            size={40}
          />
          <span className="font-bold">
            {teamName(state.champion)} — campeón de la {CONTINENTAL_NAMES[comp]}
          </span>
        </div>
      )}

      {!groupsRevealed ? (
        <PreDrawPanel
          title={`Clasificados · ${CONTINENTAL_NAMES[comp]}`}
          date={groupReveal.ceremony?.date}
          participants={state.participants ?? []}
          myTeamId={save.myTeamId}
          pots={groupPots.length > 0 ? groupPots : undefined}
          note="Bombos por media: cada grupo recibirá un equipo de cada bombo. Los grupos se conocerán en el sorteo."
        />
      ) : (
        <>
          {/* Pestañas */}
          <nav
            aria-label="Secciones de la competición"
            className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0"
          >
            <div className="flex min-w-max gap-1 rounded-xl border border-border/70 bg-card/50 p-1">
              {TABS.map((t) => {
                const active = effectiveTab === t.key;
                return (
                  <button
                    key={t.key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setTab(t.key)}
                    className={`rounded-lg px-3.5 py-1.5 text-sm font-bold transition ${
                      active
                        ? "text-black"
                        : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                    }`}
                    style={active ? { background: accent } : undefined}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </nav>

          {effectiveTab === "grupos" && (
            <section className="grid items-start gap-4 lg:grid-cols-2">
              {tables.map((rows, gi) => (
                <GroupCard
                  key={gi}
                  comp={comp}
                  groupIndex={gi}
                  rows={rows}
                  fixtures={fixtures}
                  myTeamId={save.myTeamId}
                  defaultOpenMatchday={defaultMatchday(fixtures)}
                  onOpen={setSelectedId}
                />
              ))}
            </section>
          )}

          {effectiveTab === "partidos" && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center gap-1.5">
                {matchdays.map((b) => {
                  const active =
                    effectiveRound.kind === "md" && effectiveRound.matchday === b.matchday;
                  const hasMine = b.fixtures.some(
                    (f) => f.homeId === save.myTeamId || f.awayId === save.myTeamId,
                  );
                  return (
                    <button
                      key={b.matchday}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setRoundSel({ kind: "md", matchday: b.matchday })}
                      className={`relative rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                        active
                          ? "border-transparent text-black"
                          : "border-border/70 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                      }`}
                      style={active ? { background: accent } : undefined}
                    >
                      Jornada {b.matchday}
                      <span className="ml-1.5 font-medium opacity-75">
                        {b.played}/{b.fixtures.length}
                      </span>
                      {hasMine && (
                        <span
                          className="absolute -right-1 -top-1 h-2 w-2 rounded-full"
                          style={{ background: accent }}
                          title="Juega tu equipo"
                        />
                      )}
                    </button>
                  );
                })}
                {KNOCKOUT_ROUNDS.filter(
                  (r) =>
                    ties[r.key].length > 0 &&
                    (knockoutRevealed ||
                      ties[r.key].some((tie) => tie.legs.some((leg) => leg.result))),
                ).map((r) => {
                  const active = effectiveRound.kind === "ko" && effectiveRound.key === r.key;
                  return (
                    <button
                      key={r.key}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setRoundSel({ kind: "ko", key: r.key })}
                      className={`rounded-lg border px-3 py-1.5 text-xs font-bold transition ${
                        active
                          ? "border-transparent text-black"
                          : "border-border/70 text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                      }`}
                      style={active ? { background: accent } : undefined}
                    >
                      {r.short}
                    </button>
                  );
                })}
                {iAmIn && (
                  <label className="ml-auto flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={onlyMine}
                      onChange={(e) => setOnlyMine(e.target.checked)}
                      className="h-3.5 w-3.5 accent-current"
                    />
                    Solo mi equipo
                  </label>
                )}
              </div>

              <h2 className="text-lg font-black">
                {effectiveRound.kind === "md"
                  ? `Partidos · Jornada ${effectiveRound.matchday}`
                  : `Partidos · ${KNOCKOUT_ROUNDS.find((r) => r.key === effectiveRound.key)?.label}`}
                {effectiveRound.kind === "md" && (
                  <span className="ml-2 text-sm font-medium text-muted-foreground">
                    {formatContinentalDate(
                      matchdays.find((b) => b.matchday === effectiveRound.matchday)?.date ??
                        undefined,
                    )}
                  </span>
                )}
              </h2>

              {visibleRoundFixtures.length === 0 ? (
                <p className="rounded-xl border border-border/70 bg-card/50 p-6 text-center text-sm text-muted-foreground">
                  {onlyMine
                    ? "Tu equipo no juega en esta jornada."
                    : "Todavía no hay partidos en esta ronda."}
                </p>
              ) : (
                <div className="grid gap-3 md:grid-cols-2">
                  {visibleRoundFixtures.map((f) => (
                    <MatchCard
                      key={f.id}
                      fixture={f}
                      myTeamId={save.myTeamId}
                      onOpen={() => setSelectedId(f.id)}
                    />
                  ))}
                </div>
              )}
              <p className="text-xs text-muted-foreground">
                Pulsa un partido jugado para ver goleadores, tarjetas, alineaciones y valoraciones;
                uno por jugar abre su previa. Fecha actual: {formatContinentalDate(currentDate)}.
              </p>
            </section>
          )}

          {effectiveTab === "eliminatorias" && (
            <Bracket
              comp={comp}
              ties={ties}
              tables={tables}
              champion={state.champion}
              myTeamId={save.myTeamId}
              onOpen={setSelectedId}
              knockoutRevealed={knockoutRevealed}
              knockoutDrawDate={knockoutReveal.ceremony?.date}
              knockoutQualified={knockoutReveal.ceremony?.participants ?? []}
            />
          )}

          {effectiveTab === "goleadores" && (
            <section className="space-y-4">
              <h2 className="text-lg font-black">Goleadores y asistentes</h2>
              {scorers.length === 0 ? (
                <p className="rounded-xl border border-border/70 bg-card/50 p-6 text-center text-sm text-muted-foreground">
                  Aún no hay goles registrados en la {CONTINENTAL_NAMES[comp]} esta temporada.
                </p>
              ) : (
                <div className="grid items-start gap-4 lg:grid-cols-2">
                  <ScorerList
                    title="Goleadores"
                    rows={scorers.filter((r) => r.goals > 0)}
                    metric="goals"
                    accent={accent}
                  />
                  <ScorerList
                    title="Asistencias"
                    rows={[...scorers]
                      .filter((r) => r.assists > 0)
                      .sort((a, b) => b.assists - a.assists || b.goals - a.goals)}
                    metric="assists"
                    accent={accent}
                  />
                </div>
              )}
            </section>
          )}
        </>
      )}

      {/* Detalle: jugado = detalle Champions; por jugar = previa */}
      {selected?.result ? (
        <MatchStatsModal fixture={selected} onClose={() => setSelectedId(null)} />
      ) : (
        <ContinentalMatchPreview
          fixture={selected}
          comp={comp}
          fixtures={fixtures}
          groupTable={selectedGroupTable}
          myTeamId={save.myTeamId}
          onPlay={
            selected && myNext && selected.id === myNext.id && myNextDue ? playMyMatch : undefined
          }
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Tarjeta de partido                                                  */
/* ------------------------------------------------------------------ */

function MatchCard({
  fixture,
  myTeamId,
  onOpen,
  compact = false,
}: {
  fixture: Fixture;
  myTeamId?: string;
  onOpen: () => void;
  compact?: boolean;
}) {
  const result = fixture.result;
  const penalties = (result as { penalties?: { homeGoals: number; awayGoals: number } } | undefined)
    ?.penalties;
  const mine = fixture.homeId === myTeamId || fixture.awayId === myTeamId;
  const homeWon = !!result && result.homeGoals > result.awayGoals;
  const awayWon = !!result && result.awayGoals > result.homeGoals;
  const scorers = result ? matchScorers(fixture) : { home: [], away: [] };

  const side = (teamId: string, won: boolean, align: "left" | "right") => (
    <span
      className={`flex min-w-0 items-center gap-2 ${align === "right" ? "flex-row-reverse text-right" : ""}`}
    >
      <TeamLogo
        teamName={teamName(teamId)}
        leagueName={leagueNameOf(teamId)}
        size={compact ? 22 : 28}
      />
      <span
        className={`truncate ${compact ? "text-xs" : "text-sm"} ${
          won ? "font-black" : result ? "font-medium text-muted-foreground" : "font-semibold"
        } ${teamId === myTeamId ? "text-primary" : ""}`}
      >
        {teamName(teamId)}
      </span>
    </span>
  );

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${teamName(fixture.homeId)} contra ${teamName(fixture.awayId)}${result ? `, ${result.homeGoals} a ${result.awayGoals}. Ver detalle` : ". Ver previa"}`}
      className={`group w-full rounded-xl border bg-card/60 text-left transition hover:bg-card ${
        compact ? "p-2.5" : "p-3.5"
      } ${mine ? "border-primary/60" : "border-border/70"}`}
      style={mine ? { boxShadow: "inset 3px 0 0 var(--comp-accent)" } : undefined}
    >
      <span className="mb-2 flex items-center gap-2 text-[0.65rem] font-bold uppercase tracking-wide text-muted-foreground">
        <span style={{ color: "var(--comp-accent)" }}>{fixture.round}</span>
        <span className="font-medium normal-case tracking-normal">
          {formatContinentalDate(fixture.date)}
        </span>
        <span className="ml-auto flex items-center gap-1 font-semibold normal-case tracking-normal opacity-0 transition group-hover:opacity-100">
          <Eye className="h-3.5 w-3.5" /> {result ? "Detalle" : "Previa"}
        </span>
      </span>
      <span className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
        {side(fixture.homeId, homeWon, "right")}
        <span
          className={`shrink-0 rounded-lg px-2.5 py-1 text-center font-black tabular-nums ${
            compact ? "text-sm" : "text-lg"
          }`}
          style={{
            background: result
              ? "color-mix(in srgb, var(--comp-accent) 18%, transparent)"
              : "color-mix(in srgb, var(--comp-accent) 8%, transparent)",
          }}
        >
          {result ? `${result.homeGoals} – ${result.awayGoals}` : "vs"}
        </span>
        {side(fixture.awayId, awayWon, "left")}
      </span>
      {penalties && (
        <span className="mt-1 block text-center text-[0.65rem] font-bold text-muted-foreground">
          Penaltis: {penalties.homeGoals}–{penalties.awayGoals}
        </span>
      )}
      {!compact && result && (scorers.home.length > 0 || scorers.away.length > 0) && (
        <span className="mt-2 grid grid-cols-2 gap-2 border-t border-border/50 pt-2 text-[0.68rem] leading-relaxed text-muted-foreground">
          <span className="text-right">{scorers.home.join(" · ") || "—"}</span>
          <span>{scorers.away.join(" · ") || "—"}</span>
        </span>
      )}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Grupo: tabla + partidos por jornada colapsables                     */
/* ------------------------------------------------------------------ */

function GroupCard({
  comp,
  groupIndex,
  rows,
  fixtures,
  myTeamId,
  defaultOpenMatchday,
  onOpen,
}: {
  comp: ContinentalKey;
  groupIndex: number;
  rows: Standing[];
  fixtures: Fixture[];
  myTeamId?: string;
  defaultOpenMatchday: number;
  onOpen: (fixtureId: string) => void;
}) {
  const letter = String.fromCharCode(65 + groupIndex);
  const buckets = useMemo(() => fixturesOfGroup(fixtures, groupIndex), [fixtures, groupIndex]);
  const [openMd, setOpenMd] = useState<number | null>(defaultOpenMatchday);
  const hasMine = rows.some((r) => r.teamId === myTeamId);

  return (
    <article
      className={`overflow-hidden rounded-2xl border bg-card/60 ${hasMine ? "border-primary/50" : "border-border/70"}`}
    >
      <header
        className="flex items-center gap-2 border-b border-border/60 px-4 py-2.5"
        style={{ background: "color-mix(in srgb, var(--comp-accent) 10%, transparent)" }}
      >
        <h2 className="font-black">Grupo {letter}</h2>
        {hasMine && (
          <span
            className="rounded-full px-2 py-0.5 text-[0.6rem] font-black uppercase tracking-wide text-black"
            style={{ background: "var(--comp-accent)" }}
          >
            Tu grupo
          </span>
        )}
        <span className="ml-auto text-[0.65rem] font-semibold text-muted-foreground">
          {comp === "afc" ? "Pasan 2 + mejores terceros" : "Pasan los 2 primeros"}
        </span>
      </header>

      <div className="overflow-x-auto px-2 py-1">
        <table className="w-full min-w-[340px] text-sm">
          <thead>
            <tr className="text-left text-[0.62rem] uppercase tracking-wide text-muted-foreground">
              <th className="py-1.5 pl-2 pr-1">#</th>
              <th>Equipo</th>
              <th className="text-center">PJ</th>
              <th className="hidden text-center sm:table-cell">G</th>
              <th className="hidden text-center sm:table-cell">E</th>
              <th className="hidden text-center sm:table-cell">P</th>
              <th className="hidden text-center md:table-cell">GF</th>
              <th className="hidden text-center md:table-cell">GC</th>
              <th className="text-center">DG</th>
              <th className="text-center">Pts</th>
              <th className="hidden pr-2 text-right lg:table-cell">Forma</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const qualified = i < 2;
              const maybeThird = comp === "afc" && i === 2;
              return (
                <tr
                  key={row.teamId}
                  className={`border-t border-border/40 ${row.teamId === myTeamId ? "font-bold" : ""}`}
                  style={{
                    boxShadow: qualified
                      ? "inset 3px 0 0 var(--comp-accent)"
                      : maybeThird
                        ? "inset 3px 0 0 oklch(0.75 0.15 75)"
                        : undefined,
                    background:
                      row.teamId === myTeamId
                        ? "color-mix(in srgb, var(--comp-accent) 10%, transparent)"
                        : undefined,
                  }}
                >
                  <td className="py-1.5 pl-2 pr-1 text-muted-foreground">{i + 1}</td>
                  <td className="max-w-[170px]">
                    <span className="flex items-center gap-2">
                      <TeamLogo
                        teamName={teamName(row.teamId)}
                        leagueName={leagueNameOf(row.teamId)}
                        size={22}
                      />
                      <span className="truncate">{teamName(row.teamId)}</span>
                    </span>
                  </td>
                  <td className="text-center">{row.played}</td>
                  <td className="hidden text-center sm:table-cell">{row.won}</td>
                  <td className="hidden text-center sm:table-cell">{row.drawn}</td>
                  <td className="hidden text-center sm:table-cell">{row.lost}</td>
                  <td className="hidden text-center md:table-cell">{row.gf}</td>
                  <td className="hidden text-center md:table-cell">{row.ga}</td>
                  <td className="text-center">{row.gd > 0 ? `+${row.gd}` : row.gd}</td>
                  <td className="text-center font-black">{row.points}</td>
                  <td className="hidden pr-2 text-right lg:table-cell">
                    <FormChips form={teamForm(fixtures, row.teamId)} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="border-t border-border/60">
        {buckets.map((b) => {
          const open = openMd === b.matchday;
          return (
            <div key={b.matchday} className="border-b border-border/40 last:border-b-0">
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setOpenMd(open ? null : b.matchday)}
                className="flex w-full items-center gap-2 px-4 py-2 text-left text-xs font-bold transition hover:bg-muted/40"
              >
                Jornada {b.matchday}
                <span className="font-medium text-muted-foreground">
                  {formatContinentalDate(b.date ?? undefined)} · {b.played}/{b.fixtures.length}{" "}
                  jugados
                </span>
                <ChevronDown
                  className={`ml-auto h-4 w-4 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
                />
              </button>
              {open && (
                <div className="grid gap-2 px-3 pb-3">
                  {b.fixtures.map((f) => (
                    <MatchCard
                      key={f.id}
                      fixture={f}
                      myTeamId={myTeamId}
                      compact
                      onOpen={() => onOpen(f.id)}
                    />
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </article>
  );
}

/* ------------------------------------------------------------------ */
/* Eliminatorias: cuadro de llaves                                     */
/* ------------------------------------------------------------------ */

function Bracket({
  comp,
  ties,
  tables,
  champion,
  myTeamId,
  onOpen,
  knockoutRevealed = true,
  knockoutDrawDate,
  knockoutQualified = [],
}: {
  comp: ContinentalKey;
  ties: Record<KnockoutKey, KnockoutTie[]>;
  tables: Standing[][];
  champion: string | null;
  myTeamId?: string;
  onOpen: (fixtureId: string) => void;
  /** false hasta el sorteo de octavos: sin cruces ni nombres provisionales. */
  knockoutRevealed?: boolean;
  knockoutDrawDate?: string;
  knockoutQualified?: string[];
}) {
  const anyTie = KNOCKOUT_ROUNDS.some(
    (r) =>
      ties[r.key].length > 0 &&
      (knockoutRevealed || ties[r.key].some((tie) => tie.legs.some((leg) => leg.result))),
  );
  // Cruces provisionales de octavos según la clasificación actual
  // (fórmula real de LIB/SUD: 1º de grupo contra 2º del grupo siguiente).
  const provisionalR16 = useMemo(() => {
    if (comp === "afc" || tables.length < 8) return null;
    return tables.map((rows, i) => ({
      homeSlot: `1º Grupo ${String.fromCharCode(65 + i)}`,
      homeTeam: rows[0]?.teamId,
      awaySlot: `2º Grupo ${String.fromCharCode(65 + ((i + 1) % 8))}`,
      awayTeam: rows.length ? tables[(i + 1) % 8][1]?.teamId : undefined,
    }));
  }, [comp, tables]);

  const placeholderCount: Record<KnockoutKey, number> = { r16: 8, qf: 4, sf: 2, final: 1 };
  const previousLabel: Record<KnockoutKey, string> = {
    r16: "Clasificado",
    qf: "Ganador octavos",
    sf: "Ganador cuartos",
    final: "Ganador semifinal",
  };

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline gap-2">
        <h2 className="text-lg font-black">Eliminatorias</h2>
        {!anyTie && (
          <span className="text-xs text-muted-foreground">
            {!knockoutRevealed
              ? "Los cruces de octavos se conocerán en su sorteo."
              : provisionalR16
                ? "Cruces provisionales según la clasificación actual de los grupos."
                : "Las llaves se generan al terminar la fase de grupos."}
          </span>
        )}
      </div>
      {!knockoutRevealed && knockoutQualified.length > 0 && (
        <PreDrawPanel
          title={`Clasificados para octavos · ${CONTINENTAL_NAMES[comp]}`}
          date={knockoutDrawDate}
          participants={knockoutQualified}
          myTeamId={myTeamId}
        />
      )}
      <div className="-mx-4 overflow-x-auto px-4 pb-2 md:mx-0 md:px-0">
        <div className="grid min-w-[880px] grid-cols-4 items-start gap-3">
          {KNOCKOUT_ROUNDS.map((round) => (
            <div key={round.key} className="space-y-2.5">
              <h3
                className="rounded-lg px-2 py-1.5 text-center text-xs font-black uppercase tracking-widest"
                style={{
                  color: "var(--comp-accent)",
                  background: "color-mix(in srgb, var(--comp-accent) 12%, transparent)",
                }}
              >
                {round.label}
              </h3>
              {ties[round.key].length > 0 &&
              (knockoutRevealed ||
                ties[round.key].some((tie) => tie.legs.some((leg) => leg.result)))
                ? ties[round.key].map((tie) => (
                    <TieCard key={tie.id} tie={tie} myTeamId={myTeamId} onOpen={onOpen} />
                  ))
                : round.key === "r16" && provisionalR16
                  ? provisionalR16.map((p, i) => (
                      <div
                        key={i}
                        className="rounded-xl border border-dashed border-border/70 bg-card/40 p-3 text-sm"
                      >
                        <ProvisionalSide
                          slot={p.homeSlot}
                          teamId={knockoutRevealed ? p.homeTeam : undefined}
                          myTeamId={myTeamId}
                        />
                        <div className="my-1.5 text-center text-[0.6rem] font-black uppercase tracking-widest text-muted-foreground">
                          vs
                        </div>
                        <ProvisionalSide
                          slot={p.awaySlot}
                          teamId={knockoutRevealed ? p.awayTeam : undefined}
                          myTeamId={myTeamId}
                        />
                      </div>
                    ))
                  : Array.from({ length: placeholderCount[round.key] }, (_, i) => (
                      <div
                        key={i}
                        className="rounded-xl border border-dashed border-border/60 bg-card/30 p-3 text-center text-xs text-muted-foreground"
                      >
                        {round.key === "final" && champion ? (
                          <span className="flex flex-col items-center gap-1.5 font-bold text-foreground">
                            <Trophy className="h-5 w-5" style={{ color: "var(--comp-accent)" }} />
                            <TeamLogo
                              teamName={teamName(champion)}
                              leagueName={leagueNameOf(champion)}
                              size={36}
                            />
                            {teamName(champion)}
                          </span>
                        ) : (
                          <>
                            {previousLabel[round.key]} {i * 2 + 1}
                            <span className="my-1 block text-[0.6rem] font-black uppercase tracking-widest">
                              vs
                            </span>
                            {previousLabel[round.key]} {i * 2 + 2}
                          </>
                        )}
                      </div>
                    ))}
            </div>
          ))}
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        Pulsa la ida o la vuelta de una llave para ver su detalle o su previa.
      </p>
    </section>
  );
}

function ProvisionalSide({
  slot,
  teamId,
  myTeamId,
}: {
  slot: string;
  teamId?: string;
  myTeamId?: string;
}) {
  return (
    <div className="flex items-center gap-2">
      {teamId && (
        <TeamLogo teamName={teamName(teamId)} leagueName={leagueNameOf(teamId)} size={22} />
      )}
      <span
        className={`min-w-0 truncate ${teamId === myTeamId ? "font-black text-primary" : "font-semibold"}`}
      >
        {teamId ? teamName(teamId) : slot}
      </span>
      <span className="ml-auto shrink-0 text-[0.6rem] font-bold uppercase tracking-wide text-muted-foreground">
        {slot}
      </span>
    </div>
  );
}

function TieCard({
  tie,
  myTeamId,
  onOpen,
}: {
  tie: KnockoutTie;
  myTeamId?: string;
  onOpen: (fixtureId: string) => void;
}) {
  const mine = tie.teamA === myTeamId || tie.teamB === myTeamId;
  const side = (teamId: string, aggregate: number) => {
    const isWinner = tie.winnerId === teamId;
    return (
      <div className={`flex items-center gap-2 ${tie.complete && !isWinner ? "opacity-55" : ""}`}>
        <TeamLogo teamName={teamName(teamId)} leagueName={leagueNameOf(teamId)} size={24} />
        <span
          className={`min-w-0 flex-1 truncate text-sm ${
            isWinner ? "font-black" : "font-semibold"
          } ${teamId === myTeamId ? "text-primary" : ""}`}
        >
          {teamName(teamId)}
        </span>
        {tie.legs.length > 1 && (
          <span
            className="rounded px-1.5 py-0.5 text-xs font-black tabular-nums"
            style={{ background: "color-mix(in srgb, var(--comp-accent) 16%, transparent)" }}
            title="Global"
          >
            {aggregate}
          </span>
        )}
      </div>
    );
  };

  return (
    <article
      className={`rounded-xl border bg-card/60 p-3 ${mine ? "border-primary/60" : "border-border/70"}`}
      style={mine ? { boxShadow: "inset 3px 0 0 var(--comp-accent)" } : undefined}
    >
      <div className="space-y-1.5">
        {side(tie.teamA, tie.aggregateA)}
        {side(tie.teamB, tie.aggregateB)}
      </div>
      {tie.winnerId && (
        <p
          className="mt-2 text-[0.65rem] font-black uppercase tracking-wide"
          style={{ color: "var(--comp-accent)" }}
        >
          {tie.roundKey === "final" ? "Campeón" : "Clasifica"}: {teamName(tie.winnerId)}
          {tie.penalties ? ` · Pen. ${tie.penalties.homeGoals}–${tie.penalties.awayGoals}` : ""}
        </p>
      )}
      <div className="mt-2.5 space-y-1.5 border-t border-border/50 pt-2.5">
        {tie.legs.map((leg) => (
          <button
            key={leg.id}
            type="button"
            onClick={() => onOpen(leg.id)}
            aria-label={`${leg.round}: ${teamName(leg.homeId)} contra ${teamName(leg.awayId)}${leg.result ? `, ${leg.result.homeGoals} a ${leg.result.awayGoals}. Ver detalle` : ". Ver previa"}`}
            className="flex w-full items-center gap-1.5 rounded-lg px-1.5 py-1 text-left text-xs transition hover:bg-muted/50"
          >
            <span className="w-12 shrink-0 font-bold uppercase tracking-wide text-muted-foreground">
              {leg.round?.includes("Ida")
                ? "Ida"
                : leg.round?.includes("Vuelta")
                  ? "Vuelta"
                  : "Partido"}
            </span>
            <span className="min-w-0 flex-1 truncate text-right font-medium">
              {teamName(leg.homeId)}
            </span>
            <span className="shrink-0 font-black tabular-nums">
              {leg.result ? `${leg.result.homeGoals}–${leg.result.awayGoals}` : "vs"}
            </span>
            <span className="min-w-0 flex-1 truncate font-medium">{teamName(leg.awayId)}</span>
          </button>
        ))}
        <p className="px-1.5 text-[0.62rem] text-muted-foreground">
          {tie.legs.map((leg) => formatContinentalDate(leg.date)).join(" · ")}
        </p>
      </div>
    </article>
  );
}

/* ------------------------------------------------------------------ */
/* Goleadores / asistencias                                            */
/* ------------------------------------------------------------------ */

function ScorerList({
  title,
  rows,
  metric,
  accent,
}: {
  title: string;
  rows: ReturnType<typeof continentalScorers>;
  metric: "goals" | "assists";
  accent: string;
}) {
  return (
    <article className="overflow-hidden rounded-2xl border border-border/70 bg-card/60">
      <h3
        className="border-b border-border/60 px-4 py-2.5 font-black"
        style={{ background: "color-mix(in srgb, var(--comp-accent) 10%, transparent)" }}
      >
        {title}
      </h3>
      {rows.length === 0 ? (
        <p className="p-4 text-sm text-muted-foreground">Sin datos todavía.</p>
      ) : (
        <ol>
          {rows.slice(0, 15).map((row, i) => (
            <li
              key={row.playerId}
              className="flex items-center gap-2.5 border-b border-border/40 px-4 py-2 last:border-b-0"
            >
              <span className="w-5 shrink-0 text-center text-xs font-black text-muted-foreground">
                {i + 1}
              </span>
              <PlayerFace name={row.playerName} size={32} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold">{row.playerName}</span>
                <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                  <TeamLogo
                    teamName={teamName(row.teamId)}
                    leagueName={leagueNameOf(row.teamId)}
                    size={14}
                  />
                  <span className="truncate">{teamName(row.teamId)}</span>
                </span>
              </span>
              <span className="text-right">
                <span className="block text-lg font-black tabular-nums" style={{ color: accent }}>
                  {row[metric]}
                </span>
                <span className="block text-[0.6rem] uppercase tracking-wide text-muted-foreground">
                  {metric === "goals" ? `${row.assists} asist.` : `${row.goals} goles`}
                </span>
              </span>
            </li>
          ))}
        </ol>
      )}
    </article>
  );
}
