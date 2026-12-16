/**
 * Bombos por media: regresión del reporte de Álvaro (Champions con Real
 * Madrid y Barça en el Bombo 2 y Como por delante de ellos porque los
 * bombos se troceaban en orden de clasificación, no por media).
 */
import { describe, expect, it } from "vitest";
import {
  assignPotsByMedia,
  normalizePotsForDisplay,
  sortTeamsByMedia,
  teamMedia,
} from "./drawPots";
import { assignUCLPots, UCL_SEASON1_IDS } from "@/data/ucl";
import { getInitialEuropeanParticipants } from "@/lib/season/europeanQualification";
import { createSouthAmericanCompetition } from "@/lib/southAmerica";
import { createAfcCompetition } from "@/lib/afc";
import { getAllTeams } from "@/data/teams";

function expectPotsOrderedByMedia(pots: string[][]) {
  const flat = pots.flat();
  expect(new Set(flat).size).toBe(flat.length); // sin duplicados
  for (const pot of pots) {
    const medias = pot.map(teamMedia);
    expect(medias).toEqual([...medias].sort((a, b) => b - a)); // dentro del bombo, descendente
  }
  for (let i = 0; i + 1 < pots.length; i++) {
    if (!pots[i].length || !pots[i + 1].length) continue;
    // Sin solapes: el peor del Bombo N tiene al menos la media del mejor del N+1.
    expect(Math.min(...pots[i].map(teamMedia))).toBeGreaterThanOrEqual(
      Math.max(...pots[i + 1].map(teamMedia)),
    );
  }
}

describe("bombos por media (Champions/Europa/Conference)", () => {
  it("escenario reportado: Madrid y Barça en el Bombo 1, Como fuera de los dos primeros", () => {
    const pots = assignUCLPots(UCL_SEASON1_IDS);
    expect(pots.map((pot) => pot.length)).toEqual([9, 9, 9, 9]);
    expect(pots[0]).toContain("rma");
    expect(pots[0]).toContain("bar");
    expect(pots[0]).not.toContain("com");
    expect(pots[1]).not.toContain("com");
    expect(teamMedia("rma")).toBeGreaterThan(teamMedia("com"));
    expect(teamMedia("bar")).toBeGreaterThan(teamMedia("com"));
    expectPotsOrderedByMedia(pots);
  });

  it("las tres competiciones europeas reparten por media descendente", () => {
    for (const comp of ["ucl", "uel", "uecl"] as const) {
      const participants = getInitialEuropeanParticipants(comp);
      expect(participants).toHaveLength(36);
      expectPotsOrderedByMedia(assignUCLPots(participants));
    }
  });

  it("el orden de entrada no cambia los bombos y los duplicados desaparecen", () => {
    const shuffledWithDupes = [...UCL_SEASON1_IDS].reverse().concat(UCL_SEASON1_IDS.slice(0, 5));
    expect(assignUCLPots(shuffledWithDupes)).toEqual(assignUCLPots(UCL_SEASON1_IDS));
  });

  it("sortTeamsByMedia ordena por media descendente sin duplicados", () => {
    const ordered = sortTeamsByMedia(["com", "rma", "com", "bar", "avl"]);
    expect(ordered[0]).toBe("rma");
    expect(ordered).toHaveLength(4);
    const medias = ordered.map(teamMedia);
    expect(medias).toEqual([...medias].sort((a, b) => b - a));
  });
});

describe("bombos por media (Libertadores/Sudamericana/AFC)", () => {
  it("Libertadores: cada grupo recibe un equipo de cada bombo, ordenados por media", () => {
    const participants = getAllTeams()
      .slice(0, 32)
      .map((team) => team.id);
    const { state } = createSouthAmericanCompetition("libertadores", participants, 2026);
    expect(state.groups).toHaveLength(8);
    const pots = [0, 1, 2, 3].map((i) => state.groups.map((group) => group[i]));
    expectPotsOrderedByMedia(pots.map((pot) => sortTeamsByMedia(pot)));
    // La composición por columnas respeta el reparto por media sin solapes.
    for (let i = 0; i + 1 < pots.length; i++) {
      expect(Math.min(...pots[i].map(teamMedia))).toBeGreaterThanOrEqual(
        Math.max(...pots[i + 1].map(teamMedia)),
      );
    }
  });

  it("AFC: bombos de 6 por media descendente sin solapes", () => {
    const participants = getAllTeams()
      .slice(0, 24)
      .map((team) => team.id);
    const { state } = createAfcCompetition(participants, 2026);
    expect(state.groups).toHaveLength(6);
    const pots = [0, 1, 2, 3].map((i) => state.groups.map((group) => group[i]));
    for (let i = 0; i + 1 < pots.length; i++) {
      expect(Math.min(...pots[i].map(teamMedia))).toBeGreaterThanOrEqual(
        Math.max(...pots[i + 1].map(teamMedia)),
      );
    }
    expect(new Set(state.groups.flat()).size).toBe(24);
  });

  it("assignPotsByMedia genérico y normalizePotsForDisplay sin duplicados entre bombos", () => {
    expectPotsOrderedByMedia(assignPotsByMedia(UCL_SEASON1_IDS.slice(0, 32), 4, 8));
    const normalized = normalizePotsForDisplay([
      ["com", "rma", "com"],
      ["rma", "bar"],
    ]);
    expect(normalized.flat()).toEqual(["rma", "com", "bar"]);
  });
});
