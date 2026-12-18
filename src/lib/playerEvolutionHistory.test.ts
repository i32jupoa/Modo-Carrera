import { describe, expect, it } from "vitest";
import {
  archivePendingMonthlyEvolution,
  archiveSeasonEvolution,
  buildEvolutionPoints,
  monthlyOvrTenthsForSeason,
  seasonLabelForNumber,
  seasonNumberForMonth,
} from "./playerEvolutionHistory";
import { resetPlayerSeasonCounters } from "./season/seasonRolloverCore";
import { compactPlayerStats, expandPlayerStats } from "./statsCompact";
import type { DynamicPlayerStats, MonthlyStats } from "@/types/playerStats";

function month(
  month: number,
  year: number,
  ovr: number,
  patch: Partial<MonthlyStats> = {},
): MonthlyStats {
  return {
    month,
    year,
    goals: 0,
    assists: 0,
    appearances: 0,
    averageRating: 6,
    mvpCount: 0,
    cleanSheets: 0,
    ratingTotal: 0,
    ratingCount: 0,
    ovr,
    ...patch,
  };
}

/** Meses sep-may de la temporada que empieza en `startYear`, subiendo. */
function seasonMonths(startYear: number, fromOvr: number, step = 0.2): MonthlyStats[] {
  const months: MonthlyStats[] = [];
  let ovr = fromOvr;
  for (const [m, y] of [
    [8, startYear],
    [9, startYear],
    [10, startYear],
    [11, startYear],
    [0, startYear + 1],
    [1, startYear + 1],
    [2, startYear + 1],
    [3, startYear + 1],
    [4, startYear + 1],
  ] as const) {
    ovr += step;
    months.push(month(m, y, Number(ovr.toFixed(2)), { appearances: 4, goals: 2, assists: 1 }));
  }
  return months;
}

function dynamic(patch: Partial<DynamicPlayerStats> = {}): DynamicPlayerStats {
  return {
    seasonGoals: 18,
    seasonAssists: 9,
    seasonAppearances: 36,
    seasonMinutes: 3000,
    seasonMVPs: 4,
    seasonCleanSheets: 0,
    seasonAverageRating: 7.42,
    seasonRatingTotal: 267,
    seasonRatingCount: 36,
    seasonTrophies: 1,
    monthlyStats: seasonMonths(2026, 80),
    currentOVR: 82.1,
    baseOVR: 80,
    potentialOVR: 88,
    formHistory: [],
    careerSeasons: [],
    lastProgressionMonth: 4,
    lastProgressionYear: 2027,
    lastProgressionDelta: 0.1,
    lastSeasonEndSeason: 0,
    ...patch,
  };
}

describe("playerEvolutionHistory: temporadas", () => {
  it("mapea número de temporada, etiqueta y mes (0-11, jul-jun)", () => {
    expect(seasonLabelForNumber(1)).toBe("2026/27");
    expect(seasonLabelForNumber(3)).toBe("2028/29");
    expect(seasonNumberForMonth(6, 2026)).toBe(1); // julio 2026
    expect(seasonNumberForMonth(5, 2027)).toBe(1); // junio 2027
    expect(seasonNumberForMonth(6, 2027)).toBe(2); // julio 2027
    expect(seasonNumberForMonth(0, 2028)).toBe(2); // enero 2028
  });

  it("archiva la curva mensual en décimas con cierre en junio", () => {
    const tenths = monthlyOvrTenthsForSeason(seasonMonths(2026, 80), 1, 82.14);
    // jul, ago sin registro; sep-may con punto; jun = media final decimal.
    expect(tenths).toEqual([0, 0, 802, 804, 806, 808, 810, 812, 814, 816, 818, 821]);
  });
});

describe("playerEvolutionHistory: archivo al cerrar temporada", () => {
  it("enriquece el registro del motor con curva y media de arranque", () => {
    const before = dynamic();
    // Lo que deja el motor: registro creado, monthlyStats vacío.
    const after = dynamic({
      monthlyStats: [],
      currentOVR: 82.14,
      careerSeasons: [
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
        },
      ],
    });
    const archived = archiveSeasonEvolution(before, after, 1, "rma");
    const record = archived.careerSeasons[0];
    expect(record.startOVR).toBe(80);
    expect(record.monthlyOvrTenths?.at(-1)).toBe(821);
    expect(record.goals).toBe(18);
    // El registro archivado es compacto frente al monthlyStats completo.
    expect(JSON.stringify(record).length).toBeLessThan(280);
  });

  it("la media de arranque de la temporada 2 es el cierre de la 1", () => {
    const season1 = archiveSeasonEvolution(
      dynamic(),
      dynamic({ monthlyStats: [], currentOVR: 82.14, careerSeasons: [] }),
      1,
      "rma",
    );
    const before2 = dynamic({
      monthlyStats: seasonMonths(2027, 82.14),
      currentOVR: 84,
      careerSeasons: season1.careerSeasons,
    });
    const season2 = archiveSeasonEvolution(
      before2,
      dynamic({ monthlyStats: [], currentOVR: 84.05, careerSeasons: season1.careerSeasons }),
      2,
      "rma",
    );
    expect(season2.careerSeasons.map((r) => r.season)).toEqual([1, 2]);
    expect(season2.careerSeasons[1].startOVR).toBe(82.1);
    expect(season2.careerSeasons[1].monthlyOvrTenths?.at(-1)).toBe(841);
  });

  it("nunca lanza con datos corruptos y conserva lo válido", () => {
    const after = dynamic({
      careerSeasons: [
        { season: 1, finalOVR: 82 } as never,
        { season: "x", finalOVR: Number.NaN } as never,
        null as never,
      ],
    });
    const archived = archiveSeasonEvolution(dynamic(), after, 1, "rma");
    expect(archived.careerSeasons).toHaveLength(1);
    expect(archived.careerSeasons[0].finalOVR).toBe(82);
  });
});

describe("playerEvolutionHistory: rollover sin progresión (anti-bloqueo)", () => {
  it("el reset archiva la temporada antes de vaciar monthlyStats", () => {
    const previous = { dynamicStats: dynamic(), morale: 80, formHistory: [7] };
    const reset = resetPlayerSeasonCounters(
      previous,
      { dynamicStats: undefined } as never,
      "2027-07-01",
    );
    expect(reset.dynamicStats.monthlyStats).toEqual([]);
    expect(reset.dynamicStats.seasonGoals).toBe(0);
    const record = reset.dynamicStats.careerSeasons[0];
    expect(record).toMatchObject({
      season: 1,
      goals: 18,
      assists: 9,
      appearances: 36,
      finalOVR: 82,
      startOVR: 80,
    });
    expect(record.monthlyOvrTenths?.at(-1)).toBe(821);
  });

  it("es idempotente: un segundo reset no duplica ni pierde el historial", () => {
    const first = resetPlayerSeasonCounters({ dynamicStats: dynamic() }, {} as never, "2027-07-01");
    const second = resetPlayerSeasonCounters(first, {} as never, "2028-07-01");
    expect(second.dynamicStats.careerSeasons).toHaveLength(1);
    expect(second.dynamicStats.careerSeasons[0].monthlyOvrTenths).toBeDefined();
  });

  it("archivePendingMonthlyEvolution no toca un historial ya archivado", () => {
    const archived = archiveSeasonEvolution(
      dynamic(),
      dynamic({ monthlyStats: [], careerSeasons: [] }),
      1,
      "rma",
    );
    const pending = archivePendingMonthlyEvolution(
      dynamic({ careerSeasons: archived.careerSeasons }),
    );
    expect(pending).toEqual(archived.careerSeasons);
  });
});

describe("playerEvolutionHistory: gráfica acumulada", () => {
  function threeSeasons() {
    let career = archiveSeasonEvolution(
      dynamic(),
      dynamic({ monthlyStats: [], currentOVR: 82.14, careerSeasons: [] }),
      1,
      "rma",
    ).careerSeasons;
    career = archiveSeasonEvolution(
      dynamic({ monthlyStats: seasonMonths(2027, 82.14), careerSeasons: career }),
      dynamic({ monthlyStats: [], currentOVR: 84.05, careerSeasons: career }),
      2,
      "rma",
    ).careerSeasons;
    // Temporada 3 en curso: sep-nov 2028.
    const current = seasonMonths(2028, 84.05).slice(0, 3);
    return buildEvolutionPoints(current, 80, { careerSeasons: career });
  }

  it("muestra temporadas anteriores y la actual sin reinicio", () => {
    const points = threeSeasons();
    // Sin punto "Inicio" duplicado: el arranque archivado ya es la base.
    expect(points[0]).toMatchObject({ label: "jul 26", ovr: 80 });
    const labels = points.map((p) => p.label);
    expect(labels).toContain("sept 26");
    expect(labels).toContain("jun 27");
    expect(labels).toContain("sept 27");
    expect(labels).toContain("jun 28");
    expect(labels.at(-1)).toBe("nov 28");
    // La curva no vuelve a la media inicial al cambiar de temporada.
    const june27 = points.find((p) => p.label === "jun 27");
    const afterJune = points[points.indexOf(june27!) + 1];
    expect(afterJune.ovr).toBeGreaterThan(81);
    expect(points.at(-1)!.ovr).toBeGreaterThan(points[1].ovr);
  });

  it("marca el inicio de cada temporada y detalla el cierre", () => {
    const points = threeSeasons();
    const markers = points.filter((p) => p.seasonStart).map((p) => p.seasonLabel);
    expect(markers).toEqual(["2026/27", "2027/28", "2028/29"]);
    const close = points.find((p) => p.label === "jun 27");
    expect(close?.detail).toContain("2026/27");
    expect(close?.detail).toContain("18 goles");
  });

  it("save antiguo sin curva: conserva la media final y sigue acumulando", () => {
    const legacy = [
      {
        season: 1,
        teamId: "rma",
        goals: 10,
        assists: 4,
        appearances: 30,
        averageRating: 7.1,
        mvpCount: 2,
        cleanSheets: 0,
        trophies: 0,
        finalOVR: 82,
      },
      {
        season: 2,
        teamId: "rma",
        goals: 14,
        assists: 6,
        appearances: 33,
        averageRating: 7.3,
        mvpCount: 3,
        cleanSheets: 0,
        trophies: 1,
        finalOVR: 84,
      },
    ];
    const points = buildEvolutionPoints(seasonMonths(2028, 84).slice(0, 2), 80, {
      careerSeasons: legacy,
    });
    expect(points.map((p) => [p.label, p.ovr])).toEqual([
      ["Inicio", 80],
      ["jun 27", 82],
      ["jun 28", 84],
      ["sept 28", 84.2],
      ["oct 28", 84.4],
    ]);
    expect(points.filter((p) => p.seasonStart).map((p) => p.seasonLabel)).toEqual([
      "2026/27",
      "2027/28",
      "2028/29",
    ]);
  });

  it("cantera: meses 1-12 con monthIndexBase 1", () => {
    const points = buildEvolutionPoints([month(9, 2026, 70.5)], 70, { monthIndexBase: 1 });
    expect(points.at(-1)?.label).toBe("sept 26");
    const firstTeam = buildEvolutionPoints([month(8, 2026, 70.5)], 70, { monthIndexBase: 0 });
    expect(firstTeam.at(-1)?.label).toBe("sept 26");
  });

  it("sin historial se comporta como antes (inicio + meses actuales)", () => {
    const points = buildEvolutionPoints(seasonMonths(2026, 80).slice(0, 2), 80);
    expect(points.map((p) => p.label)).toEqual(["Inicio", "sept 26", "oct 26"]);
  });
});

describe("playerEvolutionHistory: persistencia compacta", () => {
  it("la curva sobrevive a compactar/expandir el save", () => {
    const archived = archiveSeasonEvolution(
      dynamic(),
      dynamic({ monthlyStats: [], currentOVR: 82.14, careerSeasons: [] }),
      1,
      "rma",
    );
    const stats = { "123": { goals: 0, dynamicStats: archived } };
    const roundtrip = expandPlayerStats(compactPlayerStats(stats as never) as never);
    const restored = (roundtrip["123"] as { dynamicStats: DynamicPlayerStats }).dynamicStats;
    expect(restored.careerSeasons[0].monthlyOvrTenths?.at(-1)).toBe(821);
    expect(restored.careerSeasons[0].startOVR).toBe(80);
  });
});
