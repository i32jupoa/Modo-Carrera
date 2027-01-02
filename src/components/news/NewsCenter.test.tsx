/**
 * Fase J (P1-11): centro de novedades unificado en jsdom.
 * Siembra las tres fuentes reales (buzón del save, notificationsStore y
 * noticias del save) y verifica feed mezclado, badges por pestaña,
 * apertura de noticia/mercado y «marcar todo como leído» global.
 *   npx vitest run src/components/news/NewsCenter.test.tsx
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
import { NewsCenter } from "./NewsCenter";
import { inboxPeriod, prettyText } from "./inboxEntries";
import type { SaveGame } from "@/lib/store";
import { useNotificationsStore } from "@/store/notificationsStore";

let container: HTMLDivElement | null = null;
let root: Root | null = null;

function seededSave(): SaveGame {
  return {
    myTeamId: "mi-club",
    myLeague: "laliga",
    season: "2026/27",
    seasonNotifications: [
      {
        id: "buzon-1",
        type: "financial_income",
        season: "2026/27",
        date: "2026-09-05",
        amount: 5_000_000,
        category: "Premio de copa",
        message: "Ingreso por avanzar en copa.",
        read: false,
      },
    ],
    news: {
      version: 1,
      processedFactIds: [],
      standingsSnapshot: {},
      stories: [
        {
          read: false,
          event: {
            id: "noticia-1",
            date: "2026-09-06",
            type: "match",
            category: "liga",
            relevance: 80,
            entities: { teamIds: ["mi-club", "rival-1"] },
            data: {
              homeId: "mi-club",
              awayId: "rival-1",
              homeName: "Mi Club",
              awayName: "Rival Uno",
              homeGoals: 3,
              awayGoals: 0,
            },
          },
        },
      ],
    },
  } as unknown as SaveGame;
}

function renderCenter(onPersistSave = vi.fn(), onNavigate = vi.fn()) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  // Envoltorio con estado como la ruta real: al persistir, el save nuevo
  // vuelve a entrar por props y los badges se recalculan.
  function Wrapper() {
    const [save, setSave] = useState<SaveGame>(() => seededSave());
    return createElement(NewsCenter, {
      save,
      onPersistSave: (next: SaveGame) => {
        onPersistSave(next);
        setSave(next);
      },
      onNavigate,
    });
  }
  act(() => {
    root!.render(createElement(Wrapper));
  });
  return { el: container, onPersistSave, onNavigate };
}

function clickButton(el: HTMLElement, predicate: (b: HTMLButtonElement) => boolean) {
  const button = [...el.querySelectorAll("button")].find(predicate) as
    HTMLButtonElement | undefined;
  if (!button) throw new Error("Botón no encontrado en el centro de novedades");
  act(() => {
    button.dispatchEvent(new MouseEvent("click", { bubbles: true }));
  });
}

beforeEach(() => {
  useNotificationsStore.setState({
    items: [
      {
        id: "mercado-1",
        title: "Oferta recibida · Jugador Prueba",
        kind: "info",
        section: "offers",
        text: "Un club ha ofertado por tu jugador.",
        date: "2026-09-07",
        read: false,
      },
    ],
    counts: { deals: 0, offers: 1, mailbox: 0 },
  });
});

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
  useNotificationsStore.setState({
    items: [],
    counts: { deals: 0, offers: 0, mailbox: 0 },
  });
});

describe("NewsCenter (Fase J)", () => {
  it("feed «Todo» mezcla buzón, mercado y noticias con su origen y badge total", () => {
    const { el } = renderCenter();
    const text = el.textContent ?? "";
    expect(el.querySelector("h1")?.textContent).toBe("Buzón");
    // Las tres fuentes, etiquetadas.
    for (const tab of ["Club", "Mercado", "Noticias"]) expect(text).toContain(tab);
    expect(text).toContain("Ingreso por avanzar en copa.");
    expect(text).toContain("Un club ha ofertado por tu jugador.");
    expect(text).toContain("Mi Club");
    // 3 sin leer en total (uno por fuente).
    expect(text).toContain("Sin leer");
    const todoTab = [...el.querySelectorAll("button")].find((b) =>
      b.textContent?.trim().startsWith("Todo"),
    );
    expect(todoTab?.textContent).toContain("3");
  });

  it("pestaña Noticias: abrir la historia la expande y la marca leída en el save", () => {
    const { el, onPersistSave } = renderCenter();
    clickButton(el, (b) => b.textContent?.trim().startsWith("Noticias"));
    clickButton(el, (b) => (b.textContent ?? "").includes("Mi Club"));
    expect(onPersistSave).toHaveBeenCalled();
    const persisted = onPersistSave.mock.calls.at(-1)?.[0] as SaveGame;
    expect(persisted.news?.stories[0].read).toBe(true);
  });

  it("pestaña Mercado: abrir una oferta la marca leída y su botón lleva al mercado", () => {
    const { el, onNavigate } = renderCenter();
    clickButton(el, (b) => b.textContent?.trim().startsWith("Mercado") ?? false);
    clickButton(el, (b) => (b.getAttribute("aria-label") ?? "").includes("Oferta recibida"));
    expect(useNotificationsStore.getState().items[0].read).toBe(true);
    expect(onNavigate).not.toHaveBeenCalled();
    clickButton(el, (b) => b.textContent === "Ver las ofertas");
    expect(onNavigate).toHaveBeenCalledWith("/transfers", { q: "", tab: "offers" });
  });

  it("«Solo sin leer» conserva en la lista el mensaje que se acaba de abrir", () => {
    const { el } = renderCenter();
    act(() => el.querySelector<HTMLInputElement>(".ib-switch input")!.click());
    clickButton(el, (b) => (b.getAttribute("aria-label") ?? "").includes("Premio de copa"));
    expect(el.querySelectorAll(".ib-row")).toHaveLength(3);
    expect(el.querySelectorAll(".ib-row[data-unread]")).toHaveLength(2);
    expect(el.querySelector(".ib-read h2")?.textContent).toBe("Premio de copa");
  });

  it("los mensajes del chat ni salen en el buzón ni se marcan como leídos", () => {
    const { items } = useNotificationsStore.getState();
    useNotificationsStore.setState({
      items: [
        ...items,
        {
          id: "chat-1",
          kind: "mailbox",
          section: "mailbox",
          text: "Jugador Prueba te ha escrito.",
          date: "2026-09-08",
          read: false,
        },
      ],
      counts: { deals: 0, offers: 1, mailbox: 1 },
    });
    const { el } = renderCenter();
    expect(el.textContent).not.toContain("te ha escrito");
    expect(el.textContent).not.toContain("Chat");
    clickButton(el, (b) => (b.textContent ?? "").includes("Marcar todo como leído"));
    expect(useNotificationsStore.getState().items.map((item) => item.read)).toEqual([true, false]);
  });

  it("marcar todo como leído actúa sobre las tres fuentes", () => {
    const { el, onPersistSave } = renderCenter();
    clickButton(el, (b) => (b.textContent ?? "").includes("Marcar todo como leído"));
    const persisted = onPersistSave.mock.calls.at(-1)?.[0] as SaveGame;
    expect(persisted.seasonNotifications?.[0].read).toBe(true);
    expect(persisted.news?.stories[0].read).toBe(true);
    expect(useNotificationsStore.getState().items[0].read).toBe(true);
    expect(el.textContent).not.toContain("Marcar todo como leído");
  });
});

describe("textos del buzón", () => {
  it("escribe fechas y millones en español", () => {
    expect(prettyText("Ofrece 56.0M € y 1.5 M € hasta el 2028-06-30.")).toBe(
      "Ofrece 56 M € y 1,5 M € hasta el 30 de junio de 2028.",
    );
  });

  it("agrupa por cercanía y después por mes", () => {
    const periods = ["2027-03-12", "2027-03-11", "2027-03-07", "2027-03-01", "2026-12-30"];
    expect(periods.map((date) => inboxPeriod(date, "2027-03-12"))).toEqual([
      "Hoy",
      "Ayer",
      "Últimos 7 días",
      "Marzo de 2027",
      "Diciembre de 2026",
    ]);
  });
});
