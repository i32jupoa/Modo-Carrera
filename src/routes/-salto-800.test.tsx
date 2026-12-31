/**
 * Salto de más de 800 días (2026-12-30), camino exacto de Álvaro:
 * entra en Calendario con una fecha destino a 900 días y, antes de
 * confirmar, ve el aviso de salto largo en tramos con la fecha final.
 * Cancelar deja la carrera donde estaba, sin procesar nada.
 *
 * @vitest-environment-options {"storageQuota": 2147483648}
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, createElement, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const mock = vi.hoisted(() => ({
  navigate: () => undefined,
  location: { pathname: "/calendar", state: null, search: {} },
  search: {} as Record<string, unknown>,
  router: { invalidate: () => undefined, navigate: () => undefined },
}));

vi.mock("@tanstack/react-router", () => {
  const routeOptions = (options: Record<string, unknown>) => {
    const validate = options.validateSearch as
      ((search: Record<string, unknown>) => unknown) | undefined;
    const search = validate ? validate(mock.search) : mock.search;
    return {
      ...options,
      useSearch: () => search,
      useParams: () => mock.search,
      useRouteContext: () => ({}),
    };
  };
  return {
    createFileRoute: () => routeOptions,
    createRootRouteWithContext: () => routeOptions,
    useNavigate: () => mock.navigate,
    useLocation: () => mock.location,
    useSearch: () => mock.search,
    useParams: () => mock.search,
    useRouter: () => mock.router,
    useRouterState: ({ select }: { select: (s: unknown) => unknown }) =>
      select({ location: { pathname: "/calendar", state: null } }),
    Link: ({ children }: { children?: unknown }) => createElement("a", null, children as never),
    Outlet: () => createElement("div", null, "contenido-de-la-ruta"),
    HeadContent: () => null,
    Scripts: () => null,
    redirect: (options: Record<string, unknown>) =>
      Object.assign(new Error("redirect"), { options }),
  };
});

import { initializeUserSquadRoles, loadSave, newSave, saveSave } from "@/lib/store";
import { addSaveToMultiple, setCurrentSaveId } from "@/lib/savedGames";
import { usePlayersStore } from "@/store/playersStore";

let root: Root | null = null;
let container: HTMLDivElement | null = null;
let startDate = "";
let targetDate = "";

beforeAll(async () => {
  if (typeof window.matchMedia !== "function") {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    })) as typeof window.matchMedia;
  }
  if (typeof globalThis.ResizeObserver !== "function") {
    globalThis.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    } as never;
  }
  window.scrollTo = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;

  localStorage.clear();
  setCurrentSaveId(null);
  usePlayersStore.getState().clear();
  usePlayersStore.getState().resetAllStats();
  usePlayersStore.getState().init();
  const save = initializeUserSquadRoles(newSave("ceuta"));
  try {
    const { ensurePoolSquadsForSave } = await import("@/lib/poolSquads");
    ensurePoolSquadsForSave(save);
  } catch {
    // Igual que en index.tsx: si los pool fallan, la carrera sigue.
  }
  addSaveToMultiple(save);
  saveSave(save);
  usePlayersStore.getState().init();
  startDate = usePlayersStore.getState().currentDate;
  targetDate = new Date(Date.parse(`${startDate}T00:00:00Z`) + 900 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  mock.search = { ir: targetDate };
  expect(loadSave()?.myTeamId).toBe("ceuta");
}, 180_000);

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
});

describe("aviso antes del salto de más de 800 días", () => {
  it("Calendario avisa de los tramos y la fecha final antes de confirmar; cancelar no mueve nada", async () => {
    const { Route } = (await import("@/routes/calendar")) as unknown as {
      Route: { component: ComponentType };
    };
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);
    await act(async () => {
      root!.render(createElement(Route.component));
    });
    for (let i = 0; i < 60; i++) {
      const text = (container.textContent ?? "").replace(/\s+/g, " ");
      if (text.includes("Salto largo de 900 días")) break;
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
      });
    }
    const text = (container.textContent ?? "").replace(/\s+/g, " ");
    expect(text).toContain("Calendario");
    expect(text).toContain("Salto largo de 900 días: se hará en 2 tramos seguros");
    expect(text).toContain("guardando al terminar cada uno");
    expect(text).toContain("si lo detienes, se guardará lo avanzado");
    expect(text).toContain("Confirmar salto en 2 tramos");
    // Todavía no se ha procesado ni un día.
    expect(usePlayersStore.getState().currentDate).toBe(startDate);

    const cancel = Array.from(container.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Cancelar",
    );
    expect(cancel).toBeTruthy();
    await act(async () => {
      cancel!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    const after = (container.textContent ?? "").replace(/\s+/g, " ");
    expect(after).not.toContain("Salto largo de 900 días");
    expect(usePlayersStore.getState().currentDate).toBe(startDate);
  }, 180_000);
});
