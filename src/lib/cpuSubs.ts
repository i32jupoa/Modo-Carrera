import type { Player } from "@/data/players";
import { moraleFormDelta } from "@/lib/moraleForm";

/**
 * Cambios CPU con criterio (2026-12-29).
 *
 * Antes los cambios se planeaban antes del partido sin mirar el marcador:
 * 1-5 por sorteo en fondo y los 2-3 primeros del banquillo en el vivo.
 * Ahora la decisión se toma en ventanas (58', 72', 83') con el marcador
 * —y el global si es vuelta decisiva— ya conocido: perdiendo tarde entra
 * ataque y se asume contra; ganando tarde entra cierre y baja el ritmo de
 * ambos; se protege al amonestado clave y al recién vuelto de lesión, se
 * retira al hundido de forma y se refuerza la banda por donde el rival ya
 * ha hecho daño (goles/asistencias de su extremo o interior de ese lado).
 * Sin fatiga CPU nueva: el efecto es postura + calidad del que entra.
 *
 * Tu plan manda al saltar (2026-12-30): si el equipo es del usuario
 * (`userPlan`, presión/ritmo guardados), su plan ancla la postura de los
 * tramos finales y el marcador solo puede moverla un paso, nunca al
 * extremo contrario. Con repliegue + ritmo pausado no se vuelca solo por
 * ir perdiendo (como mucho, equilibrado); con presión alta + ritmo alto
 * no cierra solo por ir ganando; ni siquiera en eliminatoria decisiva.
 * Si plan y marcador coinciden (presión alta perdiendo, repliegue
 * ganando) la reacción es la de siempre, y con bloque medio + ritmo
 * normal queda la reacción normal de sentido común. Quitar toda reacción
 * dejaba a tu equipo en desventaja frente a un rival que sí reacciona y
 * hacía que ni con presión alta apretaras al final perdiendo. Los cambios
 * siguen la postura resultante y se sigue protegiendo al amonestado y al
 * recién vuelto de lesión. La CPU rival reacciona al marcador como
 * siempre. En el vivo original decide Álvaro: esta ruta no se usa para
 * su equipo.
 */

export type CpuPosture = "attack" | "balanced" | "defend";

export type CpuSubDecision = {
  posture: CpuPosture;
  /** Multiplicador de xG propio en el tramo siguiente. */
  ownXg: number;
  /** Multiplicador de xG rival en el tramo siguiente (contra / cierre). */
  oppXg: number;
  reason: string;
  subs: Array<{ playerOut: Player; playerIn: Player; reason: string }>;
};

const ATTACK_POS = ["DC", "ED", "EI", "MCO"];
const WIDE_POS = ["ED", "EI", "MD", "MI"];
const DEF_POS = ["DFC", "LD", "LI", "MCD"];
const MID_POS = ["MCD", "MC", "MCO", "MD", "MI"];

const has = (p: Player, list: string[]) => (p.positions ?? []).some((x) => list.includes(x));
const isGk = (p: Player) => (p.positions ?? []).includes("GK");
const line = (p: Player) =>
  isGk(p) ? "GK" : has(p, DEF_POS) && !has(p, ATTACK_POS) ? "DEF" : has(p, ATTACK_POS) ? "FWD" : "MID";

export function cpuPostureFor(params: {
  minute: number;
  /** Diferencia de goles a favor en el partido. */
  scoreDiff: number;
  /** Diferencia en el global antes del partido (vuelta decisiva). */
  aggregateDiff?: number;
  /** Empate = prórroga/penaltis: empatar no basta del todo. */
  decisiveDraw?: boolean;
}): { posture: CpuPosture; intensity: number } {
  const diff = params.scoreDiff + (params.aggregateDiff ?? 0);
  const m = params.minute;
  if (diff < 0) {
    if (m >= 83) return { posture: "attack", intensity: diff <= -2 ? 1 : 0.85 };
    if (m >= 72) return { posture: "attack", intensity: diff <= -2 ? 0.9 : 0.65 };
    if (m >= 58 && diff <= -2) return { posture: "attack", intensity: 0.55 };
    return { posture: "balanced", intensity: 0.3 };
  }
  if (diff > 0) {
    if (m >= 83) return { posture: "defend", intensity: diff === 1 ? 0.9 : 0.7 };
    if (m >= 72) return { posture: "defend", intensity: diff === 1 ? 0.65 : 0.5 };
    if (m >= 58 && diff >= 2) return { posture: "defend", intensity: 0.35 };
    return { posture: "balanced", intensity: 0.25 };
  }
  if (params.decisiveDraw && m >= 83) return { posture: "attack", intensity: 0.45 };
  if (params.decisiveDraw && m >= 72) return { posture: "balanced", intensity: 0.4 };
  return { posture: "balanced", intensity: 0.2 };
}

export type UserPlan = {
  pressing: "high" | "mid" | "low";
  ballTempo: "high" | "normal" | "slow";
};

/** Postura que dicta el plan guardado del usuario, sin mirar el marcador. */
export function userPlanPosture(plan: UserPlan): CpuPosture {
  const score =
    (plan.pressing === "high" ? 1 : plan.pressing === "low" ? -1 : 0) +
    (plan.ballTempo === "high" ? 1 : plan.ballTempo === "slow" ? -1 : 0);
  return score >= 1 ? "attack" : score <= -1 ? "defend" : "balanced";
}

const userPlanReason = (plan: UserPlan) =>
  plan.pressing === "low" || plan.ballTempo === "slow"
    ? "Según tu plan: repliegue y ritmo pausado"
    : plan.pressing === "high" || plan.ballTempo === "high"
      ? "Según tu plan: presión alta y ritmo alto"
      : "Según tu plan guardado";

export function decideCpuSubs(params: {
  minute: number;
  scoreDiff: number;
  aggregateDiff?: number;
  decisiveDraw?: boolean;
  /** Equipo del usuario al saltar/simular: manda su plan, no el marcador. */
  userPlan?: UserPlan | null;
  active: Player[];
  bench: Player[];
  subsUsed: number;
  windowsUsed: number;
  maxSubs?: number;
  maxWindows?: number;
  bookedIds?: Set<string>;
  /** Banda por la que el rival ya hizo daño: "left" = su derecha ataca tu izquierda. */
  threatenedSide?: "left" | "right" | null;
  seedNoise?: (id: string) => number;
}): CpuSubDecision {
  const maxSubs = params.maxSubs ?? 5;
  const maxWindows = params.maxWindows ?? 3;
  const userPlan = params.userPlan ?? null;
  const cpu = cpuPostureFor(params);
  // Tu plan ancla: el marcador mueve la postura como mucho un paso desde
  // tu plan (repliegue perdiendo -> equilibrado, nunca volcarse; presión
  // alta ganando -> equilibrado, nunca cerrar).
  const ordinal = (p: CpuPosture) => (p === "attack" ? 2 : p === "defend" ? 0 : 1);
  const fromOrdinal = (n: number): CpuPosture => (n >= 2 ? "attack" : n <= 0 ? "defend" : "balanced");
  const posture = userPlan
    ? fromOrdinal(
        Math.max(
          ordinal(userPlanPosture(userPlan)) - 1,
          Math.min(ordinal(userPlanPosture(userPlan)) + 1, ordinal(cpu.posture)),
        ),
      )
    : cpu.posture;
  const intensity = cpu.intensity;
  const postureOwn =
    posture === "attack" ? 1 + 0.5 * intensity : posture === "defend" ? 1 - 0.2 * intensity : 1;
  const postureOpp =
    posture === "attack" ? 1 + 0.22 * intensity : posture === "defend" ? 1 - 0.24 * intensity : 1;
  const planAnchored = Boolean(userPlan && posture !== cpu.posture);
  const base: CpuSubDecision = {
    posture,
    ownXg: postureOwn,
    oppXg: postureOpp,
    reason:
      planAnchored && userPlan
        ? userPlanReason(userPlan)
        : "Piernas frescas sin cambiar el plan",
    subs: [],
  };
  if (params.subsUsed >= maxSubs || params.windowsUsed >= maxWindows) return base;
  const bench = params.bench.filter((p) => !isGk(p));
  // Orden del banquillo como preferencia entre parecidos (29-12-2026):
  // los 12 convocados existen al simular y quien va antes en la lista
  // entra antes si la calidad es parecida (hasta ~1,3 de media de ventaja
  // del primero sobre el duodécimo, nunca por encima de un clave claro).
  const benchOrder = new Map(params.bench.map((p, i) => [p.id, i]));
  const orderBonus = (p: Player) => Math.max(0, 11 - (benchOrder.get(p.id) ?? 11)) * 0.12;
  const active = params.active.filter((p) => !isGk(p));
  if (!bench.length || !active.length) return base;

  const diff = params.scoreDiff + (params.aggregateDiff ?? 0);
  const remaining = maxSubs - params.subsUsed;
  const windowsLeft = maxWindows - params.windowsUsed;
  let wanted =
    posture === "attack"
      ? params.minute >= 83
        ? Math.min(2, remaining)
        : params.minute >= 72
          ? 2
          : 1
      : posture === "defend"
        ? params.minute >= 83
          ? Math.min(2, remaining)
          : params.minute >= 72
            ? 1
            : 1
        : params.minute >= 83
          ? Math.min(1, remaining)
          : params.minute >= 72
            ? 1
            : 1;
  // Guardar una ventana para el tramo final si aún no estamos en él.
  if (params.minute < 83 && windowsLeft === 1 && posture === "balanced") wanted = 0;
  if (params.minute >= 83 && params.subsUsed >= 3 && Math.abs(diff) < 2) wanted = Math.min(wanted, 1);
  wanted = Math.min(wanted, remaining, bench.length, active.length);
  if (wanted <= 0) return base;

  const noise = params.seedNoise ?? (() => 0);
  const booked = params.bookedIds ?? new Set<string>();
  const form = (p: Player) => moraleFormDelta(p);
  const protect = (p: Player) =>
    (booked.has(p.id) ? 10 : 0) + ((p.relapseRisk ?? 0) > 0.01 ? 20 : 0);

  const outScore = (p: Player) => {
    // Menor = sale antes.
    let score = p.rating + form(p) * 1.5 - protect(p) + noise(p.id) * 1.2;
    if (posture === "attack") {
      if (line(p) === "DEF") score -= 7;
      else if (has(p, ["MCD"])) score -= 5;
      else if (line(p) === "FWD") score += 9; // no quites delanteros perdiendo
    } else if (posture === "defend") {
      if (line(p) === "FWD") score -= 7;
      else if (has(p, WIDE_POS)) score -= 3;
      else if (line(p) === "DEF") score += 9;
    } else {
      if (has(p, WIDE_POS)) score -= 2;
    }
    if (params.threatenedSide === "left" && has(p, ["LI", "MI"])) score -= 4;
    if (params.threatenedSide === "right" && has(p, ["LD", "MD"])) score -= 4;
    return score;
  };
  const inScore = (p: Player, out: Player) => {
    let score = p.rating + form(p) + noise(p.id) * 1.5 + orderBonus(p);
    if ((p.positions ?? []).some((x) => (out.positions ?? []).includes(x))) score += 4;
    else if (line(p) === line(out)) score += 2;
    if (posture === "attack") {
      if (has(p, ["DC"])) score += 8;
      else if (has(p, ["ED", "EI", "MCO"])) score += 6;
      else if (line(p) === "DEF") score -= 8;
    } else if (posture === "defend") {
      if (has(p, ["DFC", "MCD"])) score += 8;
      else if (has(p, ["LD", "LI", "MC"])) score += 5;
      else if (line(p) === "FWD") score -= 8;
    }
    if (params.threatenedSide === "left" && has(p, ["LI", "MI", "DFC"])) score += 5;
    if (params.threatenedSide === "right" && has(p, ["LD", "MD", "DFC"])) score += 5;
    return score;
  };

  const usedOut = new Set<string>();
  const usedIn = new Set<string>();
  const subs: CpuSubDecision["subs"] = [];
  for (let i = 0; i < wanted; i++) {
    const out = active
      .filter((p) => !usedOut.has(p.id))
      .sort((a, b) => outScore(a) - outScore(b))[0];
    if (!out) break;
    const inn = bench
      .filter((p) => !usedIn.has(p.id))
      .sort((a, b) => inScore(b, out) - inScore(a, out))[0];
    if (!inn) break;
    // En equilibrado no metas a alguien claramente peor sin motivo.
    if (
      posture === "balanced" &&
      inn.rating < out.rating - 7 &&
      protect(out) === 0 &&
      form(out) > -0.8
    )
      break;
    usedOut.add(out.id);
    usedIn.add(inn.id);
    const reason =
      (out.relapseRisk ?? 0) > 0.01
        ? "Protege al recién vuelto de lesión"
        : booked.has(out.id) && posture !== "attack"
          ? "Protege al amonestado"
          : planAnchored && userPlan
            ? userPlanReason(userPlan)
            : posture === "attack"
            ? diff < 0
              ? "Se vuelca a por el empate"
              : "Busca el gol que decide"
            : posture === "defend"
              ? "Cierra el partido"
              : params.threatenedSide
                ? "Refuerza la banda castigada"
                : "Piernas frescas";
    subs.push({ playerOut: out, playerIn: inn, reason });
  }
  if (!subs.length) return base;

  const quality =
    subs.reduce((s, x) => s + (x.playerIn.rating - x.playerOut.rating), 0) / subs.length;
  const qualityFactor = Math.max(-0.04, Math.min(0.04, quality * 0.006));
  let ownXg = postureOwn * (1 + qualityFactor);
  let oppXg = postureOpp * (1 - qualityFactor * 0.5);
  if (posture === "balanced") {
    ownXg *= 1.02;
    oppXg *= 0.995;
  }
  return {
    posture,
    ownXg,
    oppXg,
    reason: subs[0].reason,
    subs,
  };
}
