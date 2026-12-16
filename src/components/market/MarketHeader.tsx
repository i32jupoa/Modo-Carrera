import { TeamLogo } from "@/components/TeamLogo";
import type { Team } from "@/data/teams";
import { CountUp } from "@/components/central/ClubHeader";
import { leagueNameOf } from "@/components/central/centralUtils";
import { formatMoney, plural } from "./marketUtils";

type Stat = {
  label: string;
  value: React.ReactNode;
  tone?: "action" | "muted";
  size?: "sm";
  hint?: string;
};

/**
 * Cabecera del Mercado: la misma pieza que Central y Plantilla. Muestra el
 * estado de la ventana en una etiqueta discreta y las cifras que importan al
 * fichar: dinero, margen salarial y operaciones abiertas.
 */
export function MarketHeader({
  team,
  season,
  isMarketOpen,
  windowLabel,
  daysLeft,
  deadlineDay,
  transferBudget,
  wageRoom,
  wageBill,
  openDeals,
  dealsToAnswer,
  openOffers,
  activeScouts,
  maxScouts,
}: {
  team: Team;
  season: string;
  isMarketOpen: boolean;
  windowLabel: string | null;
  daysLeft: number | null;
  deadlineDay: boolean;
  transferBudget: number;
  wageRoom: number;
  wageBill: number;
  openDeals: number;
  dealsToAnswer: number;
  openOffers: number;
  activeScouts: number;
  maxScouts: number;
}) {
  const lastDay = isMarketOpen && (deadlineDay || daysLeft === 0);
  const state = !isMarketOpen ? "closed" : lastDay ? "deadline" : "open";
  const statusText = !isMarketOpen
    ? "Mercado cerrado"
    : lastDay
      ? "Último día de mercado"
      : daysLeft !== null
        ? `Abierto · cierra en ${plural(daysLeft, "día", "días")}`
        : "Mercado abierto";

  const stats: Stat[] = [
    {
      label: "Fichajes",
      value: formatMoney(transferBudget),
      size: "sm",
      hint: "Dinero disponible para traspasos, primas y cláusulas",
    },
    {
      label: "Margen",
      value: formatMoney(wageRoom),
      size: "sm",
      tone: wageRoom <= 0 ? "muted" : undefined,
      hint: "Presupuesto salarial que aún no está comprometido",
    },
    {
      label: "Salarios",
      value: formatMoney(wageBill),
      size: "sm",
      hint: "Salarios de la plantilla al año",
    },
    {
      label: "Negociaciones",
      value: <CountUp value={openDeals} />,
      tone: dealsToAnswer > 0 ? "action" : openDeals === 0 ? "muted" : undefined,
      hint:
        dealsToAnswer > 0 ? `${dealsToAnswer} esperan tu respuesta` : "Operaciones que has abierto",
    },
    {
      label: "Ofertas",
      value: <CountUp value={openOffers} />,
      tone: openOffers > 0 ? "action" : "muted",
      hint: "Ofertas recibidas por tus jugadores pendientes de respuesta",
    },
    {
      label: "Ojeos",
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
  ];

  return (
    <header className="ct-club mk-head ct-reveal" style={{ ["--i" as string]: 0 }}>
      <div className="ct-club__identity">
        <div className="ct-club__crest">
          <TeamLogo teamName={team.name} leagueName={leagueNameOf(team.league)} size={60} />
        </div>
        <div className="min-w-0">
          <p className="ct-eyebrow">Mercado de fichajes</p>
          <h1 className="ct-club__name">{team.name}</h1>
          <p className="ct-club__meta">
            <span className="mk-status" data-state={state} role="status">
              {statusText}
            </span>
            <span>
              {[isMarketOpen ? windowLabel : null, season ? `Temporada ${season}` : null]
                .filter(Boolean)
                .join(" · ")}
            </span>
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
