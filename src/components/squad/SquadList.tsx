import { Ban, DoorOpen, FileClock, Handshake, HeartPulse, Tag } from "lucide-react";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { CountryFlag } from "@/components/CountryFlag";
import { MoodFace } from "@/components/MoodFace";
import { SQUAD_ROLE_LABELS } from "@/lib/squadRoles";
import { formatDayMonth } from "@/components/central/centralUtils";
import {
  depthByPosition,
  formatMoney,
  isExpiring,
  LINE_META,
  ovrTone,
  plural,
  posShort,
  ratingTone,
  type SquadRow,
} from "./squadUtils";
import type { Position } from "@/data/players";
import { moraleFormLabel } from "@/lib/moraleForm";

/** Iconos de estado: lesión, sanción, venta, cesión, quiere salir, contrato que acaba. */
export function StatusIcons({
  row,
  withContract = false,
}: {
  row: SquadRow;
  withContract?: boolean;
}) {
  const items: { key: string; icon: typeof Tag; label: string; tone: string }[] = [];
  if (row.injured)
    items.push({
      key: "inj",
      icon: HeartPulse,
      label: row.injuredUntil
        ? `Lesionado hasta el ${formatDayMonth(row.injuredUntil)}`
        : "Lesionado",
      tone: "bad",
    });
  if (row.suspendedMatches > 0)
    items.push({
      key: "sus",
      icon: Ban,
      label: `Sancionado: ${plural(row.suspendedMatches, "partido", "partidos")}`,
      tone: "muted",
    });
  if (row.listed) items.push({ key: "sale", icon: Tag, label: "En venta", tone: "muted" });
  if (row.loanListed)
    items.push({ key: "loan", icon: Handshake, label: "Busca cesión", tone: "muted" });
  if (row.wantsOut)
    items.push({ key: "out", icon: DoorOpen, label: "Quiere salir", tone: "muted" });
  if (withContract && isExpiring(row))
    items.push({
      key: "ctr",
      icon: FileClock,
      label: "Su contrato acaba esta temporada",
      tone: "warn",
    });
  if (!items.length) return null;
  return (
    <span className="sq-status">
      {items.map(({ key, icon: Icon, label, tone }) => (
        <span
          key={key}
          className="sq-status__icon"
          data-tone={tone}
          title={label}
          aria-label={label}
          role="img"
        >
          <Icon aria-hidden="true" />
        </span>
      ))}
    </span>
  );
}

/** Últimas 5 notas como barritas de color; los huecos sin partido quedan vacíos. */
export function FormBars({
  values,
  slots = 5,
  morale,
}: {
  values: number[];
  slots?: number;
  morale?: number;
}) {
  const recent = values.slice(-slots);
  const padded: (number | null)[] = [...recent];
  while (padded.length < slots) padded.unshift(null);
  const confidence = moraleFormLabel({ morale, formHistory: values });
  const label = recent.length
    ? `${confidence}. Últimas notas: ${recent.map((v) => v.toFixed(1)).join(", ")}`
    : `${confidence}. Sin partidos todavía`;
  return (
    <span className="sq-formbars" role="img" aria-label={label} title={label}>
      {padded.map((value, i) => (
        <span
          key={i}
          data-tone={value === null ? "none" : ratingTone(value)}
          style={
            value === null
              ? undefined
              : { height: `${Math.max(28, Math.min(100, ((value - 4) / 5.5) * 100))}%` }
          }
        />
      ))}
    </span>
  );
}

/** Rol en la plantilla como etiqueta sobria (sin color propio). */
export function RoleTag({ role }: { role: SquadRow["role"] }) {
  return <span className="sq-role">{SQUAD_ROLE_LABELS[role]}</span>;
}

export function OvrBadge({ value, size = "md" }: { value: number; size?: "md" | "sm" }) {
  return (
    <span className="sq-ovr" data-tone={ovrTone(value)} data-size={size}>
      {value}
    </span>
  );
}

/** Tarjeta de un jugador de la plantilla. */
export function SquadPlayerCard({ row, onOpen }: { row: SquadRow; onOpen: () => void }) {
  const { p } = row;
  const isGk = row.line === "GK";
  const expiring = isExpiring(row);
  const primary = row.positions[0] ? posShort(row.positions[0]) : LINE_META[row.line].short;
  const secondary = row.positions.slice(1, 4).map(posShort).join(" · ");
  return (
    <button
      type="button"
      className="sq-card"
      data-line={row.line}
      onClick={onOpen}
      aria-label={`Ver ficha de ${p.Name}`}
    >
      <span className="sq-card__face">
        <PlayerFace name={p.Name} image={p.card} role={roleFromPosition(p.Position)} size={52} />
      </span>

      <span className="sq-card__main">
        {/* Nombre en columna fija + bandera justo después: la bandera queda
            en la misma x en todas las tarjetas (el nombre se trunca). */}
        <span
          className="sq-card__name-row"
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(0, 9rem) 1.25rem auto",
            alignItems: "center",
          }}
        >
          <span className="sq-card__name">{p.Name}</span>
          <CountryFlag country={p.Nation} size="sm" />
          <StatusIcons row={row} />
        </span>
        <span className="sq-card__tags">
          <span className="sq-pos" data-line={row.line}>
            {primary}
          </span>
          {secondary && <span className="sq-card__alt">{secondary}</span>}
          <RoleTag role={row.role} />
        </span>
        <span className="sq-card__meta">
          <span>{plural(row.age, "año", "años")}</span>
          <span aria-hidden="true">·</span>
          <span data-warn={expiring || undefined}>
            {row.yearsLeft === null
              ? "Sin contrato"
              : `${plural(row.yearsLeft, "año", "años")} de contrato`}
          </span>
          <span aria-hidden="true">·</span>
          <span>{formatMoney(row.wage)}/año</span>
        </span>
        <span className="sq-card__stats">
          <span>
            <b>{row.apps}</b> PJ
          </span>
          {isGk ? (
            <span>
              <b>{row.cleanSheets}</b> P. a 0
            </span>
          ) : (
            <>
              <span>
                <b>{row.goals}</b> G
              </span>
              <span>
                <b>{row.assists}</b> A
              </span>
            </>
          )}
          <FormBars values={row.form} morale={row.morale} />
        </span>
      </span>

      <span className="sq-card__side">
        <OvrBadge value={row.ovr} />
        <span className="sq-card__pot" title="Potencial">
          <small>POT</small>
          {row.pot}
        </span>
        <MoodFace morale={row.morale} size={17} className="sq-mood" />
      </span>
    </button>
  );
}

/** Cabecera de cada línea: nombre, número, media real y reparto por puesto. */
export function LineHeader({ line, rows }: { line: Position; rows: SquadRow[] }) {
  const avg = rows.length ? Math.round(rows.reduce((s, r) => s + r.ovr, 0) / rows.length) : 0;
  const depth = depthByPosition(rows);
  return (
    <header className="sq-line" data-line={line}>
      <span className="sq-line__tag">{LINE_META[line].short}</span>
      <h2 className="sq-line__title">{LINE_META[line].label}</h2>
      <span className="sq-line__meta">
        {plural(rows.length, LINE_META[line].one, LINE_META[line].label.toLowerCase())} · media{" "}
        {avg}
      </span>
      <span className="sq-line__depth" aria-label="Jugadores por puesto">
        {depth.map((d) => (
          <span key={d.code}>
            {d.code} <b>{d.count}</b>
          </span>
        ))}
      </span>
    </header>
  );
}

/** Vista tabla: una fila por jugador, con todas las cifras a la vista. */
export function SquadTable({ rows, onOpen }: { rows: SquadRow[]; onOpen: (id: string) => void }) {
  return (
    <div className="sq-table-wrap">
      <table className="sq-table">
        <thead>
          <tr>
            <th scope="col" className="sq-table__player">
              Jugador
            </th>
            <th scope="col" className="sq-table__left">
              Rol
            </th>
            <th scope="col">Edad</th>
            <th scope="col">Media</th>
            <th scope="col">Pot</th>
            <th scope="col">Forma</th>
            <th scope="col" title="Partidos jugados">
              PJ
            </th>
            <th scope="col" title="Goles (porterías a cero en porteros)">
              G
            </th>
            <th scope="col" title="Asistencias">
              A
            </th>
            <th scope="col">Contrato</th>
            <th scope="col">Salario</th>
            <th scope="col">Ánimo</th>
            <th scope="col">Estado</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const primary = row.positions[0]
              ? posShort(row.positions[0])
              : LINE_META[row.line].short;
            return (
              <tr key={row.id} data-line={row.line} onClick={() => onOpen(row.id)}>
                <td className="sq-table__player">
                  {/* Nombre en columna fija (9rem, truncado) + bandera en
                      columna fija justo después: misma x en todas las filas. */}
                  <button
                    type="button"
                    className="sq-table__name"
                    style={{
                      display: "grid",
                      gridTemplateColumns: "auto auto minmax(0, 9rem) 1.25rem",
                      alignItems: "center",
                      maxWidth: "none",
                    }}
                    onClick={(e) => (e.stopPropagation(), onOpen(row.id))}
                  >
                    <PlayerFace
                      name={row.p.Name}
                      image={row.p.card}
                      role={roleFromPosition(row.p.Position)}
                      size={30}
                    />
                    <span className="sq-pos" data-line={row.line}>
                      {primary}
                    </span>
                    <span className="truncate">{row.p.Name}</span>
                    <CountryFlag country={row.p.Nation} size="sm" />
                  </button>
                </td>
                <td className="sq-table__left">
                  <RoleTag role={row.role} />
                </td>
                <td>{row.age}</td>
                <td>
                  <OvrBadge value={row.ovr} size="sm" />
                </td>
                <td className="sq-table__muted">{row.pot}</td>
                <td>
                  <FormBars values={row.form} morale={row.morale} />
                </td>
                <td>{row.apps}</td>
                <td>{row.line === "GK" ? row.cleanSheets : row.goals}</td>
                <td>{row.line === "GK" ? "—" : row.assists}</td>
                <td data-warn={isExpiring(row) || undefined}>
                  {row.yearsLeft === null ? "—" : plural(row.yearsLeft, "año", "años")}
                </td>
                <td className="sq-table__money">{formatMoney(row.wage)}</td>
                <td>
                  <MoodFace morale={row.morale} size={16} className="sq-mood" />
                </td>
                <td>
                  <StatusIcons row={row} />
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
