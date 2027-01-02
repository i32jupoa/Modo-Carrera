/** Palmarés de clubes y de jugadores, y récords de la partida. */
import { useMemo, useState, type ReactNode } from "react";
import { ChevronDown, Medal, Search } from "lucide-react";
import { ClubCrest, clubName, MatchPanel } from "@/components/competition/CompetitionUi";
import { CompetitionLogo } from "@/components/CompetitionLogo";
import { leagueDisplayName } from "@/data/teams";
import {
  buildClubPalmares,
  buildPlayerPalmares,
  type PlayerPalmaresEntry,
  type SeasonArchive,
} from "@/lib/season/seasonHistory";
import {
  ClubTag,
  Face,
  formatTransferFee,
  HistoryList,
  HistoryNote,
  HistoryRow,
  plural,
  useMore,
} from "./HistoryPrimitives";

const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** "Liga · laliga" se guarda con el id de la liga: aquí se lee con su nombre. */
function readableTitle(raw: string) {
  const [kind, leagueId] = raw.split(" · ");
  if (!leagueId) return raw;
  return kind === "Liga" ? leagueDisplayName(leagueId) : `${kind} · ${leagueDisplayName(leagueId)}`;
}

function Toolbar({
  query,
  onQuery,
  placeholder,
  sort,
  onSort,
  options,
}: {
  query: string;
  onQuery: (value: string) => void;
  placeholder: string;
  sort: string;
  onSort: (value: string) => void;
  options: [value: string, label: string][];
}) {
  return (
    <div className="hs-filters">
      <label className="hs-search">
        <Search aria-hidden="true" />
        <input
          value={query}
          onChange={(event) => onQuery(event.target.value)}
          placeholder={placeholder}
          aria-label={placeholder}
        />
      </label>
      <label>
        Ordenar por
        <select value={sort} onChange={(event) => onSort(event.target.value)}>
          {options.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}

const CLUB_COLUMNS = [
  ["leagueTitles", "Liga"],
  ["domesticCupTitles", "Copa"],
  ["uclTitles", "ucl"],
  ["uelTitles", "uel"],
  ["ueclTitles", "uecl"],
  ["otherTitles", "Otros"],
] as const;

export function ClubsPalmaresTab({
  archives,
  myTeamId,
}: {
  archives: SeasonArchive[];
  myTeamId?: string;
}) {
  const entries = useMemo(() => buildClubPalmares(archives), [archives]);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("totalTitles");
  const rows = entries
    .filter((entry) => plain(clubName(entry.teamId)).includes(plain(query)))
    .sort((a, b) =>
      sort === "name"
        ? clubName(a.teamId).localeCompare(clubName(b.teamId))
        : Number(b[sort as "totalTitles"]) - Number(a[sort as "totalTitles"]) ||
          b.totalTitles - a.totalTitles ||
          clubName(a.teamId).localeCompare(clubName(b.teamId)),
    );
  const { visible, more } = useMore(rows, 25);
  return (
    <section className="cp-table">
      <header className="cp-table__head">
        <h2>Palmarés de clubes</h2>
        <span>Títulos ganados desde que empezó tu partida</span>
      </header>
      <Toolbar
        query={query}
        onQuery={setQuery}
        placeholder="Buscar club"
        sort={sort}
        onSort={setSort}
        options={[
          ["totalTitles", "Más títulos"],
          ["leagueTitles", "Más ligas"],
          ["domesticCupTitles", "Más copas"],
          ["uclTitles", "Más Champions"],
          ["name", "Nombre"],
        ]}
      />
      {visible.length ? (
        <div className="overflow-x-auto">
          <table className="min-w-[46rem]">
            <thead>
              <tr>
                <th className="w-12 pl-4 text-left">#</th>
                <th className="px-1 text-left">Club</th>
                {CLUB_COLUMNS.map(([key, label]) => (
                  <th key={key} className="w-16">
                    {label.startsWith("u") ? (
                      <CompetitionLogo competition={label} className="mx-auto h-5 w-5" />
                    ) : (
                      label
                    )}
                  </th>
                ))}
                <th className="w-16">Total</th>
                <th className="pr-5 text-right">Temporadas</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((entry, index) => (
                <tr
                  key={entry.teamId}
                  data-team={entry.teamId}
                  data-mine={entry.teamId === myTeamId || undefined}
                >
                  <td className="py-2 pl-4 pr-1">
                    <span className="cp-table__pos">{index + 1}</span>
                  </td>
                  <td className="px-1 py-1.5">
                    <span className="cp-table__team font-semibold">
                      <ClubTag id={entry.teamId} size={26} />
                    </span>
                  </td>
                  {CLUB_COLUMNS.map(([key]) => (
                    <td
                      key={key}
                      className={`text-center ${entry[key] ? "font-bold" : "text-muted-foreground/50"}`}
                    >
                      {entry[key] || "–"}
                    </td>
                  ))}
                  <td className="cp-table__pts hs-gold text-center">{entry.totalTitles}</td>
                  <td className="pr-5 text-right text-muted-foreground">
                    {entry.seasons.length > 3
                      ? `${entry.seasons.length} temporadas`
                      : entry.seasons.join(", ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <HistoryNote>
          {entries.length
            ? "Ningún club coincide con la búsqueda."
            : "Los campeones aparecerán aquí al cerrar tu primera temporada."}
        </HistoryNote>
      )}
      {more}
    </section>
  );
}

function PlayerRow({ player, index }: { player: PlayerPalmaresEntry; index: number }) {
  const honours = [
    ...player.topScorerSeasons.map((item) => ({
      name: `Máximo goleador (${plural(item.goals, "gol", "goles")})`,
      season: item.season,
    })),
    ...player.awards.map((award) => ({ name: award.category, season: award.season })),
    ...player.titles.map((title) => ({
      name: `${readableTitle(title.title)} con ${clubName(title.clubId)}`,
      season: title.season,
    })),
  ].sort((a, b) => b.season.localeCompare(a.season));
  const club = player.clubs[0]?.clubId;
  return (
    <details className="hs-player">
      <summary>
        <span className="hs-player__pos">{index + 1}</span>
        <Face id={player.playerId} name={player.playerName} size={40} />
        <span className="hs-row__main">
          <span className="hs-row__title">{player.playerName}</span>
          <span className="hs-row__detail">
            {club && <ClubTag id={club} size={16} />}
            {plural(player.seasonsPlayed, "temporada", "temporadas")}
          </span>
        </span>
        <span className="hs-player__stats">
          {[
            [player.careerGoals, "goles"],
            [player.careerAssists, "asist."],
            [player.titles.length, "títulos"],
            [player.awards.length, "premios"],
          ].map(([value, label]) => (
            <span key={label} data-zero={!value || undefined}>
              <b>{value}</b>
              <small>{label}</small>
            </span>
          ))}
        </span>
        <ChevronDown aria-hidden="true" className="hs-player__arrow" />
      </summary>
      <div className="hs-player__honours">
        {honours.length ? (
          <ul>
            {honours.map((item, i) => (
              <li key={i}>
                <b>{item.season}</b> {item.name}
              </li>
            ))}
          </ul>
        ) : (
          <p>Sin títulos ni premios todavía.</p>
        )}
      </div>
    </details>
  );
}

export function PlayersPalmaresTab({ archives }: { archives: SeasonArchive[] }) {
  const entries = useMemo(() => buildPlayerPalmares(archives), [archives]);
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("goals");
  const rows = useMemo(
    () =>
      entries
        .filter((player) => plain(player.playerName).includes(plain(query)))
        .sort((a, b) =>
          sort === "titles"
            ? b.titles.length - a.titles.length || b.awards.length - a.awards.length
            : sort === "awards"
              ? b.awards.length - a.awards.length || b.titles.length - a.titles.length
              : sort === "assists"
                ? b.careerAssists - a.careerAssists
                : b.careerGoals - a.careerGoals || a.playerName.localeCompare(b.playerName),
        ),
    [entries, query, sort],
  );
  const { visible, more } = useMore(rows, 25);
  return (
    <MatchPanel
      title="Palmarés de jugadores"
      detail="Pulsa un jugador para ver sus títulos y premios"
    >
      <Toolbar
        query={query}
        onQuery={setQuery}
        placeholder="Buscar jugador"
        sort={sort}
        onSort={setSort}
        options={[
          ["goals", "Más goles"],
          ["assists", "Más asistencias"],
          ["titles", "Más títulos"],
          ["awards", "Más premios"],
        ]}
      />
      {visible.map((player, index) => (
        <PlayerRow key={player.playerId ?? player.playerName} player={player} index={index} />
      ))}
      {!visible.length && (
        <HistoryNote>
          {entries.length
            ? "Ningún jugador coincide con la búsqueda."
            : "Los goles, títulos y premios de cada jugador se acumulan al cerrar temporadas."}
        </HistoryNote>
      )}
      {more}
    </MatchPanel>
  );
}

type Best = {
  playerId?: string | null;
  name: string;
  clubId?: string | null;
  note: string;
  value: ReactNode;
};

/** Los cinco primeros de una marca. */
function RecordBoard({ title, rows, club }: { title: string; rows: Best[]; club?: boolean }) {
  return (
    <MatchPanel as="h3" icon={<Medal aria-hidden="true" className="hs-head-icon" />} title={title}>
      {rows.length ? (
        <HistoryList>
          {rows.map((row, index) => (
            <HistoryRow
              key={index}
              tone={index === 0 ? "gold" : undefined}
              lead={
                club ? (
                  <ClubCrest id={row.clubId ?? ""} size={34} />
                ) : (
                  <Face id={row.playerId} name={row.name} size={38} />
                )
              }
              title={row.name}
              detail={
                <>
                  {!club && row.clubId && <ClubTag id={row.clubId} size={16} />} {row.note}
                </>
              }
              value={row.value}
            />
          ))}
        </HistoryList>
      ) : (
        <HistoryNote>Sin datos guardados todavía.</HistoryNote>
      )}
    </MatchPanel>
  );
}

const top = <T,>(items: T[], value: (item: T) => number) =>
  items
    .filter((item) => value(item) > 0)
    .sort((a, b) => value(b) - value(a))
    .slice(0, 5);

export function HistoricalRecordsTab({ archives }: { archives: SeasonArchive[] }) {
  const boards = useMemo(() => {
    const seasons = archives.flatMap((archive) =>
      (archive.playerSeasonRecords ?? []).map((record) => ({ ...record, season: archive.season })),
    );
    const transfers = archives.flatMap((archive) =>
      (archive.seasonTransfers ?? archive.featuredTransfers ?? []).map((transfer) => ({
        ...transfer,
        season: archive.season,
      })),
    );
    const tables = archives.flatMap((archive) =>
      archive.leagues.flatMap((league) =>
        league.table.map((row) => ({ ...row, leagueId: league.leagueId, season: archive.season })),
      ),
    );
    const players = buildPlayerPalmares(archives);
    const clubs = buildClubPalmares(archives);
    const seasonRow = (key: "goals" | "assists") =>
      top(seasons, (item) => item[key]).map((item) => ({
        playerId: item.playerId,
        name: item.playerName,
        clubId: item.clubId,
        note: item.season,
        value: item[key],
      }));
    const careerRow = (value: (player: PlayerPalmaresEntry) => number) =>
      top(players, value).map((player) => ({
        playerId: player.playerId,
        name: player.playerName,
        clubId: player.clubs[0]?.clubId,
        note: plural(player.seasonsPlayed, "temporada", "temporadas"),
        value: value(player),
      }));
    return [
      { title: "Goles en una temporada", rows: seasonRow("goals") },
      { title: "Asistencias en una temporada", rows: seasonRow("assists") },
      { title: "Máximos goleadores históricos", rows: careerRow((player) => player.careerGoals) },
      {
        title: "Jugadores más laureados",
        rows: careerRow((player) => player.titles.length + player.awards.length),
      },
      {
        title: "Traspasos más caros",
        rows: top(transfers, (item) => item.fee).map((item) => ({
          playerId: item.playerId,
          name: item.playerName,
          clubId: item.toClubId,
          note: item.season,
          value: formatTransferFee(item.fee, item.type),
        })),
      },
      {
        title: "Clubes con más títulos",
        club: true,
        rows: top(clubs, (entry) => entry.totalTitles).map((entry) => ({
          clubId: entry.teamId,
          name: clubName(entry.teamId),
          note: plural(entry.seasons.length, "temporada con títulos", "temporadas con títulos"),
          value: entry.totalTitles,
        })),
      },
      {
        title: "Más puntos en una liga",
        club: true,
        rows: top(tables, (row) => row.points).map((row) => ({
          clubId: row.teamId,
          name: clubName(row.teamId),
          note: `${leagueDisplayName(row.leagueId)} · ${row.season}`,
          value: row.points,
        })),
      },
      {
        title: "Más goles en una liga",
        club: true,
        rows: top(tables, (row) => row.gf).map((row) => ({
          clubId: row.teamId,
          name: clubName(row.teamId),
          note: `${leagueDisplayName(row.leagueId)} · ${row.season}`,
          value: row.gf,
        })),
      },
    ];
  }, [archives]);
  if (!archives.length)
    return (
      <p className="cp-empty">
        Los récords de la partida empiezan a contar al cerrar tu primera temporada.
      </p>
    );
  return (
    <div className="hs-boards">
      {boards.map((board) => (
        <RecordBoard key={board.title} {...board} />
      ))}
    </div>
  );
}
