import { useTransferMarket } from "@/hooks/useTransferMarket";
import { Lock, Unlock } from "lucide-react";

const capitalizeFirst = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Estado del mercado de fichajes.
 * - "default": la franja de siempre (pantalla de fichajes).
 * - "desk": una nota de papel con cinta y sello, a juego con el calendario de sobremesa.
 */
export function MarketStatusBanner({
  className = "",
  variant = "default",
}: {
  className?: string;
  variant?: "default" | "desk";
}) {
  const { isMarketOpen, windowLabel, formattedDate } = useTransferMarket();

  if (variant === "desk") {
    return (
      <div
        role="status"
        className={`dc-memo ${className}`}
        data-state={isMarketOpen ? "open" : "closed"}
        aria-label={`${isMarketOpen ? "Mercado abierto" : "Mercado cerrado"}. ${formattedDate}. ${
          windowLabel || "Fuera de ventana de fichajes"
        }`}
      >
        <span className="dc-memo__tape dc-memo__tape--l" aria-hidden="true" />
        <span className="dc-memo__tape dc-memo__tape--r" aria-hidden="true" />
        <span className="dc-memo__icon" aria-hidden="true">
          {isMarketOpen ? <Unlock /> : <Lock />}
        </span>
        <div className="dc-memo__body" aria-hidden="true">
          <p className="dc-memo__kicker">Mercado de fichajes</p>
          <p className="dc-memo__title">{windowLabel || "Fuera de ventana"}</p>
          <p className="dc-memo__date">{capitalizeFirst(formattedDate)}</p>
        </div>
        <span className="dc-memo__stamp" aria-hidden="true">
          {isMarketOpen ? "Abierto" : "Cerrado"}
        </span>
      </div>
    );
  }

  return (
    <div
      role="status"
      className={`rounded-lg border-2 px-4 py-3 flex items-center gap-3 ${
        isMarketOpen
          ? "border-green-500/60 bg-green-500/15 text-green-100"
          : "border-red-500/60 bg-red-500/15 text-red-100"
      } ${className}`}
    >
      {isMarketOpen ? (
        <Unlock className="h-5 w-5 shrink-0 text-green-400" />
      ) : (
        <Lock className="h-5 w-5 shrink-0 text-red-400" />
      )}
      <div className="min-w-0 flex-1">
        <p className="font-black text-sm tracking-wide uppercase">
          {isMarketOpen ? "Mercado abierto" : "Mercado cerrado"}
        </p>
        <p className="text-xs opacity-90 mt-0.5 capitalize">
          {formattedDate}
          {windowLabel ? ` · ${windowLabel}` : " · Fuera de ventana de fichajes"}
        </p>
      </div>
    </div>
  );
}
