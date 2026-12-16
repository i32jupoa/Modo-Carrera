import { Clock3, Eye, Handshake, LockKeyhole, Radar, Trash2, UserPlus } from "lucide-react";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { CountryFlag } from "@/components/CountryFlag";
import { PlayerClubCrest } from "@/components/PlayerClubCrest";
import { OvrBadge } from "@/components/squad/SquadList";
import { posShort } from "@/components/squad/squadUtils";
import { formatShortPositions } from "@/lib/positions";
import { scoutProgress, type MarketRow } from "./marketUtils";

type Mode = "search" | "tracking";

type Handlers = {
  onScout: (row: MarketRow) => void;
  onRemove: (row: MarketRow) => void;
  onNegotiate: (row: MarketRow) => void;
};

function primaryPos(row: MarketRow): string {
  return row.positions[0] ? posShort(row.positions[0]) : row.p.Position;
}

function ClubCell({ row }: { row: MarketRow }) {
  return (
    <span className="mk-club">
      {row.isFree ? (
        <span className="mk-free" title="Agente libre">
          LIBRE
        </span>
      ) : (
        <PlayerClubCrest playerId={row.id} player={row.p} size={20} />
      )}
      <span>{row.isFree ? "Agente libre" : row.clubName}</span>
    </span>
  );
}

/** Estado del informe del ojeador para un jugador. */
function ReportCell({
  row,
  today,
  detailed,
}: {
  row: MarketRow;
  today: string;
  detailed?: boolean;
}) {
  const scout = row.scout;
  if (!scout) return <span className="mk-dash">—</span>;
  if (scout.status === "completed") {
    return (
      <span className="mk-tag" data-tone="ok">
        <Eye aria-hidden="true" />
        Informe listo
      </span>
    );
  }
  const { ratio, daysLeft } = scoutProgress(scout, today);
  if (!detailed) {
    return (
      <span className="mk-tag">
        <Clock3 aria-hidden="true" />
        {daysLeft > 0 ? `En curso · ${daysLeft} d` : "Hoy"}
      </span>
    );
  }
  return (
    <span className="mk-progress" title={`Listo el ${scout.readyAt}`}>
      <span className="mk-progress__bar">
        <span style={{ width: `${Math.round(ratio * 100)}%` }} />
      </span>
      <small>
        {daysLeft > 0 ? `Faltan ${daysLeft} ${daysLeft === 1 ? "día" : "días"}` : "Listo hoy"}
      </small>
    </span>
  );
}

/** Situación del jugador respecto a ti: ya negociando, bloqueado o sin poder moverse. */
function StatusCell({ row }: { row: MarketRow }) {
  const tags: Array<{ key: string; label: string; tone?: string; title: string }> = [];
  if (row.negotiating)
    tags.push({
      key: "neg",
      label: "Negociando",
      tone: "accent",
      title: "Ya tienes una negociación abierta por él",
    });
  if (row.blocked)
    tags.push({
      key: "blk",
      label: "Rechazado",
      tone: "bad",
      title: "Rechazó tu operación: no puedes volver a ofertar en esta ventana",
    });
  if (row.moved)
    tags.push({
      key: "mov",
      label: "Ya cambió de club",
      title: "No puede volver a moverse hasta la próxima temporada",
    });
  if (!tags.length) return <span className="mk-dash">—</span>;
  return (
    <span className="inline-flex flex-wrap justify-center gap-1">
      {tags.map((tag) => (
        <span key={tag.key} className="mk-tag" data-tone={tag.tone} title={tag.title}>
          {tag.label}
        </span>
      ))}
    </span>
  );
}

function Actions({
  row,
  mode,
  onScout,
  onRemove,
  onNegotiate,
}: { row: MarketRow; mode: Mode } & Handlers) {
  const pending = row.scout?.status === "pending";
  const completed = row.scout?.status === "completed";
  const scoutDisabled = mode === "tracking" ? pending : row.scoutDisabled;
  const scoutLabel = pending ? "Ojeando" : completed ? "Ver informe" : "Ojear";
  const ScoutIcon = pending ? Clock3 : completed ? Eye : row.scoutLocked ? LockKeyhole : Radar;
  const negotiateLabel = row.blocked ? "Bloqueado" : row.negotiating ? "Negociando" : "Negociar";
  return (
    <span className="mk-actions">
      <button
        type="button"
        className="mk-btn"
        disabled={scoutDisabled}
        title={
          mode === "tracking"
            ? pending
              ? "El informe aún está en preparación"
              : "Abrir informe de ojeador"
            : row.scoutTitle
        }
        onClick={() => onScout(row)}
      >
        <ScoutIcon aria-hidden="true" className={pending ? "animate-pulse" : undefined} />
        {scoutLabel}
      </button>
      {row.scout && (
        <button
          type="button"
          className="mk-btn mk-btn--icon"
          onClick={() => onRemove(row)}
          aria-label={`Quitar a ${row.p.Name} del seguimiento`}
          title="Quitar del seguimiento"
        >
          <Trash2 aria-hidden="true" />
        </button>
      )}
      <button
        type="button"
        className="mk-btn mk-btn--primary"
        disabled={row.negotiateDisabled}
        onClick={() => onNegotiate(row)}
        title={
          row.blocked
            ? "Rechazó tu operación en esta ventana"
            : row.negotiating
              ? "Ya estás negociando por él"
              : undefined
        }
      >
        {row.negotiating ? <Handshake aria-hidden="true" /> : <UserPlus aria-hidden="true" />}
        {negotiateLabel}
      </button>
    </span>
  );
}

/** Tabla del mercado: datos públicos del jugador, informe, situación y acciones. */
export function MarketPlayerTable({
  rows,
  mode,
  today,
  ...handlers
}: { rows: MarketRow[]; mode: Mode; today: string } & Handlers) {
  return (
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
            <th scope="col">{mode === "tracking" ? "Progreso" : "Informe"}</th>
            {mode === "tracking" && <th scope="col">Ojeador</th>}
            <th scope="col">Situación</th>
            <th scope="col" className="mk-table__actions">
              <span className="sr-only">Acciones</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} data-line={row.line}>
              <td className="sq-table__player">
                <span className="sq-table__name">
                  <PlayerFace
                    name={row.p.Name}
                    image={row.p.card}
                    role={roleFromPosition(row.p.Position)}
                    size={32}
                  />
                  <span className="sq-pos" data-line={row.line}>
                    {primaryPos(row)}
                  </span>
                  <CountryFlag country={row.p.Nation} size="sm" />
                  <span className="mk-table__who">
                    <span className="truncate">{row.p.Name}</span>
                    {row.positions.length > 1 && (
                      <small>También {formatShortPositions(row.positions.slice(1))}</small>
                    )}
                  </span>
                </span>
              </td>
              <td>{row.p.Age}</td>
              <td>
                <OvrBadge value={row.p.OVR} size="sm" />
              </td>
              <td className="sq-table__left">
                <ClubCell row={row} />
              </td>
              <td>
                <ReportCell row={row} today={today} detailed={mode === "tracking"} />
              </td>
              {mode === "tracking" && (
                <td>
                  <span className="mk-stars">
                    <b>{(row.scout?.scoutRating ?? 0).toLocaleString("es-ES")}</b>★
                  </span>
                </td>
              )}
              <td>
                <StatusCell row={row} />
              </td>
              <td className="mk-table__actions">
                <Actions row={row} mode={mode} {...handlers} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** Vista tarjetas: la misma información, más cómoda en pantallas estrechas. */
export function MarketPlayerCards({
  rows,
  mode,
  today,
  ...handlers
}: { rows: MarketRow[]; mode: Mode; today: string } & Handlers) {
  return (
    <div className="mk-cards">
      {rows.map((row) => (
        <article key={row.id} className="mk-pcard" data-line={row.line}>
          <div className="mk-pcard__top">
            <PlayerFace
              name={row.p.Name}
              image={row.p.card}
              role={roleFromPosition(row.p.Position)}
              size={48}
            />
            <div className="min-w-0">
              <p className="mk-pcard__name flex items-center gap-1.5">
                <CountryFlag country={row.p.Nation} size="sm" />
                <span className="truncate">{row.p.Name}</span>
              </p>
              <p className="mk-pcard__meta">
                <span className="sq-pos" data-line={row.line}>
                  {primaryPos(row)}
                </span>
                <span>{row.p.Age} años</span>
                {row.positions.length > 1 && (
                  <span>· {formatShortPositions(row.positions.slice(1))}</span>
                )}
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
          {(row.scout || row.negotiating || row.blocked || row.moved) && (
            <div className="flex flex-wrap items-center gap-1.5">
              {row.scout && <ReportCell row={row} today={today} detailed={mode === "tracking"} />}
              {(row.negotiating || row.blocked || row.moved) && <StatusCell row={row} />}
            </div>
          )}
          <div className="mk-pcard__foot">
            <Actions row={row} mode={mode} {...handlers} />
          </div>
        </article>
      ))}
    </div>
  );
}
