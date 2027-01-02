import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Search, X } from "lucide-react";
import { getAllTeamsIncludingPool, LEAGUES, overall, type Team } from "@/data/teams";
import { usePlayersStore, type FcPlayer } from "@/store/playersStore";
import { isPoolTeamId } from "@/lib/leagueFormats/poolClubs";
import { resolveCurrentPlayerClub } from "@/lib/playerClub";
import { formatPositionLabel } from "@/lib/positions";
import { CountryFlag } from "@/components/CountryFlag";
import { LeagueLogo } from "@/components/LeagueLogo";
import { PlayerFace } from "@/components/PlayerFace";
import { ClubCrest } from "@/components/competition/CompetitionUi";
import { OvrBadge } from "@/components/squad/SquadList";
import { posShort } from "@/components/squad/squadUtils";
import { byName, leagueInfo, norm } from "./clubUtils";

/** "POR" en vez de "GK", como en el resto de listas. */
const positionOf = (player: FcPlayer) => posShort(formatPositionLabel(player.Position));

/** Buscador de ligas, clubes y jugadores de todo el juego. */
export function ClubSearch({
  onLeague,
  onTeam,
  onPlayer,
}: {
  onLeague: (leagueId: string) => void;
  onTeam: (team: Team) => void;
  /** Con su club actual; null si es agente libre. */
  onPlayer: (player: FcPlayer, club: Team | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const currentDate = usePlayersStore((s) => s.currentDate);
  const playerStats = usePlayersStore((s) => s.stats);
  const q = norm(query.trim());

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [open]);

  const rawPlayers = useMemo<FcPlayer[]>(() => {
    try {
      return (usePlayersStore.getState().getRawPlayers?.() ?? []) as FcPlayer[];
    } catch (error) {
      console.error("No se pudo preparar la búsqueda de jugadores.", error);
      return [];
    }
    // Las medias cambian al avanzar de día.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerStats, currentDate]);

  const results = useMemo(() => {
    if (q.length < 2) return null;
    return {
      leagues: Object.values(LEAGUES)
        .filter((league) => norm(league.name).includes(q) || norm(league.country).includes(q))
        .slice(0, 5),
      teams: getAllTeamsIncludingPool()
        // Los clubes de divisiones no jugables entran al ascender.
        .filter((team) => !isPoolTeamId(team.id) || LEAGUES[team.league])
        .filter((team) =>
          [team.name, team.short ?? "", team.city].some((text) => norm(text).includes(q)),
        )
        // Primero los que empiezan así; dentro, por orden alfabético.
        .sort(
          (a, b) =>
            Number(norm(b.name).startsWith(q)) - Number(norm(a.name).startsWith(q)) || byName(a, b),
        )
        .slice(0, 12),
      players:
        q.length < 3
          ? []
          : rawPlayers
              .filter((player) => norm(player.Name).includes(q))
              .sort((a, b) => b.OVR - a.OVR)
              .slice(0, 10)
              .map((player) => ({
                player,
                club: resolveCurrentPlayerClub(String(player.ID), player),
              })),
    };
  }, [q, rawPlayers]);

  const pick = (action: () => void) => {
    setQuery("");
    setOpen(false);
    action();
  };
  const option = (
    key: string | number,
    action: () => void,
    icon: ReactNode,
    title: string,
    detail: ReactNode,
    aside: ReactNode,
  ) => (
    <button key={key} type="button" className="cl-found" onClick={() => pick(action)}>
      {icon}
      <span className="min-w-0 flex-1">
        <b>{title}</b>
        <small>{detail}</small>
      </span>
      {aside}
    </button>
  );
  const empty =
    results && !results.leagues.length && !results.teams.length && !results.players.length;

  return (
    <div
      ref={rootRef}
      className="sq-search cl-search"
      onKeyDown={(event) => {
        if (event.key === "Escape") setOpen(false);
        // Intro abre el primer resultado.
        if (event.key === "Enter" && (event.target as HTMLElement).tagName === "INPUT")
          rootRef.current?.querySelector<HTMLButtonElement>(".cl-found")?.click();
      }}
    >
      <Search aria-hidden="true" />
      <input
        value={query}
        onChange={(event) => {
          setQuery(event.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        placeholder="Busca un club, un jugador, una liga o un país"
        aria-label="Buscar club, jugador, liga o país"
        autoComplete="off"
      />
      {query && (
        <button type="button" onClick={() => setQuery("")} aria-label="Limpiar búsqueda">
          <X aria-hidden="true" />
        </button>
      )}
      {open && results && (
        <div className="cl-results">
          {empty && <p>No hay nada con ese nombre.</p>}
          {results.teams.length > 0 && (
            <section>
              <h3>Clubes</h3>
              {results.teams.map((team) =>
                option(
                  team.id,
                  () => onTeam(team),
                  <ClubCrest id={team.id} size={30} />,
                  team.name,
                  leagueInfo(team.league).name,
                  <OvrBadge value={overall(team)} size="sm" />,
                ),
              )}
            </section>
          )}
          {results.leagues.length > 0 && (
            <section>
              <h3>Ligas</h3>
              {results.leagues.map((league) =>
                option(
                  league.id,
                  () => onLeague(league.id),
                  <LeagueLogo league={league.name} size="md" />,
                  league.name,
                  league.country,
                  <CountryFlag country={league.country} size="sm" />,
                ),
              )}
            </section>
          )}
          {results.players.length > 0 && (
            <section>
              <h3>Jugadores</h3>
              {results.players.map(({ player, club }) =>
                option(
                  player.ID,
                  () => onPlayer(player, club.team),
                  <PlayerFace name={player.Name} image={player.card} size={32} />,
                  player.Name,
                  `${positionOf(player)} · ${club.teamName}`,
                  <OvrBadge value={Math.round(player.OVR)} size="sm" />,
                ),
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
