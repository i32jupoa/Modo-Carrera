/**
 * Troceo por presupuesto de tiempo para la simulación de fondo (fase I-A).
 *
 * Antes los bucles async cedían cada N partidos fijos (100/200), así que en
 * una máquina lenta cada lote bloqueaba la UI mucho más que un frame y en
 * una rápida se cedía de más. Ahora se cede cuando se agota un presupuesto
 * de ~12 ms de trabajo síncrono, con progreso para la UI.
 *
 * No cambia resultados: el orden de proceso y la secuencia de RNG son los
 * mismos; solo se intercalan cesiones al navegador entre partidos.
 */

export type TimeBudget = {
  /** Llamar tras cada unidad de trabajo; cede si se agotó el presupuesto. */
  yieldIfNeeded: () => Promise<boolean>;
  /** Fuerza el reinicio del presupuesto (p. ej. tras una cesión externa). */
  reset: () => void;
};

function defaultYield(): Promise<void> {
  const scheduler = (globalThis as any).scheduler;
  if (scheduler && typeof scheduler.yield === "function") {
    return scheduler.yield();
  }
  return new Promise((resolve) => setTimeout(resolve, 0));
}

export function createTimeBudget(options?: {
  budgetMs?: number;
  now?: () => number;
  yieldControl?: () => Promise<void>;
  /** Comprobar el reloj cada N unidades (el reloj también cuesta). */
  checkEvery?: number;
}): TimeBudget {
  const budgetMs = Math.max(1, options?.budgetMs ?? 12);
  const now =
    options?.now ?? (() => (typeof performance !== "undefined" ? performance.now() : Date.now()));
  const yieldControl = options?.yieldControl ?? defaultYield;
  const checkEvery = Math.max(1, Math.floor(options?.checkEvery ?? 1));
  let sliceStart = now();
  let sinceCheck = 0;

  return {
    async yieldIfNeeded(): Promise<boolean> {
      sinceCheck += 1;
      if (sinceCheck < checkEvery) return false;
      sinceCheck = 0;
      if (now() - sliceStart < budgetMs) return false;
      await yieldControl();
      sliceStart = now();
      return true;
    },
    reset() {
      sliceStart = now();
      sinceCheck = 0;
    },
  };
}
