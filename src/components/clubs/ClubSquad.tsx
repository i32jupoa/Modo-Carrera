import { useMemo, useState } from "react";
import { ArrowDownUp, HeartPulse, Search, X } from "lucide-react";
import type { Position } from "@/data/players";
import { CountryFlag } from "@/components/CountryFlag";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { CompetitionEmpty } from "@/components/competition/CompetitionUi";
import { FormBars, OvrBadge } from "@/components/squad/SquadList";
import {
  formatMoney,
  LINE_META,
  LINE_ORDER,
  posShort,
  type SquadRow,
} from "@/components/squad/squadUtils";
import { formatDayMonth } from "@/components/central/centralUtils";
import type { PlayerStats } from "@/store/playersStore";
import { norm } from "./clubUtils";

/** Fila de Plantilla con lo que solo enseña el Centro de Clubes. */
export type ClubPlayerRow = SquadRow & {
  yellows: number;
  reds: number;
  mvps: number;
};

export function withPublicStats(row: SquadRow, stats?: PlayerStats): ClubPlayerRow {
  return {
    ...row,
    yellows: Number(stats?.yellowCards ?? 0),
    reds: Number(stats?.redCards ?? 0),
    mvps: Number(stats?.dynamicStats?.seasonMVPs ?? stats?.motm ?? 0),
  };
}

const SORTS = {
  position: "Posición",
  ovr: "Media",
  age: "Edad",
  value: "Valor",
  apps: "Partidos",
  goals: "Goles",
  assists: "Asistencias",
  rating: "Nota media",
} as const;
type Sort = keyof typeof SORTS;
const PROFILE_SORTS = ["ovr", "age", "value"];

function compare(a: ClubPlayerRow, b: ClubPlayerRow, sort: Sort) {
  if (sort === "position")
    return LINE_ORDER.indexOf(a.line) - LINE_ORDER.indexOf(b.line) || b.ovr - a.ovr;
  if (sort === "age") return a.age - b.age || b.ovr - a.ovr;
  return b[sort] - a[sort] || b.ovr - a.ovr;
}

const dash = (value: number) => value || <span className="sq-table__muted">0</span>;

/** «Plantilla»: búsqueda, filtro por línea, orden y todas las estadísticas. */
export function ClubSquad({
  rows,
  statsOnly = false,
  onOpen,
}: {
  rows: ClubPlayerRow[];
  /** Solo lo que ha hecho en el campo: sin edad, media ni valor. */
  statsOnly?: boolean;
  /** Con la lista a la vista, para pasar de uno a otro desde la ficha. */
  onOpen: (id: string, ids: string[]) => void;
}) {
  const [query, setQuery] = useState("");
  const [line, setLine] = useState<Position | "all">("all");
  const [sort, setSort] = useState<Sort>("position");
  const visible = useMemo(() => {
    const q = norm(query.trim());
    return rows
      .filter(
        (row) =>
          (line === "all" || row.line === line) &&
          (!q || norm(row.p.Name).includes(q) || norm(row.p.Nation ?? "").includes(q)),
      )
      .sort((a, b) => compare(a, b, sort));
  }, [rows, query, line, sort]);
  const open = (id: string) =>
    onOpen(
      id,
      visible.map((row) => row.id),
    );

  if (!rows.length)
    return <CompetitionEmpty>Este club no tiene jugadores registrados.</CompetitionEmpty>;

  return (
    <div className="cp-stack">
      <div className="sq-toolbar">
        <div className="sq-toolbar__row">
          <label className="sq-search">
            <Search aria-hidden="true" />
            <span className="sr-only">Buscar jugador</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Buscar por nombre o nacionalidad"
              autoComplete="off"
            />
            {query && (
              <button type="button" onClick={() => setQuery("")} aria-label="Borrar búsqueda">
                <X aria-hidden="true" />
              </button>
            )}
          </label>
          <label className="sq-sort">
            <ArrowDownUp aria-hidden="true" />
            <span className="sr-only">Ordenar por</span>
            <select value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
              {Object.entries(SORTS)
                .filter(([key]) => !statsOnly || !PROFILE_SORTS.includes(key))
                .map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
            </select>
          </label>
        </div>
        <div className="sq-toolbar__row">
          <div className="sq-seg sq-seg--lines" role="group" aria-label="Línea">
            <button type="button" aria-pressed={line === "all"} onClick={() => setLine("all")}>
              Todos <b>{rows.length}</b>
            </button>
            {LINE_ORDER.map((id) => (
              <button
                key={id}
                type="button"
                data-line={id}
                aria-pressed={line === id}
                onClick={() => setLine(line === id ? "all" : id)}
                title={LINE_META[id].label}
              >
                {LINE_META[id].short} <b>{rows.filter((row) => row.line === id).length}</b>
              </button>
            ))}
          </div>
          {visible.length !== rows.length && (
            <span className="sq-toolbar__count" aria-live="polite">
              {visible.length} de {rows.length}
            </span>
          )}
        </div>
      </div>

      {visible.length ? (
        <div className="sq-table-wrap">
          <table className="sq-table">
            <thead>
              <tr>
                <th scope="col" className="sq-table__player">
                  Jugador
                </th>
                {!statsOnly && (
                  <>
                    <th scope="col">Edad</th>
                    <th scope="col">Media</th>
                    <th scope="col">Valor</th>
                  </>
                )}
                <th scope="col">Forma</th>
                <th scope="col" title="Partidos jugados">
                  PJ
                </th>
                <th scope="col">Goles</th>
                <th scope="col" title="Asistencias">
                  Asist.
                </th>
                <th scope="col" title="Goles más asistencias">
                  G+A
                </th>
                <th scope="col" title="Porterías a cero">
                  P. a 0
                </th>
                <th scope="col" title="Tarjetas amarillas">
                  <i className="cl-card" data-card="yellow" aria-label="Amarillas" />
                </th>
                <th scope="col" title="Tarjetas rojas">
                  <i className="cl-card" data-card="red" aria-label="Rojas" />
                </th>
                <th scope="col" title="Mejor del partido">
                  MVP
                </th>
                <th scope="col">Nota</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id} data-line={row.line} onClick={() => open(row.id)}>
                  <td className="sq-table__player">
                    <button
                      type="button"
                      className="sq-table__name cl-name"
                      onClick={(event) => (event.stopPropagation(), open(row.id))}
                    >
                      <PlayerFace
                        name={row.p.Name}
                        image={row.p.card}
                        role={roleFromPosition(row.p.Position)}
                        size={32}
                      />
                      <span className="sq-pos" data-line={row.line}>
                        {row.positions[0] ? posShort(row.positions[0]) : LINE_META[row.line].short}
                      </span>
                      <span className="truncate">{row.p.Name}</span>
                      <CountryFlag country={row.p.Nation} size="sm" />
                      {row.injured && (
                        <span
                          className="sq-status__icon"
                          data-tone="bad"
                          role="img"
                          aria-label="Lesionado"
                          title={
                            row.injuredUntil
                              ? `Lesionado hasta el ${formatDayMonth(row.injuredUntil)}`
                              : "Lesionado"
                          }
                        >
                          <HeartPulse aria-hidden="true" />
                        </span>
                      )}
                    </button>
                  </td>
                  {!statsOnly && (
                    <>
                      <td>{row.age}</td>
                      <td>
                        <OvrBadge value={row.ovr} size="sm" />
                      </td>
                      <td className="sq-table__money">{formatMoney(row.value)}</td>
                    </>
                  )}
                  <td>
                    <FormBars values={row.form} />
                  </td>
                  <td>{dash(row.apps)}</td>
                  <td>{dash(row.goals)}</td>
                  <td>{dash(row.assists)}</td>
                  <td className="sq-table__money">{dash(row.goals + row.assists)}</td>
                  <td>{dash(row.cleanSheets)}</td>
                  <td>{dash(row.yellows)}</td>
                  <td>{dash(row.reds)}</td>
                  <td>{dash(row.mvps)}</td>
                  <td className="sq-table__money">
                    {row.rating > 0 ? row.rating.toFixed(2).replace(".", ",") : "—"}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <CompetitionEmpty>Ningún jugador coincide con la búsqueda.</CompetitionEmpty>
      )}
    </div>
  );
}
