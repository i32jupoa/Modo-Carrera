import { lazy, Suspense } from "react";
import type { PlayerDetailDialogProps } from "./PlayerDetailDialog";

// Carga rápida (2026-12-30): la ficha completa (con la gráfica de
// evolución/recharts, ~414 KB) solo se descarga al abrirla, no al entrar
// a Plantilla, Mercado, Goleadores, Cantera o Equipos. Mientras llega el
// chunk no se pinta nada: la ficha se abre en cuanto está, sin cambiar
// su contenido.
const Inner = lazy(() =>
  import("./PlayerDetailDialog").then((m) => ({ default: m.PlayerDetailDialog })),
);

export function PlayerDetailDialog(props: PlayerDetailDialogProps) {
  if (!props.open) return null;
  return (
    <Suspense fallback={null}>
      <Inner {...props} />
    </Suspense>
  );
}
