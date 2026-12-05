import { Ban, CheckCircle2, FileClock, Frown, HeartPulse, Sprout, Tag } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { NOTICE_LABEL, type NoticeFilter } from "./squadUtils";

/** Solo los contratos que acaban llevan color; el resto, neutro. */
type Tone = "warn" | "neutral" | "muted";

/**
 * Tablón de Plantilla: lo que pide atención en el vestuario. Cada aviso filtra
 * la lista de abajo; pulsarlo otra vez quita el filtro.
 */
export function SquadNotices({
  counts,
  active,
  onToggle,
}: {
  counts: Record<NoticeFilter, number>;
  active: NoticeFilter | null;
  onToggle: (filter: NoticeFilter) => void;
}) {
  const items: { key: NoticeFilter; icon: LucideIcon; label: string; value: string; tone: Tone }[] =
    [
      {
        key: "expiring",
        icon: FileClock,
        label: "Contratos",
        value: counts.expiring
          ? `${counts.expiring} acaba${counts.expiring === 1 ? "" : "n"}`
          : "Todos atados",
        tone: counts.expiring ? "warn" : "muted",
      },
      {
        key: "injured",
        icon: HeartPulse,
        label: "Lesiones",
        value: counts.injured ? `${counts.injured} de baja` : "Ninguna",
        tone: counts.injured ? "neutral" : "muted",
      },
      {
        key: "suspended",
        icon: Ban,
        label: "Sanciones",
        value: counts.suspended
          ? `${counts.suspended} sancionado${counts.suspended === 1 ? "" : "s"}`
          : "Ninguno",
        tone: counts.suspended ? "neutral" : "muted",
      },
      {
        key: "unhappy",
        icon: Frown,
        label: "Ánimo",
        value: counts.unhappy
          ? `${counts.unhappy} descontento${counts.unhappy === 1 ? "" : "s"}`
          : "Tranquilo",
        tone: counts.unhappy ? "neutral" : "muted",
      },
      {
        key: "market",
        icon: Tag,
        label: "Mercado",
        value: counts.market ? `${counts.market} en venta o cesión` : "Nadie a la venta",
        tone: counts.market ? "neutral" : "muted",
      },
      {
        key: "idle",
        icon: Sprout,
        label: "Promesas",
        value: counts.idle ? `${counts.idle} sin jugar` : "Con minutos",
        tone: counts.idle ? "neutral" : "muted",
      },
    ];

  return (
    <nav
      className="ct-notices ct-reveal"
      style={{ ["--i" as string]: 1 }}
      aria-label="Avisos de la plantilla"
    >
      <div className="ct-notices__row sq-notices">
        {items.map(({ key, icon: Icon, label, value, tone }) => {
          const pressed = active === key;
          const empty = counts[key] === 0;
          return (
            <button
              key={key}
              type="button"
              className="ct-notice sq-notice"
              data-tone={tone}
              data-active={pressed || undefined}
              aria-pressed={pressed}
              disabled={empty && !pressed}
              title={
                empty
                  ? undefined
                  : pressed
                    ? "Quitar filtro"
                    : `Ver solo: ${NOTICE_LABEL[key].toLowerCase()}`
              }
              onClick={() => onToggle(key)}
            >
              <span className="ct-notice__icon" aria-hidden="true">
                {empty ? <CheckCircle2 className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
              </span>
              <span className="min-w-0">
                <span className="ct-notice__label">{label}</span>
                <span className="ct-notice__value">{value}</span>
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
