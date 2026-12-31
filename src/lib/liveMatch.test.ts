/**
 * Refresco en partido (29-12-2026): la decisión de entrada a /match.
 * El camino entero (iniciar, minuto 18, refrescar, final, refrescar) vive
 * en src/routes/-partido-entero.test.tsx; aquí la matriz de la decisión.
 */
import { describe, expect, it } from "vitest";
import { isLiveResultCommitted, liveEntryAction } from "@/lib/liveMatch";

const fixture = (result: any = null, extra: Record<string, unknown> = {}) => ({
  id: "laliga2-j1-ceuta-andorra",
  date: "2026-08-15",
  result,
  ...extra,
});
const snapshot = (extra: Record<string, unknown> = {}) =>
  ({
    fixtureId: "laliga2-j1-ceuta-andorra",
    minute: 18,
    phase: "playing",
    isExtraTime: false,
    fixtureDate: "2026-08-15",
    season: "2026/27",
    ...extra,
  }) as never;

describe("liveEntryAction · refresco en partido", () => {
  it("snapshot vivo del mismo fixture reanuda, sin resumeLive", () => {
    expect(
      liveEntryAction({
        snapshot: snapshot(),
        fixtureId: fixture().id,
        fixture: fixture({ homeGoals: 2, awayGoals: 1 }),
        season: "2026/27",
      }),
    ).toBe("resume");
  });

  it("fixture confirmado sin snapshot va al final, no al previo", () => {
    expect(
      liveEntryAction({
        snapshot: null,
        fixtureId: fixture().id,
        fixture: fixture({ homeGoals: 1, awayGoals: 0, liveCommitted: true }),
        season: "2026/27",
      }),
    ).toBe("done");
    expect(
      liveEntryAction({
        snapshot: null,
        fixtureId: fixture().id,
        fixture: fixture({ homeGoals: 1, awayGoals: 0, liveStatsCommitted: true }),
        season: "2026/27",
      }),
    ).toBe("done");
  });

  it("prórroga en curso reanuda aunque los 90' ya estén confirmados", () => {
    expect(
      liveEntryAction({
        snapshot: snapshot({ minute: 105, phase: "et_halftime", isExtraTime: true }),
        fixtureId: fixture().id,
        fixture: fixture({ homeGoals: 1, awayGoals: 1, liveCommitted: true, liveStatsCommitted: true }),
        season: "2026/27",
      }),
    ).toBe("resume");
  });

  it("snapshot regular acabado y confirmado es final, no reanudación", () => {
    expect(
      liveEntryAction({
        snapshot: snapshot({ minute: 90 }),
        fixtureId: fixture().id,
        fixture: fixture({ homeGoals: 1, awayGoals: 0, liveCommitted: true }),
        season: "2026/27",
      }),
    ).toBe("done");
  });

  it("snapshot de otra temporada u otro fixture no se reanuda", () => {
    expect(
      liveEntryAction({
        snapshot: snapshot(),
        fixtureId: fixture().id,
        fixture: fixture(null, { date: "2027-08-14" }),
        season: "2027/28",
      }),
    ).toBe("preview");
    expect(
      liveEntryAction({
        snapshot: snapshot({ fixtureId: "otro-partido" }),
        fixtureId: fixture().id,
        fixture: fixture(),
        season: "2026/27",
      }),
    ).toBe("preview");
  });

  it("sin snapshot ni confirmación, previo normal", () => {
    expect(
      liveEntryAction({ snapshot: null, fixtureId: fixture().id, fixture: fixture(), season: "2026/27" }),
    ).toBe("preview");
    // Resultado provisional pre-simulado al iniciar no es confirmación.
    expect(isLiveResultCommitted({ homeGoals: 3, awayGoals: 0 })).toBe(false);
    expect(isLiveResultCommitted(null)).toBe(false);
  });
});
