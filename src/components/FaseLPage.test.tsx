/**
 * Anti-spoiler en FaseLPage: Concacaf y supercopas española y saudí enseñan
 * clasificados y fecha antes de su sorteo; los cruces solo después.
 * Además: cuadro completo de la Intercontinental (todas las rondas,
 * también las futuras) y filtro por país en Supercopas.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const mock = vi.hoisted(() => ({
  save: null as Record<string, unknown> | null,
  currentDate: "2026-07-01",
}));

vi.mock("@/lib/store", () => ({
  loadSave: () => mock.save,
  saveSave: vi.fn(() => true),
  initializeFaseLCompetitions: vi.fn((save: unknown) => save),
}));

vi.mock("@/store/playersStore", () => ({
  usePlayersStore: (selector: (s: { currentDate: string }) => unknown) =>
    selector({ currentDate: mock.currentDate }),
}));

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
}));

vi.mock("@/components/MatchStatsModal", () => ({
  MatchStatsModal: ({ fixture }: { fixture: { id: string } }) => (
    <div data-match-detail={fixture.id}>Detalle {fixture.id}</div>
  ),
}));

import { FaseLPage } from "@/components/FaseLPage";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(kind: "concacaf" | "supercup" | "clubworld") {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(createElement(FaseLPage, { kind })));
  return container;
}

function cleanup() {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
}

function fakeSave() {
  return {
    myTeamId: "equipo-ajeno",
    season: "2026/27",
    faseL: {
      seasonStartYear: 2026,
      qualifyingFinalized: false,
      prizesAwarded: [],
      competitions: {
        concacaf: {
          id: "concacaf",
          name: "Concacaf Champions Cup",
          kind: "concacaf",
          participants: ["toluca", "cruzazul"],
          champion: null,
          phase: "r16",
        },
        "saudi-super": {
          id: "saudi-super",
          name: "Supercopa de Arabia Saudí",
          kind: "supercup",
          leagueId: "roshnsaudileague",
          participants: ["alqadsiah", "alahli", "alnassr", "alkholood"],
          champion: null,
          phase: "sf",
        },
        // Sin leagueId a propósito: save antiguo, el país sale de la
        // definición de la supercopa.
        "supercopa-es": {
          id: "supercopa-es",
          name: "Supercopa de España",
          kind: "supercup",
          participants: ["bar", "rma"],
          champion: null,
          phase: "final",
        },
        "community-shield": {
          id: "community-shield",
          name: "Community Shield",
          kind: "supercup",
          leagueId: "premier",
          participants: ["ars", "mci"],
          champion: null,
          phase: "final",
        },
        clubworld: {
          id: "clubworld",
          name: "Intercontinental",
          kind: "clubworld",
          participants: ["psg", "palmeiras", "toluca", "mamelodisundowns", "alahli", "aucklandfc"],
          champion: null,
          phase: "aap",
          intercontinentalSlots: {
            uefa: "psg",
            conmebol: "palmeiras",
            concacaf: "toluca",
            caf: "mamelodisundowns",
            afc: "alahli",
            ofc: "aucklandfc",
          },
        },
      },
      fixtures: [
        {
          id: "concacaf-r16-1",
          faseLKind: "concacaf",
          faseLCompetition: "concacaf",
          faseLStage: "r16",
          round: "Octavos · Ida",
          date: "2026-09-15",
          homeId: "toluca",
          awayId: "cruzazul",
        },
        {
          id: "saudi-sf-1",
          faseLKind: "supercup",
          faseLCompetition: "saudi-super",
          faseLStage: "sf",
          round: "Semifinal",
          date: "2026-12-20",
          homeId: "alqadsiah",
          awayId: "alahli",
        },
        {
          id: "saudi-sf-2",
          faseLKind: "supercup",
          faseLCompetition: "saudi-super",
          faseLStage: "sf",
          round: "Semifinal",
          date: "2026-12-21",
          homeId: "alnassr",
          awayId: "alkholood",
        },
        {
          id: "supercopa-es-final",
          faseLKind: "supercup",
          faseLCompetition: "supercopa-es",
          faseLStage: "final",
          round: "Final",
          date: "2027-02-06",
          homeId: "bar",
          awayId: "rma",
        },
        {
          id: "community-shield-final",
          faseLKind: "supercup",
          faseLCompetition: "community-shield",
          faseLStage: "final",
          round: "Final",
          date: "2026-08-09",
          homeId: "ars",
          awayId: "mci",
        },
        // Solo existe el fixture de la primera ronda: el resto del cuadro
        // (segunda ronda, Challenger, final) aún no se ha generado.
        {
          id: "clubworld-aap-1",
          faseLKind: "clubworld",
          faseLCompetition: "clubworld",
          faseLStage: "aap",
          round: "Play-off African-Asian-Pacific",
          date: "2026-09-17",
          homeId: "alahli",
          awayId: "aucklandfc",
        },
      ],
    },
  };
}

beforeEach(() => {
  mock.save = fakeSave();
  mock.currentDate = "2026-07-01";
});

afterEach(cleanup);

describe("FaseLPage anti-spoiler", () => {
  it("Concacaf antes del sorteo: clasificados y fecha, sin cruces", () => {
    const el = render("concacaf");
    expect(el.textContent).toContain("Clasificados · Concacaf Champions Cup");
    expect(el.textContent).toContain("Sorteo el");
    expect(el.textContent).not.toContain("Octavos · Ida");
    expect(el.querySelectorAll("[data-predraw-team]")).toHaveLength(2);
  });

  it("Concacaf tras la fecha sin usuario: cruces visibles (automático)", () => {
    mock.currentDate = "2026-08-27";
    const el = render("concacaf");
    expect(el.textContent).toContain("Octavos · Ida");
  });

  it("supercopa saudí antes del sorteo de semifinales: clasificados y fecha, sin cruces", () => {
    mock.currentDate = "2026-12-01";
    const el = render("supercup");
    expect(el.textContent).toContain("Clasificados · Supercopa de Arabia Saudí");
    expect(el.textContent).toContain("Sorteo el");
    expect(el.textContent).not.toContain("Semifinal");
    expect(el.querySelectorAll("[data-predraw-team]")).toHaveLength(4);
  });

  it("supercopa saudí tras la fecha sin usuario: semifinales visibles", () => {
    mock.currentDate = "2026-12-10";
    const el = render("supercup");
    expect(el.textContent).toContain("Semifinal");
  });

  it("Supercopa de España: semis ocultas antes de su sorteo y visibles tras él", () => {
    const save = fakeSave() as any;
    save.faseL.competitions["supercopa-es"] = {
      id: "supercopa-es",
      name: "Supercopa de España",
      kind: "supercup",
      leagueId: "laliga",
      participants: ["bar", "atm", "rso", "rma"],
      champion: null,
      phase: "sf",
    };
    save.faseL.fixtures = save.faseL.fixtures.filter(
      (fixture: any) => fixture.faseLCompetition !== "supercopa-es",
    );
    save.faseL.fixtures.push(
      {
        id: "supercopa-es-sf-1",
        faseLKind: "supercup",
        faseLCompetition: "supercopa-es",
        faseLStage: "sf",
        round: "Semifinales",
        date: "2027-02-02",
        homeId: "bar",
        awayId: "rma",
      },
      {
        id: "supercopa-es-sf-2",
        faseLKind: "supercup",
        faseLCompetition: "supercopa-es",
        faseLStage: "sf",
        round: "Semifinales",
        date: "2027-02-03",
        homeId: "atm",
        awayId: "rso",
      },
    );
    mock.save = save;

    mock.currentDate = "2027-01-01";
    let el = render("supercup");
    let section = el.querySelector("[data-competition-section='supercopa-es']");
    expect(section?.textContent).toContain("Clasificados · Supercopa de España");
    expect(section?.textContent).toContain("Sorteo el");
    expect(section?.textContent).not.toContain("Semifinales");
    expect(section?.querySelectorAll("[data-predraw-team]")).toHaveLength(4);

    cleanup();
    // Sin usuario el sorteo del 15 de enero es automático: cruces visibles.
    mock.currentDate = "2027-01-15";
    el = render("supercup");
    section = el.querySelector("[data-competition-section='supercopa-es']");
    expect(section?.textContent).toContain("Semifinales");
    expect(section?.textContent).not.toContain("Clasificados · Supercopa de España");
  });
});

describe("FaseLPage Intercontinental: todas las rondas", () => {
  it("cuadro completo de 6 aunque solo exista el fixture de la primera ronda", () => {
    const el = render("clubworld");
    const stages = [...el.querySelectorAll("[data-round-section]")].map((node) =>
      node.getAttribute("data-round-section"),
    );
    expect(stages).toEqual(["aap", "second", "challenger", "final"]);
    // Pestañas de cada ronda + «Todas las rondas».
    expect(el.querySelectorAll("[data-round-tab]")).toHaveLength(5);
    expect(el.textContent).toContain("Todas las rondas");
    // Llaves futuras con nombre propio y plazas por decidir.
    expect(el.textContent).toContain("Segunda ronda African-Asian-Pacific");
    expect(el.textContent).toContain("Derby of the Americas");
    expect(el.textContent).toContain("Challenger Cup");
    expect(el.textContent).toContain("Ganador de la Challenger Cup");
    expect(el.textContent).toContain("Paris SG");
    // Segunda ronda (2) + Challenger + final, sin fixture todavía.
    expect(el.querySelectorAll("[data-placeholder-tie]")).toHaveLength(4);
  });

  it("el partido generado es clicable y abre el detalle", () => {
    const el = render("clubworld");
    const button = [...el.querySelectorAll("button")].find((node) =>
      node.getAttribute("aria-label")?.includes("Ver previa"),
    );
    expect(button).toBeTruthy();
    act(() => button!.click());
    expect(el.querySelector("[data-match-detail='clubworld-aap-1']")).toBeTruthy();
  });

  it("la pestaña de una ronda deja solo esa ronda", () => {
    const el = render("clubworld");
    const tab = el.querySelector<HTMLButtonElement>("[data-round-tab='final']");
    expect(tab).toBeTruthy();
    act(() => tab!.click());
    const stages = [...el.querySelectorAll("[data-round-section]")].map((node) =>
      node.getAttribute("data-round-section"),
    );
    expect(stages).toEqual(["final"]);
    expect(el.textContent).toContain("Ganador de la Challenger Cup");
  });

  it("save antiguo de 8: cuartos, semifinales y final", () => {
    const save = fakeSave() as any;
    save.faseL.competitions.clubworld = {
      id: "clubworld",
      name: "Intercontinental",
      kind: "clubworld",
      participants: [
        "psg",
        "palmeiras",
        "toluca",
        "mamelodisundowns",
        "alahli",
        "aucklandfc",
        "bar",
        "rma",
      ],
      champion: null,
      phase: "qf",
    };
    save.faseL.fixtures = save.faseL.fixtures.filter(
      (fixture: any) => fixture.faseLCompetition !== "clubworld",
    );
    save.faseL.fixtures.push({
      id: "clubworld-qf-1",
      faseLKind: "clubworld",
      faseLCompetition: "clubworld",
      faseLStage: "qf",
      round: "Cuartos",
      date: "2026-12-01",
      homeId: "psg",
      awayId: "palmeiras",
    });
    mock.save = save;
    const el = render("clubworld");
    const stages = [...el.querySelectorAll("[data-round-section]")].map((node) =>
      node.getAttribute("data-round-section"),
    );
    expect(stages).toEqual(["qf", "sf", "final"]);
    expect(el.textContent).toContain("Cuartos");
    expect(el.textContent).toContain("Semifinales");
    expect(el.textContent).toContain("Ganador semifinal 1");
  });

  it("sin participantes: estado vacío claro", () => {
    const save = fakeSave() as any;
    save.faseL.competitions.clubworld.participants = [];
    delete save.faseL.competitions.clubworld.intercontinentalSlots;
    save.faseL.fixtures = save.faseL.fixtures.filter(
      (fixture: any) => fixture.faseLCompetition !== "clubworld",
    );
    mock.save = save;
    const el = render("clubworld");
    expect(el.textContent).toContain("Todavía no hay participantes");
    expect(el.querySelectorAll("[data-round-section]")).toHaveLength(0);
  });
});

describe("FaseLPage Supercopas: filtro por país", () => {
  it("«Todas» por defecto y elegir España deja solo la española", () => {
    mock.currentDate = "2026-12-10";
    const el = render("supercup");
    const sections = () =>
      [...el.querySelectorAll("[data-competition-section]")].map((node) =>
        node.getAttribute("data-competition-section"),
      );
    // Orden de definiciones: España, Inglaterra, Arabia Saudí.
    expect(sections()).toEqual(["supercopa-es", "community-shield", "saudi-super"]);
    const filterButton = el.querySelector<HTMLButtonElement>("[data-country-filter-button]");
    expect(filterButton?.textContent).toContain("Todas");

    act(() => filterButton!.click());
    const options = [...el.querySelectorAll("[data-country-option]")].map((node) =>
      node.getAttribute("data-country-option"),
    );
    expect(options).toEqual(["Todas", "España", "Inglaterra", "Arabia Saudí"]);

    const spain = el.querySelector<HTMLButtonElement>("[data-country-option='España']");
    act(() => spain!.click());
    expect(sections()).toEqual(["supercopa-es"]);
    expect(el.textContent).toContain("Supercopa de España");
    expect(el.textContent).not.toContain("Community Shield");
    expect(el.querySelector("[data-country-filter-button]")?.textContent).toContain("España");

    // Volver a «Todas» restaura la lista completa.
    act(() => el.querySelector<HTMLButtonElement>("[data-country-filter-button]")!.click());
    act(() => el.querySelector<HTMLButtonElement>("[data-country-option='Todas']")!.click());
    expect(sections()).toEqual(["supercopa-es", "community-shield", "saudi-super"]);
  });
});
