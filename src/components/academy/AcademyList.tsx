import {
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Handshake,
  Shirt,
  Tag,
  TrendingUp,
  UserCheck,
} from "lucide-react";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { CountryFlag } from "@/components/CountryFlag";
import { FormBars, OvrBadge } from "@/components/squad/SquadList";
import type { Position } from "@/data/players";
import { depthByPosition, LINE_META, plural, STATUS_LABEL, type AcademyRow } from "./academyUtils";

/** Iconos de estado: cedido, en venta, convocado, listo para subir, con mentor. */
export function AcademyStatusIcons({ row }: { row: AcademyRow }) {
  const items: { key: string; icon: typeof Tag; label: string }[] = [];
  if (row.status === "called-up")
    items.push({ key: "up", icon: Shirt, label: "Convocado con el primer equipo" });
  if (row.status === "loaned") items.push({ key: "loan", icon: Handshake, label: "Cedido" });
  if (row.status === "listed") items.push({ key: "sale", icon: Tag, label: "En venta" });
  if (row.ready && row.status !== "listed")
    items.push({ key: "ready", icon: TrendingUp, label: "Listo para subir" });
  if (row.mentorId) items.push({ key: "mentor", icon: UserCheck, label: "Tiene mentor" });
  if (!items.length) return null;
  return (
    <span className="sq-status">
      {items.map(({ key, icon: Icon, label }) => (
        <span
          key={key}
          className="sq-status__icon"
          title={label}
          aria-label={label}
          role="img"
          data-tone={key === "ready" ? "ok" : undefined}
        >
          <Icon aria-hidden="true" />
        </span>
      ))}
    </span>
  );
}

/** Variación de la media en el curso: flecha y decimales. */
export function Trend({ delta }: { delta: number | null }) {
  if (delta === null)
    return (
      <span className="cn-trend" data-tone="flat" title="Sin datos de progresión">
        —
      </span>
    );
  const tone = delta >= 0.35 ? "up" : delta <= -0.35 ? "down" : "flat";
  const Icon = tone === "up" ? ArrowUpRight : tone === "down" ? ArrowDownRight : ArrowRight;
  return (
    <span
      className="cn-trend"
      data-tone={tone}
      title={`Variación de la media en el curso: ${delta >= 0 ? "+" : ""}${delta.toFixed(1)}`}
    >
      <Icon aria-hidden="true" />
      {delta >= 0 ? "+" : ""}
      {delta.toFixed(1)}
    </span>
  );
}

export function PotRange({ row }: { row: AcademyRow }) {
  return (
    <span className="cn-pot">
      {row.potMin === row.potMax ? row.potMax : `${row.potMin}–${row.potMax}`}
    </span>
  );
}

/** Barra de nivel frente a la media de su línea en el primer equipo. */
export function FitBar({ fit }: { fit: number }) {
  if (!fit) return null;
  const width = Math.max(6, Math.min(100, fit));
  return (
    <span
      className="cn-fit"
      title={`Nivel actual: ${fit}% de la media de su línea en el primer equipo`}
    >
      <span className="cn-fit__track">
        <span style={{ width: `${width}%` }} data-full={fit >= 100 || undefined} />
      </span>
      <small>{fit}%</small>
    </span>
  );
}

export function AcademyPlayerCard({ row, onOpen }: { row: AcademyRow; onOpen: () => void }) {
  const { p } = row;
  const contract =
    row.yearsLeft <= 0 ? "Contrato vencido" : `${plural(row.yearsLeft, "año", "años")} de contrato`;
  const isGk = row.line === "GK";
  return (
    <button
      type="button"
      className="sq-card cn-card"
      data-line={row.line}
      onClick={onOpen}
      aria-label={`Ver ficha de ${p.name}`}
    >
      <span className="sq-card__face">
        <PlayerFace name={p.name} role={roleFromPosition(p.positions[0] ?? "MC")} size={52} />
      </span>

      <span className="sq-card__main">
        <span className="sq-card__name-row">
          <CountryFlag country={p.nation} size="sm" />
          <span className="sq-card__name">{p.name}</span>
          <AcademyStatusIcons row={row} />
        </span>
        <span className="sq-card__tags">
          <span className="sq-pos" data-line={row.line}>
            {row.code}
          </span>
          {row.positions.length > 1 && (
            <span className="sq-card__alt">
              {row.positions
                .slice(1, 3)
                .map((c) => (c === "GK" ? "POR" : c))
                .join(" · ")}
            </span>
          )}
          <span className="sq-role">{row.trait}</span>
        </span>
        <span className="sq-card__meta">
          <span>{plural(row.age, "año", "años")}</span>
          <span aria-hidden="true">·</span>
          <span data-warn={(row.status === "academy" && row.yearsLeft <= 1) || undefined}>
            {contract}
          </span>
          <span aria-hidden="true">·</span>
          <span>{p.nation}</span>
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
          {row.rating > 0 && (
            <span>
              <b>{row.rating.toFixed(1)}</b> nota
            </span>
          )}
          <FormBars values={row.form} />
        </span>
        {row.status === "called-up" && row.firstTeamApps > 0 && (
          <span className="cn-card__first">
            Primer equipo · <b>{row.firstTeamApps}</b> PJ
            {row.firstTeamRating > 0 ? ` · ${row.firstTeamRating.toFixed(1)}` : ""}
          </span>
        )}
        <FitBar fit={row.fit} />
      </span>

      <span className="sq-card__side">
        <OvrBadge value={row.ovr} />
        <span className="sq-card__pot" title="Potencial estimado">
          <small>POT</small>
          <PotRange row={row} />
        </span>
        <Trend delta={row.delta} />
      </span>
    </button>
  );
}

/** Cabecera de cada línea: nombre, número, media real y reparto por puesto. */
export function AcademyLineHeader({ line, rows }: { line: Position; rows: AcademyRow[] }) {
  const avg = rows.length ? Math.round(rows.reduce((s, r) => s + r.ovr, 0) / rows.length) : 0;
  const pot = rows.length
    ? Math.round(rows.reduce((s, r) => s + (r.potMin + r.potMax) / 2, 0) / rows.length)
    : 0;
  const depth = depthByPosition(rows);
  return (
    <header className="sq-line" data-line={line}>
      <span className="sq-line__tag">{LINE_META[line].short}</span>
      <h2 className="sq-line__title">{LINE_META[line].label}</h2>
      <span className="sq-line__meta">
        {plural(rows.length, LINE_META[line].one, LINE_META[line].label.toLowerCase())} · media{" "}
        {avg} · pot. {pot}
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

export function AcademyTable({
  rows,
  onOpen,
}: {
  rows: AcademyRow[];
  onOpen: (id: number) => void;
}) {
  return (
    <div className="sq-table-wrap">
      <table className="sq-table">
        <thead>
          <tr>
            <th scope="col" className="sq-table__player">
              Jugador
            </th>
            <th scope="col" className="sq-table__left">
              Perfil
            </th>
            <th scope="col">Edad</th>
            <th scope="col">Media</th>
            <th scope="col" title="Potencial estimado">
              Pot
            </th>
            <th scope="col" title="Variación de la media en el curso">
              Prog.
            </th>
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
            <th scope="col">Nota</th>
            <th scope="col">Contrato</th>
            <th scope="col" className="sq-table__left">
              Situación
            </th>
            <th scope="col">Estado</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} data-line={row.line} onClick={() => onOpen(row.id)}>
              <td className="sq-table__player">
                <button
                  type="button"
                  className="sq-table__name"
                  onClick={(e) => (e.stopPropagation(), onOpen(row.id))}
                >
                  <PlayerFace
                    name={row.p.name}
                    role={roleFromPosition(row.p.positions[0] ?? "MC")}
                    size={30}
                  />
                  <span className="sq-pos" data-line={row.line}>
                    {row.code}
                  </span>
                  <span className="truncate">{row.p.name}</span>
                </button>
              </td>
              <td className="sq-table__left">
                <span className="sq-role">{row.trait}</span>
              </td>
              <td>{row.age}</td>
              <td>
                <OvrBadge value={row.ovr} size="sm" />
              </td>
              <td className="sq-table__muted">
                <PotRange row={row} />
              </td>
              <td>
                <Trend delta={row.delta} />
              </td>
              <td>
                <FormBars values={row.form} />
              </td>
              <td>{row.apps}</td>
              <td>{row.line === "GK" ? row.cleanSheets : row.goals}</td>
              <td>{row.line === "GK" ? "—" : row.assists}</td>
              <td>{row.rating > 0 ? row.rating.toFixed(1) : "—"}</td>
              <td data-warn={(row.status === "academy" && row.yearsLeft <= 1) || undefined}>
                {row.yearsLeft <= 0 ? "—" : plural(row.yearsLeft, "año", "años")}
              </td>
              <td className="sq-table__left">
                <span className="sq-role">{STATUS_LABEL[row.status] ?? "Cantera"}</span>
              </td>
              <td>
                <AcademyStatusIcons row={row} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
