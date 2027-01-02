import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "@tanstack/react-router";
import { CalendarDays, Trophy } from "lucide-react";
import { LEAGUES_BY_COUNTRY, overall, type Team } from "@/data/teams";
import type { SaveGame } from "@/lib/store";
import { getTeamFormsForCompetition } from "@/lib/teamForm";
import { CountryFlag } from "@/components/CountryFlag";
import { LeagueLogo } from "@/components/LeagueLogo";
import { TeamForm } from "@/components/TeamForm";
import { ClubCrest } from "@/components/competition/CompetitionUi";
import { OvrBadge } from "@/components/squad/SquadList";
import { byName, countryLeagues, leagueClubs, leagueInfo } from "./clubUtils";

/** Países con sus ligas: el elegido se despliega. En móvil, un selector. */
export function LeagueRail({
  save,
  value,
  onChange,
}: {
  save: SaveGame;
  value: string;
  onChange: (leagueId: string) => void;
}) {
  const listRef = useRef<HTMLUListElement>(null);
  const country = leagueInfo(value).country;
  const [open, setOpen] = useState<string | null>(country ?? null);
  const countries = useMemo(() => {
    const mine = leagueInfo(save.myLeague).country;
    return Object.entries(LEAGUES_BY_COUNTRY)
      .sort(([a], [b]) => Number(b === mine) - Number(a === mine))
      .map(([name, leagues]) => [name, countryLeagues(save, leagues)] as const);
  }, [save]);

  // Al llegar desde la búsqueda o desde un club, su país queda abierto y a la vista.
  useEffect(() => {
    setOpen(country ?? null);
    const list = listRef.current;
    const item = [...(list?.querySelectorAll<HTMLElement>("[data-country]") ?? [])].find(
      (row) => row.dataset.country === country,
    );
    if (!list || !item) return;
    const top = item.offsetTop;
    if (top < list.scrollTop || top + item.offsetHeight > list.scrollTop + list.clientHeight)
      list.scrollTop = top - 40;
  }, [country]);

  return (
    <nav className="cl-rail" aria-label="Países y ligas">
      <label className="cl-rail__select">
        Liga
        <select value={value} onChange={(event) => onChange(event.target.value)}>
          {countries.map(([name, leagues]) => (
            <optgroup key={name} label={name}>
              {leagues.map((league) => (
                <option key={league.id} value={league.id}>
                  {league.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </label>
      <ul ref={listRef}>
        {countries.map(([name, leagues]) => {
          const single = leagues.length === 1;
          const expanded = open === name;
          return (
            <li key={name} data-country={name} data-open={expanded || undefined}>
              <button
                type="button"
                aria-expanded={single ? undefined : expanded}
                aria-current={single && leagues[0].id === value ? "true" : undefined}
                onClick={() => {
                  if (single) onChange(leagues[0].id);
                  else setOpen(expanded ? null : name);
                }}
              >
                <CountryFlag country={name} size="md" />
                <span>{name}</span>
                <small>{single ? leagues[0].name : `${leagues.length} ligas`}</small>
              </button>
              {!single && expanded && (
                <div>
                  {leagues.map((league) => (
                    <button
                      key={league.id}
                      type="button"
                      aria-current={league.id === value ? "true" : undefined}
                      onClick={() => onChange(league.id)}
                    >
                      <LeagueLogo league={league.name} size="sm" />
                      <span>{league.name}</span>
                    </button>
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

type Sort = "name" | "overall" | "att" | "mid" | "def";

/** Los clubes de una liga, uno por fila. */
export function LeagueClubs({
  save,
  leagueId,
  onOpen,
}: {
  save: SaveGame;
  leagueId: string;
  onOpen: (team: Team) => void;
}) {
  const [sort, setSort] = useState<Sort>("name");
  const league = leagueInfo(leagueId);
  const forms = useMemo(() => getTeamFormsForCompetition(save, 5, "league"), [save]);
  const rows = useMemo(
    () => leagueClubs(save, leagueId).map((team) => ({ team, ovr: overall(team) })),
    [save, leagueId],
  );
  const sorted = [...rows].sort(
    (a, b) =>
      (sort === "overall" ? b.ovr - a.ovr : sort === "name" ? 0 : b.team[sort] - a.team[sort]) ||
      byName(a.team, b.team),
  );
  const best = {
    att: Math.max(0, ...rows.map((row) => row.team.att)),
    mid: Math.max(0, ...rows.map((row) => row.team.mid)),
    def: Math.max(0, ...rows.map((row) => row.team.def)),
  };
  const heading = (key: Sort, label: string, className = "") => (
    <th
      className={className}
      aria-sort={sort === key ? (key === "name" ? "ascending" : "descending") : undefined}
    >
      <button type="button" data-active={sort === key || undefined} onClick={() => setSort(key)}>
        {label}
      </button>
    </th>
  );

  return (
    <section className="cp-table cl-league">
      <header className="cl-league__head">
        <span className="cp-emblem cl-league__logo" data-plate="light">
          {league.playable ? (
            <LeagueLogo key={leagueId} league={league.name} size="lg" />
          ) : (
            <CountryFlag country={league.country} size="md" />
          )}
        </span>
        <div className="min-w-0">
          <h2>{league.name}</h2>
          <p>
            <CountryFlag country={league.country} size="xs" /> {league.country} · {rows.length}{" "}
            {rows.length === 1 ? "club" : "clubes"}
            {!league.playable && (rows.length === 1 ? " que ha descendido" : " que han descendido")}
          </p>
        </div>
        {league.playable && (
          <div className="cl-league__links">
            <Link
              to="/standings"
              search={{ league: leagueId }}
              className="ct-btn ct-btn--ghost ct-btn--sm"
            >
              <Trophy className="h-3.5 w-3.5" /> Clasificación
            </Link>
            <Link
              to="/fixtures"
              search={{ league: leagueId }}
              className="ct-btn ct-btn--ghost ct-btn--sm"
            >
              <CalendarDays className="h-3.5 w-3.5" /> Jornadas
            </Link>
          </div>
        )}
      </header>
      <div className="overflow-x-auto">
        <table className="cl-clubs">
          <thead>
            <tr>
              {heading("name", "Club", "text-left")}
              {heading("att", "Ataque", "cl-clubs__line")}
              {heading("mid", "Medio", "cl-clubs__line")}
              {heading("def", "Defensa", "cl-clubs__line")}
              <th className="cl-clubs__form">Forma</th>
              {heading("overall", "Media")}
            </tr>
          </thead>
          <tbody>
            {sorted.map(({ team, ovr }) => (
              <tr
                key={team.id}
                data-team={team.id}
                data-mine={team.id === save.myTeamId || undefined}
                onClick={() => onOpen(team)}
              >
                <td>
                  <button
                    type="button"
                    className="cl-clubs__name"
                    onClick={(event) => (event.stopPropagation(), onOpen(team))}
                  >
                    <ClubCrest id={team.id} size={38} />
                    <span className="min-w-0">
                      <span className="cp-table__team">{team.name}</span>
                      <small>
                        {team.id === save.myTeamId ? `${team.city} · Tu equipo` : team.city}
                      </small>
                    </span>
                  </button>
                </td>
                {(["att", "mid", "def"] as const).map((key) => (
                  <td key={key} className="cl-clubs__line">
                    <span className="cl-bar" data-best={team[key] === best[key] || undefined}>
                      <b>{team[key]}</b>
                      <i style={{ ["--v" as string]: `${strength(team[key])}%` }} />
                    </span>
                  </td>
                ))}
                <td className="cl-clubs__form">
                  <TeamForm results={forms.get(team.id) ?? []} />
                </td>
                <td className="text-center">
                  <OvrBadge value={ovr} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** De 45 a 95, que es donde se mueven los equipos: así se ven las diferencias. */
export const strength = (value: number) => Math.max(4, Math.min(100, (value - 45) * 2));
