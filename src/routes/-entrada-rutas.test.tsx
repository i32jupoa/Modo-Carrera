/**
 * Auditoría 20-12-2026: entrar de verdad a cada ruta como entra Álvaro.
 *
 * El 19-12 el rediseño de partidos explotó al darle a «Jugar partido»
 * (buildMatchPreviewStory not defined, tapado por @ts-nocheck) porque los
 * tests probaban paneles aislados, nunca la pantalla. El guardián
 * test:sin-nombres-no-definidos cubre esa clase en los dos ficheros con
 * @ts-nocheck; este test cubre la clase análoga en TODAS las rutas:
 * renderiza el componente de cada ruta con una partida real del Ceuta
 * creada por el mismo camino que «Nueva carrera» (newSave +
 * initializeUserSquadRoles + addSaveToMultiple + saveSave), sin mockear
 * el store ni ningún componente. Solo se simula el router (navegación,
 * Link, search params vacíos como al entrar desde el menú), porque en
 * jsdom no hay navegador; todo lo demás es el código real.
 *
 * Cada ruta se entra en orden de uso, sobre la misma partida, igual que
 * Álvaro navegando: si una pantalla deja el save en un estado que rompe
 * la siguiente, este test lo caza. Se exige que pinte contenido real
 * (no blanco, no «Esta página no ha cargado», no estado sin partida).
 *
 * Limitación honesta: jsdom, sin navegador real ni el save de Álvaro.
 * Esto prueba que entrar no explota; cómo se ve sigue siendo su prueba.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, createElement, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient } from "@tanstack/react-query";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const mock = vi.hoisted(() => ({
  pathname: "/season",
  queryClient: null as unknown,
  // Identidades estables como en el router real: si useNavigate devolviera
  // una función nueva por render, los efectos que dependen de navigate
  // (Calendar) entrarían en bucle infinito de re-render en el test,
  // cosa que en el navegador no pasa.
  navigate: () => undefined,
  location: { pathname: "/season", state: null, search: {} },
  search: {},
  router: { invalidate: () => undefined, navigate: () => undefined },
}));

vi.mock("@tanstack/react-router", () => {
  const routeOptions = (options: Record<string, unknown>) => {
    // El router real pasa los search params por validateSearch antes de
    // entregar el componente (p. ej. /transfers garantiza q: string).
    // Sin esto, el test inventa un estado que el navegador nunca produce.
    const validate = options.validateSearch as
      ((search: Record<string, unknown>) => unknown) | undefined;
    const search = validate ? validate({}) : mock.search;
    return {
      ...options,
      useSearch: () => search,
      useParams: () => mock.search,
      useRouteContext: () => ({ queryClient: mock.queryClient }),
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
      select({ location: { pathname: mock.pathname, state: null } }),
    Link: ({ children }: { children?: unknown }) => createElement("a", null, children as never),
    Outlet: () => createElement("div", null, "contenido-de-la-ruta"),
    HeadContent: () => null,
    Scripts: () => null,
    redirect: (options: Record<string, unknown>) =>
      Object.assign(new Error("redirect"), { options }),
  };
});

import { initializeUserSquadRoles, loadSave, newSave, saveSave } from "@/lib/store";
import { addSaveToMultiple, getCurrentSaveId, setCurrentSaveId } from "@/lib/savedGames";
import { usePlayersStore } from "@/store/playersStore";

// jsdom no trae estas APIs de navegador; la app las usa de forma
// defensiva en pantalla real. Se rellenan solo para el entorno de test.
function installBrowserPolyfills() {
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
  if (typeof globalThis.IntersectionObserver !== "function") {
    globalThis.IntersectionObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords() {
        return [];
      }
    } as never;
  }
  window.scrollTo = () => undefined;
  Element.prototype.scrollIntoView = () => undefined;
}

let savedId: string | null = null;
let root: Root | null = null;
let container: HTMLDivElement | null = null;

async function renderRoute(pathname: string, component: ComponentType) {
  mock.pathname = pathname;
  mock.location.pathname = pathname;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(createElement(component));
  });
  // Efectos asíncronos de entrada (carga diferida, catch-up): esperar a
  // que la pantalla deje de ser un «Cargando…», como haría Álvaro mirando.
  for (let i = 0; i < 60; i++) {
    const text = (container.textContent ?? "").replace(/\s+/g, " ").trim();
    if (text.length > 20 && !/^Cargando/.test(text)) break;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
  }
  return container;
}

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
});

beforeAll(async () => {
  installBrowserPolyfills();
  mock.queryClient = new QueryClient();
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
  savedId = getCurrentSaveId();
  const loaded = loadSave();
  expect(loaded?.myTeamId).toBe("ceuta");
}, 180_000);

// Orden de navegación de Álvaro sobre la misma partida.
const ROUTES: Array<{
  path: string;
  load: () => Promise<{ Route: { component?: ComponentType } }>;
  /** Texto que demuestra que pintó la pantalla real, no un estado vacío. */
  anchor?: string;
}> = [
  {
    path: "/__root",
    load: () => import("@/routes/__root") as never,
    anchor: "contenido-de-la-ruta",
  },
  { path: "/", load: () => import("@/routes/index") as never, anchor: "DYNASTY" },
  {
    path: "/season",
    load: () => import("@/routes/season") as never,
    anchor: "Central del entrenador",
  },
  { path: "/calendar", load: () => import("@/routes/calendar") as never, anchor: "Calendario" },
  { path: "/match", load: () => import("@/routes/match") as never, anchor: "AD Ceuta FC" },
  {
    path: "/lineup",
    load: () => import("@/routes/lineup") as never,
    anchor: "Dirección de equipo",
  },
  { path: "/squad", load: () => import("@/routes/squad") as never, anchor: "Plantilla" },
  {
    path: "/standings",
    load: () => import("@/routes/standings") as never,
    anchor: "Clasificación",
  },
  { path: "/fixtures", load: () => import("@/routes/fixtures") as never, anchor: "Jornadas" },
  { path: "/cup", load: () => import("@/routes/cup") as never, anchor: "Copa del Rey" },
  { path: "/ucl", load: () => import("@/routes/ucl") as never, anchor: "Champions League" },
  {
    path: "/europa-league",
    load: () => import("@/routes/europa-league") as never,
    anchor: "Europa League",
  },
  {
    path: "/conference-league",
    load: () => import("@/routes/conference-league") as never,
    anchor: "Conference League",
  },
  {
    path: "/libertadores",
    load: () => import("@/routes/libertadores") as never,
    anchor: "Copa Libertadores",
  },
  {
    path: "/sudamericana",
    load: () => import("@/routes/sudamericana") as never,
    anchor: "Copa Sudamericana",
  },
  {
    path: "/afc",
    load: () => import("@/routes/afc") as never,
    anchor: "AFC Champions League Elite",
  },
  {
    path: "/concacaf",
    load: () => import("@/routes/concacaf") as never,
    anchor: "Concacaf Champions Cup",
  },
  {
    path: "/intercontinental",
    load: () => import("@/routes/intercontinental") as never,
    anchor: "Intercontinental",
  },
  { path: "/supercopas", load: () => import("@/routes/supercopas") as never, anchor: "Supercopas" },
  {
    path: "/transfers",
    load: () => import("@/routes/transfers") as never,
    anchor: "Mercado de fichajes",
  },
  {
    path: "/scouting",
    load: () => import("@/routes/scouting") as never,
    anchor: "Departamento de ojeadores",
  },
  { path: "/cantera", load: () => import("@/routes/cantera") as never, anchor: "Cantera" },
  { path: "/teams", load: () => import("@/routes/teams") as never, anchor: "Centro de Clubes" },
  {
    path: "/team-stats",
    load: () => import("@/routes/team-stats") as never,
    anchor: "Estadísticas de equipo",
  },
  { path: "/scorers", load: () => import("@/routes/scorers") as never, anchor: "Rankings" },
  { path: "/awards", load: () => import("@/routes/awards") as never, anchor: "Premios" },
  {
    path: "/injuries",
    load: () => import("@/routes/injuries") as never,
    anchor: "Servicios médicos",
  },
  {
    path: "/mailbox",
    load: () => import("@/routes/mailbox") as never,
    anchor: "Centro de comunicaciones",
  },
  { path: "/chat", load: () => import("@/routes/chat") as never, anchor: "Vestuario" },
  {
    path: "/history",
    load: () => import("@/routes/history") as never,
    anchor: "Historia y palmarés",
  },
];

describe("Entrada a rutas con partida real del Ceuta", () => {
  for (const route of ROUTES) {
    it(`entra a ${route.path} sin explotar ni quedar en blanco`, async () => {
      const mod = await route.load();
      const component = mod.Route.component;
      expect(component, `${route.path} sin componente`).toBeTruthy();
      // Inicio limpia el id de partida activa al montarse (evitar
      // contaminación entre carreras); Álvaro entra al resto de
      // pantallas tras «Continuar», que lo restaura. Se simula ese
      // paso, no se entra a las rutas con la partida desenganchada.
      if (route.path !== "/" && route.path !== "/__root" && savedId) {
        setCurrentSaveId(savedId);
      }
      const el = await renderRoute(route.path === "/__root" ? "/season" : route.path, component!);
      const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
      expect(text.length, `${route.path} quedó en blanco`).toBeGreaterThan(20);
      expect(text).not.toContain("Esta página no ha cargado");
      expect(text).not.toContain("necesitas una partida");
      expect(text).not.toContain("No hay una partida cargada");
      expect(text, `${route.path} se quedó cargando`).not.toMatch(/^Cargando/);
      if (route.anchor) expect(text).toContain(route.anchor);
    }, 120_000);
  }

  it("/assists redirige a Rankings (ruta sin pantalla)", async () => {
    const mod = (await import("@/routes/assists")) as never as {
      Route: { beforeLoad: () => void };
    };
    let thrown: { options?: Record<string, unknown> } | null = null;
    try {
      mod.Route.beforeLoad();
    } catch (error) {
      thrown = error as { options?: Record<string, unknown> };
    }
    expect(thrown?.options?.to).toBe("/scorers");
  });
});
