import { useMemo, useState } from "react";
import { overall, findTeamByName, type Team } from "@/data/teams";
import { getClubExtra } from "@/data/clubExtras";
import { getCurrentSaveId } from "@/lib/savedGames";
import type { SaveGame } from "@/lib/store";
import { clubCabinet, seasonTitles } from "@/lib/season/archiveTitles";
import { listSeasonArchives } from "@/lib/season/seasonHistory";
import { MatchStatsModal } from "@/components/MatchStatsModal";
import { PlayerFace } from "@/components/PlayerFace";
import { FixtureRow } from "@/components/competition/FixtureRow";
import { ClubCrest, MatchPanel } from "@/components/competition/CompetitionUi";
import { TrophyCabinet } from "@/components/history/CareerPanel";
import { HistoryNote } from "@/components/history/HistoryPrimitives";
import type { SquadRow } from "@/components/squad/squadUtils";
import type { Fixture } from "@/lib/season";
import { clubMatches, leagueInfo } from "./clubUtils";
import { strength } from "./LeagueExplorer";

const number = new Intl.NumberFormat("es-ES");

/** «Club»: cómo llega, sus números, el estadio, sus rivales y su palmarés. */
export function ClubOverview({
  save,
  team,
  rows,
  onOpenTeam,
  onOpenPlayer,
}: {
  save: SaveGame;
  team: Team;
  rows: SquadRow[];
  onOpenTeam: (team: Team) => void;
  onOpenPlayer: (id: string) => void;
}) {
  const [fixture, setFixture] = useState<Fixture | null>(null);
  const { played, next } = useMemo(() => clubMatches(save, team), [save, team]);
  const mine = team.id === save.myTeamId;
  const cabinet = useMemo(() => {
    const saveId = getCurrentSaveId();
    const won = (saveId ? listSeasonArchives(saveId) : [])
      .flatMap(seasonTitles)
      .filter((title) => title.teamId === team.id);
    return clubCabinet({ name: team.name, league: leagueInfo(team.league).parent }, won);
  }, [team]);
  const extra = getClubExtra(team.name);
  const best = (value: (row: SquadRow) => number) => {
    const top = [...rows].sort((a, b) => value(b) - value(a))[0];
    return top && value(top) > 0 ? { row: top, value: value(top) } : null;
  };
  const leaders = [
    { label: "Mejor jugador", item: best((row) => row.ovr), unit: "de media" },
    { label: "Máximo goleador", item: best((row) => row.goals), unit: "goles" },
    { label: "Máximo asistente", item: best((row) => row.assists), unit: "asistencias" },
    { label: "Más utilizado", item: best((row) => row.apps), unit: "partidos" },
  ];
  const rivals = [extra?.rival1, extra?.rival2].filter((name): name is string => Boolean(name));

  return (
    <div className="cp-stack">
      <div className="cp-layout" data-side="">
        <div className="cp-stack">
          <MatchPanel
            title="Últimos partidos"
            detail="Todas las competiciones"
            aside={played.length ? "Pulsa un partido para ver su ficha" : undefined}
          >
            {played.length ? (
              played
                .slice(0, 6)
                .map((match) => (
                  <FixtureRow
                    key={match.fixture.id}
                    fixture={match.fixture}
                    myTeamId={team.id}
                    showMine={false}
                    label={match.competition}
                    onOpen={setFixture}
                  />
                ))
            ) : (
              <HistoryNote>Todavía no ha jugado ningún partido esta temporada.</HistoryNote>
            )}
          </MatchPanel>
          {next.length > 0 && (
            <MatchPanel title="Próximos partidos de liga">
              {next.slice(0, 4).map((match) => (
                <FixtureRow
                  key={match.fixture.id}
                  fixture={match.fixture}
                  myTeamId={team.id}
                  showMine={false}
                  label={`Jornada ${match.fixture.matchday}`}
                />
              ))}
            </MatchPanel>
          )}
        </div>

        <aside className="cp-side">
          <MatchPanel title="Fuerza del equipo" aside={<b>{overall(team)} de media</b>}>
            <dl className="cl-strength">
              {(
                [
                  ["Ataque", team.att],
                  ["Medio", team.mid],
                  ["Defensa", team.def],
                ] as const
              ).map(([label, value]) => (
                <div key={label} className="cl-bar">
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                  <i style={{ ["--v" as string]: `${strength(value)}%` }} />
                </div>
              ))}
            </dl>
          </MatchPanel>
          <MatchPanel title="Nombres propios">
            <div>
              {leaders.map(({ label, item, unit }) =>
                item ? (
                  <button
                    key={label}
                    type="button"
                    className="hs-row cl-row"
                    onClick={() => onOpenPlayer(item.row.id)}
                  >
                    <PlayerFace name={item.row.p.Name} image={item.row.p.card} size={38} />
                    <span className="hs-row__main">
                      <span className="hs-row__kicker">{label}</span>
                      <span className="hs-row__title">{item.row.p.Name}</span>
                    </span>
                    <span className="hs-row__value">
                      {item.value}
                      <small>{unit}</small>
                    </span>
                  </button>
                ) : null,
              )}
            </div>
          </MatchPanel>
          {extra && (
            <MatchPanel title="El club">
              <dl className="cl-facts">
                <div>
                  <dt>Estadio</dt>
                  <dd>{extra.stadium}</dd>
                </div>
                {extra.capacity > 0 && (
                  <div>
                    <dt>Capacidad</dt>
                    <dd>{number.format(extra.capacity)}</dd>
                  </div>
                )}
                {team.city && (
                  <div>
                    <dt>Ciudad</dt>
                    <dd>{team.city}</dd>
                  </div>
                )}
                {rivals.length > 0 && (
                  <div>
                    <dt>Rivales</dt>
                    <dd>
                      {rivals.map((name) => {
                        const rival = findTeamByName(name);
                        return rival ? (
                          <button key={name} type="button" onClick={() => onOpenTeam(rival)}>
                            <ClubCrest id={rival.id} size={22} /> {rival.name}
                          </button>
                        ) : (
                          <span key={name}>{name}</span>
                        );
                      })}
                    </dd>
                  </div>
                )}
              </dl>
            </MatchPanel>
          )}
        </aside>
      </div>
      <TrophyCabinet {...cabinet} title="Palmarés" mine={mine} />
      <MatchStatsModal fixture={fixture} onClose={() => setFixture(null)} />
    </div>
  );
}
