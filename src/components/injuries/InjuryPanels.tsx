/** Lesiones: bajas de tu equipo, historial de la temporada y resto de clubes. */
import { useMemo, useState, type ReactNode } from "react";
import { HeartPulse, Search } from "lucide-react";
import { LEAGUES, LEAGUES_BY_COUNTRY, teamById, teamsByLeague, type LeagueId } from "@/data/teams";
import type { Player } from "@/data/players";
import type { Fixture } from "@/lib/season";
import { injurySeverity, injurySeverityLabel, recoveryState } from "@/lib/injuryRecovery";
import { addDays, countAreas, type SeasonInjury } from "@/lib/injuryReport";
import { faceUrl } from "@/lib/playerFaces";
import { PlayerFace } from "@/components/PlayerFace";
import { OvrBadge } from "@/components/squad/SquadList";
import { posShort } from "@/components/squad/squadUtils";
import { shortDate } from "@/components/competition/FixtureRow";
import { ClubCrest, clubName, MatchPanel } from "@/components/competition/CompetitionUi";
import { ClubTag, HistoryNote, plural, useMore } from "@/components/history/HistoryPrimitives";
import { byName, norm } from "@/components/clubs/clubUtils";
import { BodyMap } from "./BodyMap";

export type OpenPlayer = (id: string, ids: string[]) => void;
/** Jugador de baja con sus plazos ya resueltos. */
export type InjuredPlayer = { player: Player; days: number; total: number; until: string };

const Face = ({ player, size = 44 }: { player: Player; size?: number }) => (
  <PlayerFace name={player.name} image={faceUrl(player.id, player.cardImage)} size={size} />
);

const diagnosisOf = (player: Player) =>
  player.injuryReason ||
  [player.injuryType, player.injuryArea].filter(Boolean).join(" · ") ||
  "Lesión";

const positionOf = (player: Player) => (player.positions?.[0] ? posShort(player.positions[0]) : "");

function Severity({ days }: { days: number }) {
  return (
    <span className="ij-severity" data-severity={injurySeverity(days).replace(" ", "-")}>
      {injurySeverityLabel(days)}
    </span>
  );
}

/** El nombre si cabe junto al muñeco; si no, el apellido. */
const shortName = (name: string) => (name.length <= 13 ? name : name.split(" ").slice(-1)[0]);
/** "14 mar", sin el día de la semana. */
const dayMonth = (iso: string) => shortDate(iso).replace(/^\S+ /, "");
const inDays = (days: number) => (days === 1 ? "día" : "días");

/** Los partidos que se pierde, con el escudo de cada rival. */
function MissedMatches({ fixtures, myTeamId }: { fixtures: Fixture[]; myTeamId: string }) {
  const shown = fixtures.slice(0, 5);
  return (
    <span className="ij-missed">
      <small>
        {fixtures.length
          ? `Se pierde ${plural(fixtures.length, "partido", "partidos")}`
          : "No se pierde ninguno"}
      </small>
      <span>
        {shown.map((fixture) => {
          const rival = fixture.homeId === myTeamId ? fixture.awayId : fixture.homeId;
          return (
            <span key={fixture.id} title={`${clubName(rival)}, ${shortDate(fixture.date)}`}>
              <ClubCrest id={rival} size={24} />
            </span>
          );
        })}
        {fixtures.length > shown.length && <b>+{fixtures.length - shown.length}</b>}
      </span>
    </span>
  );
}

/** Barra desde el día de la lesión hasta el del regreso. */
function Recovery({ start, until, progress }: { start?: string; until: string; progress: number }) {
  return (
    <span className="ij-recovery">
      <span className="ij-recovery__bar" aria-hidden="true">
        <i style={{ ["--p" as string]: `${Math.max(3, Math.min(100, progress * 100))}%` }} />
      </span>
      <small>
        <span>{start ? shortDate(start) : "Lesión"}</span>
        <b>{Math.round(progress * 100)} %</b>
        <span>{shortDate(until)}</span>
      </small>
    </span>
  );
}

export function MyInjuries({
  injured,
  squad,
  currentDate,
  upcoming,
  myTeamId,
  rival,
  onOpen,
}: {
  injured: InjuredPlayer[];
  /** Toda la plantilla: de ella salen los que vuelven de una lesión. */
  squad: Player[];
  currentDate: string;
  upcoming: Fixture[];
  myTeamId: string;
  /** Próximo rival y sus bajas. */
  rival: { id: string; date?: string; injured: InjuredPlayer[] } | null;
  onOpen: OpenPlayer;
}) {
  const returning = useMemo(
    () =>
      squad
        .map((player) => ({ player, state: recoveryState(player, currentDate) }))
        .filter(({ state }) => state.phase === "returning")
        .sort((a, b) => b.state.relapseRisk - a.state.relapseRisk),
    [squad, currentDate],
  );
  const zones = countAreas(injured.map(({ player }) => player.injuryArea)).map((zone) => {
    const here = injured.filter(({ player }) => player.injuryArea === zone.area);
    return {
      ...zone,
      detail: here.length > 1 ? `${here.length} jugadores` : shortName(here[0].player.name),
    };
  });
  const injuredIds = injured.map(({ player }) => player.id);

  return (
    <div className="cp-layout" data-side="">
      <div className="cp-stack">
        <MatchPanel
          title="De baja"
          detail={injured.length ? plural(injured.length, "jugador", "jugadores") : undefined}
          aside={injured.length ? "Del que vuelve antes al que más tarda" : undefined}
        >
          {injured.length ? (
            injured.map(({ player, days, total, until }) => (
              <button
                key={player.id}
                type="button"
                className="ij-row cl-row"
                onClick={() => onOpen(player.id, injuredIds)}
              >
                <span className="ij-row__who">
                  <Face player={player} size={52} />
                  <span>
                    <b>{player.name}</b>
                    <small>
                      {positionOf(player)} · {diagnosisOf(player)}
                    </small>
                    <Severity days={total} />
                  </span>
                </span>
                <Recovery
                  start={player.injuryStartDate}
                  until={until}
                  progress={1 - days / total}
                />
                <MissedMatches
                  myTeamId={myTeamId}
                  fixtures={upcoming.filter((fixture) => fixture.date && fixture.date < until)}
                />
                <span className="ij-row__days">
                  <b>{days}</b>
                  <small>{inDays(days)}</small>
                </span>
              </button>
            ))
          ) : (
            <p className="ij-clean">
              <HeartPulse aria-hidden="true" />
              <b>Enfermería vacía</b>
              <span>Tienes a toda la plantilla disponible.</span>
            </p>
          )}
        </MatchPanel>

        {returning.length > 0 && (
          <MatchPanel title="Volviendo de una lesión" detail="Ya pueden jugar, pero con cuidado">
            {returning.map(({ player, state }) => (
              <button
                key={player.id}
                type="button"
                className="ij-row ij-row--back cl-row"
                onClick={() =>
                  onOpen(
                    player.id,
                    returning.map((item) => item.player.id),
                  )
                }
              >
                <span className="ij-row__who">
                  <Face player={player} />
                  <span>
                    <b>{player.name}</b>
                    <small>
                      {state.neededMinutes
                        ? `Ha jugado ${Math.round(player.recoveryMinutes ?? 0)} de los ${state.neededMinutes} minutos que necesita`
                        : `De alta desde hace ${plural(state.daysSinceReturn, "día", "días")}`}
                    </small>
                  </span>
                </span>
                <span className="ij-recovery" data-tone="good">
                  <span className="ij-recovery__bar" aria-hidden="true">
                    <i
                      style={{
                        ["--p" as string]: `${state.neededMinutes ? state.progress * 100 : 100}%`,
                      }}
                    />
                  </span>
                  <small>
                    <span>Ritmo</span>
                    <b>{Math.round(state.neededMinutes ? state.progress * 100 : 100)} %</b>
                  </small>
                </span>
                <span className="ij-row__days" data-risk={state.relapseRisk >= 0.1 || undefined}>
                  <b>{Math.round(state.relapseRisk * 100)} %</b>
                  <small>de recaer si juega 90 min</small>
                </span>
              </button>
            ))}
          </MatchPanel>
        )}
      </div>

      <aside className="cp-side">
        <MatchPanel title="Dónde duele">
          {zones.length ? (
            <BodyMap
              zones={zones}
              label={`Zonas lesionadas: ${zones.map((zone) => `${zone.area}, ${zone.detail}`).join("; ")}`}
            />
          ) : (
            <HistoryNote>Ninguna zona lesionada ahora mismo.</HistoryNote>
          )}
        </MatchPanel>
        {rival && (
          <MatchPanel
            icon={<ClubCrest id={rival.id} size={28} />}
            title="Bajas de tu próximo rival"
          >
            {rival.injured.length ? (
              <div className="hs-list">
                {rival.injured.map(({ player, days, until }) => (
                  <button
                    key={player.id}
                    type="button"
                    className="hs-row cl-row"
                    onClick={() =>
                      onOpen(
                        player.id,
                        rival.injured.map((item) => item.player.id),
                      )
                    }
                  >
                    <Face player={player} size={38} />
                    <span className="hs-row__main">
                      <span className="hs-row__title">{player.name}</span>
                      <span className="hs-row__detail">{diagnosisOf(player)}</span>
                    </span>
                    <span className="hs-row__value">
                      {rival.date && until <= rival.date ? "Llega" : days}
                      <small>{rival.date && until <= rival.date ? "a tiempo" : inDays(days)}</small>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <HistoryNote>{clubName(rival.id)} llega con todos disponibles.</HistoryNote>
            )}
          </MatchPanel>
        )}
      </aside>
    </div>
  );
}

/* ------------------------------------------------------------------ */

export function InjuryHistory({
  injuries,
  currentDate,
  onOpen,
  onOpenMatch,
}: {
  injuries: SeasonInjury[];
  currentDate: string;
  onOpen: OpenPlayer;
  onOpenMatch: (fixture: Fixture) => void;
}) {
  const { visible, more } = useMore(injuries, 15);
  const zones = countAreas(injuries.map((injury) => injury.area)).map((zone) => ({
    ...zone,
    detail: plural(zone.count, "lesión", "lesiones"),
  }));
  const players = useMemo(() => {
    const byPlayer = new Map<string, { id: string; name: string; count: number; days: number }>();
    for (const injury of injuries) {
      const item = byPlayer.get(injury.playerId) ?? {
        id: injury.playerId,
        name: injury.playerName,
        count: 0,
        days: 0,
      };
      item.count += 1;
      item.days += injury.daysOut;
      byPlayer.set(injury.playerId, item);
    }
    return [...byPlayer.values()].sort((a, b) => b.days - a.days || b.count - a.count).slice(0, 5);
  }, [injuries]);

  if (!injuries.length)
    return (
      <MatchPanel title="Lesiones de la temporada">
        <HistoryNote>Nadie se ha lesionado en un partido esta temporada.</HistoryNote>
      </MatchPanel>
    );
  return (
    <div className="cp-layout" data-side="">
      <MatchPanel
        title="Lesiones de la temporada"
        detail="En partido"
        aside="Pulsa una para ver el partido"
      >
        {visible.map((injury) => (
          <button
            key={`${injury.match.fixture.id}-${injury.playerId}`}
            type="button"
            className="ij-row ij-row--past cl-row"
            onClick={() => onOpenMatch(injury.match.fixture)}
          >
            <span className="ij-row__who">
              <PlayerFace name={injury.playerName} image={faceUrl(injury.playerId)} size={44} />
              <span>
                <b>{injury.playerName}</b>
                <small>
                  {[injury.diagnosis, injury.relapse || !injury.area ? "" : injury.area]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </span>
            </span>
            <span className="ij-row__match">
              <ClubCrest id={injury.match.rivalId} size={28} />
              <span>
                {clubName(injury.match.rivalId)}
                <small>
                  {shortDate(injury.date)}
                  {injury.minute != null && ` · min. ${injury.minute}`}
                </small>
              </span>
            </span>
            <Severity days={injury.days} />
            <span className="ij-row__days">
              <b>{injury.days}</b>
              <small>{injury.returnDate > currentDate ? "días, sigue" : inDays(injury.days)}</small>
            </span>
          </button>
        ))}
        {more}
      </MatchPanel>

      <aside className="cp-side">
        <MatchPanel title="Zonas más castigadas">
          <BodyMap
            zones={zones}
            label={`Lesiones por zona: ${zones.map((zone) => `${zone.area}, ${zone.count}`).join("; ")}`}
          />
        </MatchPanel>
        <MatchPanel title="Más tiempo de baja">
          <div className="hs-list">
            {players.map((player) => (
              <button
                key={player.id}
                type="button"
                className="hs-row cl-row"
                onClick={() =>
                  onOpen(
                    player.id,
                    players.map((item) => item.id),
                  )
                }
              >
                <PlayerFace name={player.name} image={faceUrl(player.id)} size={38} />
                <span className="hs-row__main">
                  <span className="hs-row__title">{player.name}</span>
                  <span className="hs-row__detail">
                    {plural(player.count, "lesión", "lesiones")}
                  </span>
                </span>
                <span className="hs-row__value">
                  {player.days}
                  <small>{inDays(player.days)}</small>
                </span>
              </button>
            ))}
          </div>
        </MatchPanel>
      </aside>
    </div>
  );
}

/* ------------------------------------------------------------------ */

const SORTS = {
  days: "Vuelve antes",
  long: "Tarda más",
  rating: "Mejor media",
} as const;

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label>
      {label}
      {children}
    </label>
  );
}

/** Las bajas de todos los clubes del juego, con filtros. */
export function WorldInjuries({
  injured,
  league,
  onLeague,
  myTeamId,
  onOpen,
}: {
  injured: InjuredPlayer[];
  league: LeagueId | "all";
  onLeague: (league: LeagueId | "all") => void;
  myTeamId: string;
  onOpen: OpenPlayer;
}) {
  const [club, setClub] = useState("all");
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<keyof typeof SORTS>("rating");
  const clubs = useMemo(
    () => (league === "all" ? [] : teamsByLeague(league).slice().sort(byName)),
    [league],
  );
  const inLeague = useMemo(
    () =>
      league === "all"
        ? injured
        : injured.filter(({ player }) => teamById(player.teamId).league === league),
    [injured, league],
  );
  const list = useMemo(() => {
    const q = norm(query.trim());
    return inLeague
      .filter(
        ({ player }) =>
          (club === "all" || player.teamId === club) &&
          (!q || norm(player.name).includes(q) || norm(clubName(player.teamId)).includes(q)),
      )
      .sort((a, b) =>
        sort === "rating"
          ? b.player.rating - a.player.rating
          : sort === "long"
            ? b.days - a.days
            : a.days - b.days || b.player.rating - a.player.rating,
      );
  }, [inLeague, club, query, sort]);
  const worst = useMemo(() => {
    const byClub = new Map<string, number>();
    for (const { player } of inLeague)
      byClub.set(player.teamId, (byClub.get(player.teamId) ?? 0) + 1);
    return [...byClub]
      .map(([id, count]) => ({ id, count }))
      .sort((a, b) => b.count - a.count || clubName(a.id).localeCompare(clubName(b.id)))
      .slice(0, 8);
  }, [inLeague]);
  const key = `${league}|${club}|${query}|${sort}`;

  return (
    <div className="cp-layout" data-side="">
      <MatchPanel title="Bajas" detail={plural(list.length, "jugador", "jugadores")}>
        <div className="hs-filters">
          <label className="hs-search">
            <Search aria-hidden="true" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Busca un jugador o un club"
              aria-label="Buscar jugador o club"
            />
          </label>
          <Field label="Liga">
            <select
              value={league}
              onChange={(event) => {
                onLeague(event.target.value as LeagueId | "all");
                setClub("all");
              }}
            >
              <option value="all">Todas</option>
              {Object.entries(LEAGUES_BY_COUNTRY).map(([country, leagues]) => (
                <optgroup key={country} label={country}>
                  {leagues.map((item) => (
                    <option key={item.id} value={item.id}>
                      {item.name}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </Field>
          {league !== "all" && (
            <Field label="Club">
              <select value={club} onChange={(event) => setClub(event.target.value)}>
                <option value="all">Todos</option>
                {clubs.map((team) => (
                  <option key={team.id} value={team.id}>
                    {team.name}
                  </option>
                ))}
              </select>
            </Field>
          )}
          <Field label="Ordenar por">
            <select
              value={sort}
              onChange={(event) => setSort(event.target.value as keyof typeof SORTS)}
            >
              {Object.entries(SORTS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
        </div>
        <WorldList key={key} list={list} myTeamId={myTeamId} onOpen={onOpen} />
      </MatchPanel>

      <aside className="cp-side">
        <MatchPanel
          title="Clubes con más bajas"
          detail={league === "all" ? undefined : LEAGUES[league]?.name}
        >
          {worst.length ? (
            <div className="hs-list">
              {worst.map(({ id, count }) => (
                <button
                  key={id}
                  type="button"
                  className="hs-row cl-row"
                  data-mine={id === myTeamId || undefined}
                  aria-pressed={club === id}
                  onClick={() => {
                    onLeague(teamById(id).league);
                    setClub(id);
                  }}
                >
                  <ClubCrest id={id} size={30} />
                  <span className="hs-row__main">
                    <span className="hs-row__title">{clubName(id)}</span>
                    {league === "all" && (
                      <span className="hs-row__detail">
                        {LEAGUES[teamById(id).league]?.name ?? ""}
                      </span>
                    )}
                  </span>
                  <span className="hs-row__value">{count}</span>
                </button>
              ))}
            </div>
          ) : (
            <HistoryNote>Ningún club tiene bajas.</HistoryNote>
          )}
        </MatchPanel>
      </aside>
    </div>
  );
}

function WorldList({
  list,
  myTeamId,
  onOpen,
}: {
  list: InjuredPlayer[];
  myTeamId: string;
  onOpen: OpenPlayer;
}) {
  const { visible, more } = useMore(list, 25);
  const ids = visible.map(({ player }) => player.id);
  if (!list.length) return <HistoryNote>No hay ninguna baja con estos filtros.</HistoryNote>;
  return (
    <>
      {visible.map(({ player, days, total, until }) => (
        <button
          key={player.id}
          type="button"
          className="ij-row ij-row--world cl-row"
          data-mine={player.teamId === myTeamId || undefined}
          onClick={() => onOpen(player.id, ids)}
        >
          <span className="ij-row__who">
            <Face player={player} />
            <span>
              <b>{player.name}</b>
              <small>
                <ClubTag id={player.teamId} size={18} />
              </small>
            </span>
          </span>
          <OvrBadge value={Math.round(player.rating)} size="sm" />
          <span className="ij-row__what">
            {diagnosisOf(player)}
            <Severity days={total} />
          </span>
          <span className="ij-row__days">
            <b>{days}</b>
            <small>
              {inDays(days)} · {dayMonth(until)}
            </small>
          </span>
        </button>
      ))}
      {more}
    </>
  );
}

/** Plazos de un lesionado; las partidas antiguas pueden no traer todas las fechas. */
export function withDates(player: Player, days: number, today: string): InjuredPlayer {
  const total = Math.max(1, days, Number(player.injuryDurationDays) || days || 7);
  const until = player.injuredUntilDate ?? addDays(today, days);
  return { player, days, total, until };
}

/** Días de baja acumulados por el equipo en la temporada. */
export const totalDaysOut = (injuries: SeasonInjury[]) =>
  injuries.reduce((sum, injury) => sum + injury.daysOut, 0);
