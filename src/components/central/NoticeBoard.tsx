import { Link } from "@tanstack/react-router";
import { Ban, CheckCircle2, HeartPulse, Inbox, Repeat, ShieldAlert, Users, X } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

type Tone = "ok" | "warn" | "bad" | "info" | "muted";

type Notice = {
  key: string;
  icon: LucideIcon;
  label: string;
  value: string;
  tone: Tone;
  to: "/lineup" | "/injuries" | "/transfers" | "/mailbox";
};

export type MatchIncident = { key: string; kind: "injury" | "red"; text: ReactNode };

/**
 * Tablón del míster: una fila de comprobaciones rápidas antes del partido.
 * Cada aviso lleva a la sección donde se resuelve.
 */
export function NoticeBoard({
  lineupComplete,
  injuredStarters,
  suspended,
  marketWindow,
  unreadMail,
  incidents,
  incidentsTitle,
  onDismissIncidents,
}: {
  lineupComplete: boolean;
  injuredStarters: number;
  suspended: number;
  marketWindow: "summer" | "winter" | "closed";
  unreadMail: number;
  incidents: MatchIncident[];
  incidentsTitle?: string;
  onDismissIncidents: () => void;
}) {
  const notices: Notice[] = [
    {
      key: "lineup",
      icon: Users,
      label: "Alineación",
      value: lineupComplete ? "XI completo" : "Faltan titulares",
      tone: lineupComplete ? "ok" : "bad",
      to: "/lineup",
    },
    {
      key: "injuries",
      icon: HeartPulse,
      label: "Lesiones",
      value: injuredStarters > 0 ? `${injuredStarters} en el XI` : "XI sano",
      tone: injuredStarters > 0 ? "warn" : "ok",
      to: "/injuries",
    },
    {
      key: "suspensions",
      icon: Ban,
      label: "Sanciones",
      value: suspended > 0 ? `${suspended} sancionado${suspended === 1 ? "" : "s"}` : "Ninguna",
      tone: suspended > 0 ? "warn" : "ok",
      to: "/lineup",
    },
    {
      key: "market",
      icon: Repeat,
      label: "Mercado",
      value:
        marketWindow === "summer"
          ? "Abierto · verano"
          : marketWindow === "winter"
            ? "Abierto · invierno"
            : "Cerrado",
      tone: marketWindow === "closed" ? "muted" : "info",
      to: "/transfers",
    },
    {
      key: "mail",
      icon: Inbox,
      label: "Buzón",
      value: unreadMail > 0 ? `${unreadMail} sin leer` : "Al día",
      tone: unreadMail > 0 ? "info" : "muted",
      to: "/mailbox",
    },
  ];

  return (
    <div className="ct-notices ct-reveal" style={{ ["--i" as string]: 1 }}>
      <nav className="ct-notices__row" aria-label="Estado del equipo">
        {notices.map(({ key, icon: Icon, label, value, tone, to }) => {
          const content = (
            <>
              <span className="ct-notice__icon" aria-hidden="true">
                {tone === "ok" ? (
                  <CheckCircle2 className="h-4 w-4" />
                ) : (
                  <Icon className="h-4 w-4" />
                )}
              </span>
              <span className="min-w-0">
                <span className="ct-notice__label">{label}</span>
                <span className="ct-notice__value">{value}</span>
              </span>
            </>
          );
          return to === "/transfers" ? (
            <Link
              key={key}
              to="/transfers"
              search={{ q: "" }}
              className="ct-notice"
              data-tone={tone}
            >
              {content}
            </Link>
          ) : (
            <Link key={key} to={to} className="ct-notice" data-tone={tone}>
              {content}
            </Link>
          );
        })}
      </nav>

      {incidents.length > 0 && (
        <section className="ct-incidents" role="status" aria-live="polite">
          <ShieldAlert className="ct-incidents__icon h-5 w-5" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="ct-incidents__title">Incidencias del último partido</p>
            {incidentsTitle && <p className="ct-incidents__meta">{incidentsTitle}</p>}
            <ul className="ct-incidents__list">
              {incidents.map((incident) => (
                <li key={incident.key} data-kind={incident.kind}>
                  <span className="ct-incidents__dot" aria-hidden="true" />
                  <span>{incident.text}</span>
                </li>
              ))}
            </ul>
          </div>
          <button
            type="button"
            onClick={onDismissIncidents}
            className="ct-btn ct-btn--ghost ct-btn--sm"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" /> Marcar como leídas
          </button>
        </section>
      )}
    </div>
  );
}
