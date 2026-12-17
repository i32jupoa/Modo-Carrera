/**
 * Actualidad del mercado: filtros combinables por año natural y ventana
 * (verano/invierno), años disponibles según la partida e historial que se
 * conserva entre temporadas (snapshot/restauración sin perder años).
 */
import { afterEach, describe, expect, it } from "vitest";
import {
  availableHistoryYears,
  historyPeriodLabel,
  isHistoryFilterActive,
  matchesHistoryDate,
  matchesTransferHistory,
  type HistoryFilter,
} from "../historyFilters";
import {
  listTransfers,
  recordTransfer,
  resetTransferHistory,
  restoreTransferHistory,
  snapshotTransferHistory,
} from "../TransferHistory";
import type { TransferRecord } from "../types";

const record = (date: string, type = "permanent") => ({ date, type });
const filter = (partial: Partial<HistoryFilter>): HistoryFilter => ({
  year: "all",
  window: "all",
  operation: "all",
  ...partial,
});

describe("filtros de historial · año + ventana combinados", () => {
  const history = [
    record("2026-07-15"), // verano 2026
    record("2026-09-01"), // último día de verano 2026
    record("2027-01-20"), // invierno 2027
    record("2027-08-10", "loan-in"), // verano 2027, cesión
    record("2028-01-05", "free"), // invierno 2028, libre
    record("2027-10-03", "free"), // fuera de ventana (agente libre)
  ];
  const dates = (f: HistoryFilter) =>
    history.filter((r) => matchesTransferHistory(r, f)).map((r) => r.date);

  it("sin filtro se ve todo el historial", () => {
    expect(dates(filter({}))).toHaveLength(history.length);
    expect(isHistoryFilterActive(filter({}))).toBe(false);
  });

  it("solo año: fichajes de ese año natural", () => {
    expect(dates(filter({ year: 2026 }))).toEqual(["2026-07-15", "2026-09-01"]);
    expect(dates(filter({ year: 2027 }))).toEqual(["2027-01-20", "2027-08-10", "2027-10-03"]);
  });

  it("solo ventana: verano o invierno de todos los años", () => {
    expect(dates(filter({ window: "summer" }))).toEqual(["2026-07-15", "2026-09-01", "2027-08-10"]);
    expect(dates(filter({ window: "winter" }))).toEqual(["2027-01-20", "2028-01-05"]);
  });

  it("año + ventana: verano 2026 no mezcla el invierno 2027 de su temporada", () => {
    expect(dates(filter({ year: 2026, window: "summer" }))).toEqual(["2026-07-15", "2026-09-01"]);
    expect(dates(filter({ year: 2026, window: "winter" }))).toEqual([]);
    expect(dates(filter({ year: 2027, window: "winter" }))).toEqual(["2027-01-20"]);
    expect(dates(filter({ year: 2027, window: "summer" }))).toEqual(["2027-08-10"]);
  });

  it("año + ventana + operación se combinan", () => {
    expect(dates(filter({ year: 2027, window: "summer", operation: "loan" }))).toEqual([
      "2027-08-10",
    ]);
    expect(dates(filter({ year: 2027, window: "summer", operation: "permanent" }))).toEqual([]);
    expect(dates(filter({ year: 2028, window: "winter", operation: "free" }))).toEqual([
      "2028-01-05",
    ]);
  });

  it("rumores/negociaciones usan el mismo año+ventana por fecha", () => {
    expect(matchesHistoryDate("2027-01-20", filter({ year: 2027, window: "winter" }))).toBe(true);
    expect(matchesHistoryDate("2027-01-20", filter({ year: 2026, window: "winter" }))).toBe(false);
  });

  it("años disponibles según la partida, recientes primero y sin duplicados", () => {
    expect(availableHistoryYears(history.map((r) => r.date))).toEqual([2028, 2027, 2026]);
    expect(availableHistoryYears([])).toEqual([]);
    expect(availableHistoryYears(["basura", "2026-07-01", "2026-08-01"])).toEqual([2026]);
  });

  it("etiqueta del periodo para la cabecera de Actualidad", () => {
    expect(historyPeriodLabel(filter({ year: 2026, window: "summer" }))).toBe("Verano 2026");
    expect(historyPeriodLabel(filter({ year: 2027, window: "winter" }))).toBe("Invierno 2027");
    expect(historyPeriodLabel(filter({ year: 2027 }))).toBe("2027");
    expect(historyPeriodLabel(filter({ window: "summer" }))).toBe("Verano · todos los años");
    expect(historyPeriodLabel(filter({}))).toBeNull();
  });
});

describe("historial conservado entre temporadas", () => {
  afterEach(() => resetTransferHistory());

  function fullRecord(id: string, date: string): TransferRecord {
    return {
      id,
      date,
      playerId: `jugador-${id}`,
      playerName: `Jugador ${id}`,
      fromClubId: "rma",
      toClubId: "bar",
      fee: 10_000_000,
      wage: 1_000_000,
      type: "permanent",
      clauses: {},
    } as TransferRecord;
  }

  // Timeout amplio: recordTransfer consulta el índice de jugadores y con
  // la máquina cargada ese primer acceso puede tardar unos segundos.
  it("snapshot y restauración mantienen los fichajes de todas las temporadas", () => {
    recordTransfer(fullRecord("a", "2026-07-15"));
    recordTransfer(fullRecord("b", "2027-01-20"));
    recordTransfer(fullRecord("c", "2027-08-10"));
    recordTransfer(fullRecord("d", "2028-01-05"));

    const snapshot = snapshotTransferHistory();
    resetTransferHistory();
    expect(listTransfers()).toHaveLength(0);

    restoreTransferHistory(snapshot);
    expect(listTransfers().map((r) => r.id)).toEqual(["d", "c", "b", "a"]);
    expect(availableHistoryYears(listTransfers().map((r) => r.date))).toEqual([2028, 2027, 2026]);
    // Y el filtro año+ventana sigue encontrando cada temporada tras restaurar.
    expect(
      listTransfers()
        .filter((r) => matchesTransferHistory(r, filter({ year: 2026, window: "summer" })))
        .map((r) => r.id),
    ).toEqual(["a"]);
  }, 30_000);
});
