import { clamp } from "./random";
import { WAGE_RULES } from "./constants";

/** Suelo salarial interpolado por OVR (anclas en WAGE_RULES.ovrWageFloor). */
function ovrWageFloor(ovr: number): number {
  const anchors = WAGE_RULES.ovrWageFloor;
  if (ovr <= anchors[0][0]) return anchors[0][1];
  for (let i = 1; i < anchors.length; i += 1) {
    const [x1, y1] = anchors[i - 1];
    const [x2, y2] = anchors[i];
    if (ovr <= x2) return y1 + ((y2 - y1) * (ovr - x1)) / (x2 - x1);
  }
  return anchors[anchors.length - 1][1];
}

/**
 * Salario bruto anual estimado para un jugador.
 *
 * Fase K (P1-7): la ficha ya no deriva solo del valor de mercado. Un suelo
 * por OVR evita que el 52 % del mundo cobre el mínimo exacto y que una
 * estrella veterana (valor bajo por edad) salga casi gratis, y un factor
 * por liga refleja que Arabia/MLS/Turquía pagan por encima de su valor de
 * reventa. Sin liga conocida el factor es 1 (cantera, pools, estimaciones).
 */
export function estimateAnnualWage(value: number, age: number, ovr: number, leagueId = ""): number {
  const millionValue = Math.max(0, value) / 1_000_000;
  const elitePremium = clamp((ovr - 82) / 12, 0, 1) * 0.035;
  const ageAdjustment = age >= 30 ? 0.95 : age <= 22 ? 0.93 : 1;
  const wageRate = (0.095 + elitePremium) * ageAdjustment;
  const leagueFactor = WAGE_RULES.leagueWageFactor[String(leagueId ?? "").toLowerCase()] ?? 1;
  const floor = ovrWageFloor(ovr) * leagueFactor;
  const ceiling =
    (ovr >= 90 ? 45_000_000 : ovr >= 85 ? 28_000_000 : 14_000_000) * Math.min(leagueFactor, 1.5);
  return Math.round(
    clamp(
      Math.max(millionValue * wageRate * 1_000_000 * leagueFactor, floor),
      floor,
      Math.max(floor, ceiling),
    ),
  );
}
