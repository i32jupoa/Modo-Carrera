import type { GameSettings } from "@/lib/gameSettings";

/**
 * Puente UI de los ajustes (fase J, parte C): aplica el tamaño de texto
 * sobre la raíz del documento y avisa al resto de la app (la raíz escucha
 * el evento para reaplicar texto y tutorial sin recargar).
 * El contrato de datos vive en `@/lib/gameSettings` (otro agente).
 */
export const SETTINGS_CHANGED_EVENT = "modo-carrera:settings-changed";

export function applyTextSize(textSize: GameSettings["textSize"] | undefined): void {
  if (typeof document === "undefined") return;
  const value = textSize === "grande" ? "grande" : "normal";
  document.documentElement.dataset.textSize = value;
  document.documentElement.classList.toggle("text-size-grande", value === "grande");
}

export function dispatchSettingsChanged(settings: GameSettings): void {
  applyTextSize(settings.textSize);
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<GameSettings>(SETTINGS_CHANGED_EVENT, { detail: settings }));
}
