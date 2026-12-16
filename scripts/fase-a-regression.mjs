import assert from "node:assert/strict";

// --- P0-5: guardas anti-borrado de almacenamiento ---
class MemoryStorage {
  data = new Map();
  get length() {
    return this.data.size;
  }
  key(index) {
    return [...this.data.keys()][index] ?? null;
  }
  getItem(key) {
    return this.data.get(String(key)) ?? null;
  }
  setItem(key, value) {
    this.data.set(String(key), String(value));
  }
  removeItem(key) {
    this.data.delete(String(key));
  }
}
globalThis.window = { localStorage: new MemoryStorage() };
globalThis.localStorage = globalThis.window.localStorage;
const { cleanupOrphanedStorage, readValidSaveIds } = await import("../src/lib/safeStorage.ts");
const ls = globalThis.localStorage;

// Índice corrupto: no se borra ninguna carrera.
ls.setItem("fcsim:saves:v2", "{corrupto");
ls.setItem("fcsim:save:v2:carrera-1", "{}");
ls.setItem("fcsim:save:v2:carrera-2", "{}");
ls.setItem("fcsim:save:current", "carrera-1");
assert.equal(readValidSaveIds(), null);
cleanupOrphanedStorage();
assert.ok(ls.getItem("fcsim:save:v2:carrera-1"), "índice corrupto no borra la activa");
assert.ok(ls.getItem("fcsim:save:v2:carrera-2"), "índice corrupto no borra las demás");

// Índice vacío/ausente: tampoco.
ls.setItem("fcsim:saves:v2", "[]");
cleanupOrphanedStorage();
assert.ok(ls.getItem("fcsim:save:v2:carrera-2"), "índice vacío no borra carreras");
ls.removeItem("fcsim:saves:v2");
cleanupOrphanedStorage();
assert.ok(ls.getItem("fcsim:save:v2:carrera-2"), "sin índice no se borra nada");

// Índice válido: la huérfana va a cuarentena (no se pierde), la válida queda.
ls.setItem("fcsim:saves:v2", JSON.stringify([{ id: "carrera-1" }]));
ls.setItem("fcsim:market:v1:carrera-2", "{}");
cleanupOrphanedStorage();
assert.ok(ls.getItem("fcsim:save:v2:carrera-1"), "la carrera válida se conserva");
assert.equal(ls.getItem("fcsim:save:v2:carrera-2"), null, "la huérfana sale de su ranura");
const quarantineKeys = [...ls.data.keys()].filter((k) =>
  k.startsWith("fcsim:quarantine:fcsim:save:v2:carrera-2:"),
);
assert.equal(quarantineKeys.length, 1, "la huérfana queda en cuarentena recuperable");
assert.equal(ls.getItem("fcsim:market:v1:carrera-2"), null, "el mercado huérfano sí se limpia");

// --- P0-4: ledger segmentado por temporada ---
const { hasCommittedFixtureStats, addCommittedFixtureStats, normalizeStatsLedger } =
  await import("../src/lib/statsLedger.ts");
const save = { season: "2026/27", statsCommittedFixtureIds: [] };
addCommittedFixtureStats(save, "libertadores-r16-1-l1");
addCommittedFixtureStats(save, "libertadores-r16-1-l1");
assert.equal(save.statsCommittedFixtureIds.length, 1, "sin duplicados");
assert.ok(hasCommittedFixtureStats(save, "libertadores-r16-1-l1"));
const nextSeason = {
  season: "2027/28",
  statsCommittedFixtureIds: [...save.statsCommittedFixtureIds],
};
assert.equal(
  hasCommittedFixtureStats(nextSeason, "libertadores-r16-1-l1"),
  false,
  "el mismo ID continental en otra temporada no está contabilizado",
);
// Migración legacy: solo sobreviven los ya jugados esta temporada.
assert.deepEqual(
  normalizeStatsLedger(
    [
      "libertadores-final",
      "laliga-r1-a-b",
      "2025/26::libertadores-final",
      "2026/27::cup-1",
      42,
      "",
    ],
    "2026/27",
    new Set(["laliga-r1-a-b"]),
  ).sort(),
  ["2026/27::cup-1", "2026/27::laliga-r1-a-b"],
);

// --- P1-7: final de Sudamericana tras las semifinales ---
const { southAmericanDates } = await import("../src/lib/southAmerica.ts");
for (let year = 2026; year <= 2035; year += 1) {
  for (const comp of ["libertadores", "sudamericana"]) {
    const dates = southAmericanDates(year, comp);
    const sf2 = Date.parse(`${dates.sf[1]}T12:00:00Z`);
    const final = Date.parse(`${dates.final}T12:00:00Z`);
    assert.ok(final - sf2 >= 7 * 24 * 3600 * 1000, `${comp} ${year}: final ≥7 días tras semis`);
    assert.equal(new Date(final).getUTCDay(), 6, `${comp} ${year}: final en sábado`);
  }
}

// --- P1-7: premios continentales IA en liquidación ---
const { calculateSeasonEconomyForClub, CONTINENTAL_PRIZES } =
  await import("../src/lib/season/seasonEconomyCore.ts");
const base = {
  clubId: "flamengo",
  currentBudget: 10_000_000,
  initialBudget: 20_000_000,
  wageBudget: 5_000_000,
  wageBill: 4_000_000,
  spent: 0,
  earned: 0,
  previousLeagueId: "brasileirao",
  nextLeagueId: "brasileirao",
  finalPosition: 1,
  leagueSize: 20,
};
const aiChampion = calculateSeasonEconomyForClub({
  ...base,
  mode: "ai",
  continentalCompetition: "libertadores",
  continentalWins: 10,
  continentalChampion: "libertadores",
});
assert.equal(
  aiChampion.breakdown.continentalParticipationRevenue,
  CONTINENTAL_PRIZES.libertadores.participation,
);
assert.equal(aiChampion.breakdown.continentalWinRevenue, 10 * CONTINENTAL_PRIZES.libertadores.win);
assert.equal(
  aiChampion.breakdown.continentalChampionPrize,
  CONTINENTAL_PRIZES.libertadores.champion,
);
const userChampion = calculateSeasonEconomyForClub({
  ...base,
  mode: "user",
  continentalCompetition: "libertadores",
  continentalWins: 10,
  continentalChampion: "libertadores",
  continentalPrizeAlreadyPaid: true,
});
assert.equal(
  userChampion.breakdown.continentalParticipationRevenue,
  0,
  "usuario no cobra dos veces",
);
assert.equal(userChampion.breakdown.continentalChampionPrize, 0);

console.log(
  "fase-a-regression: OK — guardas de borrado, ledger por temporada, final SUD, premios IA (Bota de Oro: vitest awards.leagueStats)",
);
