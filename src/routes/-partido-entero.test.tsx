/**
 * Partido ENTERO como al principio (reversión 27-12-2026 al original del
 * 14-12-2026): previo con alineaciones previstas, iniciar, marcador
 * tv-scorebug, velocidad 1x/2x/4x, decisiones del entrenador con sus chips
 * originales, parar a Cambios (alineación) y volver con el minuto intacto,
 * descanso, final con informe original, resultado registrado y avance.
 * Sin cabina «Banquillo en directo», sin campo vivo/botones de hoy y sin
 * momentos interactivos ocasión/parada/falta; los penaltis interactivos
 * tirar/parar siguen como siempre.
 *
 * Se juega con la interfaz real del componente sobre una partida real del
 * Ceuta creada como «Nueva carrera», en liga, copa, europeas, continentales,
 * playoffs, supercopas, prórroga, tanda y vuelta a doble partido. Solo se
 * simula el router y el reloj (timers falsos); Math.random va sembrado.
 *
 * Limitación honesta: jsdom, sin navegador real ni el save de Álvaro.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, createElement, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

const mock = vi.hoisted(() => ({
  location: { pathname: "/match", state: null as unknown, search: {} },
  navigations: [] as Array<Record<string, unknown>>,
  navigate: (options: Record<string, unknown>) => {
    mock.navigations.push(options);
  },
  search: {},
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
    useRouter: () => ({ invalidate: () => undefined, navigate: mock.navigate }),
    useRouterState: ({ select }: { select: (s: unknown) => unknown }) =>
      select({ location: { pathname: "/match", state: mock.location.state } }),
    Link: ({ children }: { children?: unknown }) => createElement("a", null, children as never),
    Outlet: () => createElement("div", null, "contenido-de-la-ruta"),
    HeadContent: () => null,
    Scripts: () => null,
    redirect: (options: Record<string, unknown>) =>
      Object.assign(new Error("redirect"), { options }),
  };
});

import {
  applyCupDraw,
  getMyNextFixtureAny,
  initializeUserSquadRoles,
  loadSave,
  newSave,
  saveSave,
} from "@/lib/store";
import { addSaveToMultiple, setCurrentSaveId } from "@/lib/savedGames";
import { usePlayersStore } from "@/store/playersStore";
import { buildNextRound, getCupStructureForCountry, initCup } from "@/lib/cups";
import { LEAGUES, getPrimaryLeagueForCountry, type LeagueId } from "@/data/teams";
import { getSeasonStartYear } from "@/lib/season/calendarFactory";
import { Route } from "@/routes/match";

const MatchPage = (Route as unknown as { component: ComponentType }).component;

// ---------------------------------------------------------------- utilidades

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

/** RNG sembrado: el mismo partido en cada corrida del test. */
function seedRandom(seed: number) {
  let a = seed >>> 0;
  Math.random = () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function renderMatch(state: unknown) {
  mock.location.state = state;
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(createElement(MatchPage)));
  return container;
}

function unmountMatch() {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
}

const text = () => (container?.textContent ?? "").replace(/\s+/g, " ").trim();
const phase = () =>
  container?.querySelector("[data-match-phase]")?.getAttribute("data-match-phase") ?? null;

function buttons(): HTMLButtonElement[] {
  return Array.from(container?.querySelectorAll("button") ?? []);
}
function buttonContaining(fragment: string): HTMLButtonElement | undefined {
  return buttons().find((b) => (b.textContent ?? "").replace(/\s+/g, " ").includes(fragment));
}
function buttonExact(label: string): HTMLButtonElement | undefined {
  return buttons().find((b) => (b.textContent ?? "").replace(/\s+/g, " ").trim() === label);
}
/** Último botón con ese texto: el overlay nuevo va encima del que está saliendo. */
function lastButtonExact(label: string): HTMLButtonElement | undefined {
  const matches = buttons().filter(
    (b) => (b.textContent ?? "").replace(/\s+/g, " ").trim() === label,
  );
  return matches[matches.length - 1];
}
async function click(button: HTMLButtonElement | undefined, what: string) {
  expect(button, `no aparece el botón «${what}»`).toBeTruthy();
  expect(button!.disabled, `el botón «${what}» está deshabilitado`).toBe(false);
  await act(async () => {
    button!.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
  });
}

/** Minuto del marcador original (reloj del tv-scorebug). */
function cabinMinute(): number | null {
  const clock = container?.querySelector(".tv-scorebug-clock")?.textContent ?? "";
  const match = clock.match(/(\d+)(?:\+\d+)?'/);
  return match ? Number(match[1]) : null;
}
/** Velocidad original 1x/2x/4x: el botón activo lleva bg-primary. */
function checkedSpeed(): string | null {
  const active = buttons().find(
    (b) => /^[124]x$/.test((b.textContent ?? "").trim()) && b.className.includes("bg-primary"),
  );
  return active ? (active.textContent ?? "").trim() : null;
}

async function advanceClock(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** Carrera nueva del Ceuta por el mismo camino que «Nueva carrera» (index.tsx). */
async function freshCeutaCareer() {
  localStorage.clear();
  // Carrera nueva, pestaña nueva: sin snapshot vivo de la partida anterior.
  sessionStorage.clear();
  setCurrentSaveId(null);
  usePlayersStore.getState().clear();
  usePlayersStore.getState().resetAllStats();
  usePlayersStore.getState().init();
  const save = initializeUserSquadRoles(newSave("ceuta"));
  usePlayersStore.getState().setMyTeam("ceuta");
  try {
    const { ensurePoolSquadsForSave } = await import("@/lib/poolSquads");
    ensurePoolSquadsForSave(save);
  } catch {
    // Igual que en index.tsx: si los pool fallan, la carrera sigue.
  }
  addSaveToMultiple(save);
  saveSave(save);
  // Álvaro pasa por Central/Calendario antes de jugar: el calendario
  // visible del store se genera ahí (calendar.tsx), no en el partido.
  usePlayersStore.getState().ensureLeagueSchedule();
  const loaded = loadSave();
  expect(loaded?.myTeamId).toBe("ceuta");
  return loaded!;
}

/** Pone el reloj de la partida en la fecha del partido, como al llegar a él avanzando días. */
function putClockOnMatchDate(fixture: { date?: string }) {
  const date = String(fixture.date ?? "").slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const save = loadSave()!;
  (save as Record<string, unknown>).currentDate = date;
  saveSave(save);
  usePlayersStore.setState({ currentDate: date });
  return date;
}

// ------------------------------------------------------------ conductor

interface DriveLog {
  orders: string[];
  orderKinds: string[];
  moments: number;
  penalties: number;
  halftimeSeen: boolean;
  lineupDetours: number;
  maxMinute: number;
  extraTimeSeen: boolean;
  shootoutSeen: boolean;
}

/**
 * Juega el partido como Álvaro: cuando la cabina para (orden del
 * entrenador, momento clave, penalti, descanso, lesión/roja que manda a
 * Cambios), resuelve la parada con su botón y sigue. La primera orden es
 * ofensiva y la segunda defensiva, para ejercer las dos.
 */
async function driveMatch(
  log: DriveLog,
  opts: {
    detourAfterFirstOrder?: boolean;
    skipToEndAfterHalftime?: boolean;
    skipToEndAfterStart?: boolean;
  } = {},
) {
  let decisions = 0;
  let detoured = false;
  let detouredTactics = false;
  let skippedToEnd = false;
  let lastMinute = -1;
  let stuckRounds = 0;
  // Los overlays salen con animación (AnimatePresence): la misma tarjeta
  // puede seguir en el DOM unos cientos de ms tras resolverla. Se recuerda
  // su firma para no «resolverla» dos veces; el reloj la retira solo.
  let lastDecisionSignature = "";
  let lastMomentSignature = "";

  for (let round = 0; round < 4000; round++) {
    if (phase() === "extra_time") log.extraTimeSeen = true;
    if (phase() === "penalties" || phase() === "penalty_order") log.shootoutSeen = true;
    if (phase() === "done") {
      // Eliminatoria empatada: la cabina ofrece prórroga (o penaltis
      // directos en playoff). Álvaro la juega; el partido no ha acabado.
      const toExtraTime =
        buttonExact("Ir a la prorroga") ?? buttonExact("Ir a penaltis");
      if (toExtraTime && !toExtraTime.disabled) {
        log.extraTimeSeen = true;
        await click(toExtraTime, "Ir a la prórroga");
        await advanceClock(350);
        continue;
      }
      return;
    }
    const minute = cabinMinute();
    if (minute !== null) log.maxMinute = Math.max(log.maxMinute, minute);

    // Salida a Cambios (alineación) y vuelta, como en el original: un solo
    // botón «Cambios» que pausa y entra en alineación.
    const noOverlay = !buttonContaining("Volverás al partido");
    if (
      opts.detourAfterFirstOrder &&
      !detoured &&
      decisions >= 1 &&
      phase() === "playing" &&
      noOverlay
    ) {
      detoured = true;
      await detourToLineupAndBack(log, "Cambios");
      continue;
    }
    if (
      opts.detourAfterFirstOrder &&
      detoured &&
      !detouredTactics &&
      decisions >= 2 &&
      phase() === "playing" &&
      noOverlay
    ) {
      detouredTactics = true;
      await detourToLineupAndBack(log, "Cambios");
      continue;
    }

    // Orden del entrenador: opciones con flechas de efecto. Si la tarjeta
    // es la ya resuelta (AnimatePresence la deja en el DOM en jsdom), no
    // bloquea las demás paradas: se sigue a descanso/momento/reloj.
    const coachCards = Array.from(container?.querySelectorAll("div.fixed") ?? []).filter(
      (el) => (el.textContent ?? "").includes("Orden del entrenador"),
    );
    const coachCard = coachCards[coachCards.length - 1] ?? null;
    const coachSignature = coachCard?.textContent ?? "";
    if (coachCard && coachSignature !== lastDecisionSignature) {
      lastDecisionSignature = coachSignature;
      decisions += 1;
      // Chips originales de la tarjeta: «Ataque ↑», «Defensa ↑», «Riesgo +n»…
      const options = Array.from(coachCard.querySelectorAll("button")).filter((b) =>
        /Ataque [↑↓]|Defensa [↑↓]|Riesgo|Desgaste [↑↓]|Momentum/.test(b.textContent ?? ""),
      ) as HTMLButtonElement[];
      expect(options.length, "la orden del entrenador no ofrece opciones").toBeGreaterThan(0);
      const isOffensive = (b: HTMLButtonElement) =>
        (b.textContent ?? "").includes("Ataque ↑");
      const isDefensive = (b: HTMLButtonElement) =>
        ((b.textContent ?? "").includes("Defensa ↑") || /Riesgo -\d/.test(b.textContent ?? "")) &&
        !isOffensive(b);
      const pick = !log.orderKinds.includes("ofensiva")
        ? (options.find(isOffensive) ?? options[0])
        : !log.orderKinds.includes("defensiva")
          ? (options.find(isDefensive) ??
            options.find((b) => (b.textContent ?? "").includes("Defensa ↑")) ??
            options[options.length - 1])
          : options[options.length - 1];
      log.orderKinds.push(
        isOffensive(pick) ? "ofensiva" : isDefensive(pick) ? "defensiva" : "otra",
      );
      const label = (pick.textContent ?? "").replace(/\s+/g, " ").trim();
      await click(pick, `opción de orden (${label.slice(0, 40)})`);
      // Original: no hay chip de «orden activa hasta el N'» (eso era el
      // director retirado); la decisión se aplica y el partido sigue.
      expect(text()).not.toContain("Orden activa");
      log.orders.push(label.slice(0, 60));
      expect(decisions, "la misma orden se repite en bucle").toBeLessThanOrEqual(12);
      // La tarjeta sale con animación (AnimatePresence): sin avanzar el
      // reloj seguiría en el DOM y el conductor la «vería» otra vez.
      await advanceClock(350);
      continue;
    }

    // «Saltar» original ya en la segunda parte (copa): salta el resto y,
    // si hay empate, el conductor sigue por prórroga/penaltis.
    if (
      (opts.skipToEndAfterStart ||
        (opts.skipToEndAfterHalftime && log.halftimeSeen && (cabinMinute() ?? 0) > 45)) &&
      !skippedToEnd &&
      phase() === "playing" &&
      (!coachCard || coachSignature === lastDecisionSignature)
    ) {
      const toEnd = buttonExact("Saltar") ?? buttonExact("Saltar al final");
      if (toEnd && !toEnd.disabled) {
        skippedToEnd = true;
        await click(toEnd, "Saltar");
        await advanceClock(350);
        continue;
      }
    }

    // Reversión 27-12-2026: ningún momento interactivo ocasión/parada/falta
    // debe parar el partido (los penaltis interactivos sí, como siempre).
    if (/¡Ocasión clara (tuya|del rival)!|Falta peligrosa (a favor|en contra)/.test(text())) {
      throw new Error("apareció un momento interactivo retirado");
    }

    // Penalti interactivo: elegir zona y luego continuar.
    const zones = buttons().filter((b) => b.getAttribute("aria-label") === "Arriba izquierda");
    const zone = zones[zones.length - 1];
    if (zone && !zone.disabled) {
      log.penalties += 1;
      if (log.penalties > 40) {
        throw new Error(
          `tanda/penalti en bucle (fase ${phase()}, minuto ${cabinMinute()}, log=${JSON.stringify(log)}) texto=${text().slice(0, 600)}`,
        );
      }
      await click(zone, "zona del penalti");
      continue;
    }

    // Descanso: cerrar el overlay y empezar la segunda parte.
    const halftimeContinue = buttonContaining("Volverás al partido");
    if (halftimeContinue) {
      log.halftimeSeen = true;
      expect(text()).toContain("Descanso");
      await click(halftimeContinue, "Continuar (descanso)");
      continue;
    }
    const extraTimeResume = buttonContaining("Continuar prórroga");
    if (extraTimeResume && !extraTimeResume.disabled) {
      await click(extraTimeResume, "Continuar prórroga");
      continue;
    }
    // Descanso de la prórroga (105'): cerrado el overlay, la barra de
    // prórroga solo ofrece «Reanudar» (no «Continuar prórroga»).
    if (phase() === "extra_time") {
      const resume = buttonExact("Reanudar");
      if (resume && !resume.disabled) {
        await click(resume, "Reanudar (descanso de la prórroga)");
        continue;
      }
    }
    const secondHalf = buttonContaining("Comenzar 2ª parte");
    if (secondHalf && !secondHalf.disabled) {
      await click(secondHalf, "Comenzar 2ª parte");
      continue;
    }
    // Flujo original: tras continuar un momento en el 45' (o 90'), el
    // partido queda pausado con «Reanudar» visible; Álvaro lo pulsa y el
    // añadido/descanso sigue. Sin overlay ni tarjeta de por medio.
    if (phase() === "playing") {
      const resume = buttonExact("Reanudar");
      if (resume && !resume.disabled && (!coachCard || coachSignature === lastDecisionSignature)) {
        await click(resume, "Reanudar");
        await advanceClock(350);
        continue;
      }
    }

    // Momento clave / penalti resuelto: continuar.
    const continueMoment =
      lastButtonExact("Continuar partido") ?? lastButtonExact("Ir al lanzamiento");
    const momentSignature = continueMoment
      ? `${cabinMinute()}|${continueMoment.closest("div.fixed")?.textContent ?? ""}`
      : "";
    if (
      continueMoment &&
      !continueMoment.disabled &&
      momentSignature !== lastMomentSignature
    ) {
      lastMomentSignature = momentSignature;
      log.moments += 1;
      const navsBefore = mock.navigations.length;
      await click(continueMoment, "Continuar partido");
      // Lesión/roja propia: la cabina manda a Cambios a resolver el hueco.
      const nav = mock.navigations[mock.navigations.length - 1];
      if (mock.navigations.length > navsBefore && nav?.to === "/lineup") {
        await returnFromLineup(log);
      }
      await advanceClock(350);
      continue;
    }

    // Tanda automática (playoff de liga): solo ofrece «Saltar al final»;
    // sin pulsarlo la tanda puede alargarse decenas de lanzamientos con
    // el reloj falso y el conductor no llega nunca al final.
    if (phase() === "penalties" || phase() === "penalty_order") {
      const skipShootout = lastButtonExact("Saltar al final");
      if (skipShootout && !skipShootout.disabled) {
        await click(skipShootout, "Saltar al final (tanda)");
        await advanceClock(350);
        continue;
      }
    }

    // Tanda de penaltis (copa): confirmar orden y dejarla correr.
    const shootout = buttonExact("Comenzar tanda");
    if (shootout && !shootout.disabled) {
      await click(shootout, "Comenzar tanda");
      continue;
    }

    // Sin parada: el reloj corre.
    await advanceClock(250);
    const nowMinute = cabinMinute();
    if (nowMinute === lastMinute && phase() !== "done") {
      stuckRounds += 1;
      if (stuckRounds > 240) {
        const overlays = Array.from(container?.querySelectorAll("div.fixed") ?? [])
          .map(
            (el) =>
              `${el.getAttribute("style") ?? ""} :: ${(el.textContent ?? "").slice(0, 220)}`,
          )
          .join(" || ");
        throw new Error(
          `partido atascado en el minuto ${nowMinute} (fase ${phase()}, log=${JSON.stringify(log)}) overlays=[${overlays}] botones=[${buttons().map((b) => `${(b.textContent ?? "").replace(/\s+/g, " ").trim()}${b.disabled ? " (disabled)" : ""}`).join(" | ")}] texto=${text().slice(0, 600)}`,
        );
      }
    } else {
      stuckRounds = 0;
      lastMinute = nowMinute ?? lastMinute;
    }
  }
  const overlays = Array.from(container?.querySelectorAll("div.fixed") ?? [])
    .map((el) => `${el.getAttribute("style") ?? ""} :: ${(el.textContent ?? "").slice(0, 160)}`)
    .join(" || ");
  throw new Error(
    `el partido no terminó (fase ${phase()}, minuto ${cabinMinute()}, decisiones=${decisions}, log=${JSON.stringify(log)}) overlays=[${overlays}] texto=${text().slice(0, 800)}`,
  );
}

/** Vuelta de Cambios/Táctica con el estado exacto que pasa lineup.tsx. */
async function returnFromLineup(log: DriveLog) {
  const minuteBefore = cabinMinute();
  const fixtureId = (mock.navigations[mock.navigations.length - 1]?.state as any)?.fixtureId;
  unmountMatch();
  renderMatch({ resumeLive: true, fixtureId });
  log.lineupDetours += 1;
  // Sin avanzar el reloj: el minuto tiene que ser el de antes. La velocidad
  // vuelve a 1x, como en el original (no se guardaba en el snapshot).
  expect(cabinMinute(), "el minuto cambió al volver de Cambios").toBe(minuteBefore);
  expect(checkedSpeed(), "la velocidad no volvió a 1x como en el original").toBe("1x");
}

/**
 * Avanza el reloj resolviendo las paradas originales (orden, momento,
 * penalti, reanudar) hasta el minuto pedido, sin salir del partido.
 * Lo usa el test de refresco: Álvaro está jugando y refresca a mitad.
 */
async function driveUntilMinute(target: number) {
  let lastDecisionSignature = "";
  let lastMomentSignature = "";
  for (let round = 0; round < 2000; round++) {
    if ((cabinMinute() ?? 0) >= target) return;
    const coachCards = Array.from(container?.querySelectorAll("div.fixed") ?? []).filter((el) =>
      (el.textContent ?? "").includes("Orden del entrenador"),
    );
    const coachCard = coachCards[coachCards.length - 1] ?? null;
    const coachSignature = coachCard?.textContent ?? "";
    if (coachCard && coachSignature !== lastDecisionSignature) {
      lastDecisionSignature = coachSignature;
      const options = Array.from(coachCard.querySelectorAll("button")).filter((b) =>
        /Ataque [↑↓]|Defensa [↑↓]|Riesgo|Desgaste [↑↓]|Momentum/.test(b.textContent ?? ""),
      ) as HTMLButtonElement[];
      expect(options.length, "la orden del entrenador no ofrece opciones").toBeGreaterThan(0);
      await click(options[0], "opción de orden del entrenador");
      await advanceClock(350);
      continue;
    }
    const zones = buttons().filter((b) => b.getAttribute("aria-label") === "Arriba izquierda");
    const zone = zones[zones.length - 1];
    if (zone && !zone.disabled) {
      await click(zone, "zona del penalti");
      continue;
    }
    const continueMoment = lastButtonExact("Continuar partido") ?? lastButtonExact("Ir al lanzamiento");
    const momentSignature = continueMoment
      ? `${cabinMinute()}|${continueMoment.closest("div.fixed")?.textContent ?? ""}`
      : "";
    if (continueMoment && !continueMoment.disabled && momentSignature !== lastMomentSignature) {
      lastMomentSignature = momentSignature;
      await click(continueMoment, "Continuar partido");
      await advanceClock(350);
      continue;
    }
    const resume = buttonExact("Reanudar");
    if (resume && !resume.disabled && (!coachCard || coachSignature === lastDecisionSignature)) {
      await click(resume, "Reanudar");
      await advanceClock(350);
      continue;
    }
    await advanceClock(250);
  }
  throw new Error(
    `no se llegó al minuto ${target} (fase ${phase()}, minuto ${cabinMinute()}) texto=${text().slice(0, 600)}`,
  );
}

async function detourToLineupAndBack(log: DriveLog, buttonFragment: string) {
  const navsBefore = mock.navigations.length;
  await click(buttonContaining(buttonFragment), buttonFragment);
  expect(mock.navigations.length, "Cambios/Táctica no navegó a la alineación").toBeGreaterThan(
    navsBefore,
  );
  expect(mock.navigations[mock.navigations.length - 1]?.to).toBe("/lineup");
  await returnFromLineup(log);
}

function expectFinalStory() {
  // Final original del 14-12-2026: informe del encuentro con alineaciones,
  // estadísticas y notas; sin panel de historia del rediseño.
  expect(phase()).toBe("done");
  expect(text()).toContain("Informe del encuentro");
  expect(text()).not.toContain("Momento decisivo");
  expect(text()).not.toContain("Plan probable");
  const tanda = text().match(/[^.]*tanda de penaltis[^.]*/i)?.[0]?.trim();
  return tanda ?? "final original";
}

function expectResultRecorded(fixtureId: string, find: (save: any) => any) {
  const save = loadSave() as any;
  const fixture = find(save);
  expect(fixture, `el partido ${fixtureId} no está en la partida guardada`).toBeTruthy();
  expect(fixture.result, "el resultado no quedó registrado en la partida").toBeTruthy();
  const { homeGoals, awayGoals, events } = fixture.result;
  expect(Number.isFinite(homeGoals) && Number.isFinite(awayGoals)).toBe(true);
  const extraTime = fixture.result.extraTime;
  const totalHome = homeGoals + Number(extraTime?.homeGoals ?? 0);
  const totalAway = awayGoals + Number(extraTime?.awayGoals ?? 0);
  const goalEvents = [...(events ?? []), ...(extraTime?.events ?? [])].filter((e: any) =>
    ["goal", "penalty_goal", "free_kick_goal", "own_goal"].includes(e.type),
  );
  expect(
    goalEvents.length,
    "los goleadores registrados no cuadran con el marcador",
  ).toBe(totalHome + totalAway);
  for (const goal of goalEvents) {
    expect(String(goal.scorerName ?? "").length, "gol sin goleador registrado").toBeGreaterThan(0);
  }
  return fixture;
}

/**
 * Partido de copa del Ceuta en partida nueva: la copa aún no se ha
 * sorteado (cupFixtures vacío hasta la ceremonia de otoño), así que se
 * aplica el sorteo de su primera ronda con applyCupDraw, la misma
 * función que usa la ceremonia de Calendario, en vez de simular meses
 * de avance: lo que se audita es la cabina en copa, no el sorteo.
 */
async function setupCeutaCupFixture() {
  let save = (await freshCeutaCareer()) as any;
  const country = LEAGUES[save.myLeague as LeagueId]?.country ?? "";
  const cupLeague = (getPrimaryLeagueForCountry(country) || save.myLeague) as LeagueId;
  const seasonStartYear = getSeasonStartYear(save.season);
  const cupData = initCup(country, seasonStartYear);
  const schedule = getCupStructureForCountry(country, seasonStartYear).schedule;
  const inPreliminary = (cupData.preliminaryParticipants ?? []).includes("ceuta");
  const round = inPreliminary
    ? "Preliminar"
    : (schedule.find((step: any) => step.round !== "Preliminar")?.round ?? schedule[0].round);
  const drawTeams = inPreliminary
    ? [...(cupData.preliminaryParticipants ?? [])]
    : [...cupData.participants];
  expect(drawTeams).toContain("ceuta");
  expect(drawTeams.length % 2).toBe(0);
  const shuffled = [...drawTeams];
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  const matchups: [string, string][] = [];
  for (let i = 0; i + 1 < shuffled.length; i += 2) matchups.push([shuffled[i], shuffled[i + 1]]);
  save = applyCupDraw(save, cupLeague, round, matchups);
  saveSave(save);
  save = loadSave() as any;
  let cupFixture: any = null;
  for (const list of Object.values(save.cupFixtures ?? {})) {
    if (!Array.isArray(list)) continue;
    cupFixture = list.find(
      (f: any) => (f.homeId === "ceuta" || f.awayId === "ceuta") && !f.result,
    );
    if (cupFixture) break;
  }
  expect(cupFixture, "el sorteo de copa no creó partido del Ceuta").toBeTruthy();
  putClockOnMatchDate(cupFixture);
  return { save, cupFixture, cupLeague, round };
}

/** Partidos de liga con resultado en la partida guardada. */
function leagueResultCount(): number {
  const save = loadSave() as any;
  return (save?.fixtures?.[save.myLeague] ?? []).filter((f: any) => f.result).length;
}

/**
 * «Volver a la temporada →» con reloj real: la vuelta simula por capas
 * (async) el resto de la competición y navega a /season.
 */
async function returnToSeason() {
  vi.useRealTimers();
  const navsBefore = mock.navigations.length;
  await click(buttonContaining("Volver a la temporada"), "Volver a la temporada");
  for (let i = 0; i < 600; i++) {
    const nav = mock.navigations[mock.navigations.length - 1];
    if (mock.navigations.length > navsBefore && nav?.to === "/season") return;
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
  }
  throw new Error(
    `la vuelta a la temporada no navegó a /season (navegaciones=${JSON.stringify(mock.navigations.slice(navsBefore))}, texto=${text().slice(0, 400)})`,
  );
}

function emptyLog(): DriveLog {
  return {
    orders: [],
    orderKinds: [],
    moments: 0,
    penalties: 0,
    halftimeSeen: false,
    lineupDetours: 0,
    maxMinute: 0,
    extraTimeSeen: false,
    shootoutSeen: false,
  };
}

// ------------------------------------------------------------------- tests

beforeAll(() => {
  installBrowserPolyfills();
});

afterEach(() => {
  unmountMatch();
  vi.useRealTimers();
  mock.navigations.length = 0;
  mock.location.state = null;
});

describe("Partido entero como al principio (Ceuta)", () => {
  it("liga: previo, órdenes, ritmos, Cambios y vuelta, descanso, final y día siguiente", async () => {
    seedRandom(20261220);
    const save = await freshCeutaCareer();
    const fixture = getMyNextFixtureAny(save) as any;
    expect(fixture, "el Ceuta no tiene próximo partido").toBeTruthy();
    const matchDate = putClockOnMatchDate(fixture);
    console.log(
      `[partido-entero] liga ${fixture.id} ${fixture.homeId}-${fixture.awayId} fecha=${fixture.date}`,
    );

    renderMatch(null);
    expect(text()).toContain("AD Ceuta FC");
    expect(text()).toContain("Centro táctico");
    expect(text()).toContain("Alineaciones previstas");
    expect(text()).not.toContain("Plan probable");
    expect(phase()).toBe("preview");

    vi.useFakeTimers();
    await click(buttonExact("INICIAR PARTIDO"), "INICIAR PARTIDO");
    await advanceClock(0);
    expect(phase()).toBe("playing");
    // Marcador original y controles originales; nada de la cabina retirada.
    expect(container?.querySelector(".tv-scorebug")).toBeTruthy();
    expect(checkedSpeed()).toBe("1x");
    for (const removed of ["Atacar", "Defender", "Estadísticas", "Momentos clave", "Al descanso", "Al final"]) {
      expect(buttonExact(removed), `sigue el botón retirado «${removed}»`).toBeUndefined();
    }
    expect(buttonExact("Cambios")).toBeTruthy();
    expect(buttonExact("Saltar")).toBeTruthy();

    // Velocidad original: 1x unos minutos, luego 2x, luego 4x.
    for (let i = 0; i < 40 && (cabinMinute() ?? 0) < 3; i++) await advanceClock(400);
    expect(cabinMinute() ?? 0).toBeGreaterThanOrEqual(3);
    await click(buttonExact("2x"), "2x");
    expect(checkedSpeed()).toBe("2x");
    for (let i = 0; i < 60 && (cabinMinute() ?? 0) < 8; i++) await advanceClock(200);
    expect(cabinMinute() ?? 0).toBeGreaterThanOrEqual(8);
    await click(buttonExact("4x"), "4x");
    expect(checkedSpeed()).toBe("4x");

    const log: DriveLog = {
      orders: [],
      orderKinds: [],
      moments: 0,
      penalties: 0,
      halftimeSeen: false,
      lineupDetours: 0,
      maxMinute: 0,
      extraTimeSeen: false,
      shootoutSeen: false,
    };
    await driveMatch(log, { detourAfterFirstOrder: true });
    console.log(`[partido-entero] liga log=${JSON.stringify(log)}`);

    expect(log.halftimeSeen, "nunca se llegó al descanso").toBe(true);
    expect(log.orders.length, "no se dieron las dos órdenes (ofensiva y defensiva)").toBeGreaterThanOrEqual(2);
    expect(log.orderKinds, "no se dio una orden ofensiva").toContain("ofensiva");
    expect(log.orderKinds, "no se dio una orden defensiva").toContain("defensiva");
    expect(log.lineupDetours, "no se salió a Cambios y se volvió").toBeGreaterThanOrEqual(1);
    expect(log.maxMinute).toBeGreaterThanOrEqual(45);

    const headline = expectFinalStory();
    const played = expectResultRecorded(fixture.id, (s) =>
      (s.fixtures?.[s.myLeague] ?? []).find((f: any) => f.id === fixture.id),
    );
    console.log(
      `[partido-entero] liga final ${played.result.homeGoals}-${played.result.awayGoals} «${headline}»`,
    );
    // Los goleadores se ven en la pantalla final.
    for (const goal of played.result.events ?? []) {
      if (goal.scorerName) expect(text()).toContain(goal.scorerName);
    }

    // Avanzar al día siguiente, como desde Calendario (advanceTime(1)).
    vi.useRealTimers();
    unmountMatch();
    const before = usePlayersStore.getState().currentDate;
    const advanced = usePlayersStore.getState().advanceTime(1);
    const after = usePlayersStore.getState().currentDate;
    console.log(`[partido-entero] avance de día ${before} -> ${after} (advanced=${advanced})`);
    expect(advanced, "avanzar al día siguiente quedó bloqueado tras el partido").toBe(1);
    expect(after > before).toBe(true);
    if (matchDate) expect(before).toBe(matchDate);
  }, 300_000);

  it("copa: mismo partido original, entrada, descanso y cierre con resultado registrado", async () => {
    seedRandom(20261221);
    const { cupFixture } = await setupCeutaCupFixture();
    console.log(
      `[partido-entero] copa ${cupFixture.id} ${cupFixture.homeId}-${cupFixture.awayId} ronda=${cupFixture.round} fecha=${cupFixture.date}`,
    );

    // Entrada sin matchType en el estado (refresco/entrada directa): el
    // tipo debe derivarse del fixture. Antes se pintaba «Liga · Jornada
    // 92» (el matchday de copa es un offset de días) y al volver se
    // simulaba la liga en vez de la ronda de copa.
    renderMatch({ fixtureId: cupFixture.id });
    expect(text()).toContain("AD Ceuta FC");
    expect(text()).toContain("Alineaciones previstas");
    expect(text()).toContain(`Copa Nacional · ${cupFixture.round}`);
    expect(text()).not.toContain("Liga · Jornada");
    expect(phase()).toBe("preview");

    vi.useFakeTimers();
    await click(buttonExact("INICIAR PARTIDO"), "INICIAR PARTIDO");
    // El arranque de copa simula el resto de la ronda por capas (async).
    for (let i = 0; i < 200 && phase() !== "playing"; i++) await advanceClock(50);
    expect(phase()).toBe("playing");
    expect(container?.querySelector(".tv-scorebug")).toBeTruthy();

    await click(buttonExact("4x"), "4x");
    const log: DriveLog = {
      orders: [],
      orderKinds: [],
      moments: 0,
      penalties: 0,
      halftimeSeen: false,
      lineupDetours: 0,
      maxMinute: 0,
      extraTimeSeen: false,
      shootoutSeen: false,
    };
    // Copa entera hasta el descanso y «Al final» en la segunda parte: si
    // hay empate, el conductor resuelve prórroga y tanda con los mismos
    // botones que Álvaro.
    await driveMatch(log, { skipToEndAfterHalftime: true });
    console.log(`[partido-entero] copa log=${JSON.stringify(log)}`);

    expect(log.halftimeSeen, "en copa nunca se llegó al descanso").toBe(true);
    const headline = expectFinalStory();
    const played = expectResultRecorded(cupFixture.id, (s) => {
      for (const list of Object.values(s.cupFixtures ?? {})) {
        if (!Array.isArray(list)) continue;
        const found = (list as any[]).find((f: any) => f.id === cupFixture.id);
        if (found) return found;
      }
      return null;
    });
    const et = played.result.extraTime;
    const pens = played.result.penalties;
    const totalHome = played.result.homeGoals + Number(et?.homeGoals ?? 0);
    const totalAway = played.result.awayGoals + Number(et?.awayGoals ?? 0);
    expect(
      totalHome !== totalAway || pens,
      "la eliminatoria de copa quedó empatada sin prórroga ni penaltis",
    ).toBeTruthy();
    console.log(
      `[partido-entero] copa final ${totalHome}-${totalAway}` +
        `${pens ? ` (penaltis ${pens.homeGoals}-${pens.awayGoals})` : ""} «${headline}»`,
    );
  }, 300_000);

  it("copa empatada: prórroga completa, tanda de penaltis, ganador y vuelta sin bloqueo", async () => {
    // Semilla buscada jugando el camino entero (20-12-2026): Ceuta–CT
    // 0-0 en los 90', 0-0 en la prórroga y tanda 1-2. Sin trucos en el
    // motor: solo Math.random sembrado, como en los demás tests.
    let cupFixture: any = null;
    let log = emptyLog();
    for (let seed = 15851; seed < 16051 && !log.shootoutSeen; seed++) {
      seedRandom(seed);
      ({ cupFixture } = await setupCeutaCupFixture());
    console.log(
      `[partido-entero] copa-prorroga ${cupFixture.id} ${cupFixture.homeId}-${cupFixture.awayId} ronda=${cupFixture.round}`,
    );
    renderMatch({ fixtureId: cupFixture.id });
    expect(text()).toContain(`Copa Nacional · ${cupFixture.round}`);
    expect(phase()).toBe("preview");

    vi.useFakeTimers();
    await click(buttonExact("INICIAR PARTIDO"), "INICIAR PARTIDO");
    for (let i = 0; i < 200 && phase() !== "playing"; i++) await advanceClock(50);
    expect(phase()).toBe("playing");
    await click(buttonExact("4x"), "4x");

    // El conductor sigue el camino de Álvaro: descanso, «Al final» en la
    // segunda parte, «Ir a la prorroga» al empatar, descanso de la
    // prórroga en el 105' («Reanudar»), orden de lanzadores
    // («Comenzar tanda») y tanda hasta que hay ganador.
    log = emptyLog();
    await driveMatch(log, { skipToEndAfterHalftime: true });
    if (!log.shootoutSeen) { unmountMatch(); vi.useRealTimers(); }
    }
    console.log(`[partido-entero] copa-prorroga log=${JSON.stringify(log)}`);
    expect(log.halftimeSeen, "nunca se llegó al descanso").toBe(true);
    expect(log.extraTimeSeen, "no se jugó la prórroga").toBe(true);
    expect(log.shootoutSeen, "no se jugó la tanda de penaltis").toBe(true);
    expect(log.maxMinute, "la prórroga no llegó al 120'").toBeGreaterThanOrEqual(120);

    const headline = expectFinalStory();
    expect(text(), "el final tras la tanda no cuenta la tanda").toContain("TANDA DE PENALTIS");
    expect(headline, "el final no cuenta la tanda").toMatch(/tanda/i);
    const played = expectResultRecorded(cupFixture.id, (sv) => {
      for (const list of Object.values(sv.cupFixtures ?? {})) {
        if (!Array.isArray(list)) continue;
        const found = (list as any[]).find((f: any) => f.id === cupFixture.id);
        if (found) return found;
      }
      return null;
    });
    // Empate en los 90' y en la prórroga; decide la tanda.
    expect(played.result.homeGoals).toBe(played.result.awayGoals);
    expect(played.result.extraTime, "la prórroga no quedó registrada").toBeTruthy();
    expect(played.result.extraTime.homeGoals).toBe(played.result.extraTime.awayGoals);
    expect(played.result.penalties, "la tanda no quedó registrada").toBeTruthy();
    expect(played.result.penalties.homeGoals).not.toBe(played.result.penalties.awayGoals);
    expect(
      (played.result.penalties.shootout ?? []).length,
      "la tanda registrada no trae lanzamientos",
    ).toBeGreaterThanOrEqual(6);
    const winnerId =
      played.result.penalties.homeGoals > played.result.penalties.awayGoals
        ? played.homeId
        : played.awayId;
    console.log(
      `[partido-entero] copa-prorroga final ${played.result.homeGoals}-${played.result.awayGoals} ` +
        `prórroga ${played.result.extraTime.homeGoals}-${played.result.extraTime.awayGoals} ` +
        `penaltis ${played.result.penalties.homeGoals}-${played.result.penalties.awayGoals} ` +
        `ganador=${winnerId} «${headline}»`,
    );

    // Vuelta a la temporada: se simula el resto de la ronda de copa (no
    // la jornada de liga) y el ganador queda como clasificado de la
    // ronda (todos los cruces resueltos con ganador, sin empates vivos).
    const leagueResultsBefore = leagueResultCount();
    await returnToSeason();
    expect(leagueResultCount(), "al volver de copa se simuló la liga").toBe(leagueResultsBefore);
    const saveAfter = loadSave() as any;
    let roundFixtures: any[] = [];
    for (const list of Object.values(saveAfter.cupFixtures ?? {})) {
      if (!Array.isArray(list)) continue;
      if ((list as any[]).some((f: any) => f.id === cupFixture.id)) {
        roundFixtures = (list as any[]).filter(
          (f: any) => f.round === cupFixture.round && !f.promotionPlayoff,
        );
        break;
      }
    }
    expect(roundFixtures.length).toBeGreaterThan(1);
    for (const f of roundFixtures) {
      expect(f.result, `cruce de copa sin resolver al volver: ${f.id}`).toBeTruthy();
      const totalHome = f.result.homeGoals + Number(f.result.extraTime?.homeGoals ?? 0);
      const totalAway = f.result.awayGoals + Number(f.result.extraTime?.awayGoals ?? 0);
      expect(
        totalHome !== totalAway || f.result.penalties,
        `cruce de copa empatado sin ganador: ${f.id}`,
      ).toBeTruthy();
    }
    console.log(
      `[partido-entero] copa-prorroga ronda resuelta ${roundFixtures.length} cruces, ganador ${winnerId} clasificado`,
    );

    // Y avanzar al día siguiente no se bloquea tras prórroga y penaltis.
    unmountMatch();
    const before = usePlayersStore.getState().currentDate;
    const advanced = usePlayersStore.getState().advanceTime(1);
    const after = usePlayersStore.getState().currentDate;
    console.log(`[partido-entero] copa-prorroga avance de día ${before} -> ${after}`);
    expect(advanced, "avanzar al día siguiente quedó bloqueado tras la tanda").toBe(1);
    expect(after > before).toBe(true);
  }, 300_000);

  it("entrada directa sin matchType: etiqueta y vuelta de cada tipo de partido", async () => {
    // Auditoría 20-12-2026 (tarde): el arreglo de la mañana derivaba el
    // tipo del fixture solo para copa→CUP y europeo/continental→UCL.
    // Aquí entra SIN matchType en el estado del router (refresco /
    // entrada directa a /match con fixtureId) un partido de cada tipo
    // que puede llegar a la cabina, se juega con «Al final» (prórroga y
    // tanda si el empate las pide) y se vuelve a la temporada,
    // comprobando etiqueta pintada, resultado registrado en su
    // colección y qué se simula al volver (centinela de su competición
    // resuelto; la liga solo se simula en liga/playoff de liga).
    seedRandom(20261222);
    const save0 = (await freshCeutaCareer()) as any;
    const myLeague = save0.myLeague;
    const date = "2026-08-15";
    const opp = "rso";

    type Case = {
      name: string;
      label: string;
      fixture: any;
      insert: (save: any, fixture: any) => void;
      find: (save: any) => any;
      sentinel?: { fixture: any; insert: (save: any, fixture: any) => void; find: (save: any) => any };
      leagueSimulatedOnReturn: boolean;
    };
    const inList = (key: string) => (save: any, fixture: any) => {
      save[key] = [...(Array.isArray(save[key]) ? save[key] : []), fixture];
    };
    // En una partida real con ese partido, el Ceuta es participante de
    // la competición europea (si no, la vuelta no simula el resto del
    // día: isUserParticipatingInUCLPhase lo exige).
    const inEuropean = (comp: string, key: string) => (save: any, fixture: any) => {
      inList(key)(save, fixture);
      const state = save[comp] ?? { participants: [], table: [], bracket: null };
      if (!state.participants?.includes("ceuta")) {
        state.participants = [...(state.participants ?? []), "ceuta", opp, "rma", "bar"];
      }
      save[comp] = state;
    };
    const findInList = (key: string, id: string) => (save: any) =>
      (Array.isArray(save?.[key]) ? save[key] : []).find((f: any) => f.id === id);
    const inCup = (save: any, fixture: any) => {
      save.cupFixtures[myLeague] = [...(save.cupFixtures[myLeague] ?? []), fixture];
    };
    const findInCup = (id: string) => (save: any) =>
      (save?.cupFixtures?.[myLeague] ?? []).find((f: any) => f.id === id);
    const inLeague = (save: any, fixture: any) => {
      save.fixtures[myLeague] = [...(save.fixtures[myLeague] ?? []), fixture];
    };
    const findInLeague = (id: string) => (save: any) =>
      (save?.fixtures?.[myLeague] ?? []).find((f: any) => f.id === id);
    const inFaseL = (comp: any) => (save: any, fixture: any) => {
      const faseL = save.faseL ?? { competitions: {}, fixtures: [] };
      faseL.competitions = { ...(faseL.competitions ?? {}), [comp.id]: comp };
      faseL.fixtures = [...(faseL.fixtures ?? []), fixture];
      save.faseL = faseL;
    };
    const findInFaseL = (id: string) => (save: any) =>
      (save?.faseL?.fixtures ?? []).find((f: any) => f.id === id);
    const faseLFixture = (comp: any, extra: any) => ({
      competition: "cup",
      league: comp.id,
      matchday: 1,
      date,
      homeId: "ceuta",
      awayId: opp,
      faseLCompetition: comp.id,
      faseLName: comp.name,
      faseLKind: comp.kind,
      ...extra,
    });
    const sentinelFaseL = (comp: any, id: string, extra: any) => ({
      fixture: {
        competition: "cup",
        league: comp.id,
        matchday: 1,
        date,
        homeId: "rma",
        awayId: "bar",
        faseLCompetition: comp.id,
        faseLName: comp.name,
        faseLKind: comp.kind,
        ...extra,
        id,
      },
      insert: inFaseL(comp),
      find: findInFaseL(id),
    });

    const supercopa = {
      id: "supercopa-es",
      name: "Supercopa de España",
      kind: "supercup",
      participants: ["ceuta", opp, "rma", "bar"],
      champion: null,
      phase: "sf",
    };
    const intercontinental = {
      id: "clubworld",
      name: "Intercontinental",
      kind: "clubworld",
      participants: ["ceuta", opp, "rma", "bar"],
      champion: null,
      phase: "final",
    };
    const concacaf = {
      id: "concacaf",
      name: "Concacaf Champions Cup",
      kind: "concacaf",
      participants: ["ceuta", opp, "rma", "bar"],
      champion: null,
      phase: "qf",
    };
    const qualifying = {
      id: "qualifying-uel",
      name: "Europa League · Rondas clasificatorias",
      kind: "qualifying",
      participants: ["ceuta", opp, "rma", "bar"],
      champion: null,
      phase: "qualifying",
      europeanCompetition: "uel",
    };

    const cases: Case[] = [
      {
        name: "playoff de ascenso",
        label: "Playoff de ascenso · Semifinal",
        fixture: {
          id: "auditoria-playoff-ascenso",
          competition: "cup",
          league: myLeague,
          matchday: 987,
          round: "Semifinal",
          date,
          homeId: "ceuta",
          awayId: opp,
          promotionPlayoff: {
            country: "España",
            seasonStartYear: 2026,
            tieId: "auditoria-ascenso",
            stage: "sf",
            leg: 1,
            homeSeed: 3,
            awaySeed: 6,
            tiebreak: "penalties",
            hostLeague: myLeague,
          },
        },
        insert: inCup,
        find: findInCup("auditoria-playoff-ascenso"),
        // Sin centinela: al volver, la rama CUP simula la ronda de copa
        // del país con ese matchday; los otros cruces del playoff los
        // pone al día el calendario (auditoría de salto 19-12), no la
        // vuelta del partido. Aquí se exige resultado + liga intacta.
        leagueSimulatedOnReturn: false,
      },
      {
        name: "Champions League",
        label: "Champions League · Jornada 1",
        fixture: {
          id: "auditoria-ucl",
          competition: "ucl",
          league: "ucl",
          matchday: 1,
          round: "Jornada 1",
          date,
          homeId: "ceuta",
          awayId: opp,
        },
        insert: inEuropean("ucl", "uclFixtures"),
        find: findInList("uclFixtures", "auditoria-ucl"),
        sentinel: {
          fixture: {
            id: "auditoria-ucl-centinela",
            competition: "ucl",
            league: "ucl",
            matchday: 1,
            round: "Jornada 1",
            date,
            homeId: "rma",
            awayId: "bar",
          },
          insert: inEuropean("ucl", "uclFixtures"),
          find: findInList("uclFixtures", "auditoria-ucl-centinela"),
        },
        leagueSimulatedOnReturn: false,
      },
      {
        name: "Europa League",
        label: "Europa League · Jornada 1",
        fixture: {
          id: "auditoria-uel",
          competition: "uel",
          europeanCompetition: "uel",
          league: "uel",
          matchday: 78,
          round: "Jornada 1",
          date,
          homeId: "ceuta",
          awayId: opp,
        },
        insert: inEuropean("uel", "uelFixtures"),
        find: findInList("uelFixtures", "auditoria-uel"),
        sentinel: {
          fixture: {
            id: "auditoria-uel-centinela",
            competition: "uel",
            europeanCompetition: "uel",
            league: "uel",
            matchday: 78,
            round: "Jornada 1",
            date,
            homeId: "rma",
            awayId: "bar",
          },
          insert: inEuropean("uel", "uelFixtures"),
          find: findInList("uelFixtures", "auditoria-uel-centinela"),
        },
        leagueSimulatedOnReturn: false,
      },
      {
        name: "Conference League",
        label: "Conference League · Jornada 1",
        fixture: {
          id: "auditoria-uecl",
          competition: "uecl",
          europeanCompetition: "uecl",
          league: "uecl",
          matchday: 79,
          round: "Jornada 1",
          date,
          homeId: "ceuta",
          awayId: opp,
        },
        insert: inEuropean("uecl", "ueclFixtures"),
        find: findInList("ueclFixtures", "auditoria-uecl"),
        sentinel: {
          fixture: {
            id: "auditoria-uecl-centinela",
            competition: "uecl",
            europeanCompetition: "uecl",
            league: "uecl",
            matchday: 79,
            round: "Jornada 1",
            date,
            homeId: "rma",
            awayId: "bar",
          },
          insert: inEuropean("uecl", "ueclFixtures"),
          find: findInList("ueclFixtures", "auditoria-uecl-centinela"),
        },
        leagueSimulatedOnReturn: false,
      },
      {
        name: "Libertadores",
        label: "Copa Libertadores · Grupo A · J1",
        fixture: {
          id: "auditoria-libertadores",
          competition: "ucl",
          league: "libertadores",
          matchday: 1,
          round: "Grupo A · J1",
          date,
          homeId: "ceuta",
          awayId: opp,
        },
        insert: inList("libertadoresFixtures"),
        find: findInList("libertadoresFixtures", "auditoria-libertadores"),
        sentinel: {
          fixture: {
            id: "auditoria-libertadores-centinela",
            competition: "ucl",
            league: "libertadores",
            matchday: 1,
            round: "Grupo A · J1",
            date,
            homeId: "rma",
            awayId: "bar",
          },
          insert: inList("libertadoresFixtures"),
          find: findInList("libertadoresFixtures", "auditoria-libertadores-centinela"),
        },
        leagueSimulatedOnReturn: false,
      },
      {
        name: "AFC Champions",
        label: "AFC Champions League Elite · Grupo A · J1",
        fixture: {
          id: "auditoria-afc",
          competition: "ucl",
          league: "afc",
          matchday: 1,
          round: "Grupo A · J1",
          date,
          homeId: "ceuta",
          awayId: opp,
        },
        insert: inList("afcFixtures"),
        find: findInList("afcFixtures", "auditoria-afc"),
        sentinel: {
          fixture: {
            id: "auditoria-afc-centinela",
            competition: "ucl",
            league: "afc",
            matchday: 1,
            round: "Grupo A · J1",
            date,
            homeId: "rma",
            awayId: "bar",
          },
          insert: inList("afcFixtures"),
          find: findInList("afcFixtures", "auditoria-afc-centinela"),
        },
        leagueSimulatedOnReturn: false,
      },
      {
        name: "playoff de liga (MLS/liguilla)",
        label: "Playoffs · Jornada 39",
        fixture: {
          id: "auditoria-playoff-liga",
          competition: "league",
          league: myLeague,
          matchday: 39,
          round: "Playoffs",
          phaseId: "playoffs",
          phaseLabel: "Playoffs",
          countsForStandings: false,
          date,
          homeId: "ceuta",
          awayId: opp,
          leaguePlayoff: {
            kind: "mls-playoff",
            stage: "wildcard",
            tieId: "auditoria-mls",
            leg: 1,
            homeSeed: 8,
            awaySeed: 9,
            tiebreak: "penalties-no-extra-time",
            tournamentId: "mls-cup",
          },
        },
        insert: inLeague,
        find: findInLeague("auditoria-playoff-liga"),
        leagueSimulatedOnReturn: true,
      },
      {
        name: "liga",
        label: "Liga · Jornada 1",
        fixture: null, // el próximo partido real del Ceuta
        insert: () => undefined,
        find: () => null,
        leagueSimulatedOnReturn: true,
      },
      {
        name: "Ronda clasificatoria europea (fase L, ida)",
        label: "Europa League · Rondas clasificatorias · Ronda clasificatoria · Ida",
        fixture: faseLFixture(qualifying, {
          id: "auditoria-previa-uel-ida",
          date: "2026-08-06",
          round: "Ronda clasificatoria · Ida",
          faseLStage: "qualifying",
          liveKnockout: false,
          europeanCompetition: "uel",
        }),
        insert: inFaseL(qualifying),
        find: findInFaseL("auditoria-previa-uel-ida"),
        sentinel: sentinelFaseL(qualifying, "auditoria-previa-uel-centinela", {
          date: "2026-08-06",
          round: "Ronda clasificatoria · Ida",
          faseLStage: "qualifying",
          liveKnockout: false,
          europeanCompetition: "uel",
        }),
        leagueSimulatedOnReturn: false,
      },
      {
        name: "Concacaf ida (fase L, ida y vuelta)",
        label: "Concacaf Champions Cup · Cuartos · Ida",
        fixture: faseLFixture(concacaf, {
          id: "auditoria-concacaf-ida",
          date: "2026-11-18",
          round: "Cuartos · Ida",
          faseLStage: "qf",
          liveKnockout: false,
        }),
        insert: inFaseL(concacaf),
        find: findInFaseL("auditoria-concacaf-ida"),
        sentinel: sentinelFaseL(concacaf, "auditoria-concacaf-centinela", {
          date: "2026-11-18",
          round: "Cuartos · Ida",
          faseLStage: "qf",
          liveKnockout: false,
        }),
        leagueSimulatedOnReturn: false,
      },
      {
        name: "Intercontinental (fase L, partido único)",
        label: "Intercontinental · Final",
        fixture: faseLFixture(intercontinental, {
          id: "auditoria-intercontinental",
          date: "2026-12-22",
          round: "Final",
          faseLStage: "final",
          liveKnockout: true,
        }),
        insert: inFaseL(intercontinental),
        find: findInFaseL("auditoria-intercontinental"),
        sentinel: sentinelFaseL(intercontinental, "auditoria-intercontinental-centinela", {
          date: "2026-12-22",
          round: "Final",
          faseLStage: "final",
          liveKnockout: true,
        }),
        leagueSimulatedOnReturn: false,
      },
      {
        name: "Supercopa (fase L, partido único)",
        label: "Supercopa de España · Semifinales",
        fixture: faseLFixture(supercopa, {
          id: "auditoria-supercopa",
          date: "2027-01-16",
          round: "Semifinales",
          faseLStage: "sf",
          liveKnockout: true,
        }),
        insert: inFaseL(supercopa),
        find: findInFaseL("auditoria-supercopa"),
        sentinel: sentinelFaseL(supercopa, "auditoria-supercopa-centinela", {
          date: "2027-01-16",
          round: "Semifinales",
          faseLStage: "sf",
          liveKnockout: true,
        }),
        leagueSimulatedOnReturn: false,
      },
    ];

    for (const c of cases) {
      const save = loadSave() as any;
      let fixture = c.fixture;
      if (fixture) {
        c.insert(save, fixture);
        if (c.sentinel) c.sentinel.insert(save, c.sentinel.fixture);
        saveSave(save);
      } else {
        fixture = getMyNextFixtureAny(save) as any;
        expect(fixture, "el Ceuta no tiene próximo partido de liga").toBeTruthy();
        c.find = findInLeague(fixture.id);
        c.label = `Liga · Jornada ${fixture.matchday}`;
      }
      putClockOnMatchDate(fixture);
      usePlayersStore.setState({ pendingUserMatch: null });
      mock.navigations.length = 0;

      // Entrada directa: solo fixtureId, sin matchType.
      renderMatch({ fixtureId: fixture.id });
      expect(phase(), `${c.name}: no entra al previo`).toBe("preview");
      expect(text(), `${c.name}: etiqueta pintada`).toContain(c.label);
      expect(text(), `${c.name}: etiqueta de liga indebida`).not.toContain(
        c.name === "liga" ? "Copa Nacional" : "Liga · Jornada",
      );

      vi.useFakeTimers();
      await click(buttonExact("INICIAR PARTIDO"), "INICIAR PARTIDO");
      for (let i = 0; i < 300 && phase() !== "playing"; i++) await advanceClock(50);
      expect(phase(), `${c.name}: no arranca el partido`).toBe("playing");
      const log = emptyLog();
      await driveMatch(log, { skipToEndAfterStart: true });
      const headline = expectFinalStory();
      const played = expectResultRecorded(fixture.id, c.find);
      console.log(
        `[partido-entero] tipo=${c.name} etiqueta=«${c.label}» final=` +
          `${played.result.homeGoals + Number(played.result.extraTime?.homeGoals ?? 0)}-` +
          `${played.result.awayGoals + Number(played.result.extraTime?.awayGoals ?? 0)}` +
          `${played.result.penalties ? ` pens=${played.result.penalties.homeGoals}-${played.result.penalties.awayGoals}` : ""} «${headline}»`,
      );

      const leagueBefore = leagueResultCount();
      await returnToSeason();
      const leagueAfter = leagueResultCount();
      if (c.leagueSimulatedOnReturn) {
        expect(
          leagueAfter,
          `${c.name}: al volver no se simuló la jornada de liga`,
        ).toBeGreaterThan(leagueBefore);
      } else {
        expect(leagueAfter, `${c.name}: al volver se simuló la liga`).toBe(leagueBefore);
      }
      if (c.sentinel) {
        const sentinelAfter = c.sentinel.find(loadSave() as any);
        console.log(
          `[partido-entero] tipo=${c.name} centinela=${sentinelAfter ? (sentinelAfter.result ? "con resultado" : "sin resultado") : "no está"} faseL=${JSON.stringify(((loadSave() as any)?.faseL?.fixtures ?? []).filter((f: any) => String(f.id).startsWith("auditoria")).map((f: any) => [f.id, Boolean(f.result)]))}`,
        );
        expect(
          sentinelAfter?.result,
          `${c.name}: al volver no se simuló el resto de su competición (centinela sin resultado)`,
        ).toBeTruthy();
      }
      unmountMatch();
      vi.useRealTimers();

      if (c.name === "Champions League") {
        // Volver de «Editar alineación» (el botón previo a la prórroga):
        // la búsqueda de esa entrada no miraba uclFixtures y te echaba
        // a /season sin partido. Con el resultado ya registrado debe
        // reabrir el final, no navegar fuera.
        mock.navigations.length = 0;
        renderMatch({
          fixtureId: fixture.id,
          matchType: "UCL",
          returningFromLineupEdit: true,
        });
        expect(phase(), "volver de alineación en Champions no reabre el partido").toBe("done");
        expect(text()).toContain(c.label);
        expect(
          mock.navigations.some((n) => n.to === "/season"),
          "volver de alineación en Champions navegó a /season",
        ).toBe(false);
        unmountMatch();
      }
    }
  }, 900_000);


  it("ida fase L empatada no ofrece prórroga; partido único fase L sí", async () => {
    // El botón «Ir a la prorroga» miraba competition === "cup", y los
    // fixtures fase L nacen con esa competition: una ida de Concacaf o
    // de ronda clasificatoria empatada ofrecía prórroga en la ida.
    seedRandom(20261223);
    await freshCeutaCareer();
    const drawnResult = {
      homeGoals: 1,
      awayGoals: 1,
      events: [],
      cards: [],
      highlights: [],
      substitutions: [],
      injuries: [],
      homeLineup: [],
      awayLineup: [],
      xgHome: 1,
      xgAway: 1,
    };
    const insertDrawn = (fixture: any) => {
      const save = loadSave() as any;
      const faseL = save.faseL ?? { competitions: {}, fixtures: [] };
      faseL.fixtures = [...(faseL.fixtures ?? []), fixture];
      save.faseL = faseL;
      saveSave(save);
      usePlayersStore.setState({ pendingUserMatch: null });
      mock.navigations.length = 0;
    };

    insertDrawn({
      id: "auditoria-concacaf-ida-empatada",
      competition: "cup",
      league: "concacaf",
      matchday: 1,
      round: "Cuartos · Ida",
      date: "2026-11-18",
      homeId: "ceuta",
      awayId: "rso",
      faseLCompetition: "concacaf",
      faseLName: "Concacaf Champions Cup",
      faseLKind: "concacaf",
      faseLStage: "qf",
      liveKnockout: false,
      result: drawnResult,
    });
    renderMatch({
      fixtureId: "auditoria-concacaf-ida-empatada",
      matchType: "UCL",
      returningFromLineupEdit: true,
    });
    expect(phase()).toBe("done");
    expect(text()).toContain("Concacaf Champions Cup · Cuartos · Ida");
    expect(buttonExact("Ir a la prorroga"), "la ida empatada ofrece prórroga").toBeUndefined();
    expect(buttonContaining("Volver a la temporada")).toBeTruthy();
    unmountMatch();

    insertDrawn({
      id: "auditoria-supercopa-empatada",
      competition: "cup",
      league: "supercopa-es",
      matchday: 1,
      round: "Semifinales",
      date: "2027-01-16",
      homeId: "ceuta",
      awayId: "rso",
      faseLCompetition: "supercopa-es",
      faseLName: "Supercopa de España",
      faseLKind: "supercup",
      faseLStage: "sf",
      liveKnockout: true,
      result: drawnResult,
    });
    renderMatch({
      fixtureId: "auditoria-supercopa-empatada",
      matchType: "UCL",
      returningFromLineupEdit: true,
    });
    expect(phase()).toBe("done");
    expect(text()).toContain("Supercopa de España · Semifinales");
    expect(
      buttonExact("Ir a la prorroga"),
      "la supercopa empatada no ofrece prórroga",
    ).toBeTruthy();
    unmountMatch();
  }, 300_000);

  // ---------------------------------------------------------- vuelta
  // Auditoría 21-12-2026: la vuelta de eliminatoria a doble partido
  // jugada entera en la cabina, el hueco que dejó la auditoría de
  // prórroga del 20-12 (copa a partido único, ida fase L y partido
  // único fase L, ninguna vuelta). Fallos que cazó, jugando el partido
  // entero por la interfaz real:
  // 1. Vuelta europea con global empatado: la prórroga se rejuega en
  //    bucle acumulando goles (2-17 y sin poder salir), porque al
  //    acabar la prórroga/tanda solo se recargaba el fixture en la rama
  //    de copa y el botón «Ir a la prorroga» reaparecía.
  // 2. Vuelta fase L/continental (Concacaf, previas, Sudamericana) con
  //    global empatado: no ofrecía penaltis; la tanda la inventaba la
  //    progresión al confirmar el 90' y la siguiente ronda nacía con
  //    ese ganador falso, distinto del de la tanda jugada después.
  // 3. Penaltis directos registraban una prórroga 0-0 no jugada, y tras
  //    una prórroga europea se simulaba la copa nacional con ese
  //    matchday.
  // La regla por competición es la de la simulación CPU: Europa
  // prórroga+penaltis, playoff según su tiebreak, fase L/continental
  // penaltis directos. Semillas buscadas jugando el camino entero; la
  // ida se ajusta al marcador sembrado de la vuelta para empatar el
  // global sin trucos en el motor.
  const vueltaResult = (homeGoals: number, awayGoals: number) => ({
    homeGoals,
    awayGoals,
    events: [],
    cards: [],
    highlights: [],
    substitutions: [],
    injuries: [],
    homeLineup: [],
    awayLineup: [],
    xgHome: 1,
    xgAway: 1,
  });

  async function playWholeReturnLeg(fixtureId: string, label: string) {
    renderMatch({ fixtureId });
    expect(phase(), `${label}: no entra al previo`).toBe("preview");
    expect(text(), `${label}: etiqueta pintada`).toContain(label);
    vi.useFakeTimers();
    await click(buttonExact("INICIAR PARTIDO"), "INICIAR PARTIDO");
    for (let i = 0; i < 300 && phase() !== "playing"; i++) await advanceClock(50);
    expect(phase(), `${label}: no arranca el partido`).toBe("playing");
    const log = emptyLog();
    await driveMatch(log, { skipToEndAfterStart: true });
    expect(phase(), `${label}: no termina`).toBe("done");
    // Al acabar no puede reaparecer el botón de prórroga/penaltis: era
    // el bucle que rejuega la prórroga acumulando goles.
    expect(buttonExact("Ir a la prorroga"), `${label}: reofrece prórroga`).toBeUndefined();
    expect(buttonExact("Ir a penaltis"), `${label}: reofrece penaltis`).toBeUndefined();
    expect(buttonContaining("Volver a la temporada"), `${label}: sin vuelta`).toBeTruthy();
    const headline = expectFinalStory();
    return { log, headline };
  }

  async function setupUclReturnLeg(seed: number, leg1: [number, number]) {
    seedRandom(seed);
    await freshCeutaCareer();
    const save = loadSave() as any;
    save.ucl = {
      ...(save.ucl ?? {}),
      participants: ["ceuta", "rso", "rma", "bar"],
      table: save.ucl?.table ?? [],
      bracket: [
        {
          id: "R16-1",
          round: "r16",
          homeId: "rso",
          awayId: "ceuta",
          legOneMatchday: 90,
          legTwoMatchday: 97,
          isFinal: false,
        },
        {
          id: "R16-2",
          round: "r16",
          homeId: "bar",
          awayId: "rma",
          legOneMatchday: 90,
          legTwoMatchday: 97,
          isFinal: false,
        },
        {
          id: "QF-1",
          round: "qf",
          homeId: null,
          awayId: null,
          legOneMatchday: 104,
          legTwoMatchday: 111,
          isFinal: false,
        },
      ],
      phase: "r16",
    };
    save.uclFixtures = [
      ...(save.uclFixtures ?? []),
      {
        id: "ucl-r16-0-leg1",
        competition: "ucl",
        league: "ucl",
        matchday: 90,
        round: "R16-Leg1",
        date: "2027-03-03",
        homeId: "rso",
        awayId: "ceuta",
        result: vueltaResult(leg1[0], leg1[1]),
      },
      {
        id: "ucl-r16-0-leg2",
        competition: "ucl",
        league: "ucl",
        matchday: 97,
        round: "R16-Leg2",
        date: "2027-03-10",
        homeId: "ceuta",
        awayId: "rso",
      },
      {
        id: "ucl-r16-1-leg1",
        competition: "ucl",
        league: "ucl",
        matchday: 90,
        round: "R16-Leg1",
        date: "2027-03-03",
        homeId: "bar",
        awayId: "rma",
        result: vueltaResult(1, 0),
      },
      {
        id: "ucl-r16-1-leg2",
        competition: "ucl",
        league: "ucl",
        matchday: 97,
        round: "R16-Leg2",
        date: "2027-03-10",
        homeId: "rma",
        awayId: "bar",
      },
    ];
    saveSave(save);
    putClockOnMatchDate({ date: "2027-03-10" });
    usePlayersStore.setState({ pendingUserMatch: null });
  }

  it("vuelta europea con global empatado: prórroga decisiva y tanda si sigue empatado", async () => {
    // Primera pasada aprende el marcador de la vuelta y la segunda ajusta
    // la ida para empatar el global (independiente de la semilla/motor).
    await setupUclReturnLeg(20261224, [0, 0]);
    renderMatch({ fixtureId: "ucl-r16-0-leg2" });
    vi.useFakeTimers();
    await click(buttonExact("INICIAR PARTIDO"), "INICIAR PARTIDO");
    for (let i = 0; i < 300 && phase() !== "playing"; i++) await advanceClock(50);
    await driveMatch(emptyLog(), { skipToEndAfterStart: true });
    const learnedFirst = (loadSave() as any).uclFixtures.find((f: any) => f.id === "ucl-r16-0-leg2");
    const firstLeg2Score: [number, number] = [learnedFirst.result.homeGoals, learnedFirst.result.awayGoals];
    unmountMatch();
    vi.useRealTimers();
    await setupUclReturnLeg(20261224, firstLeg2Score);
    const first = await playWholeReturnLeg(
      "ucl-r16-0-leg2",
      "Champions League · Octavos · Vuelta",
    );
    expect(first.log.extraTimeSeen, "la vuelta europea no jugó prórroga").toBe(true);
    expect(first.log.maxMinute, "la prórroga no llegó al 120'").toBeGreaterThanOrEqual(120);
    const playedFirst = expectResultRecorded("ucl-r16-0-leg2", (sv) =>
      (sv.uclFixtures ?? []).find((f: any) => f.id === "ucl-r16-0-leg2"),
    );
    expect([playedFirst.result.homeGoals, playedFirst.result.awayGoals]).toEqual(firstLeg2Score);
    expect(playedFirst.result.extraTime, "prórroga no registrada").toBeTruthy();
    // Global tras la prórroga: si sigue empatado toca tanda; si no, no.
    const aggFirstHome = firstLeg2Score[1] + playedFirst.result.homeGoals + playedFirst.result.extraTime.homeGoals;
    const aggFirstAway = firstLeg2Score[0] + playedFirst.result.awayGoals + playedFirst.result.extraTime.awayGoals;
    if (aggFirstHome === aggFirstAway) {
      expect(first.log.shootoutSeen, "global empatado tras prórroga sin tanda").toBe(true);
      expect(playedFirst.result.penalties).toBeTruthy();
    } else {
      expect(first.log.shootoutSeen, "hubo tanda con la prórroga decisiva").toBe(false);
      expect(playedFirst.result.penalties).toBeUndefined();
    }
    console.log(
      `[partido-entero] vuelta-ucl global empatado prórroga ${playedFirst.result.extraTime.homeGoals}-${playedFirst.result.extraTime.awayGoals} «${first.headline}»`,
    );
    const leagueBeforeFirst = leagueResultCount();
    await returnToSeason();
    expect(leagueResultCount(), "al volver de Champions se simuló la liga").toBe(
      leagueBeforeFirst,
    );
    const sentinel = (loadSave() as any).uclFixtures.find(
      (f: any) => f.id === "ucl-r16-1-leg2",
    );
    expect(sentinel?.result, "al volver no se simuló el resto del día UCL").toBeTruthy();
    unmountMatch();
    vi.useRealTimers();

    // Prórroga empatada → tanda: se buscan semillas jugando el camino
    // entero (primera pasada aprende el marcador de la vuelta, segunda
    // ajusta la ida para empatar el global) hasta que la prórroga
    // también empata y decide la tanda.
    let pensCase: { headline: string; played: any } | null = null;
    for (const seed of [20261231, 20261228, 20261229, 20261230, 20270101, 20270102, 20270103]) {
      await setupUclReturnLeg(seed, [0, 0]);
      renderMatch({ fixtureId: "ucl-r16-0-leg2" });
      vi.useFakeTimers();
      await click(buttonExact("INICIAR PARTIDO"), "INICIAR PARTIDO");
      for (let i = 0; i < 300 && phase() !== "playing"; i++) await advanceClock(50);
      const learnLog = emptyLog();
      await driveMatch(learnLog, { skipToEndAfterStart: true });
      const learned = (loadSave() as any).uclFixtures.find(
        (f: any) => f.id === "ucl-r16-0-leg2",
      );
      const leg2Score: [number, number] = [learned.result.homeGoals, learned.result.awayGoals];
      unmountMatch();
      vi.useRealTimers();

      await setupUclReturnLeg(seed, leg2Score);
      const attempt = await playWholeReturnLeg(
        "ucl-r16-0-leg2",
        "Champions League · Octavos · Vuelta",
      );
      expect(attempt.log.extraTimeSeen, "la vuelta europea no jugó prórroga").toBe(true);
      const played = expectResultRecorded("ucl-r16-0-leg2", (sv) =>
        (sv.uclFixtures ?? []).find((f: any) => f.id === "ucl-r16-0-leg2"),
      );
      expect([played.result.homeGoals, played.result.awayGoals]).toEqual(leg2Score);
      if (attempt.log.shootoutSeen) {
        pensCase = { headline: attempt.headline, played };
        break;
      }
      await returnToSeason();
      unmountMatch();
      vi.useRealTimers();
    }
    expect(pensCase, "ninguna semilla llegó a tanda tras prórroga empatada").toBeTruthy();
    expect(pensCase!.headline, "el final no cuenta la tanda").toMatch(/tanda/i);
    const playedSecond = pensCase!.played;
    // Global empatado también tras la prórroga; decide la tanda.
    const aggSecondHome =
      playedSecond.result.awayGoals +
      playedSecond.result.homeGoals +
      playedSecond.result.extraTime.homeGoals;
    const aggSecondAway =
      playedSecond.result.homeGoals +
      playedSecond.result.awayGoals +
      playedSecond.result.extraTime.awayGoals;
    expect(aggSecondHome).toBe(aggSecondAway);
    expect(playedSecond.result.penalties, "tanda no registrada").toBeTruthy();
    expect(playedSecond.result.penalties.homeGoals).not.toBe(
      playedSecond.result.penalties.awayGoals,
    );
    expect(
      (playedSecond.result.penalties.shootout ?? []).length,
      "la tanda registrada no trae lanzamientos",
    ).toBeGreaterThanOrEqual(6);
    console.log(
      `[partido-entero] vuelta-ucl prórroga empatada, tanda ${playedSecond.result.penalties.homeGoals}-${playedSecond.result.penalties.awayGoals} «${pensCase!.headline}»`,
    );
    await returnToSeason();
    const afterSecond = (loadSave() as any).uclFixtures.find(
      (f: any) => f.id === "ucl-r16-0-leg2",
    );
    expect(
      [afterSecond.result.penalties.homeGoals, afterSecond.result.penalties.awayGoals],
      "la tanda cambió al volver a la temporada",
    ).toEqual([
      playedSecond.result.penalties.homeGoals,
      playedSecond.result.penalties.awayGoals,
    ]);
    unmountMatch();
    vi.useRealTimers();
  }, 900_000);

  it("vuelta fase L y Sudamericana con global empatado: penaltis directos y clasificado de la tanda", async () => {
    // Concacaf: primera pasada aprende el marcador y la segunda ajusta la
    // ida para empatar el global. Regla CPU fase L: penaltis directos.
    const setupConcacaf = async (leg1: [number, number]) => {
    seedRandom(20261225);
    await freshCeutaCareer();
    {
      const save = loadSave() as any;
      const comp = {
        id: "concacaf",
        name: "Concacaf Champions Cup",
        kind: "concacaf",
        participants: ["ceuta", "rso", "rma", "bar"],
        champion: null,
        phase: "qf",
      };
      const fx = (id: string, round: string, homeId: string, awayId: string, result?: any) => ({
        id,
        competition: "cup",
        league: "concacaf",
        matchday: 1,
        round,
        date: round.includes("Ida") ? "2026-11-18" : "2026-12-02",
        homeId,
        awayId,
        faseLCompetition: "concacaf",
        faseLName: "Concacaf Champions Cup",
        faseLKind: "concacaf",
        faseLStage: "qf",
        liveKnockout: false,
        ...(result ? { result } : {}),
      });
      save.faseL = {
        seasonStartYear: 2026,
        competitions: { concacaf: comp },
        fixtures: [
          fx("concacaf-qf-1-l1", "Cuartos · Ida", "rso", "ceuta", vueltaResult(leg1[0], leg1[1])),
          fx("concacaf-qf-1-l2", "Cuartos · Vuelta", "ceuta", "rso"),
          fx("concacaf-qf-2-l1", "Cuartos · Ida", "bar", "rma", vueltaResult(1, 0)),
          fx("concacaf-qf-2-l2", "Cuartos · Vuelta", "rma", "bar"),
        ],
      };
      saveSave(save);
      putClockOnMatchDate({ date: "2026-12-02" });
      usePlayersStore.setState({ pendingUserMatch: null });
    }
    };
    await setupConcacaf([0, 0]);
    renderMatch({ fixtureId: "concacaf-qf-1-l2" });
    vi.useFakeTimers();
    await click(buttonExact("INICIAR PARTIDO"), "INICIAR PARTIDO");
    for (let i = 0; i < 300 && phase() !== "playing"; i++) await advanceClock(50);
    await driveMatch(emptyLog(), { skipToEndAfterStart: true });
    const learnedConcacaf = (loadSave() as any).faseL.fixtures.find((f: any) => f.id === "concacaf-qf-1-l2");
    const concacafLeg2Score: [number, number] = [learnedConcacaf.result.homeGoals, learnedConcacaf.result.awayGoals];
    unmountMatch();
    vi.useRealTimers();
    await setupConcacaf(concacafLeg2Score);
    const concacaf = await playWholeReturnLeg(
      "concacaf-qf-1-l2",
      "Concacaf Champions Cup · Cuartos · Vuelta",
    );
    expect(concacaf.log.shootoutSeen, "la vuelta Concacaf no jugó la tanda").toBe(true);
    expect(concacaf.headline, "el final no cuenta la tanda").toMatch(/tanda/i);
    const playedConcacaf = expectResultRecorded("concacaf-qf-1-l2", (sv) =>
      (sv.faseL?.fixtures ?? []).find((f: any) => f.id === "concacaf-qf-1-l2"),
    );
    expect([playedConcacaf.result.homeGoals, playedConcacaf.result.awayGoals]).toEqual(concacafLeg2Score);
    expect(
      playedConcacaf.result.extraTime,
      "penaltis directos con prórroga falsa registrada",
    ).toBeUndefined();
    expect(playedConcacaf.result.penalties, "tanda no registrada").toBeTruthy();
    expect(playedConcacaf.result.penalties.homeGoals).not.toBe(
      playedConcacaf.result.penalties.awayGoals,
    );
    const concacafWinner =
      playedConcacaf.result.penalties.homeGoals > playedConcacaf.result.penalties.awayGoals
        ? "ceuta"
        : "rso";
    const concacafLoser = concacafWinner === "ceuta" ? "rso" : "ceuta";
    expect((playedConcacaf.result.penalties.shootout ?? []).length).toBeGreaterThanOrEqual(6);
    const leagueBeforeConcacaf = leagueResultCount();
    await returnToSeason();
    expect(leagueResultCount(), "al volver de Concacaf se simuló la liga").toBe(
      leagueBeforeConcacaf,
    );
    const faseLFixtures = (loadSave() as any).faseL?.fixtures ?? [];
    const sentinelConcacaf = faseLFixtures.find((f: any) => f.id === "concacaf-qf-2-l2");
    expect(sentinelConcacaf?.result, "al volver no se simuló el otro cruce").toBeTruthy();
    // La semifinal nace con el ganador de la tanda jugada (rso), no con
    // el de una tanda inventada al confirmar el 90'.
    const semi = faseLFixtures.find((f: any) => f.id === "concacaf-sf-1-l1");
    expect(semi, "no se generó la semifinal Concacaf").toBeTruthy();
    expect([semi.homeId, semi.awayId]).toContain(concacafWinner);
    expect([semi.homeId, semi.awayId]).not.toContain(concacafLoser);
    console.log(
      `[partido-entero] vuelta-concacaf global 3-3 tanda ${playedConcacaf.result.penalties.homeGoals}-${playedConcacaf.result.penalties.awayGoals} semifinal ${semi.homeId}-${semi.awayId}`,
    );
    unmountMatch();
    vi.useRealTimers();

    // Sudamericana entera: primera pasada aprende el marcador y la segunda
    // ajusta la ida para empatar el global; penaltis directos.
    const setupSudamericana = async (leg1: [number, number]) => {
    seedRandom(20261226);
    await freshCeutaCareer();
    {
      const save = loadSave() as any;
      const teams = [
        "ceuta", "rso", "rma", "bar", "atm", "sev", "bet", "val",
        "ath", "vil", "gir", "osa", "get", "mll", "esp", "cel",
      ];
      save.sudamericana = {
        phase: "r16",
        seasonStartYear: 2026,
        participants: teams,
        groups: [teams.slice(0, 8), teams.slice(8)],
        tables: [],
        champion: null,
      };
      const fx = (id: string, round: string, homeId: string, awayId: string, result?: any) => ({
        id,
        competition: "ucl",
        league: "sudamericana",
        matchday: 8,
        round,
        date: round.includes("Ida") ? "2026-08-13" : "2026-08-20",
        homeId,
        awayId,
        ...(result ? { result } : {}),
      });
      const fixtures: any[] = [
        fx("sudamericana-r16-1-l1", "Octavos · Ida", "rso", "ceuta", vueltaResult(leg1[0], leg1[1])),
        fx("sudamericana-r16-1-l2", "Octavos · Vuelta", "ceuta", "rso"),
        fx("sudamericana-r16-2-l1", "Octavos · Ida", "bar", "rma", vueltaResult(1, 0)),
        fx("sudamericana-r16-2-l2", "Octavos · Vuelta", "rma", "bar"),
      ];
      for (let tie = 3; tie <= 8; tie++) {
        const home = teams[(tie - 1) * 2];
        const away = teams[(tie - 1) * 2 + 1];
        fixtures.push(
          fx(`sudamericana-r16-${tie}-l1`, "Octavos · Ida", away, home, vueltaResult(0, 2)),
          fx(`sudamericana-r16-${tie}-l2`, "Octavos · Vuelta", home, away, vueltaResult(1, 0)),
        );
      }
      save.sudamericanaFixtures = fixtures;
      saveSave(save);
      putClockOnMatchDate({ date: "2026-08-20" });
      usePlayersStore.setState({ pendingUserMatch: null });
    }
    };
    await setupSudamericana([0, 0]);
    renderMatch({ fixtureId: "sudamericana-r16-1-l2" });
    vi.useFakeTimers();
    await click(buttonExact("INICIAR PARTIDO"), "INICIAR PARTIDO");
    for (let i = 0; i < 300 && phase() !== "playing"; i++) await advanceClock(50);
    await driveMatch(emptyLog(), { skipToEndAfterStart: true });
    const learnedSud = (loadSave() as any).sudamericanaFixtures.find((f: any) => f.id === "sudamericana-r16-1-l2");
    const sudLeg2Score: [number, number] = [learnedSud.result.homeGoals, learnedSud.result.awayGoals];
    unmountMatch();
    vi.useRealTimers();
    await setupSudamericana(sudLeg2Score);
    const sudamericana = await playWholeReturnLeg(
      "sudamericana-r16-1-l2",
      "Copa Sudamericana · Octavos · Vuelta",
    );
    expect(sudamericana.log.shootoutSeen, "la vuelta Sudamericana no jugó la tanda").toBe(true);
    expect(sudamericana.headline, "el final no cuenta la tanda").toMatch(/tanda/i);
    const playedSud = expectResultRecorded("sudamericana-r16-1-l2", (sv) =>
      (sv.sudamericanaFixtures ?? []).find((f: any) => f.id === "sudamericana-r16-1-l2"),
    );
    expect([playedSud.result.homeGoals, playedSud.result.awayGoals]).toEqual(sudLeg2Score);
    expect(playedSud.result.extraTime, "prórroga falsa en penaltis directos").toBeUndefined();
    expect(playedSud.result.penalties.homeGoals).not.toBe(playedSud.result.penalties.awayGoals);
    const sudWinner =
      playedSud.result.penalties.homeGoals > playedSud.result.penalties.awayGoals
        ? "ceuta"
        : "rso";
    const sudLoser = sudWinner === "ceuta" ? "rso" : "ceuta";
    expect((playedSud.result.penalties.shootout ?? []).length).toBeGreaterThanOrEqual(6);
    const leagueBeforeSud = leagueResultCount();
    await returnToSeason();
    expect(leagueResultCount(), "al volver de Sudamericana se simuló la liga").toBe(
      leagueBeforeSud,
    );
    const sudFixtures = (loadSave() as any).sudamericanaFixtures ?? [];
    const sentinelSud = sudFixtures.find((f: any) => f.id === "sudamericana-r16-2-l2");
    expect(sentinelSud?.result, "al volver no se simuló el resto de octavos").toBeTruthy();
    const quarter = sudFixtures.find((f: any) => f.id === "sudamericana-qf-1-l1");
    expect(quarter, "no se generaron los cuartos Sudamericana").toBeTruthy();
    expect([quarter.homeId, quarter.awayId], "el clasificado no es el de la tanda").toContain(
      sudWinner,
    );
    expect([quarter.homeId, quarter.awayId]).not.toContain(sudLoser);
    console.log(
      `[partido-entero] vuelta-sudamericana global 1-1 tanda ${playedSud.result.penalties.homeGoals}-${playedSud.result.penalties.awayGoals} cuartos ${quarter.homeId}-${quarter.awayId}`,
    );
    unmountMatch();
    vi.useRealTimers();
  }, 900_000);

  it("vuelta de playoff de ascenso: prórroga, penaltis directos o ventaja según su tiebreak", async () => {
    const setupPlayoff = async (tiebreak: string, seed = 20261227, leg1: [number, number] = [2, 0]) => {
      seedRandom(seed);
      await freshCeutaCareer();
      const save = loadSave() as any;
      const myLeague = save.myLeague;
      const meta = (leg: number) => ({
        country: "España",
        seasonStartYear: 2026,
        tieId: "vuelta-ascenso",
        stage: "sf",
        leg,
        homeSeed: leg === 1 ? 6 : 3,
        awaySeed: leg === 1 ? 3 : 6,
        tiebreak,
        hostLeague: myLeague,
      });
      save.cupFixtures[myLeague] = [
        ...(save.cupFixtures[myLeague] ?? []),
        {
          id: "vuelta-playoff-l1",
          competition: "cup",
          league: myLeague,
          matchday: 986,
          round: "Semifinal · Ida",
          date: "2027-06-05",
          homeId: "rso",
          awayId: "ceuta",
          promotionPlayoff: meta(1),
          result: vueltaResult(leg1[0], leg1[1]),
        },
        {
          id: "vuelta-playoff-l2",
          competition: "cup",
          league: myLeague,
          matchday: 987,
          round: "Semifinal · Vuelta",
          date: "2027-06-12",
          homeId: "ceuta",
          awayId: "rso",
          promotionPlayoff: meta(2),
        },
      ];
      saveSave(save);
      putClockOnMatchDate({ date: "2027-06-12" });
      usePlayersStore.setState({ pendingUserMatch: null });
    };
    const findPlayoff = (sv: any) => {
      for (const list of Object.values(sv.cupFixtures ?? {})) {
        if (!Array.isArray(list)) continue;
        const found = (list as any[]).find((f: any) => f.id === "vuelta-playoff-l2");
        if (found) return found;
      }
      return null;
    };
    // Global empatado en los tres casos; solo cambia la regla de
    // desempate. La semilla con tanda tras prórroga se busca jugando el
    // camino entero (aprender marcador, ajustar ida) y se reutiliza en
    // las otras dos reglas.
    let playoffSeed = 20261227;
    let playoffLeg1: [number, number] = [2, 0];
    let withExtraTime: { log: DriveLog; headline: string } | null = null;
    for (const seed of [20261227, 20261228, 20261229, 20261230, 20261231, 20270101]) {
      await setupPlayoff("penalties", seed, [0, 0]);
      renderMatch({ fixtureId: "vuelta-playoff-l2" });
      vi.useFakeTimers();
      await click(buttonExact("INICIAR PARTIDO"), "INICIAR PARTIDO");
      for (let i = 0; i < 300 && phase() !== "playing"; i++) await advanceClock(50);
      const learnLog = emptyLog();
      await driveMatch(learnLog, { skipToEndAfterStart: true });
      const learned = findPlayoff(loadSave() as any);
      const leg2Score: [number, number] = [learned.result.homeGoals, learned.result.awayGoals];
      unmountMatch();
      vi.useRealTimers();

      await setupPlayoff("penalties", seed, leg2Score);
      const attempt = await playWholeReturnLeg(
        "vuelta-playoff-l2",
        "Playoff de ascenso · Semifinal · Vuelta",
      );
      expect(attempt.log.extraTimeSeen, "playoff sin prórroga con global empatado").toBe(true);
      if (attempt.log.shootoutSeen) {
        playoffSeed = seed;
        playoffLeg1 = leg2Score;
        withExtraTime = attempt;
        break;
      }
      await returnToSeason();
      unmountMatch();
      vi.useRealTimers();
    }
    expect(withExtraTime, "ninguna semilla llegó a tanda en el playoff").toBeTruthy();
    const playedEt = expectResultRecorded("vuelta-playoff-l2", findPlayoff);
    expect(playedEt.result.extraTime, "prórroga no registrada").toBeTruthy();
    expect(playedEt.result.extraTime.homeGoals).toBe(playedEt.result.extraTime.awayGoals);
    expect(playedEt.result.penalties, "tanda no registrada").toBeTruthy();
    expect(playedEt.result.penalties.homeGoals).not.toBe(playedEt.result.penalties.awayGoals);
    await returnToSeason();
    unmountMatch();
    vi.useRealTimers();

    await setupPlayoff("penalties-no-extra-time", playoffSeed, playoffLeg1);
    const direct = await playWholeReturnLeg(
      "vuelta-playoff-l2",
      "Playoff de ascenso · Semifinal · Vuelta",
    );
    expect(direct.log.shootoutSeen, "playoff de penaltis directos sin tanda").toBe(true);
    expect(direct.log.maxMinute, "penaltis directos con prórroga jugada").toBeLessThan(120);
    const playedDirect = expectResultRecorded("vuelta-playoff-l2", findPlayoff);
    expect(playedDirect.result.extraTime, "prórroga falsa en penaltis directos").toBeUndefined();
    expect(playedDirect.result.penalties, "tanda no registrada").toBeTruthy();
    expect(
      playedDirect.result.penalties.homeGoals,
    ).not.toBe(playedDirect.result.penalties.awayGoals);
    await returnToSeason();
    unmountMatch();
    vi.useRealTimers();

    await setupPlayoff("advantage-after-extra-time", playoffSeed, playoffLeg1);
    const advantage = await playWholeReturnLeg(
      "vuelta-playoff-l2",
      "Playoff de ascenso · Semifinal · Vuelta",
    );
    expect(advantage.log.extraTimeSeen, "ventaja tras prórroga sin prórroga").toBe(true);
    expect(advantage.log.shootoutSeen, "ventaja deportiva con tanda").toBe(false);
    const playedAdvantage = expectResultRecorded("vuelta-playoff-l2", findPlayoff);
    expect(playedAdvantage.result.extraTime, "prórroga no registrada").toBeTruthy();
    expect(playedAdvantage.result.penalties, "ventaja deportiva con penaltis").toBeUndefined();
    await returnToSeason();
    unmountMatch();
    vi.useRealTimers();
    console.log("[partido-entero] vuelta-playoff global empatado en las tres reglas de desempate");
  }, 900_000);

  it("vuelta con partido empatado pero global no empatado no ofrece prórroga; matriz de botones", async () => {
    seedRandom(20261232);
    await freshCeutaCareer();
    const insertAndRender = (insert: (save: any) => void, fixtureId: string) => {
      const save = loadSave() as any;
      insert(save);
      saveSave(save);
      usePlayersStore.setState({ pendingUserMatch: null });
      mock.navigations.length = 0;
      renderMatch({ fixtureId, matchType: "UCL", returningFromLineupEdit: true });
      expect(phase(), `${fixtureId}: no reabre el final`).toBe("done");
    };

    // Europa: ida 2-0, vuelta 1-1 → global 3-1, clasifica el de la ida.
    insertAndRender((save) => {
      save.uclFixtures = [
        ...(save.uclFixtures ?? []),
        {
          id: "ucl-r16-0-leg1",
          competition: "ucl",
          league: "ucl",
          matchday: 90,
          round: "R16-Leg1",
          date: "2027-03-03",
          homeId: "rso",
          awayId: "ceuta",
          result: vueltaResult(2, 0),
        },
        {
          id: "ucl-r16-0-leg2",
          competition: "ucl",
          league: "ucl",
          matchday: 97,
          round: "R16-Leg2",
          date: "2027-03-10",
          homeId: "ceuta",
          awayId: "rso",
          result: vueltaResult(1, 1),
        },
      ];
    }, "ucl-r16-0-leg2");
    expect(text()).toContain("Champions League · Octavos · Vuelta");
    expect(buttonExact("Ir a la prorroga"), "vuelta europea con global decidido ofrece prórroga").toBeUndefined();
    expect(buttonExact("Ir a penaltis")).toBeUndefined();
    expect(buttonContaining("Volver a la temporada")).toBeTruthy();
    unmountMatch();

    // Fase L: ida 2-0, vuelta 0-0 → global 2-0, sin penaltis.
    insertAndRender((save) => {
      const fx = (id: string, round: string, homeId: string, awayId: string, result: any) => ({
        id,
        competition: "cup",
        league: "concacaf",
        matchday: 1,
        round,
        date: "2026-12-02",
        homeId,
        awayId,
        faseLCompetition: "concacaf",
        faseLName: "Concacaf Champions Cup",
        faseLKind: "concacaf",
        faseLStage: "qf",
        liveKnockout: false,
        result,
      });
      save.faseL = {
        ...(save.faseL ?? { seasonStartYear: 2026, competitions: {}, fixtures: [] }),
        fixtures: [
          ...(save.faseL?.fixtures ?? []),
          fx("concacaf-qf-1-l1", "Cuartos · Ida", "rso", "ceuta", vueltaResult(2, 0)),
          fx("concacaf-qf-1-l2", "Cuartos · Vuelta", "ceuta", "rso", vueltaResult(0, 0)),
        ],
      };
    }, "concacaf-qf-1-l2");
    expect(text()).toContain("Concacaf Champions Cup · Cuartos · Vuelta");
    expect(buttonExact("Ir a penaltis"), "vuelta fase L con global decidido ofrece penaltis").toBeUndefined();
    expect(buttonExact("Ir a la prorroga")).toBeUndefined();
    expect(buttonContaining("Volver a la temporada")).toBeTruthy();
    unmountMatch();

    // Ronda clasificatoria europea (fase L): global empatado → penaltis
    // directos, la regla CPU de las previas en el juego.
    insertAndRender((save) => {
      const fx = (id: string, round: string, homeId: string, awayId: string, result: any) => ({
        id,
        competition: "cup",
        league: "qualifying-uel",
        matchday: 1,
        round,
        date: "2026-08-13",
        homeId,
        awayId,
        faseLCompetition: "qualifying-uel",
        faseLName: "Europa League · Rondas clasificatorias",
        faseLKind: "qualifying",
        faseLStage: "qualifying",
        liveKnockout: false,
        europeanCompetition: "uel",
        result,
      });
      save.faseL = {
        ...(save.faseL ?? { seasonStartYear: 2026, competitions: {}, fixtures: [] }),
        fixtures: [
          ...(save.faseL?.fixtures ?? []),
          fx(
            "qualifying-uel-qualifying-1-l1",
            "Ronda clasificatoria · Ida",
            "rso",
            "ceuta",
            vueltaResult(1, 0),
          ),
          fx(
            "qualifying-uel-qualifying-1-l2",
            "Ronda clasificatoria · Vuelta",
            "ceuta",
            "rso",
            vueltaResult(1, 0),
          ),
        ],
      };
    }, "qualifying-uel-qualifying-1-l2");
    expect(text()).toContain(
      "Europa League · Rondas clasificatorias · Ronda clasificatoria · Vuelta",
    );
    expect(buttonExact("Ir a penaltis"), "previa con global empatado no ofrece penaltis").toBeTruthy();
    expect(buttonExact("Ir a la prorroga")).toBeUndefined();
    unmountMatch();

    // Playoff de liga a doble partido: global empatado → prórroga.
    insertAndRender((save) => {
      const meta = (leg: number) => ({
        kind: "european-playoff",
        stage: "sf",
        tieId: "vuelta-liga",
        leg,
        homeSeed: leg === 1 ? 6 : 3,
        awaySeed: leg === 1 ? 3 : 6,
        tiebreak: "penalties",
        tournamentId: "playoff",
      });
      save.fixtures[save.myLeague] = [
        ...(save.fixtures[save.myLeague] ?? []),
        {
          id: "vuelta-liga-l1",
          competition: "league",
          league: save.myLeague,
          matchday: 43,
          round: "Playoffs",
          phaseId: "playoffs",
          phaseLabel: "Playoffs",
          countsForStandings: false,
          date: "2027-05-20",
          homeId: "rso",
          awayId: "ceuta",
          leaguePlayoff: meta(1),
          result: vueltaResult(1, 0),
        },
        {
          id: "vuelta-liga-l2",
          competition: "league",
          league: save.myLeague,
          matchday: 44,
          round: "Playoffs",
          phaseId: "playoffs",
          phaseLabel: "Playoffs",
          countsForStandings: false,
          date: "2027-05-27",
          homeId: "ceuta",
          awayId: "rso",
          leaguePlayoff: meta(2),
          result: vueltaResult(1, 0),
        },
      ];
    }, "vuelta-liga-l2");
    expect(buttonExact("Ir a la prorroga"), "playoff de liga con global empatado sin prórroga").toBeTruthy();
    unmountMatch();

    // Playoff de ascenso con ventaja sin prórroga: global empatado y
    // clasifica el mejor clasificado, sin botón.
    insertAndRender((save) => {
      const meta = (leg: number) => ({
        country: "España",
        seasonStartYear: 2026,
        tieId: "vuelta-ventaja",
        stage: "sf",
        leg,
        homeSeed: leg === 1 ? 6 : 3,
        awaySeed: leg === 1 ? 3 : 6,
        tiebreak: "advantage-no-extra-time",
        hostLeague: save.myLeague,
      });
      save.cupFixtures[save.myLeague] = [
        ...(save.cupFixtures[save.myLeague] ?? []),
        {
          id: "vuelta-ventaja-l1",
          competition: "cup",
          league: save.myLeague,
          matchday: 986,
          round: "Semifinal · Ida",
          date: "2027-06-05",
          homeId: "rso",
          awayId: "ceuta",
          promotionPlayoff: meta(1),
          result: vueltaResult(1, 0),
        },
        {
          id: "vuelta-ventaja-l2",
          competition: "cup",
          league: save.myLeague,
          matchday: 987,
          round: "Semifinal · Vuelta",
          date: "2027-06-12",
          homeId: "ceuta",
          awayId: "rso",
          promotionPlayoff: meta(2),
          result: vueltaResult(1, 0),
        },
      ];
    }, "vuelta-ventaja-l2");
    expect(buttonExact("Ir a la prorroga"), "ventaja sin prórroga ofrece prórroga").toBeUndefined();
    expect(buttonExact("Ir a penaltis"), "ventaja sin prórroga ofrece penaltis").toBeUndefined();
    expect(buttonContaining("Volver a la temporada")).toBeTruthy();
    unmountMatch();
  }, 300_000);

  // ---------------------------------------------------------- finales
  // Auditoría 21-12-2026 (tarde): finales a partido único jugadas
  // enteras en la cabina, el hueco que dejaron la auditoría de
  // prórroga (copa preliminar empatada) y la de vuelta (doble
  // partido): ninguna final se había jugado del previo a «Volver a la
  // temporada» con empate a 90' → prórroga → penaltis comprobando que
  // el campeón registrado es el ganador real de la tanda. Regla de la
  // cabina para partido único eliminatorio: prórroga y penaltis
  // (decisiveTieResolution); la CPU de fase L/continental cuenta la
  // prórroga en vivo y solo inventa tanda si el calendario ya pasó.
  // Semillas buscadas jugando el camino entero hasta llegar a tanda;
  // en cada intento (también si la prórroga decide) el campeón tras
  // volver tiene que ser el ganador real y la liga no se simula.
  type FinalCase = {
    name: string;
    label: string;
    fixtureId: string;
    setup: (seed: number) => Promise<void>;
    find: (save: any) => any;
    championOf: (save: any) => string | null;
  };

  async function playFinalUntilShootout(c: FinalCase, seeds: number[]) {
    for (const seed of seeds) {
      await c.setup(seed);
      const { log, headline } = await playWholeReturnLeg(c.fixtureId, c.label);
      const played = expectResultRecorded(c.fixtureId, c.find);
      const totalHome =
        played.result.homeGoals + Number(played.result.extraTime?.homeGoals ?? 0);
      const totalAway =
        played.result.awayGoals + Number(played.result.extraTime?.awayGoals ?? 0);
      const pens = played.result.penalties;
      const winner =
        totalHome !== totalAway
          ? totalHome > totalAway
            ? played.homeId
            : played.awayId
          : pens
            ? pens.homeGoals > pens.awayGoals
              ? played.homeId
              : played.awayId
            : null;
      expect(winner, `${c.name}: la final quedó sin ganador`).toBeTruthy();
      const leagueBefore = leagueResultCount();
      await returnToSeason();
      const saveAfter = loadSave() as any;
      const after = c.find(saveAfter);
      if (pens) {
        expect(
          [after.result.penalties?.homeGoals, after.result.penalties?.awayGoals],
          `${c.name}: la tanda cambió al volver a la temporada`,
        ).toEqual([pens.homeGoals, pens.awayGoals]);
      }
      const champion = c.championOf(saveAfter);
      console.log(
        `[partido-entero] final=${c.name} seed=${seed} ${played.result.homeGoals}-${played.result.awayGoals}` +
          `${played.result.extraTime ? ` prórroga ${played.result.extraTime.homeGoals}-${played.result.extraTime.awayGoals}` : ""}` +
          `${pens ? ` penaltis ${pens.homeGoals}-${pens.awayGoals}` : ""}` +
          ` ganador=${winner} campeón=${champion} «${headline}»`,
      );
      expect(
        champion,
        `${c.name}: el campeón registrado no es el ganador real de la final`,
      ).toBe(winner);
      expect(leagueResultCount(), `${c.name}: al volver se simuló la liga`).toBe(leagueBefore);
      unmountMatch();
      vi.useRealTimers();
      if (log.shootoutSeen) {
        expect(log.extraTimeSeen, `${c.name}: tanda sin prórroga previa`).toBe(true);
        expect(log.maxMinute, `${c.name}: la prórroga no llegó al 120'`).toBeGreaterThanOrEqual(120);
        expect(played.result.homeGoals, `${c.name}: no empató a 90'`).toBe(
          played.result.awayGoals,
        );
        expect(played.result.extraTime, `${c.name}: prórroga no registrada`).toBeTruthy();
        expect(
          played.result.extraTime.homeGoals,
          `${c.name}: la prórroga no empató`,
        ).toBe(played.result.extraTime.awayGoals);
        expect(pens, `${c.name}: tanda no registrada`).toBeTruthy();
        expect(pens.homeGoals).not.toBe(pens.awayGoals);
        expect(
          (pens.shootout ?? []).length,
          `${c.name}: la tanda registrada no trae lanzamientos`,
        ).toBeGreaterThanOrEqual(6);
        expect(headline, `${c.name}: el final no cuenta la tanda`).toMatch(/tanda/i);
        return { seed, played, winner, headline };
      }
    }
    throw new Error(`${c.name}: ninguna semilla llegó a tanda tras prórroga empatada`);
  }

  const finalSeeds = Array.from({ length: 64 }, (_, i) => 20261241 + i);

  async function setupChampionsFinal(seed: number) {
    seedRandom(seed);
    await freshCeutaCareer();
    const save = loadSave() as any;
    save.ucl = {
      ...(save.ucl ?? {}),
      participants: ["ceuta", "rso", "rma", "bar"],
      table: save.ucl?.table ?? [],
      bracket: [
        {
          id: "F",
          round: "final",
          homeId: "ceuta",
          awayId: "rso",
          legOneMatchday: 339,
          legTwoMatchday: 339,
          isFinal: true,
        },
      ],
      phase: "final",
    };
    save.uclFixtures = [
      ...(save.uclFixtures ?? []).filter((f: any) => f.id !== "ucl-final"),
      {
        id: "ucl-final",
        competition: "ucl",
        league: "laliga2",
        matchday: 339,
        round: "Final",
        date: "2027-06-05",
        homeId: "ceuta",
        awayId: "rso",
      },
    ];
    save.uclChampion = null;
    saveSave(save);
    putClockOnMatchDate({ date: "2027-06-05" });
    usePlayersStore.setState({ pendingUserMatch: null });
  }

  async function setupCupFinal(seed: number) {
    seedRandom(seed);
    const save0 = (await freshCeutaCareer()) as any;
    const country = LEAGUES[save0.myLeague as LeagueId]?.country ?? "";
    const cupLeague = (getPrimaryLeagueForCountry(country) || save0.myLeague) as LeagueId;
    const seasonStartYear = getSeasonStartYear(save0.season);
    const schedule = getCupStructureForCountry(country, seasonStartYear).schedule;
    const finalStep = schedule[schedule.length - 1];
    expect(finalStep.round).toBe("Final");
    const [fixture] = buildNextRound(
      "cup",
      cupLeague,
      "Semifinales",
      ["ceuta", "rso"],
      { matchday: finalStep.matchday, round: "Final" },
      schedule.length - 1,
      seasonStartYear,
    ) as any[];
    const save = loadSave() as any;
    save.cupFixtures[cupLeague] = [
      ...(save.cupFixtures[cupLeague] ?? []).filter((f: any) => f.round !== "Final"),
      fixture,
    ];
    save.cupChampion = { ...(save.cupChampion ?? {}), [cupLeague]: null };
    saveSave(save);
    putClockOnMatchDate(fixture);
    usePlayersStore.setState({ pendingUserMatch: null });
    return { cupLeague, fixtureId: fixture.id as string };
  }

  function faseLFinalCase(
    name: string,
    comp: any,
    fixtures: any[],
    fixtureId: string,
    label: string,
    date: string,
  ): FinalCase {
    return {
      name,
      label,
      fixtureId,
      setup: async (seed: number) => {
        seedRandom(seed);
        await freshCeutaCareer();
        const save = loadSave() as any;
        save.faseL = {
          seasonStartYear: 2026,
          competitions: { [comp.id]: { ...comp, champion: null, phase: "final" } },
          fixtures: fixtures.map((f) => ({ ...f })),
        };
        saveSave(save);
        putClockOnMatchDate({ date });
        usePlayersStore.setState({ pendingUserMatch: null });
      },
      find: (sv: any) => (sv.faseL?.fixtures ?? []).find((f: any) => f.id === fixtureId),
      championOf: (sv: any) => sv.faseL?.competitions?.[comp.id]?.champion ?? null,
    };
  }

  const faseLFixtureFinal = (comp: any, extra: any) => ({
    competition: "cup",
    league: comp.id,
    matchday: 1,
    faseLCompetition: comp.id,
    faseLName: comp.name,
    faseLKind: comp.kind,
    liveKnockout: true,
    ...extra,
  });

  it("final de Champions y final de copa: empate, prórroga, penaltis y campeón real", async () => {
    await playFinalUntilShootout(
      {
        name: "Champions League",
        label: "Champions League · Final",
        fixtureId: "ucl-final",
        setup: setupChampionsFinal,
        find: (sv: any) => (sv.uclFixtures ?? []).find((f: any) => f.id === "ucl-final"),
        championOf: (sv: any) => sv.uclChampion ?? null,
      },
      finalSeeds,
    );

    // La final de copa se construye con buildNextRound (el sorteo
    // baraja local/visitante), así que su id se conoce al montar.
    let cupCase: FinalCase | null = null;
    for (const seed of finalSeeds) {
      const { cupLeague, fixtureId } = await setupCupFinal(seed);
      cupCase = {
        name: "Copa Nacional",
        label: "Copa Nacional · Final",
        fixtureId,
        setup: async () => undefined,
        find: (sv: any) =>
          (sv.cupFixtures?.[cupLeague] ?? []).find((f: any) => f.id === fixtureId),
        championOf: (sv: any) => sv.cupChampion?.[cupLeague] ?? null,
      };
      try {
        await playFinalUntilShootout(cupCase, [seed]);
        cupCase = null;
        break;
      } catch (error) {
        if (!String(error).includes("ninguna semilla llegó a tanda")) throw error;
      }
    }
    expect(cupCase, "ninguna semilla de copa llegó a tanda").toBeNull();
  }, 900_000);

  it("final de supercopa, Concacaf e Intercontinental: campeón real tras la tanda", async () => {
    const supercopa = {
      id: "supercopa-es",
      name: "Supercopa de España",
      kind: "supercup",
      participants: ["ceuta", "rso", "rma", "bar"],
    };
    await playFinalUntilShootout(
      faseLFinalCase(
        "Supercopa de España",
        supercopa,
        [
          faseLFixtureFinal(supercopa, {
            id: "supercopa-es-sf-1",
            round: "Semifinales",
            date: "2027-01-07",
            homeId: "ceuta",
            awayId: "rma",
            faseLStage: "sf",
            result: vueltaResult(2, 1),
          }),
          faseLFixtureFinal(supercopa, {
            id: "supercopa-es-sf-2",
            round: "Semifinales",
            date: "2027-01-08",
            homeId: "rso",
            awayId: "bar",
            faseLStage: "sf",
            result: vueltaResult(1, 0),
          }),
          faseLFixtureFinal(supercopa, {
            id: "supercopa-es-final",
            round: "Final",
            date: "2027-01-10",
            homeId: "ceuta",
            awayId: "rso",
            faseLStage: "final",
          }),
        ],
        "supercopa-es-final",
        "Supercopa de España · Final",
        "2027-01-10",
      ),
      finalSeeds,
    );

    const concacaf = {
      id: "concacaf",
      name: "Concacaf Champions Cup",
      kind: "concacaf",
      participants: ["ceuta", "rso", "rma", "bar"],
    };
    const concacafSf = (id: string, round: string, homeId: string, awayId: string, result: any) =>
      faseLFixtureFinal(concacaf, {
        id,
        round,
        date: round.includes("Ida") ? "2027-03-10" : "2027-03-24",
        homeId,
        awayId,
        faseLStage: "sf",
        liveKnockout: false,
        result,
      });
    await playFinalUntilShootout(
      faseLFinalCase(
        "Concacaf Champions Cup",
        concacaf,
        [
          concacafSf("concacaf-sf-1-l1", "Semifinales · Ida", "rma", "ceuta", vueltaResult(0, 2)),
          concacafSf("concacaf-sf-1-l2", "Semifinales · Vuelta", "ceuta", "rma", vueltaResult(1, 0)),
          concacafSf("concacaf-sf-2-l1", "Semifinales · Ida", "bar", "rso", vueltaResult(0, 1)),
          concacafSf("concacaf-sf-2-l2", "Semifinales · Vuelta", "rso", "bar", vueltaResult(2, 0)),
          faseLFixtureFinal(concacaf, {
            id: "concacaf-final",
            round: "Final",
            date: "2027-04-21",
            homeId: "ceuta",
            awayId: "rso",
            faseLStage: "final",
          }),
        ],
        "concacaf-final",
        "Concacaf Champions Cup · Final",
        "2027-04-21",
      ),
      finalSeeds,
    );

    const intercontinental = {
      id: "clubworld",
      name: "Intercontinental",
      kind: "clubworld",
      participants: ["ceuta", "rso", "rma", "bar", "atm", "sev"],
    };
    await playFinalUntilShootout(
      faseLFinalCase(
        "Intercontinental",
        intercontinental,
        [
          faseLFixtureFinal(intercontinental, {
            id: "clubworld-challenger-1",
            round: "Challenger Cup",
            date: "2026-12-15",
            homeId: "rso",
            awayId: "rma",
            faseLStage: "challenger",
            result: vueltaResult(2, 0),
          }),
          faseLFixtureFinal(intercontinental, {
            id: "clubworld-final",
            round: "Final",
            date: "2026-12-22",
            homeId: "ceuta",
            awayId: "rso",
            faseLStage: "final",
          }),
        ],
        "clubworld-final",
        "Intercontinental · Final",
        "2026-12-22",
      ),
      finalSeeds,
    );
  }, 900_000);

  it("final continental Libertadores, Sudamericana y AFC: campeón real tras la tanda", async () => {
    const southAmericanFinal = (
      comp: "libertadores" | "sudamericana",
      name: string,
      date: string,
    ): FinalCase => ({
      name,
      label: `${name} · Final`,
      fixtureId: `${comp}-final`,
      setup: async (seed: number) => {
        seedRandom(seed);
        await freshCeutaCareer();
        const save = loadSave() as any;
        const other = comp === "libertadores" ? "sudamericana" : "libertadores";
        save[comp] = {
          phase: "final",
          seasonStartYear: 2026,
          participants: ["ceuta", "rso", "rma", "bar"],
          groups: [],
          tables: [],
          champion: null,
        };
        save[`${comp}Fixtures`] = [
          {
            id: `${comp}-final`,
            competition: "ucl",
            league: comp,
            matchday: 13,
            round: "Final",
            date,
            homeId: "ceuta",
            awayId: "rso",
          },
        ];
        save[`${comp}Champion`] = null;
        // La otra competición sudamericana ya cerró por calendario
        // antes de esta final; no debe simularse meses al volver.
        save[other] = {
          phase: "done",
          seasonStartYear: 2026,
          participants: ["rma", "bar"],
          groups: [],
          tables: [],
          champion: "rma",
        };
        save[`${other}Fixtures`] = [];
        save[`${other}Champion`] = "rma";
        saveSave(save);
        putClockOnMatchDate({ date });
        usePlayersStore.setState({ pendingUserMatch: null });
      },
      find: (sv: any) =>
        (sv[`${comp}Fixtures`] ?? []).find((f: any) => f.id === `${comp}-final`),
      championOf: (sv: any) => sv[comp]?.champion ?? sv[`${comp}Champion`] ?? null,
    });

    await playFinalUntilShootout(
      southAmericanFinal("libertadores", "Copa Libertadores", "2027-05-15"),
      finalSeeds,
    );
    await playFinalUntilShootout(
      southAmericanFinal("sudamericana", "Copa Sudamericana", "2027-05-22"),
      finalSeeds,
    );

    await playFinalUntilShootout(
      {
        name: "AFC Champions League Elite",
        label: "AFC Champions League Elite · Final",
        fixtureId: "afc-final",
        setup: async (seed: number) => {
          seedRandom(seed);
          await freshCeutaCareer();
          const save = loadSave() as any;
          save.afc = {
            phase: "final",
            seasonStartYear: 2026,
            participants: ["ceuta", "rso", "rma", "bar"],
            groups: [],
            tables: [],
            champion: null,
          };
          save.afcFixtures = [
            {
              id: "afc-final",
              competition: "ucl",
              league: "afc",
              matchday: 11,
              round: "Final",
              date: "2027-05-22",
              homeId: "ceuta",
              awayId: "rso",
            },
          ];
          save.afcChampion = null;
          saveSave(save);
          putClockOnMatchDate({ date: "2027-05-22" });
          usePlayersStore.setState({ pendingUserMatch: null });
        },
        find: (sv: any) => (sv.afcFixtures ?? []).find((f: any) => f.id === "afc-final"),
        championOf: (sv: any) => sv.afc?.champion ?? sv.afcChampion ?? null,
      },
      finalSeeds,
    );
  }, 900_000);

  it("refresco a mitad y tras el final: reanuda el minuto, no rejuega y goles/asistencias suman una vez", async () => {
    // Auditoría 29-12-2026: entrar desde temporada (season.tsx), iniciar,
    // refrescar al minuto 18 remontando con el MISMO estado del router
    // (sin resumeLive: eso solo lo pasa la vuelta de Cambios) volvía al
    // previo perdiendo minuto/cambios; y refrescar tras el final también
    // volvía al previo, rejugar sumaba goles/asistencias otra vez (1→2).
    seedRandom(20261220);
    const save = await freshCeutaCareer();
    const fixture = getMyNextFixtureAny(save) as any;
    expect(fixture, "el Ceuta no tiene próximo partido").toBeTruthy();
    putClockOnMatchDate(fixture);
    const loaded = loadSave() as any;
    // Estado exacto que pasa season.tsx al darle a jugar.
    const seasonState = {
      matchType: "LEAGUE",
      cupRound: undefined,
      fixtureId: fixture.id,
      matchLineup: loaded.lineups?.[loaded.myTeamId] ?? [],
      matchFormation: loaded.formations?.[loaded.myTeamId] ?? "Táctica 4-3-3",
      matchSubstitutes: loaded.substitutes?.[loaded.myTeamId] ?? [],
    };
    const statsBefore = new Map<string, { goals: number; assists: number; appearances: number }>(
      Object.entries(usePlayersStore.getState().stats).map(([id, s]: [string, any]) => [
        id,
        { goals: s.goals ?? 0, assists: s.assists ?? 0, appearances: s.appearances ?? 0 },
      ]),
    );
    const statDelta = (id: string, key: "goals" | "assists" | "appearances") =>
      ((usePlayersStore.getState().stats[id] as any)?.[key] ?? 0) -
      (statsBefore.get(id)?.[key] ?? 0);

    renderMatch(seasonState);
    expect(phase()).toBe("preview");
    vi.useFakeTimers();
    await click(buttonExact("INICIAR PARTIDO"), "INICIAR PARTIDO");
    await advanceClock(0);
    expect(phase()).toBe("playing");
    await driveUntilMinute(18);
    const minuteBeforeRefresh = cabinMinute();
    expect(minuteBeforeRefresh ?? 0).toBeGreaterThanOrEqual(18);
    const snapshotBefore = JSON.parse(sessionStorage.getItem("mc:live-match") ?? "null");
    expect(snapshotBefore?.fixtureId, "no hay snapshot vivo del partido en curso").toBe(fixture.id);
    expect(snapshotBefore?.minute).toBe(minuteBeforeRefresh);

    // Refresco a mitad: remontar con el mismo estado, sin resumeLive.
    unmountMatch();
    renderMatch(seasonState);
    expect(phase(), "al refrescar a mitad volvió al previo").toBe("playing");
    expect(cabinMinute(), "al refrescar a mitad se perdió el minuto").toBe(minuteBeforeRefresh);
    expect(buttonExact("INICIAR PARTIDO"), "al refrescar a mitad se puede reiniciar").toBeUndefined();
    const snapshotAfter = JSON.parse(sessionStorage.getItem("mc:live-match") ?? "null");
    expect(snapshotAfter?.subsUsed, "al refrescar se perdieron los cambios usados").toBe(
      snapshotBefore?.subsUsed,
    );
    expect(snapshotAfter?.lineup, "al refrescar se perdió el once en el campo").toEqual(
      snapshotBefore?.lineup,
    );

    // Terminar el partido reanudado con «Saltar» original.
    const skip = buttonExact("Saltar") ?? buttonExact("Saltar al final");
    await click(skip, "Saltar");
    await advanceClock(350);
    expectFinalStory();
    const played = expectResultRecorded(fixture.id, (s) =>
      (s.fixtures?.[s.myLeague] ?? []).find((f: any) => f.id === fixture.id),
    );
    expect(played.result.liveCommitted, "el final no quedó confirmado en la partida").toBe(true);
    expect(
      played.result.liveStatsCommitted,
      "el registro de goles/rendimiento no quedó marcado como hecho",
    ).toBe(true);

    // Delta exacto una vez: cada gol/asistencia de la crónica suma 1.
    const scoringEvents = (played.result.events ?? []).filter((e: any) =>
      ["goal", "penalty_goal", "free_kick_goal"].includes(e.type),
    );
    expect(scoringEvents.length, "la semilla no da goles para medir el delta").toBeGreaterThan(0);
    const expectedGoals = new Map<string, number>();
    const expectedAssists = new Map<string, number>();
    for (const e of scoringEvents) {
      if (e.scorerId) expectedGoals.set(e.scorerId, (expectedGoals.get(e.scorerId) ?? 0) + 1);
      if (e.assistId) expectedAssists.set(e.assistId, (expectedAssists.get(e.assistId) ?? 0) + 1);
    }
    const assertStatsOnce = (when: string) => {
      for (const [id, goals] of expectedGoals) {
        expect(statDelta(id, "goals"), `${when}: goles de ${id} no suman exactamente una vez`).toBe(goals);
      }
      for (const [id, assists] of expectedAssists) {
        expect(statDelta(id, "assists"), `${when}: asistencias de ${id} no suman exactamente una vez`).toBe(
          assists,
        );
      }
      const participantIds = [
        ...new Set((played.result.ratings ?? []).map((r: any) => r.playerId).filter(Boolean)),
      ] as string[];
      expect(participantIds.length, "el final no trae participantes con nota").toBeGreaterThan(0);
      for (const id of participantIds) {
        expect(statDelta(id, "appearances"), `${when}: apariciones de ${id} no suman exactamente una vez`).toBe(1);
      }
    };
    assertStatsOnce("tras el final");
    console.log(
      `[partido-entero] refresco final ${played.result.homeGoals}-${played.result.awayGoals} ` +
        `goles=${scoringEvents.length} asistencias=${[...expectedAssists.values()].reduce((a, b) => a + b, 0)} ` +
        `minutoRefresco=${minuteBeforeRefresh} cambios=${snapshotBefore?.subsUsed ?? 0}`,
    );

    // Refresco tras el final (dos veces): final directo, sin rejugar.
    for (let i = 0; i < 2; i++) {
      unmountMatch();
      renderMatch(seasonState);
      expect(phase(), `refresco tras el final nº${i + 1} volvió al previo`).toBe("done");
      expect(text()).toContain("Informe del encuentro");
      expect(buttonExact("INICIAR PARTIDO"), "tras el final se puede rejugar").toBeUndefined();
      expect(buttonExact("Saltar"), "tras el final se puede saltar otra vez").toBeUndefined();
      assertStatsOnce(`refresco tras el final nº${i + 1}`);
    }
  }, 300_000);

});
