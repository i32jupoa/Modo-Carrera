/**
 * Fase L: integración del avance diario con un save sembrado —
 * partidos evaluados una sola vez, entrenamiento semanal aplicado,
 * pasado ignorado y save antiguo en ultimátum sin despido retroactivo.
 */
import { describe, expect, it } from "vitest";
import { applyClubLifeDaily, type ClubLifeSaveLike } from "./clubLifeRuntime";
import { createClubLife, type ClubLifeState } from "./clubLife";

function fakeSave(clubLife: ClubLifeState, fixtures: unknown[]): ClubLifeSaveLike {
  return {
    myTeamId: "rma",
    myLeague: "laliga",
    season: "2026/27",
    currentDate: "2026-09-21",
    teamLeagueOverrides: {},
    fixtures: { laliga: fixtures },
    cupFixtures: { laliga: [] },
    standings: {
      laliga: [
        {
          teamId: "rma",
          played: 3,
          won: 3,
          drawn: 0,
          lost: 0,
          gf: 7,
          ga: 1,
          gd: 6,
          points: 9,
          position: 1,
        },
        {
          teamId: "bar",
          played: 3,
          won: 1,
          drawn: 0,
          lost: 2,
          gf: 3,
          ga: 5,
          gd: -2,
          points: 3,
          position: 2,
        },
      ],
    },
    seasonNotifications: [],
    clubLife,
  } as unknown as ClubLifeSaveLike;
}

const WINS = [
  {
    id: "f1",
    date: "2026-09-05",
    homeId: "rma",
    awayId: "bar",
    result: { homeGoals: 2, awayGoals: 0 },
  },
  {
    id: "f2",
    date: "2026-09-12",
    homeId: "bar",
    awayId: "rma",
    result: { homeGoals: 1, awayGoals: 3 },
  },
  {
    id: "f3",
    date: "2026-09-19",
    homeId: "rma",
    awayId: "bar",
    result: { homeGoals: 2, awayGoals: 0 },
  },
];

describe("applyClubLifeDaily (Fase L)", () => {
  it("evalúa los partidos una vez, sube la confianza y aplica el entrenamiento", () => {
    const clubLife = createClubLife({ teamId: "rma", season: "2026/27", date: "2026-07-01" });
    const next = applyClubLifeDaily(fakeSave(clubLife, WINS), "2026-09-21");
    expect(next.clubLife!.matchesAtClub).toBe(3);
    expect(next.clubLife!.confidence).toBeGreaterThan(60);
    expect(next.clubLife!.history.some((h) => h.reason.includes("Victoria"))).toBe(true);
    expect(next.clubLife!.training.lastAppliedWeek).toBe("2026-09-21");
    // Reprocesar el mismo día no duplica ni partidos ni entrenamiento.
    const again = applyClubLifeDaily(next, "2026-09-21");
    expect(again.clubLife!.matchesAtClub).toBe(3);
    expect(again.clubLife!.confidence).toBe(next.clubLife!.confidence);
  });

  it("ignora los partidos anteriores a la creación del estado (save antiguo)", () => {
    const created = createClubLife({ teamId: "rma", season: "2026/27", date: "2026-09-20" });
    // Enfoque físico para aislar: el táctico sumaría +1 de confianza.
    const clubLife = { ...created, training: { ...created.training, focus: "fisico" as const } };
    const next = applyClubLifeDaily(fakeSave(clubLife, WINS), "2026-09-21");
    expect(next.clubLife!.matchesAtClub).toBe(0);
    expect(next.clubLife!.confidence).toBe(60);
  });

  it("save antiguo en ultimátum: sigue en su club, sin despido ni ofertas", () => {
    const clubLife = {
      ...createClubLife({ teamId: "rma", season: "2026/27", date: "2026-07-01" }),
      confidence: 18,
      matchesAtClub: 20,
      status: "ultimatum",
      ultimatumMatchesLeft: 1,
      offers: [{ id: "o1", teamId: "bar", teamName: "FC Barcelona" }],
    } as unknown as ClubLifeState;
    const loss = [
      {
        id: "f9",
        date: "2026-09-19",
        homeId: "rma",
        awayId: "bar",
        result: { homeGoals: 0, awayGoals: 2 },
      },
    ];
    const next = applyClubLifeDaily(fakeSave(clubLife, loss), "2026-09-21");
    expect(next.myTeamId).toBe("rma");
    expect(next.clubLife!.teamId).toBe("rma");
    expect(next.clubLife).not.toHaveProperty("status");
    expect(next.clubLife).not.toHaveProperty("offers");
    const messages = (next.seasonNotifications ?? []).map((n) => n.message).join(" ");
    expect(messages).not.toContain("despedido");
    expect(messages).not.toContain("Oferta de");
  });
});
