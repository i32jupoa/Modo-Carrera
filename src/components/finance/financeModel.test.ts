/**
 * Fase J (P1-11): modelo de Finanzas con save sembrado a mano.
 * Verifica que todo sale de datos que constan: presupuesto/salarios,
 * ingresos del buzón de la temporada, compras/ventas registradas,
 * objetivos cruzados con clasificación/copa/continental y confianza.
 */
import { describe, expect, it } from "vitest";
import { buildFinanceReport } from "./financeModel";
import type { SaveGame } from "@/lib/store";
import type { TransferRecord } from "@/lib/transfers/types";

const MY = "mi-club";

function standings(myPosition: number, played: number, size = 20) {
  return Array.from({ length: size }, (_, i) => ({
    teamId: i + 1 === myPosition ? MY : `rival-${i + 1}`,
    played,
    won: 0,
    drawn: 0,
    lost: 0,
    gf: 0,
    ga: 0,
    gd: 0,
    points: i + 1 === myPosition ? 25 : 30 - i,
  }));
}

function fakeSave(overrides: Record<string, unknown> = {}): SaveGame {
  return {
    myTeamId: MY,
    myLeague: "laliga",
    season: "2026/27",
    standings: { laliga: standings(2, 10) },
    fixtures: {
      laliga: [
        { id: "f1", homeId: MY, awayId: "rival-1", result: { homeGoals: 2, awayGoals: 0 } },
        { id: "f2", homeId: "rival-3", awayId: MY },
      ],
    },
    cupFixtures: {
      laliga: [{ id: "c1", homeId: MY, awayId: "rival-5", round: "QF" }],
    },
    cupChampion: { laliga: null },
    ucl: { participants: [MY, "rival-1"], phase: "league" },
    uclChampion: null,
    seasonNotifications: [
      {
        id: "inc-1",
        type: "financial_income",
        season: "2026/27",
        date: "2026-09-01",
        amount: 18_000_000,
        category: "Premio Champions League",
        message: "Ingreso por participar en la Champions League.",
        read: false,
      },
      {
        id: "inc-old",
        type: "financial_income",
        season: "2025/26",
        date: "2025-09-01",
        amount: 99_000_000,
        category: "Premio antiguo",
        message: "De otra temporada: no debe contar.",
        read: true,
      },
      {
        id: "other",
        type: "player_injured",
        season: "2026/27",
        date: "2026-09-02",
        message: "Lesión sin importe.",
        read: false,
      },
    ],
    ...overrides,
  } as unknown as SaveGame;
}

function transfer(overrides: Partial<TransferRecord>): TransferRecord {
  return {
    id: Math.random().toString(36).slice(2),
    date: "2026-08-10",
    playerId: "p1",
    playerName: "Jugador Prueba",
    fromClubId: "rival-1",
    toClubId: MY,
    fee: 10_000_000,
    wage: 1_000_000,
    type: "permanent",
    clauses: {} as TransferRecord["clauses"],
    ...overrides,
  };
}

describe("buildFinanceReport (Fase J)", () => {
  it("presupuesto: fichajes = total − reserva; margen salarial real", () => {
    const report = buildFinanceReport({
      save: fakeSave(),
      budget: 120_000_000,
      wageBudget: 40_000_000,
      wageBill: 32_000_000,
      objectives: [],
      clubTransfers: [],
    });
    expect(report.transferBudget).toBe(80_000_000);
    expect(report.wageRoom).toBe(8_000_000);
    expect(report.wageOver).toBe(0);
  });

  it("masa por encima de la reserva: exceso visible, margen cero", () => {
    const report = buildFinanceReport({
      save: fakeSave(),
      budget: 50_000_000,
      wageBudget: 20_000_000,
      wageBill: 26_000_000,
      objectives: [],
      clubTransfers: [],
    });
    expect(report.wageRoom).toBe(0);
    expect(report.wageOver).toBe(6_000_000);
  });

  it("ingresos: solo financial_income de la temporada actual", () => {
    const report = buildFinanceReport({
      save: fakeSave(),
      budget: 0,
      wageBudget: 0,
      wageBill: 0,
      objectives: [],
      clubTransfers: [],
    });
    expect(report.income).toHaveLength(1);
    expect(report.incomeTotal).toBe(18_000_000);
    expect(report.income[0].category).toBe("Premio Champions League");
  });

  it("compras/ventas: permanentes de la temporada; cesiones y otros años fuera", () => {
    const report = buildFinanceReport({
      save: fakeSave(),
      budget: 0,
      wageBudget: 0,
      wageBill: 0,
      objectives: [],
      clubTransfers: [
        transfer({ playerName: "Fichaje", fee: 30_000_000 }),
        transfer({
          playerName: "Venta",
          fromClubId: MY,
          toClubId: "rival-2",
          fee: 45_000_000,
          isReleaseClause: true,
        }),
        transfer({
          playerName: "Cedido",
          type: "loan_out" as TransferRecord["type"],
          fee: 2_000_000,
        }),
        transfer({ playerName: "Antiguo", date: "2025-08-10", fee: 70_000_000 }),
      ],
    });
    expect(report.purchases.map((l) => l.playerName)).toEqual(["Fichaje"]);
    expect(report.sales.map((l) => l.playerName)).toEqual(["Venta"]);
    expect(report.sales[0].isReleaseClause).toBe(true);
    expect(report.transferBalance).toBe(15_000_000);
    expect(report.hasTransferRecords).toBe(true);
  });

  it("sin operaciones registradas no se inventa un gasto: hasTransferRecords=false", () => {
    const report = buildFinanceReport({
      save: fakeSave(),
      budget: 0,
      wageBudget: 0,
      wageBill: 0,
      objectives: [],
      clubTransfers: [],
    });
    expect(report.hasTransferRecords).toBe(false);
    expect(report.purchases).toEqual([]);
    expect(report.sales).toEqual([]);
  });

  it("objetivos: título cerca (2º), copa en cuartos viva, genérico sin métrica", () => {
    const report = buildFinanceReport({
      save: fakeSave(),
      budget: 0,
      wageBudget: 0,
      wageBill: 0,
      objectives: [
        "Pelear por el título de liga",
        "Llegar al menos a las rondas decisivas de la copa nacional",
        "Mantener una plantilla competitiva con una renovación progresiva del once",
      ],
      clubTransfers: [],
    });
    expect(report.leaguePosition).toBe(2);
    expect(report.objectives[0].status).toBe("cerca");
    expect(report.objectives[0].detail).toContain("Vas 2º de 20");
    expect(report.objectives[1].status).toBe("en-objetivo");
    expect(report.objectives[2].status).toBe("sin-metrica");
    // Confianza: principal pesa doble (60·2 + 90) / 3 = 70.
    expect(report.boardConfidence).toBe(70);
    expect(report.boardConfidenceLabel).toBe("Media");
    // Participación continental real de esta temporada.
    expect(report.continental).toEqual([
      expect.objectContaining({ key: "ucl", name: "Champions League" }),
    ]);
  });

  it("antes de empezar la liga la confianza aún no se valora", () => {
    const report = buildFinanceReport({
      save: fakeSave({ standings: { laliga: standings(5, 0) } }),
      budget: 0,
      wageBudget: 0,
      wageBill: 0,
      objectives: ["Clasificarse para competiciones europeas o continentales"],
      clubTransfers: [],
    });
    expect(report.objectives[0].status).toBe("sin-empezar");
    expect(report.boardConfidence).toBeNull();
    expect(report.boardConfidenceLabel).toBe("Aún sin valorar");
  });

  it("permanencia en riesgo y cierre de temporada cumplido/no cumplido", () => {
    const atRisk = buildFinanceReport({
      save: fakeSave({ standings: { laliga: standings(19, 20) } }),
      budget: 0,
      wageBudget: 0,
      wageBill: 0,
      objectives: ["Asegurar la permanencia en LaLiga"],
      clubTransfers: [],
    });
    expect(atRisk.objectives[0].status).toBe("en-riesgo");

    const finished = buildFinanceReport({
      save: fakeSave({
        standings: { laliga: standings(1, 38) },
        fixtures: {
          laliga: [
            { id: "f1", homeId: MY, awayId: "rival-2", result: { homeGoals: 1, awayGoals: 0 } },
          ],
        },
      }),
      budget: 0,
      wageBudget: 0,
      wageBill: 0,
      objectives: ["Pelear por el título de liga"],
      clubTransfers: [],
    });
    expect(finished.objectives[0].status).toBe("cumplido");
    expect(finished.boardConfidence).toBe(100);
  });

  it("copa: eliminado antes de cuartos = no cumplido; campeón = cumplido", () => {
    const eliminated = buildFinanceReport({
      save: fakeSave({
        cupFixtures: {
          laliga: [
            {
              id: "c1",
              homeId: MY,
              awayId: "rival-5",
              round: "Octavos",
              result: { homeGoals: 0, awayGoals: 2 },
            },
          ],
        },
      }),
      budget: 0,
      wageBudget: 0,
      wageBill: 0,
      objectives: ["Llegar al menos a las rondas decisivas de la copa nacional"],
      clubTransfers: [],
    });
    expect(eliminated.objectives[0].status).toBe("no-cumplido");

    const champion = buildFinanceReport({
      save: fakeSave({ cupChampion: { laliga: MY } }),
      budget: 0,
      wageBudget: 0,
      wageBill: 0,
      objectives: ["Llegar al menos a las rondas decisivas de la copa nacional"],
      clubTransfers: [],
    });
    expect(champion.objectives[0].status).toBe("cumplido");
  });
});
