import { useEffect, useState } from "react";
import { ChevronDown, PieChart, SlidersHorizontal } from "lucide-react";
import { Slider } from "@/components/ui/slider";
import { formatMoney } from "./marketUtils";

const OPEN_KEY = "market.budget.adjust";

/**
 * Reparto del presupuesto total: una barra con lo comprometido en salarios,
 * el margen salarial libre y el dinero de fichajes. El ajuste del reparto es
 * una opción de configuración y queda plegado hasta que se pide.
 */
export function MarketBudgetCard({
  total,
  wageBudget,
  wageBill,
  transferBudget,
  range,
  onWageBudget,
}: {
  total: number;
  wageBudget: number;
  wageBill: number;
  transferBudget: number;
  range: { min: number; max: number };
  onWageBudget: (value: number) => void;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    try {
      setOpen(window.localStorage.getItem(OPEN_KEY) === "1");
    } catch {
      /* preferencia visual: si falla, el panel queda plegado */
    }
  }, []);
  const toggle = () => {
    setOpen((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(OPEN_KEY, next ? "1" : "0");
      } catch {
        /* nada */
      }
      return next;
    });
  };

  const safeTotal = Math.max(1, total);
  const committed = Math.max(0, Math.min(wageBill, wageBudget));
  const room = Math.max(0, wageBudget - wageBill);
  const wagePct = total > 0 ? (Math.min(wageBudget, total) / total) * 100 : 0;
  const pct = (value: number) => `${Math.max(0, (value / safeTotal) * 100)}%`;
  const sliderValue = Math.min(range.max, Math.max(range.min, wageBudget));

  return (
    <section
      className="ct-card mk-budget-card ct-reveal"
      style={{ ["--i" as string]: 1 }}
      aria-labelledby="mk-budget-title"
    >
      <div className="ct-card__head">
        <div className="ct-card__title-wrap">
          <span className="ct-card__icon" aria-hidden="true">
            <PieChart className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <h2 id="mk-budget-title" className="ct-card__title">
              Presupuesto del club
            </h2>
            <p className="ct-card__subtitle">
              Lo que queda para fichar y el margen que tienes para nuevos salarios.
            </p>
          </div>
        </div>
        <div className="ct-card__action mk-budget__total">
          <span className="ct-label">Presupuesto total</span>
          <b>{formatMoney(total)}</b>
        </div>
      </div>

      <div className="ct-card__body">
        <div
          className="mk-split"
          role="img"
          aria-label={`Salarios comprometidos ${formatMoney(committed)}, margen salarial ${formatMoney(room)}, fichajes ${formatMoney(transferBudget)}`}
        >
          <span data-seg="committed" style={{ flexBasis: pct(committed) }} />
          <span data-seg="room" style={{ flexBasis: pct(room) }} />
          <span data-seg="transfer" style={{ flexBasis: pct(transferBudget) }} />
        </div>
        <ul className="mk-legend">
          <li>
            <span data-seg="committed">Salarios comprometidos</span>
            <b>{formatMoney(wageBill)}</b>
            <small>Masa salarial de la plantilla al año</small>
          </li>
          <li>
            <span data-seg="room">Margen salarial</span>
            <b>{formatMoney(room)}</b>
            <small>De {formatMoney(wageBudget)} reservados a salarios</small>
          </li>
          <li>
            <span data-seg="transfer">Fichajes</span>
            <b>{formatMoney(transferBudget)}</b>
            <small>Traspasos, primas y cláusulas</small>
          </li>
        </ul>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            className="ct-btn ct-btn--ghost ct-btn--sm"
            onClick={toggle}
            aria-expanded={open}
            aria-controls="mk-budget-adjust"
          >
            <SlidersHorizontal className="h-3.5 w-3.5" aria-hidden="true" />
            Ajustar reparto
            <ChevronDown
              className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`}
              aria-hidden="true"
            />
          </button>
          <span className="ct-label" style={{ letterSpacing: "0.06em" }}>
            {wagePct.toLocaleString("es-ES", { maximumFractionDigits: 1 })}% del total para salarios
          </span>
        </div>

        {open && (
          <div id="mk-budget-adjust" className="mk-adjust">
            <div className="mk-adjust__head">
              <span>Reserva para salarios</span>
              <b>{formatMoney(wageBudget)}</b>
            </div>
            <Slider
              value={[sliderValue]}
              min={range.min}
              max={range.max}
              step={250_000}
              onValueChange={(values) => onWageBudget(Math.min(values[0] ?? wageBudget, total))}
              aria-label="Reparto del presupuesto entre salarios y fichajes"
              className="mk-slider"
            />
            <div className="mk-adjust__ends">
              <span>← Más dinero para fichajes</span>
              <span>Más margen salarial →</span>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
