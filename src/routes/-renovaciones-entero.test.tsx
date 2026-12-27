/**
 * Auditoría 23-12-2026: dos caminos sin ejercer en pantalla.
 *
 *  1. El ingreso de 250.000 € del primer avance de días (auditoría
 *     mercado-2): es el premio de participación de la Supercopa
 *     (FASE_L_PRIZES.supercup.participation). Debe estar cobrado al
 *     crear la partida —como el de Champions, fechado el 1 de julio— y
 *     no aparecer de golpe al avanzar el primer día, ni cobrarse dos
 *     veces al seguir avanzando.
 *  2. Renovar en pantalla a un jugador propio (Plantilla → ficha →
 *     Renovar → igualar lo que pide → enviar → confirmar), con la raíz
 *     real montada (MarketClock + GameDayBar, solo router simulado,
 *     igual que -mercado-entero.test.tsx): la prima sale una vez del
 *     presupuesto total/de fichajes, la subida salarial consume el
 *     margen (asignación − masa) una sola vez sin reducir la asignación,
 *     contrato/años/cláusula quedan como se pactó, historial de
 *     renovaciones +1 y avanzar días no duplica ni pierde nada.
 *
 * jsdom, sin navegador real ni el save de Álvaro.
 *
 * @vitest-environment-options {"storageQuota": 2147483648}
 */
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { act, createElement, type ComponentType } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient } from "@tanstack/react-query";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
const mock = vi.hoisted(() => ({
  pathname: "/squad",
  queryClient: null as unknown,
  navigate: () => undefined,
  location: { pathname: "/squad", state: null, search: {} },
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

import { initializeUserSquadRoles, loadSave, newSave, saveSave } from "@/lib/store";
import { addSaveToMultiple, getCurrentSaveId, setCurrentSaveId } from "@/lib/savedGames";
import { formatEuro, usePlayersStore } from "@/store/playersStore";
import { getPlayer, listTransfers } from "@/lib/transfers";
import { getClubWageBill } from "@/lib/transfers/PlayerIndex";
import { listRenewals } from "@/lib/transfers/RenewalLog";
import { MarketClock } from "@/hooks/useMarketClock";
import { GameDayBar } from "@/components/GameDayBar";
import { TransferCeremonyHost } from "@/components/market/TransferCeremony";

const TEAM = "rma";
const log = (...a: unknown[]) => console.log("[renovaciones]", ...a);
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
let budgetAtCreation = 0;
let faseLAtCreation: {
  prizesAwarded: string[];
  financialLedger: string[];
  notices: Array<{ id: string; amount?: number; date: string; category?: string }>;
  userComps: Array<{ id: string; name: string; kind: string }>;
} | null = null;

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
const norm = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
function buttons(label?: string) {
  const all = [...document.querySelectorAll("button")] as HTMLButtonElement[];
  return label ? all.filter((b) => norm(b.textContent).includes(label)) : all;
}
async function click(el: Element) {
  await act(async () => {
    el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
    await sleep(80);
  });
}
async function setInput(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")?.set;
  await act(async () => {
    setter?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
    await sleep(80);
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
      (b) => /^(Continuar|Despedir y continuar)$/.test(norm(b.textContent)) && !b.disabled,
    );
    if (!btn) return;
    await click(btn);
    await act(async () => {
      await sleep(150);
    });
  }
}
async function advanceDay() {
  const before = usePlayersStore.getState().currentDate;
  const budgetBefore = usePlayersStore.getState().budget;
  const histBefore = new Set(listTransfers().map((r) => r.id));
  const btn = buttons("Avanzar día").find((b) => !b.disabled);
  if (!btn) {
    log(`sin botón Avanzar día habilitado en ${before}`);
    return false;
  }
  await click(btn);
  await waitFor(`fecha > ${before}`, () => usePlayersStore.getState().currentDate > before, 60);
  await act(async () => {
    await sleep(150);
  });
  await dismissCeremony();
  const st = usePlayersStore.getState();
  const mine = listTransfers().filter(
    (r) => !histBefore.has(r.id) && (r.fromClubId === TEAM || r.toClubId === TEAM),
  );
  log(
    `día ${before} -> ${st.currentDate} budget ${budgetBefore} -> ${st.budget} (Δ${st.budget - budgetBefore}) opsUsuario=${JSON.stringify(mine.map((r) => ({ name: r.playerName, fee: r.fee, type: r.type, clause: r.isReleaseClause, wageSaved: r.sellerWageSaved })))}`,
  );
  return st.currentDate > before;
}

beforeAll(async () => {
  polyfills();
  mock.queryClient = new QueryClient();
  localStorage.clear();
  setCurrentSaveId(null);
  usePlayersStore.getState().clear();
  usePlayersStore.getState().resetAllStats();
  usePlayersStore.getState().init();
  const budgetBeforeCreate = usePlayersStore.getState().budget;
  const save = initializeUserSquadRoles(newSave(TEAM));
  try {
    const { ensurePoolSquadsForSave } = await import("@/lib/poolSquads");
    ensurePoolSquadsForSave(save);
  } catch {
    // Igual que en index.tsx: si los pool fallan, la carrera sigue.
  }
  budgetAtCreation = usePlayersStore.getState().budget;
  faseLAtCreation = {
    prizesAwarded: [...(save.faseL?.prizesAwarded ?? [])],
    financialLedger: [...(save.financialIncomeLedger ?? [])],
    notices: (save.seasonNotifications ?? [])
      .filter((n) => n.type === "financial_income")
      .map((n) => ({ id: n.id, amount: n.amount, date: n.date, category: n.category })),
    userComps: Object.values(save.faseL?.competitions ?? {})
      .filter((c) => c.participants.includes(TEAM))
      .map((c) => ({ id: c.id, name: c.name, kind: c.kind })),
  };
  log(
    `creación: budgetAntes=${budgetBeforeCreate} budgetAlCrear=${budgetAtCreation} Δ=${budgetAtCreation - budgetBeforeCreate} faseL=${JSON.stringify(faseLAtCreation)}`,
  );
  addSaveToMultiple(save);
  saveSave(save);
  savedId = getCurrentSaveId();
  const st = usePlayersStore.getState();
  log(
    `partida: reloj=${st.currentDate} budget=${st.budget} wageBudget=${st.wageBudget} wageBill=${st.wageBill} roster=${st.rosterIds.length}`,
  );
  expect(loadSave()?.myTeamId).toBe(TEAM);
}, 180_000);

describe("Renovaciones entero + ingreso 250.000 € del primer avance", () => {
  it(
    "premio Supercopa cobrado al crear y renovación en pantalla con dinero exacto una vez",
    async () => {
      // ---------- 1. El ingreso de 250.000 € ----------
      const supercup = faseLAtCreation?.userComps.find((c) => c.kind === "supercup");
      log(`competiciones fase L del Madrid al crear: ${JSON.stringify(faseLAtCreation?.userComps)}`);
      check(Boolean(supercup), "el Madrid participa en una supercopa fase L al crear la partida");
      if (supercup) {
        const prizeKey = `${supercup.id}:participation`;
        const incomeId = `2026/27:financial_income:faseL:${prizeKey}`;
        check(
          faseLAtCreation!.prizesAwarded.filter((k) => k === prizeKey).length === 1,
          `premio participación Supercopa (250.000 €) ya cobrado al crear la partida, no al primer avance (prizesAwarded=${JSON.stringify(faseLAtCreation!.prizesAwarded)})`,
        );
        check(
          faseLAtCreation!.financialLedger.filter((k) => k === incomeId).length === 1,
          `ledger financiero registra el premio una vez al crear (${incomeId})`,
        );
        const notice = faseLAtCreation!.notices.find((n) => n.id === incomeId);
        check(
          notice?.amount === 250_000 && notice?.date === "2026-07-01",
          `aviso en buzón del premio: 250.000 € fechado 2026-07-01 (${JSON.stringify(notice)})`,
        );
      }

      // Abrir Plantilla (monta también la raíz real: MarketClock/GameDayBar).
      const mod = (await import("@/routes/squad")) as never as {
        Route: { component: ComponentType };
      };
      await renderPage("/squad", mod.Route.component);
      await waitFor("plantilla lista", () => pageText().length > 200, 200);
      await act(async () => {
        await sleep(400);
      });
      await dismissCeremony();

      // Primer avance de días: ya no debe caer ningún ingreso fase L nuevo.
      const saveBeforeAdvance = loadSave();
      const ledgerBefore = [...(saveBeforeAdvance?.financialIncomeLedger ?? [])];
      const budgetBeforeAdvance = usePlayersStore.getState().budget;
      check(await advanceDay(), "primer avance de días");
      const saveAfterAdvance = loadSave();
      const ledgerAfter = [...(saveAfterAdvance?.financialIncomeLedger ?? [])];
      const newIncome = ledgerAfter.filter((k) => !ledgerBefore.includes(k));
      log(
        `primer avance: budget ${budgetBeforeAdvance} -> ${usePlayersStore.getState().budget} ingresosNuevos=${JSON.stringify(newIncome)} prizesAwarded=${JSON.stringify(saveAfterAdvance?.faseL?.prizesAwarded)}`,
      );
      check(
        newIncome.length === 0,
        `primer avance sin ingreso ajeno nuevo (antes caían 250.000 € de la Supercopa; nuevos=${JSON.stringify(newIncome)})`,
      );
      if (supercup) {
        const prizeKey = `${supercup.id}:participation`;
        check(
          (saveAfterAdvance?.faseL?.prizesAwarded ?? []).filter((k) => k === prizeKey).length === 1,
          "premio Supercopa sigue registrado una sola vez tras avanzar",
        );
      }

      // ---------- 2. Renovación en pantalla ----------
      usePlayersStore.getState().syncWageStateFromMarket();
      const st0 = usePlayersStore.getState();
      const room0 = st0.wageBudget - st0.wageBill;
      const transfer0 = st0.budget - st0.wageBudget;
      log(
        `antes de renovar: budget=${st0.budget} wageBudget=${st0.wageBudget} wageBill=${st0.wageBill} margen=${room0} fichajes=${transfer0} roster=${st0.rosterIds.length}`,
      );
      // Objetivo: propio, ficha moderada y subida asumible con el margen real.
      let target: { id: string; name: string; wage: number; years: number } | null = null;
      for (const id of st0.rosterIds) {
        const mp = getPlayer(id);
        const fc = st0.squad.find((p) => String(p.ID) === id);
        if (!mp || !fc || mp.clubId !== TEAM || mp.loanClubId) continue;
        if (Number(fc.Age) > 31 || mp.contract.wage < 500_000 || mp.contract.wage > 6_000_000)
          continue;
        if (mp.contract.yearsLeft > 3) continue;
        target = { id, name: String(fc.Name), wage: mp.contract.wage, years: mp.contract.yearsLeft };
        break;
      }
      log(`objetivo renovación: ${JSON.stringify(target)}`);
      check(Boolean(target), "hay jugador propio renovable en plantilla");
      if (!target) {
        expect(violations, `invariantes rotos:\n- ${violations.join("\n- ")}`).toEqual([]);
        return;
      }

      const search = document.querySelector(
        'input[placeholder="Buscar jugador…"]',
      ) as HTMLInputElement | null;
      expect(search, "buscador de plantilla").toBeTruthy();
      await setInput(search!, target.name);
      await waitFor(`fila ${target.name}`, () => pageText().includes(target!.name));
      await act(async () => {
        await sleep(300);
      });
      const rowBtn =
        buttons().find((b) => b.getAttribute("aria-label") === `Ver ficha de ${target!.name}`) ??
        buttons(target.name).find((b) => !b.disabled);
      expect(rowBtn, `abrir ficha de ${target.name}`).toBeTruthy();
      await click(rowBtn!);
      await waitFor("botón Renovar", () => buttons("Renovar").some((b) => !b.disabled));
      const renewBtn = buttons("Renovar").find((b) => !b.disabled && norm(b.textContent) === "Renovar");
      expect(renewBtn, "Renovar en la ficha").toBeTruthy();
      await click(renewBtn!);
      await waitFor("modal renovación", () => bodyText().includes("Renovación de contrato"));
      await act(async () => {
        await sleep(400);
      });
      log(`modal: ${bodyText().slice(bodyText().indexOf("Renovación de contrato"), bodyText().indexOf("Renovación de contrato") + 900)}`);

      const matchDemand = buttons("Igualar lo que pide").find((b) => !b.disabled);
      if (matchDemand) await click(matchDemand);
      await act(async () => {
        await sleep(300);
      });
      // Subida salarial clara sobre la ficha actual (+1 M€ aprox.): el caso
      // típico de renovación y el que debe consumir margen una sola vez.
      const plannedWage = Math.ceil((target.wage + 1_000_000) / 10_000) * 10_000;
      const wageInput = document.querySelector(
        'input[aria-label="Salario en millones de euros"], label input[type="number"]',
      ) as HTMLInputElement | null;
      const numberInputs = [...document.querySelectorAll('input[type="number"]')] as HTMLInputElement[];
      log(`inputs modal: ${numberInputs.map((i) => i.value).join(",")} plannedWage=${plannedWage}`);
      expect(numberInputs[0], "campo salario del modal").toBeTruthy();
      await setInput(numberInputs[0], String(plannedWage / 1_000_000));
      void wageInput;
      await act(async () => {
        await sleep(300);
      });

      // Lo que el modal dice que queda de margen debe ser margen real − subida,
      // no la asignación salarial entera (227 M€) menos la subida.
      const expectedMarginLeft = room0 - (plannedWage - target.wage);
      log(
        `impacto modal: margenReal=${room0} subida=${plannedWage - target.wage} margenQueQuedaEsperado=${expectedMarginLeft} (${formatEuro(expectedMarginLeft)}) texto=${bodyText().slice(bodyText().indexOf("Impacto económico"), bodyText().indexOf("Impacto económico") + 160)}`,
      );
      check(
        bodyText().includes(`Margen salarial que queda${formatEuro(expectedMarginLeft)}`),
        `modal muestra el margen real que queda (${formatEuro(expectedMarginLeft)}), no la asignación entera`,
      );

      const send = buttons("Enviar oferta").find((b) => !b.disabled);
      expect(send, "Enviar oferta habilitado (la subida cabe en el margen real)").toBeTruthy();
      await click(send!);
      await act(async () => {
        await sleep(500);
      });
      log(`tras enviar: ${bodyText().slice(bodyText().indexOf("Renovación de contrato"), bodyText().indexOf("Renovación de contrato") + 700)}`);
      // Si contraoferta, aceptarla; si acepta, confirmar directamente.
      for (let round = 0; round < 4; round++) {
        const confirm = buttons("Confirmar renovación").find((b) => !b.disabled);
        if (confirm) break;
        const acceptCounter = buttons("Aceptar").find(
          (b) => !b.disabled && norm(b.textContent) === "Aceptar",
        );
        if (acceptCounter) {
          await click(acceptCounter);
          await act(async () => {
            await sleep(400);
          });
          continue;
        }
        const match2 = buttons("Igualar lo que pide").find((b) => !b.disabled);
        const send2 = buttons("Enviar oferta").find((b) => !b.disabled);
        if (match2 && send2) {
          await click(match2);
          await act(async () => {
            await sleep(200);
          });
          await click(send2);
          await act(async () => {
            await sleep(500);
          });
          continue;
        }
        break;
      }
      const confirm = buttons("Confirmar renovación").find((b) => !b.disabled);
      check(Boolean(confirm), "acuerdo de renovación listo para confirmar en pantalla");
      if (!confirm) {
        expect(violations, `invariantes rotos:\n- ${violations.join("\n- ")}`).toEqual([]);
        return;
      }

      // Estado justo antes de confirmar (el modal ya sincronizó salarios).
      usePlayersStore.getState().syncWageStateFromMarket();
      const pre = usePlayersStore.getState();
      const preContract = { ...getPlayer(target.id)!.contract };
      const preBill = getClubWageBill(TEAM);
      const preRoom = pre.wageBudget - preBill;
      const preTransfer = pre.budget - pre.wageBudget;
      const renewalsBefore = listRenewals().filter((r) => r.playerId === target!.id).length;
      log(
        `pre-confirmar: budget=${pre.budget} wageBudget=${pre.wageBudget} wageBillStore=${pre.wageBill} wageBillReal=${preBill} margen=${preRoom} fichajes=${preTransfer} contrato=${JSON.stringify(preContract)} renovacionesPrevias=${renewalsBefore}`,
      );
      await click(confirm);
      await act(async () => {
        await sleep(600);
      });
      await dismissCeremony();

      const post = usePlayersStore.getState();
      const postContract = { ...getPlayer(target.id)!.contract };
      const postBill = getClubWageBill(TEAM);
      const delta = postContract.wage - preContract.wage;
      const bonus = postContract.signingBonus;
      const renewals = listRenewals().filter((r) => r.playerId === target!.id);
      log(
        `post-renovación: ${target.name} ficha ${preContract.wage} -> ${postContract.wage} (Δ${delta}) años ${preContract.yearsLeft} -> ${postContract.yearsLeft} cláusula ${preContract.releaseClause} -> ${postContract.releaseClause} prima=${bonus} budget ${pre.budget} -> ${post.budget} (Δ${post.budget - pre.budget}) wageBudget ${pre.wageBudget} -> ${post.wageBudget} (Δ${post.wageBudget - pre.wageBudget}) wageBillReal ${preBill} -> ${postBill} (Δ${postBill - preBill}) margen ${preRoom} -> ${post.wageBudget - postBill} fichajes ${preTransfer} -> ${post.budget - post.wageBudget} roster ${pre.rosterIds.length} -> ${post.rosterIds.length} historial=${JSON.stringify(renewals)}`,
      );
      check(postContract.yearsLeft >= 3, `años de contrato actualizados (${preContract.yearsLeft} -> ${postContract.yearsLeft})`);
      check(delta > 0, `subida salarial pactada positiva (Δ${delta})`);
      check(
        post.budget - pre.budget === -bonus,
        `presupuesto total baja solo la prima una vez (Δ${post.budget - pre.budget} vs ${-bonus}; la subida Δ${delta} no es pago inmediato)`,
      );
      check(
        post.wageBudget === pre.wageBudget,
        `asignación salarial no se reduce al renovar (${pre.wageBudget} -> ${post.wageBudget})`,
      );
      check(
        postBill - preBill === delta,
        `masa salarial sube la subida una vez (Δ${postBill - preBill} vs Δ${delta})`,
      );
      check(
        post.wageBudget - postBill === preRoom - delta,
        `margen salarial baja la subida una sola vez (${preRoom} -> ${post.wageBudget - postBill}, esperado ${preRoom - delta})`,
      );
      check(
        post.budget - post.wageBudget === preTransfer - bonus,
        `presupuesto de fichajes baja solo la prima (${preTransfer} -> ${post.budget - post.wageBudget})`,
      );
      check(
        post.rosterIds.filter((id) => id === target!.id).length === 1 &&
          post.rosterIds.length === pre.rosterIds.length,
        "jugador sigue en plantilla una vez, plantilla sin duplicar ni perder",
      );
      check(
        renewals.length === renewalsBefore + 1 &&
          renewals[0].byUser === true &&
          renewals[0].wage === postContract.wage &&
          renewals[0].previousWage === preContract.wage &&
          renewals[0].years === postContract.yearsLeft,
        `historial de renovaciones +1 con los datos pactados (${JSON.stringify(renewals[0])})`,
      );

      // Avanzar días: ni se duplica la renovación ni se pierde el contrato.
      for (let day = 0; day < 3; day++) {
        if (!(await advanceDay())) break;
      }
      const after = usePlayersStore.getState();
      const afterContract = { ...getPlayer(target.id)!.contract };
      const renewalsAfter = listRenewals().filter((r) => r.playerId === target!.id);
      log(
        `tras avanzar: fecha=${after.currentDate} budget=${after.budget} wageBudget=${after.wageBudget} wageBillReal=${getClubWageBill(TEAM)} contrato=${JSON.stringify(afterContract)} renovaciones=${renewalsAfter.length} enPlantilla=${after.rosterIds.includes(target.id)}`,
      );
      check(renewalsAfter.length === renewals.length, "avanzar días no duplica la renovación en el historial");
      check(
        afterContract.wage === postContract.wage &&
          afterContract.yearsLeft === postContract.yearsLeft &&
          afterContract.releaseClause === postContract.releaseClause,
        "contrato renovado intacto tras avanzar días",
      );
      check(
        after.rosterIds.filter((id) => id === target!.id).length === 1,
        "renovado sigue en plantilla una vez tras avanzar",
      );

      expect(violations, `invariantes rotos:\n- ${violations.join("\n- ")}`).toEqual([]);
    },
    900_000,
  );
});
