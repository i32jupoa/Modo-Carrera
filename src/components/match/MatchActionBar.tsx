import {
  ArrowLeftRight,
  BarChart3,
  Gauge,
  Megaphone,
  MousePointerClick,
  Shield,
  Swords,
} from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Barra de acciones del partido: botones grandes con verbos claros,
 * siempre en el mismo orden y en el mismo sitio, para no cazar controles
 * por la pantalla. Presentacional puro: cada acción sale por callback.
 *
 * Orden fijo: Atacar, Defender, Cambios, Estadísticas, Velocidad,
 * Interactivo sí/no.
 */

export interface MatchActionBarProps {
  onAttack: () => void;
  onDefend: () => void;
  onSubstitutions: () => void;
  onStats: () => void;
  onSpeed: () => void;
  /** Ritmo actual en palabras, p. ej. "Normal", "Rápido", "Momentos clave". */
  speedLabel: string;
  interactiveEnabled: boolean;
  onToggleInteractive: () => void;
  /** Orden activa en una frase, p. ej. "Atacando hasta el 72': generas más, pero te pillan a la contra". */
  activeOrderLabel?: string | null;
  disabled?: boolean;
}

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60";

const buttonBase =
  "inline-flex min-h-12 min-w-0 items-center justify-center gap-2 rounded-xl px-3 text-sm font-black leading-tight transition disabled:pointer-events-none disabled:opacity-40";

export function MatchActionBar({
  onAttack,
  onDefend,
  onSubstitutions,
  onStats,
  onSpeed,
  speedLabel,
  interactiveEnabled,
  onToggleInteractive,
  activeOrderLabel,
  disabled = false,
}: MatchActionBarProps) {
  return (
    <section
      aria-label="Acciones del partido"
      className="w-full min-w-0 space-y-2.5 rounded-2xl border border-border/70 bg-card/85 p-3 shadow-lg backdrop-blur sm:p-4"
    >
      {activeOrderLabel ? (
        <p
          aria-live="polite"
          className="flex min-w-0 items-start gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3 py-2 text-sm font-bold leading-snug text-foreground"
        >
          <Megaphone aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
          <span className="min-w-0 break-words">{activeOrderLabel}</span>
        </p>
      ) : null}

      <div className="grid min-w-0 grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        <button
          type="button"
          disabled={disabled}
          onClick={onAttack}
          className={cn(
            buttonBase,
            "bg-primary text-primary-foreground hover:brightness-110",
            focusRing,
          )}
        >
          <Swords aria-hidden="true" className="h-5 w-5 shrink-0" />
          <span className="min-w-0 truncate">Atacar</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onDefend}
          className={cn(
            buttonBase,
            "border border-border bg-background/40 text-foreground hover:border-accent",
            focusRing,
          )}
        >
          <Shield aria-hidden="true" className="h-5 w-5 shrink-0" />
          <span className="min-w-0 truncate">Defender</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onSubstitutions}
          className={cn(
            buttonBase,
            "border border-border bg-background/40 text-foreground hover:border-accent",
            focusRing,
          )}
        >
          <ArrowLeftRight aria-hidden="true" className="h-5 w-5 shrink-0" />
          <span className="min-w-0 truncate">Cambios</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onStats}
          className={cn(
            buttonBase,
            "border border-border bg-background/40 text-foreground hover:border-accent",
            focusRing,
          )}
        >
          <BarChart3 aria-hidden="true" className="h-5 w-5 shrink-0" />
          <span className="min-w-0 truncate">Estadísticas</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onSpeed}
          aria-label={`Velocidad: ${speedLabel}. Pulsar para cambiar el ritmo`}
          className={cn(
            buttonBase,
            "border border-border bg-background/40 text-foreground hover:border-accent",
            focusRing,
          )}
        >
          <Gauge aria-hidden="true" className="h-5 w-5 shrink-0" />
          <span className="min-w-0 truncate">Velocidad: {speedLabel}</span>
        </button>

        <button
          type="button"
          disabled={disabled}
          onClick={onToggleInteractive}
          aria-pressed={interactiveEnabled}
          aria-label={`Interactivo: ${interactiveEnabled ? "sí" : "no"}. Pulsar para ${
            interactiveEnabled ? "desactivar" : "activar"
          } los momentos interactivos`}
          className={cn(
            buttonBase,
            interactiveEnabled
              ? "border border-primary/50 bg-primary/15 text-primary hover:bg-primary/20"
              : "border border-border bg-background/40 text-muted-foreground hover:border-accent hover:text-foreground",
            focusRing,
          )}
        >
          <MousePointerClick aria-hidden="true" className="h-5 w-5 shrink-0" />
          <span className="min-w-0 truncate">Interactivo: {interactiveEnabled ? "sí" : "no"}</span>
        </button>
      </div>
    </section>
  );
}
