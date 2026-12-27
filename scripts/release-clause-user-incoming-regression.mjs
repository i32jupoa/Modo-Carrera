import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const base = new URL("../src/lib/transfers/", import.meta.url);
const market = await readFile(new URL("MarketSimulation.ts", base), "utf8");
const engine = await readFile(new URL("ReleaseClauseEngine.ts", base), "utf8");
const constants = await readFile(new URL("constants.ts", base), "utf8");

// Clausulazos solo en verano (2026-12-27): la ronda contra el usuario ni
// siquiera se abre fuera del verano; dentro, es independiente del gate IA-IA.
assert.match(
  market,
  /function resolveAiReleaseClauseAgainstUser\([\s\S]*?!canPayReleaseClauseOn\(date\)/,
);
assert.match(market, /allowFirstDay:\s*true/);
assert.match(market, /const buyers = allClubIds\(\)\.filter/);
assert.doesNotMatch(engine, /if \(samePositionCount > 4\) return 0/);
assert.match(engine, /Math\.max\(calculatedChance, roleFloor\)/);
assert.match(engine, /userTargetTrackingVersion: 3/);
assert.match(engine, /state\?\.userTargetTrackingVersion \?\? 0\) >= 3/);
assert.match(market, /hasUserReleaseClauseTargetBeenTried\(date, player\.id, buyerClubId\)/);
assert.match(market, /markUserReleaseClauseTargetTried\(date, target\.id, buyerClubId\)/);
assert.doesNotMatch(market, /attemptedToday\.has\(player\.id\)/);
assert.match(engine, /export function releaseClausePriceAttractivenessMultiplier/);
assert.match(engine, /export function isReleaseClauseBargain/);
assert.match(engine, /!isReleaseClauseBargain\(player\)/);

for (const [field, expected] of [
  ["userIncomingDailyOpportunityChance: { summer: 0.4, winter: 0 }", true],
  ["userIncomingBuyerAttemptsPerOpportunity: { summer: 8, winter: 0 }", true],
  ["userIncomingPlayerAttemptsPerBuyer: { summer: 4, winter: 0 }", true],
  [
    "happyPlayerMinimumAttemptChance: {\n    star: 0.02,\n    starter: 0.03,\n    rotation: 0.04,\n    secondary: 0.045,\n    prospect: 0.015,\n  }",
    true,
  ],
]) {
  assert.equal(constants.includes(field), expected, `Missing market-balance setting: ${field}`);
}

console.log(
  "OK: user-clause round is reachable from day 1, searches the full buyer pool, does not discard deep-position squads, keeps a non-zero per-player chance, removes the global per-day player bottleneck, boosts bargain clauses, and migrates legacy target locks.",
);
