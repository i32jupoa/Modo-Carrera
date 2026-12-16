/**
 * Modelo puro de la pantalla de Finanzas (Fase J, P1-11).
 *
 * Todo sale de datos que ya constan en la partida; nada se inventa:
 * - Presupuesto: `playersStore` (total = fichajes + reserva salarial,
 *   masa salarial real `wageBill`), el mismo reparto que Mercado/Central.
 * - Ingresos: avisos `financial_income` del buzón de temporada
 *   (`save.seasonNotifications`, con importe y categoría: premios UEFA/
 *   continentales, liquidación anual…), solo de la temporada actual.
 * - Compras/ventas: historial de traspasos del club
 *   (`transfersForClub`), filtrado a la ventana de la temporada actual.
 *   Si no constan operaciones, la UI lo dice; no se afirma un gasto de 0.
 * - Objetivos: los textos de `getRealisticTeamObjectives` cruzados con la
 *   clasificación real del save, la copa nacional y la participación
 *   continental de esta temporada. El cumplimiento derivado aquí
 *   alimenta la confianza real de la directiva (Fase L, clubLife).
 */
import { leagueHasRelegation } from "@/lib/teamObjectives";
import type { SaveGame } from "@/lib/store";
import type { TransferRecord } from "@/lib/transfers/types";

export type ObjectiveStatus =
  | "cumplido"
  | "en-objetivo"
  | "cerca"
  | "en-riesgo"
  | "no-cumplido"
  | "sin-empezar"
  | "sin-metrica";

export interface ObjectiveTracking {
  /** Texto del objetivo tal y como lo fija la directiva. */
  goal: string;
  status: ObjectiveStatus;
  statusLabel: string;
  /** Qué dice la partida hoy sobre este objetivo. */
  detail: string;
  /** Peso en la confianza (el objetivo principal pesa el doble). */
  weight: number;
}

export interface IncomeLine {
  id: string;
  date: string;
  category: string;
  message: string;
  amount: number;
}

export interface TransferLine {
  id: string;
  date: string;
  playerName: string;
  direction: "in" | "out";
  fee: number;
  type: string;
  isReleaseClause: boolean;
}

export interface ContinentalPresence {
  key: string;
  name: string;
  phaseLabel: string;
  champion: boolean;
}

export interface FinanceReport {
  season: string;
  /** Presupuesto total del club (fichajes + reserva salarial). */
  totalBudget: number;
  /** Disponible para fichajes: total − reserva salarial. */
  transferBudget: number;
  /** Reserva/asignación salarial dentro del total. */
  wageBudget: number;
  /** Masa salarial anual real de la plantilla. */
  wageBill: number;
  /** Margen salarial libre: reserva − masa (nunca negativo). */
  wageRoom: number;
  /** Exceso de masa sobre la reserva, si lo hay. */
  wageOver: number;
  income: IncomeLine[];
  incomeTotal: number;
  purchases: TransferLine[];
  sales: TransferLine[];
  purchasesTotal: number;
  salesTotal: number;
  /** Ventas − compras de la temporada (solo operaciones registradas). */
  transferBalance: number;
  /** ¿Consta alguna operación del club en el historial esta temporada? */
  hasTransferRecords: boolean;
  leaguePosition: number | null;
  leagueSize: number;
  leaguePlayed: number;
  leaguePoints: number | null;
  objectives: ObjectiveTracking[];
  /** 0-100 derivado del cumplimiento; null si aún no se puede valorar. */
  boardConfidence: number | null;
  boardConfidenceLabel: string;
  continental: ContinentalPresence[];
}

const STATUS_LABEL: Record<ObjectiveStatus, string> = {
  cumplido: "Cumplido",
  "en-objetivo": "En objetivo ahora mismo",
  cerca: "Cerca",
  "en-riesgo": "En riesgo",
  "no-cumplido": "No cumplido",
  "sin-empezar": "Sin empezar",
  "sin-metrica": "Sin métrica directa",
};

/** Puntuación de cada estado para la confianza de la directiva. */
const STATUS_SCORE: Partial<Record<ObjectiveStatus, number>> = {
  cumplido: 100,
  "en-objetivo": 90,
  cerca: 60,
  "en-riesgo": 30,
  "no-cumplido": 0,
};

function seasonWindow(season: string): { from: string; to: string } | null {
  const startYear = Number.parseInt(String(season).slice(0, 4), 10);
  if (!Number.isFinite(startYear)) return null;
  return { from: `${startYear}-07-01`, to: `${startYear + 1}-07-01` };
}

const CUP_ROUND_DEPTH: Record<string, number> = {
  preliminar: 0,
  r64: 1,
  r32: 2,
  dieciseisavos: 2,
  r16: 3,
  octavos: 3,
  qf: 4,
  cuartos: 4,
  sf: 5,
  semifinales: 5,
  final: 6,
};

const CUP_ROUND_LABEL: Record<string, string> = {
  preliminar: "ronda preliminar",
  r64: "treintaidosavos",
  r32: "dieciseisavos",
  dieciseisavos: "dieciseisavos",
  r16: "octavos de final",
  octavos: "octavos de final",
  qf: "cuartos de final",
  cuartos: "cuartos de final",
  sf: "semifinales",
  semifinales: "semifinales",
  final: "la final",
};

function cupRoundKey(round: string | undefined): string {
  return String(round ?? "")
    .trim()
    .toLowerCase()
    .split(/[·-]/)[0]
    .trim();
}

interface CupProgress {
  /** ¿Consta copa para la liga del usuario en el save? */
  known: boolean;
  champion: boolean;
  eliminatedAt: string | null;
  /** Ronda más avanzada alcanzada (jugada o por jugar). */
  furthestRound: string | null;
  furthestDepth: number;
  alive: boolean;
}

function cupProgress(save: SaveGame): CupProgress {
  const fixtures = save.cupFixtures?.[save.myLeague] ?? [];
  const mine = fixtures.filter((f) => f.homeId === save.myTeamId || f.awayId === save.myTeamId);
  const champion = save.cupChampion?.[save.myLeague] === save.myTeamId;
  let furthestRound: string | null = null;
  let furthestDepth = -1;
  let eliminatedAt: string | null = null;
  for (const fixture of mine) {
    const key = cupRoundKey(fixture.round);
    const depth = CUP_ROUND_DEPTH[key] ?? -1;
    if (depth > furthestDepth) {
      furthestDepth = depth;
      furthestRound = CUP_ROUND_LABEL[key] ?? fixture.round ?? null;
    }
    if (fixture.result && !champion) {
      const myGoals =
        fixture.homeId === save.myTeamId ? fixture.result.homeGoals : fixture.result.awayGoals;
      const rivalGoals =
        fixture.homeId === save.myTeamId ? fixture.result.awayGoals : fixture.result.homeGoals;
      const penalties = (
        fixture.result as {
          penalties?: { homeGoals: number; awayGoals: number };
        }
      ).penalties;
      const lostOnPens =
        myGoals === rivalGoals && penalties
          ? fixture.homeId === save.myTeamId
            ? penalties.homeGoals < penalties.awayGoals
            : penalties.awayGoals < penalties.homeGoals
          : false;
      if (myGoals < rivalGoals || lostOnPens) {
        eliminatedAt = CUP_ROUND_LABEL[key] ?? fixture.round ?? "una ronda anterior";
      }
    }
  }
  return {
    known: fixtures.length > 0,
    champion,
    eliminatedAt,
    furthestRound,
    furthestDepth,
    alive: !champion && !eliminatedAt,
  };
}

const CONTINENTAL_DEFS: Array<{
  key: string;
  name: string;
  stateKey: "ucl" | "uel" | "uecl" | "libertadores" | "sudamericana" | "afc";
  championKey:
    | "uclChampion"
    | "uelChampion"
    | "ueclChampion"
    | "libertadoresChampion"
    | "sudamericanaChampion"
    | "afcChampion";
}> = [
  { key: "ucl", name: "Champions League", stateKey: "ucl", championKey: "uclChampion" },
  { key: "uel", name: "Europa League", stateKey: "uel", championKey: "uelChampion" },
  { key: "uecl", name: "Conference League", stateKey: "uecl", championKey: "ueclChampion" },
  {
    key: "libertadores",
    name: "Copa Libertadores",
    stateKey: "libertadores",
    championKey: "libertadoresChampion",
  },
  {
    key: "sudamericana",
    name: "Copa Sudamericana",
    stateKey: "sudamericana",
    championKey: "sudamericanaChampion",
  },
  { key: "afc", name: "AFC Champions League Elite", stateKey: "afc", championKey: "afcChampion" },
];

function continentalPresence(save: SaveGame): ContinentalPresence[] {
  const out: ContinentalPresence[] = [];
  for (const def of CONTINENTAL_DEFS) {
    const state = save[def.stateKey] as
      { participants?: string[]; phase?: string } | null | undefined;
    if (!state?.participants?.includes(save.myTeamId)) continue;
    const champion = save[def.championKey] === save.myTeamId;
    out.push({
      key: def.key,
      name: def.name,
      champion,
      phaseLabel: champion
        ? "Campeón esta temporada"
        : state.phase
          ? `En curso · fase: ${state.phase}`
          : "En curso",
    });
  }
  return out;
}

type GoalKind =
  | "title"
  | "continental-qualification"
  | "promotion-direct"
  | "playoffs"
  | "mid-upper"
  | "survival"
  | "cup"
  | "generic";

function classifyGoal(goal: string): GoalKind {
  const text = goal.toLowerCase();
  if (/copa nacional/.test(text)) return "cup";
  if (/europeas o continentales/.test(text)) return "continental-qualification";
  if (/ascenso directo/.test(text)) return "promotion-direct";
  if (/playoff|promoción|playoffs/.test(text)) return "playoffs";
  if (
    /título|mls cup|campeonato uruguayo|apertura|finalización|clausura|puestos más altos/.test(text)
  ) {
    return "title";
  }
  if (/mitad superior/.test(text)) return "mid-upper";
  if (/permanencia|últimos puestos|zona baja|fondo/.test(text)) return "survival";
  return "generic";
}

/**
 * Zona de posiciones que cumple el objetivo. Cuando el juego no guarda las
 * plazas exactas (Europa/continental, playoffs), se usa la misma franja
 * relativa con la que se generó el objetivo y la UI la marca como aprox.
 */
function targetBand(
  kind: GoalKind,
  leagueSize: number,
): { maxPosition: number; approx: boolean } | null {
  switch (kind) {
    case "title":
      return { maxPosition: 1, approx: false };
    case "promotion-direct":
      return { maxPosition: 2, approx: true };
    case "continental-qualification":
      return { maxPosition: Math.max(2, Math.ceil(leagueSize * 0.3)), approx: true };
    case "playoffs":
      return { maxPosition: Math.max(2, Math.ceil(leagueSize * 0.34)), approx: true };
    case "mid-upper":
      return { maxPosition: Math.ceil(leagueSize / 2), approx: false };
    case "survival":
      // Fuera de los tres últimos puestos (zona de peligro aprox.).
      return { maxPosition: Math.max(1, leagueSize - 3), approx: true };
    default:
      return null;
  }
}

export function buildFinanceReport(args: {
  save: SaveGame;
  /** Presupuesto total y reserva/masa salarial de playersStore. */
  budget: number;
  wageBudget: number;
  wageBill: number;
  /** Textos de getRealisticTeamObjectives para el club del usuario. */
  objectives: string[];
  /** Historial de traspasos del club (transfersForClub). */
  clubTransfers: readonly TransferRecord[];
}): FinanceReport {
  const { save } = args;
  const totalBudget = Math.max(0, Math.round(args.budget || 0));
  const wageBudget = Math.max(0, Math.round(args.wageBudget || 0));
  const wageBill = Math.max(0, Math.round(args.wageBill || 0));

  // --- Ingresos conocidos de la temporada (buzón) ---
  const income: IncomeLine[] = (save.seasonNotifications ?? [])
    .filter(
      (item) =>
        item.type === "financial_income" &&
        item.season === save.season &&
        Number.isFinite(Number(item.amount)) &&
        Number(item.amount) > 0,
    )
    .map((item) => ({
      id: item.id,
      date: item.date,
      category: item.category ?? "Ingreso del club",
      message: item.message,
      amount: Math.round(Number(item.amount)),
    }))
    .sort((a, b) => b.date.localeCompare(a.date));

  // --- Compras/ventas registradas esta temporada ---
  const window = seasonWindow(save.season);
  const seasonTransfers = args.clubTransfers.filter(
    (record) => !window || (record.date >= window.from && record.date < window.to),
  );
  const toLine = (record: TransferRecord): TransferLine => ({
    id: record.id,
    date: record.date,
    playerName: record.playerName,
    direction: record.toClubId === save.myTeamId ? "in" : "out",
    fee: Math.max(0, Math.round(record.fee || 0)),
    type: record.type,
    isReleaseClause: Boolean(record.isReleaseClause),
  });
  // Solo operaciones permanentes/agente libre mueven la caja de fichajes;
  // las cesiones se cuentan en el historial pero no como compra/venta.
  const permanent = seasonTransfers.filter(
    (record) => record.type === "permanent" || record.type === "free",
  );
  const purchases = permanent
    .filter((record) => record.toClubId === save.myTeamId)
    .map(toLine)
    .sort((a, b) => b.date.localeCompare(a.date));
  const sales = permanent
    .filter((record) => record.fromClubId === save.myTeamId)
    .map(toLine)
    .sort((a, b) => b.date.localeCompare(a.date));
  const purchasesTotal = purchases.reduce((sum, line) => sum + line.fee, 0);
  const salesTotal = sales.reduce((sum, line) => sum + line.fee, 0);

  // --- Clasificación real ---
  const standings = save.standings?.[save.myLeague] ?? [];
  const myIndex = standings.findIndex((row) => row.teamId === save.myTeamId);
  const myRow = myIndex >= 0 ? standings[myIndex] : null;
  const leaguePosition = myRow
    ? typeof myRow.position === "number" && myRow.position > 0
      ? myRow.position
      : myIndex + 1
    : null;
  const leagueSize = standings.length;
  const leaguePlayed = myRow?.played ?? 0;
  const leagueFixtures = save.fixtures?.[save.myLeague] ?? [];
  const myLeagueFixtures = leagueFixtures.filter(
    (f) => f.homeId === save.myTeamId || f.awayId === save.myTeamId,
  );
  const seasonFinished = myLeagueFixtures.length > 0 && myLeagueFixtures.every((f) => f.result);
  const cup = cupProgress(save);
  const continental = continentalPresence(save);

  // --- Seguimiento de objetivos ---
  const objectives: ObjectiveTracking[] = args.objectives.map((goal, index) => {
    const weight = index === 0 ? 2 : 1;
    const kind = classifyGoal(goal);
    const done = (status: ObjectiveStatus, detail: string): ObjectiveTracking => ({
      goal,
      status,
      statusLabel: STATUS_LABEL[status],
      detail,
      weight,
    });

    if (kind === "cup") {
      if (!cup.known) {
        return done("sin-metrica", "La copa nacional aún no consta en la partida.");
      }
      if (cup.champion) return done("cumplido", "Campeón de copa esta temporada.");
      // «Rondas decisivas» = cuartos en adelante.
      if (cup.eliminatedAt) {
        return cup.furthestDepth >= CUP_ROUND_DEPTH.qf
          ? done("cumplido", `Eliminado en ${cup.eliminatedAt}: llegó a las rondas decisivas.`)
          : done("no-cumplido", `Eliminado en ${cup.eliminatedAt}, antes de las rondas decisivas.`);
      }
      if (cup.furthestDepth >= CUP_ROUND_DEPTH.qf) {
        return done("en-objetivo", `Sigue vivo en copa: ya está en ${cup.furthestRound}.`);
      }
      return done(
        "cerca",
        cup.furthestRound
          ? `Sigue vivo en copa (próxima ronda: ${cup.furthestRound}); faltan las rondas decisivas.`
          : "La copa aún no ha empezado para tu club.",
      );
    }

    const band = targetBand(kind, leagueSize);
    if (!band || leaguePosition === null || leagueSize === 0) {
      return done(
        "sin-metrica",
        kind === "generic"
          ? "Objetivo de gestión: la partida no guarda una métrica directa para medirlo."
          : "Todavía no hay clasificación para medirlo.",
      );
    }
    if (leaguePlayed === 0) {
      return done("sin-empezar", "La liga aún no ha empezado: se valorará cuando ruede el balón.");
    }
    const positionText = `Vas ${leaguePosition}º de ${leagueSize} con ${myRow?.points ?? 0} pts en ${leaguePlayed} partidos`;
    const bandText = band.approx
      ? `zona objetivo aprox.: hasta el ${band.maxPosition}º`
      : `zona objetivo: hasta el ${band.maxPosition}º`;
    const inside = leaguePosition <= band.maxPosition;
    if (seasonFinished) {
      return inside
        ? done("cumplido", `${positionText} al cierre de la temporada (${bandText}).`)
        : done("no-cumplido", `${positionText} al cierre de la temporada (${bandText}).`);
    }
    if (inside) return done("en-objetivo", `${positionText} (${bandText}).`);
    // En zona de peligro no hay «cerca»: la permanencia está en riesgo
    // aunque el puesto que salva esté a uno o dos puestos.
    if (kind === "survival") {
      const note = leagueHasRelegation(String(save.myLeague))
        ? ""
        : " En tu liga no hay descenso modelado, pero la directiva quiere salir del fondo.";
      return done("en-riesgo", `${positionText}, en zona de peligro (${bandText}).${note}`);
    }
    const gap = leaguePosition - band.maxPosition;
    if (gap <= 3) {
      return done(
        "cerca",
        `${positionText}; a ${gap} ${gap === 1 ? "puesto" : "puestos"} de la zona objetivo (${bandText}).`,
      );
    }
    return done("en-riesgo", `${positionText} (${bandText}).`);
  });

  // --- Confianza derivada del cumplimiento ---
  let weighted = 0;
  let weights = 0;
  for (const objective of objectives) {
    const score = STATUS_SCORE[objective.status];
    if (score === undefined) continue;
    weighted += score * objective.weight;
    weights += objective.weight;
  }
  const boardConfidence = weights > 0 ? Math.round(weighted / weights) : null;
  const boardConfidenceLabel =
    boardConfidence === null
      ? "Aún sin valorar"
      : boardConfidence >= 80
        ? "Alta"
        : boardConfidence >= 55
          ? "Media"
          : boardConfidence >= 35
            ? "Baja"
            : "Muy baja";

  return {
    season: save.season,
    totalBudget,
    transferBudget: Math.max(0, totalBudget - wageBudget),
    wageBudget,
    wageBill,
    wageRoom: Math.max(0, wageBudget - wageBill),
    wageOver: Math.max(0, wageBill - wageBudget),
    income,
    incomeTotal: income.reduce((sum, line) => sum + line.amount, 0),
    purchases,
    sales,
    purchasesTotal,
    salesTotal,
    transferBalance: salesTotal - purchasesTotal,
    hasTransferRecords: seasonTransfers.length > 0,
    leaguePosition,
    leagueSize,
    leaguePlayed,
    leaguePoints: myRow?.points ?? null,
    objectives,
    boardConfidence,
    boardConfidenceLabel,
    continental,
  };
}
