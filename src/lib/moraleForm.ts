/**
 * Moral y forma con efecto real (2026-12-27).
 *
 * Auditoría previa: `Player.morale` (satisfacción 0-100, inicial 70) y
 * `Player.formHistory` (últimas notas 1-10) existían y se mostraban en
 * plantilla/ficha, pero el motor no los leía en ningún sitio:
 * `effectivePlayerRating` era media × energía, las notas de partido no
 * los incluían y el once CPU se elegía solo por media. Efecto medido
 * antes: exactamente cero (mismo xG/peso goleador/nota con moral 95 y
 * forma 8,5 que con moral 30 y forma 5,0).
 *
 * Diseño: un único ajuste acotado en puntos de media efectiva.
 * - Neutro exacto: moral 70 y forma 6,5 (o sin historial) = 0, así la
 *   calibración de realismo de arranque no se mueve.
 * - Forma: media ponderada de las últimas 5 notas (la última pesa más),
 *   encogida por tamaño de muestra para que un solo partidazo no dispare.
 * - Moral: desviación sobre 70, saturada.
 * - Tope conjunto ±1,6 de media: se nota (un once entero en racha vale
 *   ~+1,3 y uno hundido ~-1,3) sin convertir la racha en otra liga.
 * La evolución NO lee esto directamente (ya premia el rendimiento que
 * genera la forma); solo le llega vía notas, sin doble conteo de media.
 */

export const MORALE_NEUTRAL = 70;
export const FORM_NEUTRAL_RATING = 6.5;
export const MORALE_FORM_MAX_DELTA = 1.6;

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

export type MoraleFormInput = {
  morale?: number | null;
  formHistory?: readonly number[] | null;
};

/** Media ponderada de las últimas 5 notas; null si no hay historial. */
export function recentFormAverage(
  formHistory?: readonly number[] | null,
): { average: number; matches: number } | null {
  const ratings = (formHistory ?? [])
    .map(Number)
    .filter((value) => Number.isFinite(value) && value > 0)
    .slice(-5);
  if (!ratings.length) return null;
  // La nota más reciente pesa más: pesos crecientes hacia el final.
  let weighted = 0;
  let weights = 0;
  ratings.forEach((rating, index) => {
    const weight = 0.6 + index * 0.2;
    weighted += rating * weight;
    weights += weight;
  });
  return { average: weighted / weights, matches: ratings.length };
}

/**
 * Ajuste de media efectiva por moral+forma, en [-1,6, +1,6].
 * Valores ausentes o corruptos (save antiguo) = neutro, sin ventaja.
 */
// Caché por identidad del jugador: el motor pide la media efectiva del
// mismo once muchas veces por partido (xG, líneas, goleadores, matriz de
// once CPU) y recalcular la forma en cada llamada frenaba el avance de
// días. Se invalida sola si cambian moral o historial del objeto.
const deltaCache = new WeakMap<object, { morale: unknown; formHistory: unknown; delta: number }>();

export function moraleFormDelta(input: MoraleFormInput | null | undefined): number {
  if (!input) return 0;
  const cached = deltaCache.get(input);
  if (cached && cached.morale === input.morale && cached.formHistory === input.formHistory) {
    return cached.delta;
  }
  const delta = computeMoraleFormDelta(input);
  deltaCache.set(input, { morale: input.morale, formHistory: input.formHistory, delta });
  return delta;
}

function computeMoraleFormDelta(input: MoraleFormInput): number {

  const form = recentFormAverage(input.formHistory);
  let formPart = 0;
  if (form) {
    const deviation = clamp(form.average - FORM_NEUTRAL_RATING, -1.4, 1.4);
    const sampleShrink = form.matches / (form.matches + 2);
    formPart = deviation * 0.85 * sampleShrink;
  }

  const morale = Number(input.morale);
  const moralePart = Number.isFinite(morale)
    ? clamp((clamp(morale, 0, 100) - MORALE_NEUTRAL) / 30, -1.2, 1) * 0.65
    : 0;

  return clamp(formPart + moralePart, -MORALE_FORM_MAX_DELTA, MORALE_FORM_MAX_DELTA);
}

/** Etiqueta en palabras claras para plantilla/ficha/alineación. */
export function moraleFormLabel(input: MoraleFormInput | null | undefined): string {
  const delta = moraleFormDelta(input);
  if (delta >= 0.75) return "En racha";
  if (delta >= 0.3) return "Con confianza";
  if (delta > -0.3) return "Normal";
  if (delta > -0.75) return "Sin confianza";
  return "Hundido";
}

/**
 * Dinámica de moral tras un partido para jugadores CPU (el equipo del
 * usuario usa satisfaction.ts, que además mira rol/promesas; ambos
 * comparten decaimiento hacia neutro y tope por partido).
 * Sin espirales: cada partido la moral se acerca un 10 % a 70 antes de
 * sumar el efecto del partido, y el cambio total se acota a [-8, +8].
 */
export function nextMoraleAfterMatch(
  current: number | null | undefined,
  outcome: {
    minutes: number;
    rating?: number | null;
    goals?: number;
    assists?: number;
    result: "win" | "draw" | "loss";
    injured?: boolean;
  },
): number {
  const before = Number.isFinite(Number(current))
    ? clamp(Number(current), 0, 100)
    : MORALE_NEUTRAL;
  const decay = (MORALE_NEUTRAL - before) * 0.1;
  const minutes = Math.max(0, Number(outcome.minutes) || 0);
  let delta = decay;
  if (minutes > 0) {
    const minuteShare = Math.min(1, minutes / 90);
    delta +=
      (outcome.result === "win" ? 1.5 : outcome.result === "loss" ? -1.2 : 0.3) * minuteShare;
    const rating = Number(outcome.rating);
    if (Number.isFinite(rating) && rating > 0) {
      delta += clamp((rating - FORM_NEUTRAL_RATING) * 1.4, -2.5, 3.5) * minuteShare;
    }
    delta += Math.min(3, Math.max(0, outcome.goals ?? 0)) * 1.2;
    delta += Math.min(3, Math.max(0, outcome.assists ?? 0)) * 0.7;
    if (outcome.injured) delta -= 2;
  } else {
    // Banquillo prolongado: gota a gota, no desplome en un partido.
    delta -= 1;
  }
  return Math.round(clamp(before + clamp(delta, -8, 8), 0, 100));
}
