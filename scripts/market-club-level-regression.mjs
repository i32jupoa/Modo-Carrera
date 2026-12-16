import assert from "node:assert/strict";
import fs from "node:fs";

const teams = fs.readFileSync("src/data/teams.ts", "utf8");
const players = [0, 1, 2, 3, 4].flatMap((i) =>
  JSON.parse(fs.readFileSync(`src/data/players.part${i}.json`, "utf8")),
);
const market = fs.readFileSync("src/data/players.ts", "utf8");

const malagaBlock = teams.match(/id: "malaga",[\s\S]*?color: "#[0-9A-Fa-f]{6}"/);
assert.ok(malagaBlock, "Málaga CF debe seguir registrado en el juego");
assert.match(malagaBlock[0], /name: "Málaga CF"/);
assert.match(malagaBlock[0], /league: "laliga"/, "Málaga debe estar en Primera División");
assert.ok(
  players.some(
    (p) => p.Name === "Chupe" && p.Team === "Málaga CF" && p.League === "LALIGA EA SPORTS",
  ),
  "Chupe y su club deben conservar la liga de Primera en los datos de jugadores",
);
assert.ok(
  players.filter((p) => p.Team === "Málaga CF" && p.League === "LALIGA EA SPORTS").length >= 20,
  "La plantilla del Málaga no debe desaparecer del catálogo",
);
assert.match(
  market,
  /function clubMarketAccessibilityMultiplier/,
  "La valoración debe descontar el poder adquisitivo de clubes modestos",
);
assert.match(
  market,
  /function modestClubMarketMultiplier/,
  "La valoración debe ajustar los precios a la capacidad económica de clubes modestos",
);
assert.match(
  market,
  /const teamMult = teamValueMultiplier\(teamAvgRating, teamId\)/,
  "El valor debe usar el club concreto, no solo la media genérica de plantilla",
);
console.log(
  "OK: Málaga permanece en el juego, en Primera, con sus jugadores; el mercado aplica el nivel del club y la liga.",
);
