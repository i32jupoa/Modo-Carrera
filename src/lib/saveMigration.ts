/**
 * Migración de partidas anteriores a la retirada de Ajustes/Tutorial.
 *
 * El nombre de mánager se conserva como campo propio de la carrera. Todo
 * lo demás que vivía en `settings` (dificultad de simulación/mercado,
 * velocidad inicial, tamaño de texto y estado del tutorial) se descarta:
 * ya no existe ninguna forma de cambiar la dificultad.
 */
export function stripLegacySettings(save: Record<string, unknown>): boolean {
  const legacy =
    save.settings && typeof save.settings === "object" && !Array.isArray(save.settings)
      ? (save.settings as Record<string, unknown>)
      : null;
  const currentName = typeof save.managerName === "string" ? save.managerName.trim() : "";
  const legacyName =
    legacy && typeof legacy.managerName === "string" ? legacy.managerName.trim() : "";
  const managerName = (currentName || legacyName).slice(0, 40);

  let changed = false;
  if (save.managerName !== managerName) {
    save.managerName = managerName;
    changed = true;
  }
  if ("settings" in save) {
    delete save.settings;
    changed = true;
  }
  // Vida del club retirada el 2026-12-31 (directiva/prensa/entrenamiento/
  // afición): un save antiguo lo trae y se descarta sin usarlo.
  if ("clubLife" in save) {
    delete save.clubLife;
    changed = true;
  }
  return changed;
}
