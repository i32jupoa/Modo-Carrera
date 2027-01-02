/**
 * «Tu carrera»: la vitrina del club, cada temporada, los récords de tu era, el
 * once histórico, los partidos que la marcaron y las rivalidades.
 */
import { useMemo } from "react";
import { Star, Trophy } from "lucide-react";
import { leagueDisplayName } from "@/data/teams";
import { CountryFlag } from "@/components/CountryFlag";
import { LeagueLogo } from "@/components/LeagueLogo";
import { ClubCrest, clubName, MatchPanel } from "@/components/competition/CompetitionUi";
import { FixtureRow } from "@/components/competition/FixtureRow";
import { buildDynamicRivalries } from "@/lib/dynamicRivalries";
import {
  archivedFixture,
  clubCabinet,
  myTitles,
  type ArchiveTitle,
  type CabinetTrophy,
} from "@/lib/season/archiveTitles";
import { buildCareerHistory } from "@/lib/season/careerHistory";
import type { SeasonArchive } from "@/lib/season/seasonHistory";
import { HistoryEleven } from "./HistoryEleven";
import {
  Face,
  formatMillions,
  HistoryList,
  HistoryNote,
  HistoryRow,
  longDate,
  plural,
  TitleLogo,
  useMore,
} from "./HistoryPrimitives";

/** Vitrina: una balda con las copas del club y cuántas tiene de cada una. */
export function TrophyCabinet({
  trophies,
  verifiedAt,
  title = "Vitrina del club",
  mine = true,
}: {
  trophies: CabinetTrophy[];
  verifiedAt: string | null;
  title?: string;
  /** false: la vitrina de otro club. */
  mine?: boolean;
}) {
  const total = trophies.reduce((sum, trophy) => sum + trophy.total, 0);
  const won = trophies.reduce((sum, trophy) => sum + trophy.seasons.length, 0);
  return (
    <MatchPanel
      icon={<Trophy aria-hidden="true" className="hs-head-icon" />}
      title={title}
      aside={
        <>
          {won > 0 && (
            <span className="hs-gold">
              {won} {mine ? "contigo" : "en la partida"}
            </span>
          )}
          <span>{plural(total, "título", "títulos")}</span>
        </>
      }
    >
      {trophies.length ? (
        <ul className="hs-shelf">
          {trophies.map((trophy) => (
            <li key={trophy.key} data-won={trophy.seasons.length > 0 || undefined}>
              <TitleLogo title={trophy} className="h-16 w-16" />
              <b>{trophy.total}</b>
              <span className="hs-shelf__name">{trophy.name}</span>
              <small>
                {trophy.seasons.length
                  ? `${mine ? "Contigo" : "En la partida"}: ${trophy.seasons.join(", ")}`
                  : mine
                    ? "Antes de tu llegada"
                    : "Antes de la partida"}
              </small>
            </li>
          ))}
        </ul>
      ) : (
        <HistoryNote>
          {mine
            ? "La vitrina está por estrenar. El primer título que ganes irá aquí."
            : "No hay títulos registrados de este club."}
        </HistoryNote>
      )}
      {verifiedAt && trophies.some((trophy) => trophy.before > 0) && (
        <p className="hs-source">
          Ligas, copas y torneos continentales anteriores a tu partida según Transfermarkt (
          {longDate(verifiedAt)}). No incluye supercopas ni títulos regionales.
        </p>
      )}
    </MatchPanel>
  );
}

/** Títulos de una temporada en línea: logo y nombre. */
export function TitleChips({ titles }: { titles: ArchiveTitle[] }) {
  return (
    <span className="hs-titles">
      {titles.map((title) => (
        <span key={title.key}>
          <TitleLogo title={title} className="h-5 w-5" />
          {title.name}
        </span>
      ))}
    </span>
  );
}

export function CareerHistoryTab({
  archives,
  club,
}: {
  archives: SeasonArchive[];
  /** Club actual: sin temporadas cerradas solo se ve su vitrina. */
  club?: { id: string; name: string; league: string };
}) {
  const career = useMemo(() => buildCareerHistory(archives), [archives]);
  const titlesBySeason = useMemo(
    () =>
      new Map(
        archives.map((archive) => [archive.season, myTitles(archive, career.teamId)] as const),
      ),
    [archives, career.teamId],
  );
  const cabinet = useMemo(() => {
    if (!club) return null;
    const won = archives
      .flatMap((archive) => titlesBySeason.get(archive.season) ?? [])
      .filter((title) => title.teamId === club.id);
    return clubCabinet(club, won);
  }, [archives, club, titlesBySeason]);
  const rivalries = useMemo(() => {
    if (!career.teamId || !archives.length) return [];
    const latest = Math.max(
      ...archives.map((archive) => Number.parseInt(archive.season.slice(0, 4), 10) || 0),
    );
    return [
      ...buildDynamicRivalries(archives, `${latest + 1}/${String(latest + 2).slice(2)}`).values(),
    ]
      .filter((rivalry) => rivalry.a === career.teamId || rivalry.b === career.teamId)
      .sort((x, y) => y.score - x.score)
      .slice(0, 8);
  }, [archives, career.teamId]);
  const matches = useMemo(
    () =>
      [...career.memorable].sort(
        (a, b) =>
          b.season.localeCompare(a.season) ||
          String(b.match.date ?? "").localeCompare(String(a.match.date ?? "")),
      ),
    [career.memorable],
  );
  const memorable = useMore(matches, 10);
  const budgets = new Map(
    archives.map((archive) => [archive.season, archive.financeSummary?.nextBudget] as const),
  );

  return (
    <div className="cp-stack">
      {cabinet && <TrophyCabinet {...cabinet} />}

      {career.seasons.length === 0 ? (
        <p className="cp-empty">
          Aún no has cerrado ninguna temporada. Cuando termine la primera, aquí verás tu camino
          temporada a temporada, los récords de tu era, tu once histórico y los partidos que
          marcaron tu carrera.
        </p>
      ) : (
        <>
          <section className="cp-table">
            <header className="cp-table__head">
              <h2>Tu carrera, temporada a temporada</h2>
              <span>{plural(career.seasons.length, "temporada", "temporadas")}</span>
            </header>
            <div className="overflow-x-auto">
              <table className="hs-seasons min-w-[58rem]">
                <thead>
                  <tr>
                    <th className="pl-5 text-left">Temporada</th>
                    <th className="text-left">Liga</th>
                    <th>Puntos</th>
                    <th>G-E-P</th>
                    <th>Goles</th>
                    <th className="text-left">Títulos</th>
                    <th className="text-left">Máximo goleador</th>
                    <th className="text-left">Mejor jugador</th>
                    <th className="pr-5 text-right">Presupuesto</th>
                  </tr>
                </thead>
                <tbody>
                  {[...career.seasons].reverse().map((row) => {
                    const titles = titlesBySeason.get(row.season) ?? [];
                    const budget = budgets.get(row.season);
                    return (
                      <tr key={row.season} data-team={row.season}>
                        <td className="pl-5 font-extrabold">{row.season}</td>
                        <td>
                          <span className="hs-club">
                            {row.leagueId && (
                              <LeagueLogo league={leagueDisplayName(row.leagueId)} size="sm" />
                            )}
                            <b className="hs-pos" data-first={row.position === 1 || undefined}>
                              {row.position ? `${row.position}.º` : "—"}
                            </b>
                          </span>
                        </td>
                        <td className="text-center font-bold">{row.points ?? "—"}</td>
                        <td className="text-center">
                          {row.won != null ? `${row.won}-${row.drawn}-${row.lost}` : "—"}
                        </td>
                        <td className="text-center">
                          {row.gf != null ? `${row.gf}:${row.ga}` : "—"}
                        </td>
                        <td>
                          {titles.length ? (
                            <TitleChips titles={titles} />
                          ) : (
                            <span className="text-muted-foreground">Sin títulos</span>
                          )}
                        </td>
                        <td>
                          {row.topScorer ? (
                            <span className="hs-club">
                              <Face
                                id={row.topScorer.playerId}
                                name={row.topScorer.playerName}
                                size={30}
                              />
                              <span>
                                {row.topScorer.playerName}
                                <small>{plural(row.topScorer.goals, "gol", "goles")}</small>
                              </span>
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td title={row.bestPlayer?.detail}>
                          {row.bestPlayer ? (
                            <span className="hs-club">
                              <Face
                                id={row.bestPlayer.playerId}
                                name={row.bestPlayer.playerName}
                                size={30}
                              />
                              <span>
                                {row.bestPlayer.playerName}
                                <small>{row.bestPlayer.detail.split(" · ")[0]}</small>
                              </span>
                            </span>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="pr-5 text-right">{budget ? formatMillions(budget) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          <MatchPanel
            icon={<Star aria-hidden="true" className="hs-head-icon" />}
            title="Récords de tu era"
          >
            {career.records.length ? (
              <HistoryList columns={3}>
                {career.records.map((record) => (
                  <HistoryRow
                    key={record.label}
                    lead={
                      record.playerId ? (
                        <Face id={record.playerId} name={record.value} size={46} />
                      ) : (
                        <ClubCrest id={career.teamId ?? ""} size={38} />
                      )
                    }
                    kicker={record.label}
                    title={record.value}
                    detail={record.detail}
                  />
                ))}
              </HistoryList>
            ) : (
              <HistoryNote>Todavía no hay récords de tu club.</HistoryNote>
            )}
          </MatchPanel>

          <HistoryEleven
            title="Once de tu era"
            detail="Por rendimiento acumulado, cada uno en su demarcación"
            players={career.eraEleven}
            note={(player) =>
              plural(
                career.eraEleven.find((item) => item.playerId === player.playerId)?.seasons ?? 1,
                "temporada",
                "temporadas",
              )
            }
            flag={(player) => {
              const country = career.eraEleven.find(
                (item) => item.playerId === player.playerId,
              )?.nationality;
              return country ? <CountryFlag country={country} size="sm" /> : null;
            }}
            emptyText="Todavía no hay registros de jugadores de tu club."
          />

          <MatchPanel
            title="Partidos que marcaron tu carrera"
            detail="Finales, derbis, remontadas y goleadas"
            aside={career.memorable.length || undefined}
          >
            {career.memorable.length ? (
              memorable.visible.map((item) => (
                <FixtureRow
                  key={`${item.season}-${item.match.id}`}
                  fixture={archivedFixture(item.match)}
                  myTeamId={career.teamId ?? undefined}
                  showMine={false}
                  label={item.tag}
                  date={longDate(item.match.date) || item.season}
                />
              ))
            ) : (
              <HistoryNote>
                Todavía no hay finales, derbis ni goleadas guardados. Cuentan desde la próxima
                temporada que cierres.
              </HistoryNote>
            )}
            {memorable.more}
          </MatchPanel>

          <MatchPanel title="Tus rivalidades" detail="Nacidas de jugaros títulos y ascensos">
            {rivalries.length ? (
              <HistoryList columns={2}>
                {rivalries.map((rivalry) => {
                  const rival = rivalry.a === career.teamId ? rivalry.b : rivalry.a;
                  return (
                    <HistoryRow
                      key={rival}
                      lead={<ClubCrest id={rival} size={38} />}
                      kicker={rivalry.level}
                      title={clubName(rival)}
                      detail={`${rivalry.reason.charAt(0).toUpperCase()}${rivalry.reason.slice(1)} · último gran duelo: ${rivalry.lastSeason}`}
                      value={`${Math.round(rivalry.intensity * 100)}%`}
                      valueNote="intensidad"
                    />
                  );
                })}
              </HistoryList>
            ) : (
              <HistoryNote>
                Ninguna por ahora. Una rivalidad nace cuando te juegas la liga, una final o el
                ascenso contra el mismo equipo varias veces en pocos años.
              </HistoryNote>
            )}
          </MatchPanel>

          {career.hasLegacySeasons && (
            <p className="cp-note">
              Algunas temporadas antiguas no guardaron los partidos de tu club: las rachas, las
              goleadas y los partidos memorables cuentan desde la primera que sí los tiene.
            </p>
          )}
        </>
      )}
    </div>
  );
}
