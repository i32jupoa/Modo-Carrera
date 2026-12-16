/**
 * Fase L: el continental se juega en vivo; la previa ofrece
 * «Jugar en vivo» cuando el partido del usuario ya venció.
 *   npx vitest run src/components/ContinentalMatchPreview.test.tsx
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
import { ContinentalMatchPreview } from "./ContinentalMatchPreview";
import { getAllTeams } from "@/data/teams";
import type { Fixture } from "@/lib/season";

let container: HTMLDivElement | null = null;
let root: Root | null = null;

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe("ContinentalMatchPreview (continental en vivo, Fase L)", () => {
  it("el botón dice «Jugar en vivo» y explica el minuto a minuto", () => {
    const teams = getAllTeams({ teamLeagueOverrides: {} });
    const home = teams.find((t) => t.name === "Boca Juniors") ?? teams[0];
    const away = teams.find((t) => t.name === "River Plate") ?? teams[1];
    const fixture = {
      id: "lib-test-1",
      competition: "ucl",
      league: "all",
      matchday: 1,
      round: "Grupo A · Jornada 1",
      date: "2026-09-15",
      homeId: home.id,
      awayId: away.id,
    } as unknown as Fixture;

    const onPlay = vi.fn();
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    act(() => {
      root!.render(
        createElement(ContinentalMatchPreview, {
          fixture,
          comp: "libertadores",
          fixtures: [fixture],
          groupTable: null,
          myTeamId: home.id,
          onPlay,
          onClose: () => {},
        }),
      );
    });

    // El diálogo se monta en un portal fuera del contenedor.
    const text = document.body.textContent ?? "";
    expect(text).toContain("Jugar en vivo");
    expect(text).toContain("Minuto a minuto, como la liga o Europa");
    expect(text).not.toContain("Simular este partido");

    const button = [...document.body.querySelectorAll("button")].find((b) =>
      b.textContent?.includes("Jugar en vivo"),
    );
    expect(button).toBeTruthy();
    act(() => {
      button!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(onPlay).toHaveBeenCalledTimes(1);
  });
});
