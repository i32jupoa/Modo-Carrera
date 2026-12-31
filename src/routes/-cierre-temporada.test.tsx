/**
 * Auditoría 22-12-2026: cierre de temporada y arranque de la siguiente,
 * tal como lo haría Álvaro, de principio a fin.
 *
 * Camino exacto ejercido (jsdom, sin navegador real ni su save):
 *  1. Nueva carrera con el Real Madrid (ejerce Champions, Copa, Supercopa
 *     y el acceso europeo de la temporada 2) por el mismo camino que
 *     «Nueva carrera»: newSave + initializeUserSquadRoles +
 *     addSaveToMultiple + saveSave.
 *  2. Entrar a Calendario, hojear mes a mes hasta junio de 2027, pulsar el
 *     día 25 y «Confirmar salto» — su salto al 25 de junio.
 *  3. Saltar después al 30 de junio, que dispara el cierre automático de
 *     temporada dentro del propio salto (performBoundaryRollover).
 *  4. Invariantes que él miraría: plantilla intacta al cerrar (nadie con
 *     contrato vigente desaparece; porteros incluidos), campeones y
 *     premios archivados coherentes, acceso europeo correcto, calendario
 *     de la temporada 2 con ritmo real y sorteos solo de su equipo,
 *     gráfica de evolución acumulada sin reiniciarse.
 *  5. Entrar a las pantallas clave de la temporada 2 (ruta entera con el
 *     save cargado, no paneles aislados) hasta entrar a jugar el primer
 *     partido de la temporada nueva.
 *
 * Solo se simula el router, igual que en -entrada-rutas.test.tsx.
 *
 * La cuota de localStorage de jsdom (5 MB) no es la del navegador: sin
 * IndexedDB en jsdom, el save recortado de media temporada (~15-40 MB)
 * no cabe, cada checkpoint del salto falla y el salto aborta revirtiendo
 * a un checkpoint compartido — un estado que en el navegador (IndexedDB)
 * no se produce. Se sube la cuota para emular la capacidad real; el
 * camino de código sigue siendo el fallback síncrono.
 *
 * @vitest-environment-options {"storageQuota": 2147483648}
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, createElement, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient } from "@tanstack/react-query";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const mock = vi.hoisted(() => ({
  pathname: "/calendar",
  queryClient: null as unknown,
  navigate: () => undefined,
  location: { pathname: "/calendar", state: null, search: {} },
  search: {},
  router: { invalidate: () => undefined, navigate: () => undefined },
}));

vi.mock("@tanstack/react-router", () => {
  const routeOptions = (options: Record<string, unknown>) => {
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

import {
  getMyNextFixtureAny,
  getSortedStandings,
  initializeUserSquadRoles,
  loadSave,
  newSave,
  saveSave,
  slimSave,
  squadOf,
} from "@/lib/store";
import { addSaveToMultiple, getCurrentSaveId, setCurrentSaveId } from "@/lib/savedGames";
import { usePlayersStore } from "@/store/playersStore";
import { getSeasonArchive } from "@/lib/season/seasonHistory";
import { buildEvolutionPoints } from "@/lib/playerEvolutionHistory";
import { teamById } from "@/data/teams";

const TEAM = "rma";
const log = (...args: unknown[]) => console.log("[cierre]", ...args);
const violations: string[] = [];
const check = (ok: boolean, label: string) => {
  log(ok ? "OK  " : "FALLO", label);
  if (!ok) violations.push(label);
};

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
  // La hoja del calendario se asienta con WAAPI; jsdom no la trae.
  if (typeof Element.prototype.animate !== "function") {
    Element.prototype.animate = (() => ({
      cancel: () => undefined,
      finish: () => undefined,
      finished: Promise.resolve(),
    })) as never;
  }
}

let savedId: string | null = null;
let root: Root | null = null;
let container: HTMLDivElement | null = null;

async function renderRoute(pathname: string, component: ComponentType) {
  mock.pathname = pathname;
  mock.location.pathname = pathname;
  if (savedId) setCurrentSaveId(savedId);
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(createElement(component));
  });
  for (let i = 0; i < 60; i++) {
    const text = (container.textContent ?? "").replace(/\s+/g, " ").trim();
    if (text.length > 20 && !/^Cargando/.test(text)) break;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
  }
  return container;
}

function unmount() {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
}

afterEach(() => unmount());

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function click(el: Element) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    await sleep(30);
  });
}

function findButton(text: string): HTMLButtonElement | undefined {
  return [...(container?.querySelectorAll("button") ?? [])].find((b) =>
    (b.textContent ?? "").replace(/\s+/g, " ").trim().includes(text),
  ) as HTMLButtonElement | undefined;
}

/** Salto como el suyo: hojear meses, pulsar el día y «Confirmar salto». */
const shownMonthLabel = () =>
  container?.querySelector('[aria-label^="Calendario ·"]')?.getAttribute("aria-label") ?? "?";

async function jumpToDay(dayLabel: string, targetIso: string, monthsToFlip: number) {
  // Hojear como Álvaro: cada hoja tarda ~2,3 s en pasar (1,2 s encadenada);
  // se espera a que el mes visible cambie antes del siguiente clic.
  for (let i = 0; i < monthsToFlip; i++) {
    const before = shownMonthLabel();
    const next = container?.querySelector('[aria-label="Mes siguiente"]');
    expect(next, "botón Mes siguiente").toBeTruthy();
    await click(next!);
    for (let w = 0; w < 60 && shownMonthLabel() === before; w++) {
      await act(async () => {
        await sleep(200);
      });
    }
    expect(shownMonthLabel(), `hoja ${i + 1} asentada`).not.toBe(before);
  }
  log(`mes visible tras hojear: ${shownMonthLabel()}`);
  const cells = [...(container?.querySelectorAll('[role="button"][aria-label]') ?? [])].filter(
    (el) => !el.closest('[aria-hidden="true"]'),
  );
  const cell = cells.find((el) => (el.getAttribute("aria-label") ?? "").includes(dayLabel));
  expect(cell, `celda del día «${dayLabel}»`).toBeTruthy();
  await click(cell!);
  const confirm = findButton("Confirmar salto");
  expect(confirm, "botón Confirmar salto").toBeTruthy();
  const t0 = Date.now();
  await click(confirm!);
  // Esperar a que el salto termine: la fecha llega al destino (o al 1 de
  // julio si el destino era el 30 de junio y cerró la temporada) y el
  // botón deja de estar en modo «Simulando».
  let lastDate = "";
  for (let i = 0; i < 1800; i++) {
    await act(async () => {
      await sleep(250);
    });
    const date = usePlayersStore.getState().currentDate;
    if (date !== lastDate) {
      const monthChanged = date.slice(0, 7) !== lastDate.slice(0, 7);
      lastDate = date;
      if (monthChanged) {
        const mem = process.memoryUsage();
        let lsBytes = 0;
        for (let k = 0; k < localStorage.length; k++) {
          const key = localStorage.key(k);
          if (key) lsBytes += (localStorage.getItem(key)?.length ?? 0) * 2;
        }
        log(
          `salto a ${targetIso}: reloj en ${date} (${((Date.now() - t0) / 1000).toFixed(0)}s) heap=${(mem.heapUsed / 1048576).toFixed(0)}MB rss=${(mem.rss / 1048576).toFixed(0)}MB localStorage=${(lsBytes / 1048576).toFixed(1)}MB claves=${localStorage.length}`,
        );
      }
    }
    const simulating = findButton("Simulando");
    const arrived = date >= targetIso;
    // El salto no termina cuando el reloj llega: después corre la garantía
    // de cierre de competiciones y el guardado final, y solo entonces el
    // panel desaparece y sale el mensaje de éxito. Álvaro espera a eso;
    // leer el save antes es leer un estado intermedio.
    const panelGone = !findButton("Confirmar salto") && !simulating;
    const successMessage = (container?.textContent ?? "").includes("Calendario avanzado hasta el");
    if (arrived && panelGone && successMessage) break;
    if (i === 1799) throw new Error(`salto a ${targetIso} no terminó; reloj en ${date}`);
  }
  await act(async () => {
    await sleep(500);
  });
  log(
    `salto a ${targetIso} terminado en ${((Date.now() - t0) / 1000).toFixed(1)}s; reloj ${usePlayersStore.getState().currentDate}`,
  );
}

type SquadSnap = Map<string, { name: string; pos: string; age: number; ovr: number }>;
function snapshotSquad(): SquadSnap {
  const save = loadSave()!;
  const squad = squadOf(save, TEAM) as unknown as Array<Record<string, unknown>>;
  const snap: SquadSnap = new Map();
  for (const p of squad) {
    snap.set(String(p.id), {
      name: String(p.Name ?? p.name ?? p.id),
      pos: String(p.Position ?? p.position ?? "?"),
      age: Number(p.Age ?? p.age ?? 0),
      ovr: Number(p.OVR ?? p.rating ?? p.ovr ?? 0),
    });
  }
  return snap;
}

beforeAll(async () => {
  installBrowserPolyfills();
  mock.queryClient = new QueryClient();
  localStorage.clear();
  setCurrentSaveId(null);
  usePlayersStore.getState().clear();
  usePlayersStore.getState().resetAllStats();
  usePlayersStore.getState().init();
  const save = initializeUserSquadRoles(newSave(TEAM));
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
  expect(loaded?.myTeamId).toBe(TEAM);
  log(
    `partida creada: temporada ${loaded?.season}, fecha ${loaded?.currentDate}, reloj ${usePlayersStore.getState().currentDate}`,
  );
}, 180_000);

describe("Cierre de temporada y arranque de la siguiente (Madrid)", () => {
  it(
    "salto al 25-jun, cierre al 30-jun, invariantes y pantallas de la T2",
    async () => {
      const initialSquad = snapshotSquad();
      const initialGks = [...initialSquad.values()].filter((p) => p.pos === "GK");
      log(`plantilla inicial: ${initialSquad.size} jugadores, ${initialGks.length} porteros (${initialGks.map((p) => p.name).join(", ")})`);
      check(initialSquad.size >= 18, `plantilla inicial con ${initialSquad.size} jugadores`);
      check(initialGks.length >= 2, `porteros iniciales: ${initialGks.length}`);

      // --- 1. Entrar a Calendario y saltar al 25 de junio de 2027 ---
      const calMod = (await import("@/routes/calendar")) as never as {
        Route: { component: ComponentType };
      };
      const calEl = await renderRoute("/calendar", calMod.Route.component);
      expect((calEl.textContent ?? "")).toContain("Calendario");
      // Julio 2026 -> junio 2027 = 11 hojas.
      await jumpToDay("25 de junio", "2027-06-25", 11);

      const saveJune = loadSave()!;
      log(`25-jun: temporada ${saveJune.season}, fecha save ${saveJune.currentDate}`);
      check(saveJune.season === "2026/27" || String(saveJune.season).includes("2026"), `sigue en T1 el 25-jun (${saveJune.season})`);

      // Liga terminada y posición del Madrid.
      const table = getSortedStandings(saveJune, saveJune.myLeague);
      const myPos = table.findIndex((s) => s.teamId === TEAM) + 1;
      const myRow = table[myPos - 1];
      log(
        `LaLiga T1: Madrid ${myPos}º, ${myRow?.played} jugados, ${myRow?.points} pts; campeón ${teamById(table[0]?.teamId)?.name}; top8: ${table.slice(0, 8).map((s) => `${s.teamId}:${s.points}`).join(" ")}`,
      );
      check(table.every((s) => s.played === 38), `todos con 38 jugados (${table.map((s) => s.played).join(",")})`);
      check(myPos >= 1 && myPos <= 8, `posición Madrid plausible: ${myPos}º`);

      // Copas y Europa cerradas el 25-jun (su queja histórica).
      const cupChampions = Object.entries(saveJune.cupChampion ?? {});
      const cupsWithChampion = cupChampions.filter(([, c]) => c).length;
      log(`copas con campeón el 25-jun: ${cupsWithChampion}/${cupChampions.length}`);
      check(cupsWithChampion === cupChampions.length && cupChampions.length > 0, "todas las copas nacionales con campeón el 25-jun");
      // ¿Se jugaron las finales o ni eso? Diagnóstico por copa.
      let finalsPlayed = 0;
      let finalsTotal = 0;
      const cupsWithoutFinal: string[] = [];
      for (const [lg, rawList] of Object.entries(saveJune.cupFixtures ?? {})) {
        if (!Array.isArray(rawList)) {
          if (!lg.endsWith("_structure")) cupsWithoutFinal.push(lg);
          continue;
        }
        const list = rawList;
        const final = list.find((f) => f.round === "Final" && !f.promotionPlayoff);
        if (!final) {
          cupsWithoutFinal.push(lg);
          continue;
        }
        finalsTotal++;
        if (final.result) finalsPlayed++;
      }
      log(`finales de copa jugadas el 25-jun: ${finalsPlayed}/${finalsTotal}; copas sin final creada: ${cupsWithoutFinal.filter((k) => !k.endsWith("_structure")).join(",") || "ninguna"}`);
      // Resumen por copa: última ronda presente y jugados/total por ronda.
      const cupSummary: string[] = [];
      for (const [lg, rawList] of Object.entries(saveJune.cupFixtures ?? {})) {
        if (!Array.isArray(rawList) || lg.endsWith("_structure")) continue;
        const byRound = new Map<string, { played: number; total: number }>();
        for (const f of rawList) {
          if (f.promotionPlayoff) continue;
          const entry = byRound.get(f.round ?? "?") ?? { played: 0, total: 0 };
          entry.total++;
          if (f.result) entry.played++;
          byRound.set(f.round ?? "?", entry);
        }
        cupSummary.push(
          `${lg}[${[...byRound.entries()].map(([r, e]) => `${r} ${e.played}/${e.total}`).join(",")}]`,
        );
      }
      log(`copas 25-jun: ${cupSummary.join(" ")}`);
      const reyFixtures = Array.isArray(saveJune.cupFixtures?.laliga)
        ? saveJune.cupFixtures.laliga
        : [];
      const reyRounds = [...new Set(reyFixtures.map((f) => f.round))];
      const reyFinal = reyFixtures.find((f) => f.round === "Final");
      log(
        `Copa del Rey: ${reyFixtures.length} partidos, rondas [${reyRounds.join(", ")}], jugados ${reyFixtures.filter((f) => f.result).length}, final ${reyFinal ? `${reyFinal.homeId} vs ${reyFinal.awayId} ${reyFinal.date ?? ""} resultado=${JSON.stringify(reyFinal.result ?? null)?.slice(0, 160)}` : "NO CREADA"}, sorteo pendiente=${JSON.stringify(saveJune.cupDrawPending)}`,
      );
      const madridCup = reyFixtures.filter((f) => f.homeId === TEAM || f.awayId === TEAM);
      log(`camino Copa del Madrid: ${madridCup.map((f) => `${f.round}:${f.homeId}-${f.awayId}:${f.result ? `${f.result.homeGoals}-${f.result.awayGoals}` : "sin jugar"}`).join(" | ")}`);
      // Entrar a la pantalla de Copa el 25-jun, como haría él a mirar el campeón.
      unmount();
      const cupMod = (await import("@/routes/cup")) as never as {
        Route: { component: ComponentType };
      };
      const cupEl = await renderRoute("/cup", cupMod.Route.component);
      const cupText = (cupEl.textContent ?? "").replace(/\s+/g, " ").trim();
      log(`pantalla Copa 25-jun (extracto): ${cupText.slice(0, 400)}`);
      const saveAfterCupScreen = loadSave()!;
      log(`tras entrar a Copa: campeón Copa del Rey=${saveAfterCupScreen.cupChampion?.laliga}, copas con campeón=${Object.values(saveAfterCupScreen.cupChampion ?? {}).filter(Boolean).length}`);
      unmount();
      const calMod2 = (await import("@/routes/calendar")) as never as {
        Route: { component: ComponentType };
      };
      await renderRoute("/calendar", calMod2.Route.component);
      log(
        `campeones Europa T1: UCL=${saveJune.uclChampion} UEL=${saveJune.uelChampion} UECL=${saveJune.ueclChampion}; Copa del Rey=${saveJune.cupChampion?.laliga}`,
      );
      check(Boolean(saveJune.uclChampion), "Champions con campeón el 25-jun");
      check(Boolean(saveJune.uelChampion), "Europa League con campeón el 25-jun");
      check(Boolean(saveJune.ueclChampion), "Conference con campeón el 25-jun");

      // Tamaño del save recortado por clave: qué pesa al cerrar la temporada.
      const slimJune = slimSave(saveJune) as unknown as Record<string, unknown>;
      const keySizes = Object.entries(slimJune)
        .map(([key, value]) => {
          let size = 0;
          try {
            size = JSON.stringify(value)?.length ?? 0;
          } catch {
            size = -1;
          }
          return [key, size] as const;
        })
        .sort((a, b) => b[1] - a[1]);
      log(
        `save recortado 25-jun: ${(keySizes.reduce((acc, [, n]) => acc + Math.max(0, n), 0) / 1048576).toFixed(1)}MB; claves mayores: ${keySizes.slice(0, 12).map(([k, n]) => `${k}=${(n / 1048576).toFixed(1)}MB`).join(" ")}`,
      );

      const squadJune = snapshotSquad();
      const gksJune = [...squadJune.values()].filter((p) => p.pos === "GK");
      log(`plantilla 25-jun: ${squadJune.size} jugadores, ${gksJune.length} porteros (${gksJune.map((p) => p.name).join(", ")})`);

      // Contratos a 25-jun para explicar cualquier salida al cerrar.
      let contracts = new Map<string, number>();
      try {
        const { snapshotTransferSystem } = await import("@/lib/transfers/Persistence");
        const snap = snapshotTransferSystem() as unknown as {
          players?: Array<Record<string, unknown>>;
        };
        for (const delta of snap.players ?? []) {
          const contract = delta.contract as { yearsLeft?: number } | undefined;
          if (delta.id && contract && typeof contract.yearsLeft === "number") {
            contracts.set(String(delta.id), contract.yearsLeft);
          }
        }
        log(`contratos leídos del mercado: ${contracts.size}; en plantilla con yearsLeft: ${[...squadJune.keys()].filter((id) => contracts.has(id)).length}/${squadJune.size}`);
      } catch (error) {
        log("no se pudieron leer contratos:", String(error));
      }

      // --- 2. Saltar al 30 de junio: cierre automático de temporada ---
      // Ya estamos viendo junio 2027; pulsar el día 30.
      await jumpToDay("30 de junio", "2027-06-30", 0);

      const saveS2 = loadSave()!;
      log(`tras cierre: temporada ${saveS2.season}, fecha save ${saveS2.currentDate}, reloj ${usePlayersStore.getState().currentDate}`);
      check(String(saveS2.season).includes("2027"), `temporada 2 abierta (${saveS2.season})`);
      check(
        String(saveS2.currentDate ?? "") >= "2027-07-01",
        `fecha de arranque T2: ${saveS2.currentDate}`,
      );

      // --- 3. Plantilla intacta al cerrar ---
      const squadS2 = snapshotSquad();
      const gksS2 = [...squadS2.values()].filter((p) => p.pos === "GK");
      log(`plantilla T2: ${squadS2.size} jugadores, ${gksS2.length} porteros (${gksS2.map((p) => p.name).join(", ")})`);
      const retired = new Set((saveS2.retiredPlayers ?? []).map((r) => r.playerId));
      const missing = [...squadJune.entries()].filter(([id]) => !squadS2.has(id));
      for (const [id, p] of missing) {
        log(
          `salida al cerrar: ${p.name} (${p.pos}, ${p.age} años, media ${p.ovr}) contrato yearsLeft=${contracts.get(id) ?? "?"} retirado=${retired.has(id)}`,
        );
      }
      const unexplained = missing.filter(([id, p]) => {
        if (retired.has(id)) return false;
        const years = contracts.get(id);
        // Sin dato de contrato no se puede explicar: cuenta como sospechoso
        // solo si es joven y con media de primer equipo.
        if (years === undefined) return p.age < 34;
        return years > 1;
      });
      check(
        unexplained.length === 0,
        `nadie con contrato vigente desaparece al cerrar (sin explicar: ${unexplained.map(([, p]) => p.name).join(", ") || "ninguno"})`,
      );
      check(gksS2.length >= 2, `al menos 2 porteros en T2: ${gksS2.length}`);
      check(squadS2.size >= 18, `plantilla T2 suficiente: ${squadS2.size}`);
      const lineup = (saveS2.lineups?.[TEAM] ?? []).filter(Boolean);
      log(`once guardado T2: ${lineup.length} titulares, todos en plantilla: ${lineup.every((id) => squadS2.has(id))}`);
      check(lineup.length === 11 && lineup.every((id) => squadS2.has(id)), "once de la T2 completo y en plantilla");

      // --- 4. Archivo de la T1: campeones y premios coherentes ---
      const archive = savedId ? getSeasonArchive(savedId, "2026/27") : null;
      log(
        `archivo T1: ${archive ? `posición ${archive.myFinalPosition}, ligas ${archive.leagues?.length}, copas ${archive.domesticCupChampions?.length}, premios ${archive.awardWinners?.length}, once ${archive.teamOfSeason?.length}` : "NO EXISTE"}`,
      );
      check(Boolean(archive), "archivo de la temporada 2026/27 existe");
      if (archive) {
        check(archive.myFinalPosition === myPos, `posición archivada ${archive.myFinalPosition} = posición final ${myPos}`);
        const laligaChamp = archive.leagues?.find((l) => l.leagueId === "laliga")?.championId;
        check(laligaChamp === table[0]?.teamId, `campeón LaLiga archivado ${laligaChamp} = ${table[0]?.teamId}`);
        check(
          archive.europeanChampions?.ucl === saveJune.uclChampion,
          `campeón Champions archivado ${archive.europeanChampions?.ucl} = ${saveJune.uclChampion}`,
        );
        const awards = archive.awardWinners ?? [];
        for (const a of awards) log(`premio: ${a.category} -> ${a.playerName}`);
        check(awards.length > 0 && awards.every((a) => a.playerName), "premios archivados con ganador");
        const eleven = archive.teamOfSeason ?? [];
        const slots = eleven.map((p) => p.slot).sort().join(",");
        log(`once de la temporada: ${eleven.length} (${slots}) ${eleven.map((p) => `${p.position}:${p.playerName}`).join(" | ")}`);
        check(eleven.length === 11, `once de la temporada con 11: ${eleven.length}`);
        check(eleven.filter((p) => p.slot === "GK").length === 1, "once con exactamente 1 portero");
        const defPrimaries = eleven
          .filter((p) => p.slot === "DEF")
          .map((p) => p.position.split("/")[0]);
        check(
          defPrimaries.filter((pos) => pos === "DFC").length === 2 &&
            defPrimaries.filter((pos) => pos === "LD").length === 1 &&
            defPrimaries.filter((pos) => pos === "LI").length === 1,
          `defensa del once LD-DFC-DFC-LI: ${defPrimaries.join(",")}`,
        );
        check(new Set(eleven.map((p) => p.playerId)).size === eleven.length, "once sin duplicados");

        // Acceso europeo T2 según posición T1.
        const qual = archive.nextSeasonEuropeanQualification;
        log(
          `clasificación europea T2: UCL=[${qual?.ucl.join(",")}] UEL=[${qual?.uel.join(",")}] UECL=[${qual?.uecl.join(",")}]`,
        );
        const spanish = table.slice(0, 7).map((s) => s.teamId);
        log(`top7 LaLiga T1: ${spanish.join(",")}`);
        const inUcl = qual?.ucl.includes(TEAM) ?? false;
        const inUel = qual?.uel.includes(TEAM) ?? false;
        const inUecl = qual?.uecl.includes(TEAM) ?? false;
        if (myPos <= 4) check(inUcl, `Madrid ${myPos}º entra directo a Champions T2`);
        else if (myPos === 5) check(inUcl || inUel, "Madrid 5º va a Champions (plaza extra) o Europa");
        else if (myPos === 6) check(inUel || inUecl, "Madrid 6º va a Europa/Conference");
        const spanishInUcl = (qual?.ucl ?? []).filter((id) => spanish.includes(id) || table.some((s) => s.teamId === id));
        log(`españoles en Champions T2: ${spanishInUcl.join(",")} (${spanishInUcl.length})`);
        // 4-5 por liga (plaza extra incluida) y un sexto posible si un
        // español gana la Europa League: entra directo a Champions como
        // campeón, como en la vida real (cazado el 28-12-2026 con el
        // Celta campeón de Europa y 5 plazas ligueras).
        check(spanishInUcl.length >= 4 && spanishInUcl.length <= 6, `4-6 españoles en Champions T2: ${spanishInUcl.length}`);
        // Los 4 primeros, directos: están todos en la lista UCL.
        check(
          table.slice(0, 4).every((s) => qual?.ucl.includes(s.teamId)),
          "los 4 primeros de LaLiga están en Champions T2",
        );
      }

      // --- 5. Calendario T2: ritmo real del Madrid ---
      const fixturesS2 = (saveS2.fixtures?.laliga ?? []).filter(
        (f) => f.homeId === TEAM || f.awayId === TEAM,
      );
      const dates = fixturesS2.map((f) => String(f.date ?? "")).sort();
      log(`partidos liga T2 del Madrid: ${fixturesS2.length}, primero ${dates[0]}, último ${dates[dates.length - 1]}`);
      check(fixturesS2.length === 38, `38 partidos de liga T2: ${fixturesS2.length}`);
      check(dates.every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)), "todos con fecha ISO");
      const byMonth = new Map<string, number>();
      for (const d of dates) byMonth.set(d.slice(0, 7), (byMonth.get(d.slice(0, 7)) ?? 0) + 1);
      log(`ritmo liga T2 por mes: ${[...byMonth.entries()].map(([m, n]) => `${m}:${n}`).join(" ")}`);
      const fullMonths = ["2027-09", "2027-10", "2027-11", "2027-12", "2028-01", "2028-02", "2028-03", "2028-04"];
      for (const month of fullMonths) {
        check((byMonth.get(month) ?? 0) >= 2, `${month} con ritmo real: ${byMonth.get(month) ?? 0} partidos de liga`);
      }
      let minGap = 999;
      for (let i = 1; i < dates.length; i++) {
        const gap = Math.round((Date.parse(dates[i]) - Date.parse(dates[i - 1])) / 86_400_000);
        minGap = Math.min(minGap, gap);
      }
      log(`hueco mínimo entre partidos de liga T2: ${minGap} días`);
      check(minGap >= 3, `mínimo 2 días libres entre partidos de liga (hueco ${minGap})`);
      const playedS2 = fixturesS2.filter((f) => f.result).length;
      check(playedS2 === 0, `ningún partido T2 jugado al arrancar: ${playedS2}`);

      // --- 6. Gráfica de evolución acumulada sin reinicio ---
      const ps = usePlayersStore.getState() as unknown as Record<string, unknown>;
      const statsById = (ps.stats ?? {}) as Record<
        string,
        { dynamicStats?: Record<string, unknown> }
      >;
      let bestGraph: { name: string; points: number; seasons: string[] } | null = null;
      for (const [id, p] of squadS2) {
        const dyn = statsById[id]?.dynamicStats;
        if (!dyn) continue;
        const points = buildEvolutionPoints(dyn.monthlyStats as never, p.ovr, {
          careerSeasons: dyn.careerSeasons as never,
        });
        const seasons = [...new Set(points.map((pt) => pt.seasonLabel ?? "?"))];
        if (!bestGraph || points.length > bestGraph.points) {
          bestGraph = { name: p.name, points: points.length, seasons };
        }
      }
      log(`gráfica más larga en plantilla T2: ${bestGraph?.name} ${bestGraph?.points} puntos, temporadas [${bestGraph?.seasons.join(", ")}]`);
      check((bestGraph?.points ?? 0) >= 6, "gráfica con curva de la T1 acumulada");
      check(
        (bestGraph?.seasons ?? []).some((s) => s.includes("2026")),
        "gráfica conserva la temporada 2026/27 tras el cierre",
      );

      // --- 7. Pantallas clave de la T2, ruta entera con save cargado ---
      unmount();
      const screens: Array<{ path: string; load: () => Promise<never>; anchor: string }> = [
        { path: "/season", load: () => import("@/routes/season") as never, anchor: "Central del entrenador" },
        { path: "/calendar", load: () => import("@/routes/calendar") as never, anchor: "Calendario" },
        { path: "/squad", load: () => import("@/routes/squad") as never, anchor: "Plantilla" },
        { path: "/standings", load: () => import("@/routes/standings") as never, anchor: "Clasificación" },
        { path: "/cup", load: () => import("@/routes/cup") as never, anchor: "Copa del Rey" },
        { path: "/ucl", load: () => import("@/routes/ucl") as never, anchor: "Champions League" },
        { path: "/awards", load: () => import("@/routes/awards") as never, anchor: "Premios" },
        { path: "/history", load: () => import("@/routes/history") as never, anchor: "Historia y palmarés" },
      ];
      for (const screen of screens) {
        const mod = (await screen.load()) as unknown as { Route: { component: ComponentType } };
        const el = await renderRoute(screen.path, mod.Route.component);
        const text = (el.textContent ?? "").replace(/\s+/g, " ").trim();
        check(text.length > 20 && text.includes(screen.anchor), `T2 entra a ${screen.path} («${screen.anchor}»)`);
        check(!text.includes("Esta página no ha cargado"), `T2 ${screen.path} sin pantalla de error`);
        if (screen.path === "/calendar") {
          // Leyenda: solo sorteos/competiciones de su equipo (Madrid:
          // Champions/Copa/Supercopa; nada de Libertadores/AFC/Concacaf).
          const legend = el.querySelector('[aria-label="Leyenda del calendario"]');
          const legendText = (legend?.textContent ?? "").replace(/\s+/g, " ").trim();
          log(`leyenda calendario T2: ${legendText.slice(0, 400)}`);
          check(!/Libertadores|Sudamericana|Concacaf|AFC/.test(legendText), "leyenda T2 sin competiciones ajenas");
        }
        if (screen.path === "/history") {
          log(`historia T2 (extracto): ${text.slice(0, 300)}`);
        }
        unmount();
      }

      // --- 8. Entrar a jugar el primer partido de la T2 ---
      const saveNow = loadSave()!;
      const next = getMyNextFixtureAny(saveNow);
      log(
        `primer partido T2: ${next ? `${next.homeId} vs ${next.awayId} el ${next.date} (${next.competition ?? next.league ?? "?"})` : "NINGUNO"}`,
      );
      check(Boolean(next), "hay primer partido de la T2");
      check(String(next?.date ?? "") >= "2027-08-01", `primer partido T2 en agosto 2027+: ${next?.date}`);
      const matchMod = (await import("@/routes/match")) as never as {
        Route: { component: ComponentType };
      };
      const matchEl = await renderRoute("/match", matchMod.Route.component);
      const matchText = (matchEl.textContent ?? "").replace(/\s+/g, " ").trim();
      log(`pantalla partido T2 (extracto): ${matchText.slice(0, 300)}`);
      check(matchText.includes("Real Madrid"), "entra a jugar el primer partido T2 (previo con el Madrid)");
      check(!matchText.includes("Esta página no ha cargado"), "pantalla de partido T2 sin error");
      unmount();

      expect(violations, `invariantes rotos:\n- ${violations.join("\n- ")}`).toEqual([]);
    },
    1_800_000,
  );
});
