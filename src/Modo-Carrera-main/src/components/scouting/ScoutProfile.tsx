import { ClipboardList, Search, UserRoundX, UserSearch } from "lucide-react";
import { CountryFlag } from "@/components/CountryFlag";
import type { HiredScout } from "@/lib/transfers/Scouting";
import { ScoutPhoto, ScoutStars } from "./ScoutIdentity";
import { formatMoney, longDate, plural, standardScoutTerms } from "./scoutingUtils";

/** Ficha del ojeador del primer equipo: quién es, qué ofrece y cuánto trabajo tiene. */
export function ScoutProfile({
  scout,
  activeScouts,
  maxScouts,
  readyReports,
  onDismiss,
  onSearch,
  onAssignments,
}: {
  scout: HiredScout | null;
  activeScouts: number;
  maxScouts: number;
  readyReports: number;
  onDismiss: () => void;
  onSearch: () => void;
  onAssignments: () => void;
}) {
  if (!scout) {
    return (
      <div className="ct-card ct-card__body ct-empty sc-empty">
        <span className="ct-empty__icon" aria-hidden="true">
          <UserSearch className="h-5 w-5" />
        </span>
        <div className="flex-1">
          <p className="ct-empty__title">Tu club no tiene ojeador</p>
          <p className="ct-empty__text">
            Sin ojeador no puedes pedir informes: no verás el potencial, el valor, el salario ni lo
            que piden por un jugador. Contrata uno del catálogo de este mes.
          </p>
        </div>
      </div>
    );
  }

  const usage = maxScouts > 0 ? Math.min(1, activeScouts / maxScouts) : 0;
  const free = Math.max(0, maxScouts - activeScouts);

  return (
    <section className="ct-card sc-profile" aria-labelledby="sc-profile-name">
      <div className="sc-profile__head">
        <ScoutPhoto name={scout.name} size={84} />
        <div className="min-w-0 flex-1">
          <p className="ct-eyebrow">Ojeador del primer equipo</p>
          <h2 id="sc-profile-name" className="sc-profile__name">
            {scout.name}
          </h2>
          <p className="sc-profile__meta">
            <CountryFlag country={scout.country} size="sm" />
            <span>{scout.country}</span>
            <ScoutStars rating={scout.rating} />
          </p>
        </div>
        <button
          type="button"
          className="ct-btn ct-btn--danger ct-btn--sm sc-profile__dismiss"
          onClick={onDismiss}
        >
          <UserRoundX className="h-3.5 w-3.5" aria-hidden="true" />
          Despedir
        </button>
      </div>

      <dl className="mk-terms sc-profile__terms">
        {standardScoutTerms(scout).map((term) => (
          <div key={term.label} title={term.hint}>
            <dt>{term.label}</dt>
            <dd>{term.value}</dd>
          </div>
        ))}
        <div>
          <dt>En el club desde</dt>
          <dd>{scout.hiredAt ? longDate(scout.hiredAt) : "—"}</dd>
        </div>
        <div>
          <dt>Coste de contratación</dt>
          <dd>{formatMoney(scout.cost)}</dd>
        </div>
      </dl>

      <div className="sc-profile__work">
        <div className="sc-profile__load">
          <div className="sc-profile__load-head">
            <span className="ct-label">Carga de trabajo</span>
            <b>
              {activeScouts} de {maxScouts} encargos
            </b>
          </div>
          <div
            className="mk-progress__bar"
            role="img"
            aria-label={`${activeScouts} de ${maxScouts} encargos en curso`}
          >
            <span style={{ width: `${Math.round(usage * 100)}%` }} />
          </div>
          <small>
            {free > 0
              ? `Puede aceptar ${plural(free, "encargo más", "encargos más")}.`
              : "No admite más encargos hasta que entregue alguno."}
          </small>
        </div>
        <div className="sc-profile__actions">
          <button type="button" className="ct-btn ct-btn--primary ct-btn--sm" onClick={onSearch}>
            <Search className="h-3.5 w-3.5" aria-hidden="true" />
            Buscar jugadores
          </button>
          <button type="button" className="ct-btn ct-btn--ghost ct-btn--sm" onClick={onAssignments}>
            <ClipboardList className="h-3.5 w-3.5" aria-hidden="true" />
            Ver encargos
            {readyReports > 0 && (
              <span className="mk-count" data-tone="action">
                {readyReports}
              </span>
            )}
          </button>
        </div>
      </div>
    </section>
  );
}
