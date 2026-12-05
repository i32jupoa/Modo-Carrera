import { TeamLogo } from "@/components/TeamLogo";
import type { Team } from "@/data/teams";
import { CountUp } from "@/components/central/ClubHeader";
import { leagueNameOf } from "@/components/central/centralUtils";
import { formatMoney, nextCatalogDateLabel, plural } from "./scoutingUtils";

type Stat = {
  label: string;
  value: React.ReactNode;
  tone?: "action" | "muted";
  size?: "sm";
  hint?: string;
};

/**
 * Cabecera del departamento de ojeadores: la misma pieza que Central,
 * Plantilla y Mercado, con las cifras que importan al contratar y ojear.
 */
export function ScoutingHeader({
  team,
  season,
  scoutName,
  budget,
  activeScouts,
  maxScouts,
  toReview,
  youthScouts,
  academyCount,
  academyMax,
  catalogDays,
  currentDate,
}: {
  team: Team;
  season: string;
  scoutName: string | null;
  budget: number;
  activeScouts: number;
  maxScouts: number;
  toReview: number;
  youthScouts: number;
  academyCount: number;
  academyMax: number;
  catalogDays: number;
  currentDate: string;
}) {
  const stats: Stat[] = [
    {
      label: "Presupuesto",
      value: formatMoney(budget),
      size: "sm",
      hint: "Dinero disponible para contratar ojeadores y fichar",
    },
    {
      label: "Encargos",
      value: (
        <>
          {activeScouts}
          <small>/{maxScouts}</small>
        </>
      ),
      tone: maxScouts === 0 ? "muted" : undefined,
      hint:
        maxScouts === 0
          ? "No tienes ojeador contratado"
          : "Informes en curso sobre el máximo de tu ojeador",
    },
    {
      label: "Por revisar",
      value: <CountUp value={toReview} />,
      tone: toReview > 0 ? "action" : "muted",
      hint: "Informes terminados que todavía no has abierto",
    },
    {
      label: "Cantera",
      value: (
        <>
          {youthScouts}
          <small>/3</small>
        </>
      ),
      tone: youthScouts === 0 ? "muted" : undefined,
      hint: "Ojeadores de cantera contratados",
    },
    {
      label: "Academia",
      value: (
        <>
          {academyCount}
          <small>/{academyMax}</small>
        </>
      ),
      tone: academyCount >= academyMax ? "action" : undefined,
      hint: academyCount >= academyMax ? "Tu academia está llena" : "Jugadores en tu academia",
    },
    {
      label: "Catálogo",
      value: plural(catalogDays, "día", "días"),
      size: "sm",
      hint: `Nuevos ojeadores el ${nextCatalogDateLabel(currentDate)}`,
    },
  ];

  return (
    <header className="ct-club mk-head sc-head ct-reveal" style={{ ["--i" as string]: 0 }}>
      <div className="ct-club__identity">
        <div className="ct-club__crest">
          <TeamLogo teamName={team.name} leagueName={leagueNameOf(team.league)} size={60} />
        </div>
        <div className="min-w-0">
          <p className="ct-eyebrow">Departamento de ojeadores</p>
          <h1 className="ct-club__name">{team.name}</h1>
          <p className="ct-club__meta">
            <span className="mk-status" data-state={scoutName ? "open" : "deadline"} role="status">
              {scoutName ? `Ojeador: ${scoutName}` : "Sin ojeador contratado"}
            </span>
            {season && <span>Temporada {season}</span>}
          </p>
        </div>
      </div>

      <dl className="ct-club__stats">
        {stats.map((stat) => (
          <div key={stat.label} className="ct-stat" data-tone={stat.tone} title={stat.hint}>
            <dt className="ct-stat__label">{stat.label}</dt>
            <dd className="ct-stat__value" data-size={stat.size}>
              {stat.value}
            </dd>
          </div>
        ))}
      </dl>
    </header>
  );
}
