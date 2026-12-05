import {
  CheckCircle2,
  FileClock,
  Handshake,
  Moon,
  Shirt,
  Sprout,
  Tag,
  TrendingUp,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { NOTICE_LABEL, type NoticeFilter } from "./academyUtils";

type Tone = "warn" | "neutral" | "muted";

/** Tablón de Cantera: lo que pide una decisión. Cada aviso filtra la lista; pulsarlo otra vez quita el filtro. */
export function AcademyNotices({
  counts,
  active,
  onToggle,
}: {
  counts: Record<NoticeFilter, number>;
  active: NoticeFilter | null;
  onToggle: (filter: NoticeFilter) => void;
}) {
  const n = (c: number, one: string, many: string, none: string) =>
    c ? `${c} ${c === 1 ? one : many}` : none;
  const items: { key: NoticeFilter; icon: LucideIcon; label: string; value: string; tone: Tone }[] =
    [
      {
        key: "ready",
        icon: TrendingUp,
        label: "Para subir",
        value: n(counts.ready, "listo", "listos", "Ninguno aún"),
        tone: counts.ready ? "neutral" : "muted",
      },
      {
        key: "highPot",
        icon: Sprout,
        label: "Potencial",
        value: n(counts.highPot, "con POT 78+", "con POT 78+", "Sin proyectos élite"),
        tone: counts.highPot ? "neutral" : "muted",
      },
      {
        key: "calledUp",
        icon: Shirt,
        label: "Convocados",
        value: n(counts.calledUp, "con el primer equipo", "con el primer equipo", "Ninguno"),
        tone: counts.calledUp ? "neutral" : "muted",
      },
      {
        key: "loaned",
        icon: Handshake,
        label: "Cesiones",
        value: n(counts.loaned, "cedido", "cedidos", "Ninguna"),
        tone: counts.loaned ? "neutral" : "muted",
      },
      {
        key: "listed",
        icon: Tag,
        label: "Mercado",
        value: n(counts.listed, "en venta", "en venta", "Nadie a la venta"),
        tone: counts.listed ? "neutral" : "muted",
      },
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
        key: "idle",
        icon: Moon,
        label: "Minutos",
        value: n(counts.idle, "sin jugar", "sin jugar", "Todos juegan"),
        tone: counts.idle ? "neutral" : "muted",
      },
    ];

  return (
    <nav
      className="ct-notices ct-reveal"
      style={{ ["--i" as string]: 1 }}
      aria-label="Avisos de la cantera"
    >
      <div className="ct-notices__row sq-notices cn-notices">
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
