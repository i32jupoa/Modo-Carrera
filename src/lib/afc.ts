/**
 * AFC Champions League Elite jugable.
 *
 * Formato adaptado al calendario agosto-mayo del juego: 24 clubes, 6 grupos
 * de 4 a doble vuelta; pasan los 2 primeros de cada grupo y los 4 mejores
 * terceros a octavos. Octavos a doble partido; cuartos, semifinales y final
 * a partido único (como la fase final centralizada real).
 *
 * Clasificación por cuotas desde las ligas asiáticas del juego más invitados
 * de Tailandia (Buriram United) y EAU (Al Ain FC), sin liga doméstica propia.
 * Primera temporada por fuerza; siguientes desde tablas/copas.
 */
import { getAllTeams, teamById, type Team } from "@/data/teams";
import { assignPotsByMedia } from "@/lib/drawPots";
import type { Fixture, Standing } from "@/lib/season";
import type { SimResult } from "@/lib/simulation";
import { AFC_INELIGIBLE_TEAM_IDS } from "@/lib/leagueFormats/playoffFormats";
import { getLeaguePlayoffWinner } from "@/lib/leagueFormats/playoffWinner";

export type AfcState = {
  phase: "groups" | "r16" | "qf" | "sf" | "final" | "done";
  seasonStartYear: number;
  participants: string[];
  groups: string[][];
  tables: Standing[][];
  champion: string | null;
};

export const AFC_QUOTAS: Record<string, number> = {
  roshnsaudileague: 4, // Arabia Saudí
  j1league: 4, // Japón
  kleague1: 4, // Corea del Sur
  csl: 4, // China
  aleague: 3, // Australia
  isl: 3, // India
  thailandleague: 1, // Buriram United (invitado)
  unitedemiratesleague: 1, // Al Ain FC (invitado)
};

export const AFC_PRIZES = { participation: 800_000, win: 80_000, champion: 4_000_000 };

function teamStrength(t: Team): number {
  return (t.att || 0) + (t.mid || 0) + (t.def || 0);
}

type SaveLike = {
  standings?: Record<string, Standing[] | undefined>;
  cupChampion?: Record<string, string | null | undefined>;
  teamLeagueOverrides?: Record<string, string>;
  afcQualification?: { seasonStartYear: number; participants: string[] };
  cupFixtures?: Record<string, unknown>;
};

function leagueMeritOrder(save: SaveLike, leagueId: string, teams: Team[]): string[] {
  const table = save.standings?.[leagueId] ?? [];
  const played = table.some((r) => (r.played ?? 0) > 0);
  const byId = new Map(teams.map((t) => [t.id, t]));
  if (!played) {
    return [...teams]
      .filter((team) => leagueId !== "aleague" || !AFC_INELIGIBLE_TEAM_IDS.has(team.id))
      .sort((a, b) => teamStrength(b) - teamStrength(a) || a.id.localeCompare(b.id))
      .map((t) => t.id);
  }
  const ordered = [...table]
    .sort(
      (a, b) =>
        (a.position != null && b.position != null ? a.position - b.position : 0) ||
        b.points - a.points ||
        b.gd - a.gd ||
        b.gf - a.gf,
    )
    .map((r) => r.teamId)
    .filter((id) => byId.has(id));
  const rest = teams
    .filter((t) => !ordered.includes(t.id))
    .sort((a, b) => teamStrength(b) - teamStrength(a))
    .map((t) => t.id);
  const cupWinner = save.cupChampion?.[leagueId];
  let all = [...ordered, ...rest];
  if (leagueId === "aleague") {
    // Premiers Plate y campeón de la Grand Final encabezan el mérito AFC;
    // Auckland/Wellington son inelegibles y la plaza corre al siguiente.
    const grandFinalWinner = getLeaguePlayoffWinner(save as never, "aleague-finals");
    const premiers = ordered[0];
    const head = [premiers, grandFinalWinner].filter(
      (id): id is string => Boolean(id) && all.includes(id as string),
    );
    all = [...new Set([...head, ...all])].filter((id) => !AFC_INELIGIBLE_TEAM_IDS.has(id));
  }
  if (cupWinner && all.includes(cupWinner)) {
    return [cupWinner, ...all.filter((id) => id !== cupWinner)];
  }
  return all;
}

export function selectAfcParticipants(save: SaveLike = {}, seasonStartYear = 2026): string[] {
  const stored = save.afcQualification;
  if (stored && stored.seasonStartYear === seasonStartYear && stored.participants.length === 24) {
    return [...stored.participants];
  }
  const all = getAllTeams({ teamLeagueOverrides: save.teamLeagueOverrides ?? {} });
  const byLeague = new Map<string, Team[]>();
  for (const t of all) {
    const list = byLeague.get(String(t.league)) ?? [];
    list.push(t);
    byLeague.set(String(t.league), list);
  }
  const used = new Set<string>();
  const out: string[] = [];
  const merit = new Map<string, string[]>();
  for (const leagueId of Object.keys(AFC_QUOTAS)) {
    merit.set(leagueId, leagueMeritOrder(save, leagueId, byLeague.get(leagueId) ?? []));
  }
  for (const [leagueId, quota] of Object.entries(AFC_QUOTAS)) {
    let taken = 0;
    for (const id of merit.get(leagueId) ?? []) {
      if (taken >= quota) break;
      if (used.has(id)) continue;
      used.add(id);
      out.push(id);
      taken += 1;
    }
  }
  if (out.length < 24) {
    const pool = [...merit.values()]
      .flat()
      .filter((id) => !used.has(id))
      .sort((a, b) => teamStrength(teamById(b)) - teamStrength(teamById(a)));
    for (const id of pool) {
      if (out.length >= 24) break;
      used.add(id);
      out.push(id);
    }
  }
  return out.slice(0, 24);
}

/** Fechas propias: jueves (la AFC juega entre semana; se separa de LIB/SUD mar-mié). */
export function afcDates(seasonStartYear: number) {
  const y = seasonStartYear;
  const thu = (iso: string) => {
    const date = new Date(`${iso}T12:00:00Z`);
    while (date.getUTCDay() !== 4) date.setUTCDate(date.getUTCDate() + 1);
    return date.toISOString().slice(0, 10);
  };
  return {
    groups: [
      thu(`${y}-09-17`),
      thu(`${y}-10-08`),
      thu(`${y}-10-29`),
      thu(`${y}-11-26`),
      thu(`${y + 1}-01-21`),
      thu(`${y + 1}-02-11`),
    ],
    r16: [thu(`${y + 1}-03-04`), thu(`${y + 1}-03-11`)],
    qf: thu(`${y + 1}-04-15`),
    sf: thu(`${y + 1}-04-29`),
    final: (() => {
      const date = new Date(`${y + 1}-05-22T12:00:00Z`);
      while (date.getUTCDay() !== 6) date.setUTCDate(date.getUTCDate() + 1);
      return date.toISOString().slice(0, 10);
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

function emptyStanding(teamId: string): Standing {
  return { teamId, played: 0, won: 0, drawn: 0, lost: 0, gf: 0, ga: 0, gd: 0, points: 0 };
}

export function createAfcCompetition(
  participants: string[],
  seasonStartYear: number,
): { state: AfcState; fixtures: Fixture[] } {
  const rand = seededRandom(`afc-${seasonStartYear}`);
  // Bombos por media actual descendente (sin duplicados), como en Europa.
  const pots = assignPotsByMedia(participants, 4, 6);
  const groups: string[][] = Array.from({ length: 6 }, () => []);
  for (const pot of pots) {
    const shuffled = [...pot].sort(() => rand() - 0.5);
    shuffled.forEach((id, i) => groups[i].push(id));
  }
  const dates = afcDates(seasonStartYear);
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
          id: `afc-g${gi + 1}-md${md + 1}-${ri + 1}`,
          competition: "ucl" as Fixture["competition"],
          league: "afc" as never,
          matchday: md + 1,
          round: `Grupo ${String.fromCharCode(65 + gi)} · J${md + 1}`,
          date: dates.groups[md],
          homeId: group[h],
          awayId: group[a],
        } as Fixture);
      });
    });
  });
  const state: AfcState = {
    phase: "groups",
    seasonStartYear,
    participants: [...participants],
    groups,
    tables: groups.map((g) => g.map(emptyStanding)),
    champion: null,
  };
  return { state, fixtures };
}

export function computeAfcGroupTables(state: AfcState, fixtures: Fixture[]): Standing[][] {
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

export function simulateAfcFixture(fixture: Fixture): SimResult {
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

function pensWinner(fixture: Fixture, throughDateIso?: string): string | null {
  const existing = (fixture.result as any)?.penalties;
  if (existing) {
    return existing.homeGoals > existing.awayGoals ? fixture.homeId : fixture.awayId;
  }
  // Partido decisivo en vivo empatado: la tanda/prórroga es del usuario;
  // no inventarla el mismo día (auditoría vuelta 21-12-2026).
  if (
    (fixture.result as any)?.liveCommitted &&
    (!throughDateIso || !fixture.date || throughDateIso <= fixture.date)
  ) {
    return null;
  }
  const rand = seededRandom(`${fixture.id}-pens`);
  const hp = 3 + Math.floor(rand() * 3);
  let ap = 3 + Math.floor(rand() * 3);
  if (ap === hp) ap = hp > 3 ? hp - 1 : hp + 1;
  (fixture.result as any).penalties = { homeGoals: hp, awayGoals: ap, shootout: [] };
  return hp > ap ? fixture.homeId : fixture.awayId;
}

export function advanceAfc(
  state: AfcState,
  fixtures: Fixture[],
  throughDateIso: string,
  simulate: (f: Fixture) => SimResult = simulateAfcFixture,
  keepUserFixture?: { teamId: string; date: string },
): boolean {
  let changed = false;
  const dates = afcDates(state.seasonStartYear);
  for (const f of fixtures) {
    if (f.result || !f.date || f.date > throughDateIso) continue;
    if (
      keepUserFixture &&
      f.date === keepUserFixture.date &&
      (f.homeId === keepUserFixture.teamId || f.awayId === keepUserFixture.teamId)
    )
      continue;
    f.result = simulate(f);
    if (f.id.endsWith("-l2")) {
      const l1 = fixtures.find((x) => x.id === f.id.replace(/-l2$/, "-l1"));
      if (l1?.result) {
        const goalsHome = l1.result.awayGoals + f.result.homeGoals;
        const goalsAway = l1.result.homeGoals + f.result.awayGoals;
        if (goalsHome === goalsAway) pensWinner(f);
      }
    }
    changed = true;
  }
  state.tables = computeAfcGroupTables(state, fixtures);

  const groupFixtures = fixtures.filter((f) => f.round?.startsWith("Grupo"));
  if (state.phase === "groups" && groupFixtures.every((f) => f.result)) {
    const winners = state.tables.map((t) => t[0].teamId);
    const runners = state.tables.map((t) => t[1].teamId);
    const thirds = state.tables
      .map((t) => t[2])
      .sort((a, b) => b.points - a.points || b.gd - a.gd || b.gf - a.gf)
      .slice(0, 4)
      .map((t) => t.teamId);
    // Octavos: 1º vs mejor tercero/2º cruzado (siembra por orden de grupo).
    const seeded = [...winners, ...runners];
    const challengers = [...thirds, ...runners.slice(0, 4)];
    // Evitar cruces imposibles/duplicados: emparejar sembrado i con retador
    // desplazado; si coincide consigo mismo, intercambiar con el siguiente.
    const usedChallengers = new Set<string>();
    const ties: Array<[string, string]> = [];
    for (let i = 0; i < 8; i++) {
      const home = seeded[i];
      let away = challengers[(i + 3) % 8];
      if (away === home || usedChallengers.has(away)) {
        away = challengers.find((c) => c !== home && !usedChallengers.has(c)) ?? away;
      }
      usedChallengers.add(away);
      ties.push([home, away]);
    }
    ties.forEach(([home, away], i) => {
      fixtures.push(
        {
          id: `afc-r16-${i + 1}-l1`,
          competition: "ucl" as never,
          league: "afc" as never,
          matchday: 7,
          round: "Octavos · Ida",
          date: dates.r16[0],
          homeId: away,
          awayId: home,
        } as Fixture,
        {
          id: `afc-r16-${i + 1}-l2`,
          competition: "ucl" as never,
          league: "afc" as never,
          matchday: 8,
          round: "Octavos · Vuelta",
          date: dates.r16[1],
          homeId: home,
          awayId: away,
        } as Fixture,
      );
    });
    state.phase = "r16";
    changed = true;
    return advanceAfc(state, fixtures, throughDateIso, simulate, keepUserFixture) || changed;
  }

  const singleLegWinner = (id: string): string | null => {
    const f = fixtures.find((x) => x.id === id);
    if (!f?.result) return null;
    const totalHome = f.result.homeGoals + Number((f.result as any).extraTime?.homeGoals ?? 0);
    const totalAway = f.result.awayGoals + Number((f.result as any).extraTime?.awayGoals ?? 0);
    if (totalHome !== totalAway) {
      return totalHome > totalAway ? f.homeId : f.awayId;
    }
    return pensWinner(f, throughDateIso);
  };

  if (state.phase === "r16") {
    const winners: string[] = [];
    let complete = true;
    for (let i = 1; i <= 8; i++) {
      const l1 = fixtures.find((f) => f.id === `afc-r16-${i}-l1`);
      const l2 = fixtures.find((f) => f.id === `afc-r16-${i}-l2`);
      if (!l1?.result || !l2?.result) {
        complete = false;
        break;
      }
      const a = l1.homeId;
      const b = l1.awayId;
      const goalsA =
        l1.result.homeGoals +
        l2.result.awayGoals +
        Number((l2.result as any).extraTime?.awayGoals ?? 0);
      const goalsB =
        l1.result.awayGoals +
        l2.result.homeGoals +
        Number((l2.result as any).extraTime?.homeGoals ?? 0);
      if (goalsA !== goalsB) winners.push(goalsA > goalsB ? a : b);
      else {
        const winner = pensWinner(l2, throughDateIso);
        if (!winner) {
          complete = false;
          break;
        }
        winners.push(winner);
      }
    }
    if (complete) {
      for (let i = 0; i < 4; i++) {
        fixtures.push({
          id: `afc-qf-${i + 1}`,
          competition: "ucl" as never,
          league: "afc" as never,
          matchday: 9,
          round: "Cuartos",
          date: dates.qf,
          homeId: winners[i * 2],
          awayId: winners[i * 2 + 1],
        } as Fixture);
      }
      state.phase = "qf";
      changed = true;
      return advanceAfc(state, fixtures, throughDateIso, simulate, keepUserFixture) || changed;
    }
  }

  if (state.phase === "qf") {
    const winners = [1, 2, 3, 4].map((i) => singleLegWinner(`afc-qf-${i}`));
    if (winners.every(Boolean)) {
      fixtures.push(
        {
          id: "afc-sf-1",
          competition: "ucl" as never,
          league: "afc" as never,
          matchday: 10,
          round: "Semifinales",
          date: dates.sf,
          homeId: winners[0],
          awayId: winners[1],
        } as Fixture,
        {
          id: "afc-sf-2",
          competition: "ucl" as never,
          league: "afc" as never,
          matchday: 10,
          round: "Semifinales",
          date: dates.sf,
          homeId: winners[2],
          awayId: winners[3],
        } as Fixture,
      );
      state.phase = "sf";
      changed = true;
      return advanceAfc(state, fixtures, throughDateIso, simulate, keepUserFixture) || changed;
    }
  }

  if (state.phase === "sf") {
    const winners = [singleLegWinner("afc-sf-1"), singleLegWinner("afc-sf-2")];
    if (winners.every(Boolean)) {
      fixtures.push({
        id: "afc-final",
        competition: "ucl" as never,
        league: "afc" as never,
        matchday: 11,
        round: "Final",
        date: dates.final,
        homeId: winners[0],
        awayId: winners[1],
      } as Fixture);
      state.phase = "final";
      changed = true;
      return advanceAfc(state, fixtures, throughDateIso, simulate, keepUserFixture) || changed;
    }
  }

  if (state.phase === "final" && !state.champion) {
    const winner = singleLegWinner("afc-final");
    if (winner) {
      state.champion = winner;
      state.phase = "done";
      changed = true;
    }
  }
  return changed;
}
