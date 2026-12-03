import { TeamLogo } from "@/components/TeamLogo";
import type { Team } from "@/data/teams";
import { CountUp } from "@/components/central/ClubHeader";
import { leagueNameOf } from "@/components/central/centralUtils";
import { formatMoney, type SquadRow } from "./squadUtils";

type Stat = { label: string; value: React.ReactNode; tone?: string; size?: "sm"; hint?: string };

/** Cabecera de Plantilla: misma pieza que la de Central, con las cifras del vestuario. */
export function SquadHeader({
  team,
  season,
  rows,
  wageBill,
  transferBudget,
}: {
  team: Team;
  season: string;
  rows: SquadRow[];
  wageBill: number;
  transferBudget: number;
}) {
  const count = rows.length;
  const avgAge = count ? rows.reduce((s, r) => s + r.age, 0) / count : 0;
  const avgOvr = count ? Math.round(rows.reduce((s, r) => s + r.ovr, 0) / count) : 0;
  const value = rows.reduce((s, r) => s + r.value, 0);

  const stats: Stat[] = [
    { label: "Jugadores", value: <CountUp value={count} /> },
    {
      label: "Edad media",
      value: count ? avgAge.toLocaleString("es-ES", { maximumFractionDigits: 1 }) : "—",
    },
    { label: "Media", value: count ? <CountUp value={avgOvr} /> : "—" },
    { label: "Valor", value: formatMoney(value), size: "sm" },
    { label: "Salarios", value: formatMoney(wageBill), size: "sm", hint: "Masa salarial al año" },
    {
      label: "Fichajes",
      value: formatMoney(transferBudget),
      size: "sm",
      hint: "Dinero disponible para fichar",
    },
  ];

  return (
    <header className="ct-club sq-head ct-reveal" style={{ ["--i" as string]: 0 }}>
      <div className="ct-club__identity">
        <div className="ct-club__crest">
          <TeamLogo teamName={team.name} leagueName={leagueNameOf(team.league)} size={60} />
        </div>
        <div className="min-w-0">
          <p className="ct-eyebrow">Plantilla</p>
          <h1 className="ct-club__name">{team.name}</h1>
          <p className="ct-club__meta">
            <span>{leagueNameOf(team.league)}</span>
            <span aria-hidden="true">·</span>
            <span>Temporada {season}</span>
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
