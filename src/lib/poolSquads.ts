/**
 * Registro en la partida de los clubes pool materializados (fase H).
 *
 * Un club pool que asciende a una liga jugable —o que juega la «segunda
 * simulada» contra el usuario descendido— recibe una plantilla profesional
 * generada acorde a la liga (`poolMaterialize.ts`), registrada como
 * jugadores dinámicos con override de club, igual que un canterano
 * promovido: así persisten en el snapshot de la partida, progresan,
 * tienen contrato/valor de mercado y su media de club sigue a la
 * plantilla entre temporadas. Cada rollover se repone lo que falte
 * (retiradas, contratos agotados, ventas al usuario) para que el club no
 * vuelva a quedarse fantasma a las tres temporadas.
 */
import {
  LEAGUES,
  getTeamLeagueId,
  setActiveTeamLeagueOverrides,
  teamById,
  teamsByLeague,
  type LeagueId,
} from "@/data/teams";
import { bestStartingLineup, marketValueFor } from "@/data/players";
import { POOL_TEAM_BY_ID, isPoolTeamId, poolDivisionFor } from "@/lib/leagueFormats/poolClubs";
import {
  generatePoolSquad,
  poolMedianRating,
  poolTargetXiRating,
  xiMeanRating,
  type GeneratedPoolPlayer,
} from "@/lib/leagueFormats/poolMaterialize";
import { isPoolLeagueId } from "@/lib/leagueFormats/playoffFormats";
import type { PosCode } from "@/lib/positions";
import { initializeDynamicStats } from "@/lib/playerProgression";
import {
  defaultStats,
  fcPlayerById,
  materializedPoolClubIds,
  refreshTeamRatingFromSquad,
  registerDynamicPlayer,
  setPlayerClub,
  squadForTeam,
  usePlayersStore,
  type FcPlayer,
} from "@/store/playersStore";
import {
  getPlayer as getMarketPlayer,
  registerDynamicMarketPlayer,
} from "@/lib/transfers/PlayerIndex";
import { aiWageCap, getFinances, setFinances } from "@/lib/transfers/BudgetManager";
import { estimateAnnualWage } from "@/lib/transfers/SalaryEngine";

export type PoolEnsureSaveView = {
  teamLeagueOverrides?: Record<string, string> | null;
  myTeamId: string;
  season?: string;
  calendarSeed?: number;
  faseL?: {
    competitions?: Record<string, { participants?: string[] }>;
    fixtures?: Array<{ homeId: string; awayId: string }>;
  } | null;
};

export type PoolEnsureResult = {
  /** Clubes que recibieron plantilla completa en esta pasada. */
  materialized: string[];
  /** Clubes repuestos (les faltaban jugadores/posiciones). */
  toppedUp: string[];
  /** Media de XI resultante por club tocado. */
  xiRatingByClub: Record<string, number>;
};

const EA_POSITION: Record<PosCode, string> = {
  GK: "GK",
  DFC: "CB",
  LD: "RB",
  LI: "LB",
  MCD: "CDM",
  MC: "CM",
  MCO: "CAM",
  MD: "RM",
  MI: "LM",
  ED: "RW",
  EI: "LW",
  DC: "ST",
};

function marketGroup(position: PosCode): "GK" | "CB" | "FB" | "CM" | "WING" | "ST" {
  if (position === "GK") return "GK";
  if (position === "DFC") return "CB";
  if (position === "LD" || position === "LI") return "FB";
  if (position === "ED" || position === "EI") return "WING";
  if (position === "DC") return "ST";
  return "CM";
}

function seasonStartYearOf(save: PoolEnsureSaveView): number {
  const parsed = Number(String(save.season ?? "").split(/[/-]/)[0]);
  return Number.isFinite(parsed) && parsed > 2000 ? parsed : 2026;
}

/**
 * Medias del XI legal actual de los clubes (no pool) de una liga. Se usa
 * el once que el solver alinearía, no el top-11 sin posiciones: la
 * plantilla generada es posicionalmente equilibrada y calibrarla contra
 * un top-11 inflado la dejaba como equipo de media tabla.
 */
function leagueXiRatings(leagueId: string, overrides: Record<string, string>): number[] {
  const state = usePlayersStore.getState();
  return teamsByLeague(leagueId as LeagueId, { teamLeagueOverrides: overrides })
    .filter((team) => !isPoolTeamId(team.id))
    .map((team) => {
      const squad = state.getSimSquad(team.id);
      const setup = bestStartingLineup(squad);
      const byId = new Map(squad.map((player) => [player.id, player]));
      const xi = setup.ids.map((id) => byId.get(id)).filter(Boolean);
      return xi.length ? xi.reduce((sum, player) => sum + (player?.rating ?? 0), 0) / xi.length : 0;
    })
    .filter((rating) => rating > 0);
}

function currentXiRating(teamId: string): number {
  const squad = usePlayersStore.getState().getSimSquad(teamId);
  if (squad.length >= 11) {
    const setup = bestStartingLineup(squad);
    const byId = new Map(squad.map((player) => [player.id, player]));
    const xi = setup.ids.map((id) => byId.get(id)).filter(Boolean);
    if (xi.length === 11) {
      return xi.reduce((sum, player) => sum + (player?.rating ?? 0), 0) / 11;
    }
  }
  return xiMeanRating(
    squad.map((player) => ({ ovr: player.rating, isGoalkeeper: player.positions.includes("GK") })),
  );
}

function activeSquad(teamId: string): FcPlayer[] {
  return squadForTeam(teamId).filter(
    (player) =>
      !(player as { retired?: boolean }).retired && !getMarketPlayer(String(player.ID))?.retired,
  );
}

function registerGeneratedPlayer(
  generated: GeneratedPoolPlayer,
  teamId: string,
  leagueId: string,
  targetXi: number,
  index: number,
): void {
  if (fcPlayerById(generated.id)) {
    // Ya existía (reintento de rollover/reparación): solo asegurar el club.
    setPlayerClub(generated.id, teamId);
    return;
  }
  const team = teamById(teamId);
  const fc: FcPlayer = {
    ID: generated.id as unknown as number,
    Name: generated.name,
    OVR: generated.ovr,
    potential: generated.potential,
    PAC: generated.attributes.PAC,
    SHO: generated.attributes.SHO,
    PAS: generated.attributes.PAS,
    DRI: generated.attributes.DRI,
    DEF: generated.attributes.DEF,
    PHY: generated.attributes.PHY,
    Position: EA_POSITION[generated.position],
    "Alternative positions": generated.alternativePositions
      .map((pos) => EA_POSITION[pos])
      .join(","),
    Nation: generated.nation,
    Age: generated.age,
    birthdate: generated.birthdate,
    Team: team.name,
    League: LEAGUES[leagueId]?.name ?? leagueId,
    card: "pool",
    poolClubId: teamId,
  };
  const stats = defaultStats();
  stats.dynamicStats = initializeDynamicStats(
    generated.ovr,
    generated.potential,
    generated.attributes,
  ) as never;
  registerDynamicPlayer(fc, stats);
  setPlayerClub(generated.id, teamId);

  const value = Math.round(
    marketValueFor(
      generated.ovr,
      generated.age,
      EA_POSITION[generated.position],
      teamId,
      leagueId,
      0,
      0,
      0,
      false,
      targetXi,
      undefined,
      generated.ovr,
      generated.potential,
    ).value * 1_000_000,
  );
  const wage = Math.max(
    40_000,
    Math.round(estimateAnnualWage(value, generated.age, generated.ovr) / 1000) * 1000,
  );
  registerDynamicMarketPlayer({
    id: generated.id,
    name: generated.name,
    age: generated.age,
    ovr: generated.ovr,
    potential: generated.potential,
    position: EA_POSITION[generated.position],
    group: marketGroup(generated.position),
    nation: generated.nation,
    clubId: teamId,
    leagueId,
    value,
    contract: {
      // Vencimientos escalonados: la plantilla no se disuelve entera el
      // mismo verano; el ciclo de renovación del rollover hace el resto.
      yearsLeft: 2 + (index % 3),
      wage,
      releaseClause: Math.round(value * 2.2),
      signingBonus: Math.round(wage * 0.12),
    },
    personality: {
      ambition: 0.55,
      loyalty: 0.75,
      greed: 0.25,
      playingTimeDesire: 0.75,
      adventure: 0.35,
    },
    transferListed: false,
    listReason: null,
    loanListed: false,
    loanClubId: null,
    loanOwnerClubId: null,
    loanEndDate: null,
    minutesShare: 0,
    attributes: {
      pace: generated.attributes.PAC,
      passing: generated.attributes.PAS,
      physical: generated.attributes.PHY,
      defending: generated.attributes.DEF,
    },
    // "promoted" = jugador del primer equipo a efectos de progresión
    // mensual (la cantera progresa por su propio motor).
    academyStatus: "promoted",
    academyParentClubId: teamId,
  } as never);
}

/**
 * Presupuesto de recién ascendido: cuartil bajo de los presupuestos
 * iniciales de la liga destino, con un suelo digno. No es el presupuesto
 * de un aspirante, pero permite fichar 2-4 refuerzos de su nivel.
 */
export function promotedPoolBudget(leagueId: string, overrides: Record<string, string>): number {
  const budgets = teamsByLeague(leagueId as LeagueId, { teamLeagueOverrides: overrides })
    .filter((team) => !isPoolTeamId(team.id))
    .map((team) => getFinances(team.id).initialBudget)
    .filter((budget) => budget > 0)
    .sort((a, b) => a - b);
  if (!budgets.length) return 3_000_000;
  const lowQuartile = budgets[Math.floor(0.25 * (budgets.length - 1))];
  return Math.max(1_500_000, Math.round(lowQuartile * 0.85));
}

function applyPoolBudget(
  teamId: string,
  leagueId: string,
  overrides: Record<string, string>,
  isNew: boolean,
): void {
  const floor = promotedPoolBudget(leagueId, overrides);
  const finances = getFinances(teamId);
  const wageBill = activeSquad(teamId).reduce(
    (sum, player) => sum + (getMarketPlayer(String(player.ID))?.contract.wage ?? 0),
    0,
  );
  const wageBudget = aiWageCap(teamId, wageBill);
  // Recién materializado: presupuesto completo de ascendido. Si ya estaba
  // en la liga, solo se garantiza un suelo de supervivencia (la
  // liquidación económica anual no incluye clubes pool).
  const budget = isNew
    ? Math.max(finances.budget, floor)
    : Math.max(finances.budget, Math.round(floor * 0.6));
  setFinances({
    ...finances,
    clubId: teamId,
    budget,
    initialBudget: Math.max(finances.initialBudget, floor),
    wageBudget: Math.max(finances.wageBudget, wageBudget),
    wageBill,
    totalBudget: budget + Math.max(finances.wageBudget, wageBudget),
  });
  const team = POOL_TEAM_BY_ID.get(teamId);
  if (team) team.budget = Math.round((budget / 1_000_000) * 10) / 10;
}

const CORE_MINIMUMS: Array<{ positions: PosCode[]; minimum: number; fill: PosCode }> = [
  { positions: ["GK"], minimum: 2, fill: "GK" },
  { positions: ["DFC", "LD", "LI"], minimum: 6, fill: "DFC" },
  { positions: ["MCD", "MC", "MCO", "MD", "MI"], minimum: 6, fill: "MC" },
  { positions: ["ED", "EI", "DC"], minimum: 3, fill: "DC" },
];

function positionOf(player: FcPlayer): PosCode {
  const ea = String(player.Position ?? "").toUpperCase();
  const map: Record<string, PosCode> = {
    GK: "GK",
    CB: "DFC",
    RB: "LD",
    LB: "LI",
    CDM: "MCD",
    CM: "MC",
    CAM: "MCO",
    RM: "MD",
    LM: "MI",
    RW: "ED",
    LW: "EI",
    ST: "DC",
    CF: "DC",
  };
  return map[ea] ?? "MC";
}

export type MaterializePoolClubOptions = {
  seasonStartYear: number;
  seed: number | string;
  overrides: Record<string, string>;
  /** Nivel objetivo ya calculado (si no, se deriva de la liga). */
  targetXi?: number;
  applyBudget?: boolean;
};

/**
 * Materializa (o repone) la plantilla de un club pool en la liga indicada.
 * Idempotente: un club ya creíble solo recibe reposición de huecos.
 */
export function materializePoolClub(
  teamId: string,
  leagueId: string,
  options: MaterializePoolClubOptions,
): { created: number; xiRating: number; targetXi: number } {
  const poolTeam = POOL_TEAM_BY_ID.get(teamId);
  if (!poolTeam) return { created: 0, xiRating: currentXiRating(teamId), targetXi: 0 };
  // La media de club se recalcula con el tier de la liga efectiva: sin
  // activar los overrides, un ascendido se quedaba con el hándicap de
  // segunda de su división pool.
  setActiveTeamLeagueOverrides(options.overrides);

  const parentLeague = isPoolLeagueId(leagueId) ? leagueId.slice("pool-".length) : leagueId;
  const leagueRatings = leagueXiRatings(parentLeague, options.overrides);
  let targetXi =
    options.targetXi ??
    poolTargetXiRating({
      leagueXiRatings: leagueRatings,
      poolRating: (poolTeam.att + poolTeam.mid + poolTeam.def) / 3,
      poolMedianRating: poolMedianRating(parentLeague),
    });
  // En su propia división pool el nivel es el de segunda: algo por debajo
  // del que tendría como ascendido, pero muy por encima del juvenil 48-52.
  if (isPoolLeagueId(leagueId)) targetXi = Math.round((targetXi - 3) * 10) / 10;
  if (teamId === "mamelodisundowns") {
    targetXi = (poolTeam.att + poolTeam.mid + poolTeam.def) / 3;
  }

  const squad = activeSquad(teamId);
  const xiNow = currentXiRating(teamId);
  let created = 0;

  if (squad.length < 20 || xiNow < targetXi - 4) {
    // Sin plantilla o con el XI fantasma de juveniles de emergencia de una
    // partida antigua: plantilla profesional completa.
    const generated = generatePoolSquad({
      teamId,
      leagueId,
      targetXi,
      seasonStartYear: options.seasonStartYear,
      seed: options.seed,
    });
    generated.forEach((player, index) => {
      const existed = Boolean(fcPlayerById(player.id));
      registerGeneratedPlayer(player, teamId, leagueId, targetXi, index);
      if (!existed) created += 1;
    });
  } else {
    // Reposición: huecos de posición y tamaño mínimo de plantilla.
    const counts = new Map<PosCode, number>();
    for (const player of squad)
      counts.set(positionOf(player), (counts.get(positionOf(player)) ?? 0) + 1);
    const missing: PosCode[] = [];
    for (const core of CORE_MINIMUMS) {
      const have = core.positions.reduce((sum, pos) => sum + (counts.get(pos) ?? 0), 0);
      for (let i = have; i < core.minimum; i++) missing.push(core.fill);
    }
    while (squad.length + missing.length < 22) missing.push(missing.length % 2 ? "MC" : "DFC");
    if (missing.length) {
      const generated = generatePoolSquad({
        teamId,
        leagueId,
        targetXi: targetXi - 3,
        seasonStartYear: options.seasonStartYear,
        seed: options.seed,
        batch: 1,
        positions: missing,
      });
      generated.forEach((player, index) => {
        const existed = Boolean(fcPlayerById(player.id));
        registerGeneratedPlayer(player, teamId, leagueId, targetXi, index);
        if (!existed) created += 1;
      });
    }
  }

  refreshTeamRatingFromSquad(teamId);
  if (options.applyBudget !== false && !isPoolLeagueId(leagueId)) {
    applyPoolBudget(teamId, leagueId, options.overrides, created >= 20);
  }
  return { created, xiRating: currentXiRating(teamId), targetXi };
}

/**
 * Garantiza plantilla creíble para todo club pool que esta temporada juega
 * en una liga jugable, para los rivales pool de la «segunda simulada» del
 * usuario y para el propio club del usuario si es un club pool (asciende
 * con él como con cualquier otro: su plantilla es la generada y queda como
 * roster del usuario).
 */
export function ensurePoolSquadsForSave(save: PoolEnsureSaveView): PoolEnsureResult {
  const overrides: Record<string, string> = { ...(save.teamLeagueOverrides ?? {}) };
  setActiveTeamLeagueOverrides(overrides);
  const seasonStartYear = seasonStartYearOf(save);
  const seed = save.calendarSeed ?? 1;
  const result: PoolEnsureResult = { materialized: [], toppedUp: [], xiRatingByClub: {} };

  const targets = new Map<string, string>(); // teamId -> leagueId
  for (const [teamId, leagueId] of Object.entries(overrides)) {
    if (isPoolTeamId(teamId) && LEAGUES[leagueId]) targets.set(teamId, leagueId);
  }
  const myLeague = getTeamLeagueId(save.myTeamId, { teamLeagueOverrides: overrides });
  if (myLeague && isPoolLeagueId(myLeague)) {
    for (const team of teamsByLeague(myLeague as LeagueId, { teamLeagueOverrides: overrides })) {
      if (isPoolTeamId(team.id)) targets.set(team.id, myLeague);
    }
  }
  if (isPoolTeamId(save.myTeamId) && myLeague) targets.set(save.myTeamId, myLeague);
  // Rivales pool de supercopas/Intercontinental (Torreense, Mamelodi):
  // plantilla profesional antes de que puedan cruzarse con el usuario.
  for (const comp of Object.values(save.faseL?.competitions ?? {})) {
    for (const teamId of comp.participants ?? []) {
      if (isPoolTeamId(teamId) && !targets.has(teamId)) {
        targets.set(teamId, POOL_TEAM_BY_ID.get(teamId)?.league ?? "pool-cafchampions");
      }
    }
  }
  for (const fixture of save.faseL?.fixtures ?? []) {
    for (const teamId of [fixture.homeId, fixture.awayId]) {
      if (isPoolTeamId(teamId) && !targets.has(teamId)) {
        targets.set(teamId, POOL_TEAM_BY_ID.get(teamId)?.league ?? "pool-cafchampions");
      }
    }
  }

  for (const [teamId, leagueId] of targets) {
    const before = activeSquad(teamId).length;
    const { created, xiRating } = materializePoolClub(teamId, leagueId, {
      seasonStartYear,
      seed,
      overrides,
      // El presupuesto del usuario es el de su partida, no el de ascendido IA.
      applyBudget: teamId !== save.myTeamId,
    });
    if (created >= 20) result.materialized.push(teamId);
    else if (created > 0) result.toppedUp.push(teamId);
    if (created > 0 || before === 0) result.xiRatingByClub[teamId] = Math.round(xiRating * 10) / 10;
  }

  // Fuerza dinámica entre temporadas: un pool materializado que volvió a
  // su división pool puntúa en la rotación por su plantilla actual (con el
  // hándicap de segunda), no por la ficha estática ni por su media de
  // cuando estaba arriba.
  for (const teamId of materializedPoolClubIds()) {
    if (!targets.has(teamId) && squadForTeam(teamId).length > 0) {
      refreshTeamRatingFromSquad(teamId);
    }
  }

  // El usuario con un club pool: su roster es la plantilla materializada.
  if (isPoolTeamId(save.myTeamId)) {
    const state = usePlayersStore.getState();
    const squad = activeSquad(save.myTeamId);
    if (squad.length && state.rosterIds.length === 0) {
      const rosterIds = squad.map((player) => String(player.ID));
      usePlayersStore.setState({
        myTeamId: save.myTeamId,
        rosterIds,
        squad: squad as never,
        budget:
          state.budget > 0
            ? state.budget
            : myLeague && !isPoolLeagueId(myLeague)
              ? promotedPoolBudget(myLeague, overrides)
              : state.budget,
      } as never);
    }
  }
  return result;
}

/** ¿Este club pool ya tiene plantilla profesional en la partida? */
export function poolClubHasSquad(teamId: string): boolean {
  return isPoolTeamId(teamId) && activeSquad(teamId).length >= 18;
}

export { poolDivisionFor };
