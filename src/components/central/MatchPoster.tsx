import { Link } from "@tanstack/react-router";
import {
  CalendarClock,
  ChevronRight,
  Flag,
  Play,
  Star,
  Thermometer,
  Trophy,
  Users,
} from "lucide-react";
import { TeamLogo } from "@/components/TeamLogo";
import { LeagueLogo } from "@/components/LeagueLogo";
import { teamById, LEAGUES } from "@/data/teams";
import type { Fixture } from "@/lib/season";
import { getTeamRecentResults, type SaveGame } from "@/lib/store";
import { describeMatchContext, matchContextForFixture } from "@/lib/matchContext";
import { addDaysToIso } from "@/lib/transferWindows";
import { usePlayersStore } from "@/store/playersStore";
import { FormGuide } from "./CentralCard";
import {
  compOf,
  competitionTitle,
  daysBetween,
  fixtureDateIso,
  formatLongDate,
  formatShortDate,
  leagueNameOf,
  outcomeFor,
  roundLabel,
  type Outcome,
} from "./centralUtils";

function PosterTeam({
  teamId,
  side,
  isMine,
  form,
  position,
}: {
  teamId: string;
  side: "home" | "away";
  isMine: boolean;
  form: Outcome[];
  position: number | null;
}) {
  const team = teamById(teamId);
  const squad = usePlayersStore((s) => s.getSimSquad)(teamId);
  const star = squad.length ? squad.reduce((best, p) => (p.rating > best.rating ? p : best)) : null;
  return (
    <div className="ct-poster__team" data-side={side} data-mine={isMine || undefined}>
      <div className="ct-poster__crest">
        <TeamLogo teamName={team.name} leagueName={leagueNameOf(team.league)} size={104} />
      </div>
      <p className="ct-poster__side">{side === "home" ? "Local" : "Visitante"}</p>
      <h3 className="ct-poster__name">{team.name}</h3>
      <div className="ct-poster__facts">
        {position ? <span className="ct-poster__pos">{position}º en liga</span> : null}
        {star && (
          <span className="ct-poster__star" title="Jugador más valorado">
            <Star className="h-3 w-3" aria-hidden="true" />
            {star.name}
          </span>
        )}
      </div>
      <FormGuide results={form} size="sm" />
    </div>
  );
}

export function MatchPoster({
  save,
  fixture,
  currentDate,
  isLineupComplete,
  onPlay,
  positions,
}: {
  save: SaveGame;
  fixture: Fixture;
  currentDate: string;
  isLineupComplete: boolean;
  onPlay: (fixture: Fixture) => void;
  /** Posición en la liga del usuario por equipo (solo partidos de liga). */
  positions: Map<string, number>;
}) {
  const myId = save.myTeamId;
  const comp = compOf(fixture);
  const home = teamById(fixture.homeId);
  const away = teamById(fixture.awayId);
  const matchIso = fixtureDateIso(save, fixture, currentDate);
  const days = Math.max(0, daysBetween(currentDate, matchIso));
  const isMatchDay = days === 0;
  // El salto del calendario también juega los partidos del día destino, así
  // que se para la víspera: el partido queda pendiente para jugarlo.
  const eveIso = addDaysToIso(matchIso, -1);
  const canJumpToEve = days >= 2;
  const rivalId = fixture.homeId === myId ? fixture.awayId : fixture.homeId;
  const playedAnything = positions.size > 0;

  // Forma en la liga de cada equipo (el rival europeo puede jugar en otra).
  const formOf = (teamId: string): Outcome[] => {
    const league =
      teamId === myId
        ? save.myLeague
        : (save.teamLeagueOverrides?.[teamId] ?? teamById(teamId).league);
    if (!Array.isArray(save.fixtures[league])) return [];
    return getTeamRecentResults(save, teamId, league, 5)
      .map((f) => outcomeFor(f, teamId))
      .filter((o): o is Outcome => o !== null)
      .reverse();
  };

  // Último enfrentamiento entre ambos en cualquier competición de liga ya jugada.
  const lastMeeting = (save.fixtures[save.myLeague] ?? [])
    .filter(
      (f) =>
        f.result &&
        ((f.homeId === myId && f.awayId === rivalId) ||
          (f.homeId === rivalId && f.awayId === myId)),
    )
    .sort((a, b) => String(b.date ?? "").localeCompare(String(a.date ?? "")))[0];

  // Mismo contexto determinista que mueve el motor: lo que anuncia el
  // cartel es exactamente el clima/árbitro/derbi que se jugará.
  const matchContext = matchContextForFixture(
    { ...fixture, date: matchIso },
    teamById(fixture.homeId),
    teamById(fixture.awayId),
  );
  const referee = matchContext.referee;
  const weather = matchContext.weather;
  const refereeLabel = referee.label;
  const contextDescription = describeMatchContext(matchContext).join(" ") || "Sin condiciones especiales.";
  const leagueName = LEAGUES[save.myLeague]?.name ?? "Liga";
  const compLogoName =
    comp === "league" ? leagueName : comp === "cup" ? "" : competitionTitle(fixture, save);

  return (
    <article
      className="ct-poster ct-reveal"
      data-c={comp}
      style={{
        ["--home-c" as string]: home.color || "var(--club)",
        ["--away-c" as string]: away.color || "var(--club-2)",
        ["--i" as string]: 2,
      }}
      aria-labelledby="ct-poster-title"
    >
      <div className="ct-poster__bg" aria-hidden="true" />

      <header className="ct-poster__head">
        <div className="ct-poster__comp">
          <span className="ct-poster__comp-logo" aria-hidden="true">
            {compLogoName ? (
              <LeagueLogo
                league={compLogoName}
                size="md"
                fallback={<Trophy className="h-5 w-5" />}
              />
            ) : (
              <Trophy className="h-5 w-5" />
            )}
          </span>
          <div className="min-w-0">
            <p className="ct-eyebrow" id="ct-poster-title">
              Próximo partido
            </p>
            <p className="ct-poster__comp-name">
              {competitionTitle(fixture, save)} <span aria-hidden="true">·</span>{" "}
              {roundLabel(fixture)}
            </p>
          </div>
        </div>
        <div className="ct-poster__date">
          <CalendarClock className="h-4 w-4" aria-hidden="true" />
          <span>{formatLongDate(matchIso)}</span>
        </div>
      </header>

      <div className="ct-poster__match">
        <PosterTeam
          teamId={fixture.homeId}
          side="home"
          isMine={fixture.homeId === myId}
          form={formOf(fixture.homeId)}
          position={
            comp === "league" && playedAnything ? (positions.get(fixture.homeId) ?? null) : null
          }
        />

        <div className="ct-poster__center">
          {isMatchDay ? (
            <span className="ct-poster__today">Hoy</span>
          ) : (
            <>
              <span className="ct-poster__count">{days}</span>
              <span className="ct-poster__count-label">{days === 1 ? "día" : "días"}</span>
            </>
          )}
          <span className="ct-poster__vs">VS</span>
        </div>

        <PosterTeam
          teamId={fixture.awayId}
          side="away"
          isMine={fixture.awayId === myId}
          form={formOf(fixture.awayId)}
          position={
            comp === "league" && playedAnything ? (positions.get(fixture.awayId) ?? null) : null
          }
        />
      </div>

      <ul className="ct-poster__chips" aria-label="Detalles del partido">
        <li title={contextDescription}>
          <Flag className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            {referee.name} <em data-strict={refereeLabel}>{refereeLabel}</em>
          </span>
        </li>
        <li title={contextDescription}>
          <span aria-hidden="true">{weather.icon}</span>
          <span>{weather.label}</span>
          <Thermometer className="h-3.5 w-3.5 opacity-70" aria-hidden="true" />
          <span>{weather.temp}°C</span>
        </li>
        {matchContext.derby && (
          <li title={contextDescription}>
            <span className="ct-poster__chip-label">Derbi</span>
            <span>{matchContext.derby.title}</span>
          </li>
        )}
        {lastMeeting?.result && (
          <li>
            <span className="ct-poster__chip-label">Último duelo</span>
            <span>
              {teamById(lastMeeting.homeId).short} {lastMeeting.result.homeGoals}-
              {lastMeeting.result.awayGoals} {teamById(lastMeeting.awayId).short}
            </span>
            {lastMeeting.date && (
              <span className="opacity-70">· {formatShortDate(lastMeeting.date.slice(0, 10))}</span>
            )}
          </li>
        )}
      </ul>

      <footer className="ct-poster__actions">
        {isMatchDay && isLineupComplete ? (
          <button type="button" onClick={() => onPlay(fixture)} className="ct-btn ct-btn--play">
            <Play className="h-5 w-5" aria-hidden="true" /> Jugar partido
          </button>
        ) : (
          <>
            {!isLineupComplete && (
              <Link to="/lineup" className="ct-btn ct-btn--danger">
                <Users className="h-4 w-4" aria-hidden="true" /> Completar alineación
              </Link>
            )}
            {canJumpToEve && (
              <Link
                to="/calendar"
                search={{ ir: eveIso }}
                className={`ct-btn ${isLineupComplete ? "ct-btn--primary" : "ct-btn--ghost"}`}
                title="Simula los días anteriores y se detiene la víspera, con tu partido pendiente"
              >
                Avanzar hasta la víspera <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            )}
            {isLineupComplete && (
              <Link to="/lineup" className="ct-btn ct-btn--ghost">
                <Users className="h-4 w-4" aria-hidden="true" /> Preparar alineación
              </Link>
            )}
            {days === 1 && (
              <p className="ct-poster__hint">
                El partido es mañana: pulsa «Avanzar día» para llegar a él.
              </p>
            )}
          </>
        )}
      </footer>
    </article>
  );
}
