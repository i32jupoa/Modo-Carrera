import { FileStack, FileText, GraduationCap, ListChecks, Target, UserRound } from "lucide-react";
import type { ScoutTab } from "./scoutingUtils";

type TabMeta = { value: ScoutTab; label: string; icon: typeof Target };

const GROUPS: Array<{ label: string; tabs: TabMeta[] }> = [
  {
    label: "Primer equipo",
    tabs: [
      { value: "scout", label: "Mi ojeador", icon: UserRound },
      { value: "search", label: "Nueva búsqueda", icon: Target },
      { value: "results", label: "Resultados", icon: ListChecks },
      { value: "assignments", label: "Informes", icon: FileStack },
    ],
  },
  {
    label: "Cantera",
    tabs: [
      { value: "youth-network", label: "Ojeadores de cantera", icon: GraduationCap },
      { value: "youth-reports", label: "Informes de cantera", icon: FileText },
    ],
  },
];

export type ScoutTabBadge = { count: number; tone?: "action" };

/** Selector de secciones, con el mismo aspecto que el del Mercado. */
export function ScoutingNav({
  tab,
  onTab,
  badges,
}: {
  tab: ScoutTab;
  onTab: (tab: ScoutTab) => void;
  badges: Partial<Record<ScoutTab, ScoutTabBadge>>;
}) {
  return (
    <nav
      className="mk-nav ct-reveal"
      style={{ ["--i" as string]: 1 }}
      aria-label="Secciones de ojeadores"
    >
      {GROUPS.map((group) => (
        <div key={group.label} className="mk-nav__group">
          <span className="mk-nav__label" aria-hidden="true">
            {group.label}
          </span>
          <div className="mk-nav__tabs" role="tablist" aria-label={group.label}>
            {group.tabs.map(({ value, label, icon: Icon }) => {
              const badge = badges[value];
              return (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={tab === value}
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
                        badge.tone === "action" ? `${badge.count} por revisar` : `${badge.count}`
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
