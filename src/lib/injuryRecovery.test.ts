import { describe, expect, it } from "vitest";
import {
  injurySeverity,
  recoveryNeededMinutes,
  recoveryState,
  relapseDurationDays,
  relapseRiskForMinutes,
} from "@/lib/injuryRecovery";
import { INJURY_PROFILES, rollInjuryDurationDays, rollInjuryProfile } from "@/lib/simulation";

describe("lesiones y recuperación con más sentido", () => {
  it("la gravedad sale de la duración", () => {
    expect(injurySeverity(7)).toBe("leve");
    expect(injurySeverity(30)).toBe("moderada");
    expect(injurySeverity(60)).toBe("grave");
    expect(injurySeverity(150)).toBe("muy grave");
  });

  it("la duración es coherente con el tipo (nada de fractura de 7 días)", () => {
    for (const profile of INJURY_PROFILES) {
      for (let i = 0; i < 200; i++) {
        const days = rollInjuryDurationDays(profile);
        expect(days).toBeGreaterThanOrEqual(profile.minDays);
        expect(days).toBeLessThanOrEqual(profile.maxDays);
      }
    }
    // Media global parecida a la de antes (23 días), sin escalones exactos.
    let total = 0;
    const seen = new Set<number>();
    const n = 20000;
    for (let i = 0; i < n; i++) {
      const days = rollInjuryDurationDays(rollInjuryProfile());
      total += days;
      seen.add(days);
    }
    expect(total / n).toBeGreaterThan(16);
    expect(total / n).toBeLessThan(26);
    expect(seen.size).toBeGreaterThan(40);
  });

  it("vuelta gradual tras lesión larga: penaliza y se recupera con minutos", () => {
    const base = { injuredUntilDate: "2026-11-01", injuryDurationDays: 60 };
    const dayOne = recoveryState({ ...base, recoveryMinutes: 0 }, "2026-11-01");
    expect(dayOne.phase).toBe("returning");
    expect(dayOne.delta).toBeLessThan(-1.5);
    expect(dayOne.relapseRisk).toBeGreaterThan(0.1);
    expect(dayOne.neededMinutes).toBe(recoveryNeededMinutes(60));

    const half = recoveryState({ ...base, recoveryMinutes: 120 }, "2026-11-08");
    expect(half.delta).toBeGreaterThan(dayOne.delta);
    expect(half.relapseRisk).toBeLessThan(dayOne.relapseRisk);

    const done = recoveryState({ ...base, recoveryMinutes: 240 }, "2026-11-15");
    expect(done.phase).toBe("fit");
    expect(done.delta).toBe(0);
    expect(done.relapseRisk).toBe(0);
  });

  it("sin jugar tampoco es eterno y la baja corta casi no castiga", () => {
    const waited = recoveryState(
      { injuredUntilDate: "2026-11-01", injuryDurationDays: 60, recoveryMinutes: 0 },
      "2026-12-20",
    );
    expect(waited.delta).toBeGreaterThan(-0.3);
    expect(waited.relapseRisk).toBeLessThan(0.02);

    const short = recoveryState(
      { injuredUntilDate: "2026-11-01", injuryDurationDays: 10, recoveryMinutes: 0 },
      "2026-11-01",
    );
    expect(short.delta).toBe(0);
    expect(short.relapseRisk).toBeLessThanOrEqual(0.02);
  });

  it("forzar recae mucho más que esperar (Monte Carlo del riesgo)", () => {
    const risk = (minutes: number, date: string) =>
      recoveryState(
        { injuredUntilDate: "2026-11-01", injuryDurationDays: 90, recoveryMinutes: minutes },
        date,
      ).relapseRisk;
    const forced = risk(0, "2026-11-01");
    const gradual = risk(270, "2026-11-22");
    expect(forced).toBeGreaterThan(0.12);
    expect(gradual).toBeLessThan(forced / 3);
    // La recaída dura en la misma zona, ni dos días ni más que la original.
    for (const roll of [0, 0.5, 1]) {
      const days = relapseDurationDays(90, roll);
      expect(days).toBeGreaterThanOrEqual(45);
      expect(days).toBeLessThanOrEqual(90);
    }
  });

  it("la recaída se prorratea por minutos: poco a poco protege", () => {
    // El riesgo cotizado es para 90'; antes se aplicaba entero aunque
    // entrara en el 80' o saliera en el 60'.
    const risk90 = 0.16;
    expect(relapseRiskForMinutes(risk90, 90)).toBeCloseTo(risk90, 10);
    expect(relapseRiskForMinutes(risk90, 0)).toBe(0);
    expect(relapseRiskForMinutes(risk90, 10)).toBeLessThan(risk90 / 6);
    expect(relapseRiskForMinutes(risk90, 45)).toBeGreaterThan(risk90 * 0.45);
    expect(relapseRiskForMinutes(risk90, 45)).toBeLessThan(risk90 * 0.55);
    expect(relapseRiskForMinutes(risk90, 60)).toBeLessThan(risk90);
    expect(relapseRiskForMinutes(0, 90)).toBe(0);
  });

  it("save antiguo: conserva fecha de vuelta y sin datos no castiga", () => {
    const stillOut = recoveryState(
      { injuredUntilDate: "2026-12-01", injuryDurationDays: 45 },
      "2026-11-20",
    );
    expect(stillOut.phase).toBe("injured");
    expect(stillOut.daysRemaining).toBe(11);
    expect(recoveryState({}, "2026-11-20").delta).toBe(0);
    expect(recoveryState(undefined, undefined).phase).toBe("fit");
    // Volvió hace meses en un save antiguo: sin castigo sorpresa.
    const longAgo = recoveryState(
      { injuredUntilDate: "2026-08-01", injuryDurationDays: 90 },
      "2026-11-20",
    );
    expect(longAgo.delta).toBeGreaterThan(-0.3);
  });
});
