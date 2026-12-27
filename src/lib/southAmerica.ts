/**
 * Copa Libertadores y Copa Sudamericana jugables.
 *
 * Formato (adaptado al calendario agosto-mayo del juego, como el resto de
 * competiciones): 32 clubes, 8 grupos de 4 a doble vuelta, octavos, cuartos,
 * semifinales a doble partido y final a partido único.
 *
 * Clasificación: plazas por liga sudamericana (Argentina + las nuevas
 * Brasil/Colombia/Chile/Ecuador/Uruguay/Paraguay) según la tabla doméstica,
 * más clubes invitados de Perú/Bolivia/Venezuela (sin liga jugable propia).
 * La primera temporada se siembra por fuerza de plantilla; las siguientes
 * usan las tablas y campeones de copa de la temporada anterior.
 */
import { getAllTeams, LEAGUES, teamById, type Team } from "@/data/teams";
import { assignPotsByMedia } from "@/lib/drawPots";
import type { Fixture, Standing } from "@/lib/season";
import type { SimResult } from "@/lib/simulation";
import {
  argentinaContinentalMeritOrder,
  colombiaContinentalMeritOrder,
  computeAccumulatedStandings,
  computeReclassificationStandings,
  ecuadorContinentalMeritOrder,
  getShortLeagueFormat,
  getShortTournamentChampions,
  hasShortTournamentFixtures,
  paraguayContinentalMeritOrder,
  uruguayChampionAndRunnerUp,
  uruguayContinentalMeritOrder,
} from "@/lib/leagueFormats/shortTournaments";

export type SouthAmericanKey = "libertadores" | "sudamericana";

export type SouthAmericanState = {
  phase: "groups" | "r16" | "qf" | "sf" | "final" | "done";
  seasonStartYear: number;
  participants: string[];
  groups: string[][]; // 8 grupos de 4 teamIds
  /** Tabla por grupo, recalculada desde los fixtures jugados. */
  tables: Standing[][];
  champion: string | null;
};

export const SOUTH_AMERICAN_LEAGUES: Array<{ leagueId: string; country: string }> = [
  { leagueId: "brasileirao", country: "Brasil" },
  { leagueId: "lpf", country: "Argentina" },
  { leagueId: "ligabetplay", country: "Colombia" },
  { leagueId: "chileprimera", country: "Chile" },
  { leagueId: "ligaproecuador", country: "Ecuador" },
  { leagueId: "uruguayprimera", country: "Uruguay" },
  { leagueId: "paraguayprimera", country: "Paraguay" },
];
export const SOUTH_AMERICAN_EXTRA_LEAGUES = [
  "liga1peru",
  "divisionprofesionalbolivia",
  "ligafutve",
];

export const LIBERTADORES_QUOTAS: Record<string, number> = {
  brasileirao: 6,
  lpf: 6,
  ligabetplay: 4,
  chileprimera: 3,
  ligaproecuador: 3,
  uruguayprimera: 3,
  paraguayprimera: 3,
  liga1peru: 2,
  divisionprofesionalbolivia: 1,
  ligafutve: 1,
};
export const SUDAMERICANA_QUOTAS: Record<string, number> = {
  brasileirao: 6,
  lpf: 6,
  ligabetplay: 3,
  chileprimera: 3,
  ligaproecuador: 3,
  uruguayprimera: 3,
  paraguayprimera: 2,
  liga1peru: 2,
  divisionprofesionalbolivia: 2,
  ligafutve: 2,
};

function teamStrength(t: Team): number {
  return (t.att || 0) + (t.mid || 0) + (t.def || 0);
}

type SaveLike = {
  standings?: Record<string, Standing[] | undefined>;
  fixtures?: Record<string, Fixture[] | undefined>;
  cupChampion?: Record<string, string | null | undefined>;
  teamLeagueOverrides?: Record<string, string>;
  southAmericanQualification?: {
    seasonStartYear: number;
    libertadores: string[];
    sudamericana: string[];
  };
};

/** Orden de mérito de una liga: tabla si hay partidos jugados; si no, fuerza. */
function leagueMeritOrder(save: SaveLike, leagueId: string, teams: Team[]): string[] {
  const table = save.standings?.[leagueId] ?? [];
  const played = table.some((r) => (r.played ?? 0) > 0);
  const byId = new Map(teams.map((t) => [t.id, t]));
  const cupWinner = save.cupChampion?.[leagueId] ?? null;
  if (played) {
    // F3 Paraguay: cascada campeones Apertura/Clausura → copa (corrimiento)
    // → tabla acumulativa.
    const fixtures = save.fixtures?.[leagueId] ?? [];
    const shortFormat = getShortLeagueFormat(leagueId, teams.length);
    if (shortFormat && hasShortTournamentFixtures(fixtures)) {
      const teamIds = teams.map((t) => t.id);
      const champions = getShortTournamentChampions(shortFormat, fixtures, teamIds);
      const accumulated = computeAccumulatedStandings(shortFormat, fixtures, teamIds)
        .map((row) => row.teamId)
        .filter((id) => byId.has(id));
      const championOf = (id: string) =>
        champions.find((c) => c.tournamentId === id)?.championId ?? null;
      if (shortFormat.kind === "argentina") {
        return argentinaContinentalMeritOrder({
          aperturaChampionId: championOf("apertura"),
          clausuraChampionId: championOf("clausura"),
          cupChampionId: cupWinner,
          annualTeamIds: accumulated,
        }).filter((id) => byId.has(id));
      }
      if (shortFormat.kind === "colombia") {
        return colombiaContinentalMeritOrder({
          aperturaChampionId: championOf("apertura"),
          clausuraChampionId: championOf("clausura"),
          cupChampionId: cupWinner,
          reclassificationTeamIds: computeReclassificationStandings(shortFormat, fixtures, teamIds)
            .map((row) => row.teamId)
            .filter((id) => byId.has(id)),
        }).filter((id) => byId.has(id));
      }
      if (shortFormat.kind === "uruguay") {
        const { championId, runnerUpId } = uruguayChampionAndRunnerUp(
          shortFormat,
          fixtures,
          teamIds,
        );
        return uruguayContinentalMeritOrder({
          championId,
          runnerUpId,
          intermedioChampionId: championOf("intermedio"),
          aperturaChampionId: championOf("apertura"),
          clausuraChampionId: championOf("clausura"),
          cupChampionId: cupWinner,
          annualTeamIds: accumulated,
        }).filter((id) => byId.has(id));
      }
      return paraguayContinentalMeritOrder({
        aperturaChampionId: championOf("apertura"),
        clausuraChampionId: championOf("clausura"),
        cupChampionId: cupWinner,
        accumulatedTeamIds: accumulated,
      }).filter((id) => byId.has(id));
    }
    // Posición final bloqueada (split F1/F3 Ecuador) manda sobre los puntos
    // brutos: los cupos ecuatorianos salen solo de la fase final 6/4/6.
    const hasBlockedPositions = table.every((r) => r.position != null);
    const ordered = [...table]
      .sort((a, b) =>
        hasBlockedPositions
          ? (a.position ?? 0) - (b.position ?? 0)
          : b.points - a.points || b.gd - a.gd || b.gf - a.gf,
      )
      .map((r) => r.teamId)
      .filter((id) => byId.has(id));
    const rest = teams
      .filter((t) => !ordered.includes(t.id))
      .sort((a, b) => teamStrength(b) - teamStrength(a))
      .map((t) => t.id);
    const all = [...ordered, ...rest];
    if (leagueId === "ligaproecuador" && hasBlockedPositions) {
      return ecuadorContinentalMeritOrder({
        finalTeamIds: all,
        cupChampionId: cupWinner,
      }).filter((id) => byId.has(id));
    }
    // Campeón de copa doméstica: sube al frente de su liga (plaza continental).
    if (cupWinner && all.includes(cupWinner)) {
      return [cupWinner, ...all.filter((id) => id !== cupWinner)];
    }
    return all;
  }
  return [...teams]
    .sort((a, b) => teamStrength(b) - teamStrength(a) || a.id.localeCompare(b.id))
    .map((t) => t.id);
}

export function selectSouthAmericanParticipants(
  save: SaveLike = {},
  seasonStartYear = 2026,
): { libertadores: string[]; sudamericana: string[] } {
  const stored = save.southAmericanQualification;
  if (
    stored &&
    stored.seasonStartYear === seasonStartYear &&
    stored.libertadores.length === 32 &&
    stored.sudamericana.length === 32
  ) {
    return { libertadores: [...stored.libertadores], sudamericana: [...stored.sudamericana] };
  }
  const all = getAllTeams({ teamLeagueOverrides: save.teamLeagueOverrides ?? {} });
  const byLeague = new Map<string, Team[]>();
  for (const t of all) {
    const list = byLeague.get(String(t.league)) ?? [];
    list.push(t);
    byLeague.set(String(t.league), list);
  }
  const merit = new Map<string, string[]>();
  for (const leagueId of [...Object.keys(LIBERTADORES_QUOTAS)]) {
    merit.set(leagueId, leagueMeritOrder(save, leagueId, byLeague.get(leagueId) ?? []));
  }
  const used = new Set<string>();
  const pick = (quotas: Record<string, number>): string[] => {
    const out: string[] = [];
    for (const [leagueId, quota] of Object.entries(quotas)) {
      let taken = 0;
      for (const id of merit.get(leagueId) ?? []) {
        if (taken >= quota) break;
        if (used.has(id)) continue;
        used.add(id);
        out.push(id);
        taken += 1;
      }
    }
    // Relleno por fuerza si alguna liga no aporta su cuota completa.
    if (out.length < 32) {
      const pool = [...merit.values()]
        .flat()
        .filter((id) => !used.has(id))
        .sort((a, b) => teamStrength(teamById(b)) - teamStrength(teamById(a)));
      for (const id of pool) {
        if (out.length >= 32) break;
        used.add(id);
        out.push(id);
      }
    }
    return out.slice(0, 32);
  };
  return { libertadores: pick(LIBERTADORES_QUOTAS), sudamericana: pick(SUDAMERICANA_QUOTAS) };
}

/** Fechas (ISO) de cada ronda, martes/miércoles para no chocar con la liga. */
export function southAmericanDates(seasonStartYear: number, comp: SouthAmericanKey) {
  const y = seasonStartYear;
  const shift = comp === "sudamericana" ? 7 : 0; // Sudamericana una semana después
  const d = (iso: string) => {
    const date = new Date(`${iso}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() + shift);
    // Ajustar a martes (2) o miércoles (3)
    while (![2, 3].includes(date.getUTCDay())) date.setUTCDate(date.getUTCDate() + 1);
    return date.toISOString().slice(0, 10);
  };
  const sf = [d(`${y + 1}-04-27`), d(`${y + 1}-05-04`)];
  return {
    groups: [
      d(`${y}-09-15`),
      d(`${y}-10-06`),
      d(`${y}-10-27`),
      d(`${y}-11-24`),
      d(`${y + 1}-01-19`),
      d(`${y + 1}-02-09`),
    ],
    r16: [d(`${y + 1}-03-02`), d(`${y + 1}-03-09`)],
    qf: [d(`${y + 1}-04-06`), d(`${y + 1}-04-13`)],
    sf,
    final: (() => {
      const date = new Date(`${y + 1}-05-15T12:00:00Z`);
      while (date.getUTCDay() !== 6) date.setUTCDate(date.getUTCDate() + 1);
      if (comp === "sudamericana") date.setUTCDate(date.getUTCDate() - 7);
      // La final nunca puede caer antes de una semana tras la vuelta de
      // semifinales (la Sudamericana, desplazada +7 días, quedaba antes).
      const earliest = new Date(`${sf[1]}T12:00:00Z`);
      earliest.setUTCDate(earliest.getUTCDate() + 7);
      while (earliest.getUTCDay() !== 6) earliest.setUTCDate(earliest.getUTCDate() + 1);
      return (date > earliest ? date : earliest).toISOString().slice(0, 10);
    })(),
  };
}

function seededRandom(seed: string): () => number {
  let s = 2166136261;
  for (let i = 0; i < seed.length; i++) {
    s ^= seed.charCodeAt(i);
    s = Math.imul(s, 16777619);
  }
  return () => {
    s = Math.imul(s ^ (s >>> 15), 2246822507);
    s ^= s >>> 13;
    return ((s >>> 0) % 100000) / 100000;
  };
}

export function createSouthAmericanCompetition(
  comp: SouthAmericanKey,
  participants: string[],
  seasonStartYear: number,
): { state: SouthAmericanState; fixtures: Fixture[] } {
  // Sorteo por bombos de fuerza con semilla estable por temporada/competición.
  const rand = seededRandom(`${comp}-${seasonStartYear}`);
  // Bombos por media actual descendente (sin duplicados), como en Europa.
  const pots = assignPotsByMedia(participants, 4, 8);
  const groups: string[][] = Array.from({ length: 8 }, () => []);
  for (const pot of pots) {
    const shuffled = [...pot].sort(() => rand() - 0.5);
    shuffled.forEach((id, i) => groups[i].push(id));
  }
  const dates = southAmericanDates(seasonStartYear, comp);
  const fixtures: Fixture[] = [];
  const pairings: Array<Array<[number, number]>> = [
    [
      [0, 1],
      [2, 3],
    ],
    [
      [3, 0],
      [1, 2],
    ],
    [
      [0, 2],
      [1, 3],
    ],
    [
      [1, 0],
      [3, 2],
    ],
    [
      [0, 3],
      [2, 1],
    ],
    [
      [2, 0],
      [3, 1],
    ],
  ];
  groups.forEach((group, gi) => {
    pairings.forEach((round, md) => {
      round.forEach(([h, a], ri) => {
        fixtures.push({
          id: `${comp}-g${gi + 1}-md${md + 1}-${ri + 1}`,
          competition: "ucl" as Fixture["competition"],
          league: comp as never,
          matchday: md + 1,
          round: `Grupo ${String.fromCharCode(65 + gi)} · J${md + 1}`,
          date: dates.groups[md],
          homeId: group[h],
          awayId: group[a],
        } as Fixture);
      });
    });
  });
  const state: SouthAmericanState = {
    phase: "groups",
    seasonStartYear,
    participants: [...participants],
    groups,
    tables: groups.map((g) => g.map(emptyStanding)),
    champion: null,
  };
  return { state, fixtures };
}

function emptyStanding(teamId: string): Standing {
  return { teamId, played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, gd: 0, points: 0 };
}

export function computeGroupTables(state: SouthAmericanState, fixtures: Fixture[]): Standing[][] {
  return state.groups.map((group) => {
    const table = new Map(group.map((id) => [id, emptyStanding(id)]));
    for (const f of fixtures) {
      if (!f.round?.startsWith("Grupo") || !f.result) continue;
      const home = table.get(f.homeId);
      const away = table.get(f.awayId);
      if (!home || !away) continue;
      const hg = f.result.homeGoals;
      const ag = f.result.awayGoals;
      home.played++;
      away.played++;
      home.gf += hg;
      home.ga += ag;
      away.gf += ag;
      away.ga += hg;
      if (hg > ag) {
        home.won++;
        away.lost++;
        home.points += 3;
      } else if (hg < ag) {
        away.won++;
        home.lost++;
        away.points += 3;
      } else {
        home.drawn++;
        away.drawn++;
        home.points++;
        away.points++;
      }
    }
    for (const row of table.values()) row.gd = row.gf - row.ga;
    return [...table.values()].sort(
      (a, b) =>
        b.points - a.points ||
        b.gd - a.gd ||
        b.gf - a.gf ||
        teamStrength(teamById(b.teamId)) - teamStrength(teamById(a.teamId)),
    );
  });
}

function poisson(rand: () => number, lambda: number): number {
  const l = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k++;
    p *= rand();
  } while (p > l && k < 9);
  return k - 1;
}

/** Simulación rápida determinista por fixture (fuerza att/def + localía). */
export function simulateSouthAmericanFixture(fixture: Fixture): SimResult {
  const home = teamById(fixture.homeId);
  const away = teamById(fixture.awayId);
  const rand = seededRandom(fixture.id);
  const homeXg = Math.max(0.25, 1.35 + (home.att - away.def) * 0.055 + 0.25);
  const awayXg = Math.max(0.2, 1.1 + (away.att - home.def) * 0.055);
  const homeGoals = poisson(rand, homeXg);
  const awayGoals = poisson(rand, awayXg);
  const events: SimResult["events"] = [];
  const minutes = new Set<number>();
  const addGoals = (team: "home" | "away", count: number) => {
    for (let i = 0; i < count; i++) {
      let minute = 3 + Math.floor(rand() * 88);
      while (minutes.has(minute)) minute = 3 + Math.floor(rand() * 88);
      minutes.add(minute);
      events.push({ minute, type: "goal", team, scorerId: "", scorerName: "" });
    }
  };
  addGoals("home", homeGoals);
  addGoals("away", awayGoals);
  events.sort((a: any, b: any) => a.minute - b.minute);
  return {
    homeGoals,
    awayGoals,
    events,
    cards: [],
    injuries: [],
    xgHome: Math.round(homeXg * 100) / 100,
    xgAway: Math.round(awayXg * 100) / 100,
    highlights: [],
    ratings: [],
    mvp: null,
  } as SimResult;
}

function tieWinner(
  fixtures: Fixture[],
  legIds: [string, string],
  throughDateIso?: string,
): string | null {
  const [l1, l2] = legIds.map((id) => fixtures.find((f) => f.id === id));
  if (!l1?.result || !l2?.result) return null;
  const a = l1.homeId;
  const b = l1.awayId;
  const goalsA =
    l1.result.homeGoals + l2.result.awayGoals + Number((l2.result as any).extraTime?.awayGoals ?? 0);
  const goalsB =
    l1.result.awayGoals + l2.result.homeGoals + Number((l2.result as any).extraTime?.homeGoals ?? 0);
  if (goalsA !== goalsB) return goalsA > goalsB ? a : b;
  const pens = (l2.result as any).penalties;
  if (pens) return pens.homeGoals > pens.awayGoals ? l2.homeId : l2.awayId;
  // Vuelta jugada en vivo con global empatado: la tanda la juega el
  // usuario en la cabina (penaltis directos, como en CPU). Inventarla
  // aquí clasificaba antes de la tanda. Solo se resuelve con penaltis
  // deterministas si el calendario ya pasó de su fecha o el resultado
  // no es en vivo, para que la llave nunca quede bloqueada.
  if (
    (l2.result as any).liveCommitted &&
    (!throughDateIso || !l2.date || throughDateIso <= l2.date)
  ) {
    return null;
  }
  const rand = seededRandom(`${l2.id}-pens`);
  const hp = 3 + Math.floor(rand() * 3);
  let ap = 3 + Math.floor(rand() * 3);
  if (ap === hp) ap = hp > 3 ? hp - 1 : hp + 1;
  (l2.result as any).penalties = { homeGoals: hp, awayGoals: ap, shootout: [] };
  return hp > ap ? l2.homeId : l2.awayId;
}

const KO_ROUNDS = [
  { phase: "r16" as const, label: "Octavos", ties: 8 },
  { phase: "qf" as const, label: "Cuartos", ties: 4 },
  { phase: "sf" as const, label: "Semifinales", ties: 2 },
];

/**
 * Avanza la competición hasta la fecha dada: simula fixtures vencidos
 * (excepto el del usuario si `keepUserFixture` y aún no venció su día),
 * genera eliminatorias al cerrar grupos/rondas y corona al campeón.
 * Devuelve true si algo cambió.
 */
export function advanceSouthAmerican(
  comp: SouthAmericanKey,
  state: SouthAmericanState,
  fixtures: Fixture[],
  throughDateIso: string,
  userTeamId?: string,
  simulate: (f: Fixture) => SimResult = simulateSouthAmericanFixture,
  keepUserFixtureDate?: string,
): boolean {
  let changed = false;
  const dates = southAmericanDates(state.seasonStartYear, comp);
  for (const f of fixtures) {
    if (f.result || !f.date || f.date > throughDateIso) continue;
    // Fase L: el partido del usuario de hoy no se simula al instante;
    // se juega en vivo (minuto a minuto). Si la fecha ya pasó, se resuelve.
    if (
      keepUserFixtureDate &&
      f.date === keepUserFixtureDate &&
      userTeamId &&
      (f.homeId === userTeamId || f.awayId === userTeamId)
    )
      continue;
    f.result = simulate(f);
    // Penaltis si una vuelta de eliminatoria queda empatada en el global.
    if (f.id.endsWith("-l2")) {
      const l1 = fixtures.find((x) => x.id === f.id.replace(/-l2$/, "-l1"));
      if (l1?.result) {
        const goalsHome = l1.result.awayGoals + f.result.homeGoals;
        const goalsAway = l1.result.homeGoals + f.result.awayGoals;
        if (goalsHome === goalsAway) {
          const rand = seededRandom(`${f.id}-pens`);
          const hp = 3 + Math.floor(rand() * 3);
          let ap = 3 + Math.floor(rand() * 3);
          if (ap === hp) ap = hp > 3 ? hp - 1 : hp + 1;
          (f.result as any).penalties = { homeGoals: hp, awayGoals: ap, shootout: [] };
        }
      }
    }
    changed = true;
  }
  state.tables = computeGroupTables(state, fixtures);

  const groupFixtures = fixtures.filter((f) => f.round?.startsWith("Grupo"));
  if (state.phase === "groups" && groupFixtures.every((f) => f.result)) {
    const winners = state.tables.map((t) => t[0].teamId);
    const runners = state.tables.map((t) => t[1].teamId);
    // Octavos: 1º de grupo vs 2º de otro grupo (cruce clásico A-B, C-D...)
    for (let i = 0; i < 8; i++) {
      const home = winners[i];
      const away = runners[(i + 1) % 8];
      fixtures.push(
        {
          id: `${comp}-r16-${i + 1}-l1`,
          competition: "ucl" as never,
          league: comp as never,
          matchday: 7,
          round: "Octavos · Ida",
          date: dates.r16[0],
          homeId: away,
          awayId: home,
        } as Fixture,
        {
          id: `${comp}-r16-${i + 1}-l2`,
          competition: "ucl" as never,
          league: comp as never,
          matchday: 8,
          round: "Octavos · Vuelta",
          date: dates.r16[1],
          homeId: home,
          awayId: away,
        } as Fixture,
      );
    }
    state.phase = "r16";
    changed = true;
    // Si la fecha ya pasó también las eliminatorias, seguir avanzando.
    return (
      advanceSouthAmerican(
        comp,
        state,
        fixtures,
        throughDateIso,
        userTeamId,
        simulate,
        keepUserFixtureDate,
      ) || changed
    );
  }

  for (let r = 0; r < KO_ROUNDS.length; r++) {
    const round = KO_ROUNDS[r];
    if (state.phase !== round.phase) continue;
    const winners: string[] = [];
    let complete = true;
    for (let i = 1; i <= round.ties; i++) {
      const w = tieWinner(
        fixtures,
        [`${comp}-${round.phase}-${i}-l1`, `${comp}-${round.phase}-${i}-l2`],
        throughDateIso,
      );
      if (!w) {
        complete = false;
        break;
      }
      winners.push(w);
    }
    if (!complete) break;
    if (round.phase === "sf") {
      fixtures.push({
        id: `${comp}-final`,
        competition: "ucl" as never,
        league: comp as never,
        matchday: 13,
        round: "Final",
        date: dates.final,
        homeId: winners[0],
        awayId: winners[1],
      } as Fixture);
      state.phase = "final";
    } else {
      const next = KO_ROUNDS[r + 1];
      const nextDates = next.phase === "qf" ? dates.qf : dates.sf;
      for (let i = 0; i < winners.length; i += 2) {
        const tie = i / 2 + 1;
        fixtures.push(
          {
            id: `${comp}-${next.phase}-${tie}-l1`,
            competition: "ucl" as never,
            league: comp as never,
            matchday: 9 + r * 2,
            round: `${next.label} · Ida`,
            date: nextDates[0],
            homeId: winners[i],
            awayId: winners[i + 1],
          } as Fixture,
          {
            id: `${comp}-${next.phase}-${tie}-l2`,
            competition: "ucl" as never,
            league: comp as never,
            matchday: 10 + r * 2,
            round: `${next.label} · Vuelta`,
            date: nextDates[1],
            homeId: winners[i + 1],
            awayId: winners[i],
          } as Fixture,
        );
      }
      state.phase = next.phase;
    }
    changed = true;
    // Tras generar la ronda siguiente, simularla si ya venció.
    return (
      advanceSouthAmerican(
        comp,
        state,
        fixtures,
        throughDateIso,
        userTeamId,
        simulate,
        keepUserFixtureDate,
      ) || changed
    );
  }

  if (state.phase === "final") {
    const final = fixtures.find((f) => f.id === `${comp}-final`);
    if (final?.result && !state.champion) {
      let winner: string | null = null;
      const totalHome =
        final.result.homeGoals + Number((final.result as any).extraTime?.homeGoals ?? 0);
      const totalAway =
        final.result.awayGoals + Number((final.result as any).extraTime?.awayGoals ?? 0);
      const finalPens = (final.result as any).penalties;
      if (totalHome !== totalAway) {
        winner = totalHome > totalAway ? final.homeId : final.awayId;
      } else if (finalPens) {
        winner = finalPens.homeGoals > finalPens.awayGoals ? final.homeId : final.awayId;
      } else if (
        (final.result as any).liveCommitted &&
        (!throughDateIso || !final.date || throughDateIso <= final.date)
      ) {
        // Final en vivo empatada: prórroga/tanda del usuario pendientes;
        // no coronar a nadie con una tanda inventada.
        winner = null;
      } else {
        const rand = seededRandom(`${final.id}-pens`);
        const hp = 3 + Math.floor(rand() * 3);
        let ap = 3 + Math.floor(rand() * 3);
        if (ap === hp) ap = hp > 3 ? hp - 1 : hp + 1;
        (final.result as any).penalties = { homeGoals: hp, awayGoals: ap, shootout: [] };
        winner = hp > ap ? final.homeId : final.awayId;
      }
      if (winner) {
        state.champion = winner;
        state.phase = "done";
        changed = true;
      }
    }
  }
  return changed;
}

export const SOUTH_AMERICAN_PRIZES: Record<
  SouthAmericanKey,
  { participation: number; win: number; champion: number }
> = {
  libertadores: { participation: 3_000_000, win: 300_000, champion: 18_000_000 },
  sudamericana: { participation: 1_200_000, win: 120_000, champion: 6_000_000 },
};

export function southAmericanLeagueName(comp: SouthAmericanKey): string {
  return comp === "libertadores" ? "Copa Libertadores" : "Copa Sudamericana";
}

export function isSouthAmericanLeague(leagueId: string): boolean {
  return (
    SOUTH_AMERICAN_LEAGUES.some((l) => l.leagueId === leagueId) ||
    SOUTH_AMERICAN_EXTRA_LEAGUES.includes(leagueId)
  );
}

export { LEAGUES };
