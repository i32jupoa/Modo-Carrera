import { describe, expect, it } from "vitest";
import playersData from "./playersData";
import {
  CATALOG_INDEX,
  CATALOG_PLAYER_COUNT,
  baseClubIdForPlayer,
  isCatalogLoaded,
} from "./catalog";
import {
  LEAGUES,
  findTeamStrict,
  getAllTeams,
  recomputeDynamicTeamsFromCatalog,
  recomputeLeaguesFromCatalog,
} from "./teams";

/**
 * Fase I-B: el índice ligero (catalogIndex.json) sustituye al import
 * estático de los 28 MB para ligas, equipos dinámicos y club base. Este
 * test garantiza que no deriva del dataset: si cambian los
 * players.part*.json hay que regenerarlo con `npm run build:catalog-index`.
 * El setup de vitest precarga el detalle completo.
 */
describe("índice ligero del catálogo (fase I-B)", () => {
  it("el detalle está cargado y coincide con el tamaño del índice", () => {
    expect(isCatalogLoaded()).toBe(true);
    expect(playersData.length).toBe(CATALOG_PLAYER_COUNT);
    expect(playersData.length).toBeGreaterThan(20_000);
  });

  it("LEAGUES del índice equivale a recalcular desde el dataset", () => {
    expect(LEAGUES).toEqual(recomputeLeaguesFromCatalog(playersData as any[]));
    expect(Object.keys(LEAGUES).length).toBe(47);
  });

  it("los equipos dinámicos del índice equivalen a regenerarlos", () => {
    const regenerated = recomputeDynamicTeamsFromCatalog(playersData as any[]);
    const indexed = CATALOG_INDEX.dynamicTeams as any[];
    expect(indexed.length).toBe(regenerated.length);
    expect(indexed.map((t) => t.id)).toEqual(regenerated.map((t) => t.id));
    for (let i = 0; i < regenerated.length; i += 1) {
      expect(indexed[i].name).toBe(regenerated[i].name);
      expect(indexed[i].league).toBe(regenerated[i].league);
      expect(indexed[i].att).toBe(regenerated[i].att);
      expect(indexed[i].mid).toBe(regenerated[i].mid);
      expect(indexed[i].def).toBe(regenerated[i].def);
      expect(indexed[i].stars).toEqual(regenerated[i].stars);
    }
    // getAllTeams sirve estáticos + dinámicos del índice sin cargar detalle.
    expect(getAllTeams({ teamLeagueOverrides: {} }).length).toBeGreaterThan(indexed.length);
  });

  it("el club precalculado equivale a findTeamStrict jugador a jugador", () => {
    let resolved = 0;
    for (const raw of playersData as any[]) {
      const expected = raw.Team ? (findTeamStrict(raw.Team, raw.League)?.id ?? null) : null;
      expect(baseClubIdForPlayer(raw.ID)).toBe(expected);
      if (expected) resolved += 1;
    }
    expect(resolved).toBeGreaterThan(24_000);
  });
});
