/**
 * Fase J (P1-11): render jsdom de Finanzas con save sembrado y sin partida.
 *   npx vitest run src/components/finance/FinancesPage.test.tsx
 */
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
import { FinancesPage } from "./FinancesPage";
import type { SaveGame } from "@/lib/store";

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function render(props: Parameters<typeof FinancesPage>[0]): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(createElement(FinancesPage, props));
  });
  return container;
}

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
});

const seededSave = {
  myTeamId: "mi-club",
  myLeague: "laliga",
  season: "2026/27",
  standings: {
    laliga: Array.from({ length: 20 }, (_, i) => ({
      teamId: i === 1 ? "mi-club" : `rival-${i + 1}`,
      played: 10,
      won: 0,
      drawn: 0,
      lost: 0,
      gf: 0,
      ga: 0,
      gd: 0,
      points: i === 1 ? 25 : 30 - i,
    })),
  },
  fixtures: { laliga: [{ id: "f1", homeId: "mi-club", awayId: "rival-1" }] },
  cupFixtures: { laliga: [{ id: "c1", homeId: "mi-club", awayId: "rival-5", round: "QF" }] },
  cupChampion: { laliga: null },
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
  ],
} as unknown as SaveGame;

describe("FinancesPage (Fase J)", () => {
  it("con partida: presupuesto, salarios, ingresos, objetivos y confianza", () => {
    const el = render({
      save: seededSave,
      clubName: "Mi Club",
      leagueName: "LaLiga",
      budget: 120_000_000,
      wageBudget: 40_000_000,
      wageBill: 32_000_000,
      objectives: [
        "Pelear por el título de liga",
        "Llegar al menos a las rondas decisivas de la copa nacional",
      ],
      clubTransfers: [],
    });
    const text = el.textContent ?? "";
    expect(el.querySelector("h1")?.textContent).toBe("Finanzas");
    expect(text).toContain("Presupuesto de fichajes");
    expect(text).toContain("80 M€");
    expect(text).toContain("Masa salarial");
    expect(text).toContain("Margen salarial libre: 8 M€");
    expect(text).toContain("Premio Champions League");
    expect(text).toContain("Objetivos de la directiva");
    expect(text).toContain("Vas 2º de 20");
    expect(text).toContain("Cerca");
    expect(text).toContain("En objetivo ahora mismo");
    expect(text).toContain("Confianza de la directiva");
    // Sin operaciones registradas se dice, no se pinta un gasto inventado.
    expect(text).toContain("No constan operaciones de tu club");
  });

  it("sin partida: mensaje consistente y enlace a crear/continuar", () => {
    const el = render({
      save: null,
      budget: 0,
      wageBudget: 0,
      wageBill: 0,
      objectives: [],
      clubTransfers: [],
    });
    expect(el.textContent).toContain("No hay una partida cargada");
    const link = el.querySelector("a");
    expect(link?.getAttribute("href")).toBe("/");
    expect(link?.textContent).toContain("Crear o continuar partida");
  });
});
