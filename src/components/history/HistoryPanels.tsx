/** Una temporada archivada: resumen, premios, once, mercado y retirados. */
import { useMemo, useState } from "react";
import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Award,
  Search,
  Star,
  Trophy,
} from "lucide-react";
import { leagueDisplayName } from "@/data/teams";
import {
  ClubCrest,
  clubName,
  CompetitionEmpty,
  MatchGroup,
  MatchPanel,
} from "@/components/competition/CompetitionUi";
import { myTitles, seasonTitles, TITLE_GROUPS } from "@/lib/season/archiveTitles";
import {
  getSeasonArchiveAwards,
  type ArchivedSeasonTransfer,
  type SeasonArchive,
} from "@/lib/season/seasonHistory";
import { TitleChips } from "./CareerPanel";
import { HistoryEleven } from "./HistoryEleven";
import {
  ClubTag,
  Face,
  formatMillions,
  formatTransferFee,
  HistoryList,
  HistoryNote,
  HistoryRow,
  longDate,
  plural,
  TitleLogo,
  transferTypeLabel,
  useMore,
} from "./HistoryPrimitives";

/** Archivos anteriores a guardar el mercado completo: solo los destacados. */
function transfersOf(archive: SeasonArchive): ArchivedSeasonTransfer[] {
  return archive.seasonTransfers ?? archive.featuredTransfers ?? [];
}

/** La temporada del club del usuario, en una franja. */
function MySeason({ archive }: { archive: SeasonArchive }) {
  const { myTeamId, financeSummary: money } = archive;
  if (!myTeamId) return null;
  const row = archive.leagues
    .find((league) => league.leagueId === archive.myLeague)
    ?.table.find((item) => item.teamId === myTeamId);
  const position = row?.position ?? archive.myFinalPosition;
  const titles = myTitles(archive);
  const stats: [label: string, value: string][] = [
    ["Puesto en liga", position ? `${position}.º` : "—"],
    ...(row
      ? ([
          ["Puntos", String(row.points)],
          ["G-E-P", `${row.won}-${row.drawn}-${row.lost}`],
          ["Goles", `${row.gf}:${row.ga}`],
        ] as [string, string][])
      : []),
    ...(money
      ? ([
          ["Ingresos", formatMillions(money.annualRevenue)],
          ["Presupuesto al cierre", formatMillions(money.nextBudget)],
        ] as [string, string][])
      : []),
  ];
  return (
    <section className="hs-mine">
      <div className="hs-mine__club">
        <ClubCrest id={myTeamId} size={60} />
        <div className="min-w-0">
          <p className="ct-eyebrow">Tu temporada {archive.season}</p>
          <h2>{clubName(myTeamId)}</h2>
          <p>
            {archive.myLeague ? leagueDisplayName(archive.myLeague) : "Liga"}
            {money?.promoted ? " · Ascenso" : money?.relegated ? " · Descenso" : ""}
          </p>
        </div>
      </div>
      <dl>
        {stats.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="hs-mine__titles" data-empty={!titles.length || undefined}>
        <Trophy aria-hidden="true" />
        {titles.length ? <TitleChips titles={titles} /> : "Temporada sin títulos"}
      </div>
    </section>
  );
}

export function SeasonOverviewPanel({ archive }: { archive: SeasonArchive }) {
  const titles = useMemo(() => {
    const mineFirst = (leagueId?: string) => Number(leagueId === archive.myLeague);
    return seasonTitles(archive).sort((a, b) => mineFirst(b.leagueId) - mineFirst(a.leagueId));
  }, [archive]);
  const awards = getSeasonArchiveAwards(archive);
  const transfers = [...transfersOf(archive)].sort((a, b) => b.fee - a.fee).slice(0, 6);
  const moves = [
    {
      title: "Ascensos",
      rows: archive.promotions ?? [],
      icon: <ArrowUpRight aria-hidden="true" className="h-4 w-4 text-emerald-400" />,
      empty: "No hubo ascensos entre ligas del juego.",
    },
    {
      title: "Descensos",
      rows: archive.relegations ?? [],
      icon: <ArrowDownRight aria-hidden="true" className="h-4 w-4 text-destructive" />,
      empty: "No hubo descensos entre ligas del juego.",
    },
  ];
  return (
    <div className="cp-stack">
      <MySeason archive={archive} />
      <MatchPanel
        icon={<Trophy aria-hidden="true" className="hs-head-icon" />}
        title="Campeones"
        detail={archive.season}
        aside={plural(titles.length, "título", "títulos")}
      >
        {titles.length === 0 && <HistoryNote>No hay campeones guardados.</HistoryNote>}
        {TITLE_GROUPS.map((group) => {
          const rows = titles.filter((title) => title.group === group.id);
          if (!rows.length) return null;
          return (
            <MatchGroup key={group.id} title={group.label}>
              <HistoryList columns={3}>
                {rows.map((title) => (
                  <HistoryRow
                    key={`${title.key}-${title.teamId}`}
                    mine={title.teamId === archive.myTeamId}
                    lead={<TitleLogo title={title} className="h-9 w-9" />}
                    kicker={title.name}
                    title={<ClubTag id={title.teamId} size={22} />}
                  />
                ))}
              </HistoryList>
            </MatchGroup>
          );
        })}
      </MatchPanel>
      <div className="hs-pair">
        <MatchPanel
          icon={<Award aria-hidden="true" className="hs-head-icon" />}
          title="Premios de la temporada"
        >
          {awards.length ? (
            <HistoryList>
              {awards.slice(0, 6).map((award) => (
                <HistoryRow
                  key={award.category}
                  lead={<Face id={award.playerId} name={award.playerName} />}
                  kicker={award.category}
                  title={award.playerName}
                />
              ))}
            </HistoryList>
          ) : (
            <HistoryNote>No se guardaron premios individuales.</HistoryNote>
          )}
        </MatchPanel>
        <MatchPanel title="Fichajes más caros">
          {transfers.length ? (
            <HistoryList>
              {transfers.map((transfer) => (
                <HistoryRow
                  key={transfer.id}
                  mine={
                    Boolean(archive.myTeamId) &&
                    [transfer.fromClubId, transfer.toClubId].includes(archive.myTeamId!)
                  }
                  lead={<Face id={transfer.playerId} name={transfer.playerName} />}
                  title={transfer.playerName}
                  detail={<Route from={transfer.fromClubId} to={transfer.toClubId} />}
                  value={formatTransferFee(transfer.fee, transfer.type)}
                />
              ))}
            </HistoryList>
          ) : (
            <HistoryNote>No hay fichajes guardados.</HistoryNote>
          )}
        </MatchPanel>
        {moves.map((move) => (
          <MatchPanel
            key={move.title}
            icon={move.icon}
            title={move.title}
            aside={move.rows.length || undefined}
          >
            {move.rows.length ? (
              <HistoryList>
                {move.rows.map((row) => (
                  <HistoryRow
                    key={`${row.teamId}-${row.toLeague}`}
                    mine={row.teamId === archive.myTeamId}
                    lead={<ClubCrest id={row.teamId} size={32} />}
                    title={clubName(row.teamId)}
                    detail={`De ${leagueDisplayName(row.fromLeague)} a ${leagueDisplayName(row.toLeague)}`}
                  />
                ))}
              </HistoryList>
            ) : (
              <HistoryNote>{move.empty}</HistoryNote>
            )}
          </MatchPanel>
        ))}
      </div>
    </div>
  );
}

/** "Club A → Club B" con sus escudos. */
function Route({ from, to }: { from: string | null; to: string }) {
  return (
    <span className="hs-route">
      <ClubTag id={from} size={16} empty="Agente libre" />
      <ArrowRight aria-label="a" />
      <ClubTag id={to} size={16} />
    </span>
  );
}

type Leader = { playerId: string; playerName: string; clubId: string | null; value: number };

function LeaderBoard({
  title,
  unit,
  rows,
  myTeamId,
  icon: Icon,
  emptyText,
}: {
  title: string;
  unit: [string, string];
  rows: Leader[];
  myTeamId?: string;
  icon: typeof Star;
  emptyText: string;
}) {
  const { visible, more } = useMore(rows, 15);
  return (
    <MatchPanel icon={<Icon aria-hidden="true" className="hs-head-icon" />} title={title}>
      {rows.length ? (
        <HistoryList>
          {visible.map((row, index) => (
            <HistoryRow
              key={`${row.playerId}-${index}`}
              mine={Boolean(myTeamId) && row.clubId === myTeamId}
              tone={index === 0 ? "gold" : undefined}
              lead={
                <>
                  <span className="hs-rank">{index + 1}</span>
                  <Face id={row.playerId} name={row.playerName} size={38} />
                </>
              }
              title={row.playerName}
              detail={<ClubTag id={row.clubId} size={16} />}
              value={row.value}
              valueNote={unit[row.value === 1 ? 0 : 1]}
            />
          ))}
        </HistoryList>
      ) : (
        <HistoryNote>{emptyText}</HistoryNote>
      )}
      {more}
    </MatchPanel>
  );
}

export function AwardsAndScorersPanel({ archive }: { archive: SeasonArchive }) {
  const awards = getSeasonArchiveAwards(archive);
  const scorers = (archive.topScorers ?? []).map((row) => ({ ...row, value: row.goals }));
  const assists = [...(archive.playerSeasonRecords ?? [])]
    .filter((record) => record.assists > 0)
    .sort((a, b) => b.assists - a.assists || b.goals - a.goals)
    .slice(0, 100)
    .map((row) => ({ ...row, value: row.assists }));
  const clubOf = (playerId: string | null) =>
    playerId
      ? archive.playerSeasonRecords?.find((record) => record.playerId === playerId)?.clubId
      : undefined;
  return (
    <div className="cp-stack">
      <MatchPanel
        icon={<Award aria-hidden="true" className="hs-head-icon" />}
        title="Premios individuales"
        detail={archive.season}
      >
        {awards.length ? (
          <HistoryList columns={3}>
            {awards.map((award) => {
              const club = clubOf(award.playerId);
              return (
                <HistoryRow
                  key={`${award.category}-${award.playerName}`}
                  mine={Boolean(club) && club === archive.myTeamId}
                  lead={<Face id={award.playerId} name={award.playerName} size={50} />}
                  kicker={award.category}
                  title={award.playerName}
                  detail={club && <ClubTag id={club} size={16} />}
                />
              );
            })}
          </HistoryList>
        ) : (
          <HistoryNote>No se guardaron premios individuales en esta temporada.</HistoryNote>
        )}
      </MatchPanel>
      <div className="hs-pair">
        <LeaderBoard
          icon={Trophy}
          title="Máximos goleadores"
          unit={["gol", "goles"]}
          rows={scorers}
          myTeamId={archive.myTeamId}
          emptyText="Esta temporada no guardó la tabla de goleadores."
        />
        <LeaderBoard
          icon={Star}
          title="Máximos asistentes"
          unit={["asistencia", "asistencias"]}
          rows={assists}
          myTeamId={archive.myTeamId}
          emptyText="Esta temporada no guardó las asistencias."
        />
      </div>
    </div>
  );
}

export function TeamOfSeasonPanel({ archive }: { archive: SeasonArchive }) {
  return (
    <HistoryEleven
      title="Once de la temporada"
      detail={`${archive.season} · Por nota media, partidos, goles y asistencias`}
      players={archive.teamOfSeason ?? []}
      emptyText="Esta temporada no guardó datos suficientes para formar un once."
    />
  );
}

const SORTS: Record<string, (a: ArchivedSeasonTransfer, b: ArchivedSeasonTransfer) => number> = {
  "fee-desc": (a, b) => b.fee - a.fee,
  "fee-asc": (a, b) => a.fee - b.fee,
  "date-desc": (a, b) => b.date.localeCompare(a.date),
  "date-asc": (a, b) => a.date.localeCompare(b.date),
};

export function TransferArchivePanel({ archive }: { archive: SeasonArchive }) {
  const source = useMemo(() => transfersOf(archive), [archive]);
  const [query, setQuery] = useState("");
  const [type, setType] = useState("all");
  const [league, setLeague] = useState("all");
  const [club, setClub] = useState("all");
  const [minFee, setMinFee] = useState("");
  const [maxFee, setMaxFee] = useState("");
  const [sort, setSort] = useState("fee-desc");
  const unique = (values: (string | null | undefined)[], label: (id: string) => string) =>
    [...new Set(values.filter((value): value is string => Boolean(value)))]
      .map((id) => ({ id, label: label(id) }))
      .sort((a, b) => a.label.localeCompare(b.label));
  const { leagues, clubs } = useMemo(
    () => ({
      leagues: unique(
        source.flatMap((item) => [item.fromLeague, item.toLeague]),
        leagueDisplayName,
      ),
      clubs: unique(
        source.flatMap((item) => [item.fromClubId, item.toClubId]),
        clubName,
      ),
    }),
    [source],
  );
  const rows = useMemo(() => {
    const kind = (item: ArchivedSeasonTransfer) =>
      item.type === "free" ? "free" : item.type.startsWith("loan") ? "loan" : "transfer";
    const millions = (value: string) => Math.max(0, Number(value) || 0) * 1_000_000;
    return source
      .filter(
        (item) =>
          (type === "all" || kind(item) === type) &&
          (league === "all" || item.fromLeague === league || item.toLeague === league) &&
          (club === "all" || item.fromClubId === club || item.toClubId === club) &&
          (minFee === "" || item.fee >= millions(minFee)) &&
          (maxFee === "" || item.fee <= millions(maxFee)) &&
          item.playerName.toLowerCase().includes(query.trim().toLowerCase()),
      )
      .sort(SORTS[sort]);
  }, [source, type, league, club, minFee, maxFee, sort, query]);
  const { visible, more } = useMore(rows, 30);
  const select = (
    label: string,
    value: string,
    onChange: (value: string) => void,
    options: { id: string; label: string }[],
  ) => (
    <label>
      {label}
      <select value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <MatchPanel
      title="Mercado de fichajes"
      detail={archive.season}
      aside={
        rows.length === source.length
          ? plural(source.length, "operación", "operaciones")
          : `${rows.length} de ${source.length} operaciones`
      }
    >
      <div className="hs-filters">
        <label className="hs-search">
          <Search aria-hidden="true" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Buscar jugador"
            aria-label="Buscar jugador"
          />
        </label>
        {select("Tipo", type, setType, [
          { id: "all", label: "Todos" },
          { id: "transfer", label: "Traspasos" },
          { id: "loan", label: "Cesiones" },
          { id: "free", label: "Agentes libres" },
        ])}
        {leagues.length > 0 &&
          select("Liga", league, setLeague, [{ id: "all", label: "Todas" }, ...leagues])}
        {select("Club", club, setClub, [{ id: "all", label: "Todos" }, ...clubs])}
        {(
          [
            ["Desde (M€)", minFee, setMinFee],
            ["Hasta (M€)", maxFee, setMaxFee],
          ] as const
        ).map(([label, value, onChange]) => (
          <label key={label} data-short="">
            {label}
            <input
              type="number"
              min="0"
              value={value}
              onChange={(event) => onChange(event.target.value)}
            />
          </label>
        ))}
        {select("Ordenar por", sort, setSort, [
          { id: "fee-desc", label: "Más caros" },
          { id: "fee-asc", label: "Más baratos" },
          { id: "date-desc", label: "Más recientes" },
          { id: "date-asc", label: "Más antiguos" },
        ])}
      </div>
      {!archive.seasonTransfers && source.length > 0 && (
        <HistoryNote>De esta temporada solo se guardaron los fichajes destacados.</HistoryNote>
      )}
      {visible.length ? (
        <HistoryList>
          {visible.map((transfer) => (
            <HistoryRow
              key={transfer.id}
              mine={
                Boolean(archive.myTeamId) &&
                [transfer.fromClubId, transfer.toClubId].includes(archive.myTeamId!)
              }
              lead={<Face id={transfer.playerId} name={transfer.playerName} size={42} />}
              title={transfer.playerName}
              detail={<Route from={transfer.fromClubId} to={transfer.toClubId} />}
              value={formatTransferFee(transfer.fee, transfer.type)}
              valueNote={[
                transfer.type === "free" ? "" : transferTypeLabel(transfer.type),
                longDate(transfer.date),
              ]
                .filter(Boolean)
                .join(" · ")}
            />
          ))}
        </HistoryList>
      ) : (
        <HistoryNote>
          {source.length
            ? "Ninguna operación coincide con los filtros."
            : "Esta temporada no guardó operaciones."}
        </HistoryNote>
      )}
      {more}
    </MatchPanel>
  );
}

const RETIREMENT_REASON: Record<string, string> = {
  "age-and-injury": "Edad y lesión larga",
  "free-agent": "Sin equipo",
};

export function RetirementsArchivePanel({ archive }: { archive: SeasonArchive }) {
  const rows = [...(archive.retirements ?? [])].sort((a, b) => b.ovr - a.ovr);
  const { visible, more } = useMore(rows, 30);
  if (!rows.length)
    return <CompetitionEmpty>Nadie se retiró al acabar esta temporada.</CompetitionEmpty>;
  return (
    <MatchPanel
      title="Se retiraron"
      detail={archive.season}
      aside={plural(rows.length, "jugador", "jugadores")}
    >
      <HistoryList columns={2}>
        {visible.map((player) => (
          <HistoryRow
            key={player.playerId}
            mine={Boolean(archive.myTeamId) && player.lastClubId === archive.myTeamId}
            lead={<Face id={player.playerId} name={player.playerName} size={42} />}
            title={player.playerName}
            detail={
              <>
                <ClubTag id={player.lastClubId} size={16} empty="Agente libre" />
                {[`${player.age} años`, RETIREMENT_REASON[player.reason]]
                  .filter(Boolean)
                  .join(" · ")}
              </>
            }
            value={player.ovr}
            valueNote="media"
          />
        ))}
      </HistoryList>
      {more}
    </MatchPanel>
  );
}
