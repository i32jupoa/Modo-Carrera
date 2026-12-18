import { useMemo, type ReactNode } from "react";
import {
  LineChart as LineChartIcon,
  ShieldCheck,
  Shirt,
  Sparkles,
  Star,
  Target,
  Timer,
  Trophy,
  TrendingDown,
  TrendingUp,
  Minus,
} from "lucide-react";
import { usePlayersStore, mapEaPosition, type FcPlayer } from "@/store/playersStore";
import { ratingTone } from "@/components/squad/squadUtils";
import { buildEvolution, EvolutionChart } from "@/components/PlayerDetailDialog";

const fmt1 = (n: number) =>
  n.toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmt2 = (n: number) =>
  n.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

function Panel({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="sc-dos__card">
      <header className="sc-dos__card-head">
        <h3>{title}</h3>
        {aside && <span className="sc-dos__muted">{aside}</span>}
      </header>
      {children}
    </section>
  );
}

/** Anillo con la nota media de la temporada (escala visual 5–10). */
function RatingRing({ rating, played }: { rating: number; played: boolean }) {
  const r = 46;
  const c = 2 * Math.PI * r;
  const pct = played ? Math.max(0.04, Math.min(1, (rating - 5) / 5)) : 0;
  const tone = played ? ratingTone(rating) : "ok";
  return (
    <div className="sc-st-ring" data-tone={tone}>
      <svg viewBox="0 0 120 120" role="img" aria-label="Nota media de la temporada">
        <circle className="sc-st-ring__track" cx="60" cy="60" r={r} />
        <circle
          className="sc-st-ring__value"
          cx="60"
          cy="60"
          r={r}
          strokeDasharray={`${c * pct} ${c}`}
          transform="rotate(-90 60 60)"
        />
      </svg>
      <div className="sc-st-ring__center">
        <b>{played ? fmt2(rating) : "—"}</b>
        <span>Nota media</span>
      </div>
    </div>
  );
}

function Kpi({
  icon: Icon,
  label,
  value,
  tone,
  hint,
}: {
  icon: typeof Star;
  label: string;
  value: ReactNode;
  tone?: string;
  hint?: string;
}) {
  return (
    <div className="sc-st-kpi" data-tone={tone} title={hint}>
      <Icon aria-hidden="true" />
      <dd>{value}</dd>
      <dt>{label}</dt>
    </div>
  );
}

/** Barras con las últimas notas: de un vistazo se ve la racha. */
function FormBars({ values }: { values: number[] }) {
  const recent = values.slice(-10);
  if (!recent.length) {
    return (
      <div className="pd-empty pd-empty--box">
        <LineChartIcon aria-hidden="true" />
        <p>Todavía no ha jugado ningún partido esta temporada.</p>
      </div>
    );
  }
  const avg = recent.reduce((sum, v) => sum + v, 0) / recent.length;
  const lo = 5.5;
  const hi = 10;
  const y = (v: number) => Math.max(6, Math.min(100, ((v - lo) / (hi - lo)) * 100));
  const half = Math.floor(recent.length / 2);
  let trend: "up" | "down" | "flat" = "flat";
  if (recent.length >= 4) {
    const first = recent.slice(0, half).reduce((s, v) => s + v, 0) / half;
    const second = recent.slice(half).reduce((s, v) => s + v, 0) / (recent.length - half);
    trend = second - first > 0.2 ? "up" : second - first < -0.2 ? "down" : "flat";
  }
  const TrendIcon = trend === "up" ? TrendingUp : trend === "down" ? TrendingDown : Minus;
  return (
    <div className="sc-st-form">
      <div className="sc-st-form__chart" role="img" aria-label="Notas de los últimos partidos">
        <span className="sc-st-form__avg" style={{ bottom: `${y(avg)}%` }}>
          <i>Media {fmt1(avg)}</i>
        </span>
        {recent.map((rating, index) => (
          <div key={`${index}-${rating}`} className="sc-st-form__col">
            <span className="sc-st-form__val">{fmt1(rating)}</span>
            <span
              className="sc-st-form__bar"
              data-tone={ratingTone(rating)}
              style={{ height: `${y(rating)}%` }}
            />
          </div>
        ))}
      </div>
      <p className="sc-st-form__trend" data-dir={trend}>
        <TrendIcon aria-hidden="true" />
        {trend === "up"
          ? "En línea ascendente: rinde mejor en sus últimos partidos."
          : trend === "down"
            ? "En descenso: sus últimas notas son peores que las anteriores."
            : "Rendimiento estable en los últimos partidos."}
      </p>
    </div>
  );
}

function Meter({
  label,
  value,
  display,
  max,
  accent,
}: {
  label: string;
  value: number;
  display: string;
  max: number;
  accent?: boolean;
}) {
  return (
    <li data-accent={accent || undefined}>
      <span className="sc-st-meter__label">{label}</span>
      <span className="sc-st-meter__track" aria-hidden="true">
        <span style={{ width: `${Math.max(2, Math.min(100, (value / max) * 100))}%` }} />
      </span>
      <b>{display}</b>
    </li>
  );
}

export function ScoutSeasonStats({ player }: { player: FcPlayer }) {
  const stats = usePlayersStore((s) => s.stats[String(player.ID)]);
  const d = stats?.dynamicStats;
  const isGk = mapEaPosition(String(player.Position)) === "GK";

  const apps = num(d?.seasonAppearances ?? stats?.appearances);
  const minutes = num(d?.seasonMinutes);
  const goals = num(d?.seasonGoals ?? stats?.goals);
  const assists = num(d?.seasonAssists ?? stats?.assists);
  const mvps = num(d?.seasonMVPs ?? stats?.motm);
  const trophies = num(d?.seasonTrophies);
  const cleanSheets = num(d?.seasonCleanSheets ?? stats?.cleanSheets);
  const yellows = num(stats?.yellowCards);
  const reds = num(stats?.redCards);
  const form = (stats?.formHistory ?? d?.formHistory ?? []).map(Number).filter(Number.isFinite);
  const rating = num(
    d?.seasonAverageRating ?? (form.length ? form.reduce((s, v) => s + v, 0) / form.length : 0),
  );
  const played = apps > 0 && rating > 0;
  const per90 = (n: number) => (minutes >= 90 ? (n / minutes) * 90 : null);
  const g90 = per90(goals);
  const a90 = per90(assists);
  const ga90 = per90(goals + assists);

  const baseOvr = Math.round(num(d?.baseOVR ?? player.OVR));
  const currentOvr = Math.round(num(d?.currentOVR ?? player.OVR));
  const evolution = useMemo(
    () =>
      buildEvolution(d?.monthlyStats, baseOvr, {
        careerSeasons: d?.careerSeasons,
        monthIndexBase: 0,
      }),
    [d?.monthlyStats, d?.careerSeasons, baseOvr],
  );
  const best = Math.round(Math.max(currentOvr, ...evolution.map((p) => p.ovr)));
  const delta = currentOvr - baseOvr;

  return (
    <div className="sc-st">
      <section className="sc-dos__card sc-st-hero">
        <RatingRing rating={rating} played={played} />
        <dl className="sc-st-kpis">
          <Kpi icon={Shirt} label="Partidos" value={apps} />
          <Kpi icon={Timer} label="Minutos" value={minutes.toLocaleString("es-ES")} />
          {isGk ? (
            <Kpi icon={ShieldCheck} label="Porterías a 0" value={cleanSheets} tone="win" />
          ) : (
            <>
              <Kpi icon={Target} label="Goles" value={goals} tone="accent" />
              <Kpi icon={Sparkles} label="Asistencias" value={assists} tone="accent" />
            </>
          )}
          <Kpi icon={Star} label="MVP" value={mvps} tone="gold" />
          <Kpi icon={Trophy} label="Trofeos" value={trophies} tone="gold" />
        </dl>
      </section>

      <div className="sc-dos__grid">
        <Panel title="Forma reciente" aside="Últimos 10 partidos">
          <FormBars values={form} />
        </Panel>

        <div className="sc-dos__col">
          <Panel
            title={isGk ? "Portería" : "Aportación por 90 min"}
            aside={minutes < 90 && !isGk ? "Necesita 90 min jugados" : undefined}
          >
            {isGk ? (
              <ul className="sc-st-meter">
                <Meter
                  label="Porterías a 0"
                  value={cleanSheets}
                  display={String(cleanSheets)}
                  max={Math.max(apps, 1)}
                  accent
                />
                <Meter
                  label="% a cero"
                  value={apps > 0 ? cleanSheets / apps : 0}
                  display={apps > 0 ? `${Math.round((cleanSheets / apps) * 100)}%` : "—"}
                  max={1}
                />
                <Meter
                  label="Min. por partido"
                  value={apps > 0 ? minutes / apps : 0}
                  display={apps > 0 ? String(Math.round(minutes / apps)) : "—"}
                  max={90}
                />
              </ul>
            ) : (
              <ul className="sc-st-meter">
                <Meter
                  label="Goles / 90"
                  value={g90 ?? 0}
                  display={g90 === null ? "—" : fmt2(g90)}
                  max={1.2}
                />
                <Meter
                  label="Asist. / 90"
                  value={a90 ?? 0}
                  display={a90 === null ? "—" : fmt2(a90)}
                  max={1.2}
                />
                <Meter
                  label="G + A / 90"
                  value={ga90 ?? 0}
                  display={ga90 === null ? "—" : fmt2(ga90)}
                  max={1.6}
                  accent
                />
                <Meter
                  label="Min. por partido"
                  value={apps > 0 ? minutes / apps : 0}
                  display={apps > 0 ? String(Math.round(minutes / apps)) : "—"}
                  max={90}
                />
              </ul>
            )}
          </Panel>

          <Panel title="Disciplina">
            <div className="sc-st-cards">
              <div>
                <span className="sc-st-card sc-st-card--y" aria-hidden="true" />
                <b>{yellows}</b>
                <small>Amarillas</small>
              </div>
              <div>
                <span className="sc-st-card sc-st-card--r" aria-hidden="true" />
                <b>{reds}</b>
                <small>Rojas</small>
              </div>
            </div>
          </Panel>
        </div>
      </div>

      <Panel title="Evolución de la media" aside="Temporada a temporada">
        <p className="pd-evo">
          <span>
            Inicio <b>{baseOvr}</b>
          </span>
          <span aria-hidden="true">→</span>
          <span>
            Actual <b data-dir={delta > 0 ? "up" : delta < 0 ? "down" : undefined}>{currentOvr}</b>
            {delta !== 0 && (
              <small data-dir={delta > 0 ? "up" : "down"}>
                {delta > 0 ? "+" : ""}
                {delta}
              </small>
            )}
          </span>
          <span className="pd-evo__sep" aria-hidden="true">
            ·
          </span>
          <span>
            Mejor <b>{best}</b>
          </span>
        </p>
        {evolution.length >= 2 ? (
          <EvolutionChart points={evolution} baseOvr={baseOvr} />
        ) : (
          <div className="pd-empty pd-empty--box">
            <LineChartIcon aria-hidden="true" />
            <p>La gráfica aparecerá cuando haya registros de evolución.</p>
          </div>
        )}
      </Panel>
    </div>
  );
}
