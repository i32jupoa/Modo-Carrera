#!/usr/bin/env node
/**
 * Regresión permanente del criterio de premios (awardsCore).
 *
 * Casos sintéticos que reproducen la captura de Álvaro: el 11 global salió
 * con un central brasileño de lateral, un mediocentro de Arabia de central,
 * un extremo con secundaria de lateral, un delantero de Arabia de 9 y Saka
 * (2º del Balón de Oro) fuera del 11.
 *
 * Ejecutar: node --experimental-strip-types scripts/premios-criterio-regression.mjs
 */
import assert from "node:assert/strict";
import {
  AWARD_XI_SLOTS,
  adjustedAwardRating,
  awardSeasonScore,
  buildGlobalSeasonXI,
  buildLeagueSeasonXI,
  leaguePrestige,
  rankAwardSeason,
  slotFitPenalty,
} from "../src/lib/awardsCore.ts";

let seq = 0;
function player(overrides) {
  seq += 1;
  const base = {
    id: `p${seq}`,
    name: `Jugador ${seq}`,
    positions: ["MC"],
    rating: 82,
    currentOVR: 82,
    potential: 85,
    marketValue: 30,
    age: 26,
    leagueId: "premier",
    averageRating: 7.2,
    leagueGoals: 0,
    leagueAssists: 0,
    leagueAppearances: 34,
    leagueMotm: 2,
    leagueCleanSheets: 10,
    cupGoals: 0,
    cupAssists: 0,
    seasonGoals: 0,
    seasonAssists: 0,
    seasonAppearances: 42,
    seasonMinutes: 3400,
    seasonMVPs: 3,
    seasonCleanSheets: 12,
    uclGoals: 0,
    uclAssists: 0,
    uclAppearances: 0,
    uclMotm: 0,
    uclCleanSheets: 0,
    leagueTitles: 0,
    domesticCupTitle: false,
    teamSeasonScore: 12,
  };
  const p = { ...base, ...overrides };
  // Totales de temporada coherentes con el desglose si no se dan a mano.
  if (overrides.seasonGoals === undefined)
    p.seasonGoals = p.leagueGoals + p.cupGoals + (p.uclGoals ?? 0);
  if (overrides.seasonAssists === undefined)
    p.seasonAssists = p.leagueAssists + p.cupAssists + (p.uclAssists ?? 0);
  return p;
}

const score = (p) => awardSeasonScore(p).points;

// --- Escala de ligas: top-5 arriba, Brasil/Arabia muy abajo ---
assert.ok(leaguePrestige("premier") > leaguePrestige("ligue1"));
assert.ok(leaguePrestige("ligue1") > leaguePrestige("ligaportugal"));
assert.ok(leaguePrestige("ligaportugal") > leaguePrestige("brasileirao"));
assert.ok(leaguePrestige("brasileirao") >= leaguePrestige("roshnsaudileague"));
assert.ok(leaguePrestige("roshnsaudileague") < 0.4, "Arabia debe contar mucho menos");
// Una media de 8,50 en Arabia no equivale a un 8,50 en la Premier.
assert.ok(adjustedAwardRating(8.5, "roshnsaudileague") < 7.3);
assert.ok(adjustedAwardRating(8.5, "premier") > 8.4);
assert.ok(adjustedAwardRating(8.1, "brasileirao") < 7.25);

// --- Demarcaciones: natural 0, secundaria de otra línea penalización fuerte ---
const extremoConLateral = player({ positions: ["MD", "MI", "ED", "EI", "LD"] }); // tipo Chukwueze
assert.equal(
  slotFitPenalty(extremoConLateral, "RB"),
  -65,
  "extremo de lateral: penalización fuerte",
);
assert.equal(slotFitPenalty(extremoConLateral, "RW"), -12, "MD de extremo: afín");
const mediocentroConCentral = player({ positions: ["MCD", "MC", "DFC"] }); // tipo Rúben Neves
assert.equal(
  slotFitPenalty(mediocentroConCentral, "CB"),
  -65,
  "mediocentro de central: penalización fuerte",
);
assert.equal(slotFitPenalty(mediocentroConCentral, "CM"), 0, "MCD es natural en el doble pivote");
const lateralNatural = player({ positions: ["LD", "MD"] });
assert.equal(slotFitPenalty(lateralNatural, "RB"), 0);
const centralNatural = player({ positions: ["DFC"] });
assert.equal(
  slotFitPenalty(centralNatural, "RB"),
  -Infinity,
  "central sin secundaria de lateral no puede ser lateral",
);

// --- Pool tipo captura: estrellas top-5 + intrusos de ligas menores ---
const gk = player({
  name: "Portero top-5",
  positions: ["GK"],
  rating: 89,
  currentOVR: 89,
  averageRating: 7.4,
  leagueCleanSheets: 18,
  leagueMotm: 4,
  seasonMVPs: 5,
  leagueTitles: 1,
  uclAppearances: 12,
  uclCleanSheets: 6,
});
const lbTop5 = player({
  name: "Lateral izquierdo top-5",
  positions: ["LI", "MI"],
  rating: 86,
  currentOVR: 86,
  averageRating: 7.35,
  leagueGoals: 2,
  leagueAssists: 9,
  leagueCleanSheets: 15,
  leagueTitles: 1,
  uclAppearances: 11,
  uclAssists: 2,
});
const leoOrtiz = player({
  name: "Central/lateral Brasil 8,10",
  positions: ["LI", "MI"],
  rating: 86,
  currentOVR: 86,
  leagueId: "brasileirao",
  averageRating: 8.1,
  leagueGoals: 3,
  leagueAssists: 8,
  leagueCleanSheets: 18,
  leagueMotm: 6,
  seasonMVPs: 7,
  leagueTitles: 1,
});
const cb1 = player({
  name: "Central top-5 A",
  positions: ["DFC"],
  rating: 88,
  currentOVR: 88,
  averageRating: 7.45,
  leagueGoals: 4,
  leagueAssists: 2,
  leagueCleanSheets: 17,
  leagueTitles: 1,
  uclAppearances: 12,
  uclGoals: 1,
  uclCleanSheets: 6,
});
const cb2 = player({
  name: "Central top-5 B",
  positions: ["DFC", "LD"],
  rating: 87,
  currentOVR: 87,
  leagueId: "laliga",
  averageRating: 7.5,
  leagueGoals: 3,
  leagueAssists: 3,
  leagueCleanSheets: 16,
  leagueTitles: 1,
  uclAppearances: 11,
  uclCleanSheets: 5,
  uclStageScore: 28,
  uclDecisiveScore: 14,
});
const doukoure = player({
  name: "Central Ligue 1 8,10 sin títulos",
  positions: ["DFC", "MCD", "MC", "LD"],
  rating: 77,
  currentOVR: 77,
  leagueId: "ligue1",
  averageRating: 8.1,
  leagueGoals: 2,
  leagueAssists: 1,
  leagueCleanSheets: 12,
  leagueMotm: 5,
  seasonMVPs: 5,
  teamSeasonScore: 4,
});
const neves = player({
  name: "Mediocentro Arabia alt. central",
  positions: ["MCD", "MC", "DFC"],
  rating: 85,
  currentOVR: 85,
  leagueId: "roshnsaudileague",
  averageRating: 8.3,
  leagueGoals: 6,
  leagueAssists: 11,
  leagueMotm: 9,
  seasonMVPs: 10,
  leagueTitles: 1,
});
const rbTop5 = player({
  name: "Lateral derecho top-5",
  positions: ["LD", "MD"],
  rating: 86,
  currentOVR: 86,
  averageRating: 7.3,
  leagueGoals: 2,
  leagueAssists: 10,
  leagueCleanSheets: 14,
  leagueTitles: 1,
  uclAppearances: 11,
  uclAssists: 3,
});
const chukwueze = player({
  name: "Extremo Eredivisie 8,50 alt. lateral",
  positions: ["MD", "MI", "ED", "EI", "LD"],
  rating: 78,
  currentOVR: 78,
  leagueId: "eredivisie",
  averageRating: 8.5,
  leagueGoals: 14,
  leagueAssists: 12,
  leagueMotm: 9,
  seasonMVPs: 11,
  leagueTitles: 1,
  uclAppearances: 8,
  uclGoals: 3,
  uclAssists: 2,
});
const cm1 = player({
  name: "Pivote top-5",
  positions: ["MCD", "MC"],
  rating: 90,
  currentOVR: 90,
  averageRating: 7.6,
  leagueGoals: 5,
  leagueAssists: 9,
  leagueMotm: 6,
  seasonMVPs: 8,
  leagueTitles: 1,
  uclAppearances: 12,
  uclGoals: 2,
  uclAssists: 3,
  uclMotm: 2,
});
const cm2 = player({
  name: "Interior top-5",
  positions: ["MC", "MCO"],
  rating: 88,
  currentOVR: 88,
  leagueId: "laliga",
  averageRating: 7.5,
  leagueGoals: 8,
  leagueAssists: 11,
  leagueMotm: 5,
  seasonMVPs: 7,
  uclAppearances: 12,
  uclGoals: 3,
  uclAssists: 4,
});
const cam = player({
  name: "MCO top-5",
  positions: ["MCO", "MC"],
  rating: 89,
  currentOVR: 89,
  averageRating: 7.7,
  leagueGoals: 14,
  leagueAssists: 16,
  leagueMotm: 8,
  seasonMVPs: 10,
  leagueTitles: 1,
  uclAppearances: 12,
  uclGoals: 5,
  uclAssists: 6,
  uclMotm: 3,
});
const lwTop5 = player({
  name: "Extremo izquierdo top-5",
  positions: ["EI", "DC"],
  rating: 90,
  currentOVR: 90,
  leagueId: "laliga",
  averageRating: 7.8,
  leagueGoals: 20,
  leagueAssists: 14,
  leagueMotm: 9,
  seasonMVPs: 12,
  uclAppearances: 12,
  uclGoals: 7,
  uclAssists: 5,
  uclMotm: 3,
});
const extremoBrasil = player({
  name: "Extremo Brasil nota loca",
  positions: ["EI", "ED"],
  rating: 80,
  currentOVR: 80,
  leagueId: "brasileirao",
  averageRating: 8.6,
  leagueGoals: 25,
  leagueAssists: 20,
  leagueMotm: 14,
  seasonMVPs: 16,
  leagueTitles: 1,
});
const saka = player({
  name: "Saka-like ED Premier",
  positions: ["ED", "MD"],
  rating: 87,
  currentOVR: 87,
  marketValue: 130,
  averageRating: 7.7,
  leagueGoals: 18,
  leagueAssists: 15,
  leagueMotm: 8,
  seasonMVPs: 11,
  leagueTitles: 1,
  uclAppearances: 12,
  uclGoals: 6,
  uclAssists: 5,
  uclMotm: 3,
});
const st1 = player({
  name: "Delantero top-5 A",
  positions: ["DC"],
  rating: 91,
  currentOVR: 91,
  leagueId: "laliga",
  averageRating: 7.9,
  leagueGoals: 34,
  leagueAssists: 9,
  leagueMotm: 12,
  seasonMVPs: 15,
  leagueTitles: 1,
  uclAppearances: 12,
  uclGoals: 11,
  uclAssists: 4,
  uclMotm: 4,
});
const st2 = player({
  name: "Delantero top-5 B",
  positions: ["DC"],
  rating: 90,
  currentOVR: 90,
  averageRating: 7.8,
  leagueGoals: 31,
  leagueAssists: 8,
  leagueMotm: 11,
  seasonMVPs: 14,
  uclAppearances: 12,
  uclGoals: 9,
  uclAssists: 3,
  uclMotm: 3,
});
const toney = player({
  name: "Delantero Arabia 32 goles",
  positions: ["DC", "ED"],
  rating: 83,
  currentOVR: 83,
  leagueId: "roshnsaudileague",
  averageRating: 8.2,
  leagueGoals: 32,
  leagueAssists: 5,
  leagueMotm: 11,
  seasonMVPs: 12,
  leagueTitles: 1,
});
// Relleno natural por puesto (para que el 11 tenga alternativas reales).
const fillers = [
  player({ name: "Portero 2", positions: ["GK"], averageRating: 7.1, leagueCleanSheets: 13 }),
  player({
    name: "LI 2",
    positions: ["LI"],
    leagueId: "seriea",
    averageRating: 7.15,
    leagueAssists: 6,
  }),
  player({
    name: "DFC 3",
    positions: ["DFC"],
    leagueId: "bundesliga",
    averageRating: 7.2,
    leagueCleanSheets: 13,
  }),
  player({
    name: "DFC 4",
    positions: ["DFC"],
    leagueId: "seriea",
    averageRating: 7.15,
    leagueCleanSheets: 12,
  }),
  player({
    name: "LD 2",
    positions: ["LD"],
    leagueId: "bundesliga",
    averageRating: 7.15,
    leagueAssists: 7,
  }),
  player({
    name: "MC 3",
    positions: ["MC"],
    leagueId: "seriea",
    averageRating: 7.25,
    leagueGoals: 4,
    leagueAssists: 7,
  }),
  player({
    name: "MCD 2",
    positions: ["MCD"],
    leagueId: "bundesliga",
    averageRating: 7.2,
    leagueGoals: 2,
    leagueAssists: 5,
  }),
  player({
    name: "MCO 2",
    positions: ["MCO"],
    leagueId: "seriea",
    averageRating: 7.35,
    leagueGoals: 10,
    leagueAssists: 12,
  }),
  player({
    name: "EI 2",
    positions: ["EI"],
    leagueId: "bundesliga",
    averageRating: 7.4,
    leagueGoals: 15,
    leagueAssists: 11,
  }),
  player({
    name: "DC 3",
    positions: ["DC"],
    leagueId: "seriea",
    averageRating: 7.45,
    leagueGoals: 24,
    leagueAssists: 5,
  }),
  player({
    name: "ED 2",
    positions: ["ED"],
    leagueId: "bundesliga",
    averageRating: 7.4,
    leagueGoals: 14,
    leagueAssists: 12,
  }),
];

const pool = [
  gk,
  lbTop5,
  leoOrtiz,
  cb1,
  cb2,
  doukoure,
  neves,
  rbTop5,
  chukwueze,
  cm1,
  cm2,
  cam,
  lwTop5,
  extremoBrasil,
  saka,
  st1,
  st2,
  toney,
  ...fillers,
];

// --- Liga menor con nota alta NO gana a la estrella top-5 ---
assert.ok(
  score(extremoBrasil) < score(lwTop5),
  "extremo de Brasil con 8,60 no supera al extremo top-5",
);
assert.ok(score(toney) < score(st2), "32 goles en Arabia no superan al delantero top-5");
assert.ok(score(leoOrtiz) < score(lbTop5), "lateral de Brasil con 8,10 no supera al lateral top-5");
assert.ok(score(neves) < score(cm1), "mediocentro de Arabia no supera al pivote top-5");

// --- Balón de Oro y 11 coherentes (caso Saka) ---
const ranking = rankAwardSeason(pool, 30);
const rankOf = (p) => ranking.findIndex(({ player: entry }) => entry.id === p.id) + 1;
assert.ok(
  rankOf(saka) >= 1 && rankOf(saka) <= 5,
  `Saka-like debe ser top-5 del Balón de Oro (es ${rankOf(saka)})`,
);
assert.ok(
  rankOf(extremoBrasil) > 5,
  "el extremo de liga menor no entra en el top-5 del Balón de Oro",
);
assert.ok(rankOf(toney) > 5, "el delantero de Arabia no entra en el top-5 del Balón de Oro");

const xi = buildGlobalSeasonXI(pool);
assert.equal(xi.length, 11, "el 11 global debe formarse");
const xiNames = xi.map((p) => p.name);
if (process.env.DEBUG_PREMIOS) {
  console.log(
    ranking
      .map(
        ({ player: p, breakdown }, i) =>
          `${i + 1}. ${p.name} [${p.leagueId}] ${breakdown.points.toFixed(1)}`,
      )
      .join("\n"),
  );
  console.log(
    "XI:",
    xi.map((p, i) => `${AWARD_XI_SLOTS[i]} ${p.name} ${score(p).toFixed(1)}`).join(" · "),
  );
}
const slotOf = (p) => AWARD_XI_SLOTS[xi.findIndex((entry) => entry.id === p.id)];
assert.equal(slotOf(saka), "RW", "Saka-like (top Balón de Oro) está en el 11 en su demarcación");
assert.equal(slotOf(rbTop5), "RB", "el lateral natural gana el puesto de lateral");
assert.ok(!xiNames.includes(chukwueze.name), "el extremo reconvertido no entra en el 11");
assert.ok(!xiNames.includes(neves.name), "el mediocentro de Arabia no es central del 11");
assert.ok(!xiNames.includes(leoOrtiz.name), "el lateral de Brasil no entra en el 11 global");
assert.ok(!xiNames.includes(toney.name), "el delantero de Arabia no es el 9 del 11");
assert.ok(!xiNames.includes(extremoBrasil.name), "el extremo de Brasil no entra en el 11 global");
assert.ok(
  !xiNames.includes(doukoure.name),
  "el central con 8,10 sin títulos/Champions no gana a los centrales top-5 campeones",
);
// Dos delanteros centro top y un hueco: el segundo se queda fuera solo por demarcación.
assert.equal(slotOf(st1), "ST");
assert.ok(
  !xiNames.includes(st2.name),
  "el segundo DC top se queda fuera por demarcación, no juega de extremo",
);
// Nadie juega fuera de su línea en el 11 resultante.
for (let i = 0; i < xi.length; i++) {
  assert.ok(
    slotFitPenalty(xi[i], AWARD_XI_SLOTS[i]) >= -18,
    `${xi[i].name} ocupa ${AWARD_XI_SLOTS[i]} con penalización ${slotFitPenalty(xi[i], AWARD_XI_SLOTS[i])}`,
  );
}

// --- Temporada loca desde liga menor SÍ puede entrar (cifras extraordinarias) ---
const loca = player({
  name: "Temporada loca Arabia",
  positions: ["DC"],
  rating: 86,
  currentOVR: 86,
  leagueId: "roshnsaudileague",
  averageRating: 8.9,
  leagueGoals: 52,
  leagueAssists: 14,
  leagueMotm: 18,
  seasonMVPs: 20,
  leagueTitles: 1,
});
assert.ok(
  score(loca) > score(toney) + 25,
  "la temporada loca puntúa muy por encima de la buena en Arabia",
);

// --- 11 por liga: existe y solo usa jugadores de esa liga ---
const premierPool = [
  ...pool,
  // Completar una Premier entera con naturales para cada puesto.
  player({ name: "GK Premier", positions: ["GK"], averageRating: 7.2, leagueCleanSheets: 14 }),
  player({ name: "LI Premier", positions: ["LI"], averageRating: 7.2, leagueAssists: 7 }),
  player({ name: "DFC Premier A", positions: ["DFC"], averageRating: 7.3, leagueCleanSheets: 14 }),
  player({ name: "DFC Premier B", positions: ["DFC"], averageRating: 7.25, leagueCleanSheets: 13 }),
  player({ name: "LD Premier", positions: ["LD"], averageRating: 7.2, leagueAssists: 8 }),
  player({
    name: "MCD Premier",
    positions: ["MCD"],
    averageRating: 7.3,
    leagueGoals: 3,
    leagueAssists: 6,
  }),
  player({
    name: "MC Premier",
    positions: ["MC"],
    averageRating: 7.35,
    leagueGoals: 6,
    leagueAssists: 9,
  }),
  player({
    name: "MCO Premier",
    positions: ["MCO"],
    averageRating: 7.45,
    leagueGoals: 12,
    leagueAssists: 14,
  }),
  player({
    name: "EI Premier",
    positions: ["EI"],
    averageRating: 7.5,
    leagueGoals: 17,
    leagueAssists: 12,
  }),
  player({
    name: "DC Premier",
    positions: ["DC"],
    averageRating: 7.55,
    leagueGoals: 27,
    leagueAssists: 6,
  }),
  player({
    name: "ED Premier",
    positions: ["ED"],
    averageRating: 7.45,
    leagueGoals: 15,
    leagueAssists: 13,
  }),
];
const leagueXI = buildLeagueSeasonXI("premier", premierPool);
assert.equal(leagueXI.length, 11, "el 11 de la temporada de la Premier debe formarse");
assert.ok(
  leagueXI.every((p) => p.leagueId === "premier"),
  "el 11 por liga solo usa jugadores de esa liga",
);
for (let i = 0; i < leagueXI.length; i++) {
  assert.ok(
    slotFitPenalty(leagueXI[i], AWARD_XI_SLOTS[i]) >= -18,
    `${leagueXI[i].name} ocupa ${AWARD_XI_SLOTS[i]} fuera de demarcación en el 11 de liga`,
  );
}
// Y el de una liga menor también se forma solo con los suyos.
const brazilPool = [
  leoOrtiz,
  extremoBrasil,
  ...["GK", "DFC", "DFC", "LD", "MCD", "MC", "MCO", "DC", "ED"].map((pos, i) =>
    player({
      name: `Brasil ${pos} ${i}`,
      positions: [pos],
      leagueId: "brasileirao",
      averageRating: 7.3,
      leagueGoals: pos === "DC" ? 20 : 4,
      leagueAssists: 6,
      leagueCleanSheets: 12,
    }),
  ),
  ...premierPool,
];
const brazilXI = buildLeagueSeasonXI("brasileirao", brazilPool);
assert.equal(brazilXI.length, 11, "el 11 de la temporada del Brasileirão debe formarse");
assert.ok(brazilXI.every((p) => p.leagueId === "brasileirao"));

console.log("premios-criterio: OK");
console.log(
  "Top-5 Balón de Oro sintético:",
  ranking
    .slice(0, 5)
    .map(({ player: p, breakdown }) => `${p.name} (${breakdown.points.toFixed(1)})`)
    .join(" · "),
);
console.log("11 global sintético:", xi.map((p, i) => `${AWARD_XI_SLOTS[i]} ${p.name}`).join(" · "));
