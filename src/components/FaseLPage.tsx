/**
 * Pantalla de supercopas, Concacaf Champions Cup e Intercontinental.
 * Partidos clicables con el mismo detalle que
 * Champions (`MatchStatsModal`); el partido del usuario se juega en vivo
 * en /match al llegar su fecha.
 *
 * Intercontinental: cuadro completo con todas las rondas del formato
 * (también las futuras, con sus plazas «Ganador de…»), filtrable por
 * ronda con pestañas como en Champions/Copa.
 * Supercopas: filtro por país con el mismo selector desplegable con
 * bandera que la Copa nacional (`src/routes/cup.tsx`), «Todas» por
 * defecto.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Eye, Play, Trophy } from "lucide-react";
import { initializeFaseLCompetitions, loadSave, saveSave } from "@/lib/store";
import { teamById, LEAGUES } from "@/data/teams";
import type { Fixture } from "@/lib/season";
import { TeamLogo } from "@/components/TeamLogo";
import { CountryFlag } from "@/components/CountryFlag";
import { MatchStatsModal } from "@/components/MatchStatsModal";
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

function teamName(id: string): string {
  try {
    return teamById(id).name;
  } catch {
    return id;
  }
}
function leagueNameOf(id: string): string {
  try {
    const team = teamById(id);
    return LEAGUES[String(team.league)]?.name ?? String(team.league);
  } catch {
    return "";
  }
}
function formatDate(iso?: string): string {
  if (!iso) return "";
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString("es-ES", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

const KIND_TITLES: Record<string, { title: string; description: string }> = {
  supercup: {
    title: "Supercopas",
    description:
      "Formato real de cada país adaptado al calendario agosto-mayo: final four en España y Arabia Saudí, Turquía a cuatro solo en la primera temporada y partido único en el resto.",
  },
  concacaf: {
    title: "Concacaf Champions Cup",
    description:
      "16 clubes de MLS y Liga MX: octavos, cuartos y semifinales a doble partido y final única. Clasificación por la cascada MLS (MLS Cup, Shield, conferencias, tabla general) y campeones/acumulada de Liga MX.",
  },
  clubworld: {
    title: "Intercontinental",
    description:
      "Seis campeones de confederación con cuadro escalonado real: play-off African-Asian-Pacific, Derby of the Americas, Challenger Cup y final contra el campeón de Europa.",
  },
  qualifying: {
    title: "Rondas clasificatorias",
    description:
      "Rondas clasificatorias de Champions, Europa y Conference a doble partido en agosto, dentro de cada competición europea.",
  },
};

/** Tarjeta de partido ya generado: clicable, con el detalle de Champions. */
function FixtureCard({
  fixture,
  myTeamId,
  onSelect,
}: {
  fixture: Fixture;
  myTeamId: string;
  onSelect: (id: string) => void;
}) {
  const result = fixture.result;
  const penalties = (result as any)?.penalties;
  const mine = fixture.homeId === myTeamId || fixture.awayId === myTeamId;
  return (
    <button
      type="button"
      onClick={() => onSelect(fixture.id)}
      aria-label={`${teamName(fixture.homeId)} contra ${teamName(fixture.awayId)}${result ? `, ${result.homeGoals} a ${result.awayGoals}. Ver detalle` : ". Ver previa"}`}
      className={`group w-full rounded-xl border bg-card/60 p-3.5 text-left transition hover:bg-card ${mine ? "border-primary/60" : "border-border/70"}`}
    >
      <span className="mb-2 flex items-center gap-2 text-[0.65rem] font-bold uppercase tracking-wide text-muted-foreground">
        <span>{fixture.round}</span>
        <span className="font-medium normal-case tracking-normal">{formatDate(fixture.date)}</span>
        <span className="ml-auto flex items-center gap-1 font-semibold normal-case tracking-normal opacity-0 transition group-hover:opacity-100">
          <Eye className="h-3.5 w-3.5" /> {result ? "Detalle" : "Previa"}
        </span>
      </span>
      <span className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
        <span className="flex min-w-0 flex-row-reverse items-center gap-2 text-right">
          <TeamLogo
            teamName={teamName(fixture.homeId)}
            leagueName={leagueNameOf(fixture.homeId)}
            size={28}
          />
          <span
            className={`truncate text-sm ${fixture.homeId === myTeamId ? "font-black text-primary" : "font-semibold"}`}
          >
            {teamName(fixture.homeId)}
          </span>
        </span>
        <span className="shrink-0 rounded-lg bg-muted px-2.5 py-1 text-center text-lg font-black tabular-nums">
          {result ? `${result.homeGoals} – ${result.awayGoals}` : "vs"}
        </span>
        <span className="flex min-w-0 items-center gap-2">
          <TeamLogo
            teamName={teamName(fixture.awayId)}
            leagueName={leagueNameOf(fixture.awayId)}
            size={28}
          />
          <span
            className={`truncate text-sm ${fixture.awayId === myTeamId ? "font-black text-primary" : "font-semibold"}`}
          >
            {teamName(fixture.awayId)}
          </span>
        </span>
      </span>
      {penalties && (
        <span className="mt-1 block text-center text-[0.65rem] font-bold text-muted-foreground">
          Penaltis: {penalties.homeGoals}–{penalties.awayGoals}
        </span>
      )}
    </button>
  );
}

function PlaceholderSide({
  teamId,
  label,
  myTeamId,
  align,
}: {
  teamId?: string;
  label?: string;
  myTeamId: string;
  align: "home" | "away";
}) {
  const inner = teamId ? (
    <>
      <TeamLogo teamName={teamName(teamId)} leagueName={leagueNameOf(teamId)} size={28} />
      <span
        className={`truncate text-sm ${teamId === myTeamId ? "font-black text-primary" : "font-semibold"}`}
      >
        {teamName(teamId)}
      </span>
    </>
  ) : (
    <span className="truncate text-sm font-medium italic text-muted-foreground">
      {label ?? "Por definir"}
    </span>
  );
  return (
    <span
      className={`flex min-w-0 items-center gap-2 ${align === "home" ? "flex-row-reverse text-right" : ""}`}
    >
      {inner}
    </span>
  );
}

/**
 * Llave de una ronda futura cuyo fixture aún no existe: enseña las plazas
 * ya conocidas del cuadro fijo y «Ganador de…» en las que faltan. No es
 * clicable porque todavía no hay partido que detallar.
 */
function PlaceholderTieCard({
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
  const bothKnown = Boolean(tie.homeId && tie.awayId);
  return (
    <div
      data-placeholder-tie=""
      className="w-full rounded-xl border border-dashed border-border/70 bg-card/30 p-3.5"
    >
      <span className="mb-2 flex items-center gap-2 text-[0.65rem] font-bold uppercase tracking-wide text-muted-foreground">
        <span>{tie.roundLabel ?? roundLabel}</span>
        {date && (
          <span className="font-medium normal-case tracking-normal">{formatDate(date)}</span>
        )}
      </span>
      <span className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
        <PlaceholderSide
          teamId={tie.homeId}
          label={tie.homeLabel}
          myTeamId={myTeamId}
          align="home"
        />
        <span className="shrink-0 rounded-lg bg-muted px-2.5 py-1 text-center text-lg font-black tabular-nums text-muted-foreground">
          vs
        </span>
        <PlaceholderSide
          teamId={tie.awayId}
          label={tie.awayLabel}
          myTeamId={myTeamId}
          align="away"
        />
      </span>
      <span className="mt-1 block text-center text-[0.65rem] font-bold text-muted-foreground">
        {bothKnown
          ? "Cruce fijo · partido pendiente de generar"
          : "Plaza por decidir en la ronda anterior"}
      </span>
    </div>
  );
}

/** Índice de llave dentro de su ronda según el id del fixture (…-second-2). */
function tieIndexOf(fixture: Fixture): number | null {
  const match = /-(\d+)(?:-l\d+)?$/.exec(fixture.id);
  return match ? Number(match[1]) - 1 : null;
}

/**
 * Cuadro completo de la Intercontinental: pestañas por ronda (con
 * «Todas las rondas» por defecto, como el cuadro de Champions) y una
 * sección por ronda, incluidas las que aún no tienen fixture.
 */
function ClubWorldBracket({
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
      <p className="rounded-xl border border-border/60 p-4 text-sm text-muted-foreground">
        Todavía no hay participantes ni rondas de la Intercontinental esta temporada. Cuando se
        conozcan los campeones de cada confederación aparecerá aquí el cuadro completo.
      </p>
    );
  }

  const activeRound = rounds.some((round) => round.stage === selectedRound) ? selectedRound : "all";
  const visibleRounds =
    activeRound === "all" ? rounds : rounds.filter((round) => round.stage === activeRound);

  return (
    <div className="space-y-4">
      <div className="flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Rondas">
        <button
          type="button"
          role="tab"
          aria-selected={activeRound === "all"}
          data-round-tab="all"
          onClick={() => setSelectedRound("all")}
          className={`shrink-0 rounded-lg border px-3 py-2 text-xs font-semibold transition ${activeRound === "all" ? "border-primary bg-primary/15 text-primary" : "border-border/60 bg-card text-muted-foreground hover:border-primary/40"}`}
        >
          Todas las rondas
        </button>
        {rounds.map((round) => {
          const roundFixtures = fixtures.filter((fixture) => fixture.faseLStage === round.stage);
          const isDone =
            roundFixtures.length > 0 && roundFixtures.every((fixture) => fixture.result);
          const isActive = activeRound === round.stage;
          return (
            <button
              key={round.stage}
              type="button"
              role="tab"
              aria-selected={isActive}
              data-round-tab={round.stage}
              onClick={() => setSelectedRound(round.stage)}
              className={`shrink-0 rounded-lg border px-3 py-2 text-xs font-semibold transition ${isActive ? "border-primary bg-primary/15 text-primary" : "border-border/60 bg-card text-muted-foreground hover:border-primary/40"}`}
            >
              {round.label}
              {isDone ? " ✓" : ""}
            </button>
          );
        })}
      </div>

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
          <section key={round.stage} data-round-section={round.stage} className="space-y-2">
            <div className="flex flex-wrap items-baseline gap-x-2">
              <h3 className="text-sm font-black">{round.label}</h3>
              {dateLabel && <span className="text-xs text-muted-foreground">{dateLabel}</span>}
              <span className="ml-auto text-xs text-muted-foreground">
                {roundFixtures.length === 0
                  ? "Por definir"
                  : `${played}/${roundFixtures.length} jugados`}
              </span>
            </div>
            <div className="grid gap-3 md:grid-cols-2">
              {Array.from({ length: slotCount }, (_, index) => {
                const fixture = fixtureByTie.get(index);
                if (fixture) {
                  return (
                    <FixtureCard
                      key={fixture.id}
                      fixture={fixture}
                      myTeamId={myTeamId}
                      onSelect={onSelect}
                    />
                  );
                }
                const tie = round.ties[index] ?? {
                  homeLabel: "Por definir",
                  awayLabel: "Por definir",
                };
                return (
                  <PlaceholderTieCard
                    key={`${round.stage}-tie-${index}`}
                    tie={tie}
                    roundLabel={round.label}
                    date={round.dates[Math.min(index, round.dates.length - 1)]}
                    myTeamId={myTeamId}
                  />
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/**
 * Selector de país de las supercopas, réplica visual del de la Copa
 * nacional: botón con bandera y desplegable con bandera por país, más
 * la opción «Todas» por defecto.
 */
function SupercupCountryDropdown({
  value,
  onChange,
  options,
}: {
  value: string;
  onChange: (value: string) => void;
  options: string[];
}) {
  const [isOpen, setIsOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setIsOpen(false);
      }
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  return (
    <div ref={dropdownRef} className="relative">
      <button
        type="button"
        data-country-filter-button=""
        aria-haspopup="listbox"
        aria-expanded={isOpen}
        aria-label="Filtrar supercopas por país"
        onClick={() => setIsOpen(!isOpen)}
        className="bg-secondary border border-border rounded px-3 py-1.5 text-sm flex items-center gap-2 min-w-[150px] justify-between"
      >
        <div className="flex items-center gap-2">
          {value ? <CountryFlag country={value} /> : <Trophy className="h-4 w-4" />}
          <span>{value || "Todas"}</span>
        </div>
        <span className="text-muted-foreground">{isOpen ? "▲" : "▼"}</span>
      </button>

      {isOpen && (
        <div
          role="listbox"
          className="absolute right-0 mt-1 bg-card border border-border rounded shadow-lg max-h-60 overflow-y-auto z-50"
        >
          <button
            type="button"
            role="option"
            aria-selected={value === ""}
            data-country-option="Todas"
            onClick={() => {
              onChange("");
              setIsOpen(false);
            }}
            className="w-full px-3 py-1.5 text-sm flex items-center gap-2 hover:bg-secondary/40 transition text-left"
          >
            <Trophy className="h-4 w-4 shrink-0" />
            <span>Todas</span>
          </button>
          {options.map((country) => (
            <button
              key={country}
              type="button"
              role="option"
              aria-selected={value === country}
              data-country-option={country}
              onClick={() => {
                onChange(country);
                setIsOpen(false);
              }}
              className="w-full px-3 py-1.5 text-sm flex items-center gap-2 hover:bg-secondary/40 transition text-left"
            >
              <CountryFlag country={country} />
              <span>{country}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function FaseLPage({ kind }: { kind: FaseLKind }) {
  const navigate = useNavigate();
  const [save, setSave] = useState<any>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [countryFilter, setCountryFilter] = useState<string>("");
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

  if (!save) {
    return (
      <div className="p-6 text-muted-foreground">
        Crea o carga una partida para ver {meta.title}.
      </div>
    );
  }
  if (competitions.length === 0) {
    return (
      <div className="mx-auto max-w-4xl space-y-3 p-6">
        <h1 className="text-2xl font-black">{meta.title}</h1>
        <p className="text-sm text-muted-foreground">
          Esta competición se estrena en la próxima temporada de tu carrera (las partidas antiguas
          no reciben partidos retroactivos a mitad de campaña).
        </p>
      </div>
    );
  }

  const playLive = (fixture: Fixture) => {
    navigate({ to: "/match", state: { matchType: "UCL", fixtureId: fixture.id } as never });
  };

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black md:text-3xl">{meta.title}</h1>
          <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{meta.description}</p>
        </div>
        {kind === "supercup" && supercupCountries.length > 0 && (
          <SupercupCountryDropdown
            value={activeCountryFilter}
            onChange={setCountryFilter}
            options={supercupCountries}
          />
        )}
      </header>

      {visibleCompetitions.length === 0 && (
        <p className="rounded-xl border border-border/60 p-4 text-sm text-muted-foreground">
          No hay supercopa de {activeCountryFilter} esta temporada.
        </p>
      )}

      {visibleCompetitions.map((comp: any) => {
        const compFixtures = fixtures
          .filter((fixture) => fixture.faseLCompetition === comp.id)
          .sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.id.localeCompare(b.id));
        const myNext = compFixtures.find(
          (fixture) =>
            !fixture.result &&
            (fixture.homeId === save.myTeamId || fixture.awayId === save.myTeamId),
        );
        const myNextDue = Boolean(myNext?.date && currentDate && myNext.date <= currentDate);
        const iAmIn = (comp.participants ?? []).includes(save.myTeamId);
        const country = kind === "supercup" ? supercupCountry(comp) : null;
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
        const reveal = ceremonyReveal.ceremony
          ? ceremonyReveal
          : { ceremony: null, revealed: true };
        const visibleFixtures = reveal.revealed
          ? compFixtures
          : compFixtures.filter((fixture) => fixture.result);
        return (
          <section
            key={comp.id}
            data-competition-section={comp.id}
            className="space-y-3 rounded-2xl border border-border/70 bg-card/50 p-4"
          >
            <div className="flex flex-wrap items-center gap-3">
              {country && <CountryFlag country={country} />}
              <h2 className="text-lg font-black">{comp.name}</h2>
              {country && <span className="text-sm text-muted-foreground">{country}</span>}
              <span className="rounded-full border border-border px-2 py-0.5 text-[0.65rem] font-bold uppercase tracking-wide text-muted-foreground">
                {comp.champion ? "Finalizada" : comp.phase === "done" ? "Resuelta" : "En curso"}
              </span>
              {!iAmIn && (
                <span className="rounded-full border border-border px-2 py-0.5 text-[0.65rem] font-bold uppercase tracking-wide text-muted-foreground">
                  Tu club no participa
                </span>
              )}
              {myNext && reveal.revealed && (
                <button
                  type="button"
                  disabled={!myNextDue}
                  onClick={() => playLive(myNext)}
                  className="ml-auto flex items-center gap-2 rounded-lg bg-primary px-3 py-1.5 text-xs font-black text-primary-foreground transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  {myNextDue
                    ? "Jugar mi partido en vivo"
                    : `Mi partido: ${formatDate(myNext.date)}`}
                </button>
              )}
            </div>

            {comp.champion && (
              <div className="flex items-center gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                <Trophy className="h-5 w-5 shrink-0 text-amber-500" />
                <TeamLogo
                  teamName={teamName(comp.champion)}
                  leagueName={leagueNameOf(comp.champion)}
                  size={32}
                />
                <span className="font-bold">
                  {teamName(comp.champion)} — campeón de {comp.name}
                </span>
              </div>
            )}

            <p className="text-xs text-muted-foreground">
              Participantes:{" "}
              {(comp.participants ?? []).length > 0
                ? comp.participants.map((id: string) => teamName(id)).join(" · ")
                : "todavía por conocer"}
            </p>

            {!reveal.revealed ? (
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
              <ClubWorldBracket
                comp={comp}
                fixtures={visibleFixtures}
                seasonStartYear={seasonStartYear}
                myTeamId={save.myTeamId}
                onSelect={setSelectedId}
              />
            ) : visibleFixtures.length === 0 ? (
              <p className="rounded-xl border border-border/60 p-4 text-sm text-muted-foreground">
                Todavía no hay partidos generados.
              </p>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {visibleFixtures.map((fixture) => (
                  <FixtureCard
                    key={fixture.id}
                    fixture={fixture}
                    myTeamId={save.myTeamId}
                    onSelect={setSelectedId}
                  />
                ))}
              </div>
            )}
          </section>
        );
      })}

      <p className="text-xs text-muted-foreground">
        Pulsa un partido jugado para ver goleadores, tarjetas, alineaciones y valoraciones, igual
        que en Champions. Fecha actual: {formatDate(currentDate)}.
      </p>

      {selected && <MatchStatsModal fixture={selected} onClose={() => setSelectedId(null)} />}
    </div>
  );
}
