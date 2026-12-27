/**
 * Cabina de partido (plan PLAN-REDISENO-PARTIDOS.md §2/§4): marcador fijo
 * con barra de peligro, banquillo con alertas/controles y pestañas
 * accesibles. Sin screenshot: se verifica semántica, callbacks y las clases
 * que impiden el desborde en móvil (min-w-0/truncate/flex-wrap/min-h-11).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MatchCommandCenter } from "./MatchCommandCenter";
import { MatchBenchPanel } from "./MatchBenchPanel";
import { MatchTabs } from "./MatchTabs";
import type {
  MatchActiveOrder,
  MatchBenchAlert,
  MatchDanger,
  MatchPlaybackSpeed,
  MatchTabId,
} from "./matchCabinTypes";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
});

interface CabinOverrides {
  danger?: MatchDanger;
  activeOrder?: MatchActiveOrder | null;
  alerts?: MatchBenchAlert[];
  homeName?: string;
  awayName?: string;
  onOpenSubstitutions?: () => void;
  onOpenTactics?: () => void;
  onSkipToHalftime?: () => void;
  onSkipToEnd?: () => void;
}

function Cabin(overrides: CabinOverrides) {
  const [speed, setSpeed] = useState<MatchPlaybackSpeed>("normal");
  const [paused, setPaused] = useState(false);
  const [tab, setTab] = useState<MatchTabId>("partido");
  return createElement(
    "div",
    null,
    createElement(MatchCommandCenter, {
      competitionLabel: "Champions League · Octavos · Ida",
      phaseLabel: "Segunda parte",
      clockLabel: "67'",
      home: {
        name: overrides.homeName ?? "Real Madrid",
        leagueName: "LaLiga",
        shortName: "RMA",
        score: 2,
      },
      away: {
        name: overrides.awayName ?? "FC Barcelona",
        leagueName: "LaLiga",
        shortName: "FCB",
        score: 1,
      },
      danger: overrides.danger ?? { momentum: 25, state: "control" },
      activeOrder: overrides.activeOrder ?? null,
    }),
    createElement(MatchBenchPanel, {
      reading: "Dominamos por dentro; su banda izquierda sufre con Vinícius.",
      alerts: overrides.alerts ?? [],
      speed,
      onSpeedChange: setSpeed,
      paused,
      onTogglePause: () => setPaused((p) => !p),
      onOpenSubstitutions: overrides.onOpenSubstitutions ?? (() => {}),
      onOpenTactics: overrides.onOpenTactics ?? (() => {}),
      onSkipToHalftime: overrides.onSkipToHalftime ?? (() => {}),
      onSkipToEnd: overrides.onSkipToEnd ?? (() => {}),
      substitutionsLabel: "Cambios · quedan 3",
    }),
    createElement(
      MatchTabs,
      {
        activeTab: tab,
        onTabChange: setTab,
        badges: { jugadores: 2 },
      },
      createElement("p", null, `Panel ${tab}`),
    ),
  );
}

function renderCabin(overrides: CabinOverrides = {}): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(createElement(Cabin, overrides));
  });
  return container;
}

function buttonByText(scope: HTMLElement, text: string): HTMLButtonElement {
  const button = [...scope.querySelectorAll("button")].find((b) => b.textContent?.includes(text));
  expect(button, `botón «${text}»`).toBeTruthy();
  return button as HTMLButtonElement;
}

function click(el: HTMLElement) {
  act(() => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

describe("cabina de partido: estado normal", () => {
  it("marcador fijo con competición, escudos, resultado, reloj y fase", () => {
    const el = renderCabin();
    const scoreboard = el.querySelector('section[aria-label^="Marcador:"]');
    expect(scoreboard).toBeTruthy();
    expect(scoreboard!.className).toContain("sticky");
    expect(el.textContent).toContain("Champions League · Octavos · Ida");
    expect(el.textContent).toContain("Segunda parte");
    expect(el.textContent).toContain("67'");
    expect(el.textContent).toContain("Real Madrid");
    expect(el.textContent).toContain("FC Barcelona");
    // Escudos contenidos en caja fija, sin fondo blanco.
    const logos = el.querySelectorAll(".team-logo");
    expect(logos.length).toBe(2);
    logos.forEach((logo) => {
      expect((logo as HTMLElement).style.maxWidth).toBe("100%");
      expect((logo as HTMLElement).style.maxHeight).toBe("100%");
    });
    expect(el.innerHTML).not.toContain("bg-white");
  });

  it("barra de peligro en Control, hacia el local, sin orden activa", () => {
    const el = renderCabin();
    const meter = el.querySelector('[role="meter"]')!;
    expect(meter.getAttribute("aria-valuenow")).toBe("25");
    expect(meter.getAttribute("aria-valuetext")).toBe("Control");
    const fill = el.querySelector("[data-momentum-fill]") as HTMLElement;
    expect(fill.dataset.momentumFill).toBe("home");
    expect(fill.style.left).toBe("50%");
    expect(fill.style.width).toBe("12.5%");
    expect(el.textContent).toContain("Control");
    expect(el.textContent).not.toContain("Orden activa");
  });

  it("banquillo: lectura, sin alertas y ritmo Normal marcado", () => {
    const el = renderCabin();
    expect(el.textContent).toContain("Dominamos por dentro");
    expect(el.textContent).toContain("Sin alertas");
    const radios = [...el.querySelectorAll('[role="radio"]')];
    expect(radios.map((r) => r.textContent?.trim())).toEqual([
      "Normal",
      "Rápido",
      "Momentos clave",
    ]);
    expect(radios[0].getAttribute("aria-checked")).toBe("true");
    expect(radios[1].getAttribute("aria-checked")).toBe("false");
  });
});

describe("cabina de partido: peligro y alertas", () => {
  it("asedio visitante: estado legible, relleno hacia el visitante y causa", () => {
    const el = renderCabin({
      danger: {
        momentum: -80,
        state: "asedio",
        detail: "Nos encierran: tres córners seguidos en contra.",
      },
      alerts: [
        {
          id: "a1",
          kind: "cansancio",
          title: "Jugador Cansado, fundido",
          detail: "Energía 41%: piensa en un cambio.",
          playerName: "Jugador Cansado",
          severity: "danger",
        },
        {
          id: "a2",
          kind: "tarjeta",
          title: "Central Amonestado, al límite",
          detail: "Amarilla desde el 38': riesgo de expulsión.",
          playerName: "Central Amonestado",
        },
      ],
    });
    const meter = el.querySelector('[role="meter"]')!;
    expect(meter.getAttribute("aria-valuenow")).toBe("-80");
    expect(meter.getAttribute("aria-valuetext")).toContain("Asedio");
    const fill = el.querySelector("[data-momentum-fill]") as HTMLElement;
    expect(fill.dataset.momentumFill).toBe("away");
    expect(fill.style.right).toBe("50%");
    expect(fill.style.width).toBe("40%");
    expect(el.textContent).toContain("Asedio");
    expect(el.textContent).toContain("tres córners seguidos");
    const alerts = el.querySelector('[aria-label="Alertas del banquillo"]')!;
    expect(alerts.querySelectorAll("li").length).toBe(2);
    expect(alerts.textContent).toContain("fundido");
    expect(alerts.textContent).toContain("riesgo de expulsión");
    expect(el.textContent).not.toContain("Sin alertas");
  });

  it("recorta un momentum fuera de rango", () => {
    const el = renderCabin({ danger: { momentum: 250, state: "roto" } });
    const meter = el.querySelector('[role="meter"]')!;
    expect(meter.getAttribute("aria-valuenow")).toBe("100");
    expect(meter.getAttribute("aria-valuetext")).toBe("Partido roto");
    const fill = el.querySelector("[data-momentum-fill]") as HTMLElement;
    expect(fill.style.width).toBe("50%");
  });
});

describe("cabina de partido: orden activa y controles", () => {
  it("muestra la orden activa con duración y efecto", () => {
    const el = renderCabin({
      danger: { momentum: 55, state: "creciendo" },
      activeOrder: {
        label: "Atacar por bandas",
        untilLabel: "hasta el 72'",
        detail: "Más peligro propio; ojo a la contra.",
      },
    });
    expect(el.textContent).toContain("Orden activa: Atacar por bandas");
    expect(el.textContent).toContain("hasta el 72'");
    expect(el.textContent).toContain("ojo a la contra");
    expect(el.textContent).toContain("Creciendo");
  });

  it("cambios, táctica, pausa, saltos y ritmo salen por callbacks", () => {
    const onOpenSubstitutions = vi.fn();
    const onOpenTactics = vi.fn();
    const onSkipToHalftime = vi.fn();
    const onSkipToEnd = vi.fn();
    const el = renderCabin({
      onOpenSubstitutions,
      onOpenTactics,
      onSkipToHalftime,
      onSkipToEnd,
    });

    click(buttonByText(el, "Cambios · quedan 3"));
    click(buttonByText(el, "Táctica"));
    click(buttonByText(el, "Al descanso"));
    click(buttonByText(el, "Al final"));
    expect(onOpenSubstitutions).toHaveBeenCalledTimes(1);
    expect(onOpenTactics).toHaveBeenCalledTimes(1);
    expect(onSkipToHalftime).toHaveBeenCalledTimes(1);
    expect(onSkipToEnd).toHaveBeenCalledTimes(1);

    const pause = buttonByText(el, "Pausar");
    expect(pause.getAttribute("aria-pressed")).toBe("false");
    click(pause);
    const resume = buttonByText(el, "Reanudar");
    expect(resume.getAttribute("aria-pressed")).toBe("true");

    click(buttonByText(el, "Momentos clave"));
    const radios = [...el.querySelectorAll('[role="radio"]')];
    expect(radios[2].getAttribute("aria-checked")).toBe("true");
    expect(radios[0].getAttribute("aria-checked")).toBe("false");
  });
});

describe("cabina de partido: pestañas y semántica móvil", () => {
  it("pestañas accesibles: selección por clic y flechas, panel enlazado", () => {
    const el = renderCabin();
    const tabs = [...el.querySelectorAll('[role="tab"]')] as HTMLButtonElement[];
    expect(tabs.map((t) => t.textContent?.trim())).toEqual(["Partido", "Estadísticas", "Jugadores2"]);
    expect(tabs[0].getAttribute("aria-selected")).toBe("true");
    expect(tabs[0].getAttribute("aria-controls")).toBe("match-panel-partido");
    expect(el.querySelector('[role="tabpanel"]')!.id).toBe("match-panel-partido");
    expect(el.textContent).toContain("Panel partido");

    click(tabs[1]);
    expect(tabs[1].getAttribute("aria-selected")).toBe("true");
    expect(el.querySelector('[role="tabpanel"]')!.id).toBe("match-panel-datos");
    expect(el.textContent).toContain("Panel datos");

    act(() => {
      tabs[1].dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    });
    expect(tabs[2].getAttribute("aria-selected")).toBe("true");
    expect(document.activeElement).toBe(tabs[2]);
    expect(el.textContent).toContain("Panel jugadores");
  });

  it("nombres largos truncan y los controles no desbordan en móvil", () => {
    const el = renderCabin({
      homeName: "Real Club Deportivo de la Coruña Sociedad Anónima Deportiva",
      awayName: "Fußball-Club Bayern München Aktiengesellschaft",
    });
    const truncated = [...el.querySelectorAll(".truncate")];
    expect(truncated.length).toBeGreaterThanOrEqual(2);
    truncated.forEach((node) => {
      expect(node.className).toContain("min-w-0");
    });
    // Objetivos táctiles >= 40px y filas que envuelven en vez de desbordar.
    const buttons = [...el.querySelectorAll("button")];
    expect(buttons.length).toBeGreaterThan(0);
    buttons.forEach((button) => {
      expect(button.className, button.textContent ?? "").toContain("min-h-11");
    });
    expect(el.querySelector(".flex-wrap")).toBeTruthy();
    expect(el.querySelector(".grid-cols-3")).toBeTruthy();
    // Ningún ancho fijo en píxeles que fuerce scroll horizontal a 360px.
    el.querySelectorAll<HTMLElement>("[style]").forEach((node) => {
      const width = node.style.width;
      if (width.endsWith("px")) {
        expect(parseInt(width, 10), node.className).toBeLessThanOrEqual(48);
      }
    });
  });
});
