import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

/**
 * Tarjeta común de Central: misma esquina, borde, cristal y cabecera
 * (icono + título + acción opcional) en todos los bloques de la página.
 */
export function CentralCard({
  icon: Icon,
  title,
  subtitle,
  action,
  className = "",
  bodyClassName = "",
  children,
  style,
  labelledBy,
}: {
  icon?: LucideIcon;
  title?: ReactNode;
  subtitle?: ReactNode;
  action?: ReactNode;
  className?: string;
  bodyClassName?: string;
  children: ReactNode;
  style?: React.CSSProperties;
  labelledBy?: string;
}) {
  return (
    <section className={`ct-card ${className}`} style={style} aria-labelledby={labelledBy}>
      {(title || action) && (
        <header className="ct-card__head">
          <div className="ct-card__title-wrap">
            {Icon && (
              <span className="ct-card__icon" aria-hidden="true">
                <Icon className="h-4 w-4" />
              </span>
            )}
            <div className="min-w-0">
              {title && (
                <h2 id={labelledBy} className="ct-card__title">
                  {title}
                </h2>
              )}
              {subtitle && <p className="ct-card__subtitle">{subtitle}</p>}
            </div>
          </div>
          {action && <div className="ct-card__action">{action}</div>}
        </header>
      )}
      <div className={`ct-card__body ${bodyClassName}`}>{children}</div>
    </section>
  );
}

/** Pastilla V/E/D con el color de cada resultado. */
export function OutcomePill({
  outcome,
  size = "md",
}: {
  outcome: "V" | "E" | "D";
  size?: "sm" | "md";
}) {
  const label = outcome === "V" ? "Victoria" : outcome === "D" ? "Derrota" : "Empate";
  return (
    <span
      className="ct-outcome"
      data-outcome={outcome}
      data-size={size}
      title={label}
      aria-label={label}
    >
      {outcome}
    </span>
  );
}

/** Cinco últimos resultados; los huecos sin partido se ven vacíos. */
export function FormGuide({
  results,
  size = "md",
  slots = 5,
}: {
  results: ("V" | "E" | "D")[];
  size?: "sm" | "md";
  slots?: number;
}) {
  const padded: ("V" | "E" | "D" | null)[] = [...results.slice(-slots)];
  while (padded.length < slots) padded.unshift(null);
  return (
    <span
      className="ct-form"
      aria-label={results.length ? `Forma: ${results.join(" ")}` : "Sin partidos todavía"}
    >
      {padded.map((outcome, index) =>
        outcome ? (
          <OutcomePill key={index} outcome={outcome} size={size} />
        ) : (
          <span
            key={index}
            className="ct-outcome"
            data-outcome="none"
            data-size={size}
            aria-hidden="true"
          />
        ),
      )}
    </span>
  );
}
