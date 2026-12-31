import { useEffect } from "react";
import { usePlayersStore } from "@/store/playersStore";
import { RAW_CATALOG, isCatalogLoaded } from "@/data/catalog";

/**
 * Fase I-B: el detalle del catálogo se carga bajo demanda al entrar a
 * jugar. `init()` dispara esa carga y solo marca `loaded` cuando los
 * chunks ya están en memoria; hasta entonces `loading` es true y las
 * pantallas muestran su estado de carga. El menú principal no depende de
 * esto: equipos y ligas salen del índice ligero síncrono.
 */
export function usePlayersReady(enabled = true) {
  const loaded = usePlayersStore((s) => s.loaded);
  const init = usePlayersStore((s) => s.init);

  // Listo solo con registros reales en memoria: ni el tamaño del índice
  // ligero ni un `loaded` restaurado de un snapshot valen si el detalle
  // del catálogo aún no ha llegado (o llegó vacío).
  const ready = loaded && isCatalogLoaded() && RAW_CATALOG.length > 0;

  useEffect(() => {
    if (enabled && !ready) init();
  }, [enabled, ready, init]);
  return {
    ready,
    loading: !ready,
  };
}

export function PlayersLoading({ message = "Cargando datos…" }: { message?: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 gap-3">
      <div className="h-8 w-8 rounded-full border-2 border-primary border-t-transparent animate-spin" />
      <p className="text-sm text-muted-foreground animate-pulse">{message}</p>
    </div>
  );
}
