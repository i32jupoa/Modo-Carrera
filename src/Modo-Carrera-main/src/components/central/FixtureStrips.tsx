import { Link } from "@tanstack/react-router";
import { CalendarDays, ChevronRight, History } from "lucide-react";
import { TeamLogo } from "@/components/TeamLogo";
import { teamById } from "@/data/teams";
import type { Fixture } from "@/lib/season";
import type { SaveGame } from "@/lib/store";
import { CentralCard, OutcomePill } from "./CentralCard";
import {
  compOf,
  COMP_NAME,
  fixtureDateIso,
  formatDayMonth,
  formatShortDate,
  leagueNameOf,
  outcomeFor,
  roundLabel,
} from "./centralUtils";

function Crest({ teamId, size }: { teamId: string; size: number }) {
  const team = teamById(teamId);
  return <TeamLogo teamName={team.name} leagueName={leagueNameOf(team.league)} size={size} />;
}

/** Últimos resultados del usuario en todas las competiciones, como tarjetas. */
export function RecentResults({
  save,
  results,
  nextFixture,
  currentDate,
  onOpen,
}: {
  save: SaveGame;
  results: Fixture[];
  nextFixture: Fixture | null;
  currentDate: string;
  onOpen: (fixture: Fixture) => void;
}) {
  const myId = save.myTeamId;
  return (
    <CentralCard
      icon={History}
      title="Últimos resultados"
      subtitle={results.length ? "Pulsa un partido para ver sus estadísticas" : undefined}
      className="ct-reveal"
      style={{ ["--i" as string]: 3 }}
      action={
        <Link to="/fixtures" search={{ league: "", team: "" }} className="ct-link">
          Jornadas <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      }
    >
      {results.length === 0 ? (
        <div className="ct-empty">
          <span className="ct-empty__icon" aria-hidden="true">
            <History className="h-5 w-5" />
          </span>
          <div>
            <p className="ct-empty__title">Todavía no has jugado ningún partido</p>
            {nextFixture && (
              <p className="ct-empty__text">
                Tu debut:{" "}
                {
                  teamById(nextFixture.homeId === myId ? nextFixture.awayId : nextFixture.homeId)
                    .name
                }{" "}
                · {formatShortDate(fixtureDateIso(save, nextFixture, currentDate))}
              </p>
            )}
          </div>
        </div>
      ) : (
        <ol className="ct-results">
          {results.map((fixture) => {
            const outcome = outcomeFor(fixture, myId);
            const comp = compOf(fixture);
            const iso = fixtureDateIso(save, fixture, "");
            return (
              <li key={fixture.id}>
                <button
                  type="button"
                  className="ct-result"
                  data-c={comp}
                  onClick={() => onOpen(fixture)}
                  aria-label={`${teamById(fixture.homeId).name} ${fixture.result?.homeGoals} - ${fixture.result?.awayGoals} ${teamById(fixture.awayId).name}`}
                >
                  <span className="ct-result__top">
                    <span className="ct-result__comp">
                      {comp === "league" ? roundLabel(fixture) : COMP_NAME[comp]}
                    </span>
                    {outcome && <OutcomePill outcome={outcome} size="sm" />}
                  </span>
                  <span className="ct-result__score">
                    <Crest teamId={fixture.homeId} size={30} />
                    <span className="ct-result__goals">
                      {fixture.result?.homeGoals}
                      <span aria-hidden="true">–</span>
                      {fixture.result?.awayGoals}
                    </span>
                    <Crest teamId={fixture.awayId} size={30} />
                  </span>
                  <span className="ct-result__meta">
                    {fixture.homeId === myId ? "En casa" : "Fuera"}
                    {iso && ` · ${formatDayMonth(iso)}`}
                  </span>
                </button>
              </li>
            );
          })}
        </ol>
      )}
    </CentralCard>
  );
}

/** Los partidos que vienen después del próximo, enlazados al calendario. */
export function UpcomingFixtures({
  save,
  fixtures,
  currentDate,
}: {
  save: SaveGame;
  fixtures: Fixture[];
  currentDate: string;
}) {
  if (fixtures.length === 0) return null;
  const myId = save.myTeamId;
  return (
    <CentralCard
      icon={CalendarDays}
      title="Próximos partidos"
      className="ct-reveal"
      style={{ ["--i" as string]: 4 }}
      action={
        <Link to="/calendar" className="ct-link">
          Calendario <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      }
    >
      <ol className="ct-upcoming">
        {fixtures.map((fixture) => {
          const comp = compOf(fixture);
          const iso = fixtureDateIso(save, fixture, currentDate);
          const isHome = fixture.homeId === myId;
          const rival = teamById(isHome ? fixture.awayId : fixture.homeId);
          return (
            <li key={fixture.id}>
              <Link
                to="/calendar"
                search={{ ver: iso }}
                className="ct-upcoming__item"
                data-c={comp}
              >
                <span className="ct-upcoming__date">{formatShortDate(iso)}</span>
                <Crest teamId={rival.id} size={26} />
                <span className="min-w-0">
                  <span className="ct-upcoming__rival">{rival.name}</span>
                  <span className="ct-upcoming__meta">
                    {isHome ? "En casa" : "Fuera"} ·{" "}
                    {comp === "league" ? roundLabel(fixture) : COMP_NAME[comp]}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </CentralCard>
  );
}
