import { preserveUserWageBudget, wageReserveForBill } from "../transfers/SalaryBudget";
/**
 * Núcleo determinista de economía de fin de temporada.
 * No importa React, el store ni APIs del navegador: recibe cifras explícitas
 * y devuelve un nuevo estado financiero que puede probarse headless.
 */

export type EuropeanCompetitionId = "ucl" | "uel" | "uecl";
export type ContinentalCompetitionId = "libertadores" | "sudamericana" | "afc";

/**
 * Premios continentales (LIB/SUD/AFC), idénticos a los que cobra el usuario
 * en vivo (SOUTH_AMERICAN_PRIZES en southAmerica.ts y AFC_PRIZES en afc.ts).
 * Se duplican aquí para que este núcleo siga siendo puro/headless.
 */
export const CONTINENTAL_PRIZES: Record<ContinentalCompetitionId, { participation: number; win: number; champion: number }> = {
  libertadores: { participation: 3_000_000, win: 300_000, champion: 18_000_000 },
  sudamericana: { participation: 1_200_000, win: 120_000, champion: 6_000_000 },
  afc: { participation: 800_000, win: 80_000, champion: 4_000_000 },
};
export type FinanceMode = "user" | "ai";

export type SeasonEconomyClubInput = {
  clubId: string;
  mode: FinanceMode;
  currentBudget: number;
  initialBudget: number;
  wageBudget: number;
  wageBill: number;
  spent: number;
  earned: number;
  previousLeagueId: string;
  nextLeagueId: string;
  finalPosition: number | null;
  leagueSize: number;
  promoted?: boolean;
  relegated?: boolean;
  wonDomesticCup?: boolean;
  currentEuropeanCompetition?: EuropeanCompetitionId | null;
  nextEuropeanCompetition?: EuropeanCompetitionId | null;
  europeanChampion?: EuropeanCompetitionId | null;
  /** The user's UCL milestone system already pays their European prizes. */
  userUclPrizeLedgerAlreadyPaid?: boolean;
  /** Competición continental (LIB/SUD/AFC) jugada esta temporada, si alguna. */
  continentalCompetition?: ContinentalCompetitionId | null;
  /** Victorias en esa competición continental (premio por victoria). */
  continentalWins?: number;
  /** Campeón continental, si este club ganó LIB/SUD/AFC. */
  continentalChampion?: ContinentalCompetitionId | null;
  /** El usuario ya cobra los premios continentales en vivo (store.ts). */
  continentalPrizeAlreadyPaid?: boolean;
};

export type SeasonEconomyBreakdown = {
  broadcastRevenue: number;
  leaguePositionPrize: number;
  domesticCupPrize: number;
  europeanParticipationRevenue: number;
  europeanChampionPrize: number;
  continentalParticipationRevenue: number;
  continentalWinRevenue: number;
  continentalChampionPrize: number;
  nextSeasonCommercialRevenue: number;
  totalRevenue: number;
  /** Fase B (P1-1): gastos reales de la temporada. */
  operatingExpenses: number;
  wageServicingExpenses: number;
  totalExpenses: number;
  netRevenue: number;
};

export type SeasonEconomySettlement = {
  clubId: string;
  mode: FinanceMode;
  previousBudget: number;
  previousInitialBudget: number;
  initialBudget: number;
  budget: number;
  appliedRevenue: number;
  totalBudget: number;
  wageBudget: number;
  wageBill: number;
  spent: number;
  earned: number;
  breakdown: SeasonEconomyBreakdown;
};

export type SeasonEconomyLedgerResult = {
  season: string;
  updates: SeasonEconomySettlement[];
  ledger: string[];
  skipped: boolean;
  totalRevenue: number;
};

type LeagueEconomyProfile = {
  /** Stable economic tier used when a club changes division. */
  tierFactor: number;
  /** Annual broadcast/commercial baseline per club, euros. */
  broadcast: number;
  /** Position-based domestic prize pool per league, euros. */
  positionPool: number;
  /** Cup winner prize, euros. */
  cupPrize: number;
};

const M = 1_000_000;
const FINANCE_FLOOR = 500_000;
// Fase B (P1-1): techo más bajo y gastos reales; antes todo club IA
// saturaba el 4x en <=10 temporadas sin gastar.
const MAX_AI_BUDGET_MULTIPLE = 2.5;
const MAX_USER_BUDGET_MULTIPLE = 2.8;
const SAUDI_LEAGUE_ID = "roshnsaudileague";

const LEAGUE_PROFILES: Record<string, LeagueEconomyProfile> = {
  premier: { tierFactor: 1, broadcast: 18 * M, positionPool: 22 * M, cupPrize: 4 * M },
  laliga: { tierFactor: 0.95, broadcast: 10 * M, positionPool: 12 * M, cupPrize: 2.8 * M },
  seriea: { tierFactor: 0.85, broadcast: 9 * M, positionPool: 10 * M, cupPrize: 2.5 * M },
  bundesliga: { tierFactor: 0.9, broadcast: 10 * M, positionPool: 10 * M, cupPrize: 2.4 * M },
  ligue1: { tierFactor: 0.75, broadcast: 7 * M, positionPool: 8 * M, cupPrize: 1.8 * M },
  championship: { tierFactor: 0.52, broadcast: 4 * M, positionPool: 4 * M, cupPrize: 900_000 },
  laliga2: { tierFactor: 0.4, broadcast: 2_500_000, positionPool: 2 * M, cupPrize: 700_000 },
  serieb: { tierFactor: 0.43, broadcast: 2_400_000, positionPool: 2 * M, cupPrize: 650_000 },
  bundesliga2: { tierFactor: 0.48, broadcast: 2_800_000, positionPool: 2 * M, cupPrize: 700_000 },
  ligue2: { tierFactor: 0.4, broadcast: 2 * M, positionPool: 1_800_000, cupPrize: 600_000 },
  leagueone: { tierFactor: 0.25, broadcast: 1_500_000, positionPool: M, cupPrize: 400_000 },
  leaguetwo: { tierFactor: 0.18, broadcast: M, positionPool: 700_000, cupPrize: 300_000 },
  liga3: { tierFactor: 0.28, broadcast: 1_300_000, positionPool: 900_000, cupPrize: 350_000 },
  ligaportugal: { tierFactor: 0.48, broadcast: 4 * M, positionPool: 3 * M, cupPrize: 900_000 },
  eredivisie: { tierFactor: 0.45, broadcast: 3_800_000, positionPool: 2_500_000, cupPrize: 800_000 },
  trendyolsuperlig: { tierFactor: 0.42, broadcast: 3_200_000, positionPool: 2_200_000, cupPrize: 700_000 },
  trendyolsperlig: { tierFactor: 0.42, broadcast: 3_200_000, positionPool: 2_200_000, cupPrize: 700_000 },
  scottish: { tierFactor: 0.36, broadcast: 2_500_000, positionPool: 1_500_000, cupPrize: 600_000 },
  mls: { tierFactor: 0.4, broadcast: 2_500_000, positionPool: 1_500_000, cupPrize: 500_000 },
  lpf: { tierFactor: 0.32, broadcast: 2_200_000, positionPool: 1_300_000, cupPrize: 450_000 },
  // Ligas nuevas: calibradas contra ligas actuales de nivel parecido
  brasileirao: { tierFactor: 0.46, broadcast: 4_200_000, positionPool: 3_000_000, cupPrize: 900_000 },
  ligabbvamx: { tierFactor: 0.44, broadcast: 4_000_000, positionPool: 2_600_000, cupPrize: 800_000 },
  hellasliga: { tierFactor: 0.38, broadcast: 2_800_000, positionPool: 1_800_000, cupPrize: 600_000 },
  ceskaliga: { tierFactor: 0.34, broadcast: 2_200_000, positionPool: 1_400_000, cupPrize: 500_000 },
  ukrayinaliha: { tierFactor: 0.3, broadcast: 1_800_000, positionPool: 1_100_000, cupPrize: 400_000 },
  ligahrvatska: { tierFactor: 0.3, broadcast: 1_700_000, positionPool: 1_000_000, cupPrize: 380_000 },
  ligacyprus: { tierFactor: 0.26, broadcast: 1_400_000, positionPool: 850_000, cupPrize: 320_000 },
  magyarliga: { tierFactor: 0.28, broadcast: 1_600_000, positionPool: 950_000, cupPrize: 350_000 },
  sseairtricitypd: { tierFactor: 0.2, broadcast: 1_000_000, positionPool: 600_000, cupPrize: 250_000 },
  ligabetplay: { tierFactor: 0.32, broadcast: 2_200_000, positionPool: 1_400_000, cupPrize: 500_000 },
  chileprimera: { tierFactor: 0.3, broadcast: 2_000_000, positionPool: 1_200_000, cupPrize: 450_000 },
  ligaproecuador: { tierFactor: 0.3, broadcast: 1_900_000, positionPool: 1_150_000, cupPrize: 420_000 },
  uruguayprimera: { tierFactor: 0.3, broadcast: 1_900_000, positionPool: 1_150_000, cupPrize: 420_000 },
  paraguayprimera: { tierFactor: 0.28, broadcast: 1_700_000, positionPool: 1_000_000, cupPrize: 380_000 },
  j1league: { tierFactor: 0.4, broadcast: 3_400_000, positionPool: 2_200_000, cupPrize: 700_000 },
  kleague1: { tierFactor: 0.36, broadcast: 2_800_000, positionPool: 1_700_000, cupPrize: 550_000 },
  csl: { tierFactor: 0.38, broadcast: 3_200_000, positionPool: 1_900_000, cupPrize: 600_000 },
  aleague: { tierFactor: 0.3, broadcast: 2_000_000, positionPool: 1_100_000, cupPrize: 400_000 },
  isl: { tierFactor: 0.26, broadcast: 1_600_000, positionPool: 900_000, cupPrize: 320_000 },
};

function finiteNonNegative(value: unknown, fallback = 0): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.max(0, Math.round(parsed)) : fallback;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function getLeagueEconomyProfile(leagueId: string): LeagueEconomyProfile {
  const exact = LEAGUE_PROFILES[leagueId];
  if (exact) return exact;
  const id = String(leagueId).toLowerCase();
  if (id.includes("leagueone")) return LEAGUE_PROFILES.leagueone;
  if (id.includes("leaguetwo")) return LEAGUE_PROFILES.leaguetwo;
  if (id.includes("championship")) return LEAGUE_PROFILES.championship;
  if (id.includes("laliga2")) return LEAGUE_PROFILES.laliga2;
  if (id.includes("bundesliga2")) return LEAGUE_PROFILES.bundesliga2;
  if (id.includes("ligue2")) return LEAGUE_PROFILES.ligue2;
  if (id.includes("serieb")) return LEAGUE_PROFILES.serieb;
  // Competitions with no complete domestic pyramid use a conservative base.
  return { tierFactor: 0.32, broadcast: 1_250_000, positionPool: 850_000, cupPrize: 300_000 };
}

function recalculatedInitialBudget(input: SeasonEconomyClubInput, oldInitial: number): number {
  const sourceFactor = getLeagueEconomyProfile(input.previousLeagueId).tierFactor;
  const targetFactor = getLeagueEconomyProfile(input.nextLeagueId).tierFactor;
  let multiplier = 1;
  if (input.promoted) {
    multiplier = clamp(targetFactor / Math.max(0.01, sourceFactor), 1.2, 1.6);
  } else if (input.relegated) {
    multiplier = clamp(targetFactor / Math.max(0.01, sourceFactor), 0.5, 0.8);
  } else if (input.previousLeagueId !== input.nextLeagueId) {
    multiplier = clamp(targetFactor / Math.max(0.01, sourceFactor), 0.75, 1.25);
  }
  return Math.max(FINANCE_FLOOR, Math.min(1_000_000_000, Math.round(oldInitial * multiplier)));
}

function calculateRevenue(input: SeasonEconomyClubInput, baseline: number): SeasonEconomyBreakdown {
  const profile = getLeagueEconomyProfile(input.previousLeagueId);
  const position = Number(input.finalPosition);
  const size = Math.max(1, finiteNonNegative(input.leagueSize, 1));
  const validPosition = Number.isFinite(position) && position >= 1 && position <= size;
  const positionShare = validPosition ? clamp((size - position + 1) / size, 0, 1) : 0.25;

  // Broadcast revenue is steady, while final league position distributes a
  // separate prize pool. This is paid for every active domestic division.
  const broadcastRevenue = profile.broadcast;
  const leaguePositionPrize = Math.round(profile.positionPool * positionShare);
  const domesticCupPrize = input.wonDomesticCup ? profile.cupPrize : 0;

  // AI clubs receive centralised end-of-season UEFA income here. The user's
  // Champions League milestones are already paid by the match engine, so UCL
  // payments are not duplicated for that club.
  const euParticipation = input.currentEuropeanCompetition;
  let europeanParticipationRevenue = euParticipation === "ucl" ? 18_600_000
    : euParticipation === "uel" ? 7_500_000
      : euParticipation === "uecl" ? 3_500_000 : 0;
  if (input.mode === "user" && euParticipation === "ucl" && input.userUclPrizeLedgerAlreadyPaid !== false) {
    europeanParticipationRevenue = 0;
  }

  const euroChampions: Record<EuropeanCompetitionId, number> = {
    ucl: 25_000_000,
    uel: 8_000_000,
    uecl: 4_500_000,
  };
  let europeanChampionPrize = input.europeanChampion ? euroChampions[input.europeanChampion] : 0;
  if (input.mode === "user" && input.europeanChampion === "ucl") {
    // UCL title prize is granted at the final by store.ts.
    europeanChampionPrize = 0;
  }

  // Premios continentales LIB/SUD/AFC para clubes IA con los mismos importes
  // que cobra el usuario en vivo; al usuario no se le duplican aquí.
  const continental = input.continentalCompetition
    ? CONTINENTAL_PRIZES[input.continentalCompetition]
    : null;
  const continentalAlreadyPaid = input.mode === "user" && input.continentalPrizeAlreadyPaid !== false;
  const continentalParticipationRevenue = continental && !continentalAlreadyPaid
    ? continental.participation : 0;
  const continentalWinRevenue = continental && !continentalAlreadyPaid
    ? continental.win * finiteNonNegative(input.continentalWins) : 0;
  const continentalChampionPrize = input.continentalChampion && !continentalAlreadyPaid
    ? CONTINENTAL_PRIZES[input.continentalChampion].champion : 0;

  // A small commercial uplift for the next campaign's European participation
  // is not UEFA prize money and does not replace the next season's milestones.
  const nextSeasonCommercialRevenue = input.nextEuropeanCompetition === "ucl" ? 2_500_000
    : input.nextEuropeanCompetition === "uel" ? 1_200_000
      : input.nextEuropeanCompetition === "uecl" ? 600_000 : 0;

  // Fase B (P1-1): los ingresos domésticos escalan con el tamaño del club
  // (antes un mediano de LaLiga cobraba casi como el Madrid en proporción
  // a su presupuesto y saturaba el techo sin vender a nadie).
  const clubScale = clamp(0.55 + (baseline / (baseline + 40 * M)) * 0.9, 0.55, 1.45);
  const safeBroadcast = Math.round(
    Math.min(broadcastRevenue, Math.max(1_000_000, baseline * 0.35)) * clubScale,
  );
  const scaledPositionPrize = Math.round(leaguePositionPrize * clubScale);
  const scaledCupPrize = Math.round(domesticCupPrize * clubScale);
  const totalRevenue = safeBroadcast + scaledPositionPrize + scaledCupPrize
    + europeanParticipationRevenue + europeanChampionPrize
    + continentalParticipationRevenue + continentalWinRevenue + continentalChampionPrize
    + nextSeasonCommercialRevenue;

  // Gastos reales, escalados a la economía del juego: los ingresos de
  // liquidación son la parte de premios/TV, no la facturación completa del
  // club, así que la masa salarial se carga a una tasa de servicio (12%)
  // y no al 100%. Aun así, un club con masa desproporcionada pierde dinero
  // cada año si no vende, y ninguno acumula sin límite.
  const wageBill = finiteNonNegative(input.wageBill);
  const expenseFactor = input.mode === "user" ? 0.85 : 1;
  // La parte fija usa el presupuesto de referencia previo a la
  // recalibración por ascenso/descenso, para no castigar al ascendido.
  const expenseBaseline = finiteNonNegative(input.initialBudget, baseline);
  const operatingExpenses = Math.round(
    (totalRevenue * 0.55 + expenseBaseline * 0.025) * expenseFactor,
  );
  const wageServicingExpenses = Math.round(wageBill * 0.12 * expenseFactor);
  const totalExpenses = operatingExpenses + wageServicingExpenses;
  return {
    broadcastRevenue: safeBroadcast,
    leaguePositionPrize: scaledPositionPrize,
    domesticCupPrize: scaledCupPrize,
    europeanParticipationRevenue,
    europeanChampionPrize,
    continentalParticipationRevenue,
    continentalWinRevenue,
    continentalChampionPrize,
    nextSeasonCommercialRevenue,
    totalRevenue: finiteNonNegative(totalRevenue),
    operatingExpenses,
    wageServicingExpenses,
    totalExpenses,
    netRevenue: Math.round(totalRevenue) - totalExpenses,
  };
}

export function calculateSeasonEconomyForClub(input: SeasonEconomyClubInput): SeasonEconomySettlement {
  const currentBudget = finiteNonNegative(input.currentBudget);
  const previousInitialBudget = Math.max(FINANCE_FLOOR, finiteNonNegative(input.initialBudget, FINANCE_FLOOR));
  const initialBudget = recalculatedInitialBudget(input, previousInitialBudget);
  const breakdown = calculateRevenue(input, initialBudget);
  const maxMultiple = input.mode === "user" ? MAX_USER_BUDGET_MULTIPLE : MAX_AI_BUDGET_MULTIPLE;
  // Suelo anti-quiebra en cascada: la liquidación nunca deja a un club a
  // cero; la presión económica actúa vía tope salarial y necesidad de vender.
  const floor = Math.max(FINANCE_FLOOR, Math.round(initialBudget * 0.03));
  const budget = clamp(currentBudget + breakdown.netRevenue, floor, initialBudget * maxMultiple);
  const wageBill = finiteNonNegative(input.wageBill);
  const oldWageBudget = finiteNonNegative(input.wageBudget);
  let wageBudget: number;
  let totalBudget: number;

  if (input.mode === "user") {
    // Fase B (P0-2): cada temporada arranca con la reserva recalibrada
    // sobre la masa real si esta creció por encima de la reserva anterior,
    // sin dejar el dinero de fichajes bajo el suelo del 18% del total.
    const recalibrated = Math.min(
      wageReserveForBill(wageBill),
      Math.round(budget * 0.82),
    );
    wageBudget = Math.max(
      preserveUserWageBudget(budget, wageBill, oldWageBudget),
      recalibrated,
    );
    totalBudget = budget;
  } else {
    // Fase B (P1-1): tope salarial IA recalibrado cada temporada sobre la
    // masa real (misma reserva que el usuario; Arabia con factor extra,
    // pero con tope). Ya no se auto-expande hasta cubrir cualquier masa.
    const saudiFactor = input.previousLeagueId === SAUDI_LEAGUE_ID ? 1.35 : 1;
    wageBudget = Math.round(wageReserveForBill(wageBill) * saudiFactor);
    totalBudget = budget + wageBudget;
  }

  return {
    clubId: input.clubId,
    mode: input.mode,
    previousBudget: currentBudget,
    previousInitialBudget,
    initialBudget,
    budget,
    appliedRevenue: budget - currentBudget,
    totalBudget,
    wageBudget,
    wageBill,
    spent: 0,
    earned: 0,
    breakdown,
  };
}

/**
 * Idempotent batch settlement. Calling it again with a season already in the
 * ledger returns no updates, so a retry cannot grant annual income twice.
 */
export function settleSeasonEconomyForCampaign(
  season: string,
  clubs: readonly SeasonEconomyClubInput[],
  previousLedger: readonly string[] = [],
): SeasonEconomyLedgerResult {
  const ledger = [...new Set(previousLedger.filter((entry) => typeof entry === "string" && entry.length > 0))];
  if (ledger.includes(season)) {
    return { season, updates: [], ledger, skipped: true, totalRevenue: 0 };
  }
  const updates = clubs.map(calculateSeasonEconomyForClub);
  ledger.push(season);
  return {
    season,
    updates,
    ledger: ledger.slice(-80),
    skipped: false,
    totalRevenue: updates.reduce((sum, update) => sum + update.breakdown.totalRevenue, 0),
  };
}
