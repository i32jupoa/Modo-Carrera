import { useRef } from "react";
import {
  ArrowLeftRight,
  BatteryLow,
  ClipboardList,
  Coffee,
  FastForward,
  Flag,
  HeartPulse,
  Info,
  Pause,
  Play,
  Shield,
  SlidersHorizontal,
  Square,
  TriangleAlert,
  Zap,
  Gauge,
} from "lucide-react";
import { PlayerFace } from "@/components/PlayerFace";
import { cn } from "@/lib/utils";
import type {
  MatchBenchAlert,
  MatchBenchAlertKind,
  MatchBenchPanelProps,
  MatchPlaybackSpeed,
} from "./matchCabinTypes";

export type {
  MatchBenchAlert,
  MatchBenchAlertKind,
  MatchBenchPanelProps,
  MatchPlaybackSpeed,
} from "./matchCabinTypes";

/**
 * Banquillo en directo (plan §2 capa 3 y §3.3/§3.4): lectura táctica en una
 * frase, alertas accionables y todos los controles juntos — cambios,
 * táctica, ritmo, pausa y saltos — sin cazar botones por la página.
 * Presentacional: cada acción sale por callback a la ruta de partido.
 */

const ALERT_ICON: Record<MatchBenchAlertKind, typeof Info> = {
  cansancio: BatteryLow,
  tarjeta: Square,
  riesgo: TriangleAlert,
  lesion: HeartPulse,
  info: Info,
};

const SEVERITY_CLASS: Record<NonNullable<MatchBenchAlert["severity"]>, string> = {
  info: "border-border/70 bg-background/35",
  warning: "border-amber-400/30 bg-amber-400/[0.07]",
  danger: "border-rose-400/40 bg-rose-500/[0.08]",
};

const SEVERITY_ICON_CLASS: Record<NonNullable<MatchBenchAlert["severity"]>, string> = {
  info: "text-muted-foreground",
  warning: "text-amber-300",
  danger: "text-rose-300",
};

const SPEEDS: { id: MatchPlaybackSpeed; label: string; Icon: typeof Gauge }[] = [
  { id: "normal", label: "Normal", Icon: Gauge },
  { id: "rapido", label: "Rápido", Icon: FastForward },
  { id: "momentos-clave", label: "Momentos clave", Icon: Zap },
];

const focusRing = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/60";

function AlertRow({ alert }: { alert: MatchBenchAlert }) {
  const severity = alert.severity ?? (alert.kind === "info" ? "info" : "warning");
  const Icon = ALERT_ICON[alert.kind];
  return (
    <li
      className={cn(
        "flex min-w-0 items-center gap-2.5 rounded-xl border px-2.5 py-2",
        SEVERITY_CLASS[severity],
      )}
    >
      {alert.playerName ? (
        <span className="shrink-0">
          <PlayerFace name={alert.playerName} image={alert.playerImage} size={34} />
        </span>
      ) : null}
      <div className="min-w-0 flex-1">
        <p className="flex min-w-0 items-center gap-1.5 text-sm font-bold leading-snug text-foreground">
          <Icon
            aria-hidden="true"
            className={cn(
              "h-4 w-4 shrink-0",
              alert.kind === "tarjeta"
                ? "fill-amber-400 text-amber-400"
                : SEVERITY_ICON_CLASS[severity],
            )}
          />
          <span className="min-w-0 break-words">{alert.title}</span>
        </p>
        {alert.detail ? (
          <p className="mt-0.5 min-w-0 break-words text-xs leading-snug text-muted-foreground">
            {alert.detail}
          </p>
        ) : null}
      </div>
    </li>
  );
}

export function MatchBenchPanel({
  reading,
  alerts = [],
  speed,
  onSpeedChange,
  paused,
  onTogglePause,
  onOpenSubstitutions,
  onOpenTactics,
  onSkipToHalftime,
  onSkipToEnd,
  canSkipToHalftime = true,
  substitutionsLabel = "Cambios",
  tacticsLabel = "Táctica",
  disabled = false,
  className,
}: MatchBenchPanelProps) {
  const speedRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const onSpeedKeyDown = (event: React.KeyboardEvent, index: number) => {
    let next: number | null = null;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") next = (index + 1) % SPEEDS.length;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp")
      next = (index - 1 + SPEEDS.length) % SPEEDS.length;
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = SPEEDS.length - 1;
    if (next === null) return;
    event.preventDefault();
    onSpeedChange(SPEEDS[next].id);
    speedRefs.current[next]?.focus();
  };

  return (
    <section
      aria-label="Banquillo"
      className={cn(
        "w-full min-w-0 space-y-3 rounded-2xl border border-border/70 bg-card/80 p-3 shadow-lg backdrop-blur sm:p-4",
        className,
      )}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-primary/30 bg-primary/10 text-primary">
          <ClipboardList aria-hidden="true" className="h-5 w-5" />
        </span>
        <div className="min-w-0">
          <h2 className="text-sm font-black uppercase tracking-wider text-foreground">Banquillo</h2>
          <p className="mt-0.5 min-w-0 break-words text-sm leading-snug text-muted-foreground">
            {reading}
          </p>
        </div>
      </div>

      {alerts.length > 0 ? (
        <ul aria-label="Alertas del banquillo" className="space-y-2">
          {alerts.map((alert) => (
            <AlertRow key={alert.id} alert={alert} />
          ))}
        </ul>
      ) : (
        <p className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
          <Shield aria-hidden="true" className="h-4 w-4 shrink-0 text-emerald-300" />
          Sin alertas: el once aguanta bien.
        </p>
      )}

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={onOpenSubstitutions}
          className={cn(
            "inline-flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-xl bg-primary px-3 text-sm font-black text-primary-foreground transition hover:brightness-110 disabled:pointer-events-none disabled:opacity-40",
            focusRing,
          )}
        >
          <ArrowLeftRight aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span className="min-w-0 truncate">{substitutionsLabel}</span>
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onOpenTactics}
          className={cn(
            "inline-flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-xl border border-border bg-background/40 px-3 text-sm font-extrabold text-foreground transition hover:border-accent disabled:pointer-events-none disabled:opacity-40",
            focusRing,
          )}
        >
          <SlidersHorizontal aria-hidden="true" className="h-4 w-4 shrink-0" />
          <span className="min-w-0 truncate">{tacticsLabel}</span>
        </button>
      </div>

      <div
        role="radiogroup"
        aria-label="Ritmo de partido"
        className="grid grid-cols-3 gap-1 rounded-xl border border-border/70 bg-background/40 p-1"
      >
        {SPEEDS.map(({ id, label, Icon }, index) => {
          const active = speed === id;
          return (
            <button
              key={id}
              ref={(el) => {
                speedRefs.current[index] = el;
              }}
              type="button"
              role="radio"
              aria-checked={active}
              tabIndex={active ? 0 : -1}
              disabled={disabled}
              onClick={() => onSpeedChange(id)}
              onKeyDown={(event) => onSpeedKeyDown(event, index)}
              className={cn(
                "inline-flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg px-1.5 text-center text-xs font-extrabold leading-tight transition disabled:pointer-events-none disabled:opacity-40 sm:text-sm",
                active
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
                focusRing,
              )}
            >
              <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
              <span className="min-w-0">{label}</span>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          aria-pressed={paused}
          disabled={disabled}
          onClick={onTogglePause}
          className={cn(
            "inline-flex min-h-11 min-w-28 flex-1 items-center justify-center gap-2 rounded-xl border px-3 text-sm font-extrabold transition disabled:pointer-events-none disabled:opacity-40",
            paused
              ? "border-primary/40 bg-primary/15 text-primary"
              : "border-border bg-background/40 text-foreground hover:border-accent",
            focusRing,
          )}
        >
          {paused ? (
            <Play aria-hidden="true" className="h-4 w-4 shrink-0" />
          ) : (
            <Pause aria-hidden="true" className="h-4 w-4 shrink-0" />
          )}
          {paused ? "Reanudar" : "Pausar"}
        </button>
        {onSkipToHalftime ? (
          <button
            type="button"
            disabled={disabled || !canSkipToHalftime}
            onClick={onSkipToHalftime}
            className={cn(
              "inline-flex min-h-11 min-w-28 flex-1 items-center justify-center gap-2 rounded-xl border border-border bg-background/40 px-3 text-sm font-extrabold text-foreground transition hover:border-accent disabled:pointer-events-none disabled:opacity-40",
              focusRing,
            )}
          >
            <Coffee aria-hidden="true" className="h-4 w-4 shrink-0" />
            Al descanso
          </button>
        ) : null}
        {onSkipToEnd ? (
          <button
            type="button"
            disabled={disabled}
            onClick={onSkipToEnd}
            className={cn(
              "inline-flex min-h-11 min-w-28 flex-1 items-center justify-center gap-2 rounded-xl border border-border bg-background/40 px-3 text-sm font-extrabold text-foreground transition hover:border-accent disabled:pointer-events-none disabled:opacity-40",
              focusRing,
            )}
          >
            <Flag aria-hidden="true" className="h-4 w-4 shrink-0" />
            Al final
          </button>
        ) : null}
      </div>
    </section>
  );
}
