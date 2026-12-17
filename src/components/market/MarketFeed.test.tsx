/**
 * Actualidad del mercado: con filtro externo de año/ventana se enseña el
 * periodo elegido, el resumen es del periodo y no se recorta a las 60
 * operaciones recientes de toda la partida.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

vi.mock("@/store/playersStore", () => ({
  formatEuro: (value: number) => `${Math.round(value / 1_000_000)}M €`,
  fcPlayerById: () => undefined,
}));

vi.mock("@/lib/transfers", () => ({
  describeTransfer: (record: { playerName: string }) => record.playerName,
  getPlayer: () => null,
}));

import { MarketFeed } from "@/components/market/MarketFeed";
import type { TransferRecord } from "@/lib/transfers";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function cleanup() {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
}

afterEach(cleanup);

function record(index: number): TransferRecord {
  return {
    id: `fichaje-${index}`,
    date: "2026-07-15",
    playerId: `jugador-${index}`,
    playerName: `Fichaje ${index}`,
    fromClubId: "rma",
    toClubId: "bar",
    fee: 5_000_000,
    wage: 1_000_000,
    type: "permanent",
    clauses: {},
  } as TransferRecord;
}

describe("MarketFeed · Actualidad con periodo filtrado", () => {
  it("enseña «Verano 2026», resumen del periodo y más de 60 operaciones", () => {
    const history = Array.from({ length: 80 }, (_, index) => record(index));
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root!.render(
        createElement(MarketFeed, {
          rumors: [],
          history,
          summary: {
            total: 80,
            totalFees: 400_000_000,
            permanent: 80,
            loans: 0,
            frees: 0,
            averageFee: 5_000_000,
            record: history[0],
          },
          periodLabel: "Verano 2026",
          externalFilterActive: true,
        }),
      ),
    );
    expect(container.textContent).toContain("Todas las ligas · Verano 2026");
    expect(container.querySelectorAll(".mk-deals-list li")).toHaveLength(80);
  });

  it("sin operaciones en el periodo lo dice con el periodo", () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root!.render(
        createElement(MarketFeed, {
          rumors: [],
          history: [],
          summary: null,
          periodLabel: "Invierno 2026",
          externalFilterActive: true,
        }),
      ),
    );
    expect(container.textContent).toContain("Sin operaciones cerradas en invierno 2026");
  });
});
