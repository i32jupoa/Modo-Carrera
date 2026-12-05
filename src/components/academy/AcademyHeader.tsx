import { Sparkles } from "lucide-react";
import { TeamLogo } from "@/components/TeamLogo";
import type { Team } from "@/data/teams";
import { CountUp } from "@/components/central/ClubHeader";
import { leagueNameOf } from "@/components/central/centralUtils";
import { ACADEMY_LIMITS } from "@/lib/academy/academyConstants";
import { formatMoney, type AcademyRow } from "./academyUtils";

type Stat = { label: string; value: React.ReactNode; size?: "sm"; hint?: string };

/** Cabecera de Cantera: misma pieza que Central y Plantilla, con las cifras de la academia. */
export function AcademyHeader({
  team,
  season,
  rows,
  facilityLevel,
  loading,
  intakeLabel,
  intakeDisabled,
  onIntake,
}: {
  team: Team;
  season: string;
  rows: AcademyRow[];
  facilityLevel: number;
  loading: boolean;
  intakeLabel: string;
  intakeDisabled: boolean;
  onIntake: () => void;
}) {
  const count = rows.length;
  const avgAge = count ? rows.reduce((s, r) => s + r.age, 0) / count : 0;
  const avgOvr = count ? Math.round(rows.reduce((s, r) => s + r.ovr, 0) / count) : 0;
  const avgPot = count
    ? Math.round(rows.reduce((s, r) => s + (r.potMin + r.potMax) / 2, 0) / count)
    : 0;
  const ready = rows.filter((r) => r.ready).length;
  const value = rows.reduce((s, r) => s + r.value, 0);

  const stats: Stat[] = [
    {
      label: "Canteranos",
      value: (
        <>
          <CountUp value={count} />
          <small className="cn-stat__max">/{ACADEMY_LIMITS.maxPlayers}</small>
        </>
      ),
      hint: "Plazas de la academia",
    },
    {
      label: "Edad media",
      value: count ? avgAge.toLocaleString("es-ES", { maximumFractionDigits: 1 }) : "—",
    },
    { label: "Media", value: count ? <CountUp value={avgOvr} /> : "—" },
    {
      label: "Potencial",
      value: count ? <CountUp value={avgPot} /> : "—",
      hint: "Punto medio del potencial estimado",
    },
    { label: "Listos", value: <CountUp value={ready} />, hint: "18+ años y media 55 o más" },
    {
      label: "Valor",
      value: formatMoney(value),
      size: "sm",
      hint: "Valor de mercado estimado de la cantera",
    },
  ];

  return (
    <header className="ct-club sq-head cn-head ct-reveal" style={{ ["--i" as string]: 0 }}>
      <div className="ct-club__identity">
        <div className="ct-club__crest">
          <TeamLogo teamName={team.name} leagueName={leagueNameOf(team.league)} size={60} />
        </div>
        <div className="min-w-0">
          <p className="ct-eyebrow">Cantera</p>
          <h1 className="ct-club__name">{team.name}</h1>
          <p className="ct-club__meta">
            <span>{leagueNameOf(team.league)}</span>
            <span aria-hidden="true">·</span>
            <span>Temporada {season}</span>
            <span aria-hidden="true">·</span>
            <span>Instalaciones nivel {facilityLevel}</span>
          </p>
          <button
            type="button"
            className="cn-action"
            onClick={onIntake}
            disabled={loading || intakeDisabled}
          >
            <Sparkles aria-hidden="true" /> {intakeLabel}
          </button>
        </div>
      </div>

      <dl className="ct-club__stats">
        {stats.map((stat) => (
          <div key={stat.label} className="ct-stat" title={stat.hint}>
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
