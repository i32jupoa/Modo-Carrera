import { useState } from "react";
import { ChevronDown, Info } from "lucide-react";
import { CountryFlag } from "@/components/CountryFlag";
import type { ScoutKind } from "@/lib/transfers/scoutPhotos";
import {
  getScoutCapabilities,
  getScoutPriceBand,
  SCOUT_RATINGS,
  type ScoutCandidate,
} from "@/lib/transfers/Scouting";
import { ScoutPhoto, ScoutStars } from "./ScoutIdentity";
import { formatMoney, rangeText, ratingText, type ScoutTerm } from "./scoutingUtils";

export type CandidateState = "available" | "hired" | "dismissed" | "blocked" | "unaffordable";

/** Tarjeta de un ojeador del catálogo (estándar o de cantera). */
export function ScoutCandidateCard({
  scout,
  kind,
  terms,
  summary,
  diffs = [],
  state,
  blockedLabel,
  onHire,
}: {
  scout: ScoutCandidate;
  kind: ScoutKind;
  terms: ScoutTerm[];
  summary?: string;
  diffs?: Array<{ text: string; tone: "ok" | "bad" }>;
  state: CandidateState;
  blockedLabel?: string;
  onHire: () => void;
}) {
  const label =
    state === "hired"
      ? "Contratado"
      : state === "dismissed"
        ? "Despedido"
        : state === "blocked"
          ? (blockedLabel ?? "No disponible")
          : state === "unaffordable"
            ? "Sin presupuesto"
            : "Contratar";
  return (
    <article className="sc-cand" data-state={state}>
      <div className="sc-cand__top">
        <ScoutPhoto name={scout.name} kind={kind} size={56} />
        <div className="min-w-0">
          <p className="sc-cand__name">{scout.name}</p>
          <p className="sc-cand__meta">
            <CountryFlag country={scout.country} size="sm" />
            <span>{scout.country}</span>
          </p>
          <ScoutStars rating={scout.rating} />
        </div>
      </div>

      <dl className="sc-terms">
        {terms.map((term) => (
          <div key={term.label} title={term.hint}>
            <dt>{term.label}</dt>
            <dd>{term.value}</dd>
          </div>
        ))}
      </dl>

      {summary && <p className="sc-cand__summary">{summary}</p>}

      {diffs.length > 0 && state !== "hired" && (
        <ul className="sc-diffs" aria-label="Frente a tu ojeador actual">
          {diffs.map((diff) => (
            <li key={diff.text} data-tone={diff.tone}>
              {diff.text}
            </li>
          ))}
        </ul>
      )}

      <div className="sc-cand__foot">
        <div>
          <span className="ct-label">Contratación</span>
          <b className="sc-cand__price">{formatMoney(scout.cost)}</b>
        </div>
        <button
          type="button"
          className="mk-btn mk-btn--primary"
          disabled={state !== "available"}
          onClick={onHire}
        >
          {label}
        </button>
      </div>
    </article>
  );
}

/** Tabla desplegable: qué ofrece cada nivel de ojeador estándar. */
export function ScoutLevelsTable() {
  const [open, setOpen] = useState(false);
  return (
    <div className="ct-card sc-levels">
      <button
        type="button"
        className="sc-levels__toggle"
        aria-expanded={open}
        aria-controls="sc-levels-table"
        onClick={() => setOpen((value) => !value)}
      >
        <Info aria-hidden="true" />
        <span>Qué ofrece cada nivel</span>
        <ChevronDown aria-hidden="true" className={open ? "rotate-180" : undefined} />
      </button>
      {open && (
        <div id="sc-levels-table" className="sq-table-wrap sc-levels__wrap">
          <table className="sq-table sc-levels__table">
            <thead>
              <tr>
                <th scope="col" className="sq-table__left">
                  Nivel
                </th>
                <th scope="col">Encargos a la vez</th>
                <th scope="col">Plazo</th>
                <th scope="col">Datos</th>
                <th scope="col">Precisión</th>
                <th scope="col">Precio</th>
              </tr>
            </thead>
            <tbody>
              {SCOUT_RATINGS.map((rating) => {
                const caps = getScoutCapabilities(rating);
                const [min, max] = getScoutPriceBand(rating);
                return (
                  <tr key={rating}>
                    <td className="sq-table__left">
                      <ScoutStars rating={rating} />
                    </td>
                    <td>{rangeText(caps.minSlots, caps.maxSlots)}</td>
                    <td>{rangeText(caps.minDays, caps.maxDays)} días</td>
                    <td>{caps.fieldsDetected} de 5</td>
                    <td>{ratingText(caps.precision)}</td>
                    <td className="sc-levels__price">
                      {formatMoney(min)} – {formatMoney(max)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="sc-levels__note">
            Los datos que puede descubrir son potencial, valor de mercado, salario, precio que pide
            el club y salario que pide el jugador. En cada informe se revelan tantos como indica su
            nivel, elegidos al azar. Los ojeadores de cantera cuestan la mitad que un ojeador
            estándar del mismo nivel.
          </p>
        </div>
      )}
    </div>
  );
}
