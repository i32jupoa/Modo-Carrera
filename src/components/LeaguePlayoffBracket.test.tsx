/**
 * Playoffs de liga como Champions (2026-12-16): cuadro legible por ronda,
 * partido jugado clicable con el detalle compartido (MatchStatsModal) y
 * partido por jugar con previa (fecha, ronda, global/serie, forma y botón
 * de jugar si es del usuario). Casos: MLS (serie al mejor de 3), Argentina
 * (eliminatoria ida/vuelta) y Championship (playoff de ascenso europeo).
 */
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { LeaguePlayoffBracket, type PlayoffTieView } from "@/components/LeaguePlayoffBracket";
import type { Fixture } from "@/lib/season";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  document.body.innerHTML = "";
  root = null;
  container = null;
});

function playedResult(homeGoals: number, awayGoals: number) {
  return {
    homeGoals,
    awayGoals,
    events: [
      {
        type: "goal",
        team: "home",
        minute: 23,
        scorerId: "p1",
        scorerName: "Goleador Local",
        assistId: "p2",
        assistName: "Asistente Local",
      },
    ],
    cards: [],
    injuries: [],
    xgHome: 1.4,
    xgAway: 0.8,
  } as never;
}

const mlsTie: PlayoffTieView = {
  tieId: "mls-r1-1",
  label: "Primera ronda (mejor de 3)",
  winnerId: null,
  fixtures: [
    {
      id: "mls-r1-1-g1",
      competition: "league",
      league: "mls",
      matchday: 35,
      date: "2027-05-08",
      homeId: "intermiamicf",
      awayId: "lafc",
      phaseLabel: "Primera ronda (mejor de 3)",
      leaguePlayoff: {
        kind: "mls-playoff",
        stage: "round-one",
        tieId: "mls-r1-1",
        leg: 1,
        homeSeed: 1,
        awaySeed: 8,
      },
      result: playedResult(2, 1),
    } as Fixture,
    {
      id: "mls-r1-1-g2",
      competition: "league",
      league: "mls",
      matchday: 36,
      date: "2027-05-15",
      homeId: "lafc",
      awayId: "intermiamicf",
      phaseLabel: "Primera ronda (mejor de 3)",
      leaguePlayoff: {
        kind: "mls-playoff",
        stage: "round-one",
        tieId: "mls-r1-1",
        leg: 2,
        homeSeed: 8,
        awaySeed: 1,
      },
    } as Fixture,
  ],
};

const argentinaTie: PlayoffTieView = {
  tieId: "arg-sf-1",
  label: "Clausura · Semifinales",
  winnerId: null,
  fixtures: [
    {
      id: "arg-sf-1-l1",
      competition: "league",
      league: "argentina",
      matchday: 20,
      date: "2027-05-20",
      homeId: "riverplate",
      awayId: "bocajuniors",
      phaseLabel: "Clausura · Semifinales",
      leaguePlayoff: {
        kind: "short-playoff",
        stage: "semifinal",
        tieId: "arg-sf-1",
        leg: 1,
        homeSeed: 1,
        awaySeed: 4,
      },
      result: playedResult(1, 0),
    } as Fixture,
    {
      id: "arg-sf-1-l2",
      competition: "league",
      league: "argentina",
      matchday: 21,
      date: "2027-05-27",
      homeId: "bocajuniors",
      awayId: "riverplate",
      phaseLabel: "Clausura · Semifinales",
      leaguePlayoff: {
        kind: "short-playoff",
        stage: "semifinal",
        tieId: "arg-sf-1",
        leg: 2,
        homeSeed: 4,
        awaySeed: 1,
      },
    } as Fixture,
  ],
};

const championshipTie: PlayoffTieView = {
  tieId: "eng-ch-sf-1",
  label: "Playoff de ascenso Championship · Semifinal",
  winnerId: "sunderland",
  fixtures: [
    {
      id: "eng-ch-sf-1-l1",
      competition: "cup",
      league: "championship",
      matchday: 47,
      round: "Playoff de ascenso Championship · Semifinal · Ida",
      date: "2027-05-10",
      homeId: "sunderland",
      awayId: "leedsutd",
      promotionPlayoff: {
        country: "Inglaterra",
        seasonStartYear: 2026,
        tieId: "eng-ch-sf-1",
        stage: "promotion",
        leg: 1,
        homeSeed: 6,
        awaySeed: 3,
        hostLeague: "championship",
      },
      result: playedResult(2, 0),
    } as Fixture,
    {
      id: "eng-ch-sf-1-l2",
      competition: "cup",
      league: "championship",
      matchday: 48,
      round: "Playoff de ascenso Championship · Semifinal · Vuelta",
      date: "2027-05-14",
      homeId: "leedsutd",
      awayId: "sunderland",
      promotionPlayoff: {
        country: "Inglaterra",
        seasonStartYear: 2026,
        tieId: "eng-ch-sf-1",
        stage: "promotion",
        leg: 2,
        homeSeed: 3,
        awaySeed: 6,
        hostLeague: "championship",
      },
      result: playedResult(1, 1),
    } as Fixture,
  ],
};

function renderBracket(ties: PlayoffTieView[], myTeamId?: string) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  const formFixtures = ties.flatMap((tie) => tie.fixtures);
  act(() => {
    root!.render(createElement(LeaguePlayoffBracket, { ties, myTeamId, formFixtures }));
  });
  return container;
}

function clickButton(labelPart: string) {
  const button = [...document.querySelectorAll("button")].find((candidate) =>
    (candidate.getAttribute("aria-label") ?? "").includes(labelPart),
  );
  expect(button, `botón «${labelPart}»`).toBeTruthy();
  act(() => {
    button!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

describe("LeaguePlayoffBracket", () => {
  it("MLS: cuadro por ronda, serie al mejor de 3 y goleadores en la tarjeta", () => {
    const el = renderBracket([mlsTie], "intermiamicf");
    const text = el.textContent ?? "";
    expect(text).toContain("Primera ronda (mejor de 3)");
    expect(text).toContain("Serie al mejor de 3");
    expect(text).toContain("Partido 1");
    expect(text).toContain("Partido 2");
    expect(text).toContain("Goleador Local 23'");
    expect(text).toContain("Tu partido");
    // Escudos presentes y contenidos en la tarjeta.
    expect(el.querySelectorAll("img.team-logo").length).toBeGreaterThanOrEqual(4);
  });

  it("MLS: el partido jugado abre el detalle Champions y el pendiente la previa con serie y botón de jugar", () => {
    renderBracket([mlsTie], "intermiamicf");
    clickButton("Ver detalle");
    let text = document.body.textContent ?? "";
    expect(text).toContain("Estadísticas");
    expect(text).toContain("Resumen");
    expect(text).toContain("Crónica");
    expect(text).toContain("Alineaciones");

    // Cerrar y abrir la previa del partido 2 (del usuario).
    const close = [...document.querySelectorAll("button")].find((b) =>
      (b.textContent ?? "").includes("Close"),
    );
    if (close) act(() => close.dispatchEvent(new MouseEvent("click", { bubbles: true })));
    clickButton("Ver previa");
    text = document.body.textContent ?? "";
    expect(text).toContain("Previa del partido");
    expect(text).toContain("Partido 2");
    expect(text).toContain("Serie:");
    expect(text).toContain("al mejor de 3");
    expect(text).toContain("Jugar desde el calendario");
  });

  it("Argentina: global ida/vuelta y previa sin botón si no es del usuario", () => {
    const el = renderBracket([argentinaTie], "intermiamicf");
    const text = el.textContent ?? "";
    expect(text).toContain("Clausura · Semifinales");
    expect(text).toContain("Global · ida y vuelta");
    expect(text).toContain("Ida");
    expect(text).toContain("Vuelta");
    clickButton("Ver previa");
    const body = document.body.textContent ?? "";
    expect(body).toContain("Global provisional:");
    expect(body).toContain("Ida:");
    expect(body).not.toContain("Jugar desde el calendario");
  });

  it("Championship: playoff de ascenso con ganador y detalle clicable", () => {
    const el = renderBracket([championshipTie]);
    const text = el.textContent ?? "";
    expect(text).toContain("Playoff de ascenso Championship · Semifinal");
    expect(text).toContain("Pasa Sunderland");
    clickButton("Ver detalle");
    expect(document.body.textContent ?? "").toContain("Estadísticas");
  });
});
