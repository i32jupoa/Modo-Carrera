import { describe, expect, it } from "vitest";
import type { Fixture } from "@/lib/season";
import {
  arrangeBracket,
  bracketTie,
  groupTies,
  isBracketShape,
  summarizeTie,
  type BracketRound,
} from "@/lib/knockoutTie";

let seq = 0;
function match(
  round: string,
  homeId: string,
  awayId: string,
  result?: [number, number],
  extra: Record<string, unknown> = {},
): Fixture {
  return {
    id: `f${++seq}`,
    round,
    homeId,
    awayId,
    matchday: seq,
    ...(result ? { result: { homeGoals: result[0], awayGoals: result[1], ...extra } } : {}),
  } as unknown as Fixture;
}

describe("eliminatorias", () => {
  it("suma ida y vuelta con los dos nombres de ronda del juego", () => {
    for (const [first, second] of [
      ["R16-Leg1", "R16-Leg2"],
      ["Octavos · Ida", "Octavos · Vuelta"],
    ]) {
      const [tie, ...rest] = groupTies([
        match(second, "b", "a", [0, 1]),
        match(first, "a", "b", [1, 1]),
      ]);
      expect(rest).toHaveLength(0);
      expect(tie).toMatchObject({ teamA: "a", teamB: "b", goalsA: 2, goalsB: 1, winner: "a" });
    }
  });

  it("desempata por penaltis de la vuelta y los da vistos desde teamA", () => {
    const tie = summarizeTie([
      match("QF-Leg1", "a", "b", [1, 0]),
      match("QF-Leg2", "b", "a", [1, 0], { penalties: { homeGoals: 3, awayGoals: 4 } }),
    ]);
    expect(tie.winner).toBe("a");
    expect(tie.penalties).toEqual({ a: 4, b: 3 });
  });

  it("no da clasificado con la ida sola", () => {
    expect(summarizeTie([match("SF-Leg1", "a", "b", [3, 0])]).winner).toBeNull();
  });
});

describe("cuadro", () => {
  const round = (id: string, size: number, fixtures: Fixture[]): BracketRound => ({
    id,
    label: id,
    size,
    ties: groupTies(fixtures).map(bracketTie),
  });

  it("coloca cada cruce junto al que alimenta, aunque se sortee cada ronda", () => {
    const [qf, sf, final] = arrangeBracket([
      round("QF", 4, [
        match("QF", "a", "b", [1, 0]),
        match("QF", "c", "d", [1, 0]),
        match("QF", "e", "f", [1, 0]),
        match("QF", "g", "h", [1, 0]),
      ]),
      round("SF", 2, [match("SF", "g", "a", [2, 0]), match("SF", "c", "e", [0, 1])]),
      round("Final", 1, [match("Final", "e", "g")]),
    ]);
    expect(final[0].teamA).toBe("e");
    expect(sf.map((tie) => tie.teamA)).toEqual(["c", "g"]);
    expect(qf.map((tie) => tie.teamA)).toEqual(["c", "e", "g", "a"]);
  });

  it("rellena con plazas vacías las rondas sin sortear", () => {
    const [sf, final] = arrangeBracket([
      round("SF", 2, [match("SF", "a", "b")]),
      round("Final", 1, []),
    ]);
    expect(sf).toHaveLength(2);
    expect(sf[0].teamA).toBe("a");
    expect(sf[1].teamA).toBeUndefined();
    expect(final[0].legs).toEqual([]);
  });

  it("solo hay cuadro si cada ronda es la mitad de la anterior", () => {
    expect(isBracketShape([8, 4, 2, 1])).toBe(true);
    expect(isBracketShape([10, 16, 8, 4, 2, 1])).toBe(false);
    expect(isBracketShape([1])).toBe(false);
  });
});
