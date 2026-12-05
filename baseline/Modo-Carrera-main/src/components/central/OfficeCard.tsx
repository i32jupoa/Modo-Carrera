import { Link } from "@tanstack/react-router";
import { Briefcase, ChevronRight, Target } from "lucide-react";
import { overall, type Team } from "@/data/teams";
import { getTeamCategory, getTeamObjectives } from "@/lib/utils";
import { usePlayersStore } from "@/store/playersStore";
import { CentralCard } from "./CentralCard";
import { formatMoney } from "./centralUtils";

/**
 * "El despacho": lo que la directiva espera de la temporada y cómo están
 * las cuentas y la plantilla.
 */
export function OfficeCard({ team }: { team: Team }) {
  const budget = usePlayersStore((s) => s.budget);
  const wageBudget = usePlayersStore((s) => s.wageBudget);
  const squad = usePlayersStore((s) => s.getSimSquad)(team.id);

  const objectives = getTeamObjectives(overall(team), getTeamCategory(team));
  const avg = squad.length
    ? Math.round(squad.reduce((sum, p) => sum + (p.rating || 0), 0) / squad.length)
    : 0;
  // Mismo reparto que la pantalla de mercado: total = fichajes + presupuesto salarial.
  const transferBudget = Math.max(0, budget - wageBudget);
  const wageShare = budget > 0 ? Math.round((Math.min(wageBudget, budget) / budget) * 100) : 0;

  return (
    <CentralCard
      icon={Briefcase}
      title="El despacho"
      subtitle="Directiva, cuentas y plantilla"
      className="ct-reveal"
      style={{ ["--i" as string]: 6 }}
    >
      <div className="ct-office">
        <div>
          <p className="ct-label ct-office__heading">
            <Target className="h-3.5 w-3.5" aria-hidden="true" /> Objetivos de la directiva
          </p>
          <ol className="ct-office__goals">
            {objectives.map((goal, index) => (
              <li key={goal}>
                <span className="ct-office__goal-num">{index + 1}</span>
                {goal}
              </li>
            ))}
          </ol>
        </div>

        <dl className="ct-office__figures">
          <div>
            <dt>Fichajes</dt>
            <dd>{formatMoney(transferBudget)}</dd>
          </div>
          <div>
            <dt>Plantilla</dt>
            <dd>
              {squad.length} <small>jugadores · media {avg}</small>
            </dd>
          </div>
          {budget > 0 && (
            <div className="ct-office__wide">
              <dt>
                Presupuesto total <span>{formatMoney(budget)}</span>
              </dt>
              <dd
                className="ct-meter ct-meter--split"
                aria-label={`${100 - wageShare}% fichajes, ${wageShare}% salarios`}
              >
                <span style={{ width: `${100 - wageShare}%` }} />
              </dd>
              <p className="ct-office__split">
                <span>Fichajes {100 - wageShare}%</span>
                <span>
                  Salarios {wageShare}% · {formatMoney(wageBudget)}
                </span>
              </p>
            </div>
          )}
        </dl>

        <Link to="/transfers" search={{ q: "" }} className="ct-link">
          Ir al mercado <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
    </CentralCard>
  );
}
