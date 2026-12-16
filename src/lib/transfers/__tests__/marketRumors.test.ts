import { beforeEach, describe, expect, it } from "vitest";
import { setUserClubBridge } from "../BudgetManager";
import { getClubPlayers, getMarketIndex } from "../PlayerIndex";
import {
  listRumors,
  resetRumors,
  rumorConfirmedTransfer,
  rumorRenewal,
  rumorsForClub,
  rumorsSince,
} from "../RumorEngine";

/**
 * Regresión (partida de Álvaro, verano 2026): ningún fichaje/cesión del FC
 * Barcelona aparecía en rumores (Šeško 80,25 M€, Adeyemi 72,25 M€, Kean
 * 56,2 M€, Szczęsny 9,2 M€, cesiones de Roony Bardghji y Marc Bernal).
 *
 * Causas: el tope de rumores/club/día lo llenaban las pujas vivas de un
 * gigante antes de que se cerrara la operación y la oficialidad quedaba
 * bloqueada; las cesiones no publicaban noticia; y el feed truncaba la
 * ventana a los últimos 3.000 rumores al filtrar por club.
 */

function playerByName(fragment: string) {
  const player = [...getMarketIndex().byId.values()].find((p) =>
    p.name.toLowerCase().includes(fragment.toLowerCase()),
  );
  if (!player) throw new Error(`Jugador no encontrado: ${fragment}`);
  return player;
}

beforeEach(() => {
  resetRumors();
  let budget = 500_000_000;
  let wageBudget = 220_000_000;
  setUserClubBridge({
    clubId: "rma",
    getBudget: () => budget,
    setBudget: (v) => {
      budget = v;
    },
    getWageBudget: () => wageBudget,
    setWageBudget: (v) => {
      wageBudget = v;
    },
  });
});

describe("rumores de mercado: cobertura de operaciones relevantes", () => {
  it("la oficialidad de un bombazo del Barça no la bloquea el tope diario del club", () => {
    const date = "2026-07-20";
    // Un gigante con muchas pujas vivas llena el tope de rumores del día
    // antes de cerrar su fichaje estrella.
    for (const player of getClubPlayers("bar").slice(0, 6)) {
      rumorRenewal("bar", player.id, false, date);
    }
    const sesko = playerByName("Šeško");
    const confirmed = rumorConfirmedTransfer("bar", sesko.id, "mun", date, {
      fee: 80_250_000,
      type: "permanent",
    });
    expect(confirmed).not.toBeNull();
    expect(confirmed!.text).toContain("Šeško");
    expect(confirmed!.text).toContain("80");
    expect(rumorsForClub("bar", 50).some((r) => r.playerId === sesko.id)).toBe(true);
  });

  it("una cesión de una promesa del Barça genera noticia de cesión oficial", () => {
    const bernal = playerByName("Marc Bernal");
    const confirmed = rumorConfirmedTransfer("sev", bernal.id, "bar", "2026-08-10", {
      fee: 0,
      type: "loan",
    });
    expect(confirmed).not.toBeNull();
    expect(confirmed!.kind).toBe("loan");
    expect(confirmed!.text.toLowerCase()).toContain("cesión");
    // Visible filtrando por el club de origen (targetClubId) y por el destino.
    const windowRumors = rumorsSince("2026-07-01", 20_000);
    expect(
      windowRumors.some(
        (r) => r.playerId === bernal.id && (r.clubId === "bar" || r.targetClubId === "bar"),
      ),
    ).toBe(true);
  });

  it("un clausulazo se publica como noticia bomba aunque el comprador ya tenga rumores hoy", () => {
    const date = "2026-08-05";
    for (const player of getClubPlayers("psg").slice(0, 6)) {
      rumorRenewal("psg", player.id, false, date);
    }
    const star = playerByName("Lamine Yamal");
    const confirmed = rumorConfirmedTransfer("psg", star.id, "bar", date, {
      fee: 120_000_000,
      type: "permanent",
      isReleaseClause: true,
    });
    expect(confirmed).not.toBeNull();
    expect(confirmed!.kind).toBe("clause");
    expect(confirmed!.text.toLowerCase()).toContain("cláusula");
    expect(listRumors(5)[0]!.playerId).toBe(star.id);
  });
});
