// Calibración clima/árbitro/derbi (2026-12-28): mismo partido, misma
// semilla inicial por condición. Uso:
// node --experimental-strip-types --experimental-loader ./scripts/ts-alias-loader.mjs scripts/clima-arbitro-derbi-calibracion.mjs
import { TEAMS, teamById } from "../src/data/teams.ts";
import {
  matchContextForFixture,
  matchContextFromParts,
  neutralMatchContext,
} from "../src/lib/matchContext.ts";
import { simulateMatchFast } from "../src/lib/simulation.ts";

const POSITIONS = ["GK", "LD", "DFC", "DFC", "LI", "MCD", "MC", "MCO", "ED", "DC", "EI"];
const BENCH = ["GK", "DFC", "LD", "MC", "MCO", "ED", "DC"];
const player = (id, position, rating) => ({
  id, name: id, positions: [position], rating, potential: rating, age: 26,
  teamId: "test", marketValue: 1, isReal: false, goals: 0, assists: 0,
  appearances: 0, injuredUntil: 0, morale: 70, formHistory: [], energy: 100,
  attributes: { PAC: rating - 4, SHO: rating - 6, PAS: rating - 2, DRI: rating - 3, DEF: rating - 8, PHY: rating - 5 },
});
const squad = (prefix, base) => ({
  xi: POSITIONS.map((p, i) => player(`${prefix}-${i}`, p, base + ((i * 7) % 9) - 4)),
  bench: BENCH.map((p, i) => player(`${prefix}-b${i}`, p, base - 5 + (i % 4))),
});

function seeded(seed) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let v = state;
    v = Math.imul(v ^ (v >>> 15), v | 1);
    v ^= v + Math.imul(v ^ (v >>> 7), v | 61);
    return ((v ^ (v >>> 14)) >>> 0) / 4294967296;
  };
}

function run(context, matches = 1500, homeBase = 80, awayBase = 78) {
  Math.random = seeded(20261228);
  const home = teamById("rma"), away = teamById("bar");
  const hs = squad("h", homeBase), as = squad("a", awayBase);
  const t = { xg: 0, goals: 0, yellows: 0, reds: 0, pen: 0, own: 0, inj: 0, fouls: 0, pass: 0, homeWins: 0, awayXg: 0, energy: 0, energyN: 0 };
  for (let i = 0; i < matches; i++) {
    const r = simulateMatchFast(home, away, hs.xi, as.xi, {
      homeBench: hs.bench, awayBench: as.bench, matchContext: context,
    });
    t.xg += r.xgHome + r.xgAway; t.awayXg += r.xgAway;
    t.goals += r.homeGoals + r.awayGoals;
    if (r.homeGoals > r.awayGoals) t.homeWins++;
    for (const c of r.cards) c.cardType === "yellow" ? t.yellows++ : t.reds++;
    for (const e of r.events) {
      if (e.type === "penalty_goal") t.pen++;
      if (e.type === "own_goal") t.own++;
    }
    t.inj += r.injuries.length;
    t.fouls += (r.stats?.home.fouls ?? 0) + (r.stats?.away.fouls ?? 0);
    t.pass += ((r.stats?.home.passAccuracy ?? 0) + (r.stats?.away.passAccuracy ?? 0)) / 2;
    for (const v of Object.values(r.energyAtEnd ?? {})) { t.energy += v; t.energyN++; }
  }
  const f = (v, d = 2) => (v / matches).toFixed(d);
  return {
    xG: f(t.xg), goles: f(t.goals), amarillas: f(t.yellows), rojas: f(t.reds, 3),
    penaltisGol: f(t.pen, 3), autogoles: f(t.own, 3), lesiones: f(t.inj, 3),
    faltas: f(t.fouls, 1), pasePct: f(t.pass, 1),
    victoriaLocalPct: (100 * t.homeWins / matches).toFixed(1),
    cuotaXgVisitantePct: (100 * t.awayXg / t.xg).toFixed(1),
    energiaFinal: (t.energy / t.energyN).toFixed(1),
  };
}

const home = teamById("rma"), away = teamById("bar");
const parts = (over) => matchContextFromParts({ home, away, weatherKind: "despejado", ...over });
const conditions = [
  ["Neutro", neutralMatchContext(), 80, 78],
  ["Lluvia intensa", parts({ weatherKind: "lluvia-intensa" }), 80, 78],
  ["Viento fuerte", parts({ weatherKind: "viento" }), 80, 78],
  ["Calor 34°C", parts({ weatherKind: "calor", temp: 34 }), 80, 78],
  ["Árbitro permisivo (25)", parts({ refereeStrictness: 25 }), 80, 78],
  ["Árbitro estricto (90)", parts({ refereeStrictness: 90 }), 80, 78],
  ["Favorito sin derbi (86 vs 74)", neutralMatchContext(), 86, 74],
  ["Favorito en derbi (86 vs 74)", parts({ derbyIntensity: 1 }), 86, 74],
];
for (const [name, ctx, hb, ab] of conditions) {
  console.log(name, JSON.stringify(run(ctx, 1500, hb, ab)));
}

// Distribución de una temporada de LaLiga (ida y vuelta, fechas ago-may).
const laliga = TEAMS.filter((t) => t.league === "laliga");
const kinds = {}, labels = {};
let strictness = 0, derbies = 0, total = 0;
const months = [8, 9, 10, 11, 12, 1, 2, 3, 4, 5];
for (const h of laliga) for (const a of laliga) {
  if (h.id === a.id) continue;
  const month = months[total % months.length];
  const ctx = matchContextForFixture(
    { id: `laliga-${h.id}-${a.id}`, date: `${month >= 8 ? 2026 : 2027}-${String(month).padStart(2, "0")}-15`, homeId: h.id, awayId: a.id },
    h, a,
  );
  kinds[ctx.weather.kind] = (kinds[ctx.weather.kind] ?? 0) + 1;
  labels[ctx.referee.label] = (labels[ctx.referee.label] ?? 0) + 1;
  strictness += ctx.referee.strictness;
  if (ctx.derby) derbies++;
  total++;
}
console.log("Temporada LaLiga", JSON.stringify({
  partidos: total,
  climaPct: Object.fromEntries(Object.entries(kinds).map(([k, v]) => [k, +(100 * v / total).toFixed(1)])),
  arbitroPct: Object.fromEntries(Object.entries(labels).map(([k, v]) => [k, +(100 * v / total).toFixed(1)])),
  severidadMedia: +(strictness / total).toFixed(1),
  derbis: derbies, derbisPct: +(100 * derbies / total).toFixed(1),
}));
