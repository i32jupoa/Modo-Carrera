/** Estadísticas de equipo: resultados, juego y líderes de la plantilla. */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronRight, House, Plane } from "lucide-react";
import type { Fixture } from "@/lib/season";
import type { SaveGame } from "@/lib/store";
import {
  goalsBySpan,
  leaguePlaces,
  teamAverages,
  teamExtremes,
  teamRecord,
  teamStreaks,
  type TeamMatch,
  type TeamRecord,
  type Venue,
} from "@/lib/teamSeasonStats";
import { PlayerFace } from "@/components/PlayerFace";
import { FixtureRow, shortDate } from "@/components/competition/FixtureRow";
import {
  ClubCrest,
  clubName,
  CompetitionEmpty,
  MatchPanel,
  Score,
} from "@/components/competition/CompetitionUi";
import { HistoryNote, TitleLogo } from "@/components/history/HistoryPrimitives";
import type { ClubPlayerRow } from "@/components/clubs/ClubSquad";

const decimals = (value: number, digits = 1) => value.toFixed(digits).replace(".", ",");
const signed = (value: number) => (value > 0 ? `+${value}` : String(value));
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;
const EMPTY = "No hay partidos jugados con estos filtros.";
const OUTCOME = { win: "Victoria", draw: "Empate", loss: "Derrota" } as const;

/** Logo de la competición de un partido. */
const Mark = ({ match, className }: { match: TeamMatch; className: string }) =>
  match.mark ? <TitleLogo title={match.mark} className={className} /> : null;

/** Filtros comunes a Resultados y Juego: competición y campo. */
export function MatchFilters({
  matches,
  competition,
  onCompetition,
  venue,
  onVenue,
}: {
  matches: TeamMatch[];
  competition: string | null;
  onCompetition: (value: string | null) => void;
  venue: Venue | null;
  onVenue: (value: Venue | null) => void;
}) {
  const names = [...new Set(matches.map((match) => match.competition))];
  // Cada filtro cuenta los partidos que deja el otro.
  const atVenue = matches.filter((match) => !venue || match.home === (venue === "home"));
  const inCompetition = matches.filter((m) => !competition || m.competition === competition);
  return (
    <div className="ts-tools">
      {names.length > 1 && (
        <div className="sq-seg cl-filter" role="group" aria-label="Competición">
          <button
            type="button"
            aria-pressed={competition === null}
            onClick={() => onCompetition(null)}
          >
            Todas <b>{atVenue.length}</b>
          </button>
          {names.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={competition === name}
              onClick={() => onCompetition(name)}
            >
              <Mark
                match={matches.find((match) => match.competition === name)!}
                className="h-5 w-5"
              />
              {name} <b>{atVenue.filter((match) => match.competition === name).length}</b>
            </button>
          ))}
        </div>
      )}
      <div className="sq-seg cl-filter" role="group" aria-label="Campo">
        <button type="button" aria-pressed={venue === null} onClick={() => onVenue(null)}>
          Da igual <b>{inCompetition.length}</b>
        </button>
        <button type="button" aria-pressed={venue === "home"} onClick={() => onVenue("home")}>
          <House aria-hidden="true" /> Local{" "}
          <b>{inCompetition.filter((match) => match.home).length}</b>
        </button>
        <button type="button" aria-pressed={venue === "away"} onClick={() => onVenue("away")}>
          <Plane aria-hidden="true" /> Visitante{" "}
          <b>{inCompetition.filter((match) => !match.home).length}</b>
        </button>
      </div>
    </div>
  );
}

type DuelRow = {
  label: string;
  left: number;
  right: number;
  show: (value: number) => string;
  /** Se resalta el valor más bajo: goles encajados. */
  lowest?: boolean;
};

/** Dos columnas enfrentadas, con una barra por dato. */
function Duel({ left, right, rows }: { left: ReactNode; right: ReactNode; rows: DuelRow[] }) {
  return (
    <div className="ts-duel">
      <p className="ts-duel__head">
        <span>{left}</span>
        <span>{right}</span>
      </p>
      {rows.map((row) => {
        const max = Math.max(row.left, row.right, 0.01);
        const ahead = row.lowest ? row.right - row.left : row.left - row.right;
        return (
          <div key={row.label} className="ts-duel__row">
            <b data-more={ahead >= 0 || undefined}>{row.show(row.left)}</b>
            <span className="ts-duel__bar" data-side="own" aria-hidden="true">
              <i style={{ width: `${(row.left / max) * 100}%` }} />
            </span>
            <span className="ts-duel__label">{row.label}</span>
            <span className="ts-duel__bar" aria-hidden="true">
              <i style={{ width: `${(row.right / max) * 100}%` }} />
            </span>
            <b data-more={ahead <= 0 || undefined}>{row.show(row.right)}</b>
          </div>
        );
      })}
    </div>
  );
}

const showMetric = (metric: string, unit: string) => (value: number) =>
  metric === "passes" || unit ? `${Math.round(value)}${unit && ` ${unit}`}` : decimals(value);

/** El mismo equipo en su campo y fuera de él. */
function VenueDuel({
  matches,
  rows,
}: {
  matches: TeamMatch[];
  rows: (home: TeamMatch[], away: TeamMatch[]) => DuelRow[];
}) {
  const home = matches.filter((match) => match.home);
  const away = matches.filter((match) => !match.home);
  // Con el filtro de campo puesto no hay nada que comparar.
  if (!home.length || !away.length) return null;
  const compared = rows(home, away);
  if (!compared.length) return null;
  return (
    <MatchPanel title="Local y visitante" detail="Cómo cambias según el campo">
      <Duel
        left={
          <>
            <House aria-hidden="true" /> Local{" "}
            <small>{plural(home.length, "partido", "partidos")}</small>
          </>
        }
        right={
          <>
            <small>{plural(away.length, "partido", "partidos")}</small> Visitante{" "}
            <Plane aria-hidden="true" />
          </>
        }
        rows={compared}
      />
    </MatchPanel>
  );
}

const resultRows = (home: TeamMatch[], away: TeamMatch[]): DuelRow[] => {
  const [h, a] = [teamRecord(home), teamRecord(away)];
  const row = (
    label: string,
    value: (record: TeamRecord) => number,
    show: DuelRow["show"],
    lowest = false,
  ): DuelRow => ({ label, left: value(h) / h.played, right: value(a) / a.played, show, lowest });
  const percent = (value: number) => `${Math.round(value * 100)} %`;
  const two = (value: number) => decimals(value, 2);
  return [
    row("Victorias", (r) => r.won, percent),
    row("Puntos por partido", (r) => r.won * 3 + r.drawn, two),
    row("Goles por partido", (r) => r.goalsFor, two),
    row("Encajados por partido", (r) => r.goalsAgainst, two, true),
    row("Porterías a cero", (r) => r.cleanSheets, percent),
  ];
};

const playRows = (home: TeamMatch[], away: TeamMatch[]): DuelRow[] => {
  const fuera = new Map(teamAverages(away).map((item) => [item.metric, item]));
  return teamAverages(home).flatMap(({ metric, label, unit, own }) => {
    const other = fuera.get(metric);
    return other
      ? [
          {
            label,
            left: own,
            right: other.own,
            show: showMetric(metric, unit),
            lowest: metric === "fouls" || metric === "offsides",
          },
        ]
      : [];
  });
};

function Balance({ record }: { record: TeamRecord }) {
  const parts = [
    { key: "win", label: record.won === 1 ? "victoria" : "victorias", value: record.won },
    { key: "draw", label: record.drawn === 1 ? "empate" : "empates", value: record.drawn },
    { key: "loss", label: record.lost === 1 ? "derrota" : "derrotas", value: record.lost },
  ];
  return (
    <div className="ts-balance">
      <dl>
        {parts.map((part) => (
          <div key={part.key} data-outcome={part.key}>
            <dd>{part.value}</dd>
            <dt>
              {part.label} <span>{Math.round((part.value / record.played) * 100)} %</span>
            </dt>
          </div>
        ))}
      </dl>
      <div className="ts-balance__bar" aria-hidden="true">
        {parts
          .filter((part) => part.value > 0)
          .map((part) => (
            <i key={part.key} data-outcome={part.key} style={{ flexGrow: part.value }} />
          ))}
      </div>
    </div>
  );
}

const monthOf = (match: TeamMatch) => match.fixture.date?.slice(0, 7) ?? "";
const monthName = (month: string) =>
  month
    ? new Date(`${month}-15T12:00:00`).toLocaleDateString("es-ES", { month: "long" })
    : "Sin fecha";

/**
 * La temporada en una línea: el escudo de cada rival y, desde él, una barra
 * con la diferencia de goles, hacia arriba si se gana y hacia abajo si se pierde.
 */
function MatchByMatch({
  matches,
  onOpen,
}: {
  matches: TeamMatch[];
  onOpen: (fixture: Fixture) => void;
}) {
  const [active, setActive] = useState<TeamMatch | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const shown = active && matches.includes(active) ? active : matches[matches.length - 1];
  const top = Math.max(3, ...matches.map((match) => Math.abs(match.goalsFor - match.goalsAgainst)));
  const months = [...new Set(matches.map(monthOf))];

  // Lo último jugado, a la vista.
  useEffect(() => {
    const box = scrollRef.current;
    if (box) box.scrollLeft = box.scrollWidth;
  }, [matches]);

  const { fixture } = shown;
  const goals: [number, number] = shown.home
    ? [shown.goalsFor, shown.goalsAgainst]
    : [shown.goalsAgainst, shown.goalsFor];
  const ownWon = shown.outcome === "win";
  return (
    <div className="ts-run">
      <div className="ts-run__card" data-outcome={shown.outcome} aria-live="polite">
        <p className="ts-run__meta">
          <Mark match={shown} className="h-10 w-10" />
          <span>
            <b>{shown.competition}</b>
            <small>
              {shortDate(fixture.date)} · {shown.home ? "Local" : "Visitante"}
            </small>
          </span>
        </p>
        <p className="ts-run__teams">
          <span>{clubName(fixture.homeId)}</span>
          <ClubCrest id={fixture.homeId} size={40} />
          <Score
            goals={goals}
            winner={shown.outcome === "draw" ? null : ownWon === shown.home ? "home" : "away"}
          />
          <ClubCrest id={fixture.awayId} size={40} />
          <span>{clubName(fixture.awayId)}</span>
        </p>
        <p className="ts-run__end">
          <span>{OUTCOME[shown.outcome]}</span>
          <button type="button" onClick={() => onOpen(fixture)}>
            Ver partido <ChevronRight aria-hidden="true" />
          </button>
        </p>
      </div>

      <div className="ts-run__scroll" ref={scrollRef}>
        <div className="ts-run__track" data-dense={matches.length > 32 || undefined}>
          {months.map((month) => {
            const list = matches.filter((match) => monthOf(match) === month);
            return (
              <section key={month} style={{ flexGrow: list.length }}>
                <div className="ts-run__bars">
                  {list.map((match) => {
                    const gap = Math.abs(match.goalsFor - match.goalsAgainst);
                    return (
                      <button
                        key={match.fixture.id}
                        type="button"
                        data-outcome={match.outcome}
                        data-active={match === shown || undefined}
                        // Con el dedo, el primer toque elige y el segundo abre.
                        onPointerEnter={(event) =>
                          event.pointerType === "mouse" && setActive(match)
                        }
                        onFocus={(event) =>
                          event.currentTarget.matches(":focus-visible") && setActive(match)
                        }
                        onClick={(event) => {
                          const { pointerType } = event.nativeEvent as PointerEvent;
                          if (match === shown || pointerType === "mouse") onOpen(match.fixture);
                          setActive(match);
                        }}
                        aria-label={`${OUTCOME[match.outcome]} ${match.goalsFor} a ${match.goalsAgainst} ${match.home ? "contra" : "en casa de"} ${clubName(match.rivalId)}, ${match.competition}`}
                      >
                        <span className="ts-run__bar">
                          <small>
                            {match.goalsFor}–{match.goalsAgainst}
                          </small>
                          <i style={{ height: `${(gap / top) * 100}%` }} />
                        </span>
                        <span className="ts-run__rival">
                          <ClubCrest id={match.rivalId} size={24} />
                        </span>
                      </button>
                    );
                  })}
                </div>
                <h3>{monthName(month)}</h3>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function RecordTable({ matches }: { matches: TeamMatch[] }) {
  const competitions = [...new Set(matches.map((match) => match.competition))];
  const rows: { name: string; list: TeamMatch[]; group?: boolean }[] = [
    ...(competitions.length > 1
      ? competitions.map((name) => ({
          name,
          list: matches.filter((match) => match.competition === name),
        }))
      : []),
    { name: "Total", list: matches, group: true },
  ];
  return (
    <section className="cp-table ts-table">
      <header className="cp-table__head">
        <h2>Por competición</h2>
      </header>
      <div className="overflow-x-auto">
        <table>
          <thead>
            <tr>
              <th aria-label="Competición" />
              <th title="Partidos jugados">PJ</th>
              <th title="Victorias">V</th>
              <th title="Empates">E</th>
              <th title="Derrotas">D</th>
              <th title="Goles a favor">GF</th>
              <th title="Goles en contra">GC</th>
              <th title="Diferencia de goles">DG</th>
              <th title="Porterías a cero">P. a 0</th>
              <th>% victorias</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(({ name, list, group }) => {
              const r = teamRecord(list);
              return (
                <tr
                  key={name}
                  data-group={group || undefined}
                  data-total={name === "Total" || undefined}
                >
                  <th scope="row">
                    <span className="ts-table__name">
                      {name !== "Total" && <Mark match={list[0]} className="h-7 w-7" />}
                      {name}
                    </span>
                  </th>
                  <td>{r.played}</td>
                  <td>{r.won}</td>
                  <td>{r.drawn}</td>
                  <td>{r.lost}</td>
                  <td>{r.goalsFor}</td>
                  <td>{r.goalsAgainst}</td>
                  <td>{signed(r.goalsFor - r.goalsAgainst)}</td>
                  <td>{r.cleanSheets}</td>
                  <td>{r.played ? `${Math.round((r.won / r.played) * 100)} %` : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export function ResultsPanel({
  matches,
  myTeamId,
  onOpenMatch,
}: {
  matches: TeamMatch[];
  myTeamId: string;
  onOpenMatch: (fixture: Fixture) => void;
}) {
  if (!matches.length)
    return (
      <CompetitionEmpty>
        Aquí verás tus números en cuanto juegues el primer partido.
      </CompetitionEmpty>
    );
  const record = teamRecord(matches);
  const streaks = teamStreaks(matches);
  const { bestWin, worstLoss } = teamExtremes(matches);
  const perMatch = (value: number) => decimals(value / record.played, 2);
  return (
    <div className="cp-stack">
      <MatchPanel title="Partido a partido" detail="Cada barra es la diferencia de goles">
        <Balance record={record} />
        <MatchByMatch matches={matches} onOpen={onOpenMatch} />
      </MatchPanel>

      <VenueDuel matches={matches} rows={resultRows} />

      {new Set(matches.map((match) => match.competition)).size > 1 && (
        <RecordTable matches={matches} />
      )}

      <div className="hs-pair">
        <MatchPanel title="Rachas" detail="Partidos seguidos">
          <ul className="ts-streaks">
            {(
              [
                ["Ganando", streaks.wins],
                ["Sin perder", streaks.unbeaten],
                ["Marcando", streaks.scoring],
                ["Sin encajar", streaks.clean],
              ] as const
            ).map(([label, { best, current }]) => (
              <li key={label}>
                <span>{label}</span>
                <small>
                  {current === 0
                    ? "Ahora, ninguno"
                    : current === best
                      ? "Sigue viva"
                      : `Ahora, ${current}`}
                </small>
                <b>{best}</b>
              </li>
            ))}
          </ul>
        </MatchPanel>
        <MatchPanel title="Goles por partido">
          <ul className="ts-streaks">
            <li>
              <span>A favor</span>
              <b>{perMatch(record.goalsFor)}</b>
            </li>
            <li>
              <span>En contra</span>
              <b>{perMatch(record.goalsAgainst)}</b>
            </li>
            <li>
              <span>Porterías a cero</span>
              <small>{plural(record.cleanSheets, "partido", "partidos")}</small>
              <b>{Math.round((record.cleanSheets / record.played) * 100)} %</b>
            </li>
            <li>
              <span>Sin marcar</span>
              <small>
                {plural(matches.filter((m) => m.goalsFor === 0).length, "partido", "partidos")}
              </small>
              <b>
                {Math.round((matches.filter((m) => m.goalsFor === 0).length / record.played) * 100)}{" "}
                %
              </b>
            </li>
          </ul>
        </MatchPanel>
      </div>

      {(bestWin || worstLoss) && (
        <MatchPanel title="Los extremos">
          {bestWin && (
            <FixtureRow
              fixture={bestWin.fixture}
              myTeamId={myTeamId}
              showMine={false}
              label={
                <span className="ts-extreme">
                  <Mark match={bestWin} className="h-6 w-6" /> Mayor victoria
                </span>
              }
              onOpen={onOpenMatch}
            />
          )}
          {worstLoss && (
            <FixtureRow
              fixture={worstLoss.fixture}
              myTeamId={myTeamId}
              showMine={false}
              label={
                <span className="ts-extreme">
                  <Mark match={worstLoss} className="h-6 w-6" /> Peor derrota
                </span>
              }
              onOpen={onOpenMatch}
            />
          )}
        </MatchPanel>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

export function PlayPanel({
  matches,
  save,
  venue,
}: {
  matches: TeamMatch[];
  save: SaveGame;
  venue: Venue | null;
}) {
  const averages = useMemo(() => teamAverages(matches), [matches]);
  const spans = useMemo(() => goalsBySpan(matches), [matches]);
  // Solo si entre los partidos elegidos hay liga.
  const league = matches.find((match) => match.mark?.leagueId === save.myLeague);
  const places = useMemo(
    () =>
      league ? leaguePlaces(save.fixtures?.[save.myLeague] ?? [], save.myTeamId, venue) : null,
    [save, venue, league],
  );
  if (!matches.length) return <CompetitionEmpty>{EMPTY}</CompetitionEmpty>;
  const top = Math.max(1, ...spans.flatMap((span) => [span.goalsFor, span.goalsAgainst]));
  return (
    <div className="cp-stack">
      <MatchPanel title="Tú y tus rivales" detail="Media por partido">
        {averages.length ? (
          <Duel
            left={
              <>
                <ClubCrest id={save.myTeamId} size={24} /> {clubName(save.myTeamId)}
              </>
            }
            right="Rivales"
            rows={averages.map(({ metric, label, unit, own, rival }) => ({
              label,
              left: own,
              right: rival,
              show: showMetric(metric, unit),
            }))}
          />
        ) : (
          <HistoryNote>Estos partidos no guardan estadística de juego.</HistoryNote>
        )}
      </MatchPanel>

      <VenueDuel matches={matches} rows={playRows} />

      <MatchPanel
        title="Cuándo llegan los goles"
        detail="Por minuto de partido"
        aside={
          <span className="ts-legend">
            <i data-own="" /> A favor <i /> En contra
          </span>
        }
      >
        <div className="ts-spans">
          {spans.map((span) => (
            <div key={span.label}>
              <div className="ts-spans__bars">
                <span data-own="" style={{ height: `${(span.goalsFor / top) * 100}%` }}>
                  <b>{span.goalsFor}</b>
                </span>
                <span style={{ height: `${(span.goalsAgainst / top) * 100}%` }}>
                  <b>{span.goalsAgainst}</b>
                </span>
              </div>
              <small>{span.label}</small>
            </div>
          ))}
        </div>
      </MatchPanel>

      {places && league && (
        <MatchPanel
          icon={<Mark match={league} className="h-7 w-7" />}
          title="Tu sitio en la liga"
          detail={
            venue
              ? `Contando solo los partidos ${venue === "home" ? "en casa" : "fuera"} de los ${places.clubs} equipos`
              : `Entre ${places.clubs} equipos`
          }
        >
          <dl className="ts-places">
            {(
              [
                ["Puntos", places.points, "puntos"],
                ["Victorias", places.won, "ganados"],
                ["Ataque", places.goalsFor, "goles"],
                ["Defensa", places.goalsAgainst, "encajados"],
              ] as const
            ).map(([label, { place, value }, unit]) => (
              <div key={label} data-first={place === 1 || undefined}>
                <dt>{label}</dt>
                <dd>{place}.º</dd>
                <small>
                  {value} {unit}
                </small>
              </div>
            ))}
          </dl>
        </MatchPanel>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

const BOARDS: {
  title: string;
  unit: string;
  value: (row: ClubPlayerRow) => number;
  detail: (row: ClubPlayerRow) => string;
  show?: (value: number) => string;
  only?: (row: ClubPlayerRow) => boolean;
}[] = [
  {
    title: "Goleadores",
    unit: "goles",
    value: (row) => row.goals,
    detail: (row) => `Uno cada ${Math.round(row.minutes / Math.max(1, row.goals))} minutos`,
  },
  {
    title: "Asistentes",
    unit: "asistencias",
    value: (row) => row.assists,
    detail: (row) => plural(row.apps, "partido", "partidos"),
  },
  {
    title: "Mejor nota",
    unit: "de media",
    value: (row) => row.rating,
    detail: (row) => plural(row.apps, "partido", "partidos"),
    show: (value) => decimals(value, 2),
    // Con menos, un solo partido bueno bastaría para liderar.
    only: (row) => row.apps >= 5,
  },
  {
    title: "Más veces MVP",
    unit: "MVP",
    value: (row) => row.mvps,
    detail: (row) => plural(row.apps, "partido", "partidos"),
  },
  {
    title: "Más minutos",
    unit: "minutos",
    value: (row) => row.minutes,
    detail: (row) => plural(row.apps, "partido", "partidos"),
    show: (value) => new Intl.NumberFormat("es-ES", { useGrouping: true }).format(value),
  },
  {
    title: "Más tarjetas",
    unit: "tarjetas",
    value: (row) => row.yellows + row.reds,
    detail: (row) =>
      [
        row.yellows && plural(row.yellows, "amarilla", "amarillas"),
        row.reds && plural(row.reds, "roja", "rojas"),
      ]
        .filter(Boolean)
        .join(" y "),
  },
];

export function LeadersPanel({
  rows,
  onOpen,
}: {
  rows: ClubPlayerRow[];
  onOpen: (id: string, ids: string[]) => void;
}) {
  return (
    <div className="hs-boards ts-boards">
      {BOARDS.map(({ title, unit, value, detail, show = String, only }) => {
        const top = rows
          .filter((row) => value(row) > 0 && (!only || only(row)))
          .sort((a, b) => value(b) - value(a) || b.ovr - a.ovr)
          .slice(0, 5);
        return (
          <MatchPanel key={title} title={title}>
            {top.length ? (
              <div className="hs-list">
                {top.map((row, index) => (
                  <button
                    key={row.id}
                    type="button"
                    className="hs-row cl-row"
                    data-tone={index === 0 ? "gold" : undefined}
                    onClick={() =>
                      onOpen(
                        row.id,
                        top.map((item) => item.id),
                      )
                    }
                  >
                    <span className="hs-rank">{index + 1}</span>
                    <PlayerFace name={row.p.Name} image={row.p.card} size={index === 0 ? 48 : 36} />
                    <span className="hs-row__main">
                      <span className="hs-row__title">{row.p.Name}</span>
                      <span className="hs-row__detail">{detail(row)}</span>
                    </span>
                    <span className="hs-row__value">
                      {show(value(row))}
                      <small>{unit}</small>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <HistoryNote>Todavía no hay datos.</HistoryNote>
            )}
          </MatchPanel>
        );
      })}
    </div>
  );
}
