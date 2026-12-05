import { ArrowDownUp, LayoutGrid, Rows3, Search, X } from "lucide-react";
import type { Position } from "@/data/players";
import {
  LINE_META,
  LINE_ORDER,
  NOTICE_LABEL,
  SORT_LABEL,
  type NoticeFilter,
  type SortKey,
  type StatusFilter,
} from "./academyUtils";

export type AcademyView = "cards" | "table";

const STATUS_OPTIONS: { key: StatusFilter; label: string }[] = [
  { key: "all", label: "Todos" },
  { key: "academy", label: "En cantera" },
  { key: "called-up", label: "Convocados" },
  { key: "loaned", label: "Cedidos" },
  { key: "listed", label: "En venta" },
];

/** Buscador, línea, estado, orden y cambio de vista. */
export function AcademyToolbar({
  query,
  onQuery,
  line,
  onLine,
  lineCounts,
  total,
  sort,
  onSort,
  view,
  onView,
  status,
  onStatus,
  notice,
  onClearNotice,
  shown,
}: {
  query: string;
  onQuery: (q: string) => void;
  line: Position | "all";
  onLine: (line: Position | "all") => void;
  lineCounts: Record<Position, number>;
  total: number;
  sort: SortKey;
  onSort: (sort: SortKey) => void;
  view: AcademyView;
  onView: (view: AcademyView) => void;
  status: StatusFilter;
  onStatus: (s: StatusFilter) => void;
  notice: NoticeFilter | null;
  onClearNotice: () => void;
  shown: number;
}) {
  const filtered = !!query || line !== "all" || !!notice || status !== "all";
  return (
    <div className="sq-toolbar">
      <div className="sq-toolbar__row">
        <label className="sq-search">
          <Search aria-hidden="true" />
          <span className="sr-only">Buscar canterano</span>
          <input
            type="search"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder="Buscar canterano…"
            autoComplete="off"
          />
          {query && (
            <button type="button" onClick={() => onQuery("")} aria-label="Borrar búsqueda">
              <X aria-hidden="true" />
            </button>
          )}
        </label>

        <label className="sq-sort">
          <ArrowDownUp aria-hidden="true" />
          <span className="sr-only">Ordenar por</span>
          <select value={sort} onChange={(e) => onSort(e.target.value as SortKey)}>
            {(Object.keys(SORT_LABEL) as SortKey[]).map((key) => (
              <option key={key} value={key}>
                {SORT_LABEL[key]}
              </option>
            ))}
          </select>
        </label>

        <div className="sq-seg" role="group" aria-label="Vista">
          <button
            type="button"
            aria-pressed={view === "cards"}
            onClick={() => onView("cards")}
            title="Tarjetas"
          >
            <LayoutGrid aria-hidden="true" />
            <span>Tarjetas</span>
          </button>
          <button
            type="button"
            aria-pressed={view === "table"}
            onClick={() => onView("table")}
            title="Tabla"
          >
            <Rows3 aria-hidden="true" />
            <span>Tabla</span>
          </button>
        </div>
      </div>

      <div className="sq-toolbar__row">
        <div className="sq-seg sq-seg--lines" role="group" aria-label="Línea">
          <button type="button" aria-pressed={line === "all"} onClick={() => onLine("all")}>
            Todos <b>{total}</b>
          </button>
          {LINE_ORDER.map((l) => (
            <button
              key={l}
              type="button"
              data-line={l}
              aria-pressed={line === l}
              onClick={() => onLine(line === l ? "all" : l)}
              title={LINE_META[l].label}
            >
              {LINE_META[l].short} <b>{lineCounts[l]}</b>
            </button>
          ))}
        </div>

        <div className="sq-seg cn-seg-status" role="group" aria-label="Estado">
          {STATUS_OPTIONS.map((o) => (
            <button
              key={o.key}
              type="button"
              aria-pressed={status === o.key}
              onClick={() => onStatus(o.key)}
            >
              {o.label}
            </button>
          ))}
        </div>

        {notice && (
          <button type="button" className="sq-chip" onClick={onClearNotice}>
            {NOTICE_LABEL[notice]}
            <X aria-hidden="true" />
            <span className="sr-only">Quitar filtro</span>
          </button>
        )}

        {filtered && (
          <span className="sq-toolbar__count" aria-live="polite">
            {shown} de {total}
          </span>
        )}
      </div>
    </div>
  );
}
