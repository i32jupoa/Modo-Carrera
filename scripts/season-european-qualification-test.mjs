import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import {
  appendEuropeanCoefficientSeason,
  calculateEuropeanAssociationCoefficient,
  calculateEuropeanQualification,
  europeanAccessSlotsForRank,
  europeanPerformanceSpotAssociations,
  EUROPEAN_ACCESS_LIST,
  EUROPEAN_POOL_TARGETS,
  rankEuropeanAssociations,
} from "../src/lib/season/europeanQualificationCore.ts";

const associationIds = [
  "eng",
  "esp",
  "ita",
  "ger",
  "fra",
  "por",
  "ned",
  "tur",
  "bel",
  "pol",
  "sui",
  "den",
  "swe",
  "nor",
  "aut",
  "sco",
  "rou",
  "gre",
  "cze",
  "ukr",
  "cro",
  "cyp",
  "hun",
  "irl",
];
const primaryLeagueIds = {
  eng: "premier",
  esp: "laliga",
  ita: "seriea",
  ger: "bundesliga",
  fra: "ligue1",
};
const associations = associationIds.map((id, index) => ({
  id,
  name: id.toUpperCase(),
  topLeagueId: primaryLeagueIds[id] ?? `league-${id}`,
}));
const clubs = [];
const standings = {};
for (let associationIndex = 0; associationIndex < associations.length; associationIndex += 1) {
  const association = associations[associationIndex];
  const leagueClubs = [];
  for (let clubIndex = 0; clubIndex < 20; clubIndex += 1) {
    const club = {
      id: `${association.id}-club-${String(clubIndex + 1).padStart(2, "0")}`,
      name: `${association.name} Club ${clubIndex + 1}`,
      leagueId: association.topLeagueId,
      associationId: association.id,
      strength: 270 - associationIndex * 5 - clubIndex * 2,
    };
    clubs.push(club);
    leagueClubs.push(club);
  }
  standings[association.topLeagueId] = leagueClubs.map((club, index) => ({
    teamId: club.id,
    points: (20 - index) * 3,
    gd: (20 - index) * 2,
    gf: (20 - index) * 3,
    won: 20 - index,
    played: 38,
  }));
}
const cupWinnersByAssociation = Object.fromEntries(
  associations.map((association) => [association.id, `${association.id}-club-10`]),
);
const input = {
  seasonStartYear: 2028,
  associations,
  clubs,
  standings,
  cupWinnersByAssociation,
  champions: { ucl: "eng-club-01", uel: "esp-club-01", uecl: "ita-club-19" },
  coefficientHistory: [],
  results: {
    ucl: [
      { homeId: "eng-club-01", awayId: "esp-club-01", homeGoals: 2, awayGoals: 0 },
      { homeId: "ita-club-01", awayId: "ger-club-01", homeGoals: 1, awayGoals: 1 },
    ],
    uel: [{ homeId: "por-club-01", awayId: "ned-club-01", homeGoals: 0, awayGoals: 1 }],
    uecl: [{ homeId: "tur-club-01", awayId: "bel-club-01", homeGoals: 3, awayGoals: 2 }],
  },
  participants: {
    ucl: ["eng-club-01", "esp-club-01", "ita-club-01", "ger-club-01"],
    uel: ["por-club-01", "ned-club-01"],
    uecl: ["tur-club-01", "bel-club-01"],
  },
};

const storedQualificationSource = await readFile(
  new URL("../src/lib/season/europeanQualification.ts", import.meta.url),
  "utf8",
);
const storeSource = await readFile(new URL("../src/lib/store.ts", import.meta.url), "utf8");
assert.match(
  storedQualificationSource,
  /repairStoredCupPriority/,
  "los guardados antiguos deben reparar las plazas del campeón de copa",
);
assert.match(
  storedQualificationSource,
  /getSeasonArchive\(save\.saveId, previousSeason\)/,
  "la migración debe recuperar al campeón de copa del archivo de la temporada previa",
);
assert.match(
  storedQualificationSource,
  /const seen = new Set<string>\(\)/,
  "el snapshot reparado debe impedir que un club juegue dos competiciones europeas",
);
assert.match(
  storeSource,
  /new Set\(currentParticipants\)\.size === currentParticipants\.length/,
  "las listas antiguas con duplicados deben volver a inicializarse antes de jugarse partidos",
);
assert.match(
  storeSource,
  /if \(activeId\) \(parsed as any\)\.saveId = activeId/,
  "la carrera cargada debe identificar su historial de temporadas para migraciones",
);

const qualification = calculateEuropeanQualification(input);
const again = calculateEuropeanQualification(input);
assert.deepEqual(qualification, again, "La clasificación debe ser determinista");
for (const competition of ["ucl", "uel", "uecl"]) {
  assert.equal(
    qualification[competition].length,
    36,
    `${competition}: debe haber 36 participantes`,
  );
  assert.equal(
    new Set(qualification[competition]).size,
    36,
    `${competition}: no puede haber duplicados internos`,
  );
}
const combined = [...qualification.ucl, ...qualification.uel, ...qualification.uecl];
assert.equal(combined.length, 108);
assert.equal(
  new Set(combined).size,
  108,
  "No puede haber equipos en dos competiciones en la misma temporada",
);
// Ronda final tipo UEFA: pools 29+14 / 13+32 / 0+40, perdedores caen.
assert.equal(qualification.qualifying.length, 43, "7+16+20 eliminatorias clasificatorias");
assert.equal(qualification.qualifying.filter((t) => t.competition === "ucl").length, 7);
assert.equal(qualification.qualifying.filter((t) => t.competition === "uel").length, 16);
assert.equal(qualification.qualifying.filter((t) => t.competition === "uecl").length, 20);
for (const [competition, target] of Object.entries(EUROPEAN_POOL_TARGETS)) {
  assert.equal(
    qualification.entrants.filter((e) => e.competition === competition && e.entry === "direct")
      .length,
    target.direct,
    `${competition}: directos reales`,
  );
  assert.equal(
    qualification.entrants.filter((e) => e.competition === competition && e.entry === "qualifying")
      .length,
    target.qualifying,
    `${competition}: entrantes en previa reales`,
  );
}
assert.equal(
  qualification.entrants.filter((e) => e.competition === "uecl" && e.entry === "direct").length,
  0,
  "Conference League: nadie entra directo a fase liga",
);
for (const tie of qualification.qualifying.filter((t) => t.competition === "ucl")) {
  const loser = tie.winnerId === tie.homeId ? tie.awayId : tie.homeId;
  assert.ok(qualification.ucl.includes(tie.winnerId), "Ganador playoff UCL a fase liga");
  assert.ok(qualification.uel.includes(loser), "Perdedor playoff UCL cae a Europa League");
}
for (const tie of qualification.qualifying.filter((t) => t.competition === "uel")) {
  const loser = tie.winnerId === tie.homeId ? tie.awayId : tie.homeId;
  assert.ok(qualification.uecl.includes(loser), "Perdedor playoff UEL cae a Conference");
}
assert.equal(qualification.entrants.length, 128, "128 entrantes según lista de acceso");
assert.equal(
  qualification.ucl.includes("eng-club-01"),
  true,
  "Debe entrar el campeón de Champions",
);
assert.equal(
  qualification.ucl.includes("esp-club-01"),
  true,
  "Debe entrar el campeón de Europa League",
);
assert.equal(
  qualification.uel.includes("ita-club-19"),
  true,
  "El campeón de Conference debe entrar en Europa League",
);
assert.equal(
  qualification.uel.includes("eng-club-10"),
  true,
  "El campeón de copa de una gran liga debe entrar en Europa League aunque su puesto liguero fuera de Conference",
);
assert.equal(
  qualification.uecl.includes("eng-club-10"),
  false,
  "Un campeón de copa elegible para Europa League no debe quedarse en Conference",
);
const cupWinnerAlreadyInChampions = calculateEuropeanQualification({
  ...input,
  cupWinnersByAssociation: { ...input.cupWinnersByAssociation, eng: "eng-club-01" },
});
assert.equal(
  cupWinnerAlreadyInChampions.ucl.includes("eng-club-01"),
  true,
  "La clasificación a Champions tiene prioridad sobre la plaza de copa",
);
assert.equal(
  cupWinnerAlreadyInChampions.uel.includes("eng-club-01"),
  false,
  "El mismo equipo no puede jugar dos competiciones europeas",
);
assert.equal(
  cupWinnerAlreadyInChampions.uecl.includes("eng-club-01"),
  false,
  "Un clasificado a Champions tampoco puede aparecer en Conference",
);

const coefficient = calculateEuropeanAssociationCoefficient(input);
assert.equal(coefficient.completedMatches, 4);
assert.ok(
  coefficient.pointsByAssociation.eng > coefficient.pointsByAssociation.ger,
  "Las victorias deben sumar más puntos que las derrotas",
);
assert.ok(
  coefficient.pointsByAssociation.ita > 0,
  "Los empates deben sumar un punto por club participante",
);

const history = appendEuropeanCoefficientSeason([], {
  seasonStartYear: 2028,
  pointsByAssociation: coefficient.pointsByAssociation,
});
assert.equal(history.length, 1);
assert.deepEqual(
  appendEuropeanCoefficientSeason(history, {
    seasonStartYear: 2028,
    pointsByAssociation: { ...coefficient.pointsByAssociation, eng: 999 },
  }),
  history,
  "Una temporada de coeficientes ya registrada no debe duplicarse ni mutarse al reintentar",
);
const ranked = rankEuropeanAssociations({ ...input, coefficientHistory: history });
assert.equal(ranked.ranking.length, associations.length);
assert.equal(new Set(ranked.ranking).size, associations.length);

const fiveYearHistory = Array.from({ length: 7 }, (_, index) => ({
  seasonStartYear: 2020 + index,
  pointsByAssociation: Object.fromEntries(associationIds.map((id) => [id, index + 1])),
}));
const compacted = appendEuropeanCoefficientSeason(fiveYearHistory, {
  seasonStartYear: 2027,
  pointsByAssociation: Object.fromEntries(associationIds.map((id) => [id, 12])),
});
assert.equal(compacted.length, 5, "El historial debe conservar solo cinco temporadas");
assert.deepEqual(
  compacted.map((item) => item.seasonStartYear),
  [2023, 2024, 2025, 2026, 2027],
);

// ---------------------------------------------------------------------------
// Acceso real por asociación/posición (ranking 2026/27, España 3ª)
// ---------------------------------------------------------------------------
const realOrder = [
  "eng",
  "ita",
  "esp",
  "ger",
  "fra",
  "ned",
  "por",
  "bel",
  "cze",
  "tur",
  "nor",
  "gre",
  "aut",
  "sco",
  "pol",
  "den",
  "sui",
  "cyp",
  "swe",
  "cro",
  "ukr",
  "hun",
  "rou",
  "irl",
];
function makeRealInput({
  cup = {},
  eps = [],
  champions = {},
  playoff = {},
  projected = true,
} = {}) {
  const associations = realOrder.map((id) => ({
    id,
    name: id.toUpperCase(),
    topLeagueId: `league-${id}`,
  }));
  const clubs = [];
  const standings = {};
  realOrder.forEach((id, associationIndex) => {
    const leagueClubs = [];
    for (let i = 1; i <= 20; i += 1) {
      const club = {
        id: `${id}-club-${String(i).padStart(2, "0")}`,
        name: `${id} ${i}`,
        leagueId: `league-${id}`,
        associationId: id,
        strength: 280 - associationIndex * 4 - i,
      };
      clubs.push(club);
      leagueClubs.push(club);
    }
    standings[`league-${id}`] = leagueClubs.map((club, index) => ({
      teamId: club.id,
      position: index + 1,
      points: (20 - index) * 3,
      gd: 20 - index,
      gf: 20 - index,
      won: 20 - index,
      played: 38,
    }));
  });
  return {
    seasonStartYear: 2028,
    associations,
    clubs,
    standings,
    cupWinnersByAssociation: Object.fromEntries(
      realOrder.map((id) => [id, cup[id] ?? `${id}-club-10`]),
    ),
    europeanPlayoffWinnersByAssociation: playoff,
    champions,
    projected,
    epsAssociationIds: eps,
    coefficientHistory: [
      {
        seasonStartYear: 2027,
        pointsByAssociation: Object.fromEntries(realOrder.map((id, index) => [id, 100 - index])),
      },
    ],
  };
}
const entrantOf = (q, teamId) => q.entrants.find((e) => e.teamId === teamId);
const slotOf = (q, teamId) => {
  const entrant = entrantOf(q, teamId);
  return entrant ? `${entrant.competition}-${entrant.entry}` : null;
};
const esp = (n) => `esp-club-${String(n).padStart(2, "0")}`;

// España sin EPS, copa fuera de zona (10º): 1º-4º Champions directa,
// 5º y copa Europa directa, 6º previa Conference, 7º fuera. Sin previa
// española de Champions ni de Europa.
{
  const q = calculateEuropeanQualification(makeRealInput());
  assert.deepEqual(q.associationRanking.slice(0, 5), ["eng", "ita", "esp", "ger", "fra"]);
  for (const n of [1, 2, 3, 4]) assert.equal(slotOf(q, esp(n)), "ucl-direct", `España ${n}º`);
  assert.equal(slotOf(q, esp(5)), "uel-direct");
  assert.equal(slotOf(q, esp(6)), "uecl-qualifying");
  assert.equal(slotOf(q, esp(10)), "uel-direct", "campeón de Copa a Europa directa");
  assert.equal(slotOf(q, esp(7)), null, "7º fuera si la copa la gana un equipo de fuera");
  assert.equal(
    q.entrants.filter(
      (e) => e.associationId === "esp" && e.entry === "qualifying" && e.competition !== "uecl",
    ).length,
    0,
    "ningún español en previa de Champions/Europa",
  );
}
// España con EPS, copa fuera: 1º-5º Champions directa, 6º y copa Europa
// directa, 7º previa Conference, 8º fuera.
{
  const q = calculateEuropeanQualification(makeRealInput({ eps: ["eng", "esp"] }));
  for (const n of [1, 2, 3, 4, 5])
    assert.equal(slotOf(q, esp(n)), "ucl-direct", `EPS España ${n}º`);
  assert.equal(entrantOf(q, esp(5)).source, "eps");
  assert.equal(slotOf(q, esp(6)), "uel-direct");
  assert.equal(slotOf(q, esp(7)), "uecl-qualifying");
  assert.equal(slotOf(q, esp(10)), "uel-direct");
  assert.equal(slotOf(q, esp(8)), null);
  assert.equal(q.entrants.filter((e) => e.associationId === "esp").length, 8, "cupo EPS +1");
}
// Cascadas de copa sin EPS: copa en Champions / 5º / 7º.
for (const [cupPosition, expected] of [
  [2, { 5: "uel-direct", 6: "uel-direct", 7: "uecl-qualifying", 8: null }],
  [5, { 5: "uel-direct", 6: "uel-direct", 7: "uecl-qualifying", 8: null }],
  [6, { 5: "uel-direct", 6: "uel-direct", 7: "uecl-qualifying", 8: null }],
  [7, { 5: "uel-direct", 6: "uecl-qualifying", 7: "uel-direct", 8: null }],
]) {
  const q = calculateEuropeanQualification(makeRealInput({ cup: { esp: esp(cupPosition) } }));
  for (const [position, slot] of Object.entries(expected)) {
    assert.equal(slotOf(q, esp(Number(position))), slot, `copa ${cupPosition}º, liga ${position}º`);
  }
  assert.equal(slotOf(q, esp(4)), "ucl-direct", "el 4º nunca va a previa");
}
// Cascadas de copa con EPS: copa top-7 corre Europa a 6º+7º y Conference
// al 8º; copa fuera deja Conference en el 7º.
for (const [cupPosition, expected] of [
  [2, { 6: "uel-direct", 7: "uel-direct", 8: "uecl-qualifying", 9: null }],
  [7, { 6: "uel-direct", 7: "uel-direct", 8: "uecl-qualifying", 9: null }],
  [10, { 6: "uel-direct", 7: "uecl-qualifying", 8: null, 10: "uel-direct" }],
]) {
  const q = calculateEuropeanQualification(
    makeRealInput({ cup: { esp: esp(cupPosition) }, eps: ["esp", "ita"] }),
  );
  assert.equal(slotOf(q, esp(5)), "ucl-direct");
  for (const [position, slot] of Object.entries(expected)) {
    assert.equal(
      slotOf(q, esp(Number(position))),
      slot,
      `EPS copa ${cupPosition}º, liga ${position}º`,
    );
  }
}
// EPS independiente del ranking: Inglaterra 1ª e Italia 2ª sin EPS no
// tienen 5º en Champions; con EPS sí, y el cupo crece en 1.
{
  const without = calculateEuropeanQualification(makeRealInput());
  assert.equal(slotOf(without, "eng-club-05"), "uel-direct");
  assert.equal(slotOf(without, "ita-club-05"), "uel-direct");
  assert.equal(without.entrants.filter((e) => e.associationId === "eng").length, 7);
  const withEps = calculateEuropeanQualification(makeRealInput({ eps: ["eng", "ita"] }));
  assert.equal(slotOf(withEps, "eng-club-05"), "ucl-direct");
  assert.equal(slotOf(withEps, "ita-club-05"), "ucl-direct");
  assert.equal(withEps.entrants.filter((e) => e.associationId === "eng").length, 8);
  assert.equal(slotOf(withEps, "eng-club-06"), "uel-direct");
  assert.equal(slotOf(withEps, "eng-club-07"), "uecl-qualifying");
}
// Francia 4º, Países Bajos 3º y Portugal 2º a previa de Champions.
{
  const q = calculateEuropeanQualification(makeRealInput());
  assert.equal(slotOf(q, "fra-club-03"), "ucl-direct");
  assert.equal(slotOf(q, "fra-club-04"), "ucl-qualifying");
  assert.equal(slotOf(q, "fra-club-05"), "uel-direct");
  assert.equal(slotOf(q, "fra-club-06"), "uecl-qualifying");
  assert.equal(slotOf(q, "ned-club-02"), "ucl-direct");
  assert.equal(slotOf(q, "ned-club-03"), "ucl-qualifying");
  assert.equal(slotOf(q, "ned-club-04"), "uel-qualifying");
  assert.equal(slotOf(q, "ned-club-05"), "uecl-qualifying");
  assert.equal(slotOf(q, "por-club-01"), "ucl-direct");
  assert.equal(slotOf(q, "por-club-02"), "ucl-qualifying");
  assert.equal(slotOf(q, "por-club-03"), "uel-qualifying");
  assert.equal(slotOf(q, "por-club-04"), "uecl-qualifying");
  // Bélgica/Turquía campeón directo y subcampeón previa; Noruega campeón
  // previa y subcampeón paracaídas a Europa; Dinamarca campeón previa;
  // Suecia campeón paracaídas a Europa; Irlanda campeón a Conference.
  assert.equal(slotOf(q, "bel-club-01"), "ucl-direct");
  assert.equal(slotOf(q, "bel-club-02"), "ucl-qualifying");
  assert.equal(slotOf(q, "tur-club-01"), "ucl-direct");
  assert.equal(slotOf(q, "tur-club-02"), "ucl-qualifying");
  assert.equal(slotOf(q, "nor-club-01"), "ucl-qualifying");
  assert.equal(slotOf(q, "nor-club-02"), "uel-qualifying");
  assert.equal(slotOf(q, "den-club-01"), "ucl-qualifying");
  assert.equal(slotOf(q, "swe-club-01"), "uel-qualifying");
  assert.equal(slotOf(q, "irl-club-01"), "uecl-qualifying");
  assert.equal(slotOf(q, "irl-club-10"), "uel-qualifying", "copa irlandesa a previa Europa");
  // Copa de asociaciones 8-12 a previa Europa, nunca directa.
  assert.equal(slotOf(q, "bel-club-10"), "uel-qualifying");
  assert.equal(slotOf(q, "tur-club-10"), "uel-qualifying");
  assert.equal(slotOf(q, "ned-club-10"), "uel-direct", "copa neerlandesa directa (asoc. 6)");
  assert.equal(slotOf(q, "por-club-10"), "uel-direct", "copa portuguesa directa (asoc. 7)");
}
// Playoff europeo neerlandés: el ganador se queda la plaza Conference.
{
  const q = calculateEuropeanQualification(makeRealInput({ playoff: { ned: "ned-club-08" } }));
  assert.equal(slotOf(q, "ned-club-08"), "uecl-qualifying");
  assert.equal(slotOf(q, "ned-club-05"), null);
}
// Campeones continentales sin desplazar directos a la previa.
{
  const q = calculateEuropeanQualification(
    makeRealInput({
      eps: ["eng", "ita"],
      projected: false,
      champions: { ucl: esp(9), uel: "ger-club-09", uecl: "fra-club-09" },
    }),
  );
  assert.equal(slotOf(q, esp(9)), "ucl-direct");
  assert.equal(entrantOf(q, esp(9)).associationId, "esp");
  assert.equal(entrantOf(q, esp(9)).source, "titleholder");
  assert.equal(slotOf(q, esp(4)), "ucl-direct", "el 4º español no baja a previa por el campeón");
  assert.equal(slotOf(q, esp(5)), "uel-direct");
  assert.equal(slotOf(q, "ger-club-09"), "ucl-direct");
  assert.equal(slotOf(q, "fra-club-09"), "uel-direct");
  assert.equal(q.entrants.filter((e) => e.associationId === "esp").length, 8);
  for (const competition of ["ucl", "uel", "uecl"]) {
    assert.equal(q[competition].length, 36);
    assert.equal(new Set(q[competition]).size, 36);
  }
}
// Campeón ya clasificado directo: rebalanceo al mejor de la previa,
// pools intactos y ningún directo degradado.
{
  const q = calculateEuropeanQualification(
    makeRealInput({
      eps: ["eng", "esp"],
      projected: false,
      champions: { ucl: "eng-club-01", uel: "ita-club-01", uecl: esp(1) },
    }),
  );
  assert.equal(slotOf(q, "eng-club-04"), "ucl-direct");
  assert.equal(slotOf(q, esp(4)), "ucl-direct");
  assert.equal(
    q.entrants.filter((e) => e.competition === "ucl" && e.entry === "direct").length,
    29,
  );
  assert.equal(
    q.entrants.filter((e) => e.competition === "ucl" && e.entry === "qualifying").length,
    14,
  );
  assert.equal(
    q.entrants.filter((e) => e.competition === "uel" && e.entry === "direct").length,
    13,
  );
}
// Lista de acceso base: conteos por rango sin directos de Conference.
assert.deepEqual(EUROPEAN_ACCESS_LIST[2], [4, 0, 2, 0, 0, 1], "España (3ª) base");
assert.deepEqual(EUROPEAN_ACCESS_LIST[4], [3, 1, 2, 0, 0, 1], "Francia (5ª) base");
assert.deepEqual(EUROPEAN_ACCESS_LIST[5], [2, 1, 1, 1, 0, 1], "Países Bajos (6ª) base");
assert.deepEqual(EUROPEAN_ACCESS_LIST[6], [1, 1, 1, 1, 0, 1], "Portugal (7ª) base");
assert.ok(
  EUROPEAN_ACCESS_LIST.every((row) => row[4] === 0),
  "Conference sin directos",
);
assert.equal(europeanAccessSlotsForRank(3, true).length, 8, "EPS suma un club");
// EPS = 2 mejores coeficientes de la temporada anterior.
assert.deepEqual(
  europeanPerformanceSpotAssociations({ eng: 20, esp: 19, ita: 18 }, ["eng", "ita", "esp"]),
  ["eng", "esp"],
);
// Ranking sembrado: una temporada mala no hunde a España del top-4.
{
  const seedTotals = { eng: 115.196, ita: 97.231, esp: 94.453, ger: 86.331, fra: 73.093 };
  const seedHistory = [2022, 2023, 2024, 2025].map((seasonStartYear) => ({
    seasonStartYear,
    pointsByAssociation: Object.fromEntries(
      Object.entries(seedTotals).map(([id, total]) => [id, total / 5]),
    ),
  }));
  const badSeason = {
    seasonStartYear: 2026,
    pointsByAssociation: { eng: 20, ita: 20, esp: 6, ger: 20, fra: 20 },
  };
  const rankedBad = rankEuropeanAssociations({
    ...makeRealInput(),
    associations: makeRealInput().associations.slice(0, 5),
    coefficientHistory: [...seedHistory, badSeason],
  });
  assert.ok(
    rankedBad.ranking.indexOf("esp") < 4,
    `España sigue top-4 tras una temporada mala: ${rankedBad.ranking.join(",")}`,
  );
}

console.log(
  "OK: acceso europeo real (España sin previa, EPS, cascadas de copa), 108 plazas únicas, coeficientes y ranking quinquenal sembrado.",
);
