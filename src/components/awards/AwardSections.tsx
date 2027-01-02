/** Secciones de Premios: resumen, premios individuales, Europa y ligas. */
import { useMemo } from "react";
import { CalendarDays } from "lucide-react";
import { LEAGUES, type LeagueId } from "@/data/teams";
import type {
  AwardPlayer,
  AwardsSnapshot,
  BallonDorCandidate,
  MonthlyAward,
  MonthlyPeriod,
  RankedAwardPlayer,
} from "@/lib/awards";
import type { EuropeanCompetition } from "@/lib/awardsCore";
import { resolveCurrentPlayerClub } from "@/lib/playerClub";
import { faceUrl } from "@/lib/playerFaces";
import { LeagueLogo } from "@/components/LeagueLogo";
import { PlayerFace } from "@/components/PlayerFace";
import { PlayersLoading } from "@/components/PlayersLoading";
import {
  CompetitionPicker,
  CompetitionSteps,
  MatchPanel,
} from "@/components/competition/CompetitionUi";
import { HistoryNote, SubTabs } from "@/components/history/HistoryPrimitives";
import {
  AwardEleven,
  AwardRanking,
  AwardShelf,
  AwardWinner,
  decimals,
  MoreLink,
  type AwardColumn,
  type OpenPlayer,
} from "./AwardPieces";

export type AwardTab =
  "resumen" | "balon" | "golden-boy" | "bota" | "pase" | "guante" | "europa" | "ligas";

type SectionProps = { snapshot: AwardsSnapshot; myTeamId: string; onOpen: OpenPlayer };

const rating: AwardColumn<AwardPlayer> = {
  label: "Nota",
  title: "Nota media de la temporada",
  always: true,
  value: (player) => decimals(player.averageRating, 2),
};
const seasonNote = (player: AwardPlayer) =>
  `${player.seasonAppearances} PJ · ${player.seasonGoals} G · ${player.seasonAssists} A`;
const times = (value: number) => `×${String(value).replace(".", ",")}`;

const ballonStats = (winner: BallonDorCandidate | undefined) =>
  winner
    ? [
        { label: "Nota media", value: decimals(winner.averageRating, 2) },
        { label: "Goles", value: winner.seasonGoals },
        { label: "Asistencias", value: winner.seasonAssists },
        { label: "MVP", value: winner.seasonMVPs },
        { label: "Títulos", value: winner.titles },
      ]
    : [];

export function BallonSection({ snapshot, myTeamId, onOpen }: SectionProps) {
  const { ballon, ballonRanking: ranking } = snapshot;
  const winner = ranking[0];
  return (
    <div className="cp-stack">
      <AwardWinner
        title="Balón de Oro"
        player={winner ?? null}
        provisional={ballon.provisional}
        stats={ballonStats(winner)}
        emptyText="Hacen falta al menos 10 partidos para ser candidato."
        onOpen={onOpen}
      />
      <AwardRanking
        title="Los 30 candidatos"
        entries={ranking}
        columns={[
          rating,
          { label: "Goles", value: (c) => c.seasonGoals, always: true },
          { label: "Asist.", title: "Asistencias", value: (c) => c.seasonAssists },
          { label: "MVP", title: "Mejor del partido", value: (c) => c.seasonMVPs },
          { label: "Títulos", value: (c) => c.titles },
        ]}
        myTeamId={myTeamId}
        onOpen={onOpen}
      />
    </div>
  );
}

/** Golden Boy, Bota, Pase y Guante de Oro: misma página con sus columnas. */
export function IndividualSection({
  award,
  snapshot,
  myTeamId,
  onOpen,
}: SectionProps & { award: "golden-boy" | "bota" | "pase" | "guante" }) {
  const config = useMemo(() => {
    const coefficient: AwardColumn<RankedAwardPlayer> = {
      label: "Liga",
      title: "Coeficiente de su liga",
      value: (p) => times(p.leagueMultiplier),
    };
    const played: AwardColumn<RankedAwardPlayer> = {
      label: "PJ",
      title: "Partidos de liga",
      value: (p) => p.leagueAppearances,
    };
    switch (award) {
      case "golden-boy":
        return {
          title: "Golden Boy",
          source: snapshot.goldenBoy,
          entries: snapshot.goldenBoyRanking,
          note: "Menores de 22 años en ligas europeas. Se decide como el Balón de Oro, con un pequeño plus por potencial.",
          empty: "Ningún menor de 22 años tiene partidos suficientes todavía.",
          columns: [
            { label: "Edad", value: (p) => p.age, always: true },
            rating,
            { label: "PJ", title: "Partidos", value: (p) => p.seasonAppearances },
            { label: "Goles", value: (p) => p.seasonGoals },
            { label: "Asist.", title: "Asistencias", value: (p) => p.seasonAssists },
          ] as AwardColumn<RankedAwardPlayer>[],
          stats: (p: RankedAwardPlayer) => [
            { label: "Edad", value: p.age },
            { label: "Nota media", value: decimals(p.averageRating, 2) },
            { label: "Goles", value: p.seasonGoals },
            { label: "Asistencias", value: p.seasonAssists },
          ],
        };
      case "bota":
      case "pase": {
        const goals = award === "bota";
        const count = (p: RankedAwardPlayer) => (goals ? p.leagueGoals : p.leagueAssists);
        const name = goals ? "Goles" : "Asistencias";
        return {
          title: goals ? "Bota de Oro" : "Pase de Oro",
          source: goals ? snapshot.shoe.award : snapshot.pass.award,
          entries: goals ? snapshot.shoe.leaderboard : snapshot.pass.leaderboard,
          note: `${name} de liga por el coeficiente de cada campeonato: ×2 en las cinco grandes ligas, ×1,5 en el resto de primeras europeas y ×1 en las demás.`,
          empty: "Todavía no se ha jugado la liga.",
          columns: [
            {
              label: goals ? name : "Asist.",
              title: `${name} de liga`,
              value: count,
              always: true,
            },
            coefficient,
            played,
            {
              label: "Por partido",
              value: (p) => decimals(count(p) / Math.max(1, p.leagueAppearances), 2),
            },
            rating,
          ] as AwardColumn<RankedAwardPlayer>[],
          stats: (p: RankedAwardPlayer) => [
            { label: `${name} de liga`, value: count(p) },
            { label: "Coeficiente", value: times(p.leagueMultiplier) },
            { label: "Partidos", value: p.leagueAppearances },
            { label: "Nota media", value: decimals(p.averageRating, 2) },
          ],
        };
      }
      default: {
        const europe = (p: RankedAwardPlayer) =>
          p.uclCleanSheets + p.uelCleanSheets + p.ueclCleanSheets;
        return {
          title: "Guante de Oro",
          source: snapshot.glove,
          entries: snapshot.gloveRanking,
          note: "Porterías a cero en liga y en Europa. Cuentan más cuanto más fuerte es la liga.",
          empty: "Ningún portero ha jugado en liga todavía.",
          columns: [
            {
              label: "En liga",
              title: "Porterías a cero en liga",
              value: (p) => p.leagueCleanSheets,
              always: true,
            },
            { label: "En Europa", title: "Porterías a cero en Europa", value: europe },
            played,
            rating,
          ] as AwardColumn<RankedAwardPlayer>[],
          stats: (p: RankedAwardPlayer) => [
            { label: "A cero en liga", value: p.leagueCleanSheets },
            { label: "A cero en Europa", value: europe(p) },
            { label: "Partidos de liga", value: p.leagueAppearances },
            { label: "Nota media", value: decimals(p.averageRating, 2) },
          ],
        };
      }
    }
  }, [award, snapshot]);
  const winner = config.entries[0];
  return (
    <div className="cp-stack">
      <AwardWinner
        title={config.title}
        player={winner ?? null}
        provisional={config.source.provisional}
        stats={winner ? config.stats(winner) : []}
        emptyText={config.empty}
        onOpen={onOpen}
      >
        <p className="hs-source">{config.note}</p>
      </AwardWinner>
      <AwardRanking
        title="Clasificación"
        detail={`${config.entries.length} mejores`}
        entries={config.entries}
        columns={config.columns}
        myTeamId={myTeamId}
        onOpen={onOpen}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */

const EUROPE = {
  ucl: { name: "Champions League", short: "Champions" },
  uel: { name: "Europa League", short: "Europa League" },
  uecl: { name: "Conference League", short: "Conference" },
} as const;

const europeStats = (player: AwardPlayer, id: EuropeanCompetition) => ({
  goals: player[`${id}Goals`],
  assists: player[`${id}Assists`],
  mvps: player[`${id}Motm`],
  played: player[`${id}Appearances`],
});

export function EuropeSection({
  snapshot,
  onOpen,
  value,
  onChange,
  finished,
}: Omit<SectionProps, "myTeamId"> & {
  value: EuropeanCompetition;
  onChange: (value: EuropeanCompetition) => void;
  /** La competición ya tiene campeón: el premio es definitivo. */
  finished: boolean;
}) {
  const { name } = EUROPE[value];
  const [ranking, xi] = {
    ucl: [snapshot.championsRanking, snapshot.championsXI] as const,
    uel: [snapshot.europaLeagueRanking, snapshot.europaLeagueXI] as const,
    uecl: [snapshot.conferenceLeagueRanking, snapshot.conferenceLeagueXI] as const,
  }[value];
  const winner = ranking[0];
  const stats = winner && europeStats(winner, value);
  return (
    <div className="cp-stack">
      <SubTabs
        label="Competición europea"
        value={value}
        onChange={onChange}
        tabs={(Object.keys(EUROPE) as EuropeanCompetition[]).map((id) => ({
          value: id,
          label: EUROPE[id].name,
        }))}
      />
      <AwardWinner
        title={`Mejor jugador de la ${name}`}
        player={winner ?? null}
        provisional={!finished}
        stats={
          stats
            ? [
                { label: "Goles", value: stats.goals },
                { label: "Asistencias", value: stats.assists },
                { label: "MVP", value: stats.mvps },
                { label: "Partidos", value: stats.played },
              ]
            : []
        }
        emptyText={`Todavía no se ha jugado la ${name}.`}
        onOpen={onOpen}
      />
      {winner && (
        <AwardEleven
          title={`Once de la ${name}`}
          detail="Las eliminatorias pesan más · nota de toda la temporada"
          players={xi}
          note={(player) => {
            const own = europeStats(player, value);
            return `${own.played} PJ · ${own.goals} G · ${own.assists} A`;
          }}
          onOpen={onOpen}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

export type LeagueScope = "temporada" | "mes";
export const periodId = (period: MonthlyPeriod) => `${period.year}-${period.month}`;

export function LeaguesSection({
  leagues,
  leagueId,
  onLeague,
  scope,
  onScope,
  seasonXI,
  periods,
  period,
  onPeriod,
  monthly,
  onOpen,
}: {
  leagues: LeagueId[];
  leagueId: LeagueId;
  onLeague: (id: LeagueId) => void;
  scope: LeagueScope;
  onScope: (scope: LeagueScope) => void;
  seasonXI: AwardPlayer[];
  /** Meses terminados, del más reciente al más antiguo. */
  periods: MonthlyPeriod[];
  period: MonthlyPeriod | null;
  onPeriod: (id: string) => void;
  /** null mientras se calcula. */
  monthly: MonthlyAward | null;
  onOpen: OpenPlayer;
}) {
  const league = LEAGUES[leagueId]?.name ?? leagueId;
  const month = monthly?.player;
  return (
    <div className="cp-stack">
      <div className="hs-pick">
        <CompetitionPicker
          label="Liga"
          value={leagueId}
          onChange={(id) => onLeague(id as LeagueId)}
          options={leagues.map((id) => ({
            value: id,
            label: LEAGUES[id]?.name ?? id,
            icon: <LeagueLogo key={id} league={LEAGUES[id]?.name ?? id} size="sm" />,
          }))}
        />
        <SubTabs
          label="Periodo"
          value={scope}
          onChange={onScope}
          tabs={[
            { value: "temporada", label: "Toda la temporada" },
            { value: "mes", label: "Mes a mes" },
          ]}
        />
      </div>

      {scope === "temporada" ? (
        <>
          <AwardEleven
            title="Once de la temporada"
            detail={`${league} · solo partidos de liga`}
            players={seasonXI}
            note={(p) => `${p.leagueAppearances} PJ · ${p.leagueGoals} G · ${p.leagueAssists} A`}
            onOpen={onOpen}
          />
        </>
      ) : !periods.length ? (
        <MatchPanel title="Mes a mes">
          <HistoryNote>
            Los premios de cada mes se publican cuando termina. Aún no hay ninguno.
          </HistoryNote>
        </MatchPanel>
      ) : (
        <>
          <CompetitionSteps
            label="Mes"
            value={period && periodId(period)}
            onChange={onPeriod}
            steps={[...periods].reverse().map((item) => {
              const [name, , year] = item.label.split(" ");
              return {
                id: periodId(item),
                label: name.charAt(0).toUpperCase() + name.slice(1),
                detail: year ?? item.year,
                mark: <CalendarDays className="h-3.5 w-3.5" />,
              };
            })}
          />
          {!monthly ? (
            <PlayersLoading message="Calculando los premios del mes…" />
          ) : (
            <>
              <AwardWinner
                title={`Jugador del mes de ${monthly.label}`}
                player={month ?? null}
                provisional={false}
                stats={
                  month
                    ? [
                        {
                          label: "Nota media",
                          value: decimals(month.monthlyStats.averageRating, 2),
                        },
                        { label: "Partidos", value: month.monthlyStats.appearances },
                        { label: "Goles", value: month.monthlyStats.goals },
                        { label: "Asistencias", value: month.monthlyStats.assists },
                        { label: "MVP", value: month.monthlyStats.mvpCount },
                      ]
                    : []
                }
                emptyText={`Nadie jugó tres partidos de ${league} en ${monthly.label}.`}
                onOpen={onOpen}
              />
              {month && <MonthDetail monthly={monthly} league={league} onOpen={onOpen} />}
            </>
          )}
        </>
      )}
    </div>
  );
}

function MonthDetail({
  monthly,
  league,
  onOpen,
}: {
  monthly: MonthlyAward;
  league: string;
  onOpen: OpenPlayer;
}) {
  type Entry = (typeof monthly.ranking)[number];
  return (
    <AwardEleven
      title="Once del mes"
      detail={`${league} · ${monthly.label}`}
      players={monthly.xi}
      ratings={new Map((monthly.xi as Entry[]).map((p) => [p.id, p.monthlyStats.averageRating]))}
      note={(player) => {
        const { appearances, goals, assists } = (player as Entry).monthlyStats;
        return `${appearances} PJ · ${goals} G · ${assists} A`;
      }}
      onOpen={onOpen}
    />
  );
}

/* ------------------------------------------------------------------ */

const RULES = [
  [
    "Balón de Oro y once de la temporada",
    "Nota media ajustada al nivel de la liga, goles y asistencias según el puesto, MVP, minutos, títulos y Champions, con más peso en las rondas decisivas.",
  ],
  ["Golden Boy", "Lo mismo para menores de 22 años en ligas europeas, con un plus por potencial."],
  ["Bota y Pase de Oro", "Goles o asistencias de liga por el coeficiente de cada campeonato."],
  ["Guante de Oro", "Porterías a cero en liga y Europa, según el nivel de la competición."],
  [
    "Europa",
    "Solo cuenta lo hecho en esa competición. Ser campeón suma, pero no asegura sitio en el once.",
  ],
  ["Ligas", "Cada una tiene su once de la temporada, su jugador del mes y su once del mes."],
];

export function SummarySection({
  snapshot,
  myTeamId,
  onOpen,
  onTab,
  onEurope,
}: SectionProps & {
  onTab: (tab: AwardTab) => void;
  onEurope: (id: EuropeanCompetition) => void;
}) {
  const winner = snapshot.ballonRanking[0];
  // Puesto de tus jugadores en cada premio, del mejor al peor.
  const mine = useMemo(() => {
    const lists: [name: string, entries: AwardPlayer[]][] = [
      ["Balón de Oro", snapshot.ballonRanking],
      ["Golden Boy", snapshot.goldenBoyRanking],
      ["Bota de Oro", snapshot.shoe.leaderboard],
      ["Pase de Oro", snapshot.pass.leaderboard],
      ["Guante de Oro", snapshot.gloveRanking],
    ];
    const players = new Map<
      string,
      { player: AwardPlayer; places: { award: string; place: number }[] }
    >();
    for (const [award, entries] of lists)
      entries.forEach((player, index) => {
        if (resolveCurrentPlayerClub(player.id).clubId !== myTeamId) return;
        const item = players.get(player.id) ?? { player, places: [] };
        item.places.push({ award, place: index + 1 });
        players.set(player.id, item);
      });
    return [...players.values()]
      .map((item) => ({ ...item, places: item.places.sort((a, b) => a.place - b.place) }))
      .sort((a, b) => a.places[0].place - b.places[0].place || b.places.length - a.places.length);
  }, [snapshot, myTeamId]);
  const mineIds = mine.map(({ player }) => player.id);
  const champion = (id: EuropeanCompetition, ranking: AwardPlayer[]) => {
    const stats = ranking[0] && europeStats(ranking[0], id);
    return {
      title: `MVP ${EUROPE[id].short}`,
      player: ranking[0] ?? null,
      value: stats ? stats.goals + stats.assists : 0,
      unit: "goles y asist.",
      onSelect: () => onEurope(id),
    };
  };
  const shoe = snapshot.shoe.leaderboard[0];
  const pass = snapshot.pass.leaderboard[0];
  const boy = snapshot.goldenBoyRanking[0];
  const glove = snapshot.gloveRanking[0];

  return (
    <div className="cp-stack">
      <AwardWinner
        title="Balón de Oro"
        player={winner ?? null}
        provisional={snapshot.ballon.provisional}
        stats={ballonStats(winner)}
        emptyText="Hacen falta al menos 10 partidos para ser candidato."
        onOpen={onOpen}
      >
        <MoreLink onClick={() => onTab("balon")}>Ver los 30 candidatos</MoreLink>
      </AwardWinner>

      <MatchPanel title="Premios individuales" aside="Pulsa uno para ver su clasificación">
        <AwardShelf
          awards={[
            {
              title: "Bota de Oro",
              player: shoe ?? null,
              value: shoe?.leagueGoals,
              unit: "goles de liga",
              onSelect: () => onTab("bota"),
            },
            {
              title: "Pase de Oro",
              player: pass ?? null,
              value: pass?.leagueAssists,
              unit: "asistencias de liga",
              onSelect: () => onTab("pase"),
            },
            {
              title: "Guante de Oro",
              player: glove ?? null,
              value: glove?.leagueCleanSheets,
              unit: "a cero en liga",
              onSelect: () => onTab("guante"),
            },
            {
              title: "Golden Boy",
              player: boy ?? null,
              value: boy && decimals(boy.averageRating, 2),
              unit: "de nota media",
              onSelect: () => onTab("golden-boy"),
            },
          ]}
        />
      </MatchPanel>

      <AwardEleven
        title="Once de la temporada"
        detail="Con el mismo criterio que el Balón de Oro"
        players={snapshot.seasonXI}
        note={seasonNote}
        onOpen={onOpen}
      />

      <MatchPanel title="Los mejores de Europa">
        <AwardShelf
          awards={[
            champion("ucl", snapshot.championsRanking),
            champion("uel", snapshot.europaLeagueRanking),
            champion("uecl", snapshot.conferenceLeagueRanking),
          ]}
        />
      </MatchPanel>

      <MatchPanel title="Tus jugadores en los premios">
        {mine.length ? (
          <div className="hs-list" data-columns="2">
            {mine.map(({ player, places }) => (
              <button
                key={player.id}
                type="button"
                className="hs-row cl-row"
                onClick={() => onOpen(player.id, mineIds)}
              >
                <PlayerFace
                  name={player.name}
                  image={faceUrl(player.id, player.cardImage)}
                  size={40}
                />
                <span className="hs-row__main">
                  <span className="hs-row__title">{player.name}</span>
                  <span className="hs-row__detail">
                    {places
                      .slice(1)
                      .map(({ award, place }) => `${award} ${place}.º`)
                      .join(" · ")}
                  </span>
                </span>
                <span className="hs-row__value">
                  {places[0].place}.º<small>{places[0].award}</small>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <HistoryNote>Ninguno aparece todavía entre los candidatos.</HistoryNote>
        )}
      </MatchPanel>

      <MatchPanel title="Cómo se decide">
        <dl className="aw-rules">
          {RULES.map(([name, text]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </MatchPanel>
    </div>
  );
}
