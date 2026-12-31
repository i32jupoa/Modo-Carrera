/**
 * Lesiones y recuperación con más sentido (2026-12-28).
 *
 * Auditoría previa: la duración se sorteaba independiente del tipo
 * (una fractura podía durar 7 días y una contractura 180), siempre en
 * escalones exactos 7/14/30/60/90/120/150/180, sin gravedad ni riesgo
 * en el parte, y al llegar la fecha de vuelta el jugador rendía al
 * 100 % en el primer minuto. Medido antes (Monte Carlo, liga de 20):
 * 10,8 lesiones/equipo/temporada, 23,0 días de media, 248 días
 * perdidos por equipo y temporada.
 *
 * Diseño: perfiles con rango de duración coherente por tipo (misma
 * frecuencia global), gravedad derivada de la duración, vuelta gradual
 * tras lesión de 21+ días (penalización acotada de media efectiva que
 * se recupera con minutos jugados y, más despacio, con el paso de los
 * días) y riesgo de recaída si se le mete de golpe. Sin bajada
 * permanente: con los minutos de rodaje cumplidos, delta = 0 exacto.
 * Saves antiguos: la fecha de vuelta se conserva tal cual; sin
 * `recoveryMinutes` se asume 0 y el progreso por tiempo evita un
 * castigo sorpresa a quien volvió hace semanas.
 */

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, value));

export type InjurySeverity = "leve" | "moderada" | "grave" | "muy grave";

export function injurySeverity(durationDays: number | null | undefined): InjurySeverity {
  const days = Number(durationDays) || 0;
  if (days <= 14) return "leve";
  if (days <= 45) return "moderada";
  if (days <= 90) return "grave";
  return "muy grave";
}

export function injurySeverityLabel(durationDays: number | null | undefined): string {
  const severity = injurySeverity(durationDays);
  return severity === "muy grave" ? "Muy grave" : severity[0].toUpperCase() + severity.slice(1);
}

export type RecoveryInput = {
  injuredUntilDate?: string | null;
  injuryDurationDays?: number | null;
  /** Minutos jugados desde el alta (ausente en saves antiguos = 0). */
  recoveryMinutes?: number | null;
};

export type RecoveryState = {
  phase: "injured" | "returning" | "fit";
  daysRemaining: number;
  daysSinceReturn: number;
  /** Penalización de media efectiva (<= 0); 0 exacto cuando está a tope. */
  delta: number;
  /** Probabilidad de recaída si juega ~90 minutos en este estado. */
  relapseRisk: number;
  /** Minutos de rodaje que necesita para estar a tope (0 si no aplica). */
  neededMinutes: number;
  /** Progreso de la vuelta, 0..1 (1 = a tope). */
  progress: number;
  label: string;
  advice: string;
};

const FIT: RecoveryState = {
  phase: "fit",
  daysRemaining: 0,
  daysSinceReturn: 0,
  delta: 0,
  relapseRisk: 0,
  neededMinutes: 0,
  progress: 1,
  label: "A tope",
  advice: "",
};

function dayDiff(fromIso: string, toIso: string): number | null {
  const from = Date.parse(`${fromIso}T00:00:00Z`);
  const to = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  return Math.round((to - from) / 86400000);
}

/** Minutos de rodaje para recuperar el ritmo tras una baja de `days`. */
export function recoveryNeededMinutes(durationDays: number): number {
  if (durationDays < 21) return 0;
  return Math.round(clamp(durationDays * 4, 180, 540));
}

/** Penalización máxima de media efectiva justo al volver. */
export function recoveryMaxPenalty(durationDays: number): number {
  if (durationDays < 21) return 0;
  return clamp(0.8 + durationDays / 45, 1.2, 3.0);
}

export function recoveryState(
  input: RecoveryInput | null | undefined,
  currentDate: string | null | undefined,
): RecoveryState {
  const until = input?.injuredUntilDate;
  const duration = Number(input?.injuryDurationDays) || 0;
  if (!until || !currentDate || duration <= 0) return FIT;
  const diff = dayDiff(currentDate, until);
  if (diff === null) return FIT;

  if (diff > 0) {
    return {
      phase: "injured",
      daysRemaining: diff,
      daysSinceReturn: 0,
      delta: 0,
      relapseRisk: 0,
      neededMinutes: recoveryNeededMinutes(duration),
      progress: clamp(1 - diff / duration, 0, 1),
      label: `De baja · ${injurySeverityLabel(duration).toLowerCase()}`,
      advice:
        duration >= 21
          ? "Al volver necesitará minutos de rodaje: no estará a tope el primer día."
          : "Baja corta: al volver estará prácticamente a tope.",
    };
  }

  const daysSinceReturn = -diff;
  const neededMinutes = recoveryNeededMinutes(duration);
  if (neededMinutes === 0) {
    // Baja corta: solo unos días de precaución con riesgo mínimo.
    const relapseRisk = daysSinceReturn <= 7 ? 0.02 * (1 - daysSinceReturn / 8) : 0;
    return {
      ...FIT,
      phase: relapseRisk > 0 ? "returning" : "fit",
      daysSinceReturn,
      relapseRisk,
      label: relapseRisk > 0 ? "Recién recuperado" : "A tope",
      advice: relapseRisk > 0 ? "Viene de una baja corta: riesgo mínimo de recaída." : "",
    };
  }

  const minutes = Math.max(0, Number(input?.recoveryMinutes) || 0);
  const minutesProgress = clamp(minutes / neededMinutes, 0, 1);
  // Sin jugar también se recupera, pero más despacio: a las 6 semanas
  // del alta el ritmo ya no debería castigar aunque no haya jugado.
  const timeProgress = clamp(daysSinceReturn / 42, 0, 1) * 0.9;
  const progress = Math.max(minutesProgress, timeProgress);
  if (progress >= 1) return { ...FIT, daysSinceReturn, neededMinutes };

  const delta = -recoveryMaxPenalty(duration) * (1 - progress);
  const severityFactor = duration > 90 ? 1.25 : duration > 45 ? 1.1 : 1;
  const relapseRisk = clamp(0.16 * Math.pow(1 - progress, 1.5) * severityFactor, 0, 0.22);
  const riskPct = Math.round(relapseRisk * 100);
  return {
    phase: "returning",
    daysRemaining: 0,
    daysSinceReturn,
    delta,
    relapseRisk,
    neededMinutes,
    progress,
    label: "En vuelta gradual",
    advice: `Le falta ritmo (${delta.toFixed(1)} de media). Si juega 90 minutos ahora, riesgo de recaída de un ${riskPct} %. Mejor darle minutos poco a poco.`,
  };
}

/**
 * Riesgo de recaída prorrateado por los minutos que va a jugar.
 * `relapseRisk` está cotizado para ~90 minutos; antes se aplicaba
 * entero aunque el jugador entrara en el 80' o saliera en el 60', así
 * que darle minutos poco a poco no protegía como anuncia el parte.
 * Composición por minuto: 10' ≈ 1/9 del riesgo, 45' ≈ la mitad,
 * 90' = el riesgo cotizado exacto.
 */
export function relapseRiskForMinutes(risk90: number, minutes: number): number {
  const risk = clamp(Number(risk90) || 0, 0, 1);
  const played = clamp(Number(minutes) || 0, 0, 130);
  if (risk <= 0 || played <= 0) return 0;
  return 1 - Math.pow(1 - risk, played / 90);
}

/**
 * Duración de una recaída: misma zona, normalmente algo más corta que
 * la lesión original pero nunca un susto de dos días.
 */
export function relapseDurationDays(originalDays: number, roll: number): number {
  const original = Math.max(7, Number(originalDays) || 21);
  return Math.round(clamp(original * (0.5 + clamp(roll, 0, 1) * 0.4), 10, 180));
}
