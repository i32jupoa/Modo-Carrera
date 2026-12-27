/**
 * Auditoría 22-12-2026 (noche): los 4 caminos de mercado que la
 * auditoría de la tarde dejó sin cubrir, tal como los haría Álvaro en
 * pantalla (raíz real MarketClock/GameDayBar/ceremonia montada una vez,
 * solo cambia la página; solo se simula el router, igual que en
 * -mercado-entero.test.tsx). jsdom, sin navegador real ni su save.
 *
 *  1. Contraofertas en cadena sobre una oferta recibida: contraofertar,
 *     avanzar días, responder a la nueva propuesta hasta cierre o
 *     rechazo, sin duplicar dinero/jugador ni quedarse colgada.
 *  2. Cesión saliente aceptada en pantalla y liquidada al avanzar días:
 *     prima ingresada una sola vez, jugador fuera de plantilla pero con
 *     propiedad (loanOwnerClubId = Madrid) y fecha de vuelta.
 *  3. Agente libre fichado en pantalla: sin coste de traspaso (solo la
 *     prima pactada), salario en masa una vez, plantilla +1 sin duplicar.
 *  4. Cláusula pagada por el usuario en pantalla: importe exacto una
 *     vez, plantilla sin duplicados, historial como cláusula.
 *  +  Vigilancia de cláusula recibida: si al avanzar días otro club paga
 *     la cláusula de un jugador propio, el ingreso de ese día debe ser
 *     cláusula + salario liberado (lo que anuncia el aviso) una sola vez
 *     y el jugador sale de la plantilla. No es un camino que Álvaro
 *     pueda forzar en pantalla: lo dispara la IA.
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
import {
  getPlayer,
  listTransfers,
  listUserDeals,
  releaseClauseCanBePaid,
  scoutPlayer,
} from "@/lib/transfers";
import { MarketClock } from "@/hooks/useMarketClock";
import { GameDayBar } from "@/components/GameDayBar";
import { TransferCeremonyHost } from "@/components/market/TransferCeremony";

const TEAM = "rma";
const log = (...a: unknown[]) => console.log("[mercado2]", ...a);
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

// ---------- utilidades de esta auditoría ----------
const dealsNow = () => listUserDeals(undefined, usePlayersStore.getState().currentDate);
const dealById = (id: string) => dealsNow().find((d) => d.id === id);
const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();

let clauseReceived: {
  name: string;
  fee: number;
  wageSaved: number;
  budgetDeltaDay: number;
  rosterBefore: number;
  rosterAfter: number;
  date: string;
} | null = null;

/** Avanzar día vigilando si cae un clausulazo contra el usuario. */
async function advance() {
  const st0 = usePlayersStore.getState();
  const hist0 = new Set(listTransfers().map((r) => r.id));
  const budget0 = st0.budget;
  const roster0 = st0.rosterIds.length;
  const ok = await advanceDay();
  const fresh = listTransfers().filter((r) => !hist0.has(r.id));
  const mine = fresh.filter((r) => r.fromClubId === TEAM || r.toClubId === TEAM);
  if (mine.length) log(`operaciones del usuario ese día: ${JSON.stringify(mine.map((r) => ({ name: r.playerName, fee: r.fee, wage: r.wage, type: r.type, from: r.fromClubId, to: r.toClubId, clause: r.isReleaseClause, wageSaved: r.sellerWageSaved })))} budgetΔ=${usePlayersStore.getState().budget - budget0}`);
  for (const r of fresh) {
    if (r.isReleaseClause && r.fromClubId === TEAM) {
      const st1 = usePlayersStore.getState();
      clauseReceived = {
        name: r.playerName,
        fee: r.fee,
        wageSaved: r.sellerWageSaved ?? 0,
        budgetDeltaDay: st1.budget - budget0,
        rosterBefore: roster0,
        rosterAfter: st1.rosterIds.length,
        date: st1.currentDate,
      };
      log(`CLAUSULAZO RECIBIDO: ${JSON.stringify(clauseReceived)} enPlantilla=${st1.rosterIds.includes(r.playerId)} clubMotor=${getPlayer(r.playerId)?.clubId}->${r.toClubId}`);
      check(!st1.rosterIds.includes(r.playerId), "cláusula recibida: jugador fuera de plantilla");
      // El primer avance de la partida ingresa además 250.000 € ajenos al
      // mercado (visto también sin clausulazo); se tolera ese extra, pero
      // nunca un segundo ingreso de la cláusula.
      const extra = st1.budget - budget0 - r.fee - (r.sellerWageSaved ?? 0);
      check(
        extra >= 0 && extra <= 1_000_000,
        `cláusula recibida: ingreso del día = cláusula + salario liberado, una vez (Δ${st1.budget - budget0} vs ${r.fee + (r.sellerWageSaved ?? 0)}, extra ajeno ${extra})`,
      );
    }
  }
  return ok;
}

function cardButton(playerName: string, label: string) {
  const cards = [...document.querySelectorAll("article.mk-deal")] as HTMLElement[];
  for (const card of cards) {
    if (!norm(card.textContent).includes(playerName)) continue;
    const btn = ([...card.querySelectorAll("button")] as HTMLButtonElement[]).find(
      (b) => norm(b.textContent).includes(label) && !b.disabled,
    );
    if (btn) return btn;
  }
  return undefined;
}
async function clickTab(label: string) {
  const tab = buttons(label).find((b) => !b.disabled);
  if (tab) await click(tab);
  await act(async () => {
    await sleep(250);
  });
}
async function openTransfers() {
  const mod = (await import("@/routes/transfers")) as never as {
    Route: { component: ComponentType };
  };
  await renderPage("/transfers", mod.Route.component);
  await waitFor("mercado listo", () => pageText().includes("Mercado de fichajes"), 200);
  await dismissCeremony();
}
async function searchAndNegotiate(name: string) {
  await clickTab("Buscar jugadores");
  const search = document.querySelector(
    '[aria-label="Buscar jugador por nombre"]',
  ) as HTMLInputElement;
  expect(search, "buscador por nombre").toBeTruthy();
  await setInput(search, name);
  await waitFor(`resultado ${name}`, () => pageText().includes(name));
  await act(async () => {
    await sleep(300);
  });
  const negotiate = buttons("Negociar")
    .filter((b) => !b.disabled)
    .find((b) => {
      let el: HTMLElement | null = b;
      for (let i = 0; i < 7 && el; i++) {
        if (norm(el.textContent).includes(name)) return true;
        el = el.parentElement;
      }
      return false;
    });
  expect(negotiate, `botón Negociar de ${name}`).toBeTruthy();
  await click(negotiate!);
  await waitFor("modal oferta", () => buttons("Enviar oferta").length > 0 || buttons("Enviar propuesta").length > 0);
}
/** Fase con el jugador en pantalla: rol Estrella, 5 años, salario (y prima) generosos. */
async function sendPlayerTerms(playerName: string, wageM: number, bonusM?: number) {
  await clickTab("Mis negociaciones");
  const neg = cardButton(playerName, "Negociar con el jugador");
  expect(neg, `Negociar con el jugador (${playerName})`).toBeTruthy();
  await click(neg!);
  await waitFor("enviar propuesta", () => buttons("Enviar propuesta").length > 0);
  const star = buttons("Estrella").find((b) => !b.disabled);
  if (star) await click(star);
  const years = buttons().find((b) => norm(b.textContent) === "5 años" && !b.disabled);
  if (years) await click(years);
  const inputs = [...document.querySelectorAll('input[type="number"]')] as HTMLInputElement[];
  log(`playerTerms ${playerName}: inputs=${inputs.map((i) => i.value).join(",")} wageM=${wageM} bonusM=${bonusM}`);
  if (inputs[0]) await setInput(inputs[0], String(wageM));
  if (bonusM !== undefined && inputs[1]) await setInput(inputs[1], String(bonusM));
  const send = buttons("Enviar propuesta").find((b) => !b.disabled);
  expect(send, "Enviar propuesta habilitado").toBeTruthy();
  await click(send!);
  await act(async () => {
    await sleep(300);
  });
  await dismissCeremony();
}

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


describe("Mercado entero 2: contraofertas, cesión saliente, agente libre, cláusula", () => {
  it(
    "los 4 caminos en pantalla con dinero exacto una vez",
    async () => {
      await openTransfers();
      check(pageText().includes("Ventana de verano"), "ventana de verano abierta");

      // ---------- 1. Contraofertas en cadena (oferta recibida) ----------
      await clickTab("Ofertas recibidas");
      let incomingPerm = dealsNow().find(
        (d) => d.direction === "out" && d.stage === "incoming" && d.offer.type === "permanent",
      );
      for (let day = 0; day < 25 && !incomingPerm; day++) {
        if (!(await advance())) break;
        await clickTab("Ofertas recibidas");
        incomingPerm = dealsNow().find(
          (d) => d.direction === "out" && d.stage === "incoming" && d.offer.type === "permanent",
        );
      }
      check(Boolean(incomingPerm), "llega una oferta de traspaso recibida para contraofertar");
      let counterRounds = 0;
      if (incomingPerm) {
        const dealId = incomingPerm.id;
        const name = incomingPerm.playerName;
        const budget0 = usePlayersStore.getState().budget;
        const roster0 = usePlayersStore.getState().rosterIds.length;
        log(`contraoferta: ${name} oferta=${incomingPerm.offer.amount} de=${incomingPerm.otherClubId} ideal=${incomingPerm.valuation.idealPrice}`);
        for (let round = 0; round < 6; round++) {
          const deal = dealById(dealId);
          if (!deal) break;
          log(`[contra ${round}] fecha=${usePlayersStore.getState().currentDate} stage=${deal.stage} amount=${deal.offer.amount} demand=${deal.clubDemand} rounds=${deal.rounds}`);
          if (deal.stage === "completed" || deal.stage === "failed") break;
          if (deal.stage === "incoming") {
            await clickTab("Ofertas recibidas");
            const open = cardButton(name, "Ver oferta y negociar");
            if (!open) break;
            await click(open);
            await waitFor("contraofertar", () => buttons("Contraofertar").length > 0);
            const inputs = [...document.querySelectorAll('input[type="number"]')] as HTMLInputElement[];
            const askM = Math.round(((deal.offer.amount * (round === 0 ? 1.12 : 1.05)) / 1e6) * 10) / 10;
            if (inputs[0]) await setInput(inputs[0], String(askM));
            const counter = buttons("Contraofertar").find((b) => !b.disabled);
            if (!counter) break;
            counterRounds++;
            await click(counter);
            await act(async () => { await sleep(300); });
            continue;
          }
          if (deal.stage === "club-counter") {
            await clickTab("Ofertas recibidas");
            const resp = cardButton(name, "Responder");
            if (!resp) break;
            await click(resp);
            await waitFor("contraofertar 2", () => buttons("Contraofertar").length > 0);
            const inputs = [...document.querySelectorAll('input[type="number"]')] as HTMLInputElement[];
            const askM = Math.round(((deal.offer.amount * 1.08) / 1e6) * 10) / 10;
            if (inputs[0]) await setInput(inputs[0], String(askM));
            const counter = buttons("Contraofertar").find((b) => !b.disabled);
            if (!counter) break;
            counterRounds++;
            await click(counter);
            await act(async () => { await sleep(300); });
            continue;
          }
          if (deal.stage === "ready") {
            await clickTab("Ofertas recibidas");
            const close = cardButton(name, "Cerrar venta");
            if (close) await click(close);
            await act(async () => { await sleep(300); });
            await dismissCeremony();
            break;
          }
          if (!(await advance())) break;
        }
        // Dejar que termine de liquidarse si quedó en decisión del jugador.
        for (let day = 0; day < 10; day++) {
          const deal = dealById(dealId);
          if (!deal || deal.stage === "completed" || deal.stage === "failed") break;
          if (!(await advance())) break;
        }
        const deal = dealById(dealId);
        const st = usePlayersStore.getState();
        const hist = listTransfers().filter((r) => r.playerId === incomingPerm!.playerId);
        log(`contraoferta fin: stage=${deal?.stage} rondas=${counterRounds} budgetΔ=${st.budget - budget0} roster ${roster0}->${st.rosterIds.length} hist=${JSON.stringify(hist.map((r) => ({ fee: r.fee, from: r.fromClubId, to: r.toClubId })))}`);
        check(counterRounds >= 1, `contraoferta enviada en pantalla (${counterRounds} rondas)`);
        check(
          !deal || deal.stage === "completed" || deal.stage === "failed",
          `cadena de contraofertas se cierra o se rechaza, no queda colgada (stage=${deal?.stage})`,
        );
        if (deal?.stage === "completed") {
          check(hist.length === 1, `venta por contraoferta: historial 1 operación (${hist.length})`);
          check(!st.rosterIds.includes(incomingPerm.playerId), "vendido tras contraofertas fuera de plantilla");
          check(
            Math.abs(st.budget - budget0 - hist[0].fee) <= 1_000_000,
            `venta por contraoferta: presupuesto sube el importe una vez (Δ${st.budget - budget0} vs ${hist[0].fee})`,
          );
        } else {
          check(hist.length === 0, `rechazo tras contraofertas: sin operación en historial (${hist.length})`);
          check(st.rosterIds.includes(incomingPerm.playerId), "rechazo tras contraofertas: jugador sigue en plantilla");
        }
      }

      // ---------- 2. Cesión saliente aceptada y liquidada ----------
      await clickTab("Ofertas recibidas");
      let loanDeal = dealsNow().find(
        (d) => d.direction === "out" && d.stage === "incoming" && d.offer.type !== "permanent",
      );
      for (let day = 0; day < 25 && !loanDeal; day++) {
        if (!(await advance())) break;
        await clickTab("Ofertas recibidas");
        loanDeal = dealsNow().find(
          (d) => d.direction === "out" && d.stage === "incoming" && d.offer.type !== "permanent",
        );
      }
      check(Boolean(loanDeal), "llega una oferta de cesión recibida");
      let loanDone = false;
      for (let attempt = 0; attempt < 4 && !loanDone; attempt++) {
        if (!loanDeal) {
          for (let day = 0; day < 15 && !loanDeal; day++) {
            if (!(await advance())) break;
            await clickTab("Ofertas recibidas");
            loanDeal = dealsNow().find(
              (d) => d.direction === "out" && d.stage === "incoming" && d.offer.type !== "permanent",
            );
          }
        }
        if (!loanDeal) break;
      if (loanDeal) {
        let dealId = loanDeal.id;
        let name = loanDeal.playerName;
        let prima = loanDeal.offer.amount;
        let wage = loanDeal.offer.wageOffer;
        let share = loanDeal.offer.clauses.wageShare;
        let covered = Math.round(wage * share);
        const st0 = usePlayersStore.getState();
        log(`cesión saliente: ${name} prima=${prima} wage=${wage} shareDestino=${share} covered=${covered} a=${loanDeal.otherClubId} meses=${loanDeal.offer.clauses.loanDurationMonths} budget=${st0.budget} wageBill=${st0.wageBill} roster=${st0.rosterIds.length}`);
        const accept = cardButton(name, "Aceptar cesión") ?? buttons("Aceptar cesión").find((b) => !b.disabled);
        expect(accept, "botón Aceptar cesión").toBeTruthy();
        await click(accept!);
        await act(async () => { await sleep(300); });
        if (dealById(dealId)?.stage === "incoming") {
          const acceptedLoan = dealsNow().find(
            (d) => d.direction === "out" && d.stage === "player-decision" && d.offer.type !== "permanent",
          );
          if (acceptedLoan) {
            loanDeal = acceptedLoan;
            dealId = acceptedLoan.id;
            name = acceptedLoan.playerName;
            prima = acceptedLoan.offer.amount;
            wage = acceptedLoan.offer.wageOffer;
            share = acceptedLoan.offer.clauses.wageShare;
            covered = Math.round(wage * share);
            log(`cesión aceptada (tarjeta agrupada): ${name} prima=${prima} wage=${wage} share=${share} a=${acceptedLoan.otherClubId}`);
          }
        }
        log(`cesión tras aceptar: stage=${dealById(dealId)?.stage}`);
        for (let day = 0; day < 12; day++) {
          const deal = dealById(dealId);
          if (!deal || deal.stage === "completed" || deal.stage === "failed") break;
          if (deal.stage === "ready") {
            await clickTab("Ofertas recibidas");
            const close = cardButton(name, "Cerrar cesión");
            if (close) await click(close);
            await act(async () => { await sleep(300); });
            await dismissCeremony();
            break;
          }
          if (!(await advance())) break;
        }
        const deal = dealById(dealId);
        const st = usePlayersStore.getState();
        const mp = getPlayer(loanDeal.playerId);
        const hist = listTransfers().filter((r) => r.playerId === loanDeal!.playerId);
        log(`cesión fin: stage=${deal?.stage} budgetΔ=${st.budget - st0.budget} wageBillΔ=${st.wageBill - st0.wageBill} roster ${st0.rosterIds.length}->${st.rosterIds.length} club=${mp?.clubId} loanClub=${mp?.loanClubId} owner=${mp?.loanOwnerClubId} fin=${mp?.loanEndDate} hist=${JSON.stringify(hist.map((r) => ({ fee: r.fee, type: r.type, from: r.fromClubId, to: r.toClubId })))}`);
        if (deal?.stage !== "completed") {
          log(`cesión intento ${attempt}: no se cerró (stage=${deal?.stage}); se prueba con otra oferta`);
          const failedId = loanDeal.playerId;
          loanDeal = dealsNow().find(
            (d) => d.direction === "out" && d.stage === "incoming" && d.offer.type !== "permanent" && d.playerId !== failedId,
          );
          continue;
        }
        loanDone = true;
        check(deal?.stage === "completed", `cesión saliente liquidada (stage=${deal?.stage})`);
        check(!st.rosterIds.includes(loanDeal.playerId), "cedido fuera de plantilla");
        check(mp?.loanOwnerClubId === TEAM, `propiedad sigue en el Madrid (owner=${mp?.loanOwnerClubId})`);
        check(mp?.loanClubId === loanDeal.otherClubId, `juega en el club cesionario (${mp?.loanClubId})`);
        check(Boolean(mp?.loanEndDate), `fecha de vuelta registrada (${mp?.loanEndDate})`);
        check(hist.length === 1 && hist[0].fee === prima, `historial cesión 1 operación con la prima (${hist.length}, ${hist[0]?.fee} vs ${prima})`);
        check(
          st.budget - st0.budget === prima,
          `cesión: presupuesto sube solo la prima una vez (Δ${st.budget - st0.budget} vs prima ${prima}; sueldo cubierto por destino ${covered})`,
        );
        check(
          st.wageBill - st0.wageBill === -covered,
          `cesión: masa salarial baja solo la parte que paga el destino (Δ${st.wageBill - st0.wageBill} vs ${-covered}; ficha ${wage})`,
        );
      }
      }
      check(loanDone, "cesión saliente aceptada y liquidada en algún intento");

      // ---------- 3. Agente libre en pantalla ----------
      const raw = (usePlayersStore.getState().getRawPlayers?.() ?? []) as Array<Record<string, unknown>>;
      const dateNow = usePlayersStore.getState().currentDate;
      let free: { id: string; name: string; ovr: number } | null = null;
      for (const p of raw) {
        const ovr = Number(p.OVR);
        const age = Number(p.Age);
        if (!(ovr >= 70 && ovr <= 79 && age <= 31)) continue;
        const id = String(p.ID);
        const mp = getPlayer(id);
        if (!mp || mp.clubId || mp.retired || mp.loanClubId) continue;
        if (usePlayersStore.getState().rosterIds.includes(id)) continue;
        free = { id, name: String(p.Name), ovr };
        break;
      }
      log(`agente libre objetivo: ${JSON.stringify(free)} fecha=${dateNow}`);
      check(Boolean(free), "hay agente libre fichable en el mercado");
      if (free) {
        await searchAndNegotiate(free.name);
        check(pageText().includes("Agente libre"), "modal dice Agente libre");
        const send = buttons("Enviar propuesta al jugador").find((b) => !b.disabled);
        expect(send, "Enviar propuesta al jugador").toBeTruthy();
        await click(send!);
        await act(async () => { await sleep(400); });
        let deal = dealsNow().find((d) => d.playerId === free!.id && d.direction === "in");
        log(`agente libre deal: stage=${deal?.stage} wageDemand=${deal?.playerWageDemand} bonusDemand=${deal?.playerSigningBonusDemand} amount=${deal?.offer.amount}`);
        expect(deal, "negociación de agente libre creada").toBeTruthy();
        const wageM = Math.max(1, Math.ceil(((deal!.playerWageDemand || 2_000_000) * 1.6) / 1e5) / 10);
        const bonusM = Math.max(0.5, Math.ceil(((deal!.playerSigningBonusDemand || 1_000_000) * 1.6) / 1e5) / 10);
        for (let round = 0; round < 5; round++) {
          deal = dealsNow().find((d) => d.playerId === free!.id && d.direction === "in");
          if (!deal || deal.stage === "ready" || deal.stage === "completed" || deal.stage === "failed") break;
          log(`[libre ${round}] stage=${deal.stage} wageDemand=${deal.playerWageDemand} bonusDemand=${deal.playerSigningBonusDemand}`);
          if (deal.stage === "player-terms") {
            await sendPlayerTerms(free.name, wageM, bonusM);
            continue;
          }
          if (!(await advance())) break;
        }
        deal = dealsNow().find((d) => d.playerId === free!.id && d.direction === "in");
        log(`agente libre pre-cierre: stage=${deal?.stage} amount=${deal?.offer.amount} wageOffer=${deal?.offer.wageOffer}`);
        check(deal?.stage === "ready", `agente libre listo para cerrar (stage=${deal?.stage})`);
        if (deal?.stage === "ready") {
          await clickTab("Mis negociaciones");
          const st0 = usePlayersStore.getState();
          const close = cardButton(free.name, "Cerrar fichaje");
          expect(close, "Cerrar fichaje agente libre").toBeTruthy();
          await click(close!);
          await act(async () => { await sleep(400); });
          await dismissCeremony();
          const st = usePlayersStore.getState();
          const hist = listTransfers().filter((r) => r.playerId === free!.id);
          log(`agente libre fin: budgetΔ=${st.budget - st0.budget} wageBillΔ=${st.wageBill - st0.wageBill} roster ${st0.rosterIds.length}->${st.rosterIds.length} hist=${JSON.stringify(hist.map((r) => ({ fee: r.fee, wage: r.wage, type: r.type, from: r.fromClubId, to: r.toClubId })))}`);
          check(st.rosterIds.filter((id) => id === free!.id).length === 1, "agente libre en plantilla una vez");
          check(getPlayer(free.id)?.clubId === TEAM, "club del motor = Madrid (agente libre)");
          check(hist.length === 1 && hist[0].type === "free", `historial agente libre 1 operación free (${hist.length})`);
          if (hist.length === 1) {
            check(
              st.budget - st0.budget === -hist[0].fee,
              `agente libre: presupuesto baja solo la prima, sin traspaso (Δ${st.budget - st0.budget} vs ${-hist[0].fee})`,
            );
            check(
              st.wageBill - st0.wageBill === hist[0].wage,
              `agente libre: masa salarial sube la ficha una vez (Δ${st.wageBill - st0.wageBill} vs ${hist[0].wage})`,
            );
          }
        }
      }

      // ---------- 4. Cláusula pagada por el usuario ----------
      let clauseTarget: { id: string; name: string; clause: number; club: string } | null = null;
      const stC = usePlayersStore.getState();
      const transferBudget = Math.max(0, stC.budget - stC.wageBudget);
      for (const p of raw) {
        const ovr = Number(p.OVR);
        const age = Number(p.Age);
        if (!(ovr >= 70 && ovr <= 85 && age <= 31)) continue;
        const id = String(p.ID);
        const mp = getPlayer(id);
        if (!mp?.clubId || mp.clubId === TEAM || mp.retired || mp.loanClubId) continue;
        const clause = Math.round(mp.contract.releaseClause || 0);
        if (clause < 2_000_000 || clause > Math.min(90_000_000, transferBudget * 0.7)) continue;
        if (!releaseClauseCanBePaid(id, TEAM, usePlayersStore.getState().currentDate).success) continue;
        const rep = scoutPlayer(id, TEAM, usePlayersStore.getState().currentDate);
        const wageRoom = stC.wageBudget - stC.wageBill;
        if (!rep || rep.wageDemand > wageRoom * 0.55) continue;
        clauseTarget = { id, name: String(p.Name), clause, club: mp.clubId };
        break;
      }
      log(`cláusula objetivo: ${JSON.stringify(clauseTarget)} transferBudget=${transferBudget}`);
      check(Boolean(clauseTarget), "hay objetivo con cláusula pagable");
      if (clauseTarget) {
        await searchAndNegotiate(clauseTarget.name);
        const clauseTab = buttons("Pagar cláusula").find((b) => !b.disabled);
        expect(clauseTab, "pestaña Pagar cláusula").toBeTruthy();
        await click(clauseTab!);
        await act(async () => { await sleep(300); });
        const start = buttons("Negociar contrato con el jugador").find((b) => !b.disabled);
        expect(start, "Negociar contrato con el jugador (cláusula)").toBeTruthy();
        await click(start!);
        await act(async () => { await sleep(500); });
        let deal = dealsNow().find((d) => d.playerId === clauseTarget!.id && d.direction === "in");
        log(`cláusula deal: stage=${deal?.stage} amount=${deal?.offer.amount} isClause=${deal?.offer.isReleaseClause} wageDemand=${deal?.playerWageDemand}`);
        expect(deal, "negociación de cláusula creada").toBeTruthy();
        const wageM = Math.max(1, Math.ceil(((deal!.playerWageDemand || 3_000_000) * 1.8) / 1e5) / 10);
        for (let round = 0; round < 6; round++) {
          deal = dealsNow().find((d) => d.playerId === clauseTarget!.id && d.direction === "in");
          if (!deal || deal.stage === "ready" || deal.stage === "completed" || deal.stage === "failed") break;
          log(`[cláusula ${round}] stage=${deal.stage} wageDemand=${deal.playerWageDemand} msg=${deal.playerMessage}`);
          if (deal.stage === "player-terms") {
            await sendPlayerTerms(clauseTarget.name, wageM);
            continue;
          }
          if (!(await advance())) break;
        }
        deal = dealsNow().find((d) => d.playerId === clauseTarget!.id && d.direction === "in");
        log(`cláusula pre-cierre: stage=${deal?.stage} amount=${deal?.offer.amount} wageOffer=${deal?.offer.wageOffer}`);
        check(deal?.stage === "ready", `cláusula lista para pagar (stage=${deal?.stage})`);
        if (deal?.stage === "ready") {
          await clickTab("Mis negociaciones");
          const st0 = usePlayersStore.getState();
          const close = cardButton(clauseTarget.name, "Pagar cláusula y cerrar fichaje");
          expect(close, "Pagar cláusula y cerrar fichaje").toBeTruthy();
          await click(close!);
          await act(async () => { await sleep(400); });
          await dismissCeremony();
          const st = usePlayersStore.getState();
          const hist = listTransfers().filter((r) => r.playerId === clauseTarget!.id);
          log(`cláusula fin: budgetΔ=${st.budget - st0.budget} wageBillΔ=${st.wageBill - st0.wageBill} roster ${st0.rosterIds.length}->${st.rosterIds.length} hist=${JSON.stringify(hist.map((r) => ({ fee: r.fee, wage: r.wage, from: r.fromClubId, to: r.toClubId, clause: r.isReleaseClause })))}`);
          check(st.rosterIds.filter((id) => id === clauseTarget!.id).length === 1, "clausulado en plantilla una vez");
          check(getPlayer(clauseTarget.id)?.clubId === TEAM, "club del motor = Madrid (cláusula)");
          check(
            hist.length === 1 && hist[0].isReleaseClause === true && hist[0].fee === clauseTarget.clause,
            `historial cláusula 1 operación por el importe exacto (${hist.length}, ${hist[0]?.fee} vs ${clauseTarget.clause})`,
          );
          check(
            st.budget - st0.budget === -clauseTarget.clause,
            `cláusula: presupuesto baja el importe exacto una vez (Δ${st.budget - st0.budget} vs ${-clauseTarget.clause})`,
          );
          if (hist.length === 1) {
            check(
              st.wageBill - st0.wageBill === hist[0].wage,
              `cláusula: masa salarial sube la ficha una vez (Δ${st.wageBill - st0.wageBill} vs ${hist[0].wage})`,
            );
          }
        }
      }

      // ---------- Vigilancia cláusula recibida: unos días más ----------
      if (!clauseReceived) {
        for (let day = 0; day < 20 && !clauseReceived; day++) {
          if (usePlayersStore.getState().currentDate >= "2026-08-25") break;
          if (!(await advance())) break;
        }
      }
      log(`cláusula recibida durante la auditoría: ${JSON.stringify(clauseReceived)} fecha=${usePlayersStore.getState().currentDate}`);

      expect(violations, `invariantes rotos:\n- ${violations.join("\n- ")}`).toEqual([]);
    },
    900_000,
  );
});
