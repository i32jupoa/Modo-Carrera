/**
 * Gestión económica de los clubes de la IA.
 *
 * Cada club tiene un presupuesto de fichajes y un tope salarial derivados de su
 * poder económico. El presupuesto se mueve con las ventas, los premios de fin
 * de temporada y el gasto en fichajes, siempre con límites duros para que la
 * IA no se arruine ni acumule cantidades absurdas.
 */

import { BUDGET_RULES, WAGE_RULES } from "./constants";
import {
  normalizeUserWageBudget,
  preserveUserWageBudget,
  wageReserveForBill,
} from "./SalaryBudget";
import { getClubProfile, SAUDI_LEAGUE_ID } from "./ClubStrategy";
import { getClubWageBill } from "./PlayerIndex";
import { clamp } from "./random";
import { getProtectedClubId, setProtectedClubId } from "./MarketLocks";
import type { ClubFinances, ClubProfile, MarketPlayer } from "./types";

/**
 * Multiplicador de "identidad económica" de la liga: el mismo para todo el
 * mercado (equipo del usuario y clubes IA por igual), para que un Real Madrid
 * llevado por la IA y uno llevado por el usuario partan del mismo dinero.
 *  - Arabia Saudí mantiene su multiplicador especial con la reducción del 35%.
 *  - Las demás ligas usan multiplicadores propios para reflejar su capacidad
 *    económica, sin forzar a todos los clubes a compartir un mismo 80%.
 */
function leagueBudgetMultiplier(leagueId: string): number {
  // Arabia mantiene la reducción del 35% acordada anteriormente.
  if (leagueId === SAUDI_LEAGUE_ID) return 2.08;

  // El resto de competiciones usa una escala propia: las ligas con más
  // capacidad económica no pueden quedar artificialmente al 80% de una
  // fórmula genérica, mientras que las competiciones menores parten de
  // cantidades mucho más contenidas.
  const multipliers: Record<string, number> = {
    premier: 1,
    laliga: 1,
    seriea: 1,
    bundesliga: 1,
    ligue1: 1,
    ligaportugal: 0.9,
    eredivisie: 0.85,
    trendyolsperlig: 0.82,
    mls: 0.82,
    lpf: 0.62,
    scottish: 0.6,
    "1aproleague": 0.62,
    bracksuperleague: 0.5,
    austrianbundesliga: 0.52,
    "3fsuperliga": 0.48,
    pkobpekstraklasa: 0.48,
    allsvenskan: 0.4,
    eliteserien: 0.42,
    superliga: 0.36,
    championship: 0.48,
    laliga2: 0.36,
    bundesliga2: 0.36,
    serieb: 0.34,
    ligue2: 0.3,
    liga3: 0.2,
    leagueone: 0.2,
    leaguetwo: 0.16,
    ekstraklasa: 0.48,
    // Fase H: Bélgica ("1aproleague", arriba) con multiplicador propio.
    // Ligas nuevas
    brasileirao: 0.78,
    ligabbvamx: 0.74,
    hellasliga: 0.58,
    ceskaliga: 0.46,
    ukrayinaliha: 0.4,
    ligahrvatska: 0.42,
    ligacyprus: 0.36,
    magyarliga: 0.4,
    sseairtricitypd: 0.28,
    ligabetplay: 0.5,
    chileprimera: 0.46,
    ligaproecuador: 0.44,
    uruguayprimera: 0.46,
    paraguayprimera: 0.42,
    j1league: 0.66,
    kleague1: 0.56,
    csl: 0.62,
    aleague: 0.46,
    isl: 0.38,
    liga1peru: 0.4,
    divisionprofesionalbolivia: 0.3,
    ligafutve: 0.3,
  };
  return multipliers[leagueId] ?? 0.3;
}

/**
 * Presupuestos iniciales fijados para las cinco grandes ligas europeas que
 * tienen equipos definidos de forma estática en el juego. Así el presupuesto
 * no depende de pequeñas variaciones en la media del equipo y mantiene una
 * escala coherente entre gigantes, aspirantes y clubes modestos.
 * El resto de ligas conserva la fórmula económica existente y recibe también la reducción global del 30%.
 */
const CLUB_BUDGET_OVERRIDES: Record<string, number> = {
  // LaLiga
  rma: 200,
  bar: 180,
  atm: 125,
  vil: 60,
  bet: 50,
  ath: 45,
  rso: 43,
  val: 36,
  sev: 32,
  cel: 29,
  esp: 24,
  ala: 21,
  get: 20,
  osa: 19,
  rayo: 18,
  elc: 16,
  lev: 14,
  racing: 14,
  depor: 13,
  malaga: 13,
  // Premier League
  mci: 230,
  liv: 220,
  ars: 190,
  che: 175,
  mun: 155,
  new: 100,
  tot: 95,
  avl: 70,
  not: 55,
  bri: 45,
  cry: 42,
  eve: 38,
  ful: 34,
  bou: 32,
  bre: 29,
  lee: 27,
  sun: 22,
  it: 20,
  cc: 15,
  hc: 13,

  // Serie A
  int: 170,
  nap: 120,
  juv: 150,
  mil: 130,
  rom: 80,
  ata: 65,
  laz: 55,
  fio: 45,
  bol: 38,
  com: 30,
  tor: 27,
  udi: 22,
  gen: 22,
  par: 20,
  cag: 18,
  sas: 18,
  lec: 15,
  monz: 14,
  ven: 14,
  fro: 12,

  // Bundesliga
  bay: 200,
  lev2: 100,
  bvb: 140,
  rbl: 90,
  ein: 55,
  stu: 48,
  fre: 32,
  hof: 30,
  bre2: 30,
  bmg: 32,
  mai: 27,
  fcu: 25,
  ham: 24,
  fca: 21,
  koe: 17,
  fs0: 20,
  sp0: 12,
  se: 10,

  // Ligue 1
  psg: 220,
  mar: 85,
  mon: 75,
  lyo: 70,
  lil: 60,
  nic: 42,
  ren: 34,
  str: 30,
  rcl: 32,
  tou: 22,
  bre3: 20,
  par2: 20,
  auxe: 14,
  hav: 13,
  loi: 14,
  ang: 12,
  eta: 11,
  lmf: 10,

  // Portugal
  benfica: 60,
  porto: 55,
  sportingcp: 50,

  // Países Bajos
  ajax: 60,
  psv: 55,
  feyenoord: 48,

  // Turquía
  galatasaray: 65,
  fenerbahce: 58,
  besiktas: 45,
  trabzonspor: 32,

  // MLS
  intermiami: 50,
  lagalaxy: 42,
  lafc: 40,
  seattle: 34,
  atlantautd: 32,
  nycfc: 30,

  // Escocia
  celtic: 35,
  rangers: 32,

  // Bélgica
  clubbrugge: 32,
  anderlecht: 28,
  genk: 24,
  unionsg: 22,

  // Argentina
  riverplate: 32,
  boca: 30,

  // Austria
  salzburg: 30,
  rapidwien: 18,

  // Suiza
  basel: 22,
  youngboys: 20,
  zurich: 15,

  // Dinamarca / Suecia / Noruega / Polonia / Rumanía
  kopenhavn: 18,
  copenhaguen: 18,
  malmo: 14,
  rosenborg: 14,
  bodo: 15,
  legia: 16,
  steauabucuresti: 12,
  cfrcluj: 11,
};

/**
 * Presupuesto inicial de fichajes según el poder económico y la liga del
 * club. Es la única fórmula de presupuesto inicial del juego: la usan tanto
 * los clubes controlados por la IA (`createFinances`) como el equipo elegido
 * por el usuario (`playersStore.teamInitialBudget`), así que ambos comparten
 * fórmula y escala en vez de tener dos economías que no se hablan entre sí.
 *
 * Los números están calibrados para que un club "0.98 de poder" en el top 5
 * (un Real Madrid o un City) arranque sobre los 230-250M — comparable a lo
 * que un club así mueve en un mercado real contando ventas e ingresos— en
 * vez de las cifras infladas de antes (+40% de "identidad de mercado" plano
 * que no representaba nada concreto).
 */
const GLOBAL_BUDGET_MULTIPLIER = 0.7; // Ajuste para clubes sin una cifra manual; los clubes anclados usan su cifra exacta.

/** Suelo de presupuesto inicial por liga (fase H), en euros. */
const LEAGUE_BUDGET_FLOOR: Record<string, number> = {
  premier: 12_000_000,
  laliga: 10_000_000,
  seriea: 9_000_000,
  bundesliga: 9_000_000,
  ligue1: 8_000_000,
  championship: 4_000_000,
  laliga2: 3_000_000,
  bundesliga2: 3_000_000,
  serieb: 3_000_000,
  ligue2: 3_000_000,
  leagueone: 2_000_000,
  ligaportugal: 4_000_000,
  eredivisie: 4_000_000,
  trendyolsperlig: 4_000_000,
  "1aproleague": 4_000_000,
  mls: 3_500_000,
  brasileirao: 3_500_000,
  ligabbvamx: 3_500_000,
  j1league: 3_500_000,
  kleague1: 3_000_000,
  csl: 3_000_000,
  lpf: 3_000_000,
  scottish: 2_500_000,
};

export function initialBudget(profile: ClubProfile): number {
  const override = CLUB_BUDGET_OVERRIDES[profile.clubId];
  if (override !== undefined) {
    return Math.max(BUDGET_RULES.floor, Math.round(override * 1_000_000));
  }

  const power = clamp(profile.financialPower, 0, 1);

  // Fase H (mercado largo): la curva anterior caía con potencia^7,5 bajo el
  // ancla de 0,72 y aplastaba a todo club sin override manual contra el
  // suelo de 1,4 M€ (mediana mundial 1,41 M€; Championship máximo 2,0 M€;
  // 17+ ligas con techo en el suelo). Esos clubes no podían pagar ni un
  // traspaso normal de su nivel, así que el mercado de pago era solo de
  // las ligas con overrides y se apagaba cuando los contratos iniciales
  // expiraban en masa. La curva ahora es continua con el tramo alto
  // (potencia^3,0 bajo el ancla frente a ^3,2 sobre él): un Championship
  // medio arranca ~7 M€, un Portugal/Eredivisie medio ~8-9 M€ y un club
  // modesto sigue en 1,4-2,5 M€. Los overrides de los grandes no cambian,
  // así que la ventana 1 conserva su escala de bombazos.
  let budget: number;
  if (power >= 0.72) {
    const base = 2_000_000 + Math.pow(power, 3.2) * 260_000_000;
    budget = base * leagueBudgetMultiplier(profile.leagueId);
  } else {
    const referencePower = 0.72;
    const referenceBase = 2_000_000 + Math.pow(referencePower, 3.2) * 260_000_000;
    const referenceBudget = referenceBase * leagueBudgetMultiplier(profile.leagueId);
    const referenceFloor = 2_000_000;
    const ratio = Math.pow(power / referencePower, 3.0);
    budget = referenceFloor + (referenceBudget - referenceFloor) * ratio;
  }

  // Suelo por liga: ni el club más débil de una liga con TV decente puede
  // arrancar sin dinero para un fichaje de rotación de su nivel.
  const leagueFloor = LEAGUE_BUDGET_FLOOR[profile.leagueId] ?? 0;
  return Math.max(BUDGET_RULES.floor, leagueFloor, Math.round(budget * GLOBAL_BUDGET_MULTIPLIER));
}

/** Masa salarial comprometida hoy por el club. */
function currentWageBill(clubId: string): number {
  // Misma masa que ve la partida: en cesión cada club paga solo su parte.
  return getClubWageBill(clubId);
}

/**
 * Techo del presupuesto de un club de la IA (ver `BUDGET_RULES.maxBudgetMultiple`).
 * Se aplica en todos los puntos donde el presupuesto puede crecer (relleno
 * de ventana y ventas), nunca al gastar. El club del usuario nunca pasa por
 * aquí: su presupuesto es el de la partida y no se recorta desde el motor.
 */
function capBudget(entry: ClubFinances): void {
  const ceiling = entry.initialBudget * BUDGET_RULES.maxBudgetMultiple;
  if (entry.budget > ceiling) entry.budget = Math.round(ceiling);
}

/**
 * Tope salarial IA: reserva sobre la masa real (Arabia con factor extra,
 * con tope), con suelo por identidad del club. El dinero de traspasos ya
 * estaba anclado a la identidad (presupuesto de referencia indexado y
 * suelo de actividad); el salarial no, y esa asimetría apagaba el mercado
 * en la segunda década: caja acumulada sin margen para fichas.
 */
export function aiWageCap(clubId: string, wageBill: number, referenceBudget?: number): number {
  const profile = getClubProfile(clubId);
  const factor = profile.leagueId === SAUDI_LEAGUE_ID ? WAGE_RULES.saudiReserveFactor : 1;
  const reserve = wageReserveForBill(wageBill) * factor;
  const reference = referenceBudget ?? initialBudget(profile);
  const identityFloor = reference * WAGE_RULES.wageIdentityFloorShare * factor;
  return Math.round(Math.max(reserve, identityFloor));
}

function createFinances(clubId: string): ClubFinances {
  const profile = getClubProfile(clubId);
  const budget = initialBudget(profile);
  const wageBill = currentWageBill(clubId);
  // Fase B (P1-1): el tope salarial IA es la reserva sobre su masa real
  // (mismo criterio que el usuario), no una cifra que se auto-expande.
  const wageBudget = aiWageCap(clubId, wageBill);
  return {
    clubId,
    budget,
    initialBudget: budget,
    totalBudget: budget + wageBudget,
    wageBudget,
    wageBill,
    spent: 0,
    earned: 0,
  };
}

const finances = new Map<string, ClubFinances>();

// ============================================================================
// PRESUPUESTO DEL CLUB DEL USUARIO
// ----------------------------------------------------------------------------
// El usuario tiene un único presupuesto: el de la partida. El motor no guarda
// una copia propia (eso provocaba dobles descuentos y cifras contradictorias),
// sino que lee y escribe en el estado del juego a través de este puente.
// ============================================================================

interface UserClubBridge {
  clubId: string;
  getBudget: () => number;
  setBudget: (value: number) => void;
  getWageBudget: () => number;
  setWageBudget: (value: number) => void;
}

let userBridge: UserClubBridge | null = null;

/** Conecta el presupuesto del club del usuario con el estado de la partida. */
export function setUserClubBridge(bridge: UserClubBridge | null): void {
  userBridge = bridge;
  // El club protegido se recuerda aunque el puente se desmonte (React puede
  // desmontar y volver a montar el reloj del mercado): así la simulación
  // nunca queda un instante sin la barrera del club del usuario.
  if (bridge) setProtectedClubId(bridge.clubId);
}

/**
 * Id del club del usuario, si hay un puente activo. Lo usa `TransferEngine`
 * para que ningún club rival pueda fichar directamente a un jugador del
 * usuario: esas operaciones tienen que pasar siempre por `UserNegotiation`
 * (oferta -> aceptar/rechazar), nunca resolverse solas en la simulación
 * diaria de club contra club.
 */
export function getUserClubId(): string | null {
  return userBridge?.clubId ?? getProtectedClubId();
}

/** ¿Este club es el del usuario y tiene puente activo? */
function bridgeFor(clubId: string): UserClubBridge | null {
  return userBridge && userBridge.clubId === clubId ? userBridge : null;
}

/** Finanzas de un club (se crean bajo demanda). */
export function getFinances(clubId: string): ClubFinances {
  let entry = finances.get(clubId);
  if (!entry) {
    entry = createFinances(clubId);
    finances.set(clubId, entry);
  }
  // El club del usuario siempre refleja el presupuesto real de la partida.
  const bridge = bridgeFor(clubId);
  if (bridge) {
    // Para el club del usuario, `budget` es la bolsa TOTAL y `wageBudget`
    // mantiene el reparto original del 5%-30% (20% por defecto). La masa real
    // (`wageBill`) se sincroniza aparte: si supera la reserva, no debe inflar
    // automáticamente salarios ni reducir el dinero de fichajes. Los ingresos
    // entran en el total; las cláusulas conservan explícitamente el reparto que
    // tenía el club antes de sumar el ahorro salarial.
    const total = Math.max(0, Math.round(bridge.getBudget()));
    const currentWage = currentWageBill(clubId);
    const storedWageBudget = Math.max(0, Math.round(bridge.getWageBudget()));
    const normalizedWageBudget = preserveUserWageBudget(total, currentWage, storedWageBudget);
    entry.wageBill = currentWage;
    entry.budget = total;
    entry.wageBudget = normalizedWageBudget;
    entry.totalBudget = total;
    if (normalizedWageBudget !== storedWageBudget) bridge.setWageBudget(normalizedWageBudget);
  }
  return entry;
}

/** Sustituye las finanzas de un club (al cargar una partida guardada). */
export function setFinances(entry: ClubFinances): void {
  finances.set(entry.clubId, entry);
}

/** Instantánea de todas las finanzas conocidas (para persistir). */
export function snapshotFinances(): ClubFinances[] {
  return Array.from(finances.values()).map((entry) => ({ ...entry }));
}

/** Reinicia las finanzas de todos los clubes. */
export function resetFinances(): void {
  // Resetear el ledger interno no debe desconectar el presupuesto real de la
  // partida. `resetTransferSystem()` se ejecuta al cargar/cambiar de carrera,
  // y el puente React ya está conectado desde MarketClock. Si se borrase aquí,
  // los clausulazos posteriores se registrarían como finanzas de un club IA y
  // nunca llegarían al `budget` del jugador. La desconexión explícita se hace
  // exclusivamente con `setUserClubBridge(null)` cuando no hay equipo activo.
  finances.clear();
}

/** Dinero que un club está dispuesto a gastar en un solo fichaje. */
export function maxSpend(clubId: string): number {
  const entry = getFinances(clubId);
  const bridge = bridgeFor(clubId);
  if (bridge) {
    return Math.max(0, Math.round(entry.budget - entry.wageBudget));
  }
  const usable = entry.budget * (1 - BUDGET_RULES.reserveShare);
  return Math.max(0, Math.round(usable));
}

/** Salario máximo que el club puede ofrecer a un solo jugador. */
/** Ajusta el margen salarial disponible del club. */
export function setWageBudget(clubId: string, value: number): void {
  const entry = getFinances(clubId);
  const bridge = bridgeFor(clubId);
  if (bridge) {
    const total = Math.max(0, Math.round(bridge.getBudget()));
    const actualWageBill = currentWageBill(clubId);
    const preferredShare = total > 0 ? Math.max(0, Math.round(value)) / total : 0.2;
    const nextWage = normalizeUserWageBudget(total, actualWageBill, preferredShare);
    entry.budget = total;
    entry.wageBill = actualWageBill;
    entry.wageBudget = nextWage;
    entry.totalBudget = total;
    bridge.setBudget(total);
    bridge.setWageBudget(nextWage);
    return;
  }

  // IA: el tope salarial solo se mueve dentro de una banda sobre la masa
  // real; ajustar el tope no crea ni destruye caja de fichajes.
  const cap = Math.round(aiWageCap(clubId, entry.wageBill, entry.initialBudget) * 1.2);
  const floor = Math.round(entry.wageBill * 0.85);
  entry.wageBudget = Math.max(floor, Math.min(cap, Math.round(value)));
  entry.totalBudget = entry.budget + entry.wageBudget;
}

export function maxWageOffer(clubId: string): number {
  const entry = getFinances(clubId);
  const bridge = bridgeFor(clubId);
  if (bridge) {
    // El máximo real para un nuevo jugador es el margen libre, no el límite
    // salarial total que ya está parcialmente consumido por la plantilla.
    return Math.max(0, Math.round(entry.wageBudget - entry.wageBill));
  }

  // Fase B (P1-1): tope salarial IA real por nivel de club. Antes era
  // MAX_SAFE_INTEGER salvo Arabia. Ahora manda el menor entre el margen
  // libre de la reserva y la cuota máxima de un solo jugador; Arabia
  // conserva cuota mayor, pero también con tope.
  const profile = getClubProfile(clubId);
  const room = Math.max(0, entry.wageBudget - entry.wageBill);
  const share =
    profile.leagueId === SAUDI_LEAGUE_ID
      ? WAGE_RULES.saudiMaxShareSingle
      : WAGE_RULES.maxShareSingle;
  const singleCap = entry.wageBudget * share;
  return Math.round(Math.min(room, Math.max(singleCap, Math.min(room, WAGE_RULES.minimumWage))));
}

/**
 * Coste salarial incremental que debe reservarse al cambiar un contrato.
 * El salario anual completo ya está comprometido en una renovación: sólo
 * la diferencia positiva respecto a la ficha actual consume margen salarial.
 * En una promoción, el salario actual es 0 y por tanto consume la ficha completa.
 */
export function additionalWageCommitment(previousWage: number, newWage: number): number {
  return Math.max(0, Math.round(newWage) - Math.round(previousWage));
}

/** ¿Puede el club asumir traspaso y salario? */
export function canAfford(clubId: string, fee: number, wage: number): boolean {
  const entry = getFinances(clubId);
  const bridge = bridgeFor(clubId);
  if (bridge) {
    const cleanFee = Math.max(0, Math.round(fee));
    const cleanWage = Math.max(0, Math.round(wage));
    const transferRoom = Math.max(0, entry.budget - entry.wageBudget);
    // Para el club del usuario, el salario nuevo debe caber en el margen real:
    // presupuesto salarial asignado menos la masa salarial ya comprometida.
    const wageRoom = Math.max(0, Math.round(entry.wageBudget - entry.wageBill));
    return cleanFee <= transferRoom && cleanWage <= wageRoom;
  }
  return fee <= maxSpend(clubId) && wage <= maxWageOffer(clubId);
}

/**
 * ¿Puede el club liquidar HOY este cierre sin crear dinero?
 *
 * Es la barrera del momento de pagar (cierre diferido, obligación/opción de
 * cesión, prima y reparto salarial de una cesión), distinta de `canAfford`,
 * que además aplica el criterio de decisión de la IA (tope de un solo
 * jugador). Aquí solo manda la caja real: el fijo debe caber en el dinero de
 * fichajes disponible y el compromiso salarial *incremental* en el margen
 * salarial libre. Sin esta barrera, `registerSigning` recortaba el
 * presupuesto del comprador a 0 y el vendedor cobraba íntegro: con 1 M€ se
 * pagaban 20 M€ y aparecían 19 M€ de la nada (auditoría 2026-12-29).
 */
export function canSettleSigning(clubId: string, fee: number, wageCommitment: number): boolean {
  const cleanFee = Math.max(0, Math.round(fee));
  const cleanWage = Math.max(0, Math.round(wageCommitment));
  if (bridgeFor(clubId)) return canAfford(clubId, cleanFee, cleanWage);
  const entry = getFinances(clubId);
  const wageRoom = Math.max(0, Math.round(entry.wageBudget - entry.wageBill));
  return cleanFee <= maxSpend(clubId) && cleanWage <= wageRoom;
}

/** Registra un fichaje: el fijo consume presupuesto de fichajes y el sueldo margen salarial. */
export function registerSigning(clubId: string, fee: number, wage: number): void {
  const entry = getFinances(clubId);
  const bridge = bridgeFor(clubId);
  const cleanFee = Math.max(0, Math.round(fee));
  const cleanWage = Math.max(0, Math.round(wage));

  if (bridge) {
    // La cláusula/traspaso sale exclusivamente de la bolsa de fichajes:
    // `budget` es el total y `wageBudget` la reserva salarial dentro de ese
    // total. El nuevo sueldo consume margen salarial al aumentar `wageBill`,
    // pero no vuelve a descontarse de la caja de fichajes.
    const nextTotal = Math.max(0, entry.budget - cleanFee);
    // completeTransfer ya ha movido al jugador y actualizado su contrato;
    // leer la masa salarial real evita sumar dos veces el sueldo del fichaje.
    const nextBill = currentWageBill(clubId);

    entry.budget = nextTotal;
    entry.wageBill = nextBill;
    entry.spent += cleanFee;
    entry.totalBudget = nextTotal;
    bridge.setBudget(nextTotal);
    // `wageBudget` permanece igual: el salario pactado reduce el margen
    // disponible mediante wageBudget - wageBill, no reduciendo la asignación.
    return;
  }

  entry.budget = Math.max(0, entry.budget - cleanFee);
  entry.spent += cleanFee;
  entry.wageBill += cleanWage;
  // El tope salarial no se auto-expande: el fichaje consume margen.
  entry.totalBudget = entry.budget + entry.wageBudget;
}

/** Registra una renovación contractual y actualiza la economía correspondiente.
 * El club del usuario mantiene su puente de presupuesto; los clubes IA consumen
 * el incremento salarial y la prima de su presupuesto interno.
 */
export function registerRenewal(
  clubId: string,
  previousWage: number,
  newWage: number,
  signingBonus: number,
): void {
  const entry = getFinances(clubId);
  const delta = Math.round(newWage) - Math.round(previousWage);
  const bonus = Math.max(0, Math.round(signingBonus));
  const bridge = bridgeFor(clubId);

  if (bridge) {
    // Renovar no implica pagar el salario anual completo por adelantado. Sólo
    // se compromete la diferencia entre la ficha nueva y la actual, reduciendo
    // el margen salarial (límite menos masa real). La prima sí sale de fichajes.
    // La mejora salarial consume capacidad dentro de la bolsa salarial, no
    // presupuesto de fichajes. Solo la prima es un pago inmediato de caja.
    const nextTotal = Math.max(0, entry.budget - bonus);
    const nextBill = Math.max(0, Math.round(entry.wageBill + delta));
    const nextWageBudget = preserveUserWageBudget(nextTotal, nextBill, entry.wageBudget);
    entry.budget = nextTotal;
    entry.wageBill = nextBill;
    entry.wageBudget = nextWageBudget;
    entry.spent += bonus;
    entry.totalBudget = nextTotal;
    bridge.setBudget(nextTotal);
    bridge.setWageBudget(nextWageBudget);
    return;
  }

  // Fase H: la subida salarial consume margen salarial (vía wageBill), no
  // caja de fichajes. Descontar también el delta del presupuesto era un
  // doble cargo que drenaba a los clubes modestos en cada ciclo de
  // renovaciones y empujaba a dejar expirar contratos. Solo la prima es
  // pago inmediato de caja (como en el club del usuario).
  entry.budget = Math.max(0, entry.budget - bonus);
  entry.spent += bonus;
  entry.wageBill = Math.max(0, Math.round(entry.wageBill + delta));
  // Para la IA wageBudget es el tope salarial fijo hasta la próxima
  // recalibración (ventana/temporada): la subida consume margen, no lo crea.
  entry.totalBudget = entry.budget + entry.wageBudget;
}

/** Registra una venta: parte del ingreso vuelve al presupuesto. */
export function registerSale(
  clubId: string,
  fee: number,
  wage: number,
  addClauseWageSavingsToBudget = false,
): void {
  const entry = getFinances(clubId);
  const bridge = bridgeFor(clubId);
  const cleanFee = Math.max(0, Math.round(fee));
  const cleanWage = Math.max(0, Math.round(wage));

  if (bridge) {
    // En un clausulazo pagado por otro club, el usuario recibe tanto el precio
    // íntegro de la cláusula como el ahorro salarial anual del jugador. El
    // salario deja de formar parte de la masa porque el jugador ya salió de la
    // plantilla antes de registrar la venta. En una venta normal sólo se suma
    // el precio, conservando el comportamiento habitual.
    const releasedWage = addClauseWageSavingsToBudget ? cleanWage : 0;
    const nextTotal = Math.max(0, entry.budget + cleanFee + releasedWage);
    const nextBill = currentWageBill(clubId);
    // El precio de la cláusula y el salario anual liberado van íntegros al
    // presupuesto de fichajes. La bolsa salarial asignada no se recalcula ni
    // absorbe parte del ingreso: permanece como estaba, mientras la masa real
    // baja al desaparecer el contrato del jugador vendido.
    const nextWageBudget = preserveUserWageBudget(nextTotal, nextBill, entry.wageBudget);

    entry.budget = nextTotal;
    entry.wageBill = nextBill;
    entry.wageBudget = nextWageBudget;
    entry.earned += cleanFee;
    entry.totalBudget = nextTotal;
    bridge.setBudget(nextTotal);
    bridge.setWageBudget(nextWageBudget);
    return;
  }

  // Los gigantes reinvierten prácticamente todo lo obtenido por ventas; en
  // clubes medianos se mantiene una parte de colchón. Así una venta masiva
  // transforma de verdad el mercado del verano del club.
  const profile = getClubProfile(clubId);
  const reinvestmentRate =
    profile.reputation >= 0.9 && profile.financialPower >= 0.78
      ? 0.97
      : profile.reputation >= 0.78 && profile.financialPower >= 0.62
        ? 0.92
        : BUDGET_RULES.saleReinvestment;
  entry.budget += Math.round(cleanFee * reinvestmentRate);
  entry.earned += cleanFee;
  entry.wageBill = Math.max(0, entry.wageBill - cleanWage);
  entry.totalBudget = entry.budget + entry.wageBudget;
  capBudget(entry);
}

/** Acredita ingresos de fichajes al club del usuario sin redistribuirlos a salarios. */
export function creditUserTransferBudget(clubId: string, amount: number): void {
  const bridge = bridgeFor(clubId);
  if (!bridge) return;
  const cleanAmount = Math.max(0, Math.round(amount));
  if (cleanAmount <= 0) return;
  const entry = getFinances(clubId);
  const nextTotal = Math.max(0, entry.budget + cleanAmount);
  const nextBill = currentWageBill(clubId);
  const nextWageBudget = preserveUserWageBudget(nextTotal, nextBill, entry.wageBudget);
  entry.budget = nextTotal;
  entry.wageBill = nextBill;
  entry.wageBudget = nextWageBudget;
  entry.totalBudget = nextTotal;
  entry.earned += cleanAmount;
  // No redistribuir ingresos a salarios: todo el abono es presupuesto de fichajes.
  bridge.setBudget(nextTotal);
  bridge.setWageBudget(nextWageBudget);
}

/**
 * Liquida un pago de futura venta (sell-on): el club que revende entrega el
 * importe al club que se reservó el porcentaje en la venta anterior.
 *
 * Se llama DESPUÉS de `registerSale` del vendedor, así que su presupuesto ya
 * recibió el fijo (íntegro si es el usuario; la parte reinvertible si es IA,
 * siempre ≥85% del fijo) y el sell-on (≤50% del fijo) nunca lo deja en
 * negativo ni necesita recorte a 0. El beneficiario cobra como un ingreso de
 * venta más: íntegro para el usuario, con su tasa de reinversión para la IA.
 */
export function registerSellOnPayout(
  payerClubId: string,
  beneficiaryClubId: string,
  amount: number,
): void {
  const cleanAmount = Math.max(0, Math.round(amount));
  if (cleanAmount <= 0 || payerClubId === beneficiaryClubId) return;
  const entry = getFinances(payerClubId);
  const bridge = bridgeFor(payerClubId);
  if (bridge) {
    const nextTotal = Math.max(0, entry.budget - cleanAmount);
    const nextBill = currentWageBill(payerClubId);
    const nextWageBudget = preserveUserWageBudget(nextTotal, nextBill, entry.wageBudget);
    entry.budget = nextTotal;
    entry.wageBill = nextBill;
    entry.wageBudget = nextWageBudget;
    entry.spent += cleanAmount;
    entry.totalBudget = nextTotal;
    bridge.setBudget(nextTotal);
    bridge.setWageBudget(nextWageBudget);
  } else {
    entry.budget = Math.max(0, entry.budget - cleanAmount);
    entry.spent += cleanAmount;
    entry.totalBudget = entry.budget + entry.wageBudget;
  }
  registerSale(beneficiaryClubId, cleanAmount, 0);
}

/**
 * Si el contrato del jugador trae un porcentaje de futura venta con
 * beneficiario distinto del vendedor, lo liquida sobre el fijo de esta
 * reventa y devuelve el pago. Sin beneficiario (porcentaje puesto al listar
 * a un canterano, aún sin vender) no hay nada que pagar en esta venta: ese
 * porcentaje es el que se reserva para la siguiente.
 */
export function settleSellOnEntitlement(
  player: MarketPlayer,
  sellerClubId: string,
  fee: number,
): { beneficiaryClubId: string; percent: number; amount: number } | null {
  const beneficiaryClubId = player.contract.futureSaleBeneficiaryClubId;
  const percentPoints = Math.max(0, Math.min(50, player.contract.futureSalePercentage ?? 0));
  if (!beneficiaryClubId || beneficiaryClubId === sellerClubId || percentPoints <= 0) return null;
  const percent = percentPoints / 100;
  const amount = Math.round(Math.max(0, fee) * percent);
  if (amount <= 0) return null;
  registerSellOnPayout(sellerClubId, beneficiaryClubId, amount);
  return { beneficiaryClubId, percent, amount };
}

/**
 * Registra el ahorro salarial de una cesión con reparto de sueldo.
 * El sueldo que asume el cesionario libera margen salarial del
 * propietario, pero NO es un ingreso en caja: la única caja de la
 * cesión es la prima (registerSale). Sumarlo también al presupuesto
 * ingresaba esa parte dos veces en la liquidación automática al
 * avanzar días, mientras el cierre manual solo ingresaba la prima
 * (auditoría 22-12-2026 noche: prima 700.000 €, presupuesto
 * +2.579.558 € al sumar la mitad cubierta de la ficha).
 */
export function registerLoanOut(clubId: string, wage: number, wageShareCovered: number): void {
  const entry = getFinances(clubId);
  const bridge = bridgeFor(clubId);
  const savedWage = Math.max(0, Math.round(wage * clamp(wageShareCovered, 0, 1)));

  if (bridge) {
    // La masa real ya refleja el reparto (getClubWageBill): solo se
    // resincroniza, sin mover la caja ni la bolsa salarial asignada.
    entry.wageBill = currentWageBill(clubId);
    entry.wageBudget = preserveUserWageBudget(entry.budget, entry.wageBill, entry.wageBudget);
    entry.totalBudget = entry.budget;
    bridge.setWageBudget(entry.wageBudget);
    return;
  }
  entry.wageBill = Math.max(0, entry.wageBill - savedWage);
}

/** Recalcula la masa salarial del club desde los contratos reales del mercado. */
export function syncWageBill(clubId: string): number {
  const entry = getFinances(clubId);
  const actual = currentWageBill(clubId);
  entry.wageBill = actual;

  const bridge = bridgeFor(clubId);
  if (bridge) {
    const total = Math.max(0, Math.round(bridge.getBudget()));
    const wageBudget = preserveUserWageBudget(total, actual, entry.wageBudget);
    entry.budget = total;
    entry.wageBudget = wageBudget;
    entry.totalBudget = total;
    bridge.setWageBudget(wageBudget);
  } else {
    entry.totalBudget = entry.budget + entry.wageBudget;
  }
  return actual;
}

/** ¿El club necesita vender para poder operar? */
export function needsToSell(clubId: string): boolean {
  const entry = getFinances(clubId);
  return entry.budget < entry.initialBudget * 0.1 || entry.wageBill > entry.wageBudget;
}

/**
 * Reinicia la ventana: ingresos por premios y nuevo colchón.
 * `window` permite aplicar el suelo de actividad de fase H solo al abrir
 * una ventana de fichajes (verano/invierno), no al cerrarla.
 */
export function refillForNewWindow(
  clubId: string,
  window: "summer" | "winter" | "closed" = "summer",
): void {
  const entry = getFinances(clubId);
  // El presupuesto del usuario lo gestiona la partida (temporadas, premios).
  if (bridgeFor(clubId)) {
    entry.spent = 0;
    entry.earned = 0;
    entry.wageBill = currentWageBill(clubId);
    const total = Math.max(0, Math.round(entry.budget));
    entry.wageBudget = preserveUserWageBudget(total, entry.wageBill, entry.wageBudget);
    entry.totalBudget = total;
    bridgeFor(clubId)?.setWageBudget(entry.wageBudget);
    return;
  }

  // Fase B (P1-1): sin refill infinito; los ingresos de verdad llegan en
  // la liquidación de temporada (con gastos).
  // Fase H (suelo de actividad): al abrir el verano ningún club IA entra
  // con menos del 50% de su presupuesto de referencia ni en invierno con
  // menos del 30% (adelanto de TV/patrocinios). Sin este suelo, un club
  // que gastó fuerte un verano quedaba fuera del mercado de pago durante
  // años y el mundo entero se apagaba en cascada; con él, la actividad de
  // la ventana 10 se mantiene del mismo orden que la de la 1 sin crear
  // dinero por encima del techo anti-saturación (capBudget).
  const activityFloorShare =
    window === "summer"
      ? BUDGET_RULES.summerActivityFloorShare
      : window === "winter"
        ? BUDGET_RULES.winterActivityFloorShare
        : 0;
  if (activityFloorShare > 0) {
    // El suelo es proporcional pero con techo blando: un gigante no
    // necesita que le repongan 100 M€ cada verano para seguir activo, y
    // hacerlo inflaba el gasto total y el fichaje récord temporada a
    // temporada (ronda 2 del harness fase H: gasto t5 > t1 x1,2).
    const proportional = entry.initialBudget * activityFloorShare;
    const softCap =
      window === "summer"
        ? 45_000_000 + entry.initialBudget * 0.18
        : 25_000_000 + entry.initialBudget * 0.1;
    entry.budget = Math.max(entry.budget, Math.round(Math.min(proportional, softCap)));
  } else if (entry.budget < entry.initialBudget) {
    entry.budget = Math.max(
      BUDGET_RULES.floor,
      Math.round(entry.budget + entry.initialBudget * BUDGET_RULES.windowRefill),
    );
  }
  capBudget(entry);
  entry.spent = 0;
  entry.earned = 0;
  entry.wageBill = currentWageBill(clubId);
  // Recalibración del tope salarial sobre la masa actual de la plantilla.
  entry.wageBudget = aiWageCap(clubId, entry.wageBill, entry.initialBudget);
  entry.totalBudget = entry.budget + entry.wageBudget;
}

/** Restaura las finanzas guardadas en una partida. */
export function restoreFinances(entries: readonly ClubFinances[]): void {
  finances.clear();
  for (const entry of entries) {
    const copy = { ...entry, totalBudget: entry.totalBudget ?? entry.budget + entry.wageBudget };
    // Migra topes salariales inflados de partidas antiguas al nuevo tope.
    if (!bridgeFor(copy.clubId)) {
      copy.wageBudget = Math.min(
        copy.wageBudget,
        Math.round(aiWageCap(copy.clubId, copy.wageBill, copy.initialBudget) * 1.2),
      );
      copy.totalBudget = copy.budget + copy.wageBudget;
    }
    // Migra partidas guardadas antes del techo de presupuesto: sin esto, una
    // partida vieja con un club de la IA ya inflado a cientos o miles de
    // millones se quedaría así para siempre, porque `capBudget` sólo actúa
    // en los puntos donde el presupuesto crece (relleno de ventana, ventas),
    // no al cargar. No se toca el club del usuario (no pasa por aquí: su
    // presupuesto vive en el estado de la partida, no en este mapa).
    if (!bridgeFor(copy.clubId)) capBudget(copy);
    finances.set(copy.clubId, copy);
  }
}
