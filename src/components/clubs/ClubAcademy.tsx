import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Search, X } from "lucide-react";
import type { Team } from "@/data/teams";
import { getCurrentSaveId } from "@/lib/savedGames";
import type { SaveGame } from "@/lib/store";
import { loadAcademyAiClub } from "@/lib/academy/academyAiPersistence";
import {
  getAcademyStateForInspection,
  hydrateAcademyAiCache,
} from "@/lib/academy/academyPromotionEngine";
import { useAcademyStore } from "@/lib/academy/academyStore";
import type { AcademyPlayer, AcademyStatus, ClubAcademyState } from "@/lib/academy/academyTypes";
import { positionGroupFromCode, sortByPositionGroupAndOvr } from "@/lib/positions";
import { usePlayersStore } from "@/store/playersStore";
import { CountryFlag } from "@/components/CountryFlag";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { CompetitionEmpty, MatchPanel } from "@/components/competition/CompetitionUi";
import { OvrBadge } from "@/components/squad/SquadList";
import { posShort } from "@/components/squad/squadUtils";
import { norm } from "./clubUtils";

const STATUS: Partial<Record<AcademyStatus, { one: string; filter: string }>> = {
  academy: { one: "En cantera", filter: "En cantera" },
  "called-up": { one: "Convocado", filter: "Convocados" },
  loaned: { one: "Cedido", filter: "Cedidos" },
  listed: { one: "En venta", filter: "En venta" },
};
const STATUSES = Object.keys(STATUS) as AcademyStatus[];
const LOAD_ERROR = "No se ha podido cargar esta cantera. Vuelve a abrir el club para reintentarlo.";

const ovrOf = (player: AcademyPlayer) => Math.round(Number(player.internalOvr ?? player.ovr));

/** Cantera del club: la tuya sale de tu partida; la de la IA se lee bajo demanda. */
function useClubAcademy(save: SaveGame, team: Team, mine: boolean) {
  const currentDate = usePlayersStore((s) => s.currentDate);
  const own = useAcademyStore((state) => (mine ? state.clubs[team.id] : undefined));
  const ensureClub = useAcademyStore((state) => state.ensureClub);
  const [other, setOther] = useState<{ club?: ClubAcademyState; error?: string }>({});

  useEffect(() => {
    const date = currentDate || `${save.season}-07-01`;
    if (mine) {
      void ensureClub(team.id, save.season, date).catch((error) => {
        console.error("No se pudo cargar la cantera del equipo del usuario.", error);
      });
      return;
    }
    let cancelled = false;
    const saveId = getCurrentSaveId();
    setOther({});
    if (!saveId) {
      setOther({ error: "No hay una partida activa." });
      return;
    }
    void loadAcademyAiClub(saveId, team.id)
      .then((persisted) => {
        if (cancelled || getCurrentSaveId() !== saveId) return;
        // Solo este club: no se recorren cientos de academias.
        if (persisted) hydrateAcademyAiCache(saveId, date, { [team.id]: persisted }, save.myTeamId);
        const club = getAcademyStateForInspection(saveId, team.id, date);
        setOther(club ? { club } : { error: LOAD_ERROR });
      })
      .catch((error) => {
        console.error(`No se pudo cargar la cantera de ${team.name}.`, error);
        if (!cancelled) setOther({ error: LOAD_ERROR });
      });
    return () => {
      cancelled = true;
    };
  }, [team.id, team.name, save.season, save.myTeamId, currentDate, mine, ensureClub]);

  return mine ? { club: own, error: undefined } : other;
}

export function ClubAcademy({ save, team, mine }: { save: SaveGame; team: Team; mine: boolean }) {
  const { club, error } = useClubAcademy(save, team, mine);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<AcademyStatus | "all">("all");
  const players = useMemo(
    () =>
      sortByPositionGroupAndOvr(
        (club?.players ?? []).filter((player) => STATUSES.includes(player.status)),
        (player) => player.positions[0] ?? "MC",
        ovrOf,
      ),
    [club],
  );
  const visible = useMemo(() => {
    const q = norm(query.trim());
    return players.filter(
      (player) =>
        (status === "all" || player.status === status) &&
        (!q ||
          norm(player.name).includes(q) ||
          norm(player.nation).includes(q) ||
          player.positions.some((position) =>
            [position, posShort(position)].some((text) => norm(text).includes(q)),
          )),
    );
  }, [players, query, status]);

  if (error) return <CompetitionEmpty>{error}</CompetitionEmpty>;
  if (!club) return <CompetitionEmpty>Cargando la cantera de {team.name}…</CompetitionEmpty>;

  const average = players.length
    ? Math.round(players.reduce((sum, player) => sum + ovrOf(player), 0) / players.length)
    : 0;
  const promising = players.filter(
    (player) => player.potentialEstimate.max >= 75 && player.age <= 21,
  ).length;

  return (
    <div className="cp-stack">
      <MatchPanel
        title={`Cantera de ${team.name}`}
        aside={
          mine ? (
            <Link to="/cantera" className="ct-link">
              Gestionar mi cantera
            </Link>
          ) : (
            "Solo consulta"
          )
        }
      >
        <dl className="cl-plan" data-columns="5">
          {[
            ["Canteranos", players.length],
            ["Media", average || "—"],
            ["Promesas", promising],
            ["Instalaciones", `${club.facilityLevel}/5`],
            ["Entrenador juvenil", `${club.youthCoach?.level ?? 1}/5`],
          ].map(([label, value]) => (
            <div
              key={label}
              title={
                label === "Promesas" ? "Hasta 21 años y con un potencial de 75 o más" : undefined
              }
            >
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
      </MatchPanel>

      <div className="sq-toolbar">
        <div className="sq-toolbar__row">
          <label className="sq-search">
            <Search aria-hidden="true" />
            <span className="sr-only">Buscar canterano</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar por nombre, posición o nacionalidad"
              autoComplete="off"
            />
            {query && (
              <button type="button" onClick={() => setQuery("")} aria-label="Borrar búsqueda">
                <X aria-hidden="true" />
              </button>
            )}
          </label>
          <div className="sq-seg cl-filter" role="group" aria-label="Situación">
            <button type="button" aria-pressed={status === "all"} onClick={() => setStatus("all")}>
              Todos <b>{players.length}</b>
            </button>
            {STATUSES.map((id) => (
              <button
                key={id}
                type="button"
                aria-pressed={status === id}
                onClick={() => setStatus(status === id ? "all" : id)}
              >
                {STATUS[id]!.filter} <b>{players.filter((p) => p.status === id).length}</b>
              </button>
            ))}
          </div>
        </div>
      </div>

      {visible.length ? (
        <div className="sq-table-wrap">
          <table className="sq-table cl-academy">
            <thead>
              <tr>
                <th scope="col" className="sq-table__player">
                  Canterano
                </th>
                <th scope="col">Edad</th>
                <th scope="col">Media</th>
                <th scope="col" title="Potencial estimado">
                  Potencial
                </th>
                <th scope="col" title="Partidos jugados">
                  PJ
                </th>
                <th scope="col" title="Minutos">
                  Min
                </th>
                <th scope="col">Goles</th>
                <th scope="col" title="Asistencias">
                  Asist.
                </th>
                <th scope="col">Nota</th>
                <th scope="col" className="sq-table__left">
                  Situación
                </th>
              </tr>
            </thead>
            <tbody>
              {visible.map((player) => {
                const stats = player.academyStats;
                const main = player.positions[0] ?? "MC";
                return (
                  <tr key={player.id} data-line={positionGroupFromCode(main)}>
                    <td className="sq-table__player">
                      <span className="sq-table__name cl-name">
                        <PlayerFace name={player.name} role={roleFromPosition(main)} size={32} />
                        <span
                          className="sq-pos"
                          data-line={positionGroupFromCode(main)}
                          title={player.positions.map(posShort).join(" · ")}
                        >
                          {posShort(main)}
                        </span>
                        <span className="truncate">{player.name}</span>
                        <CountryFlag country={player.nation} size="sm" />
                      </span>
                    </td>
                    <td>{player.age}</td>
                    <td>
                      <OvrBadge value={ovrOf(player)} size="sm" />
                    </td>
                    <td className="sq-table__money">
                      {player.potentialEstimate.min}–{player.potentialEstimate.max}
                    </td>
                    <td>{stats?.appearances ?? 0}</td>
                    <td>{stats?.minutes ?? 0}</td>
                    <td>{stats?.goals ?? 0}</td>
                    <td>{stats?.assists ?? 0}</td>
                    <td className="sq-table__money">
                      {stats?.ratingCount ? stats.averageRating.toFixed(2).replace(".", ",") : "—"}
                    </td>
                    <td className="sq-table__left">
                      <span className="sq-role">{STATUS[player.status]?.one}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <CompetitionEmpty>
          {players.length
            ? "Ningún canterano coincide con el filtro."
            : "Este club todavía no tiene canteranos."}
        </CompetitionEmpty>
      )}
      <p className="cp-note">
        Las estadísticas de la cantera van aparte de las del primer equipo.
        {!mine && " En otros clubes no puedes convocar, contratar ni subir canteranos."}
      </p>
    </div>
  );
}
