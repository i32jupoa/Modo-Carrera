/**
 * Auditoría 23-12-2026 (noche): premios continentales / Fase L.
 *
 * Tres fallos reproducidos por los caminos reales antes del arreglo:
 * 1. Doble cobro Fase L al reentrar en la página europea: la página
 *    inicializaba Fase L (concedía participación/victoria/campeón y el
 *    presupuesto persistía aparte en playersStore) pero solo guardaba la
 *    partida si faltaba el estado europeo; el ledger se descartaba y al
 *    reentrar con la partida recargada de disco se cobraba otra vez
 *    (Supercopa de España rma: +250.000 € y +250.000 € otra vez).
 * 2. Participación Libertadores/Sudamericana/AFC perdida si se entraba a
 *    su página antes de avanzar: la página inicializaba y persistía el
 *    estado sin conceder, y al avanzar solo se concedía si el estado
 *    faltaba o era de otra temporada (Flamengo 0 frente a 3.000.000 €,
 *    Corinthians 0 frente a 1.200.000 €, Al-Hilal 0 frente a 800.000 €).
 * 3. Victoria en prórroga sin premio por victoria: el campeón se decidía
 *    con goles+prórroga pero el premio por victoria solo miraba los 90'
 *    (final Supercopa 0-0, prórroga 1-0: +1.000.000 € de campeón y
 *    faltaban 150.000 €; Libertadores 1-1, prórroga 1-0: +18.000.000 €
 *    y faltaban 300.000 €). Ganar en penaltis sin prórroga sigue sin
 *    premio por victoria, como hasta ahora.
 *
 * jsdom, sin navegador real ni el save de Álvaro.
 */
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import {
  clearSave,
  flushPendingSaveNow,
  loadSave,
  newSave,
  saveSave,
  simulateAfcThroughDate,
  simulateFaseLThroughDate,
  simulateSouthAmericanThroughDate,
  type SaveGame,
} from "@/lib/store";
import { getSaveItem, setSaveItem } from "@/lib/saveStorage";
import { usePlayersStore } from "@/store/playersStore";
import { getInitialEuropeanQualification } from "@/lib/season/europeanQualification";
import { EuropeanCompetitionPage } from "@/components/competition/EuropeanCompetitionPage";
import { SouthAmericanPage } from "@/components/SouthAmericanPage";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

type AnySave = SaveGame & Record<string, any>;

const log = (...a: unknown[]) => console.log("[premios-continentales]", ...a);
const budget = () => usePlayersStore.getState().budget;
const SAVE_KEY = "fcsim:save:v2";

let root: Root | null = null;
let container: HTMLDivElement | null = null;

function render(element: ReturnType<typeof createElement>) {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => root!.render(element));
}

function cleanup() {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
}

afterEach(() => cleanup());

function setBudget(amount: number, myTeamId?: string) {
  usePlayersStore.setState({
    budget: amount,
    wageBudget: 40_000_000,
    currentDate: "2026-07-01",
    ...(myTeamId ? { myTeamId } : {}),
  } as never);
}

/** Quita del ledger financiero y de los avisos las claves indicadas. */
function stripIncome(save: AnySave, needle: string) {
  save.financialIncomeLedger = (save.financialIncomeLedger ?? []).filter(
    (key: string) => !key.includes(needle),
  );
  save.seasonNotifications = (save.seasonNotifications ?? []).filter(
    (n: any) => !String(n.id).includes(needle),
  );
}

/**
 * Persiste la partida y la recarga desde lo persistido, como al reabrir
 * la app: la caché en memoria se descarta y el presupuesto (que persiste
 * aparte en playersStore) se restaura al valor indicado.
 */
function persistAndReload(save: AnySave, budgetAmount: number): string {
  saveSave(save);
  flushPendingSaveNow();
  const persisted = getSaveItem(SAVE_KEY);
  expect(persisted).toBeTruthy();
  reloadFromPersisted(persisted!, budgetAmount, save.myTeamId);
  // Primera carga: aplica las migraciones de formato y las persiste,
  // como una partida ya establecida. La segunda carga ya es limpia
  // (sin guardado de migración que enmascare si una página no guarda).
  const migrated = loadSave();
  expect(migrated).toBeTruthy();
  saveSave(migrated!);
  flushPendingSaveNow();
  const persistedClean = getSaveItem(SAVE_KEY);
  expect(persistedClean).toBeTruthy();
  reloadFromPersisted(persistedClean!, budgetAmount, save.myTeamId);
  return persistedClean!;
}

function reloadFromPersisted(persisted: string, budgetAmount: number, myTeamId: string) {
  clearSave();
  setSaveItem(SAVE_KEY, persisted);
  setBudget(budgetAmount, myTeamId);
}

/** Tras entrar en una página: vuelca a disco y devuelve lo persistido. */
function persistedAfterPageEntry(): string {
  flushPendingSaveNow();
  const persisted = getSaveItem(SAVE_KEY);
  expect(persisted).toBeTruthy();
  return persisted!;
}

describe("auditoría premios continentales · doble cobro Fase L al reentrar en Europa", () => {
  it(
    "rma Supercopa de España: entrar en Champions cobra 250.000 € una sola vez aunque se recargue la partida entre entradas",
    () => {
      localStorage.clear();
      clearSave();
      const save = newSave("rma") as AnySave;
      // Partida heredada: estado Fase L y europeo presentes, participación
      // de la Supercopa aún sin cobrar (ledger sin la clave).
      save.faseL.prizesAwarded = (save.faseL.prizesAwarded ?? []).filter(
        (key: string) => key !== "supercopa-es:participation",
      );
      stripIncome(save, "faseL:supercopa-es:participation");
      const uclParticipants = [...getInitialEuropeanQualification(2026).ucl];
      save.ucl = {
        phase: "league",
        seasonNumber: 1,
        participants: uclParticipants,
        table: uclParticipants.map((teamId) => ({
          teamId,
          played: 0,
          won: 0,
          drawn: 0,
          lost: 0,
          gf: 0,
          ga: 0,
          gd: 0,
          points: 0,
        })),
        leaguePhaseTable: null,
        drawState: { leagueDone: false, playoffDone: false, knockoutDone: false },
        bracket: [],
      };
      save.uclFixtures = [];
      save.currentDate = "2026-07-01";
      setBudget(100_000_000, "rma");
      const persistedBefore = persistAndReload(save, 100_000_000);
      expect(persistedBefore).not.toContain("supercopa-es:participation");

      // Primera entrada en la página europea (sorteo aún sin celebrar).
      render(createElement(EuropeanCompetitionPage, { competition: "ucl" }));
      cleanup();
      const afterFirst = budget();
      const persistedAfterFirst = persistedAfterPageEntry();
      log(
        "europea 1ª entrada delta",
        afterFirst - 100_000_000,
        "ledger persistido",
        persistedAfterFirst.includes("supercopa-es:participation"),
      );

      // Reentrada con la partida recargada de disco y el presupuesto ya
      // persistido aparte: no debe cobrarse otra vez.
      reloadFromPersisted(persistedAfterFirst, afterFirst, "rma");
      render(createElement(EuropeanCompetitionPage, { competition: "ucl" }));
      cleanup();
      log("europea 2ª entrada delta", budget() - afterFirst);
      expect(afterFirst - 100_000_000).toBe(250_000);
      expect(persistedAfterFirst).toContain("supercopa-es:participation");
      expect(budget()).toBe(afterFirst);
    },
    180000,
  );
});

const CONTINENTAL_CASES = [
  { comp: "libertadores", participation: 3_000_000, ledgerKey: "libertadoresPrizesAwarded" },
  { comp: "sudamericana", participation: 1_200_000, ledgerKey: "sudamericanaPrizesAwarded" },
  { comp: "afc", participation: 800_000, ledgerKey: "afcPrizesAwarded" },
] as const;

function continentalUser(comp: (typeof CONTINENTAL_CASES)[number]["comp"]): string {
  const probe = newSave("rma") as AnySave;
  return probe[comp].participants[0];
}

describe("auditoría premios continentales · participación al entrar antes de avanzar", () => {
  it.each(CONTINENTAL_CASES)(
    "$comp: entrar a su página y luego avanzar cobra la participación una sola vez (save heredado con estado presente y ledger vacío)",
    ({ comp, participation, ledgerKey }) => {
      localStorage.clear();
      clearSave();
      const user = continentalUser(comp);
      const save = newSave(user) as AnySave;
      // Heredado: estado presente, participación sin cobrar.
      save[ledgerKey] = [];
      stripIncome(save, `${comp}:participation`);
      save.currentDate = "2026-07-01";
      setBudget(100_000_000, user);
      persistAndReload(save, 100_000_000);

      // Entrada a su página antes de avanzar días.
      render(createElement(SouthAmericanPage, { comp }));
      cleanup();
      const afterPage = budget();
      const persistedAfterPage = persistedAfterPageEntry();
      log(comp, user, "delta al entrar", afterPage - 100_000_000);

      // Avance posterior con la partida recargada de disco.
      reloadFromPersisted(persistedAfterPage, afterPage, user);
      const loaded = loadSave() as AnySave;
      expect(loaded).toBeTruthy();
      const advanced =
        comp === "afc"
          ? simulateAfcThroughDate(loaded, "2026-08-01")
          : simulateSouthAmericanThroughDate(loaded, "2026-08-01");
      const afterAdvance = budget();
      log(comp, "delta al avanzar", afterAdvance - afterPage, "total", afterAdvance - 100_000_000);

      // Avance repetido: idempotente.
      if (comp === "afc") simulateAfcThroughDate(advanced, "2026-08-01");
      else simulateSouthAmericanThroughDate(advanced, "2026-08-01");
      log(comp, "delta avance repetido", budget() - afterAdvance);

      expect(afterAdvance - 100_000_000).toBe(participation);
      expect(budget()).toBe(afterAdvance);
      expect((advanced as AnySave)[ledgerKey]).toContain("participation");
    },
    180000,
  );
});

describe("auditoría premios continentales · participación al avanzar sin pasar por la página", () => {
  it.each([
    { comp: "libertadores", participation: 3_000_000, ledgerKey: "libertadoresPrizesAwarded" },
    { comp: "afc", participation: 800_000, ledgerKey: "afcPrizesAwarded" },
  ] as const)(
    "$comp: crear ya cobra y avanzar no duplica; con ledger heredado vacío, avanzar cobra una vez",
    ({ comp, participation, ledgerKey }) => {
      localStorage.clear();
      clearSave();
      const user = continentalUser(comp);
      const save = newSave(user) as AnySave;
      // Creación: participación ya concedida; avanzar no la repite.
      setBudget(100_000_000, user);
      const simulate = () =>
        comp === "afc"
          ? simulateAfcThroughDate(save, "2026-08-01")
          : simulateSouthAmericanThroughDate(save, "2026-08-01");
      simulate();
      const afterCreationAdvance = budget();
      log(comp, "delta avanzar tras crear", afterCreationAdvance - 100_000_000);
      expect(afterCreationAdvance).toBe(100_000_000);

      // Heredado con estado presente y ledger vacío, sin entrar a la
      // página: el primer avance concede, el segundo no repite.
      save[ledgerKey] = [];
      stripIncome(save, `${comp}:participation`);
      setBudget(100_000_000, user);
      simulate();
      const afterFirst = budget();
      simulate();
      log(comp, "delta avance heredado", afterFirst - 100_000_000, "repetido", budget() - afterFirst);
      expect(afterFirst - 100_000_000).toBe(participation);
      expect(budget()).toBe(afterFirst);
    },
    180000,
  );
});

const FASE_L_ET_CASES = [
  { compId: "supercopa-es", win: 150_000, champion: 1_000_000 },
  { compId: "concacaf", win: 120_000, champion: 3_000_000 },
  { compId: "clubworld", win: 500_000, champion: 8_000_000 },
  { compId: "ucl-qualifying", win: 200_000, champion: 0 },
] as const;

describe("auditoría premios continentales · victoria en prórroga Fase L", () => {
  it.each(FASE_L_ET_CASES)(
    "$compId: ganar 0-0 con prórroga 1-0 cobra victoria ($win) además del campeón",
    ({ compId, win, champion }) => {
      localStorage.clear();
      clearSave();
      const save = newSave("rma") as AnySave;
      let comp =
        save.faseL.competitions[compId] ??
        Object.values(save.faseL.competitions).find((c: any) => c.kind === "qualifying");
      if (!comp) {
        // La primera temporada viene con las previas ya resueltas y sin
        // competición clasificatoria: se inyecta como en una temporada
        // calculada (qualifying-uecl) para probar el mismo motor.
        comp = {
          id: "qualifying-uecl",
          name: "Conference League · Rondas clasificatorias",
          kind: "qualifying",
          participants: ["rma", "bar"],
          champion: null,
          phase: "qualifying",
          europeanCompetition: "uecl",
        };
        save.faseL.competitions[comp.id] = comp;
      }
      expect(comp).toBeTruthy();
      if (!comp.participants.includes("rma")) comp.participants = [...comp.participants, "rma"];
      comp.champion = champion > 0 ? "rma" : comp.champion;
      // Participación ya cobrada en todas las competiciones del usuario:
      // se aísla victoria + campeón.
      save.faseL.prizesAwarded = [
        ...new Set([
          ...(save.faseL.prizesAwarded ?? []),
          ...Object.values(save.faseL.competitions)
            .filter((c: any) => c.participants.includes("rma"))
            .map((c: any) => `${c.id}:participation`),
        ]),
      ];
      stripIncome(save, ":participation");
      save.financialIncomeLedger = [];
      save.seasonNotifications = [];
      const opponent = comp.participants.find((id: string) => id !== "rma");
      save.faseL.fixtures = [
        ...save.faseL.fixtures.filter((f: any) => f.faseLCompetition !== comp.id),
        {
          id: `audit-et-${comp.id}`,
          faseLCompetition: comp.id,
          faseLKind: comp.kind,
          homeId: "rma",
          awayId: opponent,
          date: "2027-01-10",
          round: "Final",
          result: {
            homeGoals: 0,
            awayGoals: 0,
            extraTime: { homeGoals: 1, awayGoals: 0, events: [] },
            events: [],
            cards: [],
          },
        },
      ];
      setBudget(100_000_000, "rma");
      simulateFaseLThroughDate(save, "2026-08-01");
      const afterFirst = budget();
      simulateFaseLThroughDate(save, "2026-08-01");
      log(comp.id, "ET delta", afterFirst - 100_000_000, "esperado", win + champion, "repetido", budget() - afterFirst);
      expect(afterFirst - 100_000_000).toBe(win + champion);
      expect(budget()).toBe(afterFirst);
    },
    180000,
  );

  it(
    "supercopa-es: ganar en penaltis sin prórroga cobra campeón sin premio por victoria",
    () => {
      localStorage.clear();
      clearSave();
      const save = newSave("rma") as AnySave;
      const comp = save.faseL.competitions["supercopa-es"];
      comp.champion = "rma";
      save.faseL.prizesAwarded = [
        ...new Set([...(save.faseL.prizesAwarded ?? []), "supercopa-es:participation"]),
      ];
      save.financialIncomeLedger = [];
      save.seasonNotifications = [];
      save.faseL.fixtures = [
        ...save.faseL.fixtures.filter((f: any) => f.faseLCompetition !== "supercopa-es"),
        {
          id: "audit-pens-supercopa-es",
          faseLCompetition: "supercopa-es",
          faseLKind: "supercup",
          homeId: "rma",
          awayId: "bar",
          date: "2027-01-10",
          round: "Final",
          result: {
            homeGoals: 0,
            awayGoals: 0,
            penalties: { homeGoals: 4, awayGoals: 2 },
            events: [],
            cards: [],
          },
        },
      ];
      setBudget(100_000_000, "rma");
      simulateFaseLThroughDate(save, "2026-08-01");
      log("supercopa-es penaltis delta", budget() - 100_000_000);
      expect(budget() - 100_000_000).toBe(1_000_000);
    },
    180000,
  );
});

const CONTINENTAL_ET_CASES = [
  { comp: "libertadores", win: 300_000, champion: 18_000_000, ledgerKey: "libertadoresPrizesAwarded" },
  { comp: "sudamericana", win: 120_000, champion: 6_000_000, ledgerKey: "sudamericanaPrizesAwarded" },
  { comp: "afc", win: 80_000, champion: 4_000_000, ledgerKey: "afcPrizesAwarded" },
] as const;

function continentalFinalSave(
  comp: (typeof CONTINENTAL_ET_CASES)[number]["comp"],
  ledgerKey: string,
  result: Record<string, unknown>,
) {
  const user = continentalUser(comp);
  const save = newSave(user) as AnySave;
  const opponent = save[comp].participants.find((id: string) => id !== user);
  save[ledgerKey] = ["participation"];
  save.financialIncomeLedger = [];
  save.seasonNotifications = [];
  save[comp].champion = user;
  save[`${comp}Champion`] = user;
  save[`${comp}Fixtures`] = [
    {
      id: `audit-et-${comp}-final`,
      league: comp,
      homeId: user,
      awayId: opponent,
      date: "2027-05-01",
      round: "Final",
      result: { events: [], cards: [], ...result },
    },
  ];
  setBudget(100_000_000, user);
  return { save, user };
}

describe("auditoría premios continentales · victoria en prórroga Libertadores/Sudamericana/AFC", () => {
  it.each(CONTINENTAL_ET_CASES)(
    "$comp: ganar 1-1 con prórroga 1-0 cobra victoria ($win) además del campeón",
    ({ comp, win, champion, ledgerKey }) => {
      localStorage.clear();
      clearSave();
      const { save } = continentalFinalSave(comp, ledgerKey, {
        homeGoals: 1,
        awayGoals: 1,
        extraTime: { homeGoals: 1, awayGoals: 0, events: [] },
      });
      const simulate = () =>
        comp === "afc"
          ? simulateAfcThroughDate(save, "2026-08-01")
          : simulateSouthAmericanThroughDate(save, "2026-08-01");
      simulate();
      const afterFirst = budget();
      simulate();
      log(comp, "ET delta", afterFirst - 100_000_000, "esperado", win + champion, "repetido", budget() - afterFirst);
      expect(afterFirst - 100_000_000).toBe(win + champion);
      expect(budget()).toBe(afterFirst);
    },
    180000,
  );

  it(
    "libertadores: ganar en penaltis sin prórroga cobra campeón sin premio por victoria",
    () => {
      localStorage.clear();
      clearSave();
      const { save } = continentalFinalSave("libertadores", "libertadoresPrizesAwarded", {
        homeGoals: 1,
        awayGoals: 1,
        penalties: { homeGoals: 4, awayGoals: 2 },
      });
      simulateSouthAmericanThroughDate(save, "2026-08-01");
      log("libertadores penaltis delta", budget() - 100_000_000);
      expect(budget() - 100_000_000).toBe(18_000_000);
    },
    180000,
  );
});
