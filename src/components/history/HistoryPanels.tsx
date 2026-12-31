import { useMemo, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  Award,
  BarChart3,
  Crown,
  History,
  Medal,
  Star,
  Trophy,
  Users,
} from "lucide-react";
import { LEAGUES, type LeagueId } from "@/data/teams";
import { faceUrl } from "@/lib/playerFaces";
import { PlayerFace } from "@/components/PlayerFace";
import { TypicalElevenPitch } from "@/components/TypicalElevenPitch";
import {
  buildClubPalmares,
  buildPlayerPalmares,
  getSeasonArchiveAwards,
  seasonPositionGroup,
  type ArchivedSeasonTransfer,
  type SeasonArchive,
} from "@/lib/season/seasonHistory";
import {
  ClubLabel,
  formatTransferFee,
  HistoryEmpty,
  HistoryPanel,
  HistoryStat,
  historicalTeam,
  transferTypeLabel,
} from "./HistoryPrimitives";
import { CompetitionLogo } from "@/components/CompetitionLogo";
import { CountryFlag } from "@/components/CountryFlag";
import { buildCareerHistory } from "@/lib/season/careerHistory";
import { buildDynamicRivalries } from "@/lib/dynamicRivalries";

function seasonYear(season: string) {
  return Number.parseInt(season.slice(0, 4), 10) || 0;
}
function seasonEndLabel(archive: SeasonArchive) {
  const date = new Date(archive.archivedAt);
  return Number.isNaN(date.getTime())
    ? "Fecha no disponible"
    : date.toLocaleDateString("es-ES", { day: "numeric", month: "long", year: "numeric" });
}

export function SeasonOverviewPanel({ archive }: { archive: SeasonArchive }) {
  const awards = getSeasonArchiveAwards(archive);
  const trophies = [
    ...(archive.leagues ?? []).flatMap((league) =>
      league.tournamentChampions?.length
        ? league.tournamentChampions
            .filter((champion) => champion.championId)
            .map((champion) => ({
              key: `liga-${league.leagueId}-${champion.tournamentId}`,
              type: "Liga",
              title: `${LEAGUES[league.leagueId as LeagueId]?.name ?? league.leagueId} · ${champion.label}`,
              teamId: champion.championId,
              leagueId: league.leagueId,
              Icon: Trophy,
              comp: undefined,
              country: undefined,
            }))
        : league.championId
          ? [
              {
                key: `liga-${league.leagueId}`,
                type: "Liga",
                title: LEAGUES[league.leagueId as LeagueId]?.name ?? league.leagueId,
                teamId: league.championId,
                leagueId: league.leagueId,
                Icon: Trophy,
                comp: undefined,
                country: undefined,
              },
            ]
          : [],
    ),
    ...(archive.domesticCupChampions ?? []).map((cup) => ({
      key: `copa-${cup.leagueId}`,
      type: "Copa",
      title: LEAGUES[cup.leagueId as LeagueId]?.name ?? cup.leagueId,
      teamId: cup.teamId,
      leagueId: cup.leagueId,
      Icon: Medal,
      comp: "cup",
      country: LEAGUES[cup.leagueId as LeagueId]?.country,
    })),
    ...(archive.europeanChampions?.ucl
      ? [
          {
            key: "ucl",
            comp: "ucl",
            country: undefined,
            type: "Europa",
            title: "Champions League",
            teamId: archive.europeanChampions.ucl,
            leagueId: null,
            Icon: Crown,
          },
        ]
      : []),
    ...(archive.europeanChampions?.uel
      ? [
          {
            key: "uel",
            comp: "uel",
            country: undefined,
            type: "Europa",
            title: "Europa League",
            teamId: archive.europeanChampions.uel,
            leagueId: null,
            Icon: Trophy,
          },
        ]
      : []),
    ...(archive.europeanChampions?.uecl
      ? [
          {
            key: "uecl",
            comp: "uecl",
            country: undefined,
            type: "Europa",
            title: "Conference League",
            teamId: archive.europeanChampions.uecl,
            leagueId: null,
            Icon: Award,
          },
        ]
      : []),
    ...(archive.europeanChampions?.libertadores
      ? [
          {
            key: "libertadores",
            comp: "libertadores",
            country: undefined,
            type: "Sudamérica",
            title: "Copa Libertadores",
            teamId: archive.europeanChampions.libertadores,
            leagueId: null,
            Icon: Trophy,
          },
        ]
      : []),
    ...(archive.europeanChampions?.sudamericana
      ? [
          {
            key: "sudamericana",
            comp: "sudamericana",
            country: undefined,
            type: "Sudamérica",
            title: "Copa Sudamericana",
            teamId: archive.europeanChampions.sudamericana,
            leagueId: null,
            Icon: Award,
          },
        ]
      : []),
    ...(archive.europeanChampions?.afc
      ? [
          {
            key: "afc",
            comp: "afc",
            country: undefined,
            type: "Asia",
            title: "AFC Champions League Elite",
            teamId: archive.europeanChampions.afc,
            leagueId: null,
            Icon: Trophy,
          },
        ]
      : []),
    ...(archive.faseLChampions ?? [])
      .filter((comp) => comp.championId)
      .map((comp) => ({
        key: `faseL-${comp.competitionId}`,
        comp: undefined,
        country: undefined,
        type:
          comp.kind === "supercup"
            ? "Supercopa"
            : comp.kind === "concacaf"
              ? "Concacaf"
              : "Intercontinental",
        title: comp.kind === "clubworld" ? "Intercontinental" : comp.name,
        teamId: comp.championId,
        leagueId: null,
        Icon: Trophy,
      })),
  ];
  const featured = archive.featuredTransfers ?? [];
  return (
    <div className="space-y-5">
      <HistoryPanel className="overflow-hidden">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-border/50 bg-secondary/20 p-4 md:p-5">
          <div>
            <div className="text-[0.65rem] font-black uppercase tracking-[0.18em] text-primary">
              Resumen de temporada
            </div>
            <h2 className="mt-1 text-3xl font-black">{archive.season}</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Temporada archivada el {seasonEndLabel(archive)}.
            </p>
          </div>
          {archive.myTeamId && (
            <div className="min-w-[220px] rounded-xl border border-primary/20 bg-primary/5 p-3">
              <div className="text-[0.6rem] font-black uppercase tracking-wider text-primary">
                Tu club
              </div>
              <div className="mt-2">
                <ClubLabel teamId={archive.myTeamId} size={34} />
              </div>
              <p className="mt-2 text-xs text-muted-foreground">
                {archive.myLeague
                  ? (LEAGUES[archive.myLeague as LeagueId]?.name ?? archive.myLeague)
                  : "Liga"}
                {archive.myFinalPosition
                  ? ` · ${archive.myFinalPosition}.º puesto`
                  : " · Posición no archivada"}
              </p>
            </div>
          )}
        </div>
        <div className="grid grid-cols-2 gap-2 p-3 sm:grid-cols-4 md:gap-3 md:p-4">
          <HistoryStat
            label="Ligas"
            value={(archive.leagues ?? []).filter((row) => row.championId).length}
          />
          <HistoryStat
            label="Copas nacionales"
            value={(archive.domesticCupChampions ?? []).length}
            icon={Medal}
          />
          <HistoryStat
            label="Goleadores archivados"
            value={(archive.topScorers ?? []).length}
            icon={BarChart3}
          />
          <HistoryStat label="Retiradas" value={(archive.retirements ?? []).length} icon={Users} />
        </div>
        {archive.financeSummary && (
          <div className="mx-3 mb-3 grid gap-3 rounded-xl border border-border/50 bg-background/50 p-3 sm:grid-cols-3 md:mx-4 md:mb-4">
            <div>
              <div className="text-[0.65rem] font-black uppercase text-muted-foreground">
                Presupuesto tras el cierre
              </div>
              <div className="mt-1 text-xl font-black">
                {(archive.financeSummary.nextBudget / 1_000_000).toLocaleString("es-ES", {
                  maximumFractionDigits: 1,
                })}{" "}
                M€
              </div>
            </div>
            <div>
              <div className="text-[0.65rem] font-black uppercase text-muted-foreground">
                Ingresos de la temporada
              </div>
              <div className="mt-1 text-xl font-black">
                {(archive.financeSummary.annualRevenue / 1_000_000).toLocaleString("es-ES", {
                  maximumFractionDigits: 1,
                })}{" "}
                M€
              </div>
            </div>
            <div>
              <div className="text-[0.65rem] font-black uppercase text-muted-foreground">
                Situación deportiva
              </div>
              <div className="mt-1 text-sm font-black">
                {archive.financeSummary.promoted
                  ? "Ascenso"
                  : archive.financeSummary.relegated
                    ? "Descenso"
                    : "Se mantiene"}
              </div>
              <div className="text-xs text-muted-foreground">
                {LEAGUES[archive.financeSummary.toLeague as LeagueId]?.name ??
                  archive.financeSummary.toLeague}
              </div>
            </div>
          </div>
        )}
      </HistoryPanel>
      <section className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-xl font-black">Campeones</h3>
            <p className="text-xs text-muted-foreground">
              Todos los títulos de los que hay constancia en el archivo.
            </p>
          </div>
          <span className="text-xs font-bold text-muted-foreground">{trophies.length} títulos</span>
        </div>
        {trophies.length ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {trophies.map(({ key, type, title, teamId, leagueId, Icon, comp, country }) => (
              <HistoryPanel key={key} className="flex items-center gap-3 p-4">
                {comp ? (
                  <CompetitionLogo competition={comp} country={country} className="h-10 w-10" />
                ) : (
                  <div className="rounded-xl bg-primary/10 p-2.5">
                    <Icon className="h-5 w-5 text-primary" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-[0.62rem] font-black uppercase tracking-wider text-muted-foreground">
                    {type}
                  </div>
                  <div className="truncate font-bold">{title}</div>
                  <div className="mt-2">
                    <ClubLabel teamId={teamId} leagueId={leagueId} size={25} />
                  </div>
                </div>
              </HistoryPanel>
            ))}
          </div>
        ) : (
          <HistoryEmpty>Aún no hay campeones guardados en esta temporada.</HistoryEmpty>
        )}
      </section>
      <div className="grid gap-5 xl:grid-cols-2">
        <HistoryPanel className="p-4">
          <h3 className="flex items-center gap-2 font-black">
            <Award className="h-4 w-4 text-primary" />
            Premios principales
          </h3>
          <div className="mt-3 space-y-2">
            {awards.slice(0, 6).map((award) => (
              <div
                key={`${award.category}-${award.playerId ?? award.playerName}`}
                className="flex items-center justify-between gap-3 rounded-lg border border-border/40 bg-background/40 p-2.5"
              >
                <span className="text-xs text-muted-foreground">{award.category}</span>
                <span className="flex min-w-0 items-center gap-2">
                  {award.playerId && faceUrl(award.playerId) ? (
                    <PlayerFace name={award.playerName} image={faceUrl(award.playerId)} size={28} />
                  ) : null}
                  <span className="truncate text-sm font-bold">{award.playerName}</span>
                </span>
              </div>
            ))}
            {!awards.length && (
              <p className="text-sm text-muted-foreground">
                No se archivaron premios individuales.
              </p>
            )}
          </div>
        </HistoryPanel>
        <HistoryPanel className="p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 font-black">
              <Trophy className="h-4 w-4 text-primary" />
              Fichajes destacados
            </h3>
            <span className="text-xs text-muted-foreground">{featured.length}</span>
          </div>
          <div className="mt-3 space-y-2">
            {featured.slice(0, 6).map((transfer) => (
              <div
                key={transfer.id}
                className="flex items-center gap-3 rounded-lg border border-border/40 bg-background/40 p-2.5"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-bold">{transfer.playerName}</div>
                  <div className="mt-1 flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
                    <span className="truncate">
                      {historicalTeam(transfer.fromClubId)?.name ?? "Agente libre"}
                    </span>
                    <span>→</span>
                    <span className="truncate">
                      {historicalTeam(transfer.toClubId)?.name ?? transfer.toClubId}
                    </span>
                  </div>
                </div>
                <span className="shrink-0 text-xs font-black">
                  {formatTransferFee(transfer.fee, transfer.type)}
                </span>
              </div>
            ))}
            {!featured.length && (
              <p className="text-sm text-muted-foreground">No hay fichajes destacados guardados.</p>
            )}
          </div>
          {(archive.seasonTransfers?.length ?? 0) > 12 && (
            <p className="mt-2 text-[0.65rem] text-muted-foreground">
              Hay {archive.seasonTransfers?.length} operaciones en el archivo ampliado de mercado.
            </p>
          )}
        </HistoryPanel>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <HistoryPanel className="p-4">
          <h3 className="flex items-center gap-2 font-black">
            <ArrowUpRight className="h-4 w-4 text-emerald-500" />
            Ascensos
          </h3>
          <div className="mt-3 space-y-2">
            {(archive.promotions ?? []).map((move) => (
              <div
                key={`${move.teamId}-${move.fromLeague}-${move.toLeague}`}
                className="rounded-lg bg-emerald-500/5 p-2"
              >
                <ClubLabel teamId={move.teamId} size={22} />
                <div className="mt-1 text-[0.65rem] text-muted-foreground">
                  {move.fromLeague} → {move.toLeague}
                </div>
              </div>
            ))}
            {!(archive.promotions ?? []).length && (
              <p className="text-sm text-muted-foreground">No se registran ascensos.</p>
            )}
          </div>
        </HistoryPanel>
        <HistoryPanel className="p-4">
          <h3 className="flex items-center gap-2 font-black">
            <ArrowDownRight className="h-4 w-4 text-destructive" />
            Descensos
          </h3>
          <div className="mt-3 space-y-2">
            {(archive.relegations ?? []).map((move) => (
              <div
                key={`${move.teamId}-${move.fromLeague}-${move.toLeague}`}
                className="rounded-lg bg-destructive/5 p-2"
              >
                <ClubLabel teamId={move.teamId} size={22} />
                <div className="mt-1 text-[0.65rem] text-muted-foreground">
                  {move.fromLeague} → {move.toLeague}
                </div>
              </div>
            ))}
            {!(archive.relegations ?? []).length && (
              <p className="text-sm text-muted-foreground">No se registran descensos.</p>
            )}
          </div>
        </HistoryPanel>
      </div>
    </div>
  );
}

export function AwardsAndScorersPanel({ archive }: { archive: SeasonArchive }) {
  const awards = getSeasonArchiveAwards(archive);
  const scorers = archive.topScorers ?? [];
  const assistLeaders = [...(archive.playerSeasonRecords ?? [])]
    .filter((record) => record.assists > 0)
    .sort((a, b) => b.assists - a.assists || b.goals - a.goals)
    .slice(0, 50);
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <HistoryPanel className="overflow-hidden">
        <div className="border-b border-border/40 p-4">
          <h2 className="flex items-center gap-2 text-xl font-black">
            <Award className="h-5 w-5 text-primary" />
            Premios individuales
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Ganadores guardados al cierre de {archive.season}.
          </p>
        </div>
        {awards.length ? (
          <div className="grid gap-2 p-3 sm:grid-cols-2">
            {awards.map((award) => (
              <article
                key={`${award.category}-${award.playerId ?? award.playerName}`}
                className="flex items-center gap-3 rounded-xl border border-border/40 bg-background/40 p-3"
              >
                <div className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-amber-400/10 text-amber-500">
                  <Award className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs text-muted-foreground">{award.category}</div>
                  <div className="truncate font-black">{award.playerName}</div>
                </div>
                {award.playerId && faceUrl(award.playerId) && (
                  <PlayerFace name={award.playerName} image={faceUrl(award.playerId)} size={40} />
                )}
              </article>
            ))}
          </div>
        ) : (
          <div className="p-8">
            <HistoryEmpty>No se archivaron premios individuales en esta temporada.</HistoryEmpty>
          </div>
        )}
      </HistoryPanel>
      <div className="space-y-5">
        <HistoryPanel className="overflow-hidden">
          <div className="border-b border-border/40 p-4">
            <h2 className="flex items-center gap-2 text-xl font-black">
              <Trophy className="h-5 w-5 text-primary" />
              Máximos goleadores
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Ranking registrado en el archivo de la temporada.
            </p>
          </div>
          {scorers.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[400px] text-sm">
                <thead className="bg-secondary/20 text-[0.62rem] uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-right">#</th>
                    <th className="px-3 py-2 text-left">Jugador</th>
                    <th className="px-3 py-2 text-left">Club</th>
                    <th className="px-3 py-2 text-center">Goles</th>
                  </tr>
                </thead>
                <tbody>
                  {scorers.slice(0, 100).map((player, index) => (
                    <tr key={`${player.playerId}-${index}`} className="border-t border-border/30">
                      <td className="px-3 py-2 text-right text-muted-foreground">{index + 1}</td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          {faceUrl(player.playerId) ? (
                            <PlayerFace
                              name={player.playerName}
                              image={faceUrl(player.playerId)}
                              size={32}
                            />
                          ) : null}
                          <span className="font-bold">{player.playerName}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <ClubLabel teamId={player.clubId} size={21} />
                      </td>
                      <td className="px-3 py-2 text-center font-black">{player.goals}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-4">
              <HistoryEmpty>Este archivo no contiene una tabla de goleadores.</HistoryEmpty>
            </div>
          )}
        </HistoryPanel>
        <HistoryPanel className="overflow-hidden">
          <div className="border-b border-border/40 p-4">
            <h2 className="flex items-center gap-2 text-xl font-black">
              <Star className="h-5 w-5 text-primary" />
              Máximos asistentes
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Calculado desde las estadísticas individuales guardadas. Si el archivo antiguo no
              contiene esos datos, el ranking aparecerá vacío.
            </p>
          </div>
          {assistLeaders.length ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[400px] text-sm">
                <thead className="bg-secondary/20 text-[0.62rem] uppercase text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-right">#</th>
                    <th className="px-3 py-2 text-left">Jugador</th>
                    <th className="px-3 py-2 text-left">Club</th>
                    <th className="px-3 py-2 text-center">Asist.</th>
                  </tr>
                </thead>
                <tbody>
                  {assistLeaders.map((player, index) => (
                    <tr key={`${player.playerId}-${index}`} className="border-t border-border/30">
                      <td className="px-3 py-2 text-right text-muted-foreground">{index + 1}</td>
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2">
                          {faceUrl(player.playerId) ? (
                            <PlayerFace
                              name={player.playerName}
                              image={faceUrl(player.playerId)}
                              size={32}
                            />
                          ) : null}
                          <span className="font-bold">{player.playerName}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <ClubLabel teamId={player.clubId} size={21} />
                      </td>
                      <td className="px-3 py-2 text-center font-black">{player.assists}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="p-4">
              <HistoryEmpty>No hay estadísticas de asistencias archivadas.</HistoryEmpty>
            </div>
          )}
        </HistoryPanel>
      </div>
    </div>
  );
}

export function TransferArchivePanel({ archive }: { archive: SeasonArchive }) {
  // Older saves contain only featuredTransfers, whose compact schema predates league IDs.
  // Normalize them into the current row shape so the same filters work without guessing leagues.
  const source: ArchivedSeasonTransfer[] =
    archive.seasonTransfers ??
    (archive.featuredTransfers ?? []).map((transfer) => ({
      ...transfer,
      fromLeague: null,
      toLeague: null,
    }));
  const legacy = !Array.isArray(archive.seasonTransfers);
  const [typeFilter, setTypeFilter] = useState("all");
  const [leagueFilter, setLeagueFilter] = useState("all");
  const [clubFilter, setClubFilter] = useState("all");
  const [minFee, setMinFee] = useState("");
  const [maxFee, setMaxFee] = useState("");
  const [sort, setSort] = useState("fee-desc");
  const leagues = [
    ...new Set(
      source
        .flatMap((item) => [item.fromLeague, item.toLeague])
        .filter((value): value is string => Boolean(value)),
    ),
  ].sort((a, b) =>
    (LEAGUES[a as LeagueId]?.name ?? a).localeCompare(LEAGUES[b as LeagueId]?.name ?? b),
  );
  const clubs = [
    ...new Set(
      source
        .flatMap((item) => [item.fromClubId, item.toClubId])
        .filter((value): value is string => Boolean(value)),
    ),
  ].sort((a, b) => (historicalTeam(a)?.name ?? a).localeCompare(historicalTeam(b)?.name ?? b));
  const filtered = useMemo(
    () =>
      source
        .filter((item) => {
          if (typeFilter === "free" && item.type !== "free") return false;
          if (typeFilter === "loan" && !item.type.startsWith("loan")) return false;
          if (typeFilter === "transfer" && (item.type === "free" || item.type.startsWith("loan")))
            return false;
          if (
            leagueFilter !== "all" &&
            item.fromLeague !== leagueFilter &&
            item.toLeague !== leagueFilter
          )
            return false;
          if (
            clubFilter !== "all" &&
            item.fromClubId !== clubFilter &&
            item.toClubId !== clubFilter
          )
            return false;
          if (minFee !== "" && item.fee < Math.max(0, Number(minFee) || 0)) return false;
          if (maxFee !== "" && item.fee > Math.max(0, Number(maxFee) || 0)) return false;
          return true;
        })
        .sort((a, b) =>
          sort === "date-desc"
            ? b.date.localeCompare(a.date)
            : sort === "date-asc"
              ? a.date.localeCompare(b.date)
              : sort === "fee-asc"
                ? a.fee - b.fee
                : b.fee - a.fee,
        ),
    [source, typeFilter, leagueFilter, clubFilter, minFee, maxFee, sort],
  );
  return (
    <HistoryPanel className="overflow-hidden">
      <div className="border-b border-border/40 p-4 md:p-5">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="text-xl font-black">Mercado de fichajes · {archive.season}</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Operaciones registradas, con filtros por tipo, liga, club e importe.
            </p>
          </div>
          <span className="rounded-lg bg-primary/10 px-3 py-2 text-xs font-black text-primary">
            {filtered.length} / {source.length}
          </span>
        </div>
        {legacy && (
          <p className="mt-3 rounded-lg border border-amber-500/20 bg-amber-500/5 p-2 text-xs text-muted-foreground">
            Este archivo antiguo solo conserva fichajes destacados; el histórico completo estará
            disponible en temporadas archivadas con la nueva versión.
          </p>
        )}
        <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
          <label className="text-xs text-muted-foreground">
            Tipo
            <select
              value={typeFilter}
              onChange={(event) => setTypeFilter(event.target.value)}
              className="mt-1 w-full rounded-lg border border-border bg-background p-2 text-sm text-foreground"
            >
              <option value="all">Todos</option>
              <option value="transfer">Traspasos</option>
              <option value="loan">Cesiones</option>
              <option value="free">Agentes libres</option>
            </select>
          </label>
          <label className="text-xs text-muted-foreground">
            Liga
            <select
              value={leagueFilter}
              onChange={(event) => setLeagueFilter(event.target.value)}
              className="mt-1 w-full rounded-lg border border-border bg-background p-2 text-sm text-foreground"
            >
              <option value="all">Todas</option>
              {leagues.map((league) => (
                <option key={league} value={league}>
                  {LEAGUES[league as LeagueId]?.name ?? league}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-muted-foreground">
            Club
            <select
              value={clubFilter}
              onChange={(event) => setClubFilter(event.target.value)}
              className="mt-1 w-full rounded-lg border border-border bg-background p-2 text-sm text-foreground"
            >
              <option value="all">Todos</option>
              {clubs.map((club) => (
                <option key={club} value={club}>
                  {historicalTeam(club)?.name ?? club}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs text-muted-foreground">
            Importe mínimo (€)
            <input
              type="number"
              min="0"
              value={minFee}
              onChange={(event) => setMinFee(event.target.value)}
              className="mt-1 w-full rounded-lg border border-border bg-background p-2 text-sm text-foreground"
              placeholder="Sin mínimo"
            />
          </label>
          <label className="text-xs text-muted-foreground">
            Importe máximo (€)
            <input
              type="number"
              min="0"
              value={maxFee}
              onChange={(event) => setMaxFee(event.target.value)}
              className="mt-1 w-full rounded-lg border border-border bg-background p-2 text-sm text-foreground"
              placeholder="Sin máximo"
            />
          </label>
          <label className="text-xs text-muted-foreground">
            Ordenar por
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value)}
              className="mt-1 w-full rounded-lg border border-border bg-background p-2 text-sm text-foreground"
            >
              <option value="fee-desc">Importe ↓</option>
              <option value="fee-asc">Importe ↑</option>
              <option value="date-desc">Fecha reciente</option>
              <option value="date-asc">Fecha antigua</option>
            </select>
          </label>
        </div>
      </div>
      {filtered.length ? (
        <div className="divide-y divide-border/30">
          {filtered.map((transfer) => (
            <article
              key={transfer.id}
              className="grid gap-3 p-3 md:grid-cols-[minmax(0,1fr)_minmax(220px,1fr)_auto] md:items-center md:p-4"
            >
              <div className="flex min-w-0 items-center gap-3">
                {transfer.playerId && faceUrl(transfer.playerId) ? (
                  <PlayerFace
                    name={transfer.playerName}
                    image={faceUrl(transfer.playerId)}
                    size={44}
                  />
                ) : (
                  <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-black text-primary">
                    {transfer.playerName.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0">
                  <div className="truncate font-black">{transfer.playerName}</div>
                  <div className="text-xs text-muted-foreground">
                    {transfer.date || "Fecha sin datos"} · {transferTypeLabel(transfer.type)}
                  </div>
                </div>
              </div>
              <div className="grid min-w-0 grid-cols-[1fr_auto_1fr] items-center gap-2">
                <div className="min-w-0">
                  <ClubLabel
                    teamId={transfer.fromClubId}
                    leagueId={transfer.fromLeague}
                    size={25}
                  />
                  <div className="ml-8 truncate text-[0.62rem] text-muted-foreground">
                    {transfer.fromLeague
                      ? (LEAGUES[transfer.fromLeague as LeagueId]?.name ?? transfer.fromLeague)
                      : "Sin club"}
                  </div>
                </div>
                <span className="text-muted-foreground">→</span>
                <div className="min-w-0">
                  <ClubLabel teamId={transfer.toClubId} leagueId={transfer.toLeague} size={25} />
                  <div className="ml-8 truncate text-[0.62rem] text-muted-foreground">
                    {transfer.toLeague
                      ? (LEAGUES[transfer.toLeague as LeagueId]?.name ?? transfer.toLeague)
                      : "Liga no archivada"}
                  </div>
                </div>
              </div>
              <div className="text-left md:text-right">
                <div className="text-lg font-black tabular-nums">
                  {formatTransferFee(transfer.fee, transfer.type)}
                </div>
                <div className="text-[0.62rem] text-muted-foreground">
                  {transfer.type === "free"
                    ? "Sin coste"
                    : transfer.type.startsWith("loan")
                      ? "Cesión"
                      : "Importe registrado"}
                </div>
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="p-8">
          <HistoryEmpty>No hay operaciones que coincidan con los filtros.</HistoryEmpty>
        </div>
      )}
    </HistoryPanel>
  );
}

export function RetirementsArchivePanel({
  archives,
  selected,
}: {
  archives: SeasonArchive[];
  selected: SeasonArchive;
}) {
  const rows = selected.retirements ?? [];
  const allRows = archives
    .flatMap((archive) =>
      (archive.retirements ?? []).map((player) => ({ ...player, archivedSeason: archive.season })),
    )
    .sort(
      (a, b) =>
        b.archivedSeason.localeCompare(a.archivedSeason) ||
        a.playerName.localeCompare(b.playerName),
    );
  return (
    <div className="space-y-5">
      <HistoryPanel className="p-4 md:p-5">
        <h2 className="flex items-center gap-2 text-xl font-black">
          <History className="h-5 w-5 text-primary" />
          Retirados en {selected.season}
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Último club, edad, valoración y motivo registrado.
        </p>
        {rows.length ? (
          <div className="mt-4 grid gap-2 md:grid-cols-2">
            {rows.map((player) => (
              <div
                key={player.playerId}
                className="flex items-center gap-3 rounded-xl border border-border/40 bg-background/40 p-3"
              >
                {faceUrl(player.playerId) ? (
                  <PlayerFace name={player.playerName} image={faceUrl(player.playerId)} size={44} />
                ) : (
                  <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-secondary/50">
                    <History className="h-5 w-5 text-muted-foreground" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="truncate font-black">{player.playerName}</div>
                  <div className="mt-1 text-xs text-muted-foreground">
                    {player.age} años · {historicalTeam(player.lastClubId)?.name ?? "Agente libre"}{" "}
                    · OVR {player.ovr}
                  </div>
                  <div className="mt-1 text-[0.65rem] text-muted-foreground">
                    {player.reason === "age-and-injury"
                      ? "Edad y lesión larga"
                      : player.reason === "free-agent"
                        ? "Agente libre"
                        : "Edad"}
                  </div>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-4">
            <HistoryEmpty>No se registran retiradas en esta temporada.</HistoryEmpty>
          </div>
        )}
      </HistoryPanel>
      <HistoryPanel className="p-4">
        <h3 className="font-black">Histórico de retiradas</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Todas las despedidas archivadas en esta carrera.
        </p>
        <div className="mt-3 space-y-2">
          {allRows.map((player) => (
            <div
              key={`${player.playerId}-${player.archivedSeason}`}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-lg border border-border/40 bg-background/30 p-2.5"
            >
              <div className="flex min-w-0 items-center gap-2">
                {faceUrl(player.playerId) ? (
                  <PlayerFace name={player.playerName} image={faceUrl(player.playerId)} size={36} />
                ) : null}
                <div className="min-w-0">
                  <div className="truncate text-sm font-bold">{player.playerName}</div>
                  <div className="text-[0.65rem] text-muted-foreground">
                    {player.archivedSeason} · {player.age} años ·{" "}
                    {historicalTeam(player.lastClubId)?.name ?? "Agente libre"}
                  </div>
                </div>
              </div>
              <span className="rounded-md bg-secondary/60 px-2 py-1 text-xs font-black">
                OVR {player.ovr}
              </span>
            </div>
          ))}
          {!allRows.length && (
            <p className="text-sm text-muted-foreground">Todavía no se han archivado retiradas.</p>
          )}
        </div>
      </HistoryPanel>
    </div>
  );
}

export function MyClubHistoryPanel({
  archives,
  selected,
}: {
  archives: SeasonArchive[];
  selected: SeasonArchive;
}) {
  const teamId = selected.myTeamId;
  const timeline = [...archives]
    .sort((a, b) => seasonYear(a.season) - seasonYear(b.season))
    .map((archive) => ({
      archive,
      standing: archive.leagues
        .find((league) => league.leagueId === archive.myLeague)
        ?.table.find((row) => row.teamId === (archive.myTeamId ?? teamId)),
    }));
  const titles = archives
    .flatMap((archive) => {
      const clubInThatSeason = archive.myTeamId ?? teamId;
      if (!clubInThatSeason) return [];
      return [
        ...(archive.leagues ?? []).flatMap((league) =>
          league.tournamentChampions?.length
            ? league.tournamentChampions
                .filter((champion) => champion.championId === clubInThatSeason)
                .map((champion) => ({
                  season: archive.season,
                  title: `${champion.label} · ${LEAGUES[league.leagueId as LeagueId]?.name ?? league.leagueId}`,
                }))
            : league.championId === clubInThatSeason
              ? [
                  {
                    season: archive.season,
                    title: `Liga · ${LEAGUES[league.leagueId as LeagueId]?.name ?? league.leagueId}`,
                  },
                ]
              : [],
        ),
        ...(archive.domesticCupChampions ?? [])
          .filter((cup) => cup.teamId === clubInThatSeason)
          .map((cup) => ({
            season: archive.season,
            title: `Copa · ${LEAGUES[cup.leagueId as LeagueId]?.name ?? cup.leagueId}`,
          })),
        ...(archive.europeanChampions?.ucl === clubInThatSeason
          ? [{ season: archive.season, title: "Champions League" }]
          : []),
        ...(archive.europeanChampions?.uel === clubInThatSeason
          ? [{ season: archive.season, title: "Europa League" }]
          : []),
        ...(archive.europeanChampions?.uecl === clubInThatSeason
          ? [{ season: archive.season, title: "Conference League" }]
          : []),
        ...(archive.europeanChampions?.libertadores === clubInThatSeason
          ? [{ season: archive.season, title: "Copa Libertadores" }]
          : []),
        ...(archive.europeanChampions?.sudamericana === clubInThatSeason
          ? [{ season: archive.season, title: "Copa Sudamericana" }]
          : []),
        ...(archive.europeanChampions?.afc === clubInThatSeason
          ? [{ season: archive.season, title: "AFC Champions League Elite" }]
          : []),
        ...(archive.faseLChampions ?? [])
          .filter((comp) => comp.championId === clubInThatSeason)
          .map((comp) => ({
            season: archive.season,
            title: comp.kind === "clubworld" ? "Intercontinental" : comp.name,
          })),
      ];
    })
    .sort((a, b) => b.season.localeCompare(a.season));
  return (
    <div className="space-y-5">
      <HistoryPanel className="p-4 md:p-5">
        <h2 className="text-xl font-black">Evolución de tu club</h2>
        <div className="mt-3 flex items-center gap-3">
          {teamId ? (
            <ClubLabel teamId={teamId} size={38} />
          ) : (
            <span className="text-sm text-muted-foreground">El archivo no identifica tu club.</span>
          )}
          <div className="min-w-0">
            <div className="font-bold">
              {teamId ? (historicalTeam(teamId)?.name ?? teamId) : "Mi club"}
            </div>
            <div className="text-xs text-muted-foreground">
              {timeline.length} temporada(s) archivadas
            </div>
          </div>
        </div>
        {timeline.length ? (
          <div className="mt-5 overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead className="bg-secondary/20 text-[0.62rem] uppercase text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 text-left">Temporada</th>
                  <th className="px-3 py-2 text-left">Liga</th>
                  <th className="px-3 py-2 text-center">Posición</th>
                  <th className="px-3 py-2 text-center">Puntos</th>
                  <th className="px-3 py-2 text-center">DG</th>
                  <th className="px-3 py-2 text-center">Presupuesto final</th>
                </tr>
              </thead>
              <tbody>
                {timeline.map(({ archive, standing }) => (
                  <tr key={archive.season} className="border-t border-border/30">
                    <td className="px-3 py-2 font-bold">{archive.season}</td>
                    <td className="px-3 py-2 text-muted-foreground">
                      {LEAGUES[archive.myLeague as LeagueId]?.name ?? archive.myLeague ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-center font-black">
                      {standing?.position ?? archive.myFinalPosition ?? "—"}
                    </td>
                    <td className="px-3 py-2 text-center">{standing?.points ?? "—"}</td>
                    <td className="px-3 py-2 text-center">
                      {standing ? (standing.gd > 0 ? `+${standing.gd}` : standing.gd) : "—"}
                    </td>
                    <td className="px-3 py-2 text-center">
                      {archive.financeSummary
                        ? `${(archive.financeSummary.nextBudget / 1_000_000).toLocaleString("es-ES", { maximumFractionDigits: 1 })} M€`
                        : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="mt-4">
            <HistoryEmpty>Aún no hay temporadas para comparar.</HistoryEmpty>
          </div>
        )}
      </HistoryPanel>
      <HistoryPanel className="p-4">
        <h3 className="font-black">Palmarés de tu club</h3>
        <div className="mt-3 flex flex-wrap gap-2">
          {titles.map((item, index) => (
            <span
              key={`${item.season}-${item.title}-${index}`}
              className="rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-xs font-bold"
            >
              {item.title} · {item.season}
            </span>
          ))}
          {!titles.length && (
            <p className="text-sm text-muted-foreground">No se han archivado títulos de tu club.</p>
          )}
        </div>
      </HistoryPanel>
    </div>
  );
}

export function HistoricalRecordsPanel({
  archives,
  clubPalmares,
  playerPalmares,
}: {
  archives: SeasonArchive[];
  clubPalmares: ReturnType<(typeof import("@/lib/season/seasonHistory"))["buildClubPalmares"]>;
  playerPalmares: ReturnType<(typeof import("@/lib/season/seasonHistory"))["buildPlayerPalmares"]>;
}) {
  const seasonGoalRecord = archives
    .flatMap((archive) =>
      (archive.playerSeasonRecords ?? []).map((record) => ({ ...record, season: archive.season })),
    )
    .sort((a, b) => b.goals - a.goals)[0];
  const seasonAssistRecord = archives
    .flatMap((archive) =>
      (archive.playerSeasonRecords ?? []).map((record) => ({ ...record, season: archive.season })),
    )
    .sort((a, b) => b.assists - a.assists)[0];
  const highestTransfer = archives
    .flatMap((archive) =>
      (archive.seasonTransfers ?? archive.featuredTransfers ?? []).map((transfer) => ({
        ...transfer,
        season: archive.season,
      })),
    )
    .sort((a, b) => b.fee - a.fee)[0];
  const topCareerGoals = [...playerPalmares].sort((a, b) => b.careerGoals - a.careerGoals)[0];
  const topClub = [...clubPalmares].sort((a, b) => b.totalTitles - a.totalTitles)[0];
  const bestHonours = [...playerPalmares].sort(
    (a, b) => b.titles.length + b.awards.length - a.titles.length - a.awards.length,
  )[0];
  const cards = [
    {
      label: "Más goles en una temporada",
      value: seasonGoalRecord?.playerName ?? "Sin datos",
      playerId: seasonGoalRecord?.playerId,
      detail: seasonGoalRecord
        ? `${seasonGoalRecord.goals} goles · ${seasonGoalRecord.season}`
        : "Estadísticas no archivadas",
    },
    {
      label: "Más asistencias en una temporada",
      value: seasonAssistRecord?.playerName ?? "Sin datos",
      playerId: seasonAssistRecord?.playerId,
      detail: seasonAssistRecord
        ? `${seasonAssistRecord.assists} asistencias · ${seasonAssistRecord.season}`
        : "Estadísticas no archivadas",
    },
    {
      label: "Mayor traspaso archivado",
      value: highestTransfer?.playerName ?? "Sin datos",
      playerId: highestTransfer?.playerId,
      detail: highestTransfer
        ? `${formatTransferFee(highestTransfer.fee, highestTransfer.type)} · ${highestTransfer.season}`
        : "No hay operaciones archivadas",
    },
    {
      label: "Máximo goleador histórico",
      value: topCareerGoals?.playerName ?? "Sin datos",
      playerId: topCareerGoals?.playerId,
      detail: topCareerGoals
        ? `${topCareerGoals.careerGoals} goles · ${topCareerGoals.seasonsPlayed} temporadas`
        : "No hay estadísticas individuales",
    },
    {
      label: "Club con más títulos",
      value: topClub ? (historicalTeam(topClub.teamId)?.name ?? topClub.teamId) : "Sin datos",
      playerId: undefined,
      detail: topClub ? `${topClub.totalTitles} títulos` : "No hay títulos archivados",
    },
    {
      label: "Jugador más laureado",
      value: bestHonours?.playerName ?? "Sin datos",
      playerId: bestHonours?.playerId,
      detail: bestHonours
        ? `${bestHonours.titles.length} títulos y ${bestHonours.awards.length} premios`
        : "No hay premios archivados",
    },
  ];
  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map((card) => {
          const image = card.playerId ? faceUrl(card.playerId) : undefined;
          return (
            <HistoryPanel key={card.label} className="p-4">
              <div className="text-[0.65rem] font-black uppercase tracking-wider text-muted-foreground">
                {card.label}
              </div>
              <div className="mt-2 flex min-w-0 items-center gap-3">
                {card.playerId &&
                  (image ? (
                    <PlayerFace name={card.value} image={image} size={48} />
                  ) : (
                    <div className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-black text-primary">
                      {card.value.slice(0, 2).toUpperCase()}
                    </div>
                  ))}
                <div className="min-w-0">
                  <div className="truncate text-xl font-black">{card.value}</div>
                  <div className="mt-1 text-xs text-muted-foreground">{card.detail}</div>
                </div>
              </div>
            </HistoryPanel>
          );
        })}
      </div>
      <HistoryPanel className="p-4">
        <h3 className="font-black">Cobertura del archivo</h3>
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <div className="rounded-lg bg-background/50 p-3">
            <div className="text-2xl font-black">{archives.length}</div>
            <div className="text-xs text-muted-foreground">Temporadas</div>
          </div>
          <div className="rounded-lg bg-background/50 p-3">
            <div className="text-2xl font-black">
              {archives.reduce(
                (sum, archive) =>
                  sum + (archive.seasonTransfers?.length ?? archive.featuredTransfers?.length ?? 0),
                0,
              )}
            </div>
            <div className="text-xs text-muted-foreground">Operaciones de mercado</div>
          </div>
          <div className="rounded-lg bg-background/50 p-3">
            <div className="text-2xl font-black">
              {archives.reduce(
                (sum, archive) => sum + (archive.playerSeasonRecords?.length ?? 0),
                0,
              )}
            </div>
            <div className="text-xs text-muted-foreground">Registros jugador-temporada</div>
          </div>
        </div>
        <p className="mt-3 text-[0.65rem] text-muted-foreground">
          Los récords solo utilizan datos realmente archivados. Las temporadas antiguas pueden no
          incluir asistencias o todos los movimientos del mercado.
        </p>
      </HistoryPanel>
    </div>
  );
}

export function ClubsPalmaresPanel({
  entries,
}: {
  entries: ReturnType<(typeof import("@/lib/season/seasonHistory"))["buildClubPalmares"]>;
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("titles");
  const visible = [...entries]
    .filter((entry) =>
      (historicalTeam(entry.teamId)?.name ?? entry.teamId)
        .toLocaleLowerCase()
        .includes(query.toLocaleLowerCase()),
    )
    .sort((a, b) =>
      sort === "name"
        ? (historicalTeam(a.teamId)?.name ?? a.teamId).localeCompare(
            historicalTeam(b.teamId)?.name ?? b.teamId,
          )
        : sort === "league"
          ? b.leagueTitles - a.leagueTitles || a.teamId.localeCompare(b.teamId)
          : b.totalTitles - a.totalTitles || a.teamId.localeCompare(b.teamId),
    );
  return (
    <HistoryPanel className="overflow-hidden">
      <div className="border-b border-border/50 p-4 md:p-5">
        <h2 className="text-xl font-black">Palmarés de clubes</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Histórico global, acumulado por título y por temporada.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="min-w-48 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm"
            placeholder="Buscar club…"
          />
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value)}
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
          >
            <option value="titles">Más títulos</option>
            <option value="league">Más ligas</option>
            <option value="name">Nombre</option>
          </select>
        </div>
      </div>
      {visible.length ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="bg-secondary/20 text-[0.62rem] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3 text-left">Club</th>
                <th className="px-3 py-3 text-center">Total</th>
                <th className="px-3 py-3 text-center">Liga</th>
                <th className="px-3 py-3 text-center">Copa</th>
                <th className="px-3 py-3 text-center">UCL</th>
                <th className="px-3 py-3 text-center">UEL</th>
                <th className="px-3 py-3 text-center">UECL</th>
                <th className="px-4 py-3 text-right">Temporadas</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((entry, index) => (
                <tr key={entry.teamId} className="border-t border-border/30 hover:bg-secondary/15">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2">
                      <span className="w-5 text-xs font-black text-muted-foreground">
                        {index + 1}
                      </span>
                      <ClubLabel teamId={entry.teamId} />
                    </div>
                  </td>
                  <td className="px-3 py-3 text-center font-black tabular-nums">
                    {entry.totalTitles}
                  </td>
                  <td className="px-3 py-3 text-center">{entry.leagueTitles}</td>
                  <td className="px-3 py-3 text-center">{entry.domesticCupTitles}</td>
                  <td className="px-3 py-3 text-center">{entry.uclTitles}</td>
                  <td className="px-3 py-3 text-center">{entry.uelTitles}</td>
                  <td className="px-3 py-3 text-center">{entry.ueclTitles}</td>
                  <td className="px-4 py-3 text-right text-xs text-muted-foreground">
                    {entry.seasons.join(", ")}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="p-8">
          <HistoryEmpty>
            No hay clubes que coincidan con la búsqueda o todavía no hay títulos.
          </HistoryEmpty>
        </div>
      )}
    </HistoryPanel>
  );
}

export function PlayersPalmaresPanel({
  entries,
}: {
  entries: ReturnType<(typeof import("@/lib/season/seasonHistory"))["buildPlayerPalmares"]>;
}) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState("goals");
  const visible = [...entries]
    .filter((player) => player.playerName.toLocaleLowerCase().includes(query.toLocaleLowerCase()))
    .sort((a, b) =>
      sort === "titles"
        ? b.titles.length - a.titles.length || b.awards.length - a.awards.length
        : sort === "awards"
          ? b.awards.length - a.awards.length
          : b.careerGoals - a.careerGoals || a.playerName.localeCompare(b.playerName),
    );
  return (
    <HistoryPanel className="overflow-hidden">
      <div className="border-b border-border/50 p-4 md:p-5">
        <h2 className="text-xl font-black">Palmarés individual</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Goles, asistencias, temporadas, títulos y premios acumulados.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            className="min-w-48 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm"
            placeholder="Buscar jugador…"
          />
          <select
            value={sort}
            onChange={(event) => setSort(event.target.value)}
            className="rounded-lg border border-border bg-background px-3 py-2 text-sm"
          >
            <option value="goals">Más goles</option>
            <option value="titles">Más títulos</option>
            <option value="awards">Más premios</option>
          </select>
        </div>
      </div>
      {visible.length ? (
        <div className="grid gap-3 p-3 md:grid-cols-2 md:p-4">
          {visible.map((player, index) => (
            <article
              key={`${player.playerId ?? player.playerName}-${index}`}
              className="rounded-xl border border-border/50 bg-background/40 p-3"
            >
              <div className="flex items-center gap-3">
                {player.playerId && faceUrl(player.playerId) ? (
                  <PlayerFace name={player.playerName} image={faceUrl(player.playerId)} size={48} />
                ) : (
                  <div className="grid h-12 w-12 place-items-center rounded-full bg-primary/10 text-primary">
                    <Star className="h-5 w-5" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="truncate font-black">{player.playerName}</div>
                  <div className="text-xs text-muted-foreground">
                    {player.careerGoals} goles · {player.careerAssists} asistencias ·{" "}
                    {player.seasonsPlayed} temp. · {player.titles.length} títulos ·{" "}
                    {player.awards.length} premios
                  </div>
                </div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {player.titles.slice(-4).map((title, titleIndex) => (
                  <span
                    key={`${title.season}-${title.title}-${titleIndex}`}
                    className="rounded-md border border-primary/20 bg-primary/5 px-2 py-1 text-[0.62rem] font-bold"
                  >
                    {title.title} · {title.season}
                  </span>
                ))}
                {player.awards.slice(-4).map((award, awardIndex) => (
                  <span
                    key={`${award.season}-${award.category}-${awardIndex}`}
                    className="rounded-md border border-amber-400/20 bg-amber-400/5 px-2 py-1 text-[0.62rem] font-bold"
                  >
                    {award.category} · {award.season}
                  </span>
                ))}
                {player.topScorerSeasons.map((season) => (
                  <span
                    key={`top-${season.season}`}
                    className="rounded-md border border-amber-400/20 bg-amber-400/5 px-2 py-1 text-[0.62rem] font-bold"
                  >
                    Máximo goleador · {season.season} ({season.goals})
                  </span>
                ))}
              </div>
            </article>
          ))}
        </div>
      ) : (
        <div className="p-8">
          <HistoryEmpty>
            No hay jugadores que coincidan con la búsqueda o faltan registros históricos.
          </HistoryEmpty>
        </div>
      )}
    </HistoryPanel>
  );
}

/** Palmarés is aggregated only when its tab is mounted, not on history-page startup. */
export function ClubsPalmaresTab({ archives }: { archives: SeasonArchive[] }) {
  const entries = useMemo(() => buildClubPalmares(archives), [archives]);
  return <ClubsPalmaresPanel entries={entries} />;
}

export function PlayersPalmaresTab({ archives }: { archives: SeasonArchive[] }) {
  const entries = useMemo(() => buildPlayerPalmares(archives), [archives]);
  return <PlayersPalmaresPanel entries={entries} />;
}

export function HistoricalRecordsTab({ archives }: { archives: SeasonArchive[] }) {
  const clubs = useMemo(() => buildClubPalmares(archives), [archives]);
  const players = useMemo(() => buildPlayerPalmares(archives), [archives]);
  return (
    <HistoricalRecordsPanel archives={archives} clubPalmares={clubs} playerPalmares={players} />
  );
}

export function TeamOfSeasonPanel({ archive }: { archive: SeasonArchive }) {
  const XI_FORMATION = "Táctica 4-3-3 con mediocentro ofensivo";
  const roleOrder = { GK: 0, DEF: 1, MID: 2, FWD: 3 } as const;
  // Normaliza también los archivos ya creados: el slot antiguo puede estar mal
  // guardado por haber priorizado una posición alternativa (p. ej. Dembélé).
  const players = (archive.teamOfSeason ?? [])
    .map((player) => ({
      ...player,
      slot: seasonPositionGroup([player.position ?? "", player.slot]) ?? player.slot,
    }))
    .sort((a, b) => roleOrder[a.slot] - roleOrder[b.slot]);
  const eleven = players.slice(0, 11).map((player, index) => ({
    label: player.position?.split(/[/,|;]/)[0] || player.slot,
    natural: true,
    teamId: player.clubId ?? undefined,
    player: {
      ID: Number.parseInt(player.playerId, 10) || index + 1,
      Name: player.playerName,
      OVR: Number(player.ovr) || 0,
      PAC: 0,
      SHO: 0,
      PAS: 0,
      DRI: 0,
      DEF: 0,
      PHY: 0,
      Position: player.position?.split(/[/,|;]/)[0] || player.slot,
      Age: 0,
      Team: player.clubId ?? "",
      League: "",
      card: faceUrl(player.playerId),
    },
  }));
  const roleLabel = {
    GK: "Portero",
    DEF: "Defensa",
    MID: "Centrocampista",
    FWD: "Delantero",
  } as const;
  return (
    <div className="space-y-4">
      <HistoryPanel className="p-4 md:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-black">Once de la temporada · {archive.season}</h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted-foreground">
              Selección calculada al cierre de la temporada a partir de valoración, apariciones,
              goles y asistencias. Es un once estadístico del juego, no un premio oficial
              independiente.
            </p>
          </div>
          <span className="rounded-lg bg-primary/10 px-3 py-2 text-xs font-black text-primary">
            {players.length}/11 jugadores
          </span>
        </div>
        {eleven.length ? (
          <div className="mx-auto mt-5 grid max-w-4xl gap-5 lg:grid-cols-[minmax(260px,0.9fr)_minmax(0,1.1fr)]">
            <TypicalElevenPitch
              eleven={eleven as any}
              formation={XI_FORMATION}
              className="mx-auto w-full max-w-[340px]"
            />
            <div className="space-y-2">
              {players.map((player) => (
                <div
                  key={player.playerId}
                  className="flex items-center gap-3 rounded-xl border border-border/40 bg-background/40 p-2.5"
                >
                  <div className="relative shrink-0">
                    {faceUrl(player.playerId) ? (
                      <PlayerFace
                        name={player.playerName}
                        image={faceUrl(player.playerId)}
                        size={40}
                      />
                    ) : (
                      <div className="grid h-10 w-10 place-items-center rounded-full bg-primary/10 text-xs font-black text-primary">
                        {player.playerName.slice(0, 2).toUpperCase()}
                      </div>
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-black">{player.playerName}</div>
                    <div className="text-[0.65rem] text-muted-foreground">
                      {roleLabel[player.slot]} · {player.position} ·{" "}
                      {historicalTeam(player.clubId)?.name ?? "Sin club archivado"}
                    </div>
                    <div className="text-[0.65rem] text-muted-foreground">
                      {player.appearances} PJ · {player.goals} G · {player.assists} A
                    </div>
                  </div>
                  <span className="rounded-md border border-border/50 px-2 py-1 text-xs font-black">
                    {player.ovr} OVR
                  </span>
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="mt-4">
            <HistoryEmpty>
              Esta temporada se archivó sin datos suficientes de posición y participación para
              formar un once.
            </HistoryEmpty>
          </div>
        )}
      </HistoryPanel>
    </div>
  );
}

/** Tu carrera: palmarés temporada a temporada, récords de tu era, once
 *  histórico y partidos memorables, todo de los archivos reales. */
export function CareerHistoryTab({ archives }: { archives: SeasonArchive[] }) {
  const career = useMemo(() => buildCareerHistory(archives), [archives]);
  const myRivalries = useMemo(() => {
    if (!career.teamId || !archives.length) return [];
    const latestYear = Math.max(...archives.map((a) => seasonYear(a.season)));
    const all = buildDynamicRivalries(archives, `${latestYear + 1}/${String(latestYear + 2).slice(2)}`);
    return [...all.values()]
      .filter((r) => r.a === career.teamId || r.b === career.teamId)
      .sort((x, y) => y.score - x.score)
      .slice(0, 8);
  }, [archives, career.teamId]);
  if (!career.teamId) {
    return (
      <HistoryPanel className="p-8">
        <HistoryEmpty>El archivo no identifica tu club todavía.</HistoryEmpty>
      </HistoryPanel>
    );
  }
  const roleLabel = { GK: "Portero", DEF: "Defensa", MID: "Centrocampista", FWD: "Delantero" } as const;
  return (
    <div className="space-y-5">
      <HistoryPanel className="p-4 md:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <ClubLabel teamId={career.teamId} size={42} />
            <div>
              <h2 className="text-xl font-black">Tu carrera</h2>
              <p className="text-xs text-muted-foreground">
                {career.seasons.length} temporada(s) cerradas · {career.totalTitles} título(s)
              </p>
            </div>
          </div>
          <span className="rounded-lg bg-primary/10 px-3 py-2 text-xs font-black text-primary">
            {career.totalTitles} 🏆
          </span>
        </div>
        {career.hasLegacySeasons && (
          <p className="mt-3 rounded-lg border border-border/50 bg-background/40 p-3 text-xs text-muted-foreground">
            Las temporadas cerradas antes de esta versión no guardaban los partidos de tu club:
            rachas, goleadas y partidos memorables cuentan desde la primera temporada que cierres
            ahora. El resto se reconstruye de lo ya archivado.
          </p>
        )}
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="bg-secondary/20 text-[0.62rem] uppercase text-muted-foreground">
              <tr>
                <th className="px-3 py-2 text-left">Temporada</th>
                <th className="px-3 py-2 text-center">Pos.</th>
                <th className="px-3 py-2 text-center">Pts</th>
                <th className="px-3 py-2 text-center">G-E-P</th>
                <th className="px-3 py-2 text-center">Goles</th>
                <th className="px-3 py-2 text-left">Títulos</th>
                <th className="px-3 py-2 text-left">Máximo goleador</th>
                <th className="px-3 py-2 text-left">Mejor jugador</th>
              </tr>
            </thead>
            <tbody>
              {[...career.seasons].reverse().map((row) => (
                <tr key={row.season} className="border-t border-border/30">
                  <td className="px-3 py-2 font-black">{row.season}</td>
                  <td className="px-3 py-2 text-center font-black">{row.position ?? "—"}º</td>
                  <td className="px-3 py-2 text-center">{row.points ?? "—"}</td>
                  <td className="px-3 py-2 text-center">
                    {row.won != null ? `${row.won}-${row.drawn}-${row.lost}` : "—"}
                  </td>
                  <td className="px-3 py-2 text-center">
                    {row.gf != null ? `${row.gf}-${row.ga}` : "—"}
                  </td>
                  <td className="px-3 py-2">
                    {row.titles.length ? (
                      <span className="flex flex-wrap gap-1">
                        {row.titles.map((title) => (
                          <span key={title} className="rounded-md border border-primary/25 bg-primary/10 px-2 py-0.5 text-[0.65rem] font-black text-primary">
                            🏆 {title}
                          </span>
                        ))}
                      </span>
                    ) : (
                      <span className="text-muted-foreground">—</span>
                    )}
                  </td>
                  <td className="px-3 py-2">
                    {row.topScorer ? `${row.topScorer.playerName} (${row.topScorer.goals})` : "—"}
                  </td>
                  <td className="px-3 py-2">
                    {row.bestPlayer ? (
                      <span>
                        <span className="font-bold">{row.bestPlayer.playerName}</span>
                        <span className="block text-[0.65rem] text-muted-foreground">{row.bestPlayer.detail}</span>
                      </span>
                    ) : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </HistoryPanel>

      <div>
        <h3 className="mb-3 text-lg font-black">Récords de tu era</h3>
        {career.records.length ? (
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {career.records.map((record) => (
              <HistoryPanel key={record.label} className="p-4">
                <div className="text-[0.65rem] font-black uppercase tracking-wider text-muted-foreground">
                  {record.label}
                </div>
                <div className="mt-2 flex min-w-0 items-center gap-3">
                  {record.playerId && faceUrl(record.playerId) ? (
                    <PlayerFace name={record.value} image={faceUrl(record.playerId)} size={48} />
                  ) : null}
                  <div className="min-w-0">
                    <div className="truncate text-xl font-black">{record.value}</div>
                    <div className="mt-1 text-xs text-muted-foreground">{record.detail}</div>
                  </div>
                </div>
              </HistoryPanel>
            ))}
          </div>
        ) : (
          <HistoryPanel className="p-6">
            <HistoryEmpty>Todavía no hay récords archivados de tu club.</HistoryEmpty>
          </HistoryPanel>
        )}
      </div>

      <HistoryPanel className="p-4 md:p-5">
        <h3 className="text-lg font-black">Once de tu era</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Por rendimiento acumulado en tu club, cada uno en su demarcación natural.
        </p>
        {career.eraEleven.length ? (
          <div className="mt-4 grid gap-2 md:grid-cols-2">
            {career.eraEleven.map((player) => (
              <div key={player.playerId} className="flex items-center gap-3 rounded-xl border border-border/40 bg-background/40 p-2.5">
                {faceUrl(player.playerId) ? (
                  <PlayerFace name={player.playerName} image={faceUrl(player.playerId)} size={44} />
                ) : (
                  <div className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-primary/10 text-xs font-black text-primary">
                    {player.playerName.slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-black">{player.playerName}</span>
                    {player.nationality ? <CountryFlag country={player.nationality} size="sm" /> : null}
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {roleLabel[player.slot]} · {player.position.split("/")[0]} · {player.appearances} partidos ·{" "}
                    {player.goals} goles · {player.assists} asistencias · {player.seasons} temp.
                  </div>
                </div>
                <span className="rounded-md bg-secondary/60 px-2 py-1 text-xs font-black">{player.ovr}</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-4">
            <HistoryEmpty>Sin registros de jugadores de tu club todavía.</HistoryEmpty>
          </div>
        )}
      </HistoryPanel>


      <HistoryPanel className="p-4 md:p-5">
        <h3 className="text-lg font-black">Tus rivalidades</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Las que han nacido en tu partida por jugaros la liga, finales o el ascenso varias
          veces. Se notan en el campo como un derbi y se enfrían si dejáis de cruzaros en
          partidos grandes.
        </p>
        {myRivalries.length ? (
          <div className="mt-4 space-y-2">
            {myRivalries.map((rivalry) => {
              const otherId = rivalry.a === career.teamId ? rivalry.b : rivalry.a;
              return (
                <div
                  key={`${rivalry.a}-${rivalry.b}`}
                  className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-border/40 bg-background/40 p-3"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md border border-primary/25 bg-primary/10 px-2 py-0.5 text-[0.65rem] font-black text-primary">
                        {rivalry.level}
                      </span>
                      <ClubLabel teamId={otherId} size={24} />
                    </div>
                    <div className="mt-1 text-xs capitalize text-muted-foreground">
                      {rivalry.reason} · último duelo grande: {rivalry.lastSeason}
                    </div>
                  </div>
                  <span className="rounded-md bg-secondary/60 px-2 py-1 text-xs font-black">
                    {Math.round(rivalry.intensity * 100)}%
                  </span>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="mt-4">
            <HistoryEmpty>
              Todavía ninguna: nace cuando te juegas la liga, una final o el ascenso contra el
              mismo equipo varias veces en pocos años.
            </HistoryEmpty>
          </div>
        )}
      </HistoryPanel>

      <HistoryPanel className="p-4 md:p-5">
        <h3 className="text-lg font-black">Partidos que marcaron tu carrera</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Finales, derbis y clásicos, remontadas probadas por la secuencia de goles y goleadas.
        </p>
        {career.memorable.length ? (
          <div className="mt-4 space-y-2">
            {career.memorable.map((item) => (
              <div
                key={`${item.season}-${item.match.id}-${item.match.homeId}-${item.match.awayId}`}
                className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 rounded-xl border border-border/40 bg-background/40 p-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-md border border-primary/25 bg-primary/10 px-2 py-0.5 text-[0.65rem] font-black text-primary">
                      {item.tag}
                    </span>
                    <span className="text-xs font-bold">
                      {historicalTeam(item.match.homeId)?.name ?? item.match.homeId}{" "}
                      {item.match.homeGoals}-{item.match.awayGoals}{" "}
                      {historicalTeam(item.match.awayId)?.name ?? item.match.awayId}
                      {item.match.homePenalties != null
                        ? ` (${item.match.homePenalties}-${item.match.awayPenalties} pen.)`
                        : ""}
                    </span>
                  </div>
                  <div className="mt-1 text-[0.65rem] text-muted-foreground">
                    {item.match.competitionLabel ?? item.match.leagueId}
                    {item.match.round ? ` · ${item.match.round}` : ""} · {item.season}
                    {item.match.date ? ` · ${item.match.date}` : ""}
                  </div>
                </div>
                <span className={`rounded-md px-2 py-1 text-xs font-black ${item.myGoals > item.theirGoals ? "bg-emerald-500/15 text-emerald-500" : item.myGoals === item.theirGoals ? "bg-secondary/60" : "bg-red-500/15 text-red-500"}`}>
                  {item.myGoals > item.theirGoals ? "Victoria" : item.myGoals === item.theirGoals ? "Empate" : "Derrota"}
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="mt-4">
            <HistoryEmpty>
              Aún no hay finales, derbis ni goleadas archivados. Empiezan a contar al cerrar la
              próxima temporada.
            </HistoryEmpty>
          </div>
        )}
      </HistoryPanel>
    </div>
  );
}
