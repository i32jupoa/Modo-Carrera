import { useEffect, useRef, useState } from "react";
import { ArrowDown, ArrowUp, Minus } from "lucide-react";
import { TeamLogo } from "@/components/TeamLogo";
import type { Team } from "@/data/teams";
import type { Standing } from "@/lib/season";
import { FormGuide } from "./CentralCard";
import { leagueNameOf, type Outcome } from "./centralUtils";

function prefersReducedMotion() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

/** Número que sube hasta su valor la primera vez que se ve (y al cambiar). */
export function CountUp({ value }: { value: number }) {
  const [shown, setShown] = useState(() => (prefersReducedMotion() ? value : 0));
  const fromRef = useRef(shown);
  useEffect(() => {
    if (prefersReducedMotion()) {
      setShown(value);
      fromRef.current = value;
      return;
    }
    const from = fromRef.current;
    if (from === value) return;
    const start = performance.now();
    const duration = 650;
    let frame = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = Math.round(from + (value - from) * eased);
      setShown(next);
      // Siempre lo que se ve: si el efecto se corta, la siguiente subida parte de ahí.
      fromRef.current = next;
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value]);
  return <>{shown}</>;
}

function TrendChart({ history }: { history: { matchday: number; pos: number }[] }) {
  const w = 132;
  const h = 44;
  const pad = 5;
  const positions = history.map((p) => p.pos);
  const max = Math.max(...positions);
  const min = Math.min(...positions);
  const range = Math.max(1, max - min);
  const pts = history.map(
    (p, i) =>
      [
        pad + (i * (w - pad * 2)) / (history.length - 1),
        pad + ((p.pos - min) / range) * (h - pad * 2),
      ] as const,
  );
  const line = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  const area = `${line} L${pts[pts.length - 1][0].toFixed(1)},${h} L${pts[0][0].toFixed(1)},${h} Z`;
  const last = pts[pts.length - 1];
  return (
    <figure
      className="ct-trend"
      aria-label={`Evolución de la posición en las últimas ${history.length} jornadas`}
    >
      <figcaption>Evolución</figcaption>
      <svg width={w} height={h} viewBox={`0 0 ${w} ${h}`} aria-hidden="true">
        <defs>
          <linearGradient id="ct-trend-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--ct-accent)" stopOpacity="0.35" />
            <stop offset="100%" stopColor="var(--ct-accent)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#ct-trend-fill)" />
        <path
          d={line}
          fill="none"
          stroke="var(--ct-accent)"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        <circle cx={last[0]} cy={last[1]} r="3.2" fill="var(--ct-accent)" />
      </svg>
    </figure>
  );
}

export function ClubHeader({
  team,
  season,
  stageLabel,
  stageDone,
  row,
  position,
  trendDelta,
  history,
  form,
}: {
  team: Team;
  season: string;
  stageLabel: string;
  stageDone: boolean;
  row: Standing | undefined;
  position: number;
  trendDelta: number;
  history: { matchday: number; pos: number }[];
  form: Outcome[];
}) {
  const played = row?.played ?? 0;
  const hasPlayed = played > 0;
  const stats: { label: string; value: number; tone?: string }[] = [
    { label: "Partidos", value: played },
    { label: "Victorias", value: row?.won ?? 0, tone: "win" },
    { label: "Empates", value: row?.drawn ?? 0 },
    { label: "Derrotas", value: row?.lost ?? 0, tone: "loss" },
    { label: "Goles", value: row?.gf ?? 0 },
    { label: "Puntos", value: row?.points ?? 0, tone: "points" },
  ];
  const gd = row?.gd ?? 0;

  return (
    <header className="ct-club ct-reveal" style={{ ["--i" as string]: 0 }}>
      <div className="ct-club__identity">
        <div className="ct-club__crest">
          <TeamLogo teamName={team.name} leagueName={leagueNameOf(team.league)} size={60} />
        </div>
        <div className="min-w-0">
          <p className="ct-eyebrow">Central del entrenador</p>
          <h1 className="ct-club__name">{team.name}</h1>
          <p className="ct-club__meta">
            <span>{leagueNameOf(team.league)}</span>
            <span aria-hidden="true">·</span>
            <span>Temporada {season}</span>
            <span className="ct-club__stage" data-done={stageDone || undefined}>
              {stageLabel}
            </span>
          </p>
        </div>
      </div>

      <dl className="ct-club__stats">
        {stats.map((stat) => (
          <div key={stat.label} className="ct-stat" data-tone={stat.tone}>
            <dt className="ct-stat__label">{stat.label}</dt>
            <dd className="ct-stat__value">
              <CountUp value={stat.value} />
            </dd>
          </div>
        ))}
      </dl>

      <div className="ct-club__standing">
        <div className="ct-club__form">
          <span className="ct-label">Últimos 5</span>
          <FormGuide results={form} />
          {hasPlayed && (
            <span className="ct-club__gd">
              Diferencia de goles <strong>{gd > 0 ? `+${gd}` : gd}</strong>
            </span>
          )}
        </div>
        {history.length >= 3 && <TrendChart history={history} />}
        <div
          className="ct-position"
          aria-label={hasPlayed ? `Posición ${position}` : "Sin posición todavía"}
        >
          <span className="ct-label">Posición</span>
          <span className="ct-position__value">
            {hasPlayed && position > 0 ? `${position}º` : "—"}
          </span>
          {hasPlayed ? (
            <span
              className="ct-position__trend"
              data-dir={trendDelta > 0 ? "up" : trendDelta < 0 ? "down" : "same"}
            >
              {trendDelta > 0 ? (
                <ArrowUp className="h-3 w-3" />
              ) : trendDelta < 0 ? (
                <ArrowDown className="h-3 w-3" />
              ) : (
                <Minus className="h-3 w-3" />
              )}
              {trendDelta !== 0 ? Math.abs(trendDelta) : "Igual"}
            </span>
          ) : (
            <span className="ct-position__trend" data-dir="same">
              Tras la jornada 1
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
