import { describe, expect, it } from "vitest";
import { aiWageCap, getFinances, refillForNewWindow, setFinances } from "../BudgetManager";
import { clubWantsToRenew, saleReasonFor } from "../ContractEngine";
import { findCandidates, getClubPlayers, getPlayer, updatePlayer } from "../PlayerIndex";
import { getSquadReport } from "../SquadAnalyzer";
import { calculateSeasonEconomyForClub } from "@/lib/season/seasonEconomyCore";
import { retirementProbability } from "@/lib/season/retirements";
import { academyContract } from "@/lib/academy/academyAdapters";
import type { AcademyPlayer } from "@/lib/academy/academyTypes";

/**
 * Mercado vivo en la segunda década (2026-12-29).
 *
 * Medición base con harness corregido a producción (step=7, 20 temporadas):
 * t1 1.597 permanentes / 6.180 M€, t15 240 / 576 M€, t20 185 / 940 M€,
 * élite ≥85 de 97 a 32, plantilla mediana 29 -> 20. El enfriamiento era
 * real, no solo artefacto del harness. Estos tests fijan las válvulas:
 * suelo salarial por identidad, renovación del fondo de plantilla,
 * contrato senior del promocionado, salida profesional del libre de larga
 * duración y libre élite descubrible.
 */
describe("segunda década: suelo salarial por identidad", () => {
  it("un club degradado conserva margen salarial aunque su masa caiga", () => {
    // Mediana top-5 en t20 de la medición base: masa 15,3 M€, referencia
    // 39,8 M€. Sin suelo el tope era ~18,7 M€ (margen 3,4 M€).
    const cap = aiWageCap("rma", 15_300_000, 39_800_000);
    expect(cap).toBeGreaterThanOrEqual(Math.round(39_800_000 * 0.75));
    expect(cap - 15_300_000).toBeGreaterThan(10_000_000);
  });

  it("en la ventana 1 manda la reserva sobre la masa real, sin inflar", () => {
    // Masa alta de arranque: la reserva supera el suelo y el tope es la
    // reserva de siempre.
    const cap = aiWageCap("rma", 174_200_000, 200_000_000);
    expect(cap).toBe(195_104_000);
  });

  it("la liquidación de temporada aplica el mismo suelo a la IA", () => {
    const result = calculateSeasonEconomyForClub({
      clubId: "rma",
      mode: "ai",
      currentBudget: 40_000_000,
      initialBudget: 40_000_000,
      wageBudget: 18_000_000,
      wageBill: 15_000_000,
      spent: 0,
      earned: 0,
      previousLeagueId: "laliga",
      nextLeagueId: "laliga",
      finalPosition: 10,
      leagueSize: 20,
    });
    expect(result.wageBudget).toBeGreaterThanOrEqual(30_000_000);
  });

  it("refill de ventana restaura el suelo en un club degradado", () => {
    const fin = getFinances("sev");
    setFinances({
      ...fin,
      budget: 45_000_000,
      initialBudget: 40_000_000,
      wageBudget: 18_000_000,
      wageBill: 15_000_000,
      totalBudget: 63_000_000,
      spent: 0,
      earned: 0,
    });
    refillForNewWindow("sev", "summer");
    const after = getFinances("sev");
    expect(after.wageBudget).toBeGreaterThanOrEqual(30_000_000);
  });
});

describe("segunda década: renovación del fondo de plantilla", () => {
  it("un útil listado como no-minutes ya no queda vetado de renovar", () => {
    const report = getSquadReport("bar", "2026-07-01");
    const squad = getClubPlayers("bar");
    const useful = squad.find(
      (p) =>
        p.ovr >= report.startingRating - 9 &&
        p.ovr <= report.startingRating - 6 &&
        p.age < 32,
    );
    expect(useful, "debe existir fondo de plantilla útil en el Barça").toBeTruthy();
    if (!useful) return;
    updatePlayer(useful.id, { transferListed: true, listReason: "no-minutes" });
    // Con el veto anterior esto era false siempre para XI-6..XI-9. Ahora la
    // voluntad del club depende de su probabilidad sembrada, no del listado:
    // se comprueba en varias claves de fase que al menos alguna dice sí.
    const answers = ["2027-01", "2027-04", "2028-01", "2028-04", "2029-01", "2029-04"].map(
      (key) => clubWantsToRenew("bar", useful.id, key),
    );
    expect(answers.some(Boolean)).toBe(true);
    updatePlayer(useful.id, { transferListed: false, listReason: null });
  }, 120_000);

  it("saleReasonFor marca contract-ending antes que no-minutes en el último año", () => {
    const report = getSquadReport("bar", "2026-07-01");
    const squad = getClubPlayers("bar");
    const candidate = squad.find((p) => p.ovr <= report.startingRating - 6 && p.age < 30);
    expect(candidate).toBeTruthy();
    if (!candidate) return;
    const player = getPlayer(candidate.id)!;
    const original = player.contract.yearsLeft;
    updatePlayer(player.id, { contract: { ...player.contract, yearsLeft: 1 } });
    const updated = getPlayer(player.id)!;
    expect(saleReasonFor("bar", updated, report, "2026-07-01")).toBe("contract-ending");
    updatePlayer(player.id, { contract: { ...updated.contract, yearsLeft: original } });
  }, 120_000);
});

describe("segunda década: promocionado y salida profesional", () => {
  it("el promocionado firma contrato senior de al menos 3 años", () => {
    const player = {
      age: 19,
      ovr: 68,
      potential: 78,
      contractYearsLeft: 1,
      contractWage: undefined,
      contractReleaseClause: undefined,
      contractSigningBonus: undefined,
      positions: ["MC"],
      teamId: "rma",
    } as unknown as AcademyPlayer;
    expect(academyContract(player).yearsLeft).toBeGreaterThanOrEqual(3);
  });

  it("la banda 68-74 libre de larga duración sale del fútbol profesional", () => {
    const base = { id: "x", name: "X", age: 27, clubId: null };
    expect(retirementProbability({ ...base, ovr: 70, freeSeasons: 3 })).toBeGreaterThan(0);
    expect(retirementProbability({ ...base, ovr: 73, freeSeasons: 4 })).toBeGreaterThan(0);
    // La élite libre no se retira por esta vía.
    expect(retirementProbability({ ...base, ovr: 80, freeSeasons: 5 })).toBe(0);
    // Un contratado tampoco.
    expect(
      retirementProbability({ ...base, clubId: "rma", ovr: 70, freeSeasons: 5 }),
    ).toBe(0);
  });
});

describe("segunda década: libre élite descubrible", () => {
  it("findCandidates no esconde a un libre tras el techo de gasto", () => {
    const squad = getClubPlayers("rma");
    const star = [...squad].sort((a, b) => b.ovr - a.ovr)[0];
    expect(star).toBeTruthy();
    if (!star) return;
    const originalClub = star.clubId;
    const originalLeague = star.leagueId;
    updatePlayer(star.id, { clubId: null, leagueId: "free" });
    try {
      const found = findCandidates({
        group: star.group,
        minOvr: star.ovr - 1,
        maxOvr: 99,
        maxValue: 1_000_000,
        limit: 50,
      });
      expect(found.some((p) => p.id === star.id)).toBe(true);
    } finally {
      updatePlayer(star.id, { clubId: originalClub, leagueId: originalLeague });
    }
  }, 120_000);
});
