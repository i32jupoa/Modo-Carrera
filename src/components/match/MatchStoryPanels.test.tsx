import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  buildMatchFinalStory,
  buildMatchHalftimeStory,
  buildMatchPreviewStory,
} from "@/lib/matchStory";
import {
  MatchFinalStoryPanel,
  MatchHalftimeStoryPanel,
  MatchPreviewStoryPanel,
} from "@/components/match/MatchStoryPanels";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
});

function render(element: React.ReactElement): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(element);
  });
  return container;
}

describe("MatchStoryPanels", () => {
  it("previo: muestra los cuatro bloques en rejilla responsive", () => {
    const story = buildMatchPreviewStory({
      home: { name: "Equipo Alfa", formation: "4-3-3", strength: 78 },
      away: {
        name: "Equipo Beta",
        formation: "4-4-2",
        strength: 84,
        players: [{ name: "Delantero Rival", overall: 89, goals: 14 }],
      },
      userSide: "home",
    });
    const el = render(createElement(MatchPreviewStoryPanel, { story }));
    expect(el.textContent).toContain("Previo");
    expect(el.textContent).toContain("Plan probable");
    expect(el.textContent).toContain("Riesgo principal");
    expect(el.textContent).toContain("Delantero Rival");
    expect(el.textContent).toContain("Clave del duelo");
    expect(el.querySelector(".sm\\:grid-cols-2")).toBeTruthy();
    expect(el.querySelectorAll("[data-story-block]")).toHaveLength(4);
  });

  it("descanso: la recomendación es un botón accionable", () => {
    const story = buildMatchHalftimeStory({
      homeName: "Equipo Alfa",
      awayName: "Equipo Beta",
      homeScore: 0,
      awayScore: 2,
      userSide: "home",
    });
    const onRecommendation = vi.fn();
    const el = render(createElement(MatchHalftimeStoryPanel, { story, onRecommendation }));
    expect(el.textContent).toContain("Qué funcionó");
    expect(el.textContent).toContain("Qué duele");
    expect(el.textContent).toContain("Energía");
    const button = el.querySelector("button");
    expect(button?.textContent).toContain(story.recommendation.actionLabel);
    act(() => {
      button!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(onRecommendation).toHaveBeenCalledWith("substitution");
  });

  it("final: titular, tres claves y momento decisivo", () => {
    const story = buildMatchFinalStory({
      homeName: "Equipo Alfa",
      awayName: "Equipo Beta",
      homeScore: 2,
      awayScore: 1,
      userSide: "home",
      events: [
        { minute: 18, type: "goal", team: "away", scorerName: "Delantero Rival" },
        { minute: 57, type: "goal", team: "home", scorerName: "Extremo Propio" },
        { minute: 89, type: "goal", team: "home", scorerName: "Extremo Propio" },
      ],
    });
    const el = render(createElement(MatchFinalStoryPanel, { story }));
    expect(el.textContent).toContain("Remontada agónica");
    expect(el.textContent).toContain("Momento decisivo");
    expect(el.querySelectorAll("[data-story-block^='key-']")).toHaveLength(3);
  });
});
