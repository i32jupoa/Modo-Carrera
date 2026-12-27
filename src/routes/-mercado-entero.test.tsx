/**
 * Auditoría 22-12-2026 (tarde): camino entero de mercado del usuario,
 * tal como lo haría Álvaro en pantalla, no por piezas.
 *
 * Camino ejercido (jsdom, sin navegador real ni su save; la raíz
 * MarketClock/GameDayBar/ceremonia se monta una vez y solo cambia la
 * página, como al navegar en el navegador):
 *  1. Nueva carrera con el Real Madrid por el mismo camino que «Nueva
 *     carrera» (newSave + initializeUserSquadRoles + addSaveToMultiple
 *     + saveSave), ventana de verano abierta (1 jul).
 *  2. Entrar a Mercado, buscar un jugador por nombre, Negociar, enviar
 *     oferta generosa, avanzar día a día con «Avanzar día» respondiendo
 *     en pantalla (contraoferta del club / condiciones del jugador)
 *     hasta «Cerrar fichaje». Invariantes: plantilla +1 sin duplicado,
 *     sale del club origen, presupuesto baja exactamente el importe,
 *     masa salarial sube exactamente la ficha, historial con la
 *     operación, ceremonia y Plantilla con el jugador.
 *  3. Ofertas recibidas: ninguna cesión puede decir «0 meses» (la
 *     cláusula real es 12 en verano); aceptar una oferta de traspaso en
 *     pantalla y avanzar días hasta que el jugador decide y se liquida:
 *     plantilla −1, club motor = comprador, historial con el importe.
 *  4. Salto de calendario al 2 de septiembre: ventana cerrada (aviso,
 *     Negociar deshabilitado), historial Entradas/Salidas filtrable por
 *     ventana (verano sí, invierno no) y año, sin operaciones en el
 *     periodo cerrado.
 *  5. Salto al 5 de enero: ventana de invierno abierta, Negociar
 *     habilitado, Plantilla sin explotar.
 *
 * Solo se simula el router, igual que en -entrada-rutas.test.tsx.
 * La cuota de localStorage de jsdom se sube como en
 * -cierre-temporada.test.tsx (en el navegador el save vive en
 * IndexedDB); el historial de mercado también vive en IndexedDB, así
 * que una recarga completa no se puede ejercer aquí: se ejerce la
 * navegación sin desmontar la raíz, que es su camino en pantalla.
 *
 * @vitest-environment-options {"storageQuota": 2147483648}
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, createElement, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient } from "@tanstack/react-query";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const mock = vi.hoisted(() => ({
  pathname: "/transfers",
  queryClient: null as unknown,
  navigate: () => undefined,
  location: { pathname: "/transfers", state: null, search: {} },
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

import { initializeUserSquadRoles, loadSave, newSave, saveSave, squadOf } from "@/lib/store";
import { addSaveToMultiple, getCurrentSaveId, setCurrentSaveId } from "@/lib/savedGames";
import { usePlayersStore } from "@/store/playersStore";
import { getPlayer, listTransfers, listUserDeals, scoutPlayer } from "@/lib/transfers";
import { MarketClock } from "@/hooks/useMarketClock";
import { GameDayBar } from "@/components/GameDayBar";
import { TransferCeremonyHost } from "@/components/market/TransferCeremony";

const TEAM = "rma";
const log = (...a: unknown[]) => console.log("[mercado]", ...a);
const violations: string[] = [];
const check = (ok: boolean, label: string) => {
  log(ok ? "OK  " : "FALLO", label);
  if (!ok) violations.push(label);
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let savedId: string | null = null;
let root: Root | null = null;
let shellRoot: Root | null = null;
let container: HTMLDivElement | null = null;

function polyfills() {
  if (typeof window.matchMedia !== "function") {
    window.matchMedia = ((q: string) => ({
      matches: false,
      media: q,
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
  if (typeof Element.prototype.animate !== "function") {
    Element.prototype.animate = (() => ({
      cancel: () => undefined,
      finish: () => undefined,
      finished: Promise.resolve(),
    })) as never;
  }
  if (!Element.prototype.hasPointerCapture) Element.prototype.hasPointerCapture = () => false;
  if (!Element.prototype.setPointerCapture)
    Element.prototype.setPointerCapture = () => undefined;
  if (!Element.prototype.releasePointerCapture)
    Element.prototype.releasePointerCapture = () => undefined;
}

async function renderPage(pathname: string, component: ComponentType) {
  mock.pathname = pathname;
  mock.location.pathname = pathname;
  if (savedId) setCurrentSaveId(savedId);
  if (!shellRoot) {
    const shellEl = document.createElement("div");
    document.body.appendChild(shellEl);
    shellRoot = createRoot(shellEl);
    await act(async () => {
      shellRoot!.render(
        createElement(
          "div",
          null,
          createElement(MarketClock),
          createElement(GameDayBar),
          createElement(TransferCeremonyHost),
        ),
      );
    });
  }
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(createElement(component));
  });
  for (let i = 0; i < 80; i++) {
    const t = (container.textContent ?? "").replace(/\s+/g, " ").trim();
    if (t.length > 20 && !/^Cargando/.test(t)) break;
    await act(async () => {
      await sleep(50);
    });
  }
  return container;
}
function unmountPage() {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
}
afterEach(() => unmountPage());

const pageText = () => (container?.textContent ?? "").replace(/\s+/g, " ").trim();
const bodyText = () => (document.body.textContent ?? "").replace(/\s+/g, " ").trim();
function buttons(label?: string) {
  const all = [...document.querySelectorAll("button")] as HTMLButtonElement[];
  return label
    ? all.filter((b) => (b.textContent ?? "").replace(/\s+/g, " ").trim().includes(label))
    : all;
}
async function click(el: Element) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    await sleep(60);
  });
}
async function setInput(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  await act(async () => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await sleep(60);
  });
}
async function waitFor(label: string, fn: () => boolean, tries = 160) {
  for (let i = 0; i < tries; i++) {
    if (fn()) return true;
    await act(async () => {
      await sleep(100);
    });
  }
  log(`waitFor agotado: ${label}`);
  return false;
}
async function dismissCeremony() {
  for (let i = 0; i < 6; i++) {
    const btn = buttons().find(
      (b) => /^(Continuar|Despedir y continuar)$/.test((b.textContent ?? "").trim()) && !b.disabled,
    );
    if (!btn) return;
    log(`ceremonia: ${bodyText().slice(bodyText().indexOf("Oficial"), bodyText().indexOf("Oficial") + 220)}`);
    await click(btn);
    await act(async () => {
      await sleep(150);
    });
  }
}
async function advanceDay() {
  const before = usePlayersStore.getState().currentDate;
  const btn = buttons("Avanzar día").find((b) => !b.disabled);
  if (!btn) {
    log(`sin botón Avanzar día habilitado en ${before}`);
    return false;
  }
  await click(btn);
  await waitFor(`fecha > ${before}`, () => usePlayersStore.getState().currentDate > before, 60);
  await act(async () => {
    await sleep(120);
  });
  await dismissCeremony();
  const st = usePlayersStore.getState();
  log(`día ${before} -> ${st.currentDate} budget=${st.budget} roster=${st.rosterIds.length}`);
  return st.currentDate > before;
}
const shownMonthLabel = () =>
  document.body.querySelector('[aria-label^="Calendario ·"]')?.getAttribute("aria-label") ?? "?";
async function jumpToDay(dayLabel: string, targetIso: string, monthsToFlip: number) {
  for (let i = 0; i < monthsToFlip; i++) {
    const before = shownMonthLabel();
    const next = document.body.querySelector('[aria-label="Mes siguiente"]');
    expect(next, "botón Mes siguiente").toBeTruthy();
    await click(next!);
    for (let w = 0; w < 60 && shownMonthLabel() === before; w++) {
      await act(async () => {
        await sleep(200);
      });
    }
    expect(shownMonthLabel()).not.toBe(before);
  }
  log(`mes visible: ${shownMonthLabel()}`);
  const cells = [...document.body.querySelectorAll('[role="button"][aria-label]')].filter(
    (el) => !el.closest('[aria-hidden="true"]'),
  );
  const cell = cells.find((el) => (el.getAttribute("aria-label") ?? "").includes(dayLabel));
  expect(cell, `celda «${dayLabel}»`).toBeTruthy();
  await click(cell!);
  const confirm = buttons("Confirmar salto")[0];
  expect(confirm, "Confirmar salto").toBeTruthy();
  const t0 = Date.now();
  await click(confirm!);
  for (let i = 0; i < 2400; i++) {
    await act(async () => {
      await sleep(250);
    });
    const date = usePlayersStore.getState().currentDate;
    const panelGone = !buttons("Confirmar salto")[0] && !buttons("Simulando")[0];
    const success = bodyText().includes("Calendario avanzado hasta el");
    if (date >= targetIso && panelGone && success) break;
    if (i === 2399) throw new Error(`salto a ${targetIso} no terminó; reloj ${date}`);
  }
  await act(async () => {
    await sleep(500);
  });
  await dismissCeremony();
  log(
    `salto a ${targetIso} en ${((Date.now() - t0) / 1000).toFixed(1)}s reloj=${usePlayersStore.getState().currentDate}`,
  );
}

let bought: { id: string; name: string; fee: number; wage: number } | null = null;
let sold: { id: string; name: string; fee: number; buyer: string } | null = null;

beforeAll(async () => {
  polyfills();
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
  const st = usePlayersStore.getState();
  log(
    `partida: reloj=${st.currentDate} budget=${st.budget} wageBudget=${st.wageBudget} wageBill=${st.wageBill} roster=${st.rosterIds.length}`,
  );
  expect(loadSave()?.myTeamId).toBe(TEAM);
}, 180_000);

describe("Mercado entero del usuario (Madrid)", () => {
  it(
    "buscar, ofertar, avanzar, cerrar fichaje; aceptar venta y liquidarla",
    async () => {
      const mod = (await import("@/routes/transfers")) as never as {
        Route: { component: ComponentType };
      };
      await renderPage("/transfers", mod.Route.component);
      await waitFor("mercado listo", () => buttons("Negociar").some((b) => !b.disabled), 200);
      check(pageText().includes("Mercado de fichajes"), "entra a Mercado de fichajes");
      check(pageText().includes("Ventana de verano"), "ventana de verano abierta el 1 de julio");

      // Objetivo asequible de otro club (solo para teclear su nombre).
      const date = usePlayersStore.getState().currentDate;
      const raw = usePlayersStore.getState().getRawPlayers?.() ?? [];
      const store0 = usePlayersStore.getState();
      const transferBudget = Math.max(0, store0.budget - store0.wageBudget);
      let target: {
        id: string;
        name: string;
        ovr: number;
        club: string;
        asking: number;
      } | null = null;
      for (const p of raw as Array<Record<string, unknown>>) {
        const ovr = Number(p.OVR);
        const age = Number(p.Age);
        if (!(ovr >= 74 && ovr <= 79 && age <= 27)) continue;
        const id = String(p.ID);
        const mp = getPlayer(id);
        if (!mp?.clubId || mp.clubId === TEAM) continue;
        const rep = scoutPlayer(id, TEAM, date);
        if (!rep?.available || rep.askingPrice <= 0) continue;
        if (rep.askingPrice * 1.6 > transferBudget * 0.8) continue;
        target = { id, name: String(p.Name), ovr, club: mp.clubId, asking: rep.askingPrice };
        break;
      }
      log(`objetivo: ${JSON.stringify(target)} transferBudget=${transferBudget}`);
      expect(target).toBeTruthy();
      const rosterBefore = [...store0.rosterIds];
      const originBefore = (squadOf(loadSave()!, target!.club) as unknown[]).length;

      const search = document.querySelector(
        '[aria-label="Buscar jugador por nombre"]',
      ) as HTMLInputElement;
      expect(search).toBeTruthy();
      await setInput(search, target!.name);
      await waitFor("resultado búsqueda", () => pageText().includes(target!.name));
      check(pageText().includes("1 jugador"), `búsqueda por nombre deja 1 jugador (${target!.name})`);
      const negotiate = buttons("Negociar").find((b) => !b.disabled);
      expect(negotiate, "botón Negociar habilitado").toBeTruthy();
      await click(negotiate!);
      await waitFor("modal oferta", () => buttons("Enviar oferta al club").length > 0);
      const amountM = Math.ceil((target!.asking * 1.6) / 1e6);
      const inputs = [...document.querySelectorAll('input[type="number"]')] as HTMLInputElement[];
      expect(inputs.length).toBeGreaterThan(0);
      await setInput(inputs[0], String(amountM));
      const submit = buttons("Enviar oferta al club")[0];
      check(!submit.disabled, `oferta de ${amountM}M€ enviable`);
      await click(submit);
      await act(async () => {
        await sleep(200);
      });

      let closed = false;
      let budgetAtConfirm = 0;
      let wageBillAtConfirm = 0;
      for (let day = 0; day < 45 && !closed; day++) {
        const deal = listUserDeals(undefined, usePlayersStore.getState().currentDate).find(
          (d) => d.playerId === target!.id && d.direction === "in",
        );
        log(
          `[compra ${day}] fecha=${usePlayersStore.getState().currentDate} stage=${deal?.stage} demand=${deal?.clubDemand} wageDem=${deal?.playerWageDemand}`,
        );
        if (!deal || deal.stage === "failed") break;
        if (deal.stage === "completed") {
          closed = true;
          break;
        }
        if (deal.stage === "club-counter") {
          const tab = buttons("Mis negociaciones")[0];
          if (tab) await click(tab);
          const resp = buttons("Responder").find((b) => !b.disabled);
          if (resp) {
            await click(resp);
            await waitFor("aceptar condiciones", () => buttons("Aceptar sus condiciones").length > 0);
            const acc = buttons("Aceptar sus condiciones")[0];
            if (acc && !acc.disabled) await click(acc);
            continue;
          }
        }
        if (deal.stage === "player-terms") {
          const tab = buttons("Mis negociaciones")[0];
          if (tab) await click(tab);
          const neg = buttons("Negociar con el jugador").find((b) => !b.disabled);
          if (neg) {
            await click(neg);
            await waitFor("enviar propuesta", () => buttons("Enviar propuesta").length > 0);
            const wageInputs = [
              ...document.querySelectorAll('input[type="number"]'),
            ] as HTMLInputElement[];
            const wageM = Math.max(0.5, Math.ceil((deal.playerWageDemand * 1.3) / 1e5) / 10);
            if (wageInputs[0]) await setInput(wageInputs[0], String(wageM));
            const send = buttons("Enviar propuesta")[0];
            if (send && !send.disabled) await click(send);
            continue;
          }
        }
        if (deal.stage === "ready") {
          const tab = buttons("Mis negociaciones")[0];
          if (tab) await click(tab);
          const confirm = buttons("Cerrar fichaje").find((b) => !b.disabled);
          if (confirm) {
            const st = usePlayersStore.getState();
            budgetAtConfirm = st.budget;
            wageBillAtConfirm = st.wageBill;
            await click(confirm);
            await act(async () => {
              await sleep(300);
            });
            closed =
              listUserDeals(undefined, usePlayersStore.getState().currentDate).find(
                (d) => d.playerId === target!.id,
              )?.stage === "completed";
            break;
          }
        }
        if (!(await advanceDay())) break;
      }
      const stBuy = usePlayersStore.getState();
      const histBuy = listTransfers().filter((r) => r.playerId === target!.id);
      log(
        `compra: closed=${closed} roster ${rosterBefore.length}->${stBuy.rosterIds.length} budgetΔconfirm=${stBuy.budget - budgetAtConfirm} wageBillΔconfirm=${stBuy.wageBill - wageBillAtConfirm} hist=${JSON.stringify(histBuy.map((r) => ({ fee: r.fee, wage: r.wage, from: r.fromClubId, to: r.toClubId, date: r.date })))}`,
      );
      check(closed, "fichaje cerrado en pantalla");
      check(stBuy.rosterIds.includes(target!.id), "fichado en plantilla");
      check(
        stBuy.rosterIds.filter((id) => id === target!.id).length === 1,
        "fichado sin duplicar en plantilla",
      );
      check(getPlayer(target!.id)?.clubId === TEAM, "club del motor = Madrid tras fichar");
      check(
        (squadOf(loadSave()!, target!.club) as unknown[]).length === originBefore - 1,
        `sale del club origen (${originBefore} -> ${(squadOf(loadSave()!, target!.club) as unknown[]).length})`,
      );
      if (histBuy.length === 1) {
        bought = {
          id: target!.id,
          name: target!.name,
          fee: histBuy[0].fee,
          wage: histBuy[0].wage,
        };
        check(
          stBuy.budget - budgetAtConfirm === -histBuy[0].fee,
          `presupuesto baja exactamente el importe (${stBuy.budget - budgetAtConfirm} vs ${-histBuy[0].fee})`,
        );
        check(
          stBuy.wageBill - wageBillAtConfirm === histBuy[0].wage,
          `masa salarial sube exactamente la ficha (${stBuy.wageBill - wageBillAtConfirm} vs ${histBuy[0].wage})`,
        );
      } else {
        check(false, `historial con exactamente 1 operación del fichado (${histBuy.length})`);
      }
      await dismissCeremony();

      // Plantilla con el fichado.
      unmountPage();
      const squadMod = (await import("@/routes/squad")) as never as {
        Route: { component: ComponentType };
      };
      await renderPage("/squad", squadMod.Route.component);
      check(pageText().includes("Plantilla"), "entra a Plantilla tras fichar");
      check(pageText().includes(target!.name), "Plantilla muestra al fichado");

      // Ofertas recibidas + venta aceptada en pantalla.
      unmountPage();
      await renderPage("/transfers", mod.Route.component);
      await waitFor("mercado listo 2", () => pageText().includes("Mercado de fichajes"), 100);
      const offersTab = buttons("Ofertas recibidas")[0];
      if (offersTab) await click(offersTab);
      await act(async () => {
        await sleep(300);
      });
      // Avanzar unos días en Ofertas recibidas hasta que llegue alguna
      // cesión: sin eso, la comprobación de «0 meses» sería vacía.
      for (let day = 0; day < 10; day++) {
        const live = listUserDeals(undefined, usePlayersStore.getState().currentDate).filter(
          (d) => d.direction === "out" && d.stage === "incoming",
        );
        if (live.some((d) => d.offer.type !== "permanent")) break;
        if (!(await advanceDay())) break;
        const tab2 = buttons("Ofertas recibidas")[0];
        if (tab2) await click(tab2);
        await act(async () => {
          await sleep(200);
        });
      }
      const incoming = listUserDeals(undefined, usePlayersStore.getState().currentDate).filter(
        (d) => d.direction === "out" && d.stage === "incoming",
      );
      log(
        `ofertas recibidas vivas: ${incoming.length} ${incoming.map((d) => `${d.playerName}:${d.offer.type}:${d.offer.amount}:${d.offer.clauses.loanDurationMonths}m`).join(" | ")}`,
      );
      const zeroMonths = incoming.filter(
        (d) =>
          d.offer.type !== "permanent" &&
          (d.clubMessage.includes("0 meses") || d.log.some((l) => l.text.includes("0 meses"))),
      );
      check(
        zeroMonths.length === 0,
        `ninguna oferta de cesión dice «0 meses» (${zeroMonths.length}: ${zeroMonths.map((d) => d.playerName).join(", ")})`,
      );
      check(!pageText().includes("0 meses"), "pantalla de ofertas sin «0 meses»");

      for (let attempt = 0; attempt < 6 && !sold; attempt++) {
        const tab = buttons("Ofertas recibidas")[0];
        if (tab) await click(tab);
        await act(async () => {
          await sleep(200);
        });
        const acceptBtn = buttons("Aceptar oferta").find((b) => !b.disabled);
        if (!acceptBtn) {
          log(`venta intento ${attempt}: sin botón Aceptar oferta; avanzando día`);
          if (!(await advanceDay())) break;
          continue;
        }
        const beforeIds = new Map(
          listUserDeals(undefined, usePlayersStore.getState().currentDate).map((d) => [
            d.id,
            d.stage,
          ]),
        );
        const rosterAtAccept = usePlayersStore.getState().rosterIds.length;
        const budgetAtAccept = usePlayersStore.getState().budget;
        await click(acceptBtn);
        await act(async () => {
          await sleep(300);
        });
        const accepted = listUserDeals(undefined, usePlayersStore.getState().currentDate).find(
          (d) => d.direction === "out" && d.stage === "player-decision" && beforeIds.get(d.id) === "incoming",
        );
        log(
          `venta intento ${attempt}: aceptada=${accepted ? `${accepted.playerName} ${accepted.offer.amount} de ${accepted.otherClubId} decide ${accepted.respondsOn}` : "NINGUNA"}`,
        );
        check(Boolean(accepted), "aceptar oferta pasa a decisión del jugador");
        if (!accepted) break;
        for (let day = 0; day < 12; day++) {
          const deal = listUserDeals(undefined, usePlayersStore.getState().currentDate).find(
            (d) => d.id === accepted.id,
          );
          log(
            `[venta ${attempt}/${day}] fecha=${usePlayersStore.getState().currentDate} stage=${deal?.stage}`,
          );
          if (!deal || deal.stage === "failed") break;
          if (deal.stage === "completed") {
            const st = usePlayersStore.getState();
            const hist = listTransfers().filter((r) => r.playerId === accepted.playerId);
            log(
              `venta liquidada: roster ${rosterAtAccept}->${st.rosterIds.length} budgetΔdesdeAceptar=${st.budget - budgetAtAccept} hist=${JSON.stringify(hist.map((r) => ({ fee: r.fee, from: r.fromClubId, to: r.toClubId, date: r.date })))}`,
            );
            check(!st.rosterIds.includes(accepted.playerId), "vendido fuera de plantilla");
            check(
              getPlayer(accepted.playerId)?.clubId === accepted.otherClubId,
              "club del motor = comprador tras vender",
            );
            check(
              Math.abs(st.budget - budgetAtAccept - accepted.offer.amount) <= 1_000_000,
              `presupuesto sube el importe de la venta, no el doble (Δ${st.budget - budgetAtAccept} vs importe ${accepted.offer.amount})`,
            );
            check(
              hist.length === 1 && hist[0].fee === accepted.offer.amount,
              `historial de venta con el importe aceptado (${hist[0]?.fee} vs ${accepted.offer.amount})`,
            );
            sold = {
              id: accepted.playerId,
              name: accepted.playerName,
              fee: accepted.offer.amount,
              buyer: accepted.otherClubId,
            };
            break;
          }
          if (!(await advanceDay())) break;
        }
        await dismissCeremony();
      }
      check(Boolean(sold), `venta aceptada y liquidada (${sold?.name} ${sold?.fee})`);

      expect(violations, `invariantes rotos:\n- ${violations.join("\n- ")}`).toEqual([]);
    },
    600_000,
  );

  it(
    "salto a septiembre cierra la ventana e historial filtra; salto a enero abre invierno",
    async () => {
      expect(bought, "compra previa del test anterior").toBeTruthy();
      const calMod = (await import("@/routes/calendar")) as never as {
        Route: { component: ComponentType };
      };
      await renderPage("/calendar", calMod.Route.component);
      const startMonth = usePlayersStore.getState().currentDate.slice(0, 7);
      log(`salto septiembre desde ${usePlayersStore.getState().currentDate}`);
      // Julio -> septiembre = 2 hojas (la venta puede dejarlo en julio).
      await jumpToDay("2 de septiembre", "2026-09-02", startMonth === "2026-07" ? 2 : 1);
      const stSep = usePlayersStore.getState();
      log(
        `septiembre: fecha=${stSep.currentDate} roster=${stSep.rosterIds.length} budget=${stSep.budget} historial=${listTransfers().length}`,
      );
      unmountPage();
      const mod = (await import("@/routes/transfers")) as never as {
        Route: { component: ComponentType };
      };
      await renderPage("/transfers", mod.Route.component);
      await waitFor("mercado sep", () => pageText().includes("Mercado de fichajes"), 100);
      await dismissCeremony();
      check(pageText().includes("Mercado cerrado"), "septiembre: aviso de mercado cerrado");
      check(
        buttons("Negociar").length > 0 && buttons("Negociar").every((b) => b.disabled),
        `septiembre: Negociar deshabilitado (${buttons("Negociar").filter((b) => !b.disabled).length} habilitados)`,
      );

      const entriesTab = buttons("Entradas")[0];
      if (entriesTab) await click(entriesTab);
      await act(async () => {
        await sleep(300);
      });
      check(pageText().includes(bought!.name), "Entradas (todo) muestra el fichaje de verano");
      const winterBtn = buttons("Invierno").find((b) => !b.disabled);
      if (winterBtn) await click(winterBtn);
      await act(async () => {
        await sleep(300);
      });
      check(!pageText().includes(bought!.name), "Entradas + Invierno oculta el fichaje de verano");
      const summerBtn = buttons("Verano").find((b) => !b.disabled);
      if (summerBtn) await click(summerBtn);
      await act(async () => {
        await sleep(300);
      });
      check(pageText().includes(bought!.name), "Entradas + Verano muestra el fichaje");
      const yearSel = document.querySelector(
        '[aria-label="Año de los fichajes"]',
      ) as HTMLSelectElement | null;
      check(Boolean(yearSel), "selector de año del historial presente");
      if (yearSel) {
        const values = [...yearSel.options].map((o) => o.value);
        check(values.includes("2026"), `año 2026 en el selector (${values.join(",")})`);
        await act(async () => {
          yearSel.value = "2026";
          yearSel.dispatchEvent(new Event("change", { bubbles: true }));
          await sleep(300);
        });
        check(pageText().includes(bought!.name), "Entradas + Verano + 2026 muestra el fichaje");
      }
      if (sold) {
        const exitsTab = buttons("Salidas")[0];
        if (exitsTab) await click(exitsTab);
        await act(async () => {
          await sleep(300);
        });
        check(pageText().includes(sold.name), "Salidas muestra la venta de verano");
      }
      const closedPeriod = listTransfers().filter(
        (r) => r.date > "2026-09-01" && r.date < "2027-01-01",
      );
      check(
        closedPeriod.length === 0,
        `sin operaciones en periodo cerrado sep-dic (${closedPeriod.length})`,
      );
      const userHist = listTransfers().filter(
        (r) => r.toClubId === TEAM || r.fromClubId === TEAM,
      );
      log(
        `historial usuario sep: ${userHist.map((r) => `${r.date}:${r.playerName}:${r.fromClubId}->${r.toClubId}:${r.fee}`).join(" | ")}`,
      );
      check(
        userHist.some((r) => r.playerId === bought!.id && r.fee === bought!.fee),
        "historial conserva la compra tras el salto",
      );

      // Enero: ventana de invierno.
      unmountPage();
      await renderPage("/calendar", calMod.Route.component);
      await jumpToDay("5 de enero", "2027-01-05", 4);
      unmountPage();
      await renderPage("/transfers", mod.Route.component);
      await waitFor("mercado ene", () => pageText().includes("Mercado de fichajes"), 100);
      await dismissCeremony();
      log(`mercado enero: ${pageText().slice(0, 400)}`);
      check(pageText().includes("Ventana de invierno"), "enero: ventana de invierno abierta");
      check(
        buttons("Negociar").some((b) => !b.disabled),
        `enero: Negociar habilitado (${buttons("Negociar").filter((b) => !b.disabled).length})`,
      );
      unmountPage();
      const squadMod = (await import("@/routes/squad")) as never as {
        Route: { component: ComponentType };
      };
      await renderPage("/squad", squadMod.Route.component);
      check(pageText().includes("Plantilla"), "enero: entra a Plantilla sin explotar");
      check(
        !pageText().includes("Esta página no ha cargado"),
        "enero: Plantilla sin pantalla de error",
      );

      expect(violations, `invariantes rotos:\n- ${violations.join("\n- ")}`).toEqual([]);
    },
    1_800_000,
  );
});
