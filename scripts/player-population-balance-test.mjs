// Test de población (Fase B / P0-1): progresión de los 25.295 jugadores del
// catálogo durante 10 temporadas con el motor real (mensual + cierre) y
// retiradas reales, replicando las hipótesis de la auditoría 02
// (titulares 30 partidos con nota según OVR, suplentes 8).
// Objetivo: que la distribución de OVR sea estable a 10 temporadas
// (antes: media 66,5 -> 71,7; >=85: 100 -> 1.666; >=90: 11 -> 443).
// Limitación conocida: no entran canteranos/regens (se miden en el test de
// cantera), así que la población envejece y se reduce; aun así la media no
// debe inflarse y la cola élite debe mantenerse en rango razonable.
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  initializeDynamicStats,
  applyMonthlyProgression,
  applySeasonEndProgression,
} from "../src/lib/playerProgression.ts";
import { buildPositions } from "../src/lib/positions.ts";
import { selectSeasonRetirements } from "../src/lib/season/retirements.ts";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const raw = [0, 1, 2, 3, 4, 5].flatMap((i) =>
  JSON.parse(fs.readFileSync(path.join(root, `src/data/players.part${i}.json`), "utf8")),
);

// Titulares: los 11 mejores OVR de cada plantilla (League|Team) del catálogo.
const groups = new Map();
for (const p of raw) {
  const key = `${p.League}|${p.Team}`;
  if (!groups.has(key)) groups.set(key, []);
  groups.get(key).push(p);
}
const starterIds = new Set();
for (const squad of groups.values()) {
  [...squad]
    .sort((a, b) => b.OVR - a.OVR)
    .slice(0, 11)
    .forEach((p) => starterIds.add(String(p.ID)));
}

let pop = raw.map((p) => ({
  id: String(p.ID),
  age: p.Age,
  pos: buildPositions(p.Position, p["Alternative positions"]),
  starter: starterIds.has(String(p.ID)),
  retired: false,
  dyn: initializeDynamicStats(p.OVR, p.potential ?? p.OVR, {
    PAC: p.PAC,
    SHO: p.SHO,
    PAS: p.PAS,
    DRI: p.DRI,
    DEF: p.DEF,
    PHY: p.PHY,
  }),
}));

function snapshot(label) {
  const act = pop.filter((p) => !p.retired);
  const ov = act.map((p) => p.dyn.currentOVR).sort((a, b) => a - b);
  const q = (f) => ov[Math.floor(f * (ov.length - 1))];
  const s = {
    n: act.length,
    mean: ov.reduce((sum, x) => sum + x, 0) / ov.length,
    p50: q(0.5),
    p90: q(0.9),
    ge85: ov.filter((x) => x >= 85).length,
    ge88: ov.filter((x) => x >= 88).length,
    ge90: ov.filter((x) => x >= 90).length,
  };
  console.log(
    `${label}: n=${s.n} media=${s.mean.toFixed(2)} p50=${s.p50.toFixed(1)} p90=${s.p90.toFixed(1)} ` +
      `>=85:${s.ge85} >=88:${s.ge88} >=90:${s.ge90}`,
  );
  return s;
}

const t0 = snapshot("PROG t0");
let t5;
for (let season = 1; season <= 10; season++) {
  for (const p of pop) {
    if (p.retired) continue;
    const apps = p.starter ? 30 : 8;
    const mins = p.starter ? 2550 : 520;
    // Nota según el motor de partido real (auditoría de demarcaciones
    // 2026-12-18, temporada simulada 6 ligas x 2 semillas): la mediana del
    // titular regular es ~6,4-6,5 según demarcación y la calidad suma
    // ~0,008 de nota por punto de OVR (computePlayerRatings). La fórmula
    // anterior (6,67 + 0,022/OVR: un 85 con nota 6,96 permanente) no la
    // produce el juego y disparaba la cola élite en este harness.
    const rating = Math.min(
      7.3,
      Math.max(6.05, 6.4 + (p.dyn.currentOVR - 72) * 0.01 + (p.starter ? 0.05 : -0.08)),
    );
    const isFwd = ["DC", "ED", "EI"].includes(p.pos[0]);
    const isDef = ["DFC", "LD", "LI", "GK"].includes(p.pos[0]);
    const goals = p.starter
      ? isFwd
        ? Math.round((p.dyn.currentOVR - 62) * 0.55)
        : isDef
          ? 1
          : 4
      : isFwd
        ? 2
        : 0;
    for (let month = 0; month < 10; month++) {
      const f = (month + 1) / 10;
      Object.assign(p.dyn, {
        seasonAppearances: Math.round(apps * f),
        seasonMinutes: Math.round(mins * f),
        seasonGoals: Math.round(goals * f),
        seasonAssists: Math.round((p.starter ? 5 : 1) * f),
        seasonCleanSheets: Math.round((isDef && p.starter ? 9 : 2) * f),
        seasonMVPs: Math.round((p.starter && p.dyn.currentOVR >= 85 ? 3 : 0) * f),
        seasonAverageRating: rating,
        seasonRatingCount: Math.round(apps * f),
        seasonRatingTotal: rating * Math.round(apps * f),
      });
      p.dyn = applyMonthlyProgression(p.dyn, p.age, p.pos, month, 2026 + season, {
        teamAverageOVR: 72,
      });
    }
    p.dyn = applySeasonEndProgression(p.dyn, p.age, p.pos, season, "x", { teamAverageOVR: 72 });
    p.age++;
  }
  const cands = pop
    .filter((p) => !p.retired)
    .map((p) => ({
      id: p.id,
      name: p.id,
      age: p.age,
      ovr: p.dyn.currentOVR,
      clubId: "x",
      isGoalkeeper: p.pos[0] === "GK",
      contractYearsLeft: 2,
    }));
  const rets = selectSeasonRetirements(cands, {
    seed: 99,
    season: "s" + season,
    retiredAt: "2027-06-30",
  });
  const retIds = new Set(rets.map((r) => r.playerId));
  for (const p of pop) if (retIds.has(p.id)) p.retired = true;
  if (season === 5) t5 = snapshot("PROG t5");
}
const t10 = snapshot("PROG t10");

// Casos individuales de curva de edad: titular MC de 84 con nota 6,6
// (buena temporada real de MC; 6,85 sería top-5% de la demarcación).
function seasonDelta(age, ovr = 84, potential = 84, rating = 6.6) {
  let dyn = initializeDynamicStats(ovr, potential);
  for (let month = 0; month < 10; month++) {
    const f = (month + 1) / 10;
    Object.assign(dyn, {
      seasonAppearances: Math.round(30 * f),
      seasonMinutes: Math.round(2550 * f),
      seasonGoals: Math.round(4 * f),
      seasonAssists: Math.round(5 * f),
      seasonCleanSheets: Math.round(6 * f),
      seasonAverageRating: rating,
      seasonRatingCount: Math.round(30 * f),
      seasonRatingTotal: rating * Math.round(30 * f),
    });
    dyn = applyMonthlyProgression(dyn, age, ["MC"], month, 2030, { teamAverageOVR: 80 });
  }
  dyn = applySeasonEndProgression(dyn, age, ["MC"], 1, "x", {});
  return dyn.currentOVR - ovr;
}
const deltas = {};
for (const age of [24, 28, 32, 35, 38]) {
  deltas[age] = seasonDelta(age);
  console.log(
    `MC 84 titular nota6.6 edad${age}: ${deltas[age] >= 0 ? "+" : ""}${deltas[age].toFixed(2)}/temporada`,
  );
}

assert.ok(
  t10.mean <= t0.mean + 0.8,
  `la media no debe inflarse a 10 temporadas (${t0.mean.toFixed(2)} -> ${t10.mean.toFixed(2)})`,
);
// Población cerrada sin cantera: los supervivientes envejecen 10 años
// (edad media 25,4 -> ~32,7), así que una deriva suave a la baja es lo
// esperado; lo que se prohíbe es la inflación (+5,2 antes) y el desplome.
assert.ok(
  t10.mean >= t0.mean - 2.6,
  `la media no debe desplomarse a 10 temporadas (${t0.mean.toFixed(2)} -> ${t10.mean.toFixed(2)})`,
);
assert.ok(
  Math.abs(t5.mean - t0.mean) <= 0.8,
  `media estable a 5 temporadas (${t0.mean.toFixed(2)} -> ${t5.mean.toFixed(2)})`,
);
assert.ok(t5.mean <= t0.mean + 0.8, `sin inflación ya a 5 temporadas (${t5.mean.toFixed(2)})`);
assert.ok(
  t10.ge85 <= 200,
  `jugadores >=85 en rango razonable a 10 temporadas (${t10.ge85}, antes 1.666)`,
);
// Recalibración rendimiento 2026-12-18: Álvaro pidió que el temporadón
// élite en plenitud suba +2/+3 (antes un Balón de Oro subía +0,67), así
// que la cola >=90 crece a propósito (39 a t10). No es inflación de
// masa: media/p90 estables y >=85 baja frente al motor anterior
// (152 -> ~130); el guardarraíl sigue lejos del 443 histórico.
assert.ok(
  t10.ge90 <= 40,
  `jugadores >=90 en rango razonable a 10 temporadas (${t10.ge90}, antes 443)`,
);
assert.ok(t10.p90 <= 77, `p90 estable a 10 temporadas (${t10.p90.toFixed(1)}, antes 85,0)`);
assert.ok(deltas[35] < 0, `un titular de 35 debe declinar (${deltas[35].toFixed(2)})`);
assert.ok(deltas[38] < -0.8, `un titular de 38 debe declinar fuerte (${deltas[38].toFixed(2)})`);
assert.ok(
  deltas[32] <= 0.35,
  `un titular de 32 ya no crece como un joven (${deltas[32].toFixed(2)})`,
);
console.log("player-population-balance-test: OK");
