import { useMemo } from "react";
import { buildSquadRow } from "@/components/squad/squadUtils";
import type { SaveGame } from "@/lib/store";
import { usePlayersStore, type FcPlayer } from "@/store/playersStore";
import { withPublicStats, type ClubPlayerRow } from "./ClubSquad";
import { seasonRatings } from "./clubUtils";

/** Plantilla actual de un club con las estadísticas de la temporada. */
export function useClubSquad(
  save: SaveGame,
  teamId: string,
): { squad: FcPlayer[]; rows: ClubPlayerRow[] } {
  const currentDate = usePlayersStore((s) => s.currentDate);
  const playerStats = usePlayersStore((s) => s.stats);
  const myTeamId = usePlayersStore((s) => s.myTeamId);
  const getFcSquadByTeamId = usePlayersStore((s) => s.getFcSquadByTeamId);
  // Cambian al cerrar una venta o una cesión: sin ellos la plantilla se
  // quedaría en caché y el jugador seguiría saliendo en su club anterior.
  const clubOverrides = usePlayersStore((s) => s.clubOverrides);
  const rosterIds = usePlayersStore((s) => s.rosterIds);
  const loaded = usePlayersStore((s) => s.loaded);
  const squad = useMemo<FcPlayer[]>(() => {
    try {
      return (getFcSquadByTeamId(teamId) ?? []) as FcPlayer[];
    } catch (error) {
      console.error("No se pudo cargar la plantilla del equipo.", error);
      return [];
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teamId, clubOverrides, myTeamId, rosterIds, currentDate, loaded, getFcSquadByTeamId]);

  const ratings = useMemo(() => seasonRatings(save), [save]);
  const rows = useMemo(
    () =>
      squad.map((item) => {
        const stats = playerStats[String(item.ID)];
        const row = withPublicStats(
          buildSquadRow(item, stats, {
            listed: false,
            suspendedMatches: 0,
            currentDate: currentDate ?? "",
          }),
          stats,
        );
        const form = row.form;
        const rating =
          ratings.get(row.id) ??
          (row.apps > 0 && row.rating > 0
            ? row.rating
            : form.length
              ? form.reduce((sum, value) => sum + value, 0) / form.length
              : 0);
        return { ...row, rating };
      }),
    [squad, playerStats, currentDate, ratings],
  );
  return { squad, rows };
}
