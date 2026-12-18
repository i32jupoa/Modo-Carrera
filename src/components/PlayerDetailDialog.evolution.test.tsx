import React, { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

// ResponsiveContainer no mide en jsdom: se le da un tamaño fijo para que
// recharts pinte de verdad la serie y los marcadores de temporada.
vi.mock("recharts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("recharts")>();
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactElement }) => (
      <div style={{ width: 640, height: 300 }}>
        {React.cloneElement(children, { width: 640, height: 300 } as never)}
      </div>
    ),
  };
});

import { buildEvolution, EvolutionChart } from "./PlayerDetailDialog";
import type { MonthlyStats, SeasonStats } from "@/types/playerStats";

function month(month: number, year: number, ovr: number): MonthlyStats {
  return {
    month,
    year,
    goals: 0,
    assists: 0,
    appearances: 0,
    averageRating: 6,
    mvpCount: 0,
    cleanSheets: 0,
    ovr,
  };
}

const careerSeasons: SeasonStats[] = [
  {
    season: 1,
    teamId: "rma",
    goals: 18,
    assists: 9,
    appearances: 36,
    averageRating: 7.42,
    mvpCount: 4,
    cleanSheets: 0,
    trophies: 1,
    finalOVR: 82,
    startOVR: 80,
    monthlyOvrTenths: [0, 0, 802, 805, 808, 810, 812, 814, 816, 818, 820, 821],
  },
  {
    season: 2,
    teamId: "rma",
    goals: 21,
    assists: 11,
    appearances: 37,
    averageRating: 7.61,
    mvpCount: 6,
    cleanSheets: 0,
    trophies: 2,
    finalOVR: 84,
    startOVR: 82.1,
    monthlyOvrTenths: [0, 0, 823, 826, 829, 831, 833, 835, 837, 838, 840, 841],
  },
];

describe("EvolutionChart con varias temporadas", () => {
  it("pinta la curva acumulada con marcadores de temporada", () => {
    // Temporada 3 en curso (sep-nov 2028): la gráfica no se reinicia.
    const points = buildEvolution(
      [month(8, 2028, 84.3), month(9, 2028, 84.5), month(10, 2028, 84.8)],
      80,
      { careerSeasons, monthIndexBase: 0 },
    );
    expect(points[0].label).toBe("jul 26");
    expect(points.at(-1)?.label).toBe("nov 28");

    const container = document.createElement("div");
    document.body.appendChild(container);
    const root = createRoot(container);
    act(() => {
      root.render(createElement(EvolutionChart, { points, baseOvr: 80 }));
    });
    const text = container.textContent ?? "";
    // Marcadores verticales de cada temporada acumulada.
    expect(text).toContain("2026/27");
    expect(text).toContain("2027/28");
    expect(text).toContain("2028/29");
    // Eje X con meses de temporadas anteriores y de la actual.
    expect(text).toContain("sept 26");
    expect(text).toContain("nov 28");
    // Hay línea pintada (path de recharts), no solo el contenedor.
    expect(container.querySelector(".recharts-line-curve")).not.toBeNull();
    act(() => root.unmount());
    container.remove();
  });
});
