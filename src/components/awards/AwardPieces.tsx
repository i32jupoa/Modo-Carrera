/** Piezas de Premios: ganador, once y clasificación. */
import { useMemo, type ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { CountryFlag } from "@/components/CountryFlag";
import { PlayerFace } from "@/components/PlayerFace";
import { TypicalElevenPitch } from "@/components/TypicalElevenPitch";
import { ClubCrest, MatchPanel } from "@/components/competition/CompetitionUi";
import { HistoryNote } from "@/components/history/HistoryPrimitives";
import type { AwardPlayer } from "@/lib/awards";
import { AWARD_XI_SLOTS, type AwardSlot } from "@/lib/awardsCore";
import { resolveCurrentPlayerClub } from "@/lib/playerClub";
import { faceUrl } from "@/lib/playerFaces";
import { fcPlayerById } from "@/store/playersStore";

const FORMATION = "Táctica 4-3-3 con mediocentro ofensivo";
/** Puestos del once, con su abreviatura y su línea. */
const SLOTS: Record<AwardSlot, [short: string, line: "GK" | "DEF" | "MID" | "FWD"]> = {
  GK: ["POR", "GK"],
  LB: ["LI", "DEF"],
  CB: ["DFC", "DEF"],
  RB: ["LD", "DEF"],
  CM: ["MC", "MID"],
  CAM: ["MCO", "MID"],
  LW: ["EI", "FWD"],
  ST: ["DC", "FWD"],
  RW: ["ED", "FWD"],
};

/** Abre la ficha de un jugador; con la lista a la vista, para pasar de uno a otro. */
export type OpenPlayer = (id: string, ids: string[]) => void;

export const decimals = (value: number, digits = 1) => value.toFixed(digits).replace(".", ",");

function Club({ playerId }: { playerId: string }) {
  const club = resolveCurrentPlayerClub(playerId);
  return (
    <span className="hs-club">
      {club.clubId && <ClubCrest id={club.clubId} size={18} />}
      <span className="truncate">{club.teamName}</span>
    </span>
  );
}

const Face = ({ player, size }: { player: AwardPlayer; size: number }) => (
  <PlayerFace name={player.name} image={faceUrl(player.id, player.cardImage)} size={size} />
);

const Flag = ({ player, size = "sm" }: { player: AwardPlayer; size?: "sm" | "md" }) => (
  <CountryFlag country={fcPlayerById(player.id)?.Nation} size={size} />
);

export type AwardStat = { label: string; value: ReactNode };

/** El ganador, o quien va en cabeza mientras la temporada sigue en juego. */
export function AwardWinner({
  title,
  player,
  provisional,
  stats,
  emptyText,
  onOpen,
  children,
}: {
  title: string;
  player: AwardPlayer | null;
  provisional: boolean;
  stats: AwardStat[];
  emptyText: string;
  onOpen: OpenPlayer;
  /** Bloque inferior: cómo se decide o el acceso a la clasificación. */
  children?: ReactNode;
}) {
  if (!player)
    return (
      <MatchPanel title={title}>
        <HistoryNote>{emptyText}</HistoryNote>
      </MatchPanel>
    );
  return (
    <section className="aw-winner" aria-label={title}>
      <div className="aw-winner__main">
        <span className="aw-winner__face">
          <Face player={player} size={132} />
        </span>
        <div className="aw-winner__who">
          <p className="aw-winner__award">
            {title} <span>{provisional ? "Va en cabeza" : "Ganador"}</span>
          </p>
          <h2>
            <button type="button" onClick={() => onOpen(player.id, [player.id])}>
              {player.name}
            </button>
          </h2>
          <p className="aw-winner__club">
            <Flag player={player} size="md" />
            <Club playerId={player.id} />
          </p>
        </div>
        <dl className="aw-winner__stats">
          {stats.map((stat) => (
            <div key={stat.label}>
              <dd>{stat.value}</dd>
              <dt>{stat.label}</dt>
            </div>
          ))}
        </dl>
      </div>
      {children}
    </section>
  );
}

/** Un premio dentro de la fila de premios del resumen. */
export function AwardShelf({
  awards,
}: {
  awards: {
    title: string;
    player: AwardPlayer | null;
    value: ReactNode;
    unit: string;
    onSelect: () => void;
  }[];
}) {
  return (
    <ul className="aw-shelf">
      {awards.map(({ title, player, value, unit, onSelect }) => (
        <li key={title}>
          <button type="button" onClick={onSelect}>
            <span className="aw-shelf__award">{title}</span>
            {player ? (
              <>
                <Face player={player} size={76} />
                <span className="aw-shelf__name">{player.name}</span>
                <span className="aw-shelf__club">
                  <Club playerId={player.id} />
                </span>
                <span className="aw-shelf__value">
                  {value} <small>{unit}</small>
                </span>
              </>
            ) : (
              <span className="aw-shelf__empty">Sin candidatos todavía</span>
            )}
          </button>
        </li>
      ))}
    </ul>
  );
}

/** Once en el campo y sus jugadores al lado, con la nota de cada uno. */
export function AwardEleven({
  title,
  detail,
  players,
  ratings,
  note,
  onOpen,
}: {
  title: string;
  detail?: string;
  players: AwardPlayer[];
  /** Nota a mostrar si no es la media de la temporada. */
  ratings?: Map<string, number>;
  /** Números de cada jugador en esa competición o ese mes. */
  note: (player: AwardPlayer) => string;
  onOpen: OpenPlayer;
}) {
  const ids = players.map((player) => player.id);
  const ratingOf = (player: AwardPlayer) => ratings?.get(player.id) ?? player.averageRating;
  if (players.length !== 11)
    return (
      <MatchPanel title={title} detail={detail}>
        <HistoryNote>Aún no hay once jugadores con partidos suficientes para formarlo.</HistoryNote>
      </MatchPanel>
    );
  return (
    <MatchPanel
      title={title}
      detail={detail}
      aside={
        <b>
          {decimals(players.reduce((sum, player) => sum + ratingOf(player), 0) / 11, 2)} de nota
          media
        </b>
      }
    >
      <div className="hs-eleven">
        <TypicalElevenPitch
          formation={FORMATION}
          className="hs-eleven__pitch"
          eleven={
            players.map((player, index) => ({
              label: AWARD_XI_SLOTS[index],
              natural: true,
              matchRating: ratingOf(player),
              player: {
                ID: player.id,
                Name: player.name,
                OVR: player.currentOVR,
                Nation: fcPlayerById(player.id)?.Nation,
                card: faceUrl(player.id, player.cardImage),
              },
            })) as never
          }
        />
        <div className="hs-list">
          {players.map((player, index) => {
            const [position, line] = SLOTS[AWARD_XI_SLOTS[index]];
            return (
              <button
                key={player.id}
                type="button"
                className="hs-row cl-row"
                onClick={() => onOpen(player.id, ids)}
              >
                <span className="sq-pos" data-line={line}>
                  {position}
                </span>
                <Face player={player} size={36} />
                <span className="hs-row__main">
                  <span className="hs-row__title">
                    <span className="truncate">{player.name}</span> <Flag player={player} />
                  </span>
                  <span className="hs-row__detail">
                    <Club playerId={player.id} />
                  </span>
                </span>
                <span className="hs-row__value">
                  {decimals(ratingOf(player), 2)}
                  <small>{note(player)}</small>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </MatchPanel>
  );
}

export type AwardColumn<T> = {
  label: string;
  title?: string;
  value: (player: T) => ReactNode;
  /** En móvil solo quedan las columnas marcadas. */
  always?: boolean;
};

/** Clasificación de un premio. */
export function AwardRanking<T extends AwardPlayer>({
  title,
  detail,
  entries,
  columns,
  myTeamId,
  emptyText = "No hay datos suficientes todavía.",
  onOpen,
}: {
  title: string;
  detail?: string;
  entries: T[];
  columns: AwardColumn<T>[];
  myTeamId: string;
  emptyText?: string;
  onOpen: OpenPlayer;
}) {
  const ids = useMemo(() => entries.map((entry) => entry.id), [entries]);
  if (!entries.length)
    return (
      <MatchPanel title={title}>
        <HistoryNote>{emptyText}</HistoryNote>
      </MatchPanel>
    );
  return (
    <section className="cp-table aw-ranking">
      <header className="cp-table__head">
        <h2>{title}</h2>
        {detail && <p>{detail}</p>}
      </header>
      <table>
        <thead>
          <tr>
            <th aria-label="Puesto" />
            <th className="aw-ranking__who">Jugador</th>
            {columns.map((column) => (
              <th key={column.label} title={column.title} data-always={column.always || undefined}>
                {column.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {entries.map((entry, index) => {
            return (
              <tr
                key={entry.id}
                data-team={entry.id}
                data-place={index < 3 ? index + 1 : undefined}
                data-mine={resolveCurrentPlayerClub(entry.id).clubId === myTeamId || undefined}
                onClick={() => onOpen(entry.id, ids)}
              >
                <td className="aw-ranking__place">{index + 1}</td>
                <td className="aw-ranking__who">
                  <button
                    type="button"
                    onClick={(event) => (event.stopPropagation(), onOpen(entry.id, ids))}
                  >
                    <Face player={entry} size={40} />
                    <span className="min-w-0">
                      <span className="aw-ranking__name">
                        <span className="cp-table__team truncate">{entry.name}</span>
                        <Flag player={entry} />
                      </span>
                      <span className="aw-ranking__club">
                        <Club playerId={entry.id} />
                      </span>
                    </span>
                  </button>
                </td>
                {columns.map((column) => (
                  <td key={column.label} data-always={column.always || undefined}>
                    {column.value(entry)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </section>
  );
}

/** Enlace a una sección desde un panel. */
export function MoreLink({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button type="button" className="aw-more" onClick={onClick}>
      {children} <ChevronRight aria-hidden="true" />
    </button>
  );
}
