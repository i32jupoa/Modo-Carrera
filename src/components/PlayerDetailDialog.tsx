import { useEffect, useId, useMemo, useState, type ReactNode } from "react";
import {
  Ban,
  ChevronLeft,
  ChevronRight,
  DoorOpen,
  FileClock,
  GraduationCap,
  Handshake,
  HeartHandshake,
  HeartPulse,
  LineChart as LineChartIcon,
  ShieldAlert,
  Tag,
  X,
} from "lucide-react";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { TeamLogo } from "@/components/TeamLogo";
import { MoodFace, moodLabel } from "@/components/MoodFace";
import { moraleFormDelta, moraleFormLabel } from "@/lib/moraleForm";
import { recoveryState } from "@/lib/injuryRecovery";
import { RoleTag } from "@/components/squad/SquadList";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { CountryFlag } from "@/components/CountryFlag";
import { faceUrl } from "@/lib/playerFaces";
import type { FcPlayer, PlayerStats } from "@/store/playersStore";
import { mapEaPosition, marketValueEuros, usePlayersStore } from "@/store/playersStore";
import { buildPositions } from "@/lib/positions";
import { getPlayer, getPlayerAnnualWage } from "@/lib/transfers";
import type { Team } from "@/data/teams";
import type { DynamicPlayerStats } from "@/types/playerStats";
import type { AcademySeasonRecord, AcademySeasonStats } from "@/lib/academy/academyTypes";
import {
  buildEvolutionPoints,
  seasonHistoryRows,
  type EvolutionChartPoint,
} from "@/lib/playerEvolutionHistory";
import type { SeasonStats } from "@/types/playerStats";
import type { SquadRole } from "@/lib/transfers/types";
import { leagueNameOf, formatDayMonth } from "@/components/central/centralUtils";
import { formatMoney, ovrTone, plural, posShort, ratingTone } from "@/components/squad/squadUtils";
import {
  ResponsiveContainer,
  LineChart,
  CartesianGrid,
  XAxis,
  YAxis,
  Tooltip,
  Line,
  ReferenceLine,
} from "recharts";

/* ------------------------------------------------------------------------ */
/* Utilidades                                                               */
/* ------------------------------------------------------------------------ */

function formatBirthdate(birthdate?: string): string | null {
  if (!birthdate) return null;
  const match = birthdate.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!match) return birthdate;
  const [, year, month, day] = match;
  return new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(new Date(Number(year), Number(month) - 1, Number(day)));
}

const fmt1 = (n: number) =>
  n.toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const fmt2 = (n: number) =>
  n.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const ATTRS = [
  { key: "PAC", label: "Ritmo" },
  { key: "SHO", label: "Tiro" },
  { key: "PAS", label: "Pase" },
  { key: "DRI", label: "Regate" },
  { key: "DEF", label: "Defensa" },
  { key: "PHY", label: "Físico" },
] as const;
type AttrKey = (typeof ATTRS)[number]["key"];

const ROLE_EXPECTATION: Record<SquadRole, string> = {
  star: "Espera ser titular indiscutible",
  starter: "Espera ser titular con regularidad",
  rotation: "Espera minutos con frecuencia",
  secondary: "Acepta un papel secundario",
  prospect: "Necesita minutos para crecer",
};

/* ------------------------------------------------------------------------ */
/* Piezas                                                                   */
/* ------------------------------------------------------------------------ */

function Stat({
  label,
  value,
  tone,
  hint,
}: {
  label: string;
  value: ReactNode;
  tone?: string;
  hint?: string;
}) {
  return (
    <div className="pd-stat" data-tone={tone} title={hint}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

function Section({
  title,
  aside,
  children,
}: {
  title: string;
  aside?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="pd-section">
      <header className="pd-section__head">
        <h3>{title}</h3>
        {aside}
      </header>
      {children}
    </section>
  );
}

/** Hexágono con los seis atributos; la línea discontinua es cómo empezó. */
function AttributeRadar({
  values,
  base,
}: {
  values: Record<AttrKey, number>;
  base: Record<AttrKey, number>;
}) {
  const size = 200;
  const c = size / 2;
  const r = 70;
  const point = (i: number, v: number) => {
    const angle = (Math.PI / 3) * i - Math.PI / 2;
    const k = (Math.max(0, Math.min(99, v)) / 99) * r;
    return [c + Math.cos(angle) * k, c + Math.sin(angle) * k] as const;
  };
  const poly = (vals: Record<AttrKey, number>) =>
    ATTRS.map((a, i) =>
      point(i, vals[a.key])
        .map((n) => n.toFixed(1))
        .join(","),
    ).join(" ");
  const changed = ATTRS.some((a) => Math.round(values[a.key]) !== Math.round(base[a.key]));
  return (
    <svg
      className="pd-radar"
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label="Gráfico de atributos"
    >
      {[0.25, 0.5, 0.75, 1].map((ring) => (
        <polygon
          key={ring}
          className="pd-radar__ring"
          points={ATTRS.map((_, i) =>
            point(i, 99 * ring)
              .map((n) => n.toFixed(1))
              .join(","),
          ).join(" ")}
        />
      ))}
      {ATTRS.map((_, i) => {
        const [x, y] = point(i, 99);
        return <line key={i} className="pd-radar__axis" x1={c} y1={c} x2={x} y2={y} />;
      })}
      {changed && <polygon className="pd-radar__base" points={poly(base)} />}
      <polygon className="pd-radar__shape" points={poly(values)} />
      {ATTRS.map((a, i) => {
        const angle = (Math.PI / 3) * i - Math.PI / 2;
        const x = c + Math.cos(angle) * (r + 18);
        const y = c + Math.sin(angle) * (r + 18);
        return (
          <text
            key={a.key}
            className="pd-radar__label"
            x={x}
            y={y}
            textAnchor="middle"
            dominantBaseline="middle"
          >
            <tspan x={x} dy="-0.45em">
              {a.label}
            </tspan>
            <tspan x={x} dy="1.15em" className="pd-radar__value">
              {Math.round(values[a.key])}
            </tspan>
          </text>
        );
      })}
    </svg>
  );
}

function AttributeBars({
  values,
  base,
}: {
  values: Record<AttrKey, number>;
  base: Record<AttrKey, number>;
}) {
  return (
    <ul className="pd-bars">
      {ATTRS.map((a) => {
        const v = Math.round(values[a.key]);
        const delta = v - Math.round(base[a.key]);
        return (
          <li key={a.key} data-tone={ovrTone(v)}>
            <span className="pd-bars__label">{a.label}</span>
            <span className="pd-bars__track">
              <span style={{ width: `${Math.max(0, Math.min(99, v))}%` }} />
            </span>
            <span className="pd-bars__value">{v}</span>
            <span
              className="pd-bars__delta"
              data-dir={delta > 0 ? "up" : delta < 0 ? "down" : undefined}
            >
              {delta ? `${delta > 0 ? "+" : ""}${delta}` : ""}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Notas de los últimos partidos, con el mismo código de color que en Central. */
function FormPills({ values, max = 10 }: { values: number[]; max?: number }) {
  const recent = values.slice(-max);
  if (!recent.length) return <p className="pd-empty">Todavía no ha jugado ningún partido.</p>;
  return (
    <ol
      className="pd-form"
      aria-label="Notas de los últimos partidos, de más antiguo a más reciente"
    >
      {recent.map((rating, index) => (
        <li key={`${index}-${rating}`} data-tone={ratingTone(rating)}>
          {fmt1(rating)}
        </li>
      ))}
    </ol>
  );
}

type ChartPoint = EvolutionChartPoint;

/**
 * Serie acumulada de la gráfica: temporadas cerradas archivadas en
 * `careerSeasons` + meses de la actual, sin reinicio entre temporadas.
 * Primer equipo: meses 0-11. Cantera: meses 1-12 (`monthIndexBase: 1`).
 */
export function buildEvolution(
  monthlyStats: DynamicPlayerStats["monthlyStats"] | undefined,
  baseOvr: number,
  options?: { careerSeasons?: SeasonStats[]; monthIndexBase?: 0 | 1 },
): ChartPoint[] {
  return buildEvolutionPoints(monthlyStats, baseOvr, options);
}

export function EvolutionChart({ points, baseOvr }: { points: ChartPoint[]; baseOvr: number }) {
  const id = useId().replace(/:/g, "");
  const values = points.map((p) => p.ovr);
  const low = Math.min(...values);
  const peak = Math.max(...values);
  const pad = Math.max(0.3, (peak - low) * 0.25);
  const seasonMarkers = points.filter((point) => point.seasonStart && point.seasonLabel);
  // Con varias temporadas acumuladas los puntos mensuales se densifican:
  // se achican (y desaparecen en series muy largas) para seguir legible.
  const dot =
    points.length > 72
      ? false
      : {
          r: points.length > 36 ? 2 : 3.5,
          fill: "var(--card)",
          stroke: "var(--ct-accent)",
          strokeWidth: 2,
        };
  return (
    <div className="pd-chart">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart data={points} margin={{ top: 12, right: 14, left: 4, bottom: 4 }}>
          <defs>
            <linearGradient id={`pd-line-${id}`} x1="0" y1="0" x2="1" y2="0">
              <stop offset="0%" stopColor="var(--ct-accent)" stopOpacity={0.55} />
              <stop offset="100%" stopColor="var(--ct-accent)" />
            </linearGradient>
          </defs>
          <CartesianGrid strokeDasharray="2 6" stroke="rgb(255 255 255 / 0.08)" vertical={false} />
          <XAxis
            dataKey="label"
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
            minTickGap={20}
            dy={6}
          />
          <YAxis
            domain={[Math.max(1, low - pad), Math.min(99, peak + pad)]}
            tickFormatter={(v: number) => fmt1(v)}
            tickLine={false}
            axisLine={false}
            tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
            width={44}
          />
          <ReferenceLine y={baseOvr} stroke="rgb(255 255 255 / 0.25)" strokeDasharray="4 4" />
          {seasonMarkers.map((point) => (
            <ReferenceLine
              key={`season-${point.key}`}
              x={point.label}
              stroke="rgb(255 255 255 / 0.18)"
              strokeDasharray="2 4"
              label={{
                value: point.seasonLabel,
                position: "insideTopLeft",
                fontSize: 10,
                fontWeight: 700,
                fill: "var(--muted-foreground)",
              }}
            />
          ))}
          <Tooltip
            cursor={{ stroke: "rgb(255 255 255 / 0.15)" }}
            content={({ active, payload }) => {
              const item = active ? (payload?.[0]?.payload as ChartPoint | undefined) : undefined;
              if (!item) return null;
              const change = item.ovr - baseOvr;
              return (
                <div className="pd-tooltip">
                  <p className="pd-tooltip__title">{item.fullLabel}</p>
                  <p className="pd-tooltip__value">{fmt2(item.ovr)}</p>
                  <p
                    className="pd-tooltip__delta"
                    data-dir={change > 0 ? "up" : change < 0 ? "down" : undefined}
                  >
                    {change > 0 ? "+" : ""}
                    {fmt2(change)} desde el inicio
                  </p>
                  {item.detail && <p className="pd-tooltip__detail">{item.detail}</p>}
                </div>
              );
            }}
          />
          <Line
            type="monotone"
            dataKey="ovr"
            stroke={`url(#pd-line-${id})`}
            strokeWidth={2.4}
            dot={dot}
            activeDot={{ r: 5.5, fill: "var(--ct-accent)", stroke: "var(--card)", strokeWidth: 2 }}
            isAnimationActive={false}
          />
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ------------------------------------------------------------------------ */
/* Ficha                                                                    */
/* ------------------------------------------------------------------------ */

export interface PlayerDetailDialogProps {
  player: FcPlayer | null;
  team: Team | null;
  /** Nombre del club actual, incluso si el jugador es agente libre o el club no está indexado. */
  clubLabel?: string;
  /** Contexto de la clasificación desde la que se abrió esta ficha. */
  rankingContext?: { label: string; value: string };
  stats?: PlayerStats;
  open: boolean;
  onClose: () => void;
  /** true para Mi Plantilla; false para Centro de Clubes. */
  privateMode?: boolean;
  fixtures?: any[];
  myTeamId?: string | null;
  onRenew?: () => void;
  onToggleListed?: () => void;
  onListLoan?: () => void;
  isListed?: boolean;
  isMarketOpen?: boolean;
  /** Oculta el estado de ánimo en fichas públicas de Centro de Clubes. */
  showMorale?: boolean;
  /** Partidos de sanción pendientes (Mi Plantilla). */
  suspendedMatches?: number;
  /** Pasar al jugador anterior / siguiente sin cerrar la ficha. */
  onPrev?: () => void;
  onNext?: () => void;
  /** "3 de 32" */
  navLabel?: string;
  academyMode?: boolean;
  academyPotentialEstimate?: { min: number; max: number };
  academyStats?: AcademySeasonStats;
  /** Temporadas cerradas de cantera, para acumularlas en la gráfica. */
  academyCareerSeasons?: AcademySeasonRecord[];
  onPromote?: () => void;
  onRelease?: () => void;
  onRenewYouth?: () => void;
  onCallUp?: () => void;
  onUncall?: () => void;
  onUncallDisabled?: boolean;
  onLoan?: () => void;
  onSellAcademy?: () => void;
  onRetrain?: () => void;
  academyStatusLabel?: string;
}

type TabKey = "summary" | "stats" | "evolution" | "contract";

export function PlayerDetailDialog({
  player: selected,
  team,
  clubLabel,
  rankingContext,
  stats: selectedStats,
  open,
  onClose,
  privateMode = false,
  onRenew,
  onToggleListed,
  onListLoan,
  isListed = false,
  isMarketOpen = false,
  showMorale = true,
  suspendedMatches = 0,
  onPrev,
  onNext,
  navLabel,
  academyMode = false,
  academyPotentialEstimate,
  academyStats,
  academyCareerSeasons,
  onPromote,
  onRelease,
  onRenewYouth,
  onCallUp,
  onUncall,
  onUncallDisabled = false,
  onLoan,
  onSellAcademy,
  onRetrain,
  academyStatusLabel,
}: PlayerDetailDialogProps) {
  const [tab, setTab] = useState<TabKey>("summary");
  const currentDate = usePlayersStore((s) => s.currentDate);
  const tabsId = useId();

  useEffect(() => {
    if (open) setTab("summary");
  }, [open]);

  const isAcademyCalledUp = academyMode && academyStatusLabel === "Convocado";
  const academyView = academyMode && !isAcademyCalledUp;
  const baseForChart = Math.round(
    Number(
      academyView
        ? (academyStats?.startingOvr ?? selected?.OVR)
        : (selectedStats?.dynamicStats?.baseOVR ?? selected?.OVR),
    ),
  );
  // Historial acumulado: temporadas cerradas + meses de la actual. En
  // cantera el registro guarda el año de inicio (2026) en vez del número
  // de temporada (1 = 2026/27) y los meses van en 1-12.
  const careerSeasonsForChart = useMemo<SeasonStats[] | undefined>(() => {
    if (!academyView) return selectedStats?.dynamicStats?.careerSeasons;
    return (academyCareerSeasons ?? []).map((record) => ({
      season: record.season - 2025,
      teamId: "",
      goals: record.goals,
      assists: record.assists,
      appearances: record.appearances,
      averageRating: record.averageRating,
      mvpCount: 0,
      cleanSheets: record.cleanSheets,
      trophies: 0,
      finalOVR: record.finalOVR,
    }));
  }, [academyView, academyCareerSeasons, selectedStats]);
  const chartBase =
    academyView && careerSeasonsForChart?.length ? careerSeasonsForChart[0].finalOVR : baseForChart;
  const evolution = useMemo(
    () =>
      buildEvolution(
        academyView
          ? (academyStats?.monthlyStats ?? []).map((m) => ({ ...m, mvpCount: 0 }))
          : selectedStats?.dynamicStats?.monthlyStats,
        chartBase,
        { careerSeasons: careerSeasonsForChart, monthIndexBase: academyView ? 1 : 0 },
      ),
    [academyView, academyStats, selectedStats, chartBase, careerSeasonsForChart],
  );
  const seasonRows = useMemo(
    () => seasonHistoryRows(careerSeasonsForChart),
    [careerSeasonsForChart],
  );

  if (!selected) return null;

  const id = String(selected.ID);
  const line = mapEaPosition(selected.Position);
  const isGk = line === "GK";
  const positions = buildPositions(selected.Position, selected["Alternative positions"]);
  const primary = positions[0] ? posShort(positions[0]) : selected.Position;
  const secondary = positions.slice(1).map(posShort);
  const role = selectedStats?.squadRole ?? "secondary";
  const morale = Math.max(0, Math.min(100, Math.round(Number(selectedStats?.morale ?? 70))));
  const today = (currentDate ?? "").slice(0, 10);
  const injuredUntil = selectedStats?.injuredUntilDate;
  const injured = injuredUntil ? injuredUntil > today : (selectedStats?.injuredUntil ?? 0) > 0;
  const marketPlayer = getPlayer(id);
  const contract = marketPlayer?.contract;
  const value = marketValueEuros(selected);
  const wage = contract?.wage ?? getPlayerAnnualWage(id);
  const yearsLeft = contract?.yearsLeft ?? null;
  const expiring = !academyMode && yearsLeft !== null && yearsLeft <= 1;
  const onLoanElsewhere = !!marketPlayer?.loanClubId;

  const dyn = selectedStats?.dynamicStats;
  const ovr = Math.round(Number(academyView ? selected.OVR : (dyn?.currentOVR ?? selected.OVR)));
  const potential = Math.round(
    Number(
      academyView ? selected.potential : (dyn?.potentialOVR ?? selected.potential ?? selected.OVR),
    ),
  );
  const ovrDelta = ovr - baseForChart;
  const progressionReason = dyn?.lastProgressionReason;

  const baseAttrs = Object.fromEntries(
    ATTRS.map((a) => [a.key, Number(selected[a.key])]),
  ) as Record<AttrKey, number>;
  const liveAttrs = academyView ? undefined : dyn?.attributes;
  const attrs = Object.fromEntries(
    ATTRS.map((a) => [
      a.key,
      Number((liveAttrs as Record<string, number> | undefined)?.[a.key] ?? selected[a.key]),
    ]),
  ) as Record<AttrKey, number>;

  // Primer equipo
  const apps = Number(selectedStats?.appearances ?? dyn?.seasonAppearances ?? 0);
  const minutes = Number(dyn?.seasonMinutes ?? 0);
  const goals = Number(selectedStats?.goals ?? dyn?.seasonGoals ?? 0);
  const assists = Number(selectedStats?.assists ?? dyn?.seasonAssists ?? 0);
  const mvps = Number(dyn?.seasonMVPs ?? selectedStats?.motm ?? 0);
  const cleanSheets = Number(dyn?.seasonCleanSheets ?? selectedStats?.cleanSheets ?? 0);
  const form = selectedStats?.formHistory ?? [];
  const rating = Number(
    dyn?.seasonAverageRating ?? (form.length ? form.reduce((s, v) => s + v, 0) / form.length : 0),
  );
  const trophies = Number(dyn?.seasonTrophies ?? 0);
  const yellows = Number(selectedStats?.yellowCards ?? 0);
  const reds = Number(selectedStats?.redCards ?? 0);
  const per90 = (n: number) => (minutes >= 90 ? fmt2((n / minutes) * 90) : "—");

  // Cantera
  const ac = academyStats;

  const firstTeamVisible = !academyMode || isAcademyCalledUp;
  const quick = academyView
    ? {
        apps: ac?.appearances ?? 0,
        goals: ac?.goals ?? 0,
        assists: ac?.assists ?? 0,
        cleanSheets: ac?.cleanSheets ?? 0,
        rating: ac?.averageRating ?? 0,
        form: ac?.formHistory ?? [],
      }
    : { apps, goals, assists, cleanSheets, rating, form };

  // Contrato
  const [cy, cm] = today.split("-").map(Number);
  const seasonStart = Number.isFinite(cy) ? (cm >= 7 ? cy : cy - 1) : new Date().getFullYear();
  const contractEnd = yearsLeft !== null ? seasonStart + Math.max(1, yearsLeft) : null;

  const tabs: { key: TabKey; label: string }[] = [
    { key: "summary", label: "Resumen" },
    { key: "stats", label: "Estadísticas" },
    { key: "evolution", label: "Evolución" },
    ...(privateMode ? [{ key: "contract" as const, label: "Contrato" }] : []),
  ];
  const activeTab: TabKey = tabs.some((t) => t.key === tab) ? tab : "summary";

  const badges: { key: string; icon: typeof Tag; label: string; tone: string }[] = [];
  if (injured)
    badges.push({
      key: "inj",
      icon: HeartPulse,
      label: injuredUntil
        ? `Lesionado hasta el ${formatDayMonth(injuredUntil)}${selectedStats?.injuryType ? ` · ${selectedStats.injuryType}` : ""}`
        : "Lesionado",
      tone: "bad",
    });
  const recovery = !injured && selectedStats ? recoveryState(selectedStats, today) : null;
  if (recovery?.phase === "returning" && recovery.relapseRisk > 0.03)
    badges.push({
      key: "recovery",
      icon: HeartPulse,
      label: `Vuelta gradual · ${recovery.delta.toFixed(1)} de media · recaída ${Math.round(recovery.relapseRisk * 100)} % si juega 90'`,
      tone: "warn",
    });
  if (privateMode && suspendedMatches > 0)
    badges.push({
      key: "sus",
      icon: Ban,
      label: `Sancionado · ${plural(suspendedMatches, "partido", "partidos")}`,
      tone: "warn",
    });
  if (privateMode && isListed)
    badges.push({ key: "sale", icon: Tag, label: "En venta", tone: "info" });
  if (privateMode && marketPlayer?.loanListed)
    badges.push({ key: "loanl", icon: Handshake, label: "Busca cesión", tone: "info" });
  if (privateMode && onLoanElsewhere)
    badges.push({ key: "loan", icon: Handshake, label: "Cedido", tone: "info" });
  if (privateMode && selectedStats?.mailboxWantsOut)
    badges.push({ key: "out", icon: DoorOpen, label: "Quiere salir", tone: "bad" });
  if (privateMode && expiring)
    badges.push({ key: "ctr", icon: FileClock, label: "Contrato en su último año", tone: "warn" });
  if (academyMode || selected.academyPromotionYear)
    badges.push({
      key: "acad",
      icon: GraduationCap,
      label: `Canterano${selected.academyPromotionYear ? ` · ${selected.academyPromotionYear}` : ""}`,
      tone: "ok",
    });

  const birth = formatBirthdate(selected.birthdate);
  const heightCm = Number(selected.Height) || 0;
  const weightKg = Number(selected.Weight) || 0;
  const meta = [
    plural(Number(selected.Age) || 0, "año", "años"),
    selected.Nation,
    birth ? `Nacido el ${birth}` : null,
    heightCm >= 140 && heightCm <= 220
      ? `${(heightCm / 100).toFixed(2).replace(".", ",")} m`
      : null,
    weightKg >= 40 && weightKg <= 130 ? `${Math.round(weightKg)} kg` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const showActions = privateMode && (academyMode || onRenew || onToggleListed || onListLoan);

  const onKeyDown = (event: React.KeyboardEvent) => {
    const el = event.target as HTMLElement;
    if (el.closest("input, select, textarea, [role='tablist']")) return;
    if (event.key === "ArrowLeft" && onPrev) {
      event.preventDefault();
      onPrev();
    } else if (event.key === "ArrowRight" && onNext) {
      event.preventDefault();
      onNext();
    }
  };

  return (
    <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
      <DialogContent
        className="pd-dialog max-w-3xl gap-0 overflow-hidden border-0 p-0 [&>button:last-child]:hidden"
        onKeyDown={onKeyDown}
        style={{
          ["--pd-club" as string]: team?.color || "var(--club, var(--primary))",
          ["--pd-club2" as string]:
            team?.secondaryColor || team?.color || "var(--club-2, var(--primary))",
        }}
      >
        {/* ---- Cabecera ---- */}
        <header className="pd-hero" data-line={line}>
          <div className="pd-hero__bar">
            <span className="pd-hero__club">
              {team && (
                <TeamLogo teamName={team.name} leagueName={leagueNameOf(team.league)} size={22} />
              )}
              <span className="truncate">{clubLabel || team?.name || "Agente libre"}</span>
            </span>
            <div className="pd-hero__nav">
              {(onPrev || onNext) && (
                <>
                  <button
                    type="button"
                    onClick={onPrev}
                    disabled={!onPrev}
                    aria-label="Jugador anterior"
                    title="Anterior (←)"
                  >
                    <ChevronLeft aria-hidden="true" />
                  </button>
                  {navLabel && <span className="pd-hero__count">{navLabel}</span>}
                  <button
                    type="button"
                    onClick={onNext}
                    disabled={!onNext}
                    aria-label="Jugador siguiente"
                    title="Siguiente (→)"
                  >
                    <ChevronRight aria-hidden="true" />
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar ficha"
                className="pd-hero__close"
              >
                <X aria-hidden="true" />
              </button>
            </div>
          </div>

          <div className="pd-hero__body">
            <div className="pd-photo">
              <PlayerFace
                name={selected.Name}
                image={faceUrl(id, selected.card)}
                role={roleFromPosition(selected.Position)}
                size={112}
                shape="square"
              />
            </div>
            <div className="pd-hero__ratings">
              <div className="pd-rating" data-tone={ovrTone(ovr)}>
                <span className="pd-rating__value">{ovr}</span>
                <span className="pd-rating__label">Media</span>
              </div>
              {privateMode && (
                <div className="pd-rating pd-rating--pot">
                  <span className="pd-rating__value">
                    {academyMode && academyPotentialEstimate
                      ? `${academyPotentialEstimate.min}–${academyPotentialEstimate.max}`
                      : potential}
                  </span>
                  <span className="pd-rating__label">
                    {academyMode ? "Pot. estimado" : "Potencial"}
                  </span>
                </div>
              )}
            </div>
            <div className="pd-hero__info">
              <DialogTitle className="pd-name">{selected.Name}</DialogTitle>
              <div className="pd-positions">
                <span className="sq-pos" data-line={line}>
                  {primary}
                </span>
                {secondary.map((code) => (
                  <span key={code} className="pd-positions__alt">
                    {code}
                  </span>
                ))}
                {privateMode && <RoleTag role={role} />}
              </div>
              <DialogDescription className="pd-meta flex items-center gap-1.5">
                <CountryFlag country={selected.Nation} size="sm" />
                <span>{meta}</span>
              </DialogDescription>
              {rankingContext && (
                <div className="pd-ranking-context">
                  <span>{rankingContext.label}</span>
                  <strong>{rankingContext.value}</strong>
                </div>
              )}
              {badges.length > 0 && (
                <ul className="pd-badges">
                  {badges.map(({ key, icon: Icon, label, tone }) => (
                    <li key={key} data-tone={tone}>
                      <Icon aria-hidden="true" />
                      {label}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>

          <div className="pd-tabs" role="tablist" aria-label="Secciones de la ficha">
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                id={`${tabsId}-${t.key}`}
                aria-selected={activeTab === t.key}
                aria-controls={`${tabsId}-panel`}
                onClick={() => setTab(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>
        </header>

        {/* ---- Contenido ---- */}
        <div
          className="pd-body"
          role="tabpanel"
          id={`${tabsId}-panel`}
          aria-labelledby={`${tabsId}-${activeTab}`}
        >
          {activeTab === "summary" && (
            <>
              <Section title="Atributos">
                <div className="pd-attrs">
                  <AttributeRadar values={attrs} base={baseAttrs} />
                  <AttributeBars values={attrs} base={baseAttrs} />
                </div>
              </Section>

              <Section
                title={academyView ? "Temporada en la cantera" : "Temporada"}
                aside={
                  <button type="button" className="pd-more" onClick={() => setTab("stats")}>
                    Ver estadísticas
                  </button>
                }
              >
                <dl className="pd-stats">
                  <Stat label="Partidos" value={quick.apps} />
                  {isGk ? (
                    <Stat label="Porterías a 0" value={quick.cleanSheets} tone="win" />
                  ) : (
                    <>
                      <Stat label="Goles" value={quick.goals} />
                      <Stat label="Asistencias" value={quick.assists} />
                    </>
                  )}
                  <Stat
                    label="Nota media"
                    value={quick.rating > 0 ? fmt2(quick.rating) : "—"}
                    tone="accent"
                  />
                </dl>
              </Section>

              <Section
                title="Forma"
                aside={
                  quick.form.length ? (
                    <span className="pd-aside">Últimos {Math.min(10, quick.form.length)}</span>
                  ) : undefined
                }
              >
                <FormPills values={quick.form} />
                <p className="pd-mood__reason">
                  {moraleFormLabel({ morale, formHistory: quick.form })}: su moral y su forma{" "}
                  {moraleFormDelta({ morale, formHistory: quick.form }) > 0.05
                    ? "le suman en el campo"
                    : moraleFormDelta({ morale, formHistory: quick.form }) < -0.05
                      ? "le restan en el campo"
                      : "no le mueven el rendimiento"}{" "}
                  ahora mismo.
                </p>
              </Section>

              {showMorale && (
                <Section title="Satisfacción">
                  <div
                    className="pd-mood"
                    data-level={morale >= 60 ? "ok" : morale >= 40 ? "warn" : "bad"}
                  >
                    <MoodFace morale={morale} size={28} />
                    <div className="min-w-0 flex-1">
                      <p className="pd-mood__title">
                        {moodLabel(morale).label} <span>{morale}/100</span>
                      </p>
                      <div className="pd-mood__bar">
                        <span style={{ width: `${Math.max(4, morale)}%` }} />
                      </div>
                      <p className="pd-mood__reason">
                        {selectedStats?.satisfactionLastReason ?? "Satisfacción estable."}
                      </p>
                    </div>
                  </div>
                  {privateMode && !academyMode && (
                    <ul className="pd-expect">
                      <li>
                        <RoleTag role={role} /> {ROLE_EXPECTATION[role]}
                        {selectedStats?.squadRoleIsNegotiated ? " (pactado en su contrato)" : ""}
                      </li>
                      <li>
                        Juega <b>{apps > 0 ? `${Math.round(minutes / apps)} min` : "0 min"}</b> por
                        partido · {plural(apps, "partido", "partidos")}
                      </li>
                      {(selectedStats?.satisfactionBenchStreak ?? 0) > 0 && (
                        <li data-warn>
                          Lleva{" "}
                          {plural(selectedStats!.satisfactionBenchStreak!, "partido", "partidos")}{" "}
                          seguidos en el banquillo
                        </li>
                      )}
                      {(selectedStats?.satisfactionNotCalledStreak ?? 0) > 0 && (
                        <li data-warn>
                          Lleva{" "}
                          {plural(
                            selectedStats!.satisfactionNotCalledStreak!,
                            "partido",
                            "partidos",
                          )}{" "}
                          sin ser convocado
                        </li>
                      )}
                    </ul>
                  )}
                </Section>
              )}
            </>
          )}

          {activeTab === "stats" && (
            <>
              {academyMode && (
                <Section title="Cantera" aside={<span className="pd-aside">Filial o juvenil</span>}>
                  <dl className="pd-stats">
                    <Stat label="Partidos" value={ac?.appearances ?? 0} />
                    <Stat label="Minutos" value={(ac?.minutes ?? 0).toLocaleString("es-ES")} />
                    <Stat
                      label="Nota media"
                      value={(ac?.averageRating ?? 0) > 0 ? fmt2(ac!.averageRating) : "—"}
                      tone="accent"
                    />
                    <Stat label="Goles" value={ac?.goals ?? 0} />
                    <Stat label="Asistencias" value={ac?.assists ?? 0} />
                    <Stat label="Porterías a 0" value={ac?.cleanSheets ?? 0} tone="win" />
                    <Stat label="Amarillas" value={ac?.yellowCards ?? 0} tone="warn" />
                    <Stat label="Rojas" value={ac?.redCards ?? 0} tone="loss" />
                  </dl>
                  {ac?.lastMatchDate && (
                    <p className="pd-note">
                      Último partido: <b>{ac.lastOpponent ?? "Rival de cantera"}</b> ·{" "}
                      {formatDayMonth(ac.lastMatchDate)}
                    </p>
                  )}
                </Section>
              )}

              {firstTeamVisible ? (
                <>
                  <Section title={isAcademyCalledUp ? "Con el primer equipo" : "Temporada"}>
                    <dl className="pd-stats">
                      <Stat label="Partidos" value={apps} />
                      <Stat label="Minutos" value={minutes.toLocaleString("es-ES")} />
                      <Stat
                        label="Nota media"
                        value={rating > 0 ? fmt2(rating) : "—"}
                        tone="accent"
                      />
                      <Stat label="Goles" value={goals} />
                      <Stat label="Asistencias" value={assists} />
                      <Stat label="MVP" value={mvps} tone="gold" />
                      <Stat label="Trofeos" value={trophies} tone="gold" />
                    </dl>
                  </Section>

                  <Section
                    title="Por cada 90 minutos"
                    aside={
                      minutes < 90 ? (
                        <span className="pd-aside">Necesita 90 min jugados</span>
                      ) : undefined
                    }
                  >
                    <dl className="pd-stats">
                      <Stat label="Goles / 90" value={per90(goals)} />
                      <Stat label="Asist. / 90" value={per90(assists)} />
                      <Stat label="G + A / 90" value={per90(goals + assists)} tone="accent" />
                      <Stat
                        label="Min. por partido"
                        value={apps > 0 ? Math.round(minutes / apps) : "—"}
                      />
                    </dl>
                  </Section>

                  {isGk && (
                    <Section title="Portería">
                      <dl className="pd-stats">
                        <Stat label="Porterías a 0" value={cleanSheets} tone="win" />
                        <Stat
                          label="% a cero"
                          value={apps > 0 ? `${Math.round((cleanSheets / apps) * 100)}%` : "—"}
                          hint="Partidos sin encajar sobre partidos jugados"
                        />
                      </dl>
                    </Section>
                  )}

                  <Section title="Disciplina">
                    <dl className="pd-stats">
                      <Stat label="Amarillas" value={yellows} tone="warn" />
                      <Stat label="Rojas" value={reds} tone="loss" />
                      {privateMode && (
                        <Stat
                          label="Sanción"
                          value={
                            suspendedMatches > 0
                              ? plural(suspendedMatches, "partido", "partidos")
                              : "No"
                          }
                        />
                      )}
                    </dl>
                  </Section>
                </>
              ) : (
                <p className="pd-note">
                  Sin estadísticas del primer equipo: todavía no está convocado.
                </p>
              )}
            </>
          )}

          {activeTab === "evolution" && (
            <>
              <Section title="Media">
                <p className="pd-evo">
                  <span>
                    Inicio <b>{baseForChart}</b>
                  </span>
                  <span aria-hidden="true">→</span>
                  <span>
                    Actual{" "}
                    <b data-dir={ovrDelta > 0 ? "up" : ovrDelta < 0 ? "down" : undefined}>{ovr}</b>
                    {ovrDelta !== 0 && (
                      <small data-dir={ovrDelta > 0 ? "up" : "down"}>
                        {ovrDelta > 0 ? "+" : ""}
                        {ovrDelta}
                      </small>
                    )}
                  </span>
                  <span className="pd-evo__sep" aria-hidden="true">
                    ·
                  </span>
                  <span>
                    Mejor <b>{Math.round(Math.max(ovr, ...evolution.map((p) => p.ovr)))}</b>
                  </span>
                  {privateMode && !academyMode && (
                    <>
                      <span className="pd-evo__sep" aria-hidden="true">
                        ·
                      </span>
                      <span title="Proyección dinámica, no un techo">
                        Potencial <b>{potential}</b>
                      </span>
                    </>
                  )}
                </p>
                {progressionReason && (
                  <p className="pd-note">
                    Último cambio: <b>{progressionReason}</b>
                  </p>
                )}
              </Section>

              <Section
                title={
                  seasonRows.length ? "Evolución temporada a temporada" : "Evolución mes a mes"
                }
              >
                {evolution.length >= 2 ? (
                  <>
                    <EvolutionChart points={evolution} baseOvr={chartBase} />
                    <p className="pd-note">
                      La línea acumula las temporadas anteriores y usa los decimales internos de la
                      media; en el resto del juego se muestra redondeada.
                    </p>
                  </>
                ) : (
                  <div className="pd-empty pd-empty--box">
                    <LineChartIcon aria-hidden="true" />
                    <p>La gráfica aparecerá cuando haya registros de evolución.</p>
                  </div>
                )}
                {seasonRows.length > 0 && (
                  <table className="pd-season-history">
                    <thead>
                      <tr>
                        <th scope="col">Temporada</th>
                        <th scope="col">Media</th>
                        <th scope="col">PJ</th>
                        <th scope="col">Goles</th>
                        <th scope="col">Asist.</th>
                        <th scope="col">Nota</th>
                      </tr>
                    </thead>
                    <tbody>
                      {seasonRows.map((row) => (
                        <tr key={row.season}>
                          <th scope="row">{row.label}</th>
                          <td>
                            {row.startOVR !== undefined
                              ? `${Math.round(row.startOVR)} → ${row.finalOVR}`
                              : row.finalOVR}
                          </td>
                          <td>{row.appearances}</td>
                          <td>{row.goals}</td>
                          <td>{row.assists}</td>
                          <td>{row.averageRating ? fmt2(row.averageRating) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </Section>
            </>
          )}

          {activeTab === "contract" && privateMode && (
            <>
              {academyMode ? (
                <Section title="Contrato">
                  <dl className="pd-stats">
                    <Stat label="Tipo" value="Juvenil" />
                    <Stat label="Estado" value={academyStatusLabel ?? "En cantera"} />
                    <Stat label="Valor" value={formatMoney(value)} tone="win" />
                  </dl>
                </Section>
              ) : (
                <>
                  {expiring && (
                    <p className="pd-alert" role="status">
                      <ShieldAlert aria-hidden="true" />
                      Su contrato acaba esta temporada: renuévalo o véndelo antes de que se marche
                      gratis.
                    </p>
                  )}
                  <Section title="Duración">
                    <div
                      className="pd-term"
                      aria-label={
                        yearsLeft === null
                          ? "Sin contrato"
                          : `${plural(yearsLeft, "año", "años")} de contrato`
                      }
                    >
                      {Array.from({ length: 5 }, (_, i) => (
                        <span
                          key={i}
                          data-on={yearsLeft !== null && i < yearsLeft ? "" : undefined}
                          data-warn={expiring || undefined}
                        />
                      ))}
                    </div>
                    <p className="pd-term__text">
                      {yearsLeft === null ? (
                        "Sin contrato"
                      ) : (
                        <>
                          <b>{plural(yearsLeft, "año", "años")}</b>
                          {contractEnd ? ` · termina el 30 de junio de ${contractEnd}` : ""}
                        </>
                      )}
                    </p>
                  </Section>
                  <Section title="Condiciones">
                    <dl className="pd-stats">
                      <Stat
                        label="Salario"
                        value={`${formatMoney(wage)}/año`}
                        tone="accent"
                        hint={`${formatMoney(wage / 52)} a la semana`}
                      />
                      <Stat
                        label="Cláusula"
                        value={
                          contract?.releaseClause
                            ? formatMoney(contract.releaseClause)
                            : "Sin cláusula"
                        }
                        tone="gold"
                      />
                      <Stat label="Valor de mercado" value={formatMoney(value)} tone="win" />
                    </dl>
                  </Section>
                </>
              )}
            </>
          )}
        </div>

        {/* ---- Acciones ---- */}
        {showActions && (
          <footer className="pd-actions">
            {!academyMode ? (
              <div className="pd-actions__row">
                {onRenew && (
                  <button
                    type="button"
                    onClick={onRenew}
                    className="ct-btn ct-btn--sm ct-btn--primary"
                  >
                    <HeartHandshake aria-hidden="true" className="h-4 w-4" />
                    Renovar
                  </button>
                )}
                {onToggleListed && (
                  <button
                    type="button"
                    onClick={onToggleListed}
                    disabled={!isMarketOpen}
                    className="ct-btn ct-btn--sm ct-btn--ghost"
                    data-active={isListed || undefined}
                  >
                    <Tag aria-hidden="true" className="h-4 w-4" />
                    {isListed ? "Retirar de venta" : "Poner en venta"}
                  </button>
                )}
                {onListLoan && (
                  <button
                    type="button"
                    onClick={onListLoan}
                    disabled={!isMarketOpen || onLoanElsewhere}
                    className="ct-btn ct-btn--sm ct-btn--ghost"
                  >
                    <Handshake aria-hidden="true" className="h-4 w-4" />
                    {marketPlayer?.loanListed ? "Retirar de cesión" : "Buscar cesión"}
                  </button>
                )}
              </div>
            ) : (
              <div className="pd-actions__row">
                {onPromote && (
                  <button
                    type="button"
                    onClick={onPromote}
                    disabled={selected.Age < 18}
                    title={selected.Age < 18 ? "Necesita tener 18 años" : undefined}
                    className="ct-btn ct-btn--sm ct-btn--primary"
                  >
                    Subir al primer equipo
                  </button>
                )}
                {onCallUp && (
                  <button
                    type="button"
                    onClick={onCallUp}
                    className="ct-btn ct-btn--sm ct-btn--ghost"
                  >
                    Convocar
                  </button>
                )}
                {onUncall && (
                  <button
                    type="button"
                    onClick={onUncall}
                    disabled={onUncallDisabled}
                    title={
                      onUncallDisabled ? "Retíralo primero del once o del banquillo" : undefined
                    }
                    className="ct-btn ct-btn--sm ct-btn--ghost"
                  >
                    Desconvocar
                  </button>
                )}
                {onLoan && (
                  <button
                    type="button"
                    onClick={onLoan}
                    disabled={!isMarketOpen}
                    className="ct-btn ct-btn--sm ct-btn--ghost"
                  >
                    Buscar cesión
                  </button>
                )}
                {onSellAcademy && (
                  <button
                    type="button"
                    onClick={onSellAcademy}
                    disabled={!isMarketOpen}
                    className="ct-btn ct-btn--sm ct-btn--ghost"
                  >
                    {academyStatusLabel === "En venta" ? "Retirar de venta" : "Poner en venta"}
                  </button>
                )}
                {onRetrain && (
                  <button
                    type="button"
                    onClick={onRetrain}
                    className="ct-btn ct-btn--sm ct-btn--ghost"
                  >
                    Reconversión
                  </button>
                )}
                {onRenewYouth && (
                  <button
                    type="button"
                    onClick={onRenewYouth}
                    className="ct-btn ct-btn--sm ct-btn--ghost"
                  >
                    Renovar juvenil
                  </button>
                )}
                {onRelease && (
                  <button
                    type="button"
                    onClick={onRelease}
                    className="ct-btn ct-btn--sm ct-btn--danger"
                  >
                    Liberar
                  </button>
                )}
              </div>
            )}
            {!isMarketOpen && (onToggleListed || onListLoan || onLoan || onSellAcademy) && (
              <p className="pd-actions__note">
                <ShieldAlert aria-hidden="true" />
                Mercado cerrado: las ventas y cesiones vuelven con la próxima ventana.
              </p>
            )}
            {!academyMode && onListLoan && onLoanElsewhere && isMarketOpen && (
              <p className="pd-actions__note">
                Está cedido en otro club: no se puede volver a ceder.
              </p>
            )}
          </footer>
        )}
      </DialogContent>
    </Dialog>
  );
}
