import { describe, expect, it } from "vitest";
import {
  migrateUserWageBudget,
  normalizeUserWageBudget,
  preserveUserWageBudget,
  userWageBudgetBounds,
  wageReserveForBill,
} from "../SalaryBudget";

describe("SalaryBudget (Fase B, P0-2)", () => {
  it("calibra la reserva sobre la masa real con colchón según tamaño", () => {
    // Real Madrid: masa 174,2 M€ -> reserva 195,2 M€, margen +20,9 M€
    // (antes bolsa 40-60 M€, margen -134 M€).
    expect(wageReserveForBill(174_200_000)).toBe(195_104_000);
    // Málaga: masa 6,2 M€ -> colchón mayor en proporción (x1,32).
    expect(wageReserveForBill(6_200_000)).toBe(8_184_000);
    expect(wageReserveForBill(0)).toBe(0);
  });

  it("en partida nueva la reserva no se come el dinero de fichajes", () => {
    const transferBudget = 200_000_000;
    const wageBill = 174_200_000;
    const total = transferBudget + wageReserveForBill(wageBill);
    const wageBudget = normalizeUserWageBudget(total, wageBill, 0.2);
    expect(wageBudget).toBe(wageReserveForBill(wageBill));
    expect(total - wageBudget).toBe(transferBudget);
    expect(wageBudget - wageBill).toBeGreaterThan(15_000_000);
  });

  it("el deslizador permite bajar al 85% de la masa y subir al 145%", () => {
    const total = 395_104_000;
    const wageBill = 174_200_000;
    const bounds = userWageBudgetBounds(total, wageBill, wageReserveForBill(wageBill));
    expect(bounds.min).toBe(Math.round(wageBill * 0.85));
    expect(bounds.max).toBe(Math.round(wageBill * 1.45));
  });

  it("respeta una cuota explícita del deslizador dentro del rango", () => {
    const total = 100_000_000;
    const wageBill = 40_000_000;
    expect(normalizeUserWageBudget(total, wageBill, 0.5)).toBe(50_000_000);
    // Cuota imposible: se recorta al máximo del deslizador.
    expect(normalizeUserWageBudget(total, wageBill, 0.95)).toBe(
      userWageBudgetBounds(total, wageBill).max,
    );
  });

  it("preserva la reserva absoluta al mover dinero de fichajes", () => {
    expect(preserveUserWageBudget(300_000_000, 174_200_000, 195_104_000)).toBe(195_104_000);
    // Si el total cae por debajo de la reserva, se recorta al total.
    expect(preserveUserWageBudget(150_000_000, 174_200_000, 195_104_000)).toBe(150_000_000);
    // Sin asignación previa se crea la reserva sobre la masa.
    expect(preserveUserWageBudget(395_104_000, 174_200_000, 0)).toBe(195_104_000);
  });

  it("migra la asignación antigua (20% del total) a la reserva sobre la masa", () => {
    // Guardado antiguo del Madrid: total 200 M€, bolsa 40 M€, masa 174,2 M€.
    // Se recalibra dejando suelo de fichajes del 18%: bolsa 164 M€.
    const migrated = migrateUserWageBudget(200_000_000, 40_000_000, 174_200_000);
    expect(migrated).toBe(164_000_000);
    expect(200_000_000 - migrated).toBe(36_000_000);
  });

  it("migra una bolsa invertida y respeta una ya coherente", () => {
    // 180 M€ guardados con masa de 48 M€: era la bolsa de fichajes; al
    // invertirla quedaría por debajo de la masa, así que se recalibra a
    // la reserva (48 x 1,18).
    expect(migrateUserWageBudget(200_000_000, 180_000_000, 48_000_000)).toBe(56_640_000);
    // Asignación coherente con la masa: se respeta tal cual.
    expect(migrateUserWageBudget(395_104_000, 195_104_000, 174_200_000)).toBe(195_104_000);
    // Sin asignación guardada: reserva sobre la masa.
    expect(migrateUserWageBudget(395_104_000, undefined, 174_200_000)).toBe(195_104_000);
  });
});
