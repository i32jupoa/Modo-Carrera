/**
 * Pantalla de supercopas, Concacaf Champions Cup e Intercontinental.
 * Partidos clicables con el mismo detalle que
 * Champions (`MatchStatsModal`); el partido del usuario se juega en vivo
 * en /match al llegar su fecha.
 *
 * Intercontinental: cuadro completo con todas las rondas del formato
 * (también las futuras, con sus plazas «Ganador de…»), filtrable por
 * ronda con pestañas como en Champions/Copa.
 * Supercopas: filtro por país con el mismo desplegable con bandera que la
 * Copa nacional (`CompetitionPicker`), «Todas» por defecto.
 */
import { Fragment, useEffect, useMemo, useState, type CSSProperties } from "react";
import { useNavigate } from "@tanstack/react-router";
import { GitFork, Globe, LayoutGrid, Play, Swords, Trophy } from "lucide-react";
import { initializeFaseLCompetitions, loadSave, saveSave } from "@/lib/store";
import type { Fixture } from "@/lib/season";
import { CountryFlag } from "@/components/CountryFlag";
import { MatchStatsModal } from "@/components/MatchStatsModal";
import {
  ChampionBanner,
  ClubCrest,
  clubName,
  CompetitionEmpty,
  CompetitionHeader,
  CompetitionPage,
  CompetitionPicker,
  CompetitionSteps,
  CompetitionTabs,
  MatchPanel,
  MatchRow,
  NextMatch,
} from "@/components/competition/CompetitionUi";
import { CompetitionBracket } from "@/components/competition/CompetitionBracket";
import { FixtureRow, shortDate } from "@/components/competition/FixtureRow";
import { KnockoutTieList } from "@/components/competition/KnockoutTieList";
import { bracketTie, groupTies, isBracketShape, summarizeTie } from "@/lib/knockoutTie";
import { competitionSkin, type CompetitionSkinKey } from "@/lib/competitionSkin";
import { usePlayersStore } from "@/store/playersStore";
import {
  faseLBracketRounds,
  normalizeFaseLNames,
  SUPERCUPS,
  supercupCountry,
  type FaseLBracketRound,
  type FaseLBracketTie,
  type FaseLKind,
} from "@/lib/faseL";
import { getCeremonyReveal, type DrawCeremonyKey } from "@/lib/drawCeremonies";
import { getSeasonStartYear } from "@/lib/season/calendarFactory";
import { PreDrawPanel } from "@/components/PreDrawPanel";

function formatDate(iso?: string): string {
  if (!iso) return "";
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("es-ES", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

const KIND_TITLES: Record<
  string,
  { title: string; eyebrow: string; description: string; skin: CompetitionSkinKey }
> = {
  supercup: {
    title: "Supercopas",
    eyebrow: "Campeones de cada país",
    skin: "supercup",
    description:
      "Formato real de cada país adaptado al calendario agosto-mayo: final four en España y Arabia Saudí, Turquía a cuatro solo en la primera temporada y partido único en el resto.",
  },
  concacaf: {
    title: "Concacaf Champions Cup",
    eyebrow: "Norteamérica y el Caribe",
    skin: "concacaf",
    description:
      "16 clubes de MLS y Liga MX: octavos, cuartos y semifinales a doble partido y final única. Clasificación por la cascada MLS (MLS Cup, Shield, conferencias, tabla general) y campeones/acumulada de Liga MX.",
  },
  clubworld: {
    title: "Intercontinental",
    eyebrow: "Campeones de confederación",
    skin: "clubworld",
    description:
      "Seis campeones de confederación con cuadro escalonado real: play-off African-Asian-Pacific, Derby of the Americas, Challenger Cup y final contra el campeón de Europa.",
  },
  qualifying: {
    title: "Rondas clasificatorias",
    eyebrow: "Competiciones europeas",
    skin: "ucl",
    description:
      "Rondas clasificatorias de Champions, Europa y Conference a doble partido en agosto, dentro de cada competición europea.",
  },
};

/**
 * Llave de una ronda futura cuyo fixture aún no existe: enseña las plazas
 * ya conocidas del cuadro fijo y «Ganador de…» en las que faltan. No es
 * clicable porque todavía no hay partido que detallar.
 */
function PlaceholderTieLine({
  tie,
  roundLabel,
  date,
  myTeamId,
}: {
  tie: FaseLBracketTie;
  roundLabel: string;
  date?: string;
  myTeamId: string;
}) {
  return (
    <div data-placeholder-tie="">
      <MatchRow
        homeId={tie.homeId}
        awayId={tie.awayId}
        homeLabel={tie.homeLabel}
        awayLabel={tie.awayLabel}
        myTeamId={myTeamId}
        label={tie.roundLabel === roundLabel ? undefined : tie.roundLabel}
        date={shortDate(date)}
        goals={null}
      />
    </div>
  );
}

/** Índice de llave dentro de su ronda según el id del fixture (…-second-2). */
function tieIndexOf(fixture: Fixture): number | null {
  const match = /-(\d+)(?:-l\d+)?$/.exec(fixture.id);
  return match ? Number(match[1]) - 1 : null;
}

/** Títulos cortos para las columnas del cuadro de la Intercontinental. */
const SHORT_ROUNDS: Record<string, string> = {
  aap: "Play-off",
  second: "Segunda ronda",
  challenger: "Challenger Cup",
};

/** "Semifinal 1" en las plazas por decidir. */
const PLACE_NAMES: Record<string, string> = { r16: "Octavos", qf: "Cuartos", sf: "Semifinal" };
const KNOCKOUT_SIZE: Record<string, number> = { r16: 8, qf: 4, sf: 2, final: 1 };

type BracketView = Pick<
  Parameters<typeof CompetitionBracket>[0],
  "rounds" | "layout" | "subtitle" | "badge"
>;

/**
 * Cuadro de una competición, o null si no tiene (supercopas a partido único).
 * Las rondas sin partidos generados salen con sus plazas por decidir.
 */
function bracketOf(comp: any, fixtures: Fixture[], seasonStartYear: number): BracketView | null {
  const all = faseLBracketRounds(comp, seasonStartYear);
  if (comp.kind === "clubworld") {
    const rounds = all.filter((round) => round.ties.length > 0);
    if (rounds.length === 0) return null;
    const ladder = rounds.some((round) => round.stage === "aap");
    return {
      layout: ladder ? "ladder" : "mirror",
      subtitle: ladder
        ? "Cada campeón entra en su ronda; el de Europa espera en la final"
        : "Del primer cruce al título",
      badge: "Partido único",
      rounds: rounds.map((round) => ({
        id: round.stage,
        label: SHORT_ROUNDS[round.stage] ?? round.label,
        subtitle: round.stage === "final" ? "Por el título" : undefined,
        size: round.ties.length,
        ties: round.ties.map((tie, index) => {
          const fixture = fixtures.find(
            (candidate) =>
              candidate.faseLStage === round.stage && (tieIndexOf(candidate) ?? 0) === index,
          );
          return fixture
            ? bracketTie(summarizeTie([fixture]))
            : {
                id: `${round.stage}-${index + 1}`,
                legs: [],
                teamA: tie.homeId,
                teamB: tie.awayId,
                labelA: tie.homeLabel,
                labelB: tie.awayLabel,
              };
        }),
      })),
    };
  }
  const rounds = all.filter((round) => KNOCKOUT_SIZE[round.stage]);
  const shaped =
    isBracketShape(rounds.map((round) => KNOCKOUT_SIZE[round.stage])) &&
    (comp.participants ?? []).length === KNOCKOUT_SIZE[rounds[0].stage] * 2;
  if (!shaped) return null;
  return {
    subtitle: "Pulsa un cruce para ver sus partidos",
    badge: rounds[0].legs === 2 ? "Ida y vuelta · Final única" : "Partido único",
    rounds: rounds.map((round, r) => {
      const size = KNOCKOUT_SIZE[round.stage];
      const list = fixtures.filter((fixture) => fixture.faseLStage === round.stage);
      const previous = r > 0 ? PLACE_NAMES[rounds[r - 1].stage] : null;
      return {
        id: round.stage,
        label: round.label,
        subtitle: round.stage === "final" ? "Por el título" : `${size * 2} equipos`,
        size,
        ties: list.length
          ? groupTies(list).map(bracketTie)
          : Array.from({ length: size }, (_, i) => ({
              id: `${round.stage}-plaza-${i + 1}`,
              legs: [],
              labelA: previous ? `${previous} ${i * 2 + 1}` : undefined,
              labelB: previous ? `${previous} ${i * 2 + 2}` : undefined,
            })),
      };
    }),
  };
}

/** Partidos de la Concacaf, ronda a ronda. */
function ConcacafMatches({
  comp,
  fixtures,
  seasonStartYear,
  myTeamId,
  onSelect,
}: {
  comp: any;
  fixtures: Fixture[];
  seasonStartYear: number;
  myTeamId: string;
  onSelect: (id: string) => void;
}) {
  const [selectedRound, setSelectedRound] = useState<string | null>(null);
  const rounds = faseLBracketRounds(comp, seasonStartYear)
    .map((round) => ({
      ...round,
      fixtures: fixtures.filter((fixture) => fixture.faseLStage === round.stage),
    }))
    .filter((round) => round.fixtures.length > 0);
  const active =
    rounds.find((round) => round.stage === selectedRound) ??
    rounds.find((round) => round.fixtures.some((fixture) => !fixture.result)) ??
    rounds[rounds.length - 1];
  if (!active) return <CompetitionEmpty>Todavía no hay partidos generados.</CompetitionEmpty>;
  return (
    <>
      {rounds.length > 1 && (
        <CompetitionSteps
          label="Rondas"
          value={active.stage}
          onChange={setSelectedRound}
          steps={rounds.map((round) => {
            const played = round.fixtures.filter((fixture) => fixture.result).length;
            return {
              id: round.stage,
              label: round.label,
              detail: `${played}/${round.fixtures.length} jugados`,
              done: played === round.fixtures.length,
              mine: round.fixtures.some(
                (fixture) => fixture.homeId === myTeamId || fixture.awayId === myTeamId,
              ),
            };
          })}
        />
      )}
      <KnockoutTieList
        title={active.label}
        fixtures={active.fixtures}
        myTeamId={myTeamId}
        openPending
        fullRoundName
        onOpenFixture={(fixture) => onSelect(fixture.id)}
      />
    </>
  );
}

/**
 * Partidos de la Intercontinental: todas las rondas seguidas (o solo la
 * elegida), incluidas las que aún no tienen fixture.
 */
function ClubWorldMatches({
  comp,
  fixtures,
  seasonStartYear,
  myTeamId,
  onSelect,
}: {
  comp: any;
  fixtures: Fixture[];
  seasonStartYear: number;
  myTeamId: string;
  onSelect: (id: string) => void;
}) {
  const [selectedRound, setSelectedRound] = useState<string>("all");
  const rounds = useMemo<FaseLBracketRound[]>(() => {
    const bracket = faseLBracketRounds(comp, seasonStartYear);
    const knownStages = new Set(bracket.map((round) => round.stage));
    // Saves antiguos con rondas fuera del formato actual: se añaden al
    // final con sus fixtures, sin esconder ningún partido jugado.
    const extra = new Map<string, FaseLBracketRound>();
    for (const fixture of fixtures) {
      const stage = fixture.faseLStage ?? fixture.round ?? "extra";
      if (knownStages.has(stage) || extra.has(stage)) continue;
      extra.set(stage, {
        stage,
        label: fixture.round ?? stage,
        legs: 1,
        dates: [],
        ties: [],
      });
    }
    return [...bracket, ...extra.values()];
  }, [comp, fixtures, seasonStartYear]);

  if ((comp.participants ?? []).length === 0 || rounds.length === 0) {
    return (
      <CompetitionEmpty>
        Todavía no hay participantes ni rondas de la Intercontinental esta temporada. Cuando se
        conozcan los campeones de cada confederación aparecerá aquí el cuadro completo.
      </CompetitionEmpty>
    );
  }

  const activeRound = rounds.some((round) => round.stage === selectedRound) ? selectedRound : "all";
  const visibleRounds =
    activeRound === "all" ? rounds : rounds.filter((round) => round.stage === activeRound);

  return (
    <div className="cp-stack">
      <CompetitionSteps
        label="Rondas"
        value={activeRound}
        onChange={setSelectedRound}
        steps={[
          {
            id: "all",
            label: "Todas las rondas",
            mark: <LayoutGrid />,
            attrs: { "data-round-tab": "all" },
          },
          ...rounds.map((round, index) => {
            const roundFixtures = fixtures.filter((fixture) => fixture.faseLStage === round.stage);
            return {
              id: round.stage,
              label: round.label,
              mark: index + 1,
              done: roundFixtures.length > 0 && roundFixtures.every((fixture) => fixture.result),
              attrs: { "data-round-tab": round.stage },
            };
          }),
        ]}
      />

      {visibleRounds.map((round) => {
        const roundFixtures = fixtures
          .filter(
            (fixture) =>
              fixture.faseLStage === round.stage ||
              (!fixture.faseLStage && fixture.round === round.label),
          )
          .sort(
            (a, b) => (tieIndexOf(a) ?? 99) - (tieIndexOf(b) ?? 99) || a.id.localeCompare(b.id),
          );
        const fixtureByTie = new Map<number, Fixture>();
        roundFixtures.forEach((fixture, index) => {
          fixtureByTie.set(tieIndexOf(fixture) ?? index, fixture);
        });
        const slotCount = Math.max(round.ties.length, roundFixtures.length, 1);
        const played = roundFixtures.filter((fixture) => fixture.result).length;
        const dateLabel = round.dates.map((date) => formatDate(date)).join(" · ");
        return (
          <section key={round.stage} data-round-section={round.stage}>
            <MatchPanel
              as="h3"
              title={round.label}
              // Con partidos, la fecha ya va en cada fila.
              detail={roundFixtures.length === 0 ? dateLabel : undefined}
              aside={
                roundFixtures.length === 0
                  ? "Por definir"
                  : `${played}/${roundFixtures.length} jugados`
              }
            >
              {Array.from({ length: slotCount }, (_, index) => {
                const fixture = fixtureByTie.get(index);
                if (fixture) {
                  return (
                    <FixtureRow
                      key={fixture.id}
                      fixture={fixture}
                      myTeamId={myTeamId}
                      label={fixture.round === round.label ? undefined : fixture.round}
                      openPending
                      onOpen={(f) => onSelect(f.id)}
                    />
                  );
                }
                const tie = round.ties[index] ?? {
                  homeLabel: "Por definir",
                  awayLabel: "Por definir",
                };
                return (
                  <PlaceholderTieLine
                    key={`${round.stage}-tie-${index}`}
                    tie={tie}
                    roundLabel={round.label}
                    date={round.dates[Math.min(index, round.dates.length - 1)]}
                    myTeamId={myTeamId}
                  />
                );
              })}
            </MatchPanel>
          </section>
        );
      })}
    </div>
  );
}

export function FaseLPage({ kind }: { kind: FaseLKind }) {
  const navigate = useNavigate();
  const [save, setSave] = useState<any>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [countryFilter, setCountryFilter] = useState<string>("");
  const [tab, setTab] = useState<"partidos" | "cuadro">("partidos");
  const currentDate = usePlayersStore((s: any) => s.currentDate);

  useEffect(() => {
    const loaded = loadSave();
    if (loaded) {
      initializeFaseLCompetitions(loaded);
      normalizeFaseLNames(loaded.faseL);
      saveSave(loaded);
      setSave({ ...loaded });
    } else {
      setSave(null);
    }
  }, [kind]);

  const competitions = useMemo(() => {
    const list = Object.values(save?.faseL?.competitions ?? {}).filter(
      (comp: any) => comp.kind === kind,
    );
    if (kind === "supercup") {
      // Orden estable de las definiciones (España, Inglaterra, Italia…),
      // también en saves antiguos cuyo orden de inserción difiera.
      const order = new Map(SUPERCUPS.map((definition, index) => [definition.id, index]));
      list.sort(
        (a: any, b: any) =>
          (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99) || String(a.id).localeCompare(b.id),
      );
    }
    return list;
  }, [save, kind]);
  const fixtures: Fixture[] = save?.faseL?.fixtures ?? [];
  const selected = fixtures.find((fixture) => fixture.id === selectedId) ?? null;
  const meta = KIND_TITLES[kind];
  const seasonStartYear = save
    ? (save.faseL?.seasonStartYear ?? getSeasonStartYear(save.season))
    : 2026;

  // Países con supercopa esta temporada, en el orden de las competiciones.
  const supercupCountries = useMemo(() => {
    if (kind !== "supercup") return [];
    const countries: string[] = [];
    for (const comp of competitions) {
      const country = supercupCountry(comp as any);
      if (country && !countries.includes(country)) countries.push(country);
    }
    return countries;
  }, [competitions, kind]);
  const activeCountryFilter = supercupCountries.includes(countryFilter) ? countryFilter : "";
  const visibleCompetitions =
    kind === "supercup" && activeCountryFilter
      ? competitions.filter((comp: any) => supercupCountry(comp) === activeCountryFilter)
      : competitions;

  const Emblem = kind === "clubworld" ? Globe : Trophy;

  if (!save) {
    return (
      <div className="p-6 text-muted-foreground">
        Crea o carga una partida para ver {meta.title}.
      </div>
    );
  }
  if (competitions.length === 0) {
    return (
      <CompetitionPage skin={competitionSkin(meta.skin)}>
        <CompetitionHeader
          emblem={<Emblem aria-hidden="true" />}
          eyebrow={meta.eyebrow}
          title={meta.title}
          stats={[]}
        />
        <CompetitionEmpty>
          Esta competición se estrena en la próxima temporada de tu carrera (las partidas antiguas
          no reciben partidos retroactivos a mitad de campaña).
        </CompetitionEmpty>
      </CompetitionPage>
    );
  }

  const playLive = (fixture: Fixture) => {
    navigate({ to: "/match", state: { matchType: "UCL", fixtureId: fixture.id } as never });
  };

  const visibleIds = new Set(visibleCompetitions.map((comp: any) => comp.id));
  const visibleAll = fixtures.filter((fixture) => visibleIds.has(fixture.faseLCompetition));
  const playedAll = visibleAll.filter((fixture) => fixture.result);
  const goals = playedAll.reduce(
    (sum, fixture) => sum + (fixture.result!.homeGoals ?? 0) + (fixture.result!.awayGoals ?? 0),
    0,
  );
  const clubs = new Set(visibleCompetitions.flatMap((comp: any) => comp.participants ?? []));
  const mine: any = competitions.find((comp: any) =>
    (comp.participants ?? []).includes(save.myTeamId),
  );
  const mineLost =
    mine &&
    !mine.champion &&
    fixtures.some(
      (fixture) =>
        fixture.faseLCompetition === mine.id &&
        fixture.result &&
        fixture.round === "Final" &&
        (fixture.homeId === save.myTeamId || fixture.awayId === save.myTeamId),
    );
  const finished = visibleCompetitions.filter((comp: any) => comp.champion).length;
  const single: any = visibleCompetitions.length === 1 ? visibleCompetitions[0] : null;

  // Lo que se puede enseñar de cada competición: sus partidos y su cuadro.
  const views = visibleCompetitions.map((comp: any) => {
    const compFixtures = fixtures
      .filter((fixture) => fixture.faseLCompetition === comp.id)
      .sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.id.localeCompare(b.id));
    const myNext = compFixtures.find(
      (fixture) =>
        !fixture.result && (fixture.homeId === save.myTeamId || fixture.awayId === save.myTeamId),
    );
    // Anti-spoiler: Concacaf y las supercopas de España y Arabia Saudí
    // tienen sorteo; sus cruces nacen calculados pero no se enseñan
    // hasta celebrarse (o resolverse automáticamente si el usuario no
    // participa). El resto de supercopas y la Intercontinental tienen
    // cuadro fijo.
    const drawKey: DrawCeremonyKey | null =
      comp.kind === "concacaf"
        ? "concacaf"
        : comp.id === "saudi-super"
          ? "supercup-saudi"
          : comp.id === "supercopa-es"
            ? "supercup-spain"
            : null;
    const ceremonyReveal = drawKey
      ? getCeremonyReveal(
          save,
          drawKey,
          getSeasonStartYear(save.season),
          currentDate,
          compFixtures.some((fixture) => fixture.result),
        )
      : { ceremony: null, revealed: true };
    // Sin ceremonia (save antiguo sin los cuatro clasificados) no hay
    // sorteo que proteger y el cuadro se enseña tal cual.
    const reveal = ceremonyReveal.ceremony ? ceremonyReveal : { ceremony: null, revealed: true };
    const visibleFixtures = reveal.revealed
      ? compFixtures
      : compFixtures.filter((fixture) => fixture.result);
    return {
      comp,
      drawKey,
      reveal,
      visibleFixtures,
      myNext: reveal.revealed ? myNext : undefined,
      country: kind === "supercup" ? supercupCountry(comp) : null,
      bracket: reveal.revealed ? bracketOf(comp, visibleFixtures, seasonStartYear) : null,
    };
  });
  const hasBracket = views.some((view) => view.bracket);
  const activeTab = hasBracket ? tab : "partidos";
  const isDue = (fixture: Fixture) =>
    Boolean(fixture.date && currentDate && fixture.date <= currentDate);
  const playButton = (fixture: Fixture) => (
    <button
      type="button"
      disabled={!isDue(fixture)}
      onClick={() => playLive(fixture)}
      className="ct-btn ct-btn--primary ct-btn--sm"
    >
      <Play className="h-3.5 w-3.5" />
      {isDue(fixture) ? "Jugar mi partido en vivo" : `Mi partido: ${formatDate(fixture.date)}`}
    </button>
  );

  return (
    <CompetitionPage skin={competitionSkin(meta.skin, { country: activeCountryFilter || null })}>
      <CompetitionHeader
        emblem={
          activeCountryFilter ? (
            <CountryFlag country={activeCountryFilter} />
          ) : (
            <Emblem aria-hidden="true" />
          )
        }
        eyebrow={meta.eyebrow}
        title={meta.title}
        status={
          kind === "supercup" && !single
            ? `${finished} de ${visibleCompetitions.length} con campeón`
            : single?.champion
              ? "Finalizada"
              : "En curso"
        }
        meta={save.season ? `Temporada ${save.season}` : undefined}
        action={
          kind === "supercup" && supercupCountries.length > 0 ? (
            <CompetitionPicker
              value={activeCountryFilter}
              onChange={setCountryFilter}
              label="Filtrar supercopas por país"
              options={[
                { value: "", label: "Todas", icon: <Trophy className="h-4 w-4 shrink-0" /> },
                ...supercupCountries.map((country) => ({
                  value: country,
                  label: country,
                  icon: <CountryFlag country={country} />,
                })),
              ]}
            />
          ) : undefined
        }
        stats={[
          ...(kind === "supercup"
            ? [{ label: "Supercopas", value: visibleCompetitions.length }]
            : []),
          { label: "Clubes", value: clubs.size },
          { label: "Partidos", value: playedAll.length },
          { label: "Goles", value: goals, tone: "accent" as const },
          ...(kind === "supercup"
            ? []
            : [
                {
                  label: "Por partido",
                  value: playedAll.length
                    ? (goals / playedAll.length).toLocaleString("es-ES", {
                        maximumFractionDigits: 2,
                      })
                    : "—",
                  hint: "Media de goles por partido",
                },
              ]),
        ]}
        club={
          mine
            ? {
                teamId: save.myTeamId,
                label: "Tu equipo",
                value:
                  mine.champion === save.myTeamId
                    ? "¡Campeón!"
                    : mine.champion || mineLost
                      ? "Participante"
                      : "Clasificado",
                detail: mine.name,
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
      <p className="cp-note cp-lead">{meta.description}</p>

      {visibleCompetitions.length === 0 && (
        <CompetitionEmpty>
          No hay supercopa de {activeCountryFilter} esta temporada.
        </CompetitionEmpty>
      )}

      {kind !== "supercup" &&
        views.map(({ comp, myNext }) => (
          <Fragment key={comp.id}>
            {comp.champion && (
              <ChampionBanner teamId={comp.champion} title={`Campeón · ${comp.name}`} />
            )}
            {myNext && (
              <NextMatch
                homeId={myNext.homeId}
                awayId={myNext.awayId}
                round={myNext.round}
                date={formatDate(myNext.date)}
              >
                {playButton(myNext)}
              </NextMatch>
            )}
          </Fragment>
        ))}

      {hasBracket && (
        <CompetitionTabs
          label="Secciones de la competición"
          value={activeTab}
          onChange={setTab}
          tabs={[
            { value: "partidos", label: "Partidos", icon: Swords },
            { value: "cuadro", label: "Cuadro", icon: GitFork },
          ]}
        />
      )}

      {views.map(({ comp, drawKey, reveal, visibleFixtures, myNext, country, bracket }) => {
        if (activeTab === "cuadro" && !bracket) return null;
        const flag = country ? <CountryFlag country={country} /> : undefined;
        return (
          <section
            key={comp.id}
            data-competition-section={comp.id}
            className="cp-comp cp-stack"
            style={
              // Cada supercopa lleva los colores de su país.
              country && !activeCountryFilter
                ? ({
                    "--cp": competitionSkin("supercup", { country }).main,
                    "--cp-2": competitionSkin("supercup", { country }).second,
                  } as CSSProperties)
                : undefined
            }
          >
            {activeTab === "cuadro" && bracket ? (
              <CompetitionBracket
                {...bracket}
                title={kind === "supercup" ? comp.name : undefined}
                icon={flag}
                openPending
                myTeamId={save.myTeamId}
                onOpenFixture={(fixture) => setSelectedId(fixture.id)}
              />
            ) : !reveal.revealed ? (
              <PreDrawPanel
                title={`Clasificados · ${comp.name}`}
                date={reveal.ceremony?.date}
                participants={comp.participants ?? []}
                myTeamId={save.myTeamId}
                note={
                  drawKey === "supercup-spain"
                    ? "La Supercopa de España sortea sus semifinales entre los cuatro clasificados."
                    : drawKey === "supercup-saudi"
                      ? "La Supercopa saudí sortea sus semifinales, como la española; el resto de supercopas tienen cuadro fijo."
                      : "Octavos a ida y vuelta con los clasificados de MLS y Liga MX."
                }
              />
            ) : comp.kind === "clubworld" ? (
              <ClubWorldMatches
                comp={comp}
                fixtures={visibleFixtures}
                seasonStartYear={seasonStartYear}
                myTeamId={save.myTeamId}
                onSelect={setSelectedId}
              />
            ) : comp.kind === "concacaf" ? (
              <ConcacafMatches
                comp={comp}
                fixtures={visibleFixtures}
                seasonStartYear={seasonStartYear}
                myTeamId={save.myTeamId}
                onSelect={setSelectedId}
              />
            ) : (
              <MatchPanel
                icon={flag}
                title={comp.name}
                detail={country}
                aside={
                  comp.champion ? (
                    <span className="cp-titleholder" title="Campeón">
                      <Trophy aria-label="Campeón" />
                      <ClubCrest id={comp.champion} size={26} />
                      {clubName(comp.champion)}
                    </span>
                  ) : myNext ? (
                    playButton(myNext)
                  ) : (
                    "En curso"
                  )
                }
              >
                {visibleFixtures.length > 0 ? (
                  <KnockoutTieList
                    bare
                    fixtures={visibleFixtures}
                    myTeamId={save.myTeamId}
                    openPending
                    fullRoundName
                    onOpenFixture={(fixture) => setSelectedId(fixture.id)}
                  />
                ) : (
                  <p className="px-5 py-6 text-center text-sm text-muted-foreground">
                    {(comp.participants ?? []).length > 0
                      ? `Clasificados: ${comp.participants.map(clubName).join(" · ")}. Todavía no hay partidos generados.`
                      : "Participantes todavía por conocer."}
                  </p>
                )}
              </MatchPanel>
            )}
          </section>
        );
      })}
      {activeTab === "cuadro" && views.some((view) => !view.bracket) && (
        <p className="cp-note">
          Las supercopas a partido único no tienen cuadro: están en «Partidos».
        </p>
      )}

      <p className="cp-note">
        Pulsa un partido jugado para ver goleadores, tarjetas, alineaciones y valoraciones, igual
        que en Champions. Fecha actual: {formatDate(currentDate)}.
      </p>

      {selected && <MatchStatsModal fixture={selected} onClose={() => setSelectedId(null)} />}
    </CompetitionPage>
  );
}
