/**
 * Consulta previa de un sorteo desde el calendario: antes de la fecha el
 * modal enseña clasificados y fecha, sin revelar grupos ni permitir
 * adelantar la ceremonia.
 */
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

import { DrawCeremonyModal } from "@/components/DrawCeremonyModal";
import type { DrawCeremony } from "@/lib/drawCeremonies";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(currentDate: string, auto = true) {
  const ceremony: DrawCeremony = {
    key: "libertadores-groups",
    comp: "libertadores",
    label: "Sorteo de grupos · Copa Libertadores",
    date: "2026-08-28",
    participants: ["flamengo", "palmeiras", "bocajuniors", "riverplate"],
    userParticipates: false,
    groups: [["flamengo", "palmeiras", "bocajuniors", "riverplate"]],
    note: "Bombos por fuerza.",
  };
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() =>
    root!.render(
      createElement(DrawCeremonyModal, {
        ceremony,
        myTeamId: "equipo-ajeno",
        auto,
        currentDate,
        onClose: () => undefined,
        onComplete: () => undefined,
      }),
    ),
  );
  return container;
}

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe("DrawCeremonyModal anti-spoiler", () => {
  it("antes de la fecha: clasificados y fecha, sin grupos ni botón de sorteo", () => {
    const el = render("2026-08-01");
    expect(el.textContent).toContain("Sorteo pendiente");
    expect(el.textContent).toContain("Bombos por media");
    expect(el.textContent).toContain("Sorteo el");
    expect(el.textContent).not.toContain("Grupo A");
    expect(el.textContent).not.toContain("Realizar sorteo");
  });

  it("tras la fecha, el resultado automático se consulta completo", () => {
    const el = render("2026-08-28");
    expect(el.textContent).toContain("Grupo A");
    expect(el.textContent).toContain("Sorteo completado");
  });
});

describe("DrawCeremonyModal ceremonia", () => {
  function renderCeremony() {
    const ceremony: DrawCeremony = {
      key: "libertadores-groups",
      comp: "libertadores",
      label: "Sorteo de grupos · Copa Libertadores",
      date: "2026-08-28",
      // Duplicado a propósito: no debe salir dos veces en los bombos.
      participants: [
        "flamengo",
        "palmeiras",
        "bocajuniors",
        "riverplate",
        "flamengo",
        "nacional",
        "internacional",
        "colocolo",
        "universitario",
      ],
      userParticipates: true,
      groups: [
        ["flamengo", "bocajuniors", "nacional", "universitario"],
        ["palmeiras", "riverplate", "internacional", "colocolo"],
      ],
      note: "Bombos por media.",
    };
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() =>
      root!.render(
        createElement(DrawCeremonyModal, {
          ceremony,
          myTeamId: "flamengo",
          auto: false,
          currentDate: "2026-08-28",
          onClose: () => undefined,
          onComplete: () => undefined,
        }),
      ),
    );
    return container;
  }

  const buttonByText = (el: HTMLElement, text: string) =>
    [...el.querySelectorAll("button")].find((b) => b.textContent?.includes(text));

  it("bombos con media y sin duplicados, extracción paso a paso y saltar al resultado", () => {
    const el = renderCeremony();
    // Intro: bombos visibles con media junto a cada equipo, sin duplicados.
    expect(el.textContent).toContain("Bombos por media");
    expect(el.textContent).toContain("Bombo 1");
    expect(el.querySelectorAll("[data-pot-team]")).toHaveLength(8);
    expect(el.querySelectorAll("[data-team-media]").length).toBeGreaterThanOrEqual(8);

    act(() => buttonByText(el, "Realizar sorteo")!.click());
    // Primera extracción en grande + progreso 1/2 + pausa automática.
    expect(el.querySelector("[data-extraction-stage]")).toBeTruthy();
    expect(el.textContent).toContain("1 / 2");
    expect(el.querySelector('[role="progressbar"]')?.getAttribute("aria-valuenow")).toBe("1");
    act(() => buttonByText(el, "Pausar")!.click());
    expect(buttonByText(el, "Automático")).toBeTruthy();

    act(() => buttonByText(el, "Saltar al resultado")!.click());
    expect(el.textContent).toContain("2 / 2");
    expect(el.textContent).toContain("Sorteo completado");
    expect(el.textContent).toContain("Grupo B");
    expect(buttonByText(el, "Continuar")).toBeTruthy();
  });

  it("revelar siguiente avanza la extracción y marca tu camino", () => {
    const el = renderCeremony();
    act(() => buttonByText(el, "Realizar sorteo")!.click());
    act(() => buttonByText(el, "Pausar")!.click());
    expect(el.textContent).toContain("Tu camino");
    act(() => buttonByText(el, "Revelar siguiente")!.click());
    expect(el.textContent).toContain("Sorteo completado");
  });
});
