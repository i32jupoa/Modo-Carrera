import { describe, expect, it } from "vitest";
import { SQUAD_LIMITS } from "@/lib/transfers/constants";

describe("límite de plantilla (Fase B, P1-8)", () => {
  it("impone un máximo registrable de 34 jugadores", () => {
    expect(SQUAD_LIMITS.maxSquadSize).toBe(34);
    expect(33 >= SQUAD_LIMITS.maxSquadSize).toBe(false);
    expect(34 >= SQUAD_LIMITS.maxSquadSize).toBe(true);
  });
});
