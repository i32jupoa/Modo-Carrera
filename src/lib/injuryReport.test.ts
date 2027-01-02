import { describe, expect, it } from "vitest";
import type { TeamMatch } from "@/lib/teamSeasonStats";
import { addDays, countAreas, seasonInjuries } from "./injuryReport";

const match = (date: string, home: boolean, injuries: object[]) =>
  ({
    home,
    rivalId: "x",
    fixture: { id: date, date, result: { injuries } },
  }) as unknown as TeamMatch;

describe("historial de lesiones", () => {
  const list = seasonInjuries(
    [
      match("2026-09-01", true, [
        { team: "home", playerId: 7, playerName: "Uno", durationDays: 10, bodyPart: "Rodilla" },
        { team: "away", playerId: 8, playerName: "Rival", durationDays: 10 },
      ]),
      match("2026-10-01", false, [
        { team: "away", playerId: 9, playerName: "Dos", weeks: 3, reason: "Recaída · Gemelo" },
      ]),
    ],
    "2026-10-06",
  );

  it("solo recoge las propias, con la última primero", () => {
    expect(list.map((injury) => injury.playerName)).toEqual(["Dos", "Uno"]);
  });

  it("cuenta los días ya cumplidos sin pasarse del alta", () => {
    expect(list.map((injury) => [injury.days, injury.daysOut])).toEqual([
      [21, 5],
      [10, 10],
    ]);
    expect(list[1].returnDate).toBe("2026-09-11");
  });

  it("lee la zona y la recaída del motivo en partidas antiguas", () => {
    expect(list[0]).toMatchObject({ area: "Gemelo", relapse: true });
    expect(countAreas(["Gemelo", "Rodilla", "Gemelo", undefined])[0]).toEqual({
      area: "Gemelo",
      count: 2,
    });
  });

  it("suma días entre meses", () => {
    expect(addDays("2026-12-30", 3)).toBe("2027-01-02");
  });
});
