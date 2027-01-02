/**
 * Piezas comunes de Historia y palmarés. Las filas, los paneles y las pestañas
 * son los de Competiciones (`CompetitionUi`); aquí va lo propio del archivo.
 */
import { useState, type ReactNode } from "react";
import { Globe, Shield, Trophy } from "lucide-react";
import { leagueDisplayName } from "@/data/teams";
import { CompetitionLogo } from "@/components/CompetitionLogo";
import { LeagueLogo } from "@/components/LeagueLogo";
import { PlayerFace } from "@/components/PlayerFace";
import { ClubCrest, clubName } from "@/components/competition/CompetitionUi";
import type { ArchiveTitle } from "@/lib/season/archiveTitles";
import { faceUrl } from "@/lib/playerFaces";

/** Escudo y nombre en una línea. */
export function ClubTag({
  id,
  size = 22,
  empty = "Sin club",
}: {
  id: string | null | undefined;
  size?: number;
  empty?: string;
}) {
  if (!id) return <span className="text-muted-foreground">{empty}</span>;
  return (
    <span className="hs-club">
      <ClubCrest id={id} size={size} />
      <span className="truncate">{clubName(id)}</span>
    </span>
  );
}

export function Face({ id, name, size = 40 }: { id?: string | null; name: string; size?: number }) {
  return <PlayerFace name={name} image={id ? faceUrl(id) : undefined} size={size} />;
}

/** Logo de la competición de un título. */
export function TitleLogo({
  title,
  className = "h-8 w-8",
}: {
  title: Pick<ArchiveTitle, "competition" | "country" | "leagueId" | "group">;
  className?: string;
}) {
  const Icon =
    title.group === "supercup" ? Shield : title.group === "international" ? Globe : Trophy;
  const fallback = <Icon aria-hidden="true" className="h-3/5 w-3/5 text-[var(--cp-gold)]" />;
  return (
    <span
      className={`hs-logo ${className}`}
      data-league={(!title.competition && title.leagueId) || undefined}
    >
      {title.competition ? (
        <CompetitionLogo
          competition={title.competition}
          country={title.country}
          className="hs-logo__img"
        />
      ) : title.leagueId ? (
        <LeagueLogo
          league={leagueDisplayName(title.leagueId)}
          className="hs-logo__img"
          fallback={fallback}
        />
      ) : (
        fallback
      )}
    </span>
  );
}

/** Fila de lista: imagen, texto en dos líneas y dato a la derecha. */
export function HistoryRow({
  lead,
  kicker,
  title,
  detail,
  value,
  valueNote,
  mine,
  tone,
}: {
  lead?: ReactNode;
  /** Texto pequeño encima del título. */
  kicker?: ReactNode;
  title: ReactNode;
  detail?: ReactNode;
  value?: ReactNode;
  valueNote?: ReactNode;
  mine?: boolean;
  tone?: "gold" | "win" | "loss";
}) {
  return (
    <li className="hs-row" data-mine={mine || undefined} data-tone={tone}>
      {lead && <span className="hs-row__lead">{lead}</span>}
      <span className="hs-row__main">
        {kicker && <span className="hs-row__kicker">{kicker}</span>}
        <span className="hs-row__title">{title}</span>
        {detail && <span className="hs-row__detail">{detail}</span>}
      </span>
      {value != null && (
        <span className="hs-row__value">
          {value}
          {valueNote && <small>{valueNote}</small>}
        </span>
      )}
    </li>
  );
}

/** Lista en una o varias columnas separadas por líneas. */
export function HistoryList({
  columns = 1,
  children,
}: {
  columns?: 1 | 2 | 3;
  children: ReactNode;
}) {
  return (
    <ul className="hs-list" data-columns={columns}>
      {children}
    </ul>
  );
}

export function HistoryNote({ children }: { children: ReactNode }) {
  return <p className="hs-note">{children}</p>;
}

/** Segundo nivel de pestañas, dentro de una sección. */
export function SubTabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div className="hs-sub" role="tablist" aria-label={label}>
      {tabs.map((tab) => (
        <button
          key={tab.value}
          type="button"
          role="tab"
          aria-selected={tab.value === value}
          onClick={() => onChange(tab.value)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

/** Enseña una lista larga por tandas. */
export function useMore<T>(items: T[], step = 20) {
  const [limit, setLimit] = useState(step);
  const rest = items.length - limit;
  return {
    visible: items.slice(0, limit),
    more:
      rest > 0 ? (
        <button type="button" className="hs-more" onClick={() => setLimit(limit + step * 2)}>
          Ver más <span>quedan {rest}</span>
        </button>
      ) : null,
  };
}

/** "12 jun 2027". */
export function longDate(iso?: string | null): string {
  if (!iso) return "";
  const date = new Date(iso.length === 10 ? `${iso}T12:00:00` : iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date
        .toLocaleDateString("es-ES", { day: "numeric", month: "short", year: "numeric" })
        .replace(/\./g, "");
}

export function plural(count: number, one: string, many: string) {
  return `${count} ${count === 1 ? one : many}`;
}

export function formatMillions(amount: number) {
  return `${(amount / 1_000_000).toLocaleString("es-ES", { maximumFractionDigits: 1 })} M€`;
}

export function formatTransferFee(fee: number, type: string) {
  if (type === "free" || fee <= 0) return "Libre";
  if (fee >= 1_000_000) return formatMillions(fee);
  if (fee >= 1_000) return `${Math.round(fee / 1_000)} mil €`;
  return `${Math.round(fee)} €`;
}

export function transferTypeLabel(type: string) {
  switch (type) {
    case "loan":
      return "Cesión";
    case "loan-option":
      return "Cesión con opción";
    case "loan-obligation":
      return "Cesión con obligación";
    case "free":
      return "Agente libre";
    default:
      return "Traspaso";
  }
}
