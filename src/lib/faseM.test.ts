import { describe, expect, it, vi } from "vitest";
import { findTeamById, teamById } from "@/data/teams";
import { ensureAllLeaguePhaseFixtures, type PhaseSaveLike } from "@/lib/leagueFormats/ensurePhases";

/**
 * Fase M (P2) — bordes baratos:
 * - teamById ya no devuelve el Liverpool ante un ID desconocido: devuelve
 *   un club neutro que conserva el ID pedido, avisa una vez por ID (la UI
 *   sigue sin romperse) y findTeamById es la vía estricta que devuelve null.
 * - El slug pelado de un club pool resuelve con su identidad real.
 * - ensureAllLeaguePhaseFixtures salta las ligas sin formato de fases.
 */
describe("fase M: teamById ante ID desconocido", () => {
  it("devuelve el club neutro pero avisa una sola vez por ID", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const first = teamById("equipo-que-no-existe-fase-m");
      const second = teamById("equipo-que-no-existe-fase-m");
      expect(first.id).toBe("equipo-que-no-existe-fase-m");
      expect(first.name).not.toContain("Liverpool");
      expect(second.id).toBe("equipo-que-no-existe-fase-m");
      const warnings = warn.mock.calls.filter((call) =>
        String(call[0]).includes("equipo-que-no-existe-fase-m"),
      );
      expect(warnings).toHaveLength(1);
    } finally {
      warn.mockRestore();
    }
  });

  it("findTeamById es estricto y teamById resuelve IDs reales sin avisar", () => {
    expect(findTeamById("equipo-que-no-existe-fase-m")).toBeNull();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      expect(teamById("liv").id).toBe("liv");
      // Slug pelado de club pool: identidad real, sin aviso ni Liverpool.
      const pool = teamById("fczbrojovkabrno");
      expect(pool.id).toBe("pool-ceskaliga-fczbrojovkabrno");
      expect(pool.name).toBe("FC Zbrojovka Brno");
      expect(findTeamById("fczbrojovkabrno")?.id).toBe("pool-ceskaliga-fczbrojovkabrno");
      expect(warn).not.toHaveBeenCalled();
    } finally {
      warn.mockRestore();
    }
  });
});

describe("fase M: ensureAllLeaguePhaseFixtures", () => {
  it("no toca ligas sin formato de fases y devuelve []", () => {
    const standings = [{ teamId: "rma" }] as PhaseSaveLike["standings"][string];
    const save: PhaseSaveLike = {
      fixtures: {
        laliga: [
          {
            id: "laliga-1",
            league: "laliga",
            matchday: 1,
            homeId: "rma",
            awayId: "bar",
            date: "2026-08-15",
          } as PhaseSaveLike["fixtures"][string][number],
        ],
      },
      standings: { laliga: standings },
      season: "2026/27",
    };
    expect(ensureAllLeaguePhaseFixtures(save)).toEqual([]);
    expect(save.fixtures.laliga).toHaveLength(1);
    expect(save.standings.laliga).toBe(standings);
  });
});
