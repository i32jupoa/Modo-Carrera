/**
 * Panel «Vida del club» en Central: confianza informativa sin despido,
 * prensa y entrenamiento. Save antiguo despedido se pinta en su club.
 *   npx vitest run src/components/clubLife/ClubLifePanel.test.tsx
 */
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
import { ClubLifePanel } from "./ClubLifePanel";
import { createClubLife, type ClubLifeState } from "@/lib/clubLife";
import type { SaveGame } from "@/lib/store";

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function render(save: SaveGame, onSaveChange?: (next: SaveGame) => void): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(createElement(ClubLifePanel, { save, onSaveChange }));
  });
  return container;
}

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
});

function seededSave(clubLife: ClubLifeState): SaveGame {
  return {
    myTeamId: "mi-club",
    myLeague: "laliga",
    season: "2026/27",
    currentDate: "2026-11-03",
    clubLife,
  } as unknown as SaveGame;
}

describe("ClubLifePanel (Fase L)", () => {
  it("pinta confianza informativa, historial, prensa y entrenamiento sin ofertas", () => {
    const clubLife = {
      ...createClubLife({ teamId: "mi-club", season: "2026/27", date: "2026-07-01" }),
      confidence: 20,
      status: "ultimatum",
      ultimatumMatchesLeft: 2,
      offers: [
        {
          id: "oferta-1",
          teamId: "otro-club",
          teamName: "Otro Club",
          league: "laliga",
          rating: 84,
          date: "2026-11-02",
          expiresDate: "2026-11-23",
          reason: "Otro Club sigue tu temporada.",
          whileSacked: false,
        },
      ],
      history: [
        {
          date: "2026-11-01",
          delta: -6,
          confidence: 20,
          reason: "Derrota 0-2 ante Rival FC (liga, rival de nivel similar) (-6).",
        },
      ],
      pressPending: {
        id: "prensa-1",
        date: "2026-11-03",
        expiresDate: "2026-11-08",
        context: "derrota",
        question: "¿Qué explicación le da a la afición?",
        options: [
          {
            tone: "autocritico",
            label: "«Entiendo la exigencia.»",
            hint: "La directiva lo valora.",
          },
          { tone: "ambicioso", label: "«Sé lo que hago.»", hint: "La afición aplaude." },
        ],
      },
    } as unknown as ClubLifeState;
    const el = render(seededSave(clubLife));
    const text = el.textContent ?? "";
    expect(text).toContain("Vida del club");
    expect(text).toContain("Tu club, toda la carrera");
    expect(text).toContain("no puede echarte ni moverte de club");
    expect(text).toContain("20/100");
    expect(text).toContain("Derrota 0-2 ante Rival FC");
    expect(text).not.toContain("Otro Club");
    expect(text).not.toContain("Aceptar oferta");
    expect(text).not.toContain("Ultimátum");
    expect(text).toContain("¿Qué explicación le da a la afición?");
    expect(text).toContain("Entrenamiento semanal");
    expect(text).toContain("Físico");
    expect(text).toContain("Descanso");
  });

  it("responder a la prensa y elegir entrenamiento persiste el cambio", () => {
    const clubLife: ClubLifeState = {
      ...createClubLife({ teamId: "mi-club", season: "2026/27", date: "2026-07-01" }),
      pressPending: {
        id: "prensa-1",
        date: "2026-11-03",
        expiresDate: "2026-11-08",
        context: "derrota",
        question: "Derrota dura. ¿Qué explicación le da a la afición?",
        options: [
          { tone: "autocritico", label: "«Lo asumo.»", hint: "Das la cara." },
          { tone: "protector", label: "«Perdemos todos.»", hint: "Proteges al grupo." },
        ],
      },
    };
    const changes: SaveGame[] = [];
    const el = render(seededSave(clubLife), (next) => changes.push(next));
    const buttons = [...el.querySelectorAll("button")];
    const pressButton = buttons.find((b) => b.textContent?.includes("Lo asumo"));
    expect(pressButton).toBeTruthy();
    act(() => pressButton!.click());
    expect(changes).toHaveLength(1);
    expect(changes[0].clubLife?.pressPending).toBeNull();
    expect(changes[0].clubLife?.pressLastResult?.tone).toBe("autocritico");
    expect(changes[0].clubLife?.confidence).toBeGreaterThan(clubLife.confidence);

    const trainingButton = buttons.find((b) => b.textContent?.includes("Físico"));
    act(() => trainingButton!.click());
    expect(changes).toHaveLength(2);
    expect(changes[1].clubLife?.training.focus).toBe("fisico");
  });

  it("save antiguo despedido: panel normal en el mismo club", () => {
    const clubLife = {
      ...createClubLife({ teamId: "mi-club", season: "2026/27", date: "2026-07-01" }),
      status: "despedido",
      confidence: 8,
      sackedAt: "2026-11-01",
      offers: [
        {
          id: "oferta-2",
          teamId: "club-nuevo",
          teamName: "Club Nuevo",
          league: "laliga",
          rating: 74,
          date: "2026-11-02",
          expiresDate: "2026-12-02",
          reason: "Club Nuevo busca entrenador.",
          whileSacked: true,
        },
      ],
    } as unknown as ClubLifeState;
    const el = render(seededSave(clubLife));
    const text = el.textContent ?? "";
    expect(text).toContain("Vida del club");
    expect(text).toContain("Entrenamiento semanal");
    expect(text).not.toContain("Despedido");
    expect(text).not.toContain("Club Nuevo");
    expect(text).not.toContain("Ofertas para volver");
  });
});
