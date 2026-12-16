#!/usr/bin/env node
import assert from "node:assert/strict";
import fs from "node:fs";

const route = fs.readFileSync(new URL("../src/routes/scorers.tsx", import.meta.url), "utf8");
const store = fs.readFileSync(new URL("../src/store/playersStore.ts", import.meta.url), "utf8");
assert.match(
  route,
  /useState<LeagueId \| "all" \| "big5">\("big5"\)/,
  "El ranking global debe iniciar en las cinco grandes ligas",
);
assert.match(
  route,
  /competition !== "cup" &&\s*!\["libertadores", "sudamericana", "afc"\]\.includes\(competition\) &&\s*league !== "all"/,
  "El selector general debe poder filtrar las ligas en las vistas no-copa",
);
assert.match(
  route,
  /competition !== "cup" && \(/,
  "Debe mostrarse el selector de liga fuera de las vistas de copa",
);
assert.match(
  route,
  /<SelectItem value="all">Todas las ligas<\/SelectItem>/,
  "El usuario debe poder ver todas las ligas",
);
assert.match(
  route,
  /<SelectItem value="big5">5 grandes ligas<\/SelectItem>/,
  "El usuario debe poder volver al filtro de las cinco grandes",
);
assert.match(
  route,
  /selectTopScorers\(leagueArg, RANKING_MAX_PLAYERS, competition, cupCountryArg\)/,
);
assert.match(
  route,
  /selectTopAssisters\(leagueArg, RANKING_MAX_PLAYERS, competition, cupCountryArg\)/,
);
assert.match(
  store,
  /function rankingPlayerFilter\(p: Player, leagueFilter\?: LeagueId \| "big5"\)/,
);
assert.match(
  store,
  /if \(leagueFilter === "big5"\) return BIG5_LEAGUES\.includes\(team\.league as LeagueId\)/,
);

assert.match(route, /const RANKING_PAGE_SIZE = 25;/, "Cada página debe mostrar 25 puestos");
assert.match(
  route,
  /const RANKING_MAX_PLAYERS = 100;/,
  "El ranking debe poder cargar hasta 100 puestos",
);
assert.match(
  route,
  /players\.slice\(startIndex, startIndex \+ RANKING_PAGE_SIZE\)/,
  "La lista debe mostrar únicamente la página seleccionada",
);
assert.match(
  route,
  /ChevronLeft[\s\S]*ChevronRight/,
  "Debe haber flechas para navegar entre páginas",
);
assert.match(route, /absoluteIndex \+ 1/, "La numeración debe continuar entre páginas");
assert.match(
  route,
  /setRankingPage\(Math\.floor\(nextIndex \/ RANKING_PAGE_SIZE\)\)/,
  "La ficha debe cambiar de página al navegar entre puestos",
);
assert.match(
  route,
  /Puestos \$\{startIndex \+ 1\}–\$\{endIndex\} de \$\{totalPlayers\}/,
  "Debe mostrar el rango de puestos y el total de jugadores",
);
console.log("scorer-ranking-scope-test: OK — filtros, top 100 y paginación de 25 puestos");
