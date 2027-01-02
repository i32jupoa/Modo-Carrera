/**
 * Pantalla continental: Copa Libertadores, Copa Sudamericana y AFC
 * Champions League Elite.
 *
 * Organización, la misma que en la Champions:
 * - Grupos: solo la clasificación de cada grupo.
 * - Partidos: por fases (grupos, octavos, cuartos…); dentro de los grupos,
 *   por jornada.
 * - Cuadro: el camino a la final (con cruces provisionales antes de que
 *   existan).
 * - Goleadores: goles y asistencias desde los eventos guardados.
 *
 * Al pulsar un partido jugado se abre el mismo detalle que en Champions
 * (`MatchStatsModal`: goleadores, asistencias, tarjetas, alineaciones y
 * valoraciones cuando la simulación los guardó). Al pulsar uno por jugar
 * se abre la previa (`ContinentalMatchPreview`).
 */
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ChevronDown, Footprints, GitFork, ListOrdered, Play, Swords, Target } from "lucide-react";
import {
  loadSave,
  saveSave,
  initializeSouthAmericanCompetitions,
  initializeAfcCompetition,
  grantSouthAmericanParticipation,
  grantAfcParticipation,
} from "@/lib/store";
import type { Fixture, Standing } from "@/lib/season";
import { CompetitionLogo } from "@/components/CompetitionLogo";
import { MatchStatsModal } from "@/components/MatchStatsModal";
import { ContinentalMatchPreview, FormChips } from "@/components/ContinentalMatchPreview";
import {
  ChampionBanner,
  ClubCrest,
  clubName,
  CompetitionEmpty,
  CompetitionHeader,
  CompetitionPage,
  CompetitionSteps,
  CompetitionTabs,
  MatchGroup,
  MatchPanel,
  NextMatch,
  ScorersCard,
  SectionTitle,
  type CompetitionTab,
} from "@/components/competition/CompetitionUi";
import { CompetitionBracket } from "@/components/competition/CompetitionBracket";
import { FixtureRow, shortDate } from "@/components/competition/FixtureRow";
import { KnockoutTieList } from "@/components/competition/KnockoutTieList";
import { bracketTie, summarizeTie, type BracketRound, type BracketTie } from "@/lib/knockoutTie";
import { competitionSkin } from "@/lib/competitionSkin";
import { computeGroupTables } from "@/lib/southAmerica";
import { computeAfcGroupTables } from "@/lib/afc";
import {
  CONTINENTAL_FORMAT,
  CONTINENTAL_NAMES,
  KNOCKOUT_ROUNDS,
  continentalPhaseLabel,
  continentalScorers,
  defaultMatchday,
  formatContinentalDate,
  groupMatchdays,
  knockoutTies,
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

type TabKey = "grupos" | "partidos" | "cuadro" | "goleadores";
type Phase = "grupos" | KnockoutKey;

const TABS: CompetitionTab<TabKey>[] = [
  { value: "grupos", label: "Grupos", icon: ListOrdered },
  { value: "partidos", label: "Partidos", icon: Swords },
  { value: "cuadro", label: "Cuadro", icon: GitFork },
  { value: "goleadores", label: "Goleadores", icon: Target },
];

const EYEBROWS: Record<ContinentalKey, string> = {
  libertadores: "Máxima competición sudamericana",
  sudamericana: "Competición sudamericana",
  afc: "Máxima competición asiática",
};

export function SouthAmericanPage({ comp }: { comp: ContinentalKey }) {
  const navigate = useNavigate();
  const [save, setSave] = useState<any>(null);
  const [tab, setTab] = useState<TabKey | null>(null);
  const [phaseSel, setPhaseSel] = useState<Phase | null>(null);
  const [matchday, setMatchday] = useState<number | null>(null);
  const [onlyMine, setOnlyMine] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const currentDate = usePlayersStore((s: any) => s.currentDate);

  useEffect(() => {
    setTab(null);
    setPhaseSel(null);
    setMatchday(null);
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

  const effectiveTab: TabKey = tab ?? (state.phase === "groups" ? "grupos" : "cuadro");
  const playedCount = fixtures.filter((f) => f.result).length;
  const goalsCount = fixtures.reduce(
    (sum, f) => sum + (f.result ? f.result.homeGoals + f.result.awayGoals : 0),
    0,
  );
  const iAmIn = state.participants?.includes(save.myTeamId);

  // Partidos por fases, como en la Champions: los grupos y cada eliminatoria.
  const groupFixtures = matchdays.flatMap((bucket) => bucket.fixtures);
  const phases: { key: Phase; label: string; fixtures: Fixture[] }[] = [
    { key: "grupos" as Phase, label: "Fase de grupos", fixtures: groupFixtures },
    ...KNOCKOUT_ROUNDS.map((round) => ({
      key: round.key as Phase,
      label: round.short,
      fixtures: ties[round.key]
        .flatMap((tie) => tie.legs)
        .filter((fixture) => knockoutRevealed || fixture.result),
    })),
  ].filter((phase) => phase.fixtures.length > 0);
  // Se abre por donde va la competición.
  const activePhase =
    phases.find((phase) => phase.key === phaseSel) ??
    phases.find((phase) => phase.fixtures.some((fixture) => !fixture.result)) ??
    phases[phases.length - 1];
  const activeMatchday = matchday ?? defaultMatchday(fixtures);
  const isMine = (fixture: Fixture) =>
    fixture.homeId === save.myTeamId || fixture.awayId === save.myTeamId;
  const visibleFixtures = (
    activePhase?.key === "grupos"
      ? (matchdays.find((bucket) => bucket.matchday === activeMatchday)?.fixtures ?? [])
      : (activePhase?.fixtures ?? [])
  ).filter((fixture) => !onlyMine || isMine(fixture));
  const groupLetters = [
    ...new Set(visibleFixtures.map((fixture) => parseGroupRound(fixture.round)?.group ?? "")),
  ];

  // Situación del usuario: su grupo o, si ya cayó, dónde.
  const myGroupIndex = tables.findIndex((rows) => rows.some((r) => r.teamId === save.myTeamId));
  const myGroupRow = myGroupIndex >= 0 ? tables[myGroupIndex] : null;
  const myPosition = myGroupRow ? myGroupRow.findIndex((r) => r.teamId === save.myTeamId) + 1 : 0;

  const onlyMineToggle = iAmIn ? (
    <label className="flex cursor-pointer items-center gap-1.5 font-semibold">
      <input
        type="checkbox"
        checked={onlyMine}
        onChange={(event) => setOnlyMine(event.target.checked)}
        className="h-3.5 w-3.5 accent-primary"
      />
      Solo mi equipo
    </label>
  ) : null;

  return (
    <CompetitionPage skin={competitionSkin(comp)}>
      {/* Cabecera con la identidad de la competición */}
      <CompetitionHeader
        emblem={<CompetitionLogo competition={comp} className="h-full w-full" />}
        eyebrow={EYEBROWS[comp]}
        title={CONTINENTAL_NAMES[comp]}
        status={groupsRevealed ? continentalPhaseLabel(state.phase) : "Sorteo de grupos pendiente"}
        meta={save.season ? `Temporada ${save.season}` : undefined}
        stats={[
          { label: "Clubes", value: state.participants?.length ?? 0 },
          {
            label: "Partidos",
            value: (
              <>
                {playedCount}
                {groupsRevealed && <small>/{fixtures.length}</small>}
              </>
            ),
          },
          { label: "Goles", value: goalsCount, tone: "accent" },
          {
            label: "Por partido",
            value: playedCount
              ? (goalsCount / playedCount).toLocaleString("es-ES", { maximumFractionDigits: 2 })
              : "—",
            hint: "Media de goles por partido",
          },
        ]}
        club={
          iAmIn
            ? {
                teamId: save.myTeamId,
                label: "Tu equipo",
                value:
                  state.champion === save.myTeamId
                    ? "¡Campeón!"
                    : groupsRevealed && myPosition > 0
                      ? `${myPosition}.º del grupo ${String.fromCharCode(65 + myGroupIndex)}`
                      : "Clasificado",
                detail: groupsRevealed ? undefined : "Pendiente del sorteo",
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

      <p className="cp-note cp-lead">{CONTINENTAL_FORMAT[comp]}</p>

      {myNext && myNextVisible && (
        <NextMatch
          homeId={myNext.homeId}
          awayId={myNext.awayId}
          round={myNext.round}
          date={formatContinentalDate(myNext.date)}
        >
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setSelectedId(myNext.id)}
              className="ct-btn ct-btn--ghost ct-btn--sm"
            >
              Ver previa
            </button>
            <button
              type="button"
              onClick={playMyMatch}
              disabled={!myNextDue}
              title={
                myNextDue
                  ? "Minuto a minuto, como la liga o Europa."
                  : `Avanza el calendario hasta el ${formatContinentalDate(myNext.date)} para jugarlo.`
              }
              className="ct-btn ct-btn--primary ct-btn--sm"
            >
              <Play className="h-4 w-4" /> Jugar en vivo
            </button>
          </div>
        </NextMatch>
      )}

      {state.champion && (
        <ChampionBanner
          teamId={state.champion}
          title={`Campeón de la ${CONTINENTAL_NAMES[comp]}`}
        />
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
          <CompetitionTabs
            label="Secciones de la competición"
            tabs={TABS}
            value={effectiveTab}
            onChange={setTab}
          />

          {effectiveTab === "grupos" && (
            <section className="cp-stack">
              <div className="grid items-start gap-5 lg:grid-cols-2">
                {tables.map((rows, gi) => (
                  <GroupTable
                    key={gi}
                    comp={comp}
                    groupIndex={gi}
                    rows={rows}
                    fixtures={fixtures}
                    myTeamId={save.myTeamId}
                  />
                ))}
              </div>
              <p className="cp-legend">
                <span>
                  <i aria-hidden="true" className="cp-key" data-zone="direct" /> Pasan a octavos
                </span>
                {comp === "afc" && (
                  <span>
                    <i aria-hidden="true" className="cp-key" data-zone="playoff" /> Pasan los
                    mejores terceros
                  </span>
                )}
              </p>
            </section>
          )}

          {effectiveTab === "partidos" && (
            <section className="cp-stack">
              {phases.length > 1 && (
                <CompetitionSteps
                  label="Fases"
                  value={activePhase?.key ?? null}
                  onChange={(key) => setPhaseSel(key as Phase)}
                  steps={phases.map((phase) => {
                    const played = phase.fixtures.filter((fixture) => fixture.result).length;
                    return {
                      id: phase.key,
                      label: phase.label,
                      detail: `${played}/${phase.fixtures.length} jugados`,
                      done: played === phase.fixtures.length,
                      mine: phase.fixtures.some(isMine),
                    };
                  })}
                />
              )}
              {activePhase?.key === "grupos" && (
                <CompetitionSteps
                  label="Jornadas"
                  compact
                  value={String(activeMatchday)}
                  onChange={(id) => setMatchday(Number(id))}
                  steps={matchdays.map((bucket) => ({
                    id: String(bucket.matchday),
                    label: `Jornada ${bucket.matchday}`,
                    detail: shortDate(bucket.date ?? undefined),
                    done: bucket.played === bucket.fixtures.length,
                  }))}
                />
              )}

              {visibleFixtures.length === 0 ? (
                <CompetitionEmpty>
                  {onlyMine
                    ? "Tu equipo no juega en esta ronda."
                    : "Todavía no hay partidos en esta ronda."}{" "}
                  {onlyMine && (
                    <button type="button" className="ct-link" onClick={() => setOnlyMine(false)}>
                      Ver todos
                    </button>
                  )}
                </CompetitionEmpty>
              ) : activePhase?.key === "grupos" ? (
                <MatchPanel
                  title={`Jornada ${activeMatchday}`}
                  detail="Fase de grupos"
                  aside={
                    <>
                      {onlyMineToggle}
                      <span>
                        {visibleFixtures.filter((fixture) => fixture.result).length}/
                        {visibleFixtures.length} jugados
                      </span>
                    </>
                  }
                >
                  {groupLetters.map((letter) => {
                    const list = visibleFixtures.filter(
                      (fixture) => (parseGroupRound(fixture.round)?.group ?? "") === letter,
                    );
                    return (
                      <MatchGroup
                        key={letter}
                        title={`Grupo ${letter}`}
                        mine={letter === String.fromCharCode(65 + myGroupIndex)}
                      >
                        {list.map((fixture) => (
                          <FixtureRow
                            key={fixture.id}
                            fixture={fixture}
                            myTeamId={save.myTeamId}
                            showScorers
                            openPending
                            onOpen={(f) => setSelectedId(f.id)}
                          />
                        ))}
                      </MatchGroup>
                    );
                  })}
                </MatchPanel>
              ) : (
                <KnockoutTieList
                  title={KNOCKOUT_ROUNDS.find((round) => round.key === activePhase?.key)?.label}
                  fixtures={visibleFixtures}
                  aside={iAmIn ? onlyMineToggle : undefined}
                  myTeamId={save.myTeamId}
                  openPending
                  onOpenFixture={(fixture) => setSelectedId(fixture.id)}
                />
              )}
              <p className="cp-note">
                Pulsa un partido jugado para ver goleadores, tarjetas, alineaciones y valoraciones;
                uno por jugar abre su previa. Fecha actual: {formatContinentalDate(currentDate)}.
              </p>
            </section>
          )}

          {effectiveTab === "cuadro" && (
            <Bracket
              comp={comp}
              ties={ties}
              tables={tables}
              myTeamId={save.myTeamId}
              onOpen={setSelectedId}
              knockoutRevealed={knockoutRevealed}
              knockoutDrawDate={knockoutReveal.ceremony?.date}
              knockoutQualified={knockoutReveal.ceremony?.participants ?? []}
            />
          )}

          {effectiveTab === "goleadores" && (
            <section className="cp-stack">
              <SectionTitle title="Goleadores y asistentes" />
              {scorers.length === 0 ? (
                <CompetitionEmpty>
                  Aún no hay goles registrados en la {CONTINENTAL_NAMES[comp]} esta temporada.
                </CompetitionEmpty>
              ) : (
                <div className="grid items-start gap-5 lg:grid-cols-2">
                  <ScorersCard
                    icon={Target}
                    title="Goleadores"
                    rows={scorers.filter((r) => r.goals > 0)}
                    limit={15}
                    myTeamId={save.myTeamId}
                  />
                  <ScorersCard
                    icon={Footprints}
                    title="Asistencias"
                    metric="assists"
                    rows={[...scorers]
                      .filter((r) => r.assists > 0)
                      .sort((a, b) => b.assists - a.assists || b.goals - a.goals)}
                    limit={15}
                    myTeamId={save.myTeamId}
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
    </CompetitionPage>
  );
}

/* ------------------------------------------------------------------ */
/* Grupo: solo su clasificación (los partidos van en «Partidos»)       */
/* ------------------------------------------------------------------ */

function GroupTable({
  comp,
  groupIndex,
  rows,
  fixtures,
  myTeamId,
}: {
  comp: ContinentalKey;
  groupIndex: number;
  rows: Standing[];
  fixtures: Fixture[];
  myTeamId?: string;
}) {
  const letter = String.fromCharCode(65 + groupIndex);
  const hasMine = rows.some((r) => r.teamId === myTeamId);

  return (
    <article className="cp-table cp-group" data-mine={hasMine || undefined}>
      <header className="cp-table__head">
        <div className="flex items-center gap-2.5">
          <h2>Grupo {letter}</h2>
          {hasMine && <span className="cp-mine-chip">Tu grupo</span>}
        </div>
      </header>

      <div className="overflow-x-auto">
        <table className="min-w-[20rem]">
          <thead>
            <tr>
              <th className="w-11 pl-4 text-left">#</th>
              <th className="px-1 text-left">Equipo</th>
              <th className="w-9">PJ</th>
              <th className="hidden w-8 sm:table-cell">V</th>
              <th className="hidden w-8 sm:table-cell">E</th>
              <th className="hidden w-8 sm:table-cell">D</th>
              <th className="w-10">DG</th>
              <th className="w-11">PTS</th>
              <th className="hidden pr-4 text-right xl:table-cell">Forma</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => (
              <tr
                key={row.teamId}
                data-team={row.teamId}
                data-mine={row.teamId === myTeamId || undefined}
                data-zone={i < 2 ? "direct" : comp === "afc" && i === 2 ? "playoff" : undefined}
              >
                <td className="py-2 pl-4 pr-1">
                  <span className="cp-table__pos">{i + 1}</span>
                </td>
                <td className="max-w-[12rem] px-1">
                  <span className="flex items-center gap-2">
                    <ClubCrest id={row.teamId} size={28} />
                    <span className="cp-table__team truncate font-semibold">
                      {clubName(row.teamId)}
                    </span>
                  </span>
                </td>
                <td className="text-center text-muted-foreground">{row.played}</td>
                <td className="hidden text-center sm:table-cell">{row.won}</td>
                <td className="hidden text-center sm:table-cell">{row.drawn}</td>
                <td className="hidden text-center sm:table-cell">{row.lost}</td>
                <td className="text-center">{row.gd > 0 ? `+${row.gd}` : row.gd}</td>
                <td className="cp-table__pts text-center">{row.points}</td>
                <td className="hidden pr-4 text-right xl:table-cell">
                  <FormChips form={teamForm(fixtures, row.teamId)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </article>
  );
}

/* ------------------------------------------------------------------ */
/* Eliminatorias: cuadro                                               */
/* ------------------------------------------------------------------ */

const ROUND_SIZE: Record<KnockoutKey, number> = { r16: 8, qf: 4, sf: 2, final: 1 };
const PREVIOUS_ROUND: Record<KnockoutKey, string> = {
  r16: "Clasificado",
  qf: "Octavos",
  sf: "Cuartos",
  final: "Semifinal",
};

function Bracket({
  comp,
  ties,
  tables,
  myTeamId,
  onOpen,
  knockoutRevealed = true,
  knockoutDrawDate,
  knockoutQualified = [],
}: {
  comp: ContinentalKey;
  ties: Record<KnockoutKey, KnockoutTie[]>;
  tables: Standing[][];
  myTeamId?: string;
  onOpen: (fixtureId: string) => void;
  /** false hasta el sorteo de octavos: sin cruces ni nombres provisionales. */
  knockoutRevealed?: boolean;
  knockoutDrawDate?: string;
  knockoutQualified?: string[];
}) {
  const visible = (key: KnockoutKey) =>
    ties[key].length > 0 &&
    (knockoutRevealed || ties[key].some((tie) => tie.legs.some((leg) => leg.result)));
  const anyTie = KNOCKOUT_ROUNDS.some((round) => visible(round.key));

  // Plazas de octavos antes de generarse los cruces, según la fórmula real de
  // LIB/SUD: 1º de grupo contra 2º del grupo siguiente. Con el sorteo ya
  // celebrado se rellenan con la clasificación actual.
  const provisionalR16: BracketTie[] | null =
    comp === "afc" || tables.length < 8
      ? null
      : tables.map((rows, i) => ({
          id: `provisional-${i + 1}`,
          legs: [],
          teamA: knockoutRevealed ? rows[0]?.teamId : undefined,
          teamB: knockoutRevealed ? tables[(i + 1) % 8][1]?.teamId : undefined,
          labelA: `1º Grupo ${String.fromCharCode(65 + i)}`,
          labelB: `2º Grupo ${String.fromCharCode(65 + ((i + 1) % 8))}`,
        }));

  const rounds: BracketRound[] = KNOCKOUT_ROUNDS.map((round) => ({
    id: round.key,
    label: round.label,
    subtitle: round.key === "final" ? "Por el título" : `${ROUND_SIZE[round.key] * 2} equipos`,
    size: ROUND_SIZE[round.key],
    ties: visible(round.key)
      ? ties[round.key].map((tie) => bracketTie(summarizeTie(tie.legs)))
      : round.key === "r16" && provisionalR16
        ? provisionalR16
        : Array.from({ length: ROUND_SIZE[round.key] }, (_, i) => ({
            id: `${round.key}-plaza-${i + 1}`,
            legs: [],
            labelA: `${PREVIOUS_ROUND[round.key]} ${i * 2 + 1}`,
            labelB: `${PREVIOUS_ROUND[round.key]} ${i * 2 + 2}`,
          })),
  }));

  return (
    <section className="cp-stack">
      {!knockoutRevealed && knockoutQualified.length > 0 && (
        <PreDrawPanel
          title={`Clasificados para octavos · ${CONTINENTAL_NAMES[comp]}`}
          date={knockoutDrawDate}
          participants={knockoutQualified}
          myTeamId={myTeamId}
        />
      )}
      <CompetitionBracket
        rounds={rounds}
        badge={comp === "afc" ? "Octavos a ida y vuelta" : "Ida y vuelta · Final única"}
        subtitle={
          anyTie
            ? "Pulsa una eliminatoria para ver sus partidos"
            : !knockoutRevealed
              ? "Los cruces de octavos se conocerán en su sorteo."
              : provisionalR16
                ? "Cruces provisionales según la clasificación actual de los grupos."
                : "Las llaves se generan al terminar la fase de grupos."
        }
        openPending
        myTeamId={myTeamId}
        onOpenFixture={(fixture) => onOpen(fixture.id)}
      />
    </section>
  );
}
