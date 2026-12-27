/**
 * Campo vivo, barra de acciones y momento interactivo (plan de partidos
 * bonitos e interactivos): fichas con dorsal sin caras ilustradas, balón
 * que se mueve, dominio en palabras, botones grandes en orden fijo y
 * modal tipo penalti con elecciones y resolución.
 * Sin screenshot: semántica, callbacks y clases anti-desborde en móvil,
 * con el mismo patrón jsdom que MatchCommandCenter.test.tsx.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { LivePitch, type LivePitchPlayer, type LivePitchProps } from "./LivePitch";
import { InteractiveMomentModal, type InteractiveMoment } from "./InteractiveMomentModal";
import { MatchActionBar, type MatchActionBarProps } from "./MatchActionBar";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
});

function renderNode(node: ReactElement): HTMLDivElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(node);
  });
  return container;
}

function rerenderNode(node: ReactElement) {
  act(() => {
    root!.render(node);
  });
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

function makePlayers(prefix: string, withNumbers = true): LivePitchPlayer[] {
  return Array.from({ length: 11 }, (_, i) => ({
    id: `${prefix}-${i + 1}`,
    name: `Jugador ${prefix} Apellido${i + 1}`,
    ...(withNumbers ? { number: i + 1 } : {}),
  }));
}

function livePitchProps(overrides: Partial<LivePitchProps> = {}): LivePitchProps {
  return {
    homeName: "Real Madrid",
    awayName: "FC Barcelona",
    homeShort: "RMA",
    awayShort: "FCB",
    homeColor: "#ffffff",
    awayColor: "#a50044",
    homePlayers: makePlayers("local"),
    awayPlayers: makePlayers("visitante"),
    ballX: 72,
    ballY: 35,
    attackingSide: "home",
    playText: "Vinícius encara por la izquierda y busca el centro.",
    momentum: 58,
    minuteLabel: "67'",
    ...overrides,
  };
}

describe("LivePitch: campo vivo", () => {
  it("renderiza 22 fichas con dorsal, 11 por equipo, sin caras ilustradas", () => {
    const el = renderNode(createElement(LivePitch, livePitchProps()));
    const chips = [...el.querySelectorAll("[data-live-pitch-player]")];
    expect(chips.length).toBe(22);
    expect(el.querySelectorAll('[data-live-pitch-player="home"]').length).toBe(11);
    expect(el.querySelectorAll('[data-live-pitch-player="away"]').length).toBe(11);
    // Dorsal dentro de la ficha y nombre corto en la etiqueta.
    expect(chips[0].textContent).toContain("1");
    expect(chips[0].textContent).toContain("Apellido1");
    expect(chips[21].textContent).toContain("11");
    expect(chips[21].textContent).toContain("Apellido11");
    // Nada de imágenes/caras: solo fichas de color con número.
    expect(el.querySelectorAll("img").length).toBe(0);
    // Nombre corto oculto en móvil (hidden) y visible en sm+.
    const label = [...chips[0].querySelectorAll("span")].find((s) =>
      s.textContent?.includes("Apellido1"),
    )!;
    expect(label.className).toContain("hidden");
    expect(label.className).toContain("sm:block");
    // El equipo que ataca queda marcado.
    expect(chips[0].getAttribute("data-attacking")).toBe("true");
    expect(chips[11].getAttribute("data-attacking")).toBeNull();
  });

  it("sin dorsal en los datos usa el número de orden de la ficha", () => {
    const el = renderNode(
      createElement(LivePitch, livePitchProps({ homePlayers: makePlayers("local", false) })),
    );
    const homeChips = [...el.querySelectorAll('[data-live-pitch-player="home"]')];
    expect(homeChips[0].textContent).toContain("1");
    expect(homeChips[10].textContent).toContain("11");
  });

  it("balón blanco en su posición, con transición, y jugada en una línea", () => {
    const el = renderNode(createElement(LivePitch, livePitchProps()));
    const ball = el.querySelector('[data-ball="true"]') as HTMLElement;
    expect(ball).toBeTruthy();
    expect(ball.style.left).toBe("72%");
    expect(ball.style.top).toBe("35%");
    expect(ball.className).toContain("bg-white");
    expect(ball.className).toContain("transition-[left,top]");
    expect(el.textContent).toContain("67'");
    expect(el.textContent).toContain("Ataca RMA");
    const play = [...el.querySelectorAll("p")].find((p) =>
      p.textContent?.includes("Vinícius encara"),
    )!;
    expect(play.className).toContain("truncate");
    expect(play.className).toContain("min-w-0");
  });

  it("dominio en palabras con nombres y porcentaje de ambos equipos", () => {
    const el = renderNode(createElement(LivePitch, livePitchProps()));
    expect(el.textContent).toContain("Dominio: Real Madrid 58%");
    expect(el.textContent).toContain("FC Barcelona 42%");
    const meter = el.querySelector('[role="meter"]')!;
    expect(meter.getAttribute("aria-valuenow")).toBe("58");
    expect(meter.getAttribute("aria-valuetext")).toBe("Dominio: Real Madrid 58%, FC Barcelona 42%");
    const homeFill = el.querySelector('[data-dominance-fill="home"]') as HTMLElement;
    expect(homeFill.style.width).toBe("58%");
  });

  it("recorta balón y dominio fuera de rango y no desborda en móvil", () => {
    const el = renderNode(
      createElement(
        LivePitch,
        livePitchProps({
          ballX: 140,
          ballY: -20,
          momentum: 250,
          attackingSide: null,
          playText: undefined,
        }),
      ),
    );
    const ball = el.querySelector('[data-ball="true"]') as HTMLElement;
    expect(ball.style.left).toBe("100%");
    expect(ball.style.top).toBe("0%");
    expect(el.querySelector('[role="meter"]')!.getAttribute("aria-valuenow")).toBe("100");
    expect(el.textContent).toContain("Balón dividido");
    const section = el.querySelector("section")!;
    expect(section.className).toContain("w-full");
    expect(section.className).toContain("min-w-0");
    expect(section.className).toContain("overflow-hidden");
  });
});

describe("MatchActionBar: botones grandes en orden fijo", () => {
  function actionBarProps(overrides: Partial<MatchActionBarProps> = {}): MatchActionBarProps {
    return {
      onAttack: vi.fn(),
      onDefend: vi.fn(),
      onSubstitutions: vi.fn(),
      onStats: vi.fn(),
      onSpeed: vi.fn(),
      speedLabel: "Normal",
      interactiveEnabled: true,
      onToggleInteractive: vi.fn(),
      activeOrderLabel: "Atacando hasta el 72': generas más, pero te pillan a la contra",
      ...overrides,
    };
  }

  it("orden fijo, orden activa en palabras y callbacks de cada botón", () => {
    const props = actionBarProps();
    const el = renderNode(createElement(MatchActionBar, props));

    const labels = [...el.querySelectorAll("button")].map((b) => b.textContent?.trim());
    expect(labels).toEqual([
      "Atacar",
      "Defender",
      "Cambios",
      "Estadísticas",
      "Velocidad: Normal",
      "Interactivo: sí",
    ]);
    expect(el.textContent).toContain(
      "Atacando hasta el 72': generas más, pero te pillan a la contra",
    );

    click(buttonByText(el, "Atacar"));
    click(buttonByText(el, "Defender"));
    click(buttonByText(el, "Cambios"));
    click(buttonByText(el, "Estadísticas"));
    click(buttonByText(el, "Velocidad: Normal"));
    click(buttonByText(el, "Interactivo: sí"));
    expect(props.onAttack).toHaveBeenCalledTimes(1);
    expect(props.onDefend).toHaveBeenCalledTimes(1);
    expect(props.onSubstitutions).toHaveBeenCalledTimes(1);
    expect(props.onStats).toHaveBeenCalledTimes(1);
    expect(props.onSpeed).toHaveBeenCalledTimes(1);
    expect(props.onToggleInteractive).toHaveBeenCalledTimes(1);

    // Objetivos táctiles grandes y sin desborde en móvil.
    el.querySelectorAll("button").forEach((button) => {
      expect(button.className, button.textContent ?? "").toContain("min-h-12");
      expect(button.className, button.textContent ?? "").toContain("min-w-0");
    });
  });

  it("interactivo apagado se anuncia con aria-pressed y sin orden activa no pinta frase", () => {
    const el = renderNode(
      createElement(
        MatchActionBar,
        actionBarProps({ interactiveEnabled: false, activeOrderLabel: null, speedLabel: "Rápido" }),
      ),
    );
    const toggle = buttonByText(el, "Interactivo: no");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(el.textContent).toContain("Velocidad: Rápido");
    expect(el.textContent).not.toContain("Atacando hasta");
  });

  it("disabled desactiva todos los botones", () => {
    const props = actionBarProps({ disabled: true });
    const el = renderNode(createElement(MatchActionBar, props));
    el.querySelectorAll("button").forEach((button) => {
      expect(button.disabled).toBe(true);
    });
  });
});

describe("InteractiveMomentModal: momento tipo penalti", () => {
  const moment: InteractiveMoment = {
    kind: "ocasion-propia",
    minuteLabel: "67'",
    title: "¡Ocasión clara!",
    body: "Vinícius se queda solo ante el portero. Tú decides cómo acaba.",
    playerName: "Vinícius Júnior",
    choices: [
      { id: "colocar", label: "Colocarla al palo largo", detail: "Más precisión, menos potencia." },
      {
        id: "fuerte",
        label: "Disparar fuerte",
        detail: "Si entra, es imparable; si no, a la grada.",
      },
      { id: "pase", label: "Pasarla atrás", detail: "Busca a un compañero mejor situado." },
    ],
  };

  it("sin momento no renderiza ningún diálogo", () => {
    const el = renderNode(
      createElement(InteractiveMomentModal, {
        moment: null,
        onChoose: vi.fn(),
        onContinue: vi.fn(),
      }),
    );
    expect(el.querySelector('[role="dialog"]')).toBeNull();
  });

  it("muestra título, protagonista y elecciones grandes que llaman a onChoose", () => {
    const onChoose = vi.fn();
    const el = renderNode(
      createElement(InteractiveMomentModal, {
        moment,
        onChoose,
        onContinue: vi.fn(),
      }),
    );
    const dialog = el.querySelector('[role="dialog"]')!;
    expect(dialog.getAttribute("aria-modal")).toBe("true");
    expect(el.textContent).toContain("67' · Ocasión propia");
    expect(el.textContent).toContain("¡Ocasión clara!");
    expect(el.textContent).toContain("Protagonista:");
    expect(el.textContent).toContain("Vinícius Júnior");

    const buttons = [...el.querySelectorAll("button")];
    expect(buttons.length).toBe(3);
    buttons.forEach((button) => {
      expect(button.className).toContain("min-h-14");
    });
    click(buttonByText(el, "Colocarla al palo largo"));
    expect(onChoose).toHaveBeenCalledTimes(1);
    expect(onChoose).toHaveBeenCalledWith("colocar");
    click(buttonByText(el, "Pasarla atrás"));
    expect(onChoose).toHaveBeenCalledWith("pase");
  });

  it("con resolución muestra el resultado y «Seguir jugando» llama a onContinue", () => {
    const onContinue = vi.fn();
    const onChoose = vi.fn();
    const el = renderNode(createElement(InteractiveMomentModal, { moment, onChoose, onContinue }));
    rerenderNode(
      createElement(InteractiveMomentModal, {
        moment: {
          ...moment,
          resolution: {
            success: true,
            headline: "¡Gol! La colocó donde no llegaba nadie",
            detail: "El portero se lanzó al otro lado y el balón entró pegado al palo.",
          },
        },
        onChoose,
        onContinue,
      }),
    );
    expect(el.textContent).toContain("¡Gol! La colocó donde no llegaba nadie");
    expect(el.textContent).toContain("entró pegado al palo");
    // Las elecciones desaparecen: solo queda seguir jugando.
    expect(el.textContent).not.toContain("Colocarla al palo largo");
    const buttons = [...el.querySelectorAll("button")];
    expect(buttons.length).toBe(1);
    click(buttonByText(el, "Seguir jugando"));
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(onChoose).not.toHaveBeenCalled();
  });

  it("resolución fallida de parada rival se lee en palabras claras", () => {
    const el = renderNode(
      createElement(InteractiveMomentModal, {
        moment: {
          kind: "parada-rival",
          minuteLabel: "89'",
          title: "¡Disparo del rival!",
          body: "Su delantero remata desde el punto de penalti.",
          choices: [
            { id: "aguantar", label: "Aguantar de pie", detail: "Espera hasta el último momento." },
          ],
          resolution: {
            success: false,
            headline: "Gol del rival",
            detail: "El disparo fue demasiado ajustado y no llegaste.",
          },
        } satisfies InteractiveMoment,
        onChoose: vi.fn(),
        onContinue: vi.fn(),
      }),
    );
    expect(el.textContent).toContain("89' · Parada ante el rival");
    expect(el.textContent).toContain("Gol del rival");
    expect(buttonByText(el, "Seguir jugando")).toBeTruthy();
  });
});
