/**
 * Fase M: valor de mercado, presupuesto inicial y formato de euros,
 * extraídos tal cual de `playersStore.ts` (4.780 líneas). Funciones puras
 * sobre la ficha del jugador; `playersStore` las re-exporta para que los
 * importadores no cambien. Sin cambios de comportamiento.
 */
import { marketValueFor, type Position } from "@/data/players";
import { findTeamStrict, leagueIdFromName, teamById } from "@/data/teams";
import { getClubProfile, estimateFinancialPower } from "@/lib/transfers/ClubStrategy";
import { initialBudget as computeClubInitialBudget } from "@/lib/transfers/BudgetManager";
import type { ClubProfile } from "@/lib/transfers/types";
import type { FcPlayer } from "@/store/playersStoreTypes";

export function marketValueMillions(
  ovr: number,
  age: number,
  pos = "MID",
  teamId = "",
  leagueId = "",
  isStar = false,
  teamAvgRating = 75,
  potential?: number,
): number {
  const result = marketValueFor(
    ovr,
    age,
    pos,
    teamId,
    leagueId,
    0,
    0,
    0,
    isStar,
    teamAvgRating,
    undefined,
    undefined,
    potential,
  );

  return result.value;
}

export function marketValueEuros(
  fc: FcPlayer,
  teamId = "",
  leagueId = "",
  teamAvgRating?: number,
): number {
  // Las partidas antiguas pueden contener un id de jugador que ya no existe
  // en la base actual. El valor de mercado no debe romper el avance del día
  // por un registro inválido.
  if (!fc) return 0;

  const ovr = Number(fc.OVR);
  const age = Number(fc.Age);
  if (!Number.isFinite(ovr) || !Number.isFinite(age)) return 0;

  const isStar = ovr >= 82;

  try {
    // Muchas pantallas consultan marketValueEuros(player) sin pasar el club.
    // Resolverlo desde la ficha evita que jugadores de Segunda o equipos
    // modestos se valoren como agentes libres o como un club medio genérico.
    const resolvedTeamId =
      teamId || (fc.Team ? (findTeamStrict(fc.Team, fc.League || undefined)?.id ?? "") : "");
    let resolvedTeam: ReturnType<typeof teamById> | undefined;
    if (resolvedTeamId) {
      const candidate = teamById(resolvedTeamId);
      if (candidate.id.toLowerCase() === resolvedTeamId.toLowerCase()) resolvedTeam = candidate;
    }
    const effectiveLeagueId = leagueId || resolvedTeam?.league || leagueIdFromName(fc.League || "");
    const effectiveTeamAverage = Number.isFinite(teamAvgRating)
      ? Number(teamAvgRating)
      : resolvedTeam
        ? (resolvedTeam.att + resolvedTeam.mid + resolvedTeam.def) / 3
        : 75;

    return Math.round(
      marketValueMillions(
        ovr,
        age,
        fc.Position,
        resolvedTeamId,
        effectiveLeagueId,
        isStar,
        effectiveTeamAverage,
        fc.potential,
      ) * 1_000_000,
    );
  } catch (err) {
    console.warn("[marketValueEuros] registro inválido; usando 0:", err);
    return 0;
  }
}

export function teamInitialBudget(avgOvr: number, leagueId = "", clubId = ""): number {
  // Misma fórmula que usan los clubes IA (ver BudgetManager.initialBudget):
  // un club vale lo mismo lo controle la IA o el usuario. Antes esta función
  // tenía su propia interpolación piecewise ajena al resto del mercado, y por
  // tanto un mismo club podía arrancar con presupuestos distintos según quién
  // lo llevara.
  if (clubId) {
    return computeClubInitialBudget(getClubProfile(clubId));
  }

  // Fallback si no se conoce el clubId: perfil aproximado a partir de la
  // media del equipo y el peso real de su liga (misma tabla que usa
  // ClubStrategy para cualquier club), en vez de una fórmula aparte.
  const financialPower = estimateFinancialPower(avgOvr, leagueId);
  return computeClubInitialBudget({ clubId: "", leagueId, financialPower } as ClubProfile);
}

export function formatEuro(amount: number): string {
  const safe = Number.isFinite(amount) ? amount : 0;
  if (Math.abs(safe) >= 1_000_000) {
    return `€${(safe / 1_000_000).toFixed(2)}M`;
  }

  if (Math.abs(safe) >= 1_000) return `€${(safe / 1_000).toFixed(2)}K`;

  return `€${safe.toFixed(2)}`;
}

export const POS_LABEL_ES: Record<Position, string> = {
  GK: "POR",

  DEF: "DEF",

  MID: "MED",

  FWD: "DEL",
};
