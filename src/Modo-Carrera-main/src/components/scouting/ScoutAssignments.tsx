import {
  CheckCircle2,
  ClipboardList,
  Clock3,
  Eye,
  Handshake,
  LayoutGrid,
  Rows3,
  Search,
  Trash2,
  UserPlus,
} from "lucide-react";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { PlayerClubCrest } from "@/components/PlayerClubCrest";
import { OvrBadge } from "@/components/squad/SquadList";
import { posShort } from "@/components/squad/squadUtils";
import { formatShortPositions } from "@/lib/positions";
import type { ScoutingEntry } from "@/lib/transfers/Scouting";
import type { MarketRow } from "@/components/market/marketUtils";
import { ScoutStars } from "./ScoutIdentity";
import type { ListView } from "./ScoutSearch";
import { plural, scoutProgress, shortDate } from "./scoutingUtils";

export type AssignmentItem = {
  entry: ScoutingEntry;
  row: MarketRow;
  scoutName: string;
  /** El ojeador que lo hizo ya no está en el club. */
  formerScout: boolean;
  /** Informe terminado que todavía no se ha abierto. */
  isNew: boolean;
};

type Handlers = {
  onOpen: (item: AssignmentItem) => void;
  onRemove: (item: AssignmentItem) => void;
  onNegotiate: (item: AssignmentItem) => void;
};

function Who({ item }: { item: AssignmentItem }) {
  const { row } = item;
  return (
    <span className="sq-table__name">
      <PlayerFace
        name={row.p.Name}
        image={row.p.card}
        role={roleFromPosition(row.p.Position)}
        size={32}
      />
      <span className="sq-pos" data-line={row.line}>
        {row.positions[0] ? posShort(row.positions[0]) : row.p.Position}
      </span>
      <span className="mk-table__who">
        <span className="truncate">{row.p.Name}</span>
        {row.positions.length > 1 && (
          <small>También {formatShortPositions(row.positions.slice(1))}</small>
        )}
      </span>
    </span>
  );
}

function Club({ row }: { row: MarketRow }) {
  return (
    <span className="mk-club">
      {row.isFree ? (
        <span className="mk-free">LIBRE</span>
      ) : (
        <PlayerClubCrest playerId={row.id} player={row.p} size={20} />
      )}
      <span>{row.isFree ? "Agente libre" : row.clubName}</span>
    </span>
  );
}

function State({ item, today }: { item: AssignmentItem; today: string }) {
  const { entry } = item;
  if (entry.status === "completed") {
    return (
      <span className="sc-state">
        {item.isNew ? (
          <span className="mk-tag" data-tone="action" title="Todavía no lo has abierto">
            Nuevo
          </span>
        ) : (
          <span className="mk-tag" data-tone="ok">
            <CheckCircle2 aria-hidden="true" />
            Entregado
          </span>
        )}
        <small>{shortDate(entry.readyAt)}</small>
      </span>
    );
  }
  const { ratio, daysLeft } = scoutProgress(entry, today);
  return (
    <span className="mk-progress" title={`Entrega prevista el ${shortDate(entry.readyAt)}`}>
      <span className="mk-progress__bar">
        <span style={{ width: `${Math.round(ratio * 100)}%` }} />
      </span>
      <small>
        {daysLeft > 0
          ? `Faltan ${plural(daysLeft, "día", "días")} · ${shortDate(entry.readyAt)}`
          : "Se entrega hoy"}
      </small>
    </span>
  );
}

function Scout({ item }: { item: AssignmentItem }) {
  return (
    <span className="sc-who-scout">
      <span className="truncate">{item.scoutName}</span>
      {item.formerScout ? (
        <span className="mk-tag">Ya no está en el club</span>
      ) : (
        <ScoutStars rating={item.entry.scoutRating} />
      )}
    </span>
  );
}

function Actions({ item, onOpen, onRemove, onNegotiate }: { item: AssignmentItem } & Handlers) {
  const pending = item.entry.status === "pending";
  const { row } = item;
  return (
    <span className="mk-actions">
      <button
        type="button"
        className="mk-btn"
        disabled={pending}
        onClick={() => onOpen(item)}
        title={pending ? "El informe todavía se está preparando" : "Abrir informe"}
      >
        {pending ? (
          <Clock3 aria-hidden="true" className="animate-pulse" />
        ) : (
          <Eye aria-hidden="true" />
        )}
        {pending ? "Ojeando" : "Ver informe"}
      </button>
      <button
        type="button"
        className="mk-btn mk-btn--icon"
        onClick={() => onRemove(item)}
        aria-label={`Quitar a ${row.p.Name} de los encargos`}
        title="Quitar de los encargos"
      >
        <Trash2 aria-hidden="true" />
      </button>
      <button
        type="button"
        className="mk-btn mk-btn--primary"
        disabled={row.negotiateDisabled}
        onClick={() => onNegotiate(item)}
        title={
          row.blocked
            ? "Rechazó tu operación en esta ventana"
            : row.negotiating
              ? "Ya estás negociando por él"
              : row.negotiateDisabled
                ? "El mercado está cerrado"
                : "Abrir la negociación en el Mercado"
        }
      >
        {row.negotiating ? <Handshake aria-hidden="true" /> : <UserPlus aria-hidden="true" />}
        {row.blocked ? "Bloqueado" : row.negotiating ? "Negociando" : "Negociar"}
      </button>
    </span>
  );
}

function Table({
  items,
  today,
  ...handlers
}: { items: AssignmentItem[]; today: string } & Handlers) {
  return (
    <div className="sq-table-wrap">
      <table className="sq-table mk-table sc-table">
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
              Informe
            </th>
            <th scope="col" className="sq-table__left">
              Ojeador
            </th>
            <th scope="col" className="mk-table__actions">
              <span className="sr-only">Acciones</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => (
            <tr
              key={`${item.entry.playerId}:${item.entry.startedAt}`}
              data-line={item.row.line}
              data-new={item.isNew || undefined}
            >
              <td className="sq-table__player">
                <Who item={item} />
              </td>
              <td>{item.row.p.Age}</td>
              <td>
                <OvrBadge value={item.row.p.OVR} size="sm" />
              </td>
              <td className="sq-table__left">
                <Club row={item.row} />
              </td>
              <td className="sq-table__left">
                <State item={item} today={today} />
              </td>
              <td className="sq-table__left">
                <Scout item={item} />
              </td>
              <td className="mk-table__actions">
                <Actions item={item} {...handlers} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Cards({
  items,
  today,
  ...handlers
}: { items: AssignmentItem[]; today: string } & Handlers) {
  return (
    <div className="mk-cards">
      {items.map((item) => {
        const { row } = item;
        return (
          <article
            key={`${item.entry.playerId}:${item.entry.startedAt}`}
            className="mk-pcard"
            data-line={row.line}
          >
            <div className="mk-pcard__top">
              <PlayerFace
                name={row.p.Name}
                image={row.p.card}
                role={roleFromPosition(row.p.Position)}
                size={48}
              />
              <div className="min-w-0">
                <p className="mk-pcard__name">{row.p.Name}</p>
                <p className="mk-pcard__meta">
                  <span className="sq-pos" data-line={row.line}>
                    {row.positions[0] ? posShort(row.positions[0]) : row.p.Position}
                  </span>
                  <span>{row.p.Age} años</span>
                </p>
                <p className="mk-pcard__club">
                  {row.isFree ? (
                    <span className="mk-free">LIBRE</span>
                  ) : (
                    <PlayerClubCrest playerId={row.id} player={row.p} size={18} />
                  )}
                  <span>{row.isFree ? "Agente libre" : row.clubName}</span>
                </p>
              </div>
              <OvrBadge value={row.p.OVR} />
            </div>
            <div className="sc-pcard__info">
              <State item={item} today={today} />
              <Scout item={item} />
            </div>
            <div className="mk-pcard__foot">
              <Actions item={item} {...handlers} />
            </div>
          </article>
        );
      })}
    </div>
  );
}

/** Encargos del ojeador: en curso arriba y, debajo, los informes ya entregados. */
export function ScoutAssignments({
  items,
  today,
  view,
  onView,
  activeScouts,
  maxScouts,
  hasScout,
  onSearch,
  ...handlers
}: {
  items: AssignmentItem[];
  today: string;
  view: ListView;
  onView: (view: ListView) => void;
  activeScouts: number;
  maxScouts: number;
  hasScout: boolean;
  onSearch: () => void;
} & Handlers) {
  const pending = items.filter((item) => item.entry.status === "pending");
  const done = items.filter((item) => item.entry.status === "completed");
  const fresh = done.filter((item) => item.isNew).length;
  const orphans = pending.filter((item) => item.formerScout).length;

  const viewToggle = (
    <div className="sq-seg" role="group" aria-label="Vista">
      <button
        type="button"
        aria-pressed={view === "table"}
        onClick={() => onView("table")}
        title="Tabla"
      >
        <Rows3 aria-hidden="true" />
        <span>Tabla</span>
      </button>
      <button
        type="button"
        aria-pressed={view === "cards"}
        onClick={() => onView("cards")}
        title="Tarjetas"
      >
        <LayoutGrid aria-hidden="true" />
        <span>Tarjetas</span>
      </button>
    </div>
  );

  if (items.length === 0) {
    return (
      <section className="mk-section" aria-label="Encargos">
        <div className="ct-card ct-card__body ct-empty">
          <span className="ct-empty__icon" aria-hidden="true">
            <ClipboardList className="h-5 w-5" />
          </span>
          <div className="flex-1">
            <p className="ct-empty__title">No hay encargos</p>
            <p className="ct-empty__text">
              {hasScout
                ? "Busca un jugador y pulsa Ojear: aquí verás cuánto falta para el informe y, después, el informe terminado."
                : "Contrata un ojeador en Mi ojeador para poder encargarle informes."}
            </p>
          </div>
          {hasScout && (
            <button type="button" className="ct-btn ct-btn--ghost ct-btn--sm" onClick={onSearch}>
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              Buscar jugadores
            </button>
          )}
        </div>
      </section>
    );
  }

  const List = view === "table" ? Table : Cards;

  return (
    <section className="mk-section" aria-label="Encargos">
      <div className="mk-section__head">
        <div className="mk-section__title">
          <span className="ct-card__icon" aria-hidden="true">
            <Clock3 className="h-4 w-4" />
          </span>
          <div>
            <h2>En curso</h2>
            <p>
              {pending.length === 0
                ? "Ningún informe en preparación."
                : hasScout
                  ? `${activeScouts} de ${maxScouts} huecos de tu ojeador ocupados`
                  : plural(pending.length, "informe en preparación", "informes en preparación")}
            </p>
          </div>
        </div>
        {viewToggle}
      </div>

      {orphans > 0 && (
        <p className="mk-note">
          <span className="mk-note__label">Ojeador anterior</span>
          <span>
            {plural(orphans, "encargo lo empezó", "encargos los empezó")} un ojeador que ya no está
            en el club. Se entregarán igualmente en su fecha y no ocupan huecos de tu ojeador
            actual.
          </span>
        </p>
      )}

      {pending.length > 0 && <List items={pending} today={today} {...handlers} />}

      <div className="mk-section__head sc-subhead">
        <div className="mk-section__title">
          <span className="ct-card__icon" aria-hidden="true">
            <CheckCircle2 className="h-4 w-4" />
          </span>
          <div>
            <h2>Informes entregados</h2>
            <p>
              {done.length === 0
                ? "Cuando un informe esté listo aparecerá aquí."
                : `${plural(done.length, "informe", "informes")}${fresh ? ` · ${plural(fresh, "sin abrir", "sin abrir")}` : ""}`}
            </p>
          </div>
        </div>
      </div>
      {done.length > 0 && <List items={done} today={today} {...handlers} />}
    </section>
  );
}
