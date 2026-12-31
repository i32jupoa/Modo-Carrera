import { describe, expect, it } from "vitest";
import {
  daysIntoTransferWindow,
  isDeadlineWindowDay,
  isMarketOpenForIso,
  transferWindowKey,
  transferWindowLengthDays,
  windowForDate,
} from "./transferWindows";

/**
 * Equivalencia de la versión aritmética (sin construir Date por llamada,
 * optimización 2026-12-29) con la definición original por calendario:
 * verano 1 jul–1 sep, invierno 1–31 ene, ambos inclusive.
 */
describe("transferWindows: equivalencia aritmética", () => {
  it("coincide con el calendario en todos los días de 2026 a 2030", () => {
    for (let year = 2026; year <= 2030; year += 1) {
      for (let month = 1; month <= 12; month += 1) {
        const daysInMonth = new Date(year, month, 0).getDate();
        for (let day = 1; day <= daysInMonth; day += 1) {
          const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
          const summer = month === 7 || month === 8 || (month === 9 && day === 1);
          const winter = month === 1;
          const expectedWindow = summer ? "summer" : winter ? "winter" : "closed";
          expect(windowForDate(iso), iso).toBe(expectedWindow);
          expect(isMarketOpenForIso(iso), iso).toBe(summer || winter);
          expect(transferWindowKey(iso), iso).toBe(`${year}:${expectedWindow}`);
          const expectedDay = summer
            ? Math.round(
                (new Date(year, month - 1, day).getTime() - new Date(year, 6, 1).getTime()) /
                  86_400_000,
              ) + 1
            : winter
              ? day
              : 0;
          expect(daysIntoTransferWindow(iso), iso).toBe(expectedDay);
          expect(transferWindowLengthDays(iso), iso).toBe(summer ? 63 : winter ? 31 : 0);
          const daysToClose = summer
            ? Math.round(
                (new Date(year, 8, 1).getTime() - new Date(year, month - 1, day).getTime()) /
                  86_400_000,
              )
            : winter
              ? 31 - day
              : -1;
          expect(isDeadlineWindowDay(iso), iso).toBe(daysToClose >= 0 && daysToClose < 3);
        }
      }
    }
  });
});
