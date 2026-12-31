import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  JUMP_SEGMENT_DAYS,
  LONG_JUMP_NOTICE_DAYS,
  calendarJumpDays,
  maxJumpIterations,
  planCalendarJump,
} from "@/lib/calendarJumpPlan";

/**
 * Salto de más de 800 días (2026-12-30): antes el bucle paraba a las
 * 800 iteraciones, lanzaba y revertía al checkpoint de cada 120 días,
 * perdiendo días procesados en silencio y quedando corto. Ahora se
 * avisa antes y el salto se encadena en tramos seguros guardando entre
 * tramo y tramo hasta la fecha pedida.
 */
describe("salto largo en tramos", () => {
  it("900 días: aviso previo y dos tramos que llegan exactos a destino", () => {
    const plan = planCalendarJump("2026-07-01", "2028-12-17");
    expect(plan.days).toBe(900);
    expect(plan.needsNotice).toBe(true);
    expect(plan.segments.map((segment) => segment.days)).toEqual([700, 200]);
    expect(plan.segments[0].from).toBe("2026-07-01");
    expect(plan.segments[0].to).toBe("2028-05-31");
    expect(plan.segments[1].from).toBe(plan.segments[0].to);
    expect(plan.segments[1].to).toBe("2028-12-17");
    expect(plan.segments.reduce((sum, segment) => sum + segment.days, 0)).toBe(900);
  });

  it("salto normal de temporada (359 días): un tramo y sin aviso nuevo", () => {
    const plan = planCalendarJump("2026-07-01", "2027-06-25");
    expect(plan.days).toBe(359);
    expect(plan.needsNotice).toBe(false);
    expect(plan.segments).toHaveLength(1);
    expect(plan.segments[0].to).toBe("2027-06-25");
  });

  it("800 días exactos no avisa; 801 sí y encadena 700+101", () => {
    expect(calendarJumpDays("2026-07-01", "2028-09-08")).toBe(LONG_JUMP_NOTICE_DAYS);
    expect(planCalendarJump("2026-07-01", "2028-09-08").needsNotice).toBe(false);
    const plan = planCalendarJump("2026-07-01", "2028-09-09");
    expect(plan.needsNotice).toBe(true);
    expect(plan.segments.map((segment) => segment.days)).toEqual([700, 101]);
  });

  it("ningún tramo supera el tamaño seguro y la cadena no pierde días", () => {
    for (const days of [1, 30, 359, 700, 701, 900, 1500, 3650]) {
      const target = new Date(Date.UTC(2026, 6, 1) + days * 86_400_000)
        .toISOString()
        .slice(0, 10);
      const plan = planCalendarJump("2026-07-01", target);
      expect(plan.days).toBe(days);
      expect(plan.segments.every((segment) => segment.days <= JUMP_SEGMENT_DAYS)).toBe(true);
      expect(plan.segments[plan.segments.length - 1].to).toBe(target);
      for (let i = 1; i < plan.segments.length; i++) {
        expect(plan.segments[i].from).toBe(plan.segments[i - 1].to);
      }
    }
  });

  it("el tope anti-bucle escala con los días pedidos, sin límite fijo de 800", () => {
    expect(maxJumpIterations(359)).toBeGreaterThan(359);
    expect(maxJumpIterations(900)).toBeGreaterThan(900);
    const calendar = readFileSync("src/routes/calendar.tsx", "utf8");
    expect(calendar).not.toContain("iterations < 800");
    expect(calendar).not.toContain("iterations >= 800");
    expect(calendar).toContain("iterations < maxJumpIterations(jumpDays)");
    expect(calendar).toContain("commitJumpSegmentIfDue");
    expect(calendar).toContain("Salto largo de {plan.days} días");
    expect(calendar).toContain("Se ha restaurado el último tramo guardado");
  });
});
