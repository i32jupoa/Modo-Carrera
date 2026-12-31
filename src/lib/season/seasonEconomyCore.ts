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
export const CONTINENTAL_PRIZES: Record<
  ContinentalCompetitionId,
  { participation: number; win: number; champion: number }
> = {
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
  /**
   * El motor ya pagó en vivo los premios europeos del usuario en su
   * competición (Champions, Europa o Conference, ledger de esa
   * competición con la participación registrada). Solo un `false`
   * explícito deja la participación como respaldo en la liquidación.
   */
  userEuropeanPrizeLedgerAlreadyPaid?: boolean;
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

// Fase H: los ingresos de liquidación se reescalan a la economía del
// juego (presupuestos de 200 M€ en la élite, ~7 M€ en Championship). Con
// la escala anterior (TV de LaLiga 10 M€, tope del 35% del presupuesto de
// referencia y gastos del 55% + 12% de la masa salarial) el neto anual
// era ~0 o negativo para casi todo el mundo: gastar la mitad de la caja
// cada verano llevaba al suelo en pocas temporadas y el mercado largo se
// apagaba. Ahora el neto repone del orden de un tercio a la mitad del
// presupuesto de referencia a quien gasta, con amortiguación para quien
// acumula (ver calculateSeasonEconomyForClub) y el techo de 2,5x intacto.
// También se completan los perfiles que caían al genérico (Arabia,
// Bélgica, Austria, Suiza, Polonia, Suecia, Noruega, Rumanía, Dinamarca,
// Perú, Bolivia, Venezuela: 31 ids en la auditoría 2).
const LEAGUE_PROFILES: Record<string, LeagueEconomyProfile> = {
  premier: { tierFactor: 1, broadcast: 45 * M, positionPool: 35 * M, cupPrize: 6 * M },
  laliga: { tierFactor: 0.95, broadcast: 32 * M, positionPool: 26 * M, cupPrize: 4 * M },
  seriea: { tierFactor: 0.85, broadcast: 28 * M, positionPool: 22 * M, cupPrize: 3.5 * M },
  bundesliga: { tierFactor: 0.9, broadcast: 30 * M, positionPool: 24 * M, cupPrize: 3.5 * M },
  ligue1: { tierFactor: 0.75, broadcast: 22 * M, positionPool: 18 * M, cupPrize: 2.8 * M },
  roshnsaudileague: { tierFactor: 0.8, broadcast: 26 * M, positionPool: 18 * M, cupPrize: 3 * M },
  championship: { tierFactor: 0.52, broadcast: 12 * M, positionPool: 8 * M, cupPrize: 1.5 * M },
  laliga2: { tierFactor: 0.4, broadcast: 7 * M, positionPool: 5 * M, cupPrize: M },
  serieb: { tierFactor: 0.43, broadcast: 7 * M, positionPool: 5 * M, cupPrize: M },
  bundesliga2: { tierFactor: 0.48, broadcast: 8 * M, positionPool: 5.5 * M, cupPrize: 1.1 * M },
  ligue2: { tierFactor: 0.4, broadcast: 6 * M, positionPool: 4.5 * M, cupPrize: 900_000 },
  leagueone: { tierFactor: 0.25, broadcast: 3.5 * M, positionPool: 2.5 * M, cupPrize: 600_000 },
  leaguetwo: { tierFactor: 0.18, broadcast: 2.5 * M, positionPool: 1.8 * M, cupPrize: 450_000 },
  liga3: { tierFactor: 0.28, broadcast: 3 * M, positionPool: 2.2 * M, cupPrize: 500_000 },
  ligaportugal: { tierFactor: 0.48, broadcast: 12 * M, positionPool: 8 * M, cupPrize: 1.4 * M },
  eredivisie: { tierFactor: 0.45, broadcast: 11 * M, positionPool: 7 * M, cupPrize: 1.2 * M },
  "1aproleague": { tierFactor: 0.45, broadcast: 10 * M, positionPool: 6.5 * M, cupPrize: 1.1 * M },
  trendyolsuperlig: { tierFactor: 0.42, broadcast: 9 * M, positionPool: 6 * M, cupPrize: M },
  trendyolsperlig: { tierFactor: 0.42, broadcast: 9 * M, positionPool: 6 * M, cupPrize: M },
  scottish: { tierFactor: 0.36, broadcast: 7 * M, positionPool: 4.5 * M, cupPrize: 900_000 },
  bracksuperleague: { tierFactor: 0.4, broadcast: 7.5 * M, positionPool: 5 * M, cupPrize: 900_000 },
  austrianbundesliga: {
    tierFactor: 0.38,
    broadcast: 7 * M,
    positionPool: 4.5 * M,
    cupPrize: 850_000,
  },
  "3fsuperliga": { tierFactor: 0.35, broadcast: 6 * M, positionPool: 4 * M, cupPrize: 750_000 },
  ekstraklasa: { tierFactor: 0.3, broadcast: 5 * M, positionPool: 3.5 * M, cupPrize: 650_000 },
  pkobpekstraklasa: { tierFactor: 0.3, broadcast: 5 * M, positionPool: 3.5 * M, cupPrize: 650_000 },
  allsvenskan: { tierFactor: 0.3, broadcast: 4.5 * M, positionPool: 3 * M, cupPrize: 600_000 },
  eliteserien: { tierFactor: 0.3, broadcast: 4.5 * M, positionPool: 3 * M, cupPrize: 600_000 },
  superliga: { tierFactor: 0.28, broadcast: 4 * M, positionPool: 2.8 * M, cupPrize: 550_000 },
  mls: { tierFactor: 0.4, broadcast: 9 * M, positionPool: 5 * M, cupPrize: 800_000 },
  lpf: { tierFactor: 0.32, broadcast: 7 * M, positionPool: 4.5 * M, cupPrize: 700_000 },
  brasileirao: { tierFactor: 0.46, broadcast: 12 * M, positionPool: 8 * M, cupPrize: 1.4 * M },
  ligabbvamx: { tierFactor: 0.44, broadcast: 11 * M, positionPool: 7 * M, cupPrize: 1.2 * M },
  hellasliga: { tierFactor: 0.38, broadcast: 7 * M, positionPool: 4.5 * M, cupPrize: 850_000 },
  ceskaliga: { tierFactor: 0.34, broadcast: 6 * M, positionPool: 4 * M, cupPrize: 750_000 },
  ukrayinaliha: { tierFactor: 0.3, broadcast: 5 * M, positionPool: 3.2 * M, cupPrize: 600_000 },
  ligahrvatska: { tierFactor: 0.3, broadcast: 4.8 * M, positionPool: 3 * M, cupPrize: 580_000 },
  ligacyprus: { tierFactor: 0.26, broadcast: 3.8 * M, positionPool: 2.5 * M, cupPrize: 500_000 },
  magyarliga: { tierFactor: 0.28, broadcast: 4.2 * M, positionPool: 2.8 * M, cupPrize: 550_000 },
  sseairtricitypd: {
    tierFactor: 0.2,
    broadcast: 2.6 * M,
    positionPool: 1.8 * M,
    cupPrize: 400_000,
  },
  ligabetplay: { tierFactor: 0.32, broadcast: 6 * M, positionPool: 4 * M, cupPrize: 750_000 },
  chileprimera: { tierFactor: 0.3, broadcast: 5.5 * M, positionPool: 3.5 * M, cupPrize: 650_000 },
  ligaproecuador: { tierFactor: 0.3, broadcast: 5 * M, positionPool: 3.2 * M, cupPrize: 600_000 },
  uruguayprimera: { tierFactor: 0.3, broadcast: 5 * M, positionPool: 3.2 * M, cupPrize: 600_000 },
  paraguayprimera: { tierFactor: 0.28, broadcast: 4.5 * M, positionPool: 3 * M, cupPrize: 550_000 },
  j1league: { tierFactor: 0.4, broadcast: 10 * M, positionPool: 6 * M, cupPrize: M },
  kleague1: { tierFactor: 0.36, broadcast: 8 * M, positionPool: 5 * M, cupPrize: 850_000 },
  csl: { tierFactor: 0.38, broadcast: 9 * M, positionPool: 5.5 * M, cupPrize: 900_000 },
  aleague: { tierFactor: 0.3, broadcast: 5.5 * M, positionPool: 3.5 * M, cupPrize: 650_000 },
  isl: { tierFactor: 0.26, broadcast: 4.5 * M, positionPool: 3 * M, cupPrize: 550_000 },
  liga1peru: { tierFactor: 0.3, broadcast: 5 * M, positionPool: 3.2 * M, cupPrize: 600_000 },
  divisionprofesionalbolivia: {
    tierFactor: 0.24,
    broadcast: 3.5 * M,
    positionPool: 2.4 * M,
    cupPrize: 450_000,
  },
  ligafutve: { tierFactor: 0.24, broadcast: 3.5 * M, positionPool: 2.4 * M, cupPrize: 450_000 },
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
  } else if (input.mode === "ai") {
    // Indexación nominal IA (+1,5%/temporada): el presupuesto de
    // referencia era eterno y el suelo de actividad/techo quedaban
    // nominalmente fijos mientras la nueva élite valía precios actuales,
    // enfriando el gasto en la segunda década. El usuario no se indexa:
    // su presupuesto lo gestiona la partida.
    multiplier = 1.015;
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

  // Los clubes IA reciben aquí su ingreso UEFA centralizado de fin de
  // temporada (simplificado: participación + título). El usuario ya
  // cobra participación, victoria/empate y cada ronda en vivo con la
  // tabla UEFA de su competición (EUROPEAN_PRIZES en store.ts), en
  // Champions, Europa y Conference por igual: no se le duplica aquí.
  // Antes solo se excluía Champions, así que Europa/Conference cobraban
  // la participación dos veces (y el título, si ganaban).
  const euParticipation = input.currentEuropeanCompetition;
  let europeanParticipationRevenue =
    euParticipation === "ucl"
      ? 18_600_000
      : euParticipation === "uel"
        ? 7_500_000
        : euParticipation === "uecl"
          ? 3_500_000
          : 0;
  const userEuropeanAlreadyPaid =
    input.userEuropeanPrizeLedgerAlreadyPaid ?? input.userUclPrizeLedgerAlreadyPaid;
  if (input.mode === "user" && euParticipation && userEuropeanAlreadyPaid !== false) {
    europeanParticipationRevenue = 0;
  }

  const euroChampions: Record<EuropeanCompetitionId, number> = {
    ucl: 25_000_000,
    uel: 8_000_000,
    uecl: 4_500_000,
  };
  let europeanChampionPrize = input.europeanChampion ? euroChampions[input.europeanChampion] : 0;
  if (input.mode === "user" && input.europeanChampion) {
    // El extra de campeón lo otorga el motor al procesar la final.
    europeanChampionPrize = 0;
  }

  // Premios continentales LIB/SUD/AFC para clubes IA con los mismos importes
  // que cobra el usuario en vivo; al usuario no se le duplican aquí.
  const continental = input.continentalCompetition
    ? CONTINENTAL_PRIZES[input.continentalCompetition]
    : null;
  const continentalAlreadyPaid =
    input.mode === "user" && input.continentalPrizeAlreadyPaid !== false;
  const continentalParticipationRevenue =
    continental && !continentalAlreadyPaid ? continental.participation : 0;
  const continentalWinRevenue =
    continental && !continentalAlreadyPaid
      ? continental.win * finiteNonNegative(input.continentalWins)
      : 0;
  const continentalChampionPrize =
    input.continentalChampion && !continentalAlreadyPaid
      ? CONTINENTAL_PRIZES[input.continentalChampion].champion
      : 0;

  // A small commercial uplift for the next campaign's European participation
  // is not UEFA prize money and does not replace the next season's milestones.
  const nextSeasonCommercialRevenue =
    input.nextEuropeanCompetition === "ucl"
      ? 2_500_000
      : input.nextEuropeanCompetition === "uel"
        ? 1_200_000
        : input.nextEuropeanCompetition === "uecl"
          ? 600_000
          : 0;

  // Fase B (P1-1): los ingresos domésticos escalan con el tamaño del club
  // (antes un mediano de LaLiga cobraba casi como el Madrid en proporción
  // a su presupuesto y saturaba el techo sin vender a nadie).
  const clubScale = clamp(0.55 + (baseline / (baseline + 40 * M)) * 0.9, 0.55, 1.45);
  // Fase H: el tope del 35% del presupuesto de referencia dejaba a un club
  // modesto cobrando ~1 M€ de TV cobrara lo que cobrara su liga. El tope
  // ahora es el 90% de la referencia (la escala por tamaño sigue mandando
  // en la práctica para los grandes).
  const safeBroadcast = Math.round(
    Math.min(broadcastRevenue, Math.max(1_000_000, baseline * 0.9)) * clubScale,
  );
  const scaledPositionPrize = Math.round(leaguePositionPrize * clubScale);
  const scaledCupPrize = Math.round(domesticCupPrize * clubScale);
  const totalRevenue =
    safeBroadcast +
    scaledPositionPrize +
    scaledCupPrize +
    europeanParticipationRevenue +
    europeanChampionPrize +
    continentalParticipationRevenue +
    continentalWinRevenue +
    continentalChampionPrize +
    nextSeasonCommercialRevenue;

  // Gastos reales, escalados a la economía del juego: los ingresos de
  // liquidación son la parte de premios/TV, no la facturación completa del
  // club, así que la masa salarial se carga a una tasa de servicio y no
  // al 100%. Fase H: 55% de ingresos + 12% de masa dejaba el neto en ~0
  // para casi todos (un élite con masa de 170 M€ pagaba 20 M€ de
  // "servicio salarial" contra 25 M€ de ingresos). Ahora 42% + 5%: un
  // club con masa desproporcionada sigue perdiendo si no vende, pero el
  // club normal repone una fracción sana de su presupuesto cada año.
  const wageBill = finiteNonNegative(input.wageBill);
  const expenseFactor = input.mode === "user" ? 0.85 : 1;
  // La parte fija usa el presupuesto de referencia previo a la
  // recalibración por ascenso/descenso, para no castigar al ascendido.
  const expenseBaseline = finiteNonNegative(input.initialBudget, baseline);
  const operatingExpenses = Math.round(
    (totalRevenue * 0.42 + expenseBaseline * 0.02) * expenseFactor,
  );
  const wageServicingExpenses = Math.round(wageBill * 0.05 * expenseFactor);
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

export function calculateSeasonEconomyForClub(
  input: SeasonEconomyClubInput,
): SeasonEconomySettlement {
  const currentBudget = finiteNonNegative(input.currentBudget);
  const previousInitialBudget = Math.max(
    FINANCE_FLOOR,
    finiteNonNegative(input.initialBudget, FINANCE_FLOOR),
  );
  const initialBudget = recalculatedInitialBudget(input, previousInitialBudget);
  const breakdown = calculateRevenue(input, initialBudget);
  const maxMultiple = input.mode === "user" ? MAX_USER_BUDGET_MULTIPLE : MAX_AI_BUDGET_MULTIPLE;
  // Fase H (amortiguación anti-saturación): el neto positivo se reduce a
  // medida que la caja se acerca a 1,6x el presupuesto de referencia, de
  // modo que repone de verdad a quien gasta cada verano pero un club que
  // no gasta no se planta en el techo de 2,5x en tres temporadas (la
  // saturación que cerró la fase B). El neto negativo no se amortigua:
  // la presión económica sobre masas desproporcionadas sigue intacta.
  const hoardRatio = currentBudget / Math.max(1, initialBudget * 1.15);
  const netDamping = breakdown.netRevenue > 0 ? clamp(1 - hoardRatio, 0.05, 1) : 1;
  const appliedNet = Math.round(breakdown.netRevenue * netDamping);
  // Suelo anti-quiebra en cascada: la liquidación nunca deja a un club a
  // cero; la presión económica actúa vía tope salarial y necesidad de vender.
  const floor = Math.max(FINANCE_FLOOR, Math.round(initialBudget * 0.03));
  const budget = clamp(currentBudget + appliedNet, floor, initialBudget * maxMultiple);
  const wageBill = finiteNonNegative(input.wageBill);
  const oldWageBudget = finiteNonNegative(input.wageBudget);
  let wageBudget: number;
  let totalBudget: number;

  if (input.mode === "user") {
    // Fase B (P0-2): cada temporada arranca con la reserva recalibrada
    // sobre la masa real si esta creció por encima de la reserva anterior,
    // sin dejar el dinero de fichajes bajo el suelo del 18% del total.
    const recalibrated = Math.min(wageReserveForBill(wageBill), Math.round(budget * 0.82));
    wageBudget = Math.max(preserveUserWageBudget(budget, wageBill, oldWageBudget), recalibrated);
    totalBudget = budget;
  } else {
    // Fase B (P1-1): tope salarial IA recalibrado cada temporada sobre la
    // masa real (misma reserva que el usuario; Arabia con factor extra,
    // pero con tope). Ya no se auto-expande hasta cubrir cualquier masa.
    const saudiFactor = input.previousLeagueId === SAUDI_LEAGUE_ID ? 1.35 : 1;
    // Suelo por identidad (segunda década), mismo criterio que
    // BudgetManager.aiWageCap: sin él la liquidación recalibrada sobre una
    // masa degradada estrangulaba el margen salarial temporada a temporada.
    wageBudget = Math.round(
      Math.max(wageReserveForBill(wageBill), initialBudget * 0.75) * saudiFactor,
    );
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
  const ledger = [
    ...new Set(previousLedger.filter((entry) => typeof entry === "string" && entry.length > 0)),
  ];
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
