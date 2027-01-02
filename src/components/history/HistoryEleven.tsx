import type { ReactNode } from "react";
import { TypicalElevenPitch } from "@/components/TypicalElevenPitch";
import { clubName, MatchPanel } from "@/components/competition/CompetitionUi";
import { faceUrl } from "@/lib/playerFaces";
import { seasonPositionGroup, type SeasonArchiveElevenPlayer } from "@/lib/season/seasonHistory";
import { Face, HistoryList, HistoryNote, HistoryRow } from "./HistoryPrimitives";

const FORMATION = "Táctica 4-3-3 con mediocentro ofensivo";
const ORDER = { GK: 0, DEF: 1, MID: 2, FWD: 3 } as const;
const ROLE = { GK: "Portero", DEF: "Defensa", MID: "Centrocampista", FWD: "Delantero" } as const;

const shortPosition = (player: SeasonArchiveElevenPlayer) =>
  player.position?.split(/[/,|;]/)[0] || player.slot;

/** Once histórico: el campo a la izquierda y los números de cada uno al lado. */
export function HistoryEleven({
  title,
  detail,
  players,
  note,
  flag,
  emptyText,
}: {
  title: string;
  detail?: string;
  players: SeasonArchiveElevenPlayer[];
  /** Dato propio de cada jugador; por defecto, su club. */
  note?: (player: SeasonArchiveElevenPlayer) => string;
  flag?: (player: SeasonArchiveElevenPlayer) => ReactNode;
  emptyText: string;
}) {
  // Los archivos antiguos podían guardar mal la línea por una posición secundaria.
  const eleven = players
    .map((player) => ({
      ...player,
      slot: seasonPositionGroup([player.position ?? "", player.slot]) ?? player.slot,
    }))
    .sort((a, b) => ORDER[a.slot] - ORDER[b.slot])
    .slice(0, 11);
  return (
    <MatchPanel
      title={title}
      detail={detail}
      aside={eleven.length ? `${eleven.length}/11 jugadores` : undefined}
    >
      {eleven.length ? (
        <div className="hs-eleven">
          <TypicalElevenPitch
            formation={FORMATION}
            className="hs-eleven__pitch"
            showFlag={false}
            eleven={
              eleven.map((player, index) => ({
                label: shortPosition(player),
                natural: true,
                teamId: player.clubId ?? undefined,
                player: {
                  ID: Number.parseInt(player.playerId, 10) || index + 1,
                  Name: player.playerName,
                  OVR: Number(player.ovr) || 0,
                  Position: shortPosition(player),
                  Team: player.clubId ?? "",
                  card: faceUrl(player.playerId),
                },
              })) as never
            }
          />
          <HistoryList>
            {eleven.map((player) => (
              <HistoryRow
                key={player.playerId}
                lead={<Face id={player.playerId} name={player.playerName} size={38} />}
                title={
                  <>
                    {player.playerName} {flag?.(player)}
                  </>
                }
                detail={`${ROLE[player.slot]} · ${
                  note?.(player) ?? (player.clubId ? clubName(player.clubId) : "Sin club")
                }`}
                value={player.ovr}
                valueNote={`${player.appearances} PJ · ${player.goals} G · ${player.assists} A`}
              />
            ))}
          </HistoryList>
        </div>
      ) : (
        <HistoryNote>{emptyText}</HistoryNote>
      )}
    </MatchPanel>
  );
}
