import { useEffect, useMemo, useState } from "react";
import {
  ArrowDownUp,
  ChevronLeft,
  ChevronRight,
  FileSearch,
  FileText,
  Footprints,
  Hourglass,
  LayoutGrid,
  PencilLine,
  Rows3,
  SearchX,
  Target,
} from "lucide-react";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { PlayerClubCrest } from "@/components/PlayerClubCrest";
import { CountryFlag } from "@/components/CountryFlag";
import { resolveCurrentPlayerClub } from "@/lib/playerClub";
import type { ScoutingEntry } from "@/lib/transfers/Scouting";
import { positionShort, preferredFootOf } from "./dossier";
import { playerFaceSrc } from "./ScoutDossier";
import { describeBrief, type Candidate, type SubmittedSearch } from "./scoutBrief";
import { longDate, plural, readPref, scoutProgress, writePref } from "./scoutingUtils";

type SortKey = "ovr" | "age" | "name";
type ViewMode = "table" | "cards";
const VIEWS: readonly ViewMode[] = ["table", "cards"];
const PAGE_SIZE = 24;

function ResultCard({
  item,
  entry,
  today,
  canScout,
  lockedReason,
  onScout,
  onOpen,
}: {
  item: Candidate;
  entry: ScoutingEntry | undefined;
  today: string;
  canScout: boolean;
  lockedReason: string;
  onScout: () => void;
  onOpen: () => void;
}) {
  const club = useMemo(() => resolveCurrentPlayerClub(item.id, item.p), [item]);
  const foot = preferredFootOf(item.p);
  const pending = entry?.status === "pending";
  const done = entry?.status === "completed";
  const progress = pending && entry ? scoutProgress(entry, today) : null;
  return (
    <article className="sc-target" data-state={done ? "done" : pending ? "pending" : undefined}>
      <div className="sc-target__top">
        <div className="sc-target__face">
          <PlayerFace
            name={item.p.Name}
            image={playerFaceSrc(item.p)}
            role={roleFromPosition(item.p.Position)}
            size={56}
          />
        </div>
        <div className="min-w-0">
          <p className="sc-target__name" title={item.p.Name}>
            {item.p.Name}
          </p>
          <p className="sc-target__meta">
            <span className="sc-target__pos">
              {item.positions.slice(0, 3).map((code, i) => (
                <span key={code} data-main={i === 0 || undefined}>
                  {positionShort(code)}
                </span>
              ))}
            </span>
            <span>{item.age} años</span>
          </p>
        </div>
        <span className="sc-target__ovr" title="Media">
          {item.ovr}
        </span>
      </div>

      <ul className="sc-target__facts">
        <li className="sc-target__club">
          <PlayerClubCrest playerId={item.id} player={item.p} size={16} />
          <span className="truncate">{club.isFreeAgent ? "Agente libre" : club.teamName}</span>
        </li>
        {item.p.Nation && (
          <li>
            <CountryFlag country={item.p.Nation} size="sm" />
            <span className="truncate">{item.p.Nation}</span>
          </li>
        )}
        {foot && (
          <li>
            <Footprints aria-hidden="true" />
            {foot === "Left" ? "Zurdo" : "Diestro"}
          </li>
        )}
      </ul>

      <div className="sc-target__foot">
        {done ? (
          <button type="button" className="mk-btn sc-target__btn" onClick={onOpen}>
            <FileText aria-hidden="true" />
            Ver informe
          </button>
        ) : pending && progress ? (
          <div className="sc-target__progress" title="Informe en preparación">
            <span>
              <Hourglass aria-hidden="true" />
              En ojeo · {plural(progress.daysLeft, "día", "días")}
            </span>
            <span className="sc-target__track" aria-hidden="true">
              <span style={{ width: `${Math.round(progress.ratio * 100)}%` }} />
            </span>
          </div>
        ) : (
          <button
            type="button"
            className="mk-btn mk-btn--primary sc-target__btn"
            disabled={!canScout}
            title={canScout ? "Encargar un informe completo a tu ojeador" : lockedReason}
            onClick={onScout}
          >
            <FileSearch aria-hidden="true" />
            Encargar informe
          </button>
        )}
      </div>
    </article>
  );
}

function ResultRow({
  item,
  entry,
  today,
  canScout,
  lockedReason,
  onScout,
  onOpen,
}: {
  item: Candidate;
  entry: ScoutingEntry | undefined;
  today: string;
  canScout: boolean;
  lockedReason: string;
  onScout: () => void;
  onOpen: () => void;
}) {
  const club = useMemo(() => resolveCurrentPlayerClub(item.id, item.p), [item]);
  const foot = preferredFootOf(item.p);
  const pending = entry?.status === "pending";
  const done = entry?.status === "completed";
  const progress = pending && entry ? scoutProgress(entry, today) : null;
  const line = roleFromPosition(item.p.Position);
  return (
    <tr data-line={line}>
      <td className="sq-table__player">
        <span className="sq-table__name">
          <PlayerFace name={item.p.Name} image={playerFaceSrc(item.p)} role={line} size={32} />
          <span className="sq-pos" data-line={line}>
            {positionShort(item.positions[0])}
          </span>
          <span className="mk-table__who">
            <span className="truncate" title={item.p.Name}>
              {item.p.Name}
            </span>
            {item.positions.length > 1 && (
              <small>También {item.positions.slice(1, 3).map(positionShort).join(", ")}</small>
            )}
          </span>
        </span>
      </td>
      <td>{item.age}</td>
      <td>
        <b>{item.ovr}</b>
      </td>
      <td className="sq-table__left">
        <span className="mk-club">
          <PlayerClubCrest playerId={item.id} player={item.p} size={18} />
          <span>{club.isFreeAgent ? "Agente libre" : club.teamName}</span>
        </span>
      </td>
      <td className="sq-table__left">
        {item.p.Nation ? (
          <span className="mk-club">
            <CountryFlag country={item.p.Nation} size="sm" />
            <span>{item.p.Nation}</span>
          </span>
        ) : (
          "—"
        )}
      </td>
      <td>{foot ? (foot === "Left" ? "Zurdo" : "Diestro") : "—"}</td>
      <td className="mk-table__actions">
        <span className="mk-actions">
          {done ? (
            <button type="button" className="mk-btn" onClick={onOpen}>
              <FileText aria-hidden="true" />
              Ver informe
            </button>
          ) : pending && progress ? (
            <span className="sc-target__progress" title="Informe en preparación">
              <span>
                <Hourglass aria-hidden="true" />
                En ojeo · {plural(progress.daysLeft, "día", "días")}
              </span>
              <span className="sc-target__track" aria-hidden="true">
                <span style={{ width: `${Math.round(progress.ratio * 100)}%` }} />
              </span>
            </span>
          ) : (
            <button
              type="button"
              className="mk-btn mk-btn--primary"
              disabled={!canScout}
              title={canScout ? "Encargar un informe completo a tu ojeador" : lockedReason}
              onClick={onScout}
            >
              <FileSearch aria-hidden="true" />
              Encargar informe
            </button>
          )}
        </span>
      </td>
    </tr>
  );
}

export function ScoutResults({
  search,
  results,
  entries,
  today,
  hasScout,
  freeSlots,
  onScout,
  onOpen,
  onEdit,
}: {
  search: SubmittedSearch | null;
  results: Candidate[];
  entries: Map<string, ScoutingEntry>;
  today: string;
  hasScout: boolean;
  freeSlots: number;
  onScout: (item: Candidate) => void;
  onOpen: (item: Candidate, entry: ScoutingEntry) => void;
  onEdit: () => void;
}) {
  const [sort, setSort] = useState<SortKey>("ovr");
  const [page, setPage] = useState(1);
  const [view, setView] = useState<ViewMode>(() =>
    readPref("scouting.resultsView", VIEWS, "table"),
  );
  useEffect(() => writePref("scouting.resultsView", view), [view]);
  useEffect(() => setPage(1), [search?.id, sort]);

  const sorted = useMemo(() => {
    const list = results.slice();
    list.sort((a, b) => {
      const diff = sort === "ovr" ? b.ovr - a.ovr : sort === "age" ? a.age - b.age : 0;
      return diff !== 0 ? diff : a.p.Name.localeCompare(b.p.Name, "es");
    });
    return list;
  }, [results, sort]);

  if (!search) {
    return (
      <section className="mk-section">
        <div className="ct-card ct-card__body ct-empty sc-empty-big">
          <span className="ct-empty__icon" aria-hidden="true">
            <Target className="h-5 w-5" />
          </span>
          <div>
            <p className="ct-empty__title">Todavía no has enviado ningún encargo</p>
            <p className="ct-empty__text">
              Define el perfil que buscas en Nueva búsqueda y tu ojeador te presentará a los
              candidatos aquí.
            </p>
          </div>
          <button type="button" className="mk-btn mk-btn--primary" onClick={onEdit}>
            <PencilLine aria-hidden="true" />
            Nueva búsqueda
          </button>
        </div>
      </section>
    );
  }

  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const safePage = Math.min(page, pages);
  const pageItems = sorted.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE);
  const canScout = hasScout && freeSlots > 0;
  const lockedReason = !hasScout
    ? "Contrata un ojeador en Mi ojeador"
    : "Tu ojeador tiene todos los huecos ocupados";

  return (
    <section className="mk-section" aria-label="Resultados de la búsqueda">
      <div className="ct-card sc-results-head ct-reveal" style={{ ["--i" as string]: 2 }}>
        <div className="sc-results-head__main">
          <span className="ct-label">Encargo enviado el {longDate(search.date)}</span>
          <h2>
            {sorted.length === 0
              ? "Ningún jugador encaja en el perfil"
              : `${sorted.length.toLocaleString("es-ES")} ${sorted.length === 1 ? "jugador encaja" : "jugadores encajan"} en el perfil`}
          </h2>
          <ul className="sc-results-head__chips">
            {describeBrief(search.brief).map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
        <div className="sc-results-head__side">
          <button type="button" className="ct-btn ct-btn--ghost ct-btn--sm" onClick={onEdit}>
            <PencilLine className="h-3.5 w-3.5" aria-hidden="true" />
            Modificar encargo
          </button>
          <div className="sq-seg" role="group" aria-label="Vista">
            <button
              type="button"
              aria-pressed={view === "table"}
              onClick={() => setView("table")}
              title="Tabla"
            >
              <Rows3 aria-hidden="true" />
              <span>Tabla</span>
            </button>
            <button
              type="button"
              aria-pressed={view === "cards"}
              onClick={() => setView("cards")}
              title="Tarjetas"
            >
              <LayoutGrid aria-hidden="true" />
              <span>Tarjetas</span>
            </button>
          </div>
          {sorted.length > 1 && (
            <label className="sq-sort">
              <ArrowDownUp aria-hidden="true" />
              <select
                value={sort}
                onChange={(event) => setSort(event.target.value as SortKey)}
                aria-label="Ordenar candidatos"
              >
                <option value="ovr">Mejor media primero</option>
                <option value="age">Más jóvenes primero</option>
                <option value="name">Por nombre</option>
              </select>
            </label>
          )}
        </div>
        {hasScout && (
          <p className="sc-results-head__slots" data-full={freeSlots === 0 || undefined}>
            {freeSlots > 0
              ? `Puedes encargar ${plural(freeSlots, "informe más", "informes más")}.`
              : "Tu ojeador tiene todos los huecos ocupados: espera a que entregue algún informe."}
          </p>
        )}
      </div>

      {sorted.length === 0 ? (
        <div className="ct-card ct-card__body ct-empty">
          <span className="ct-empty__icon" aria-hidden="true">
            <SearchX className="h-5 w-5" />
          </span>
          <div>
            <p className="ct-empty__title">Perfil demasiado exigente</p>
            <p className="ct-empty__text">
              Relaja algún criterio (edad, media o atributos mínimos) y vuelve a enviarlo.
            </p>
          </div>
        </div>
      ) : view === "table" ? (
        <div className="sq-table-wrap">
          <table className="sq-table mk-table">
            <thead>
              <tr>
                <th scope="col" className="sq-table__player">
                  Jugador
                </th>
                <th scope="col">Edad</th>
                <th scope="col">Media</th>
                <th scope="col" className="sq-table__left">
                  Club
                </th>
                <th scope="col" className="sq-table__left">
                  Nación
                </th>
                <th scope="col">Pie</th>
                <th scope="col" className="mk-table__actions">
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {pageItems.map((item) => {
                const entry = entries.get(item.id);
                return (
                  <ResultRow
                    key={item.id}
                    item={item}
                    entry={entry}
                    today={today}
                    canScout={canScout}
                    lockedReason={lockedReason}
                    onScout={() => onScout(item)}
                    onOpen={() => entry && onOpen(item, entry)}
                  />
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="sc-targets">
          {pageItems.map((item) => {
            const entry = entries.get(item.id);
            return (
              <ResultCard
                key={item.id}
                item={item}
                entry={entry}
                today={today}
                canScout={canScout}
                lockedReason={lockedReason}
                onScout={() => onScout(item)}
                onOpen={() => entry && onOpen(item, entry)}
              />
            );
          })}
        </div>
      )}

      {pages > 1 && (
        <nav className="sc-pager" aria-label="Páginas de candidatos">
          <button
            type="button"
            className="mk-btn"
            onClick={() => setPage(safePage - 1)}
            disabled={safePage <= 1}
          >
            <ChevronLeft aria-hidden="true" />
            Anterior
          </button>
          <span>
            {((safePage - 1) * PAGE_SIZE + 1).toLocaleString("es-ES")}–
            {Math.min(sorted.length, safePage * PAGE_SIZE).toLocaleString("es-ES")} de{" "}
            {sorted.length.toLocaleString("es-ES")}
          </span>
          <button
            type="button"
            className="mk-btn"
            onClick={() => setPage(safePage + 1)}
            disabled={safePage >= pages}
          >
            Siguiente
            <ChevronRight aria-hidden="true" />
          </button>
        </nav>
      )}
    </section>
  );
}
