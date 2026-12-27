import { Flame, Megaphone, Shield, Timer, TrendingUp, Zap } from "lucide-react";
import { TeamLogo } from "@/components/TeamLogo";
import { cn } from "@/lib/utils";
import type { MatchCommandCenterProps, MatchDangerState } from "./matchCabinTypes";

export type {
  MatchActiveOrder,
  MatchCabinTeam,
  MatchCommandCenterProps,
  MatchDanger,
  MatchDangerState,
} from "./matchCabinTypes";

/**
 * Marcador protagonista de la cabina (plan §2 capa 1 y §4): fijo arriba,
 * compacto, con competición, escudos contenidos, resultado, reloj, fase,
 * barra de peligro/momentum y orden activa. Presentacional: todo llega por
 * props y no pinta logo de competición (solo su color como acento).
 */

const DANGER_META: Record<
  MatchDangerState,
  { label: string; bar: string; text: string; chip: string; Icon: typeof Shield }
> = {
  control: {
    label: "Control",
    bar: "bg-emerald-400",
    text: "text-emerald-300",
    chip: "border-emerald-400/30 bg-emerald-400/10",
    Icon: Shield,
  },
  creciendo: {
    label: "Creciendo",
    bar: "bg-lime-400",
    text: "text-lime-300",
    chip: "border-lime-400/30 bg-lime-400/10",
    Icon: TrendingUp,
  },
  peligro: {
    label: "Peligro",
    bar: "bg-amber-400",
    text: "text-amber-300",
    chip: "border-amber-400/30 bg-amber-400/10",
    Icon: Flame,
  },
  asedio: {
    label: "Asedio",
    bar: "bg-rose-500",
    text: "text-rose-300",
    chip: "border-rose-400/40 bg-rose-500/10",
    Icon: Flame,
  },
  roto: {
    label: "Partido roto",
    bar: "bg-violet-400",
    text: "text-violet-300",
    chip: "border-violet-400/30 bg-violet-400/10",
    Icon: Zap,
  },
  aguantando: {
    label: "Aguantando",
    bar: "bg-sky-400",
    text: "text-sky-300",
    chip: "border-sky-400/30 bg-sky-400/10",
    Icon: Shield,
  },
};

function TeamSide({
  team,
  align,
}: {
  team: MatchCommandCenterProps["home"];
  align: "home" | "away";
}) {
  const logo = (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden sm:h-12 sm:w-12">
      <TeamLogo teamName={team.name} leagueName={team.leagueName ?? ""} size={44} />
    </span>
  );
  const name = (
    <span
      className={cn(
        "min-w-0 truncate text-sm font-extrabold leading-tight text-foreground sm:text-base",
        align === "away" && "text-right",
      )}
      title={team.name}
    >
      {team.name}
    </span>
  );
  return (
    <div
      className={cn(
        "flex min-w-0 flex-1 items-center gap-2 sm:gap-3",
        align === "away" && "justify-end",
      )}
    >
      {align === "home" ? (
        <>
          {logo}
          {name}
        </>
      ) : (
        <>
          {name}
          {logo}
        </>
      )}
    </div>
  );
}

export function MatchCommandCenter({
  competitionLabel,
  phaseLabel,
  clockLabel,
  home,
  away,
  danger,
  activeOrder,
  accentColor,
  isLive = true,
  className,
}: MatchCommandCenterProps) {
  const meta = DANGER_META[danger.state];
  const stateLabel = danger.label ?? meta.label;
  const momentum = Math.max(-100, Math.min(100, danger.momentum));
  const fillWidth = `${Math.abs(momentum) / 2}%`;
  const DangerIcon = meta.Icon;

  return (
    <section
      aria-label={`Marcador: ${home.name} ${home.score}, ${away.name} ${away.score}. ${phaseLabel}, ${clockLabel}`}
      className={cn(
        "sticky top-0 z-30 w-full min-w-0 overflow-hidden rounded-2xl border border-border/70 bg-card/85 shadow-lg backdrop-blur",
        className,
      )}
    >
      <div
        aria-hidden="true"
        className="h-1 w-full"
        style={{ backgroundColor: accentColor ?? "var(--comp-accent, var(--primary))" }}
      />
      <div className="space-y-2 px-3 py-2.5 sm:px-4 sm:py-3">
        <div className="flex min-w-0 items-center justify-between gap-2">
          <p className="min-w-0 truncate text-[0.68rem] font-black uppercase tracking-[0.14em] text-muted-foreground">
            {competitionLabel}
          </p>
          <span className="shrink-0 rounded-full border border-border/70 bg-background/40 px-2 py-0.5 text-[0.68rem] font-bold uppercase tracking-wider text-muted-foreground">
            {phaseLabel}
          </span>
        </div>

        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          <TeamSide team={home} align="home" />
          <div className="flex shrink-0 flex-col items-center gap-1">
            <p
              aria-live="polite"
              className="whitespace-nowrap text-3xl font-black tabular-nums leading-none text-foreground sm:text-4xl"
            >
              {home.score}
              <span aria-hidden="true" className="mx-1 text-muted-foreground sm:mx-1.5">
                –
              </span>
              {away.score}
            </p>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-background/40 px-2 py-0.5 text-xs font-extrabold tabular-nums text-foreground">
              {isLive ? (
                <span
                  aria-hidden="true"
                  className="h-1.5 w-1.5 rounded-full bg-rose-500 motion-safe:animate-pulse"
                />
              ) : (
                <Timer aria-hidden="true" className="h-3.5 w-3.5 text-muted-foreground" />
              )}
              {clockLabel}
            </span>
          </div>
          <TeamSide team={away} align="away" />
        </div>

        <div className="space-y-1">
          <div className="flex min-w-0 items-center justify-between gap-2 text-[0.65rem] font-bold uppercase tracking-wider text-muted-foreground">
            <span className="min-w-0 flex-1 truncate">{home.shortName ?? home.name}</span>
            <span
              className={cn(
                "inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[0.68rem] font-black normal-case tracking-normal",
                meta.chip,
                meta.text,
              )}
            >
              <DangerIcon aria-hidden="true" className="h-3.5 w-3.5" />
              {stateLabel}
            </span>
            <span className="min-w-0 flex-1 truncate text-right">
              {away.shortName ?? away.name}
            </span>
          </div>
          <div
            role="meter"
            aria-label="Peligro y momentum"
            aria-valuemin={-100}
            aria-valuemax={100}
            aria-valuenow={Math.round(momentum)}
            aria-valuetext={`${stateLabel}${danger.detail ? `: ${danger.detail}` : ""}`}
            className="relative h-2.5 w-full overflow-hidden rounded-full bg-muted/50"
          >
            <div
              aria-hidden="true"
              data-momentum-fill={momentum >= 0 ? "home" : "away"}
              className={cn(
                "absolute top-0 h-full rounded-full transition-[width] duration-500",
                meta.bar,
              )}
              style={
                momentum >= 0
                  ? { left: "50%", width: fillWidth }
                  : { right: "50%", width: fillWidth }
              }
            />
            <div
              aria-hidden="true"
              className="absolute left-1/2 top-0 h-full w-px -translate-x-1/2 bg-foreground/40"
            />
          </div>
          {danger.detail ? (
            <p className="min-w-0 text-xs leading-snug text-muted-foreground">{danger.detail}</p>
          ) : null}
        </div>

        {activeOrder ? (
          <p className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 rounded-xl border border-primary/30 bg-primary/10 px-2.5 py-1.5 text-xs leading-snug">
            <span className="inline-flex shrink-0 items-center gap-1.5 font-black text-primary">
              <Megaphone aria-hidden="true" className="h-4 w-4" />
              Orden activa: {activeOrder.label}
            </span>
            {activeOrder.untilLabel ? (
              <span className="shrink-0 font-bold text-foreground">{activeOrder.untilLabel}</span>
            ) : null}
            {activeOrder.detail ? (
              <span className="min-w-0 text-muted-foreground">{activeOrder.detail}</span>
            ) : null}
          </p>
        ) : null}
      </div>
    </section>
  );
}
