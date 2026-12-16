import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  LEAGUES_BY_COUNTRY,
  LEAGUES,
  getAllTeams,
  getLeagueTier,
  teamsByLeague,
  overall,
  type LeagueId,
  type Team,
} from "@/data/teams";
import { CountryFlag } from "@/components/CountryFlag";
import { LeagueLogo } from "@/components/LeagueLogo";
import { TeamLogo } from "@/components/TeamLogo";
import { getTeamLocationName } from "@/lib/teamGeography";
import RandomPickModal from "./RandomPickModal";
import ClubSelectionGlobe from "./ClubSelectionGlobe";
import {
  getTeamCategory,
  getTeamDifficulty,
  CATEGORY_COLORS,
  DIFFICULTY_COLORS,
} from "@/lib/utils";
import { COMPETITION_AMBIENT, themeForLeagueCountry } from "@/lib/competitionAmbient";
import {
  ArrowLeft,
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Dice5,
  MapPin,
  Trophy,
} from "lucide-react";
import "./club-selection.css";

type RailDirection = -1 | 1;
const CLUB_NAME_COLLATOR = new Intl.Collator("es", { sensitivity: "base", numeric: true });
const COUNTRY_COLLATOR = new Intl.Collator("es", { sensitivity: "base", numeric: true });

function leaguesForCountry(country: string | null) {
  if (!country) return [];
  return [...(LEAGUES_BY_COUNTRY[country] ?? [])].sort(
    (a, b) => getLeagueTier(a.id) - getLeagueTier(b.id) || COUNTRY_COLLATOR.compare(a.name, b.name),
  );
}

function bestLeagueForCountry(country: string | null): LeagueId | null {
  return (leaguesForCountry(country)[0]?.id as LeagueId | undefined) ?? null;
}

function sortTeamsAlphabetically(list: Team[]): Team[] {
  return list.slice().sort((a, b) => CLUB_NAME_COLLATOR.compare(a.name, b.name));
}

export default function MainMenuWizard({
  onPickTeam,
  loading,
}: {
  onPickTeam: (id: string) => void;
  loading: boolean;
}) {
  const teamTouchStart = useRef<number | null>(null);
  const [savedRoute] = useState(readSavedWizard);
  const [country, setCountry] = useState<string | null>(savedRoute.country);
  const [league, setLeague] = useState<LeagueId | null>(
    () => savedRoute.league ?? bestLeagueForCountry(savedRoute.country),
  );
  const [randomOpen, setRandomOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const countries = useMemo(
    () => Object.keys(LEAGUES_BY_COUNTRY).sort((a, b) => COUNTRY_COLLATOR.compare(a, b)),
    [],
  );
  const countryLeagues = useMemo(() => leaguesForCountry(country), [country]);
  const activeLeagueEntry =
    countryLeagues.find((entry) => entry.id === league) ?? countryLeagues[0] ?? null;
  const activeLeague = (activeLeagueEntry?.id as LeagueId | undefined) ?? null;

  // Al cambiar de país se activa automáticamente su competición de mayor nivel.
  // También sanea la preferencia guardada si ya no existe en el catálogo actual.
  useEffect(() => {
    if (activeLeague && activeLeague !== league) setLeague(activeLeague);
  }, [activeLeague, league]);

  useEffect(() => {
    try {
      localStorage.setItem("dynasty:wizard", JSON.stringify({ country, league: activeLeague }));
    } catch {
      // Storage is optional; the selector works without persistence.
    }
  }, [country, activeLeague]);

  const teams = useMemo(
    () =>
      activeLeague
        ? sortTeamsAlphabetically(teamsByLeague(activeLeague, { teamLeagueOverrides: {} }))
        : [],
    [activeLeague],
  );

  const activeTeam = teams[activeIndex] ?? null;
  const previousTeam = teams.length
    ? teams[(activeIndex - 1 + teams.length) % teams.length]
    : undefined;
  const nextTeam = teams.length ? teams[(activeIndex + 1) % teams.length] : undefined;
  const ambient = country ? COMPETITION_AMBIENT[themeForLeagueCountry(country)] : null;

  function chooseCountry(nextCountry: string) {
    if (!nextCountry || !LEAGUES_BY_COUNTRY[nextCountry]) return;
    setCountry(nextCountry);
    setLeague(bestLeagueForCountry(nextCountry));
    setActiveIndex(0);
  }

  function moveCountry(direction: RailDirection) {
    if (!countries.length) return;
    const index = Math.max(0, countries.indexOf(country ?? ""));
    const next = (index + direction + countries.length) % countries.length;
    chooseCountry(countries[next]);
  }

  function moveLeague(direction: RailDirection) {
    if (!countryLeagues.length) return;
    const index = Math.max(
      0,
      countryLeagues.findIndex((entry) => entry.id === activeLeagueEntry?.id),
    );
    const next = (index + direction + countryLeagues.length) % countryLeagues.length;
    setLeague(countryLeagues[next].id as LeagueId);
    setActiveIndex(0);
  }

  function handlePickTeam(teamId: string) {
    const selected = getAllTeams({ teamLeagueOverrides: {} }).find((team) => team.id === teamId);
    if (selected) {
      const selectedLeague = selected.league as LeagueId;
      const selectedCountry = LEAGUES[String(selectedLeague)]?.country;
      const selectedLeagueTeams = sortTeamsAlphabetically(
        teamsByLeague(selectedLeague, { teamLeagueOverrides: {} }),
      );
      const selectedIndex = selectedLeagueTeams.findIndex((team) => team.id === teamId);
      if (selectedCountry) setCountry(selectedCountry);
      setLeague(selectedLeague);
      setActiveIndex(Math.max(0, selectedIndex));
    }
    onPickTeam(teamId);
  }

  function moveTeam(direction: RailDirection) {
    if (teams.length < 1) return;
    setActiveIndex((index) => (index + direction + teams.length) % teams.length);
  }

  return (
    <main className="club-selection-shell">
      {ambient && (
        <div aria-hidden className="club-selection-ambient">
          <img src={ambient.image} alt="" />
        </div>
      )}
      <div className="club-selection-content">
        <header className="club-selection-header">
          <div>
            <div className="club-selection-kicker">
              <span /> NUEVA CARRERA · SELECCIÓN DE CLUB
            </div>
            <h1>
              Tu próxima historia <em>empieza aquí.</em>
            </h1>
            <p>Recorre el mundo del fútbol y descubre el proyecto que quieres liderar.</p>
          </div>
          <button
            type="button"
            className="club-selection-random"
            onClick={() => setRandomOpen(true)}
            disabled={loading}
          >
            <Dice5 size={17} />
            <span>Selección automática</span>
          </button>
        </header>

        <div className="club-selection-choice-grid">
          <section
            className="club-selection-section club-selection-choice"
            aria-labelledby="country-heading"
          >
            <div className="club-selection-section__heading">
              <div>
                <h2 id="country-heading">País</h2>
              </div>
            </div>
            {country ? (
              <div className="club-selection-wheel" aria-label="Selector de país">
                <button
                  type="button"
                  className="club-selection-wheel__arrow"
                  aria-label="País anterior"
                  onClick={() => moveCountry(-1)}
                >
                  <ChevronLeft size={20} />
                </button>
                <div className="club-selection-wheel__current">
                  <CountryFlag country={country} />
                  <strong>{country}</strong>
                </div>
                <button
                  type="button"
                  className="club-selection-wheel__arrow"
                  aria-label="País siguiente"
                  onClick={() => moveCountry(1)}
                >
                  <ChevronRight size={20} />
                </button>
              </div>
            ) : (
              <div className="club-selection-hint">No hay países disponibles.</div>
            )}
          </section>

          <section
            className="club-selection-section club-selection-choice"
            aria-labelledby="league-heading"
          >
            <div className="club-selection-section__heading">
              <div>
                <h2 id="league-heading">Liga</h2>
              </div>
            </div>
            {activeLeagueEntry ? (
              <div
                className="club-selection-wheel club-selection-wheel--league"
                aria-label="Selector de liga"
              >
                <button
                  type="button"
                  className="club-selection-wheel__arrow"
                  aria-label="Liga anterior"
                  onClick={() => moveLeague(-1)}
                  disabled={countryLeagues.length < 2}
                >
                  <ChevronLeft size={20} />
                </button>
                <div className="club-selection-wheel__current">
                  <span className="club-selection-wheel__league-logo">
                    <LeagueLogo league={activeLeagueEntry.name} size="md" />
                  </span>
                  <span className="club-selection-wheel__league-copy">
                    <strong>{activeLeagueEntry.name}</strong>
                    <small>
                      {
                        teamsByLeague(activeLeagueEntry.id as LeagueId, { teamLeagueOverrides: {} })
                          .length
                      }{" "}
                      clubes ·{" "}
                      {getLeagueTier(activeLeagueEntry.id) === 1
                        ? "Máxima categoría"
                        : `${getLeagueTier(activeLeagueEntry.id)}º nivel`}
                    </small>
                  </span>
                </div>
                <button
                  type="button"
                  className="club-selection-wheel__arrow"
                  aria-label="Liga siguiente"
                  onClick={() => moveLeague(1)}
                  disabled={countryLeagues.length < 2}
                >
                  <ChevronRight size={20} />
                </button>
              </div>
            ) : (
              <div className="club-selection-hint">No hay ligas disponibles en este país.</div>
            )}
          </section>
        </div>

        <section
          className={`club-selection-section club-selection-clubs${activeTeam ? " is-visible" : ""}`}
          aria-labelledby="team-heading"
        >
          <div className="club-selection-section__heading">
            <div>
              <h2 id="team-heading">Club</h2>
            </div>
          </div>

          {activeTeam ? (
            <div className="club-selection-showcase">
              <div
                className="club-selection-carousel"
                aria-label="Selector circular de clubes"
                tabIndex={0}
                onKeyDown={(event) => {
                  if (event.key === "ArrowLeft") {
                    event.preventDefault();
                    moveTeam(-1);
                  }
                  if (event.key === "ArrowRight") {
                    event.preventDefault();
                    moveTeam(1);
                  }
                }}
                onTouchStart={(event) => {
                  teamTouchStart.current = event.touches[0]?.clientX ?? null;
                }}
                onTouchEnd={(event) => {
                  const start = teamTouchStart.current;
                  const end = event.changedTouches[0]?.clientX;
                  if (start !== null && end !== undefined && Math.abs(end - start) > 42)
                    moveTeam(end < start ? 1 : -1);
                  teamTouchStart.current = null;
                }}
              >
                <button
                  type="button"
                  className="club-carousel-arrow club-carousel-arrow--left"
                  aria-label="Club anterior"
                  onClick={() => moveTeam(-1)}
                  disabled={loading}
                >
                  <ArrowLeft size={18} />
                </button>
                {previousTeam && (
                  <ClubSidePreview
                    team={previousTeam}
                    direction="previous"
                    onClick={() => moveTeam(-1)}
                  />
                )}
                <ClubMainPreview
                  team={activeTeam}
                  onPick={() => handlePickTeam(activeTeam.id)}
                  disabled={loading}
                />
                {nextTeam && (
                  <ClubSidePreview team={nextTeam} direction="next" onClick={() => moveTeam(1)} />
                )}
                <button
                  type="button"
                  className="club-carousel-arrow club-carousel-arrow--right"
                  aria-label="Club siguiente"
                  onClick={() => moveTeam(1)}
                  disabled={loading}
                >
                  <ArrowRight size={18} />
                </button>
              </div>
            </div>
          ) : (
            <div className="club-selection-empty">
              <div className="club-selection-empty__crest">
                <Trophy size={27} />
              </div>
              <div>
                <strong>Tu próximo escudo te espera</strong>
                <span>Prueba otra liga o país para descubrir sus clubes.</span>
              </div>
            </div>
          )}
        </section>

        {/* Globo geográfico: se conserva la visualización animada, sin el panel explicativo lateral. */}
        <div className="club-selection-location club-selection-location--globe-only">
          <ClubSelectionGlobe team={activeTeam} />
        </div>

        <footer className="club-selection-footer">
          <span>SELECCIÓN MANUAL</span>
          <span>·</span>
          <span>DATOS DEL CLUB ANTES DE INICIAR</span>
        </footer>
      </div>

      <RandomPickModal open={randomOpen} onOpenChange={setRandomOpen} onPickTeam={handlePickTeam} />
    </main>
  );
}

function ClubMainPreview({
  team,
  onPick,
  disabled,
}: {
  team: Team;
  onPick: () => void;
  disabled: boolean;
}) {
  const rating = overall(team);
  const category = getTeamCategory(team);
  const difficulty = getTeamDifficulty(rating);
  const categoryColor = CATEGORY_COLORS[category];
  const difficultyColor = DIFFICULTY_COLORS[difficulty];
  const color = team.color || "#7dd3fc";
  const secondary = team.secondaryColor || color;
  const leagueName = LEAGUES[String(team.league)]?.name ?? String(team.league);

  return (
    <article
      className="club-main-preview"
      style={{ "--club-accent": color, "--club-secondary": secondary } as React.CSSProperties}
    >
      <div className="club-main-preview__topline">
        <span>CLUB SELECCIONADO</span>
        <span>{team.short || team.name.slice(0, 3).toUpperCase()}</span>
      </div>
      <div className="club-main-preview__crest-wrap">
        <div className="club-main-preview__crest-glow" />
        <TeamLogo
          teamName={team.name}
          leagueName={leagueName}
          size={122}
          className="club-main-preview__crest"
        />
      </div>
      <div className="club-main-preview__identity">
        <div className="club-main-preview__city">
          <MapPin size={12} />{" "}
          {getTeamLocationName(team) ??
            LEAGUES[String(team.league)]?.country ??
            "Ubicación no disponible"}
        </div>
        <h3>{team.name}</h3>
        <div className="club-main-preview__league">
          <LeagueLogo league={leagueName} size="sm" /> {leagueName}
        </div>
      </div>
      <div className="club-main-preview__rating">
        <strong>{rating}</strong>
        <span>OVR</span>
      </div>
      <div className="club-main-preview__stats">
        <StatMeter label="ATA" value={team.att} color={color} />
        <StatMeter label="MED" value={team.mid} color={secondary} />
        <StatMeter label="DEF" value={team.def} color={color} />
      </div>
      <div className="club-main-preview__classification">
        <span className={`${categoryColor.bg} ${categoryColor.text}`}>{category}</span>
        <span className={`${difficultyColor.bg} ${difficultyColor.text}`}>Reto {difficulty}</span>
      </div>
      <button
        type="button"
        className="club-main-preview__action"
        onClick={onPick}
        disabled={disabled}
      >
        Ver proyecto del club <ChevronRight size={17} />
      </button>
    </article>
  );
}

function ClubSidePreview({
  team,
  direction,
  onClick,
}: {
  team?: Team;
  direction: "previous" | "next";
  onClick: () => void;
}) {
  if (!team)
    return (
      <div
        className={`club-side-preview is-empty club-side-preview--${direction}`}
        aria-hidden="true"
      />
    );
  const leagueName = LEAGUES[String(team.league)]?.name ?? String(team.league);
  return (
    <button
      type="button"
      onClick={onClick}
      className={`club-side-preview club-side-preview--${direction}`}
      aria-label={`Seleccionar ${team.name}`}
    >
      <div className="club-side-preview__crest">
        <TeamLogo teamName={team.name} leagueName={leagueName} size={76} />
      </div>
      <strong>{team.name}</strong>
      <span>
        {getTeamLocationName(team) ??
          LEAGUES[String(team.league)]?.country ??
          "Ubicación no disponible"}
      </span>
    </button>
  );
}

function StatMeter({ label, value, color }: { label: string; value: number; color: string }) {
  return (
    <div className="club-stat-meter">
      <div>
        <span>{label}</span>
        <strong>{value}</strong>
      </div>
      <div className="club-stat-meter__track">
        <i style={{ width: `${Math.min(100, Math.max(0, value))}%`, background: color }} />
      </div>
    </div>
  );
}

function readSavedWizard(): { country: string | null; league: LeagueId | null } {
  if (typeof window === "undefined")
    return { country: "España", league: bestLeagueForCountry("España") };
  try {
    const raw = localStorage.getItem("dynasty:wizard");
    if (!raw) return { country: "España", league: bestLeagueForCountry("España") };
    const saved = JSON.parse(raw);
    const nextCountry =
      typeof saved.country === "string" && LEAGUES_BY_COUNTRY[saved.country]
        ? saved.country
        : "España";
    const countryLeagueIds = new Set(leaguesForCountry(nextCountry).map((entry) => entry.id));
    const nextLeague =
      typeof saved.league === "string" && countryLeagueIds.has(saved.league)
        ? (saved.league as LeagueId)
        : bestLeagueForCountry(nextCountry);
    return { country: nextCountry, league: nextLeague };
  } catch {
    return { country: "España", league: bestLeagueForCountry("España") };
  }
}
