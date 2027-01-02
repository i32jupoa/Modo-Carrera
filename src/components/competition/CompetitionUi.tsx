/**
 * Piezas comunes de las pantallas de Competiciones (Liga, Copa, europeas,
 * continentales, Supercopas, Concacaf e Intercontinental). Mismo sistema que
 * Central y Mercado (.ct-*, .mk-*) teñido con los colores de la competición;
 * lo que es del usuario se marca siempre con el color de su club (--cp-mine).
 */
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Eye,
  Trophy,
  type LucideIcon,
} from "lucide-react";
import { CentralCard } from "@/components/central/CentralCard";
import { PlayerFace } from "@/components/PlayerFace";
import { TeamBadge } from "@/components/TeamBadge";
import { TeamLogo } from "@/components/TeamLogo";
import { LEAGUES, teamById } from "@/data/teams";
import type { CompetitionSkin } from "@/lib/competitionSkin";
import { CompetitionBackdrop } from "./CompetitionBackdrop";

function safeTeam(id: string) {
  try {
    return teamById(id);
  } catch {
    return null;
  }
}

/** Nombre del club, o su id si el catálogo no lo conoce. */
export function clubName(id: string): string {
  return safeTeam(id)?.name ?? id;
}

export function ClubCrest({ id, size = 26 }: { id: string; size?: number }) {
  const team = safeTeam(id);
  if (!team) return <TeamBadge teamId={id} size={size} />;
  return (
    <TeamLogo
      teamName={team.name}
      leagueName={LEAGUES[String(team.league)]?.name ?? String(team.league)}
      size={size}
    />
  );
}

/** Contenedor de la pantalla: publica los colores y pinta el fondo. */
export function CompetitionPage({
  skin,
  children,
}: {
  skin: CompetitionSkin;
  children: ReactNode;
}) {
  return (
    <div
      className="ct-page cp-page"
      style={{ "--cp": skin.main, "--cp-2": skin.second } as CSSProperties}
    >
      <CompetitionBackdrop skin={skin} />
      <div className="ct-shell">{children}</div>
    </div>
  );
}

export type CompetitionStat = {
  label: string;
  value: ReactNode;
  tone?: "accent" | "muted";
  size?: "sm";
  hint?: string;
};

export type CompetitionClubStatus = {
  teamId: string;
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  /** El club no juega esta competición: el bloque se ve apagado. */
  out?: boolean;
};

export function CompetitionHeader({
  emblem,
  plate = "dark",
  eyebrow,
  title,
  status,
  statusClassName = "",
  meta,
  stats,
  club,
  action,
}: {
  emblem: ReactNode;
  /** "light" para los logos con trazos oscuros. */
  plate?: "dark" | "light";
  eyebrow: string;
  title: string;
  status?: ReactNode;
  statusClassName?: string;
  meta?: ReactNode;
  stats: CompetitionStat[];
  club?: CompetitionClubStatus;
  /** Selector de liga o país. */
  action?: ReactNode;
}) {
  return (
    <header className="ct-club cp-head ct-reveal" style={{ ["--i" as string]: 0 }}>
      <div className="ct-club__identity">
        <div className="ct-club__crest cp-emblem" data-plate={plate}>
          {emblem}
        </div>
        <div className="min-w-0">
          <p className="ct-eyebrow">{eyebrow}</p>
          <h1 className="ct-club__name">{title}</h1>
          <p className="ct-club__meta">
            {status && (
              <span className={`${statusClassName} ct-club__stage cp-status`}>{status}</span>
            )}
            {meta && <span>{meta}</span>}
          </p>
          {action && <div className="cp-head__action">{action}</div>}
        </div>
      </div>

      <dl className="ct-club__stats" data-count={stats.length}>
        {stats.map((stat) => (
          <div key={stat.label} className="ct-stat" data-tone={stat.tone} title={stat.hint}>
            <dt className="ct-stat__label">{stat.label}</dt>
            <dd className="ct-stat__value" data-size={stat.size}>
              {stat.value}
            </dd>
          </div>
        ))}
      </dl>

      {club && (
        <div className="cp-club" data-out={club.out || undefined}>
          <ClubCrest id={club.teamId} size={40} />
          <div className="min-w-0">
            <span className="ct-label">{club.label}</span>
            <span className="cp-club__value">{club.value}</span>
            {club.detail && <span className="cp-club__detail">{club.detail}</span>}
          </div>
        </div>
      )}
    </header>
  );
}

/** Desplegable de la cabecera (país de la copa o de la supercopa). */
export function CompetitionPicker({
  value,
  options,
  onChange,
  label,
}: {
  value: string;
  options: { value: string; label: string; icon: ReactNode }[];
  onChange: (value: string) => void;
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const current = options.find((option) => option.value === value);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="cp-picker">
      <button
        type="button"
        className="cp-select"
        data-country-filter-button=""
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={label}
        onClick={() => setOpen(!open)}
      >
        <span className="cp-select__value">
          {current?.icon}
          <span>{current?.label ?? value}</span>
        </span>
        <ChevronDown aria-hidden="true" />
      </button>
      {open && (
        <div role="listbox" aria-label={label} className="cp-picker__list">
          {options.map((option) => (
            <button
              key={option.value}
              type="button"
              role="option"
              aria-selected={option.value === value}
              data-country-option={option.label}
              className="cp-picker__option"
              onClick={() => {
                onChange(option.value);
                setOpen(false);
              }}
            >
              {option.icon}
              <span>{option.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export type CompetitionTab<T extends string> = {
  value: T;
  label: string;
  icon: LucideIcon;
  /** Novedades sin ver; a cero no se pinta. */
  badge?: number;
};

/** Secciones de la competición, con el mismo aspecto que las del Mercado. */
export function CompetitionTabs<T extends string>({
  tabs,
  value,
  onChange,
  label,
}: {
  tabs: CompetitionTab<T>[];
  value: T;
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <nav className="mk-nav cp-nav ct-reveal" style={{ ["--i" as string]: 1 }} aria-label={label}>
      <div className="mk-nav__tabs" role="tablist" aria-label={label}>
        {tabs.map(({ value: id, label: text, icon: Icon, badge }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={value === id}
            className="mk-tab"
            onClick={() => onChange(id)}
          >
            <Icon aria-hidden="true" />
            {text}
            {Boolean(badge) && (
              <span className="cp-nav__badge" aria-label={`${badge} sin leer`}>
                {badge}
              </span>
            )}
          </button>
        ))}
      </div>
    </nav>
  );
}

export type CompetitionStep = {
  id: string;
  label: string;
  detail?: ReactNode;
  done?: boolean;
  /** Sustituye al número del punto. */
  mark?: ReactNode;
  /** Juega el club del usuario. */
  mine?: boolean;
  attrs?: Record<string, string>;
};

/** Rondas o jornadas en una línea de progreso, con flechas a los lados. */
export function CompetitionSteps({
  steps,
  value,
  onChange,
  label,
  compact = false,
}: {
  steps: CompetitionStep[];
  value: string | null;
  onChange: (id: string) => void;
  label: string;
  /** Segundo nivel (las jornadas dentro de una fase): más discreto. */
  compact?: boolean;
}) {
  const trackRef = useRef<HTMLDivElement>(null);
  const index = steps.findIndex((step) => step.id === value);

  // La ronda activa siempre a la vista, sin mover la página.
  useEffect(() => {
    const track = trackRef.current;
    const active = track?.querySelector<HTMLElement>('[aria-selected="true"]');
    if (!track || !active) return;
    track.scrollLeft = active.offsetLeft - (track.clientWidth - active.offsetWidth) / 2;
  }, [value, steps.length]);

  const move = (delta: number) => {
    const next = steps[index + delta];
    if (next) onChange(next.id);
  };

  return (
    <div className="cp-steps" data-compact={compact || undefined}>
      <button
        type="button"
        className="cp-steps__arrow"
        onClick={() => move(-1)}
        disabled={index <= 0}
        aria-label="Anterior"
      >
        <ChevronLeft aria-hidden="true" />
      </button>
      <div ref={trackRef} className="cp-steps__track" role="tablist" aria-label={label}>
        {steps.map((step, i) => (
          <button
            key={step.id}
            type="button"
            role="tab"
            aria-selected={step.id === value}
            data-done={step.done || undefined}
            data-mine={step.mine || undefined}
            title={step.mine ? "Juega tu equipo" : undefined}
            className="cp-step"
            onClick={() => onChange(step.id)}
            {...step.attrs}
          >
            <span className="cp-step__dot" aria-hidden="true">
              {step.done ? <Check /> : (step.mark ?? i + 1)}
            </span>
            <span className="cp-step__label">{step.label}</span>
            {step.detail && <span className="cp-step__detail">{step.detail}</span>}
          </button>
        ))}
      </div>
      <button
        type="button"
        className="cp-steps__arrow"
        onClick={() => move(1)}
        disabled={index < 0 || index >= steps.length - 1}
        aria-label="Siguiente"
      >
        <ChevronRight aria-hidden="true" />
      </button>
    </div>
  );
}

/** Título de un bloque, con su dato a la derecha. */
export function SectionTitle({
  title,
  detail,
  aside,
  as: Tag = "h2",
}: {
  title: ReactNode;
  detail?: ReactNode;
  aside?: ReactNode;
  as?: "h2" | "h3";
}) {
  return (
    <div className="cp-title">
      <Tag>
        {title}
        {detail && <small> {detail}</small>}
      </Tag>
      {aside && <span className="cp-title__aside">{aside}</span>}
    </div>
  );
}

/** Panel de partidos: cabecera con la jornada o la ronda y una fila por partido. */
export function MatchPanel({
  icon,
  title,
  detail,
  aside,
  as: Tag = "h2",
  children,
}: {
  icon?: ReactNode;
  title?: ReactNode;
  detail?: ReactNode;
  aside?: ReactNode;
  as?: "h2" | "h3";
  children: ReactNode;
}) {
  return (
    <div className="cp-rows">
      {title && (
        <header className="cp-rows__head">
          {icon}
          <Tag>{title}</Tag>
          {detail && <span className="cp-rows__detail">{detail}</span>}
          {aside && <div className="cp-rows__aside">{aside}</div>}
        </header>
      )}
      {children}
    </div>
  );
}

/** Separador dentro de un panel: "Grupo A". */
export function MatchGroup({
  title,
  mine,
  children,
}: {
  title: ReactNode;
  mine?: boolean;
  children: ReactNode;
}) {
  return (
    <section className="cp-rows__group" data-mine={mine || undefined}>
      <h3>{title}</h3>
      {children}
    </section>
  );
}

/** Marcador: el que gana destaca sobre el que pierde. */
export function Score({
  goals,
  winner,
  note,
}: {
  /** null: por jugar. */
  goals: [number, number] | null;
  winner?: "home" | "away" | null;
  note?: ReactNode;
}) {
  return (
    <span className="cp-score" data-pending={!goals || undefined}>
      <span className="cp-score__box">
        {goals ? (
          <>
            <b data-lost={winner === "away" || undefined}>{goals[0]}</b>
            <i> – </i>
            <b data-lost={winner === "home" || undefined}>{goals[1]}</b>
          </>
        ) : (
          "vs"
        )}
      </span>
      {note && <small>{note}</small>}
    </span>
  );
}

/** Fila de partido: fecha a la izquierda y los dos clubes en el centro. */
export function MatchRow({
  homeId,
  awayId,
  homeLabel,
  awayLabel,
  myTeamId,
  showMine = true,
  label,
  date,
  goals,
  note,
  winner,
  scorers,
  onOpen,
  ariaLabel,
  attrs,
}: {
  homeId?: string;
  awayId?: string;
  /** Texto de la plaza cuando aún no se conoce el club. */
  homeLabel?: string;
  awayLabel?: string;
  myTeamId?: string;
  /** Marca la fila como partido del usuario. */
  showMine?: boolean;
  label?: ReactNode;
  date?: ReactNode;
  /** null: por jugar. */
  goals: [number, number] | null;
  note?: ReactNode;
  winner?: "home" | "away" | null;
  scorers?: { home: string[]; away: string[] };
  /** Sin función, la fila no se puede pulsar. */
  onOpen?: () => void;
  ariaLabel?: string;
  attrs?: Record<string, string>;
}) {
  const mine = Boolean(myTeamId) && showMine && (homeId === myTeamId || awayId === myTeamId);
  const side = (which: "home" | "away") => {
    const id = which === "home" ? homeId : awayId;
    const placeholder = which === "home" ? homeLabel : awayLabel;
    return (
      <span
        className="cp-row__side"
        data-side={which}
        data-mine={(id && id === myTeamId) || undefined}
        data-won={winner === which || undefined}
        data-lost={!id || (winner && winner !== which) || undefined}
      >
        {id && <ClubCrest id={id} size={28} />}
        <span className="cp-row__name">{id ? clubName(id) : (placeholder ?? "Por definir")}</span>
      </span>
    );
  };
  return (
    <button
      type="button"
      className="cp-row"
      data-mine={mine || undefined}
      disabled={!onOpen}
      onClick={onOpen}
      aria-label={onOpen ? ariaLabel : undefined}
      {...attrs}
    >
      <span className="cp-row__meta">
        {label && <span className="cp-row__label">{label}</span>}
        {date && <span>{date}</span>}
      </span>
      <span className="cp-row__main">
        {side("home")}
        <Score goals={goals} winner={winner} note={note} />
        {side("away")}
        {scorers && (scorers.home.length > 0 || scorers.away.length > 0) && (
          <>
            <span className="cp-row__scorers" data-side="home">
              {scorers.home.join(" · ")}
            </span>
            <span className="cp-row__scorers" data-side="away">
              {scorers.away.join(" · ")}
            </span>
          </>
        )}
      </span>
      <span className="cp-row__end">
        {mine && <span className="cp-mine-chip">Tu partido</span>}
        {onOpen && <ChevronRight className="cp-row__go" aria-hidden="true" />}
      </span>
    </button>
  );
}

/** Próximo partido del usuario en esta competición. */
export function NextMatch({
  homeId,
  awayId,
  round,
  date,
  children,
}: {
  homeId: string;
  awayId: string;
  round?: ReactNode;
  date?: ReactNode;
  /** Botones a la derecha. */
  children?: ReactNode;
}) {
  return (
    <section
      className="cp-next ct-reveal"
      style={{ ["--i" as string]: 1 }}
      aria-label="Tu próximo partido"
    >
      <p className="cp-next__label">
        Tu próximo partido
        <span className="cp-next__date">{[round, date].filter(Boolean).join(" · ")}</span>
      </p>
      <div className="cp-next__teams">
        <span className="min-w-0 truncate">{clubName(homeId)}</span>
        <ClubCrest id={homeId} size={34} />
        <small>vs</small>
        <ClubCrest id={awayId} size={34} />
        <span className="min-w-0 truncate">{clubName(awayId)}</span>
      </div>
      {children && <div className="cp-next__action">{children}</div>}
    </section>
  );
}

/** Franja del campeón. */
export function ChampionBanner({ teamId, title }: { teamId: string; title: string }) {
  return (
    <section
      className="cp-champion ct-reveal"
      style={{ ["--i" as string]: 1, "--home": safeTeam(teamId)?.color } as CSSProperties}
      aria-label={`${clubName(teamId)}, ${title}`}
    >
      <Trophy className="cp-champion__cup" aria-hidden="true" />
      <ClubCrest id={teamId} size={56} />
      <div className="min-w-0">
        <p className="cp-champion__label">{title}</p>
        <p className="cp-champion__name">{clubName(teamId)}</p>
      </div>
    </section>
  );
}

/** Aviso cuando todavía no hay nada que enseñar. */
export function CompetitionEmpty({ children }: { children: ReactNode }) {
  return <p className="cp-empty">{children}</p>;
}

/** Lista de datos breves de la columna lateral. */
export function FactList({
  facts,
}: {
  facts: { label: string; value: ReactNode; teamId?: string; tone?: "mine" }[];
}) {
  return (
    <ul className="cp-facts">
      {facts.map((fact) => (
        <li key={fact.label} data-tone={fact.tone}>
          <span className="cp-facts__label">{fact.label}</span>
          <span className="cp-facts__value">
            {fact.teamId && <ClubCrest id={fact.teamId} size={18} />}
            {fact.value}
          </span>
        </li>
      ))}
    </ul>
  );
}

export type ScorerLine = {
  playerId: string;
  playerName: string;
  teamId: string;
  goals: number;
  assists: number;
};

/** Máximos goleadores o asistentes de la competición. */
export function ScorersCard({
  icon,
  title,
  rows,
  metric = "goals",
  limit = 5,
  myTeamId,
  emptyText = "Sin datos todavía.",
}: {
  icon: LucideIcon;
  title: string;
  rows: ScorerLine[];
  metric?: "goals" | "assists";
  limit?: number;
  myTeamId?: string;
  emptyText?: string;
}) {
  return (
    <CentralCard icon={icon} title={title} bodyClassName="cp-scorers">
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{emptyText}</p>
      ) : (
        <ol>
          {rows.slice(0, limit).map((row, i) => (
            <li key={row.playerId} data-mine={row.teamId === myTeamId || undefined}>
              <span className="cp-scorers__pos" data-place={i + 1}>
                {i + 1}
              </span>
              <PlayerFace name={row.playerName} size={36} />
              <span className="min-w-0">
                <span className="cp-scorers__name">{row.playerName}</span>
                <span className="cp-scorers__club">
                  <ClubCrest id={row.teamId} size={14} />
                  <span className="truncate">{clubName(row.teamId)}</span>
                </span>
              </span>
              <span className="cp-scorers__value">
                {row[metric]}
                <small>{metric === "goals" ? `${row.assists} asist.` : `${row.goals} goles`}</small>
              </span>
            </li>
          ))}
        </ol>
      )}
    </CentralCard>
  );
}
