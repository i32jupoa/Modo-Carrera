import {
  ArrowDownToLine,
  ArrowUpFromLine,
  Handshake,
  Inbox,
  Newspaper,
  Radar,
  Search,
} from "lucide-react";
import type { MarketTab } from "./marketUtils";

type TabMeta = { value: MarketTab; label: string; icon: typeof Search };

const GROUPS: Array<{ label: string; tabs: TabMeta[] }> = [
  {
    label: "Buscar",
    tabs: [
      { value: "market", label: "Buscar jugadores", icon: Search },
      { value: "scouted", label: "Seguimiento", icon: Radar },
    ],
  },
  {
    label: "Operaciones",
    tabs: [
      { value: "deals", label: "Mis negociaciones", icon: Handshake },
      { value: "offers", label: "Ofertas recibidas", icon: Inbox },
    ],
  },
  {
    label: "Registro",
    tabs: [
      { value: "entries", label: "Entradas", icon: ArrowDownToLine },
      { value: "exits", label: "Salidas", icon: ArrowUpFromLine },
      { value: "feed", label: "Actualidad", icon: Newspaper },
    ],
  },
];

export type TabBadge = { count: number; tone?: "action" };

/** Selector de secciones agrupado: Buscar · Operaciones · Registro. */
export function MarketNav({
  tab,
  onTab,
  badges,
}: {
  tab: MarketTab;
  onTab: (tab: MarketTab) => void;
  badges: Partial<Record<MarketTab, TabBadge>>;
}) {
  return (
    <nav
      className="mk-nav ct-reveal"
      style={{ ["--i" as string]: 2 }}
      aria-label="Secciones del mercado"
    >
      {GROUPS.map((group) => (
        <div key={group.label} className="mk-nav__group">
          <span className="mk-nav__label" aria-hidden="true">
            {group.label}
          </span>
          <div className="mk-nav__tabs" role="tablist" aria-label={group.label}>
            {group.tabs.map(({ value, label, icon: Icon }) => {
              const badge = badges[value];
              const selected = tab === value;
              return (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  className="mk-tab"
                  onClick={() => onTab(value)}
                >
                  <Icon aria-hidden="true" />
                  {label}
                  {badge && badge.count > 0 && (
                    <span
                      className="mk-count"
                      data-tone={badge.tone}
                      aria-label={
                        badge.tone === "action" ? `${badge.count} nuevas` : `${badge.count}`
                      }
                    >
                      {badge.count > 99 ? "99+" : badge.count}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </nav>
  );
}
