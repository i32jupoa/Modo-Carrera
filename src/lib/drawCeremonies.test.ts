/**
 * Anti-spoiler de sorteos: antes de la fecha solo clasificados/bombos y
 * fecha; el día del sorteo, si el usuario participa y la ceremonia está
 * pendiente, tampoco se ven cruces fuera de la ceremonia; sin usuario el
 * sorteo automático revela al llegar la fecha; save antiguo pasado de fecha
 * sin registro no se oculta retroactivamente.
 */
import { describe, expect, it } from "vitest";
import {
  getCeremonyReveal,
  isDrawFixtureRevealed,
  isDrawRevealed,
  type DrawCeremonySaveLike,
} from "@/lib/drawCeremonies";

describe("isDrawRevealed", () => {
  const date = "2026-08-28";

  it("antes de la fecha no revela, participe o no el usuario", () => {
    expect(isDrawRevealed({ date, currentDate: "2026-08-27", userParticipates: true })).toBe(false);
    expect(isDrawRevealed({ date, currentDate: "2026-08-27", userParticipates: false })).toBe(
      false,
    );
  });

  it("el día del sorteo: con usuario y ceremonia pendiente no revela; sin usuario, automático", () => {
    expect(isDrawRevealed({ date, currentDate: date, userParticipates: true })).toBe(false);
    expect(isDrawRevealed({ date, currentDate: date, userParticipates: false })).toBe(true);
  });

  it("registro completado revela aunque sea el día del sorteo con usuario", () => {
    expect(
      isDrawRevealed({ date, currentDate: date, userParticipates: true, recordDone: true }),
    ).toBe(true);
  });

  it("partidos ya jugados siempre visibles", () => {
    expect(
      isDrawRevealed({ date, currentDate: "2026-08-01", userParticipates: true, hasPlayed: true }),
    ).toBe(true);
  });

  it("save antiguo pasado de fecha sin registro: no ocultar retroactivamente", () => {
    expect(isDrawRevealed({ date, currentDate: "2026-09-15", userParticipates: true })).toBe(true);
  });
});

function ceremonySave(myTeamId: string): DrawCeremonySaveLike {
  return {
    myTeamId,
    currentDate: "2026-07-01",
    libertadores: {
      participants: ["flamengo", "palmeiras", "bocajuniors", "riverplate"],
      groups: [["flamengo", "palmeiras", "bocajuniors", "riverplate"]],
    },
    sudamericana: {
      participants: ["santos", "gremio", "independiente", "racing"],
      groups: [["santos", "gremio", "independiente", "racing"]],
    },
    afc: {
      participants: ["alhilal", "alnassr", "kawasaki", "ulsan"],
      groups: [["alhilal", "alnassr", "kawasaki", "ulsan"]],
    },
    libertadoresFixtures: [
      { homeId: "flamengo", awayId: "palmeiras", round: "Octavos · Ida" },
      { homeId: "bocajuniors", awayId: "riverplate", round: "Octavos · Ida" },
    ],
    sudamericanaFixtures: [{ homeId: "santos", awayId: "gremio", round: "Octavos · Ida" }],
    afcFixtures: [{ homeId: "alhilal", awayId: "alnassr", round: "Octavos · Ida" }],
    faseL: {
      competitions: {
        concacaf: { id: "concacaf", kind: "concacaf", participants: ["toluca", "cruzazul"] },
        "saudi-super": {
          id: "saudi-super",
          kind: "supercup",
          participants: ["alqadsiah", "alahli", "alnassr", "alkholood"],
        },
        "qualifying-ucl": {
          id: "qualifying-ucl",
          kind: "qualifying",
          europeanCompetition: "ucl",
          participants: ["rma", "bar"],
        },
        "qualifying-uel": {
          id: "qualifying-uel",
          kind: "qualifying",
          europeanCompetition: "uel",
          participants: ["sev", "bet"],
        },
        "qualifying-uecl": {
          id: "qualifying-uecl",
          kind: "qualifying",
          europeanCompetition: "uecl",
          participants: ["rso", "vil"],
        },
      },
      fixtures: [
        { homeId: "toluca", awayId: "cruzazul", faseLKind: "concacaf", faseLStage: "r16" },
        {
          homeId: "alqadsiah",
          awayId: "alahli",
          faseLKind: "supercup",
          faseLStage: "sf",
          faseLCompetition: "saudi-super",
        },
        {
          homeId: "alnassr",
          awayId: "alkholood",
          faseLKind: "supercup",
          faseLStage: "sf",
          faseLCompetition: "saudi-super",
        },
        {
          homeId: "rma",
          awayId: "bar",
          faseLKind: "qualifying",
          faseLStage: "qualifying",
          europeanCompetition: "ucl",
        },
        {
          homeId: "sev",
          awayId: "bet",
          faseLKind: "qualifying",
          faseLStage: "qualifying",
          europeanCompetition: "uel",
        },
        {
          homeId: "rso",
          awayId: "vil",
          faseLKind: "qualifying",
          faseLStage: "qualifying",
          europeanCompetition: "uecl",
        },
      ],
    },
  };
}

describe("getCeremonyReveal por competición", () => {
  it.each([
    ["qualifying-ucl", "2026-07-28"],
    ["qualifying-uel", "2026-07-28"],
    ["qualifying-uecl", "2026-07-28"],
    ["concacaf", "2026-08-27"],
    ["libertadores-groups", "2026-08-28"],
    ["afc-groups", "2026-09-03"],
    ["sudamericana-groups", "2026-09-04"],
    ["supercup-saudi", "2026-12-10"],
    ["libertadores-knockout", "2027-02-16"],
    ["afc-knockout", "2027-02-18"],
    ["sudamericana-knockout", "2027-02-23"],
  ] as const)("%s: oculto antes del %s y visible después sin usuario", (key, date) => {
    const save = ceremonySave("equipo-ajeno");
    const before = getCeremonyReveal(save, key, 2026, "2026-07-01");
    expect(before.ceremony?.date).toBe(date);
    expect(before.revealed).toBe(false);
    // Sin usuario: automático al llegar la fecha.
    expect(getCeremonyReveal(save, key, 2026, date).revealed).toBe(true);
  });

  it("con usuario el día del sorteo sigue oculto hasta completar la ceremonia", () => {
    const save = ceremonySave("flamengo");
    expect(getCeremonyReveal(save, "libertadores-groups", 2026, "2026-08-28").revealed).toBe(false);
    save.drawCeremonies = {
      "2026:libertadores-groups": { seasonStartYear: 2026, date: "2026-08-28", done: true },
    };
    expect(getCeremonyReveal(save, "libertadores-groups", 2026, "2026-08-28").revealed).toBe(true);
  });

  it("save antiguo sin registro y fecha pasada: visible", () => {
    const save = ceremonySave("flamengo");
    expect(getCeremonyReveal(save, "libertadores-groups", 2026, "2026-10-01").revealed).toBe(true);
  });
});

describe("isDrawFixtureRevealed (calendario y Central sin spoilers)", () => {
  it("oculta el rival de grupos y clasificatorias antes del sorteo y lo revela después", () => {
    const save = ceremonySave("flamengo");
    const group = {
      homeId: "flamengo",
      awayId: "palmeiras",
      league: "libertadores",
      round: "Grupo A · J1",
    };
    expect(isDrawFixtureRevealed(save, group, 2026, "2026-08-01")).toBe(false);
    expect(isDrawFixtureRevealed(save, group, 2026, "2026-08-28")).toBe(false);
    save.drawCeremonies = {
      "2026:libertadores-groups": { seasonStartYear: 2026, date: "2026-08-28", done: true },
    };
    expect(isDrawFixtureRevealed(save, group, 2026, "2026-08-28")).toBe(true);

    const qualifying = {
      homeId: "rma",
      awayId: "bar",
      faseLKind: "qualifying",
      faseLStage: "qualifying",
      europeanCompetition: "ucl",
    };
    expect(isDrawFixtureRevealed(ceremonySave("rma"), qualifying, 2026, "2026-07-01")).toBe(false);
  });

  it("oculta octavos, Concacaf y semis saudíes hasta su sorteo; liga y jugado se ven", () => {
    const save = ceremonySave("flamengo");
    expect(
      isDrawFixtureRevealed(
        save,
        { homeId: "flamengo", awayId: "palmeiras", league: "libertadores", round: "Octavos · Ida" },
        2026,
        "2027-01-15",
      ),
    ).toBe(false);
    expect(
      isDrawFixtureRevealed(
        ceremonySave("toluca"),
        { homeId: "toluca", awayId: "cruzazul", faseLKind: "concacaf", faseLStage: "r16" },
        2026,
        "2026-08-01",
      ),
    ).toBe(false);
    expect(
      isDrawFixtureRevealed(
        ceremonySave("alqadsiah"),
        {
          homeId: "alqadsiah",
          awayId: "alahli",
          faseLKind: "supercup",
          faseLStage: "sf",
          faseLCompetition: "saudi-super",
        },
        2026,
        "2026-11-01",
      ),
    ).toBe(false);
    expect(
      isDrawFixtureRevealed(
        save,
        { homeId: "flamengo", awayId: "palmeiras", league: "brasileirao", round: "Jornada 1" },
        2026,
        "2026-07-01",
      ),
    ).toBe(true);
    expect(
      isDrawFixtureRevealed(
        save,
        {
          homeId: "flamengo",
          awayId: "palmeiras",
          league: "libertadores",
          round: "Grupo A · J1",
          result: { homeGoals: 2, awayGoals: 1 },
        },
        2026,
        "2026-08-01",
      ),
    ).toBe(true);
  });
});
