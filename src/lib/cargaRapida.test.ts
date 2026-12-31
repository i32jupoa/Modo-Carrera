import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { slimSaveFixtures } from "@/lib/saveSlim";
import { buildLatestTeamOfRoundsData } from "@/lib/teamOfRound";

/**
 * Carga rápida (2026-12-30): guardas de las causas raíz medidas.
 * - El menú (/) no dispara la carga del catálogo completo ni el mercado.
 * - Guardar dos veces no re-recorta resultados ya compactos (identidad).
 * - Equipo de la jornada sin partidos con nota no toca el catálogo.
 */
describe("carga rápida", () => {
  it("la raíz no carga catálogo ni mercado en el menú", () => {
    const root = readFileSync("src/routes/__root.tsx", "utf8");
    expect(root).toContain('usePlayersReady(currentPath !== "/")');
    expect(root).toContain('{currentPath !== "/" && <MarketClock />}');
    expect(root).toContain("!isHomePage && <MarketNotifier />");
    expect(root).toContain("!isHomePage && <TransferCeremonyHost />");
  });

  it("slimSaveFixtures reutiliza el recorte por identidad al guardar de nuevo", () => {
    const detailed = {
      homeGoals: 2,
      awayGoals: 1,
      xgHome: 1.5,
      xgAway: 0.8,
      events: [{ minute: 10, team: "home", type: "goal", scorerId: "1", scorerName: "A" }],
      cards: [],
      injuries: [],
      substitutions: [],
      homeLineup: [{ id: "1" }, { id: "2" }],
      awayLineup: [{ id: "3" }],
      ratings: [{ playerId: "1", rating: 8 }],
      stats: { home: {}, away: {}, timeline: [{ minute: 1 }] },
    };
    const save: any = {
      myTeamId: "mine",
      fixtures: {
        liga: [
          { id: "f1", homeId: "a", awayId: "b", result: detailed },
          { id: "f2", homeId: "c", awayId: "d", result: { ...detailed } },
        ],
      },
      cupFixtures: {},
    };
    const once = slimSaveFixtures(save);
    expect(once.fixtures.liga[0].result.compact).toBe(1);
    // Segunda pasada sobre el MISMO objeto de resultado: mismo objeto
    // recortado (caché por identidad), sin recalcular ni cambiar formato.
    const twice = slimSaveFixtures(save);
    expect(twice.fixtures.liga[0].result).toBe(once.fixtures.liga[0].result);
    expect(twice.fixtures.liga[0].result.homeGoals).toBe(2);
  });

  it("equipo de la jornada sin partidos jugados devuelve vacío sin catálogo", () => {
    const save: any = { myTeamId: "mine", fixtures: {}, cupFixtures: {} };
    expect(buildLatestTeamOfRoundsData(save)).toEqual([]);
    expect(buildLatestTeamOfRoundsData(null)).toEqual([]);
  });
});
