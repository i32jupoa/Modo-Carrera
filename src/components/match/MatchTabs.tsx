import { useRef } from "react";
import { ChartColumn, Swords, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import type { MatchTabId, MatchTabsProps } from "./matchCabinTypes";

export type { MatchTabId, MatchTabsProps } from "./matchCabinTypes";

/**
 * Pestañas Partido / Datos / Jugadores de la cabina (plan §2): controladas
 * por props, con patrón ARIA de tabs (tablist/tab/tabpanel, flechas,
 * Home/End y activación automática). El contenido lo pone la ruta: o como
 * children (se envuelve en el tabpanel) o en paneles propios con id
 * `match-panel-<tab>` y aria-labelledby `match-tab-<tab>`.
 */

const TABS: { id: MatchTabId; label: string; Icon: typeof Swords }[] = [
  { id: "partido", label: "Partido", Icon: Swords },
  { id: "datos", label: "Estadísticas", Icon: ChartColumn },
  { id: "jugadores", label: "Jugadores", Icon: Users },
];

export function MatchTabs({ activeTab, onTabChange, badges, className, children }: MatchTabsProps) {
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (event: React.KeyboardEvent, index: number) => {
    let next: number | null = null;
    if (event.key === "ArrowRight") next = (index + 1) % TABS.length;
    else if (event.key === "ArrowLeft") next = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = TABS.length - 1;
    if (next === null) return;
    event.preventDefault();
    onTabChange(TABS[next].id);
    tabRefs.current[next]?.focus();
  };

  return (
    <div className={cn("w-full min-w-0", className)}>
      <div
        role="tablist"
        aria-label="Vistas del partido"
        className="flex min-w-0 gap-1 rounded-xl border border-border/70 bg-card/80 p-1 backdrop-blur"
      >
        {TABS.map(({ id, label, Icon }, index) => {
          const active = activeTab === id;
          const badge = badges?.[id];
          return (
            <button
              key={id}
              ref={(el) => {
                tabRefs.current[index] = el;
              }}
              type="button"
              role="tab"
              id={`match-tab-${id}`}
              aria-selected={active}
              aria-controls={`match-panel-${id}`}
              tabIndex={active ? 0 : -1}
              onClick={() => onTabChange(id)}
              onKeyDown={(event) => onKeyDown(event, index)}
              className={cn(
                "inline-flex min-h-11 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-lg px-2 text-sm font-extrabold transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60",
                active
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span className="min-w-0 truncate">{label}</span>
              {badge !== undefined && badge !== "" ? (
                <span
                  className={cn(
                    "shrink-0 rounded-full px-1.5 py-px text-[0.65rem] font-black tabular-nums",
                    active
                      ? "bg-primary-foreground/20 text-primary-foreground"
                      : "bg-muted/70 text-muted-foreground",
                  )}
                >
                  {badge}
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      {children !== undefined ? (
        <div
          role="tabpanel"
          id={`match-panel-${activeTab}`}
          aria-labelledby={`match-tab-${activeTab}`}
          className="min-w-0 pt-3"
        >
          {children}
        </div>
      ) : null}
    </div>
  );
}
