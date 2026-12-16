import { describe, expect, it } from "vitest";
import { getMarketIndex } from "../PlayerIndex";
import { isKeyPlayer, valuePlayer } from "../MarketValuation";
import { releaseClauseFor } from "../constants";

/**
 * Regresión de la calibración de mercado pedida por Álvaro (2026-12-14):
 * estrellas regaladas (Oblak 18,8 M€, Kubo 17,0, Mitoma 15,9, Diogo Costa
 * 14,2, Iñaki Williams a un rival por 11,5) y techo de ventana de 78,4 M€.
 */

function playerByName(fragment: string) {
  const player = [...getMarketIndex().byId.values()].find((p) =>
    p.name.toLowerCase().includes(fragment.toLowerCase()),
  );
  if (!player) throw new Error(`Jugador no encontrado: ${fragment}`);
  return player;
}

describe("calibración de mercado: estrellas con precio de estrella", () => {
  it("un portero élite es jugador clave y vale como en la vida real", () => {
    const oblak = playerByName("Oblak");
    expect(oblak.group).toBe("GK");
    expect(isKeyPlayer(oblak.id)).toBe(true);
    const valuation = valuePlayer(oblak.id, { cacheKey: "2026-07-01" });
    // Antes: valor 23,9 M€ y vendido por 18,8 M€.
    expect(valuation.marketValue).toBeGreaterThan(35_000_000);
    expect(valuation.minimumPrice).toBeGreaterThan(30_000_000);
  });

  it("Diogo Costa ya no vale 10 M€", () => {
    const diogoCosta = playerByName("Diogo Costa");
    const valuation = valuePlayer(diogoCosta.id, { cacheKey: "2026-07-01" });
    // Antes valía 10,6 M€ y salió por 14,2 M€.
    expect(valuation.marketValue).toBeGreaterThan(28_000_000);
    expect(valuation.expectedPrice).toBeGreaterThan(32_000_000);
  });

  it("vender a la Premier paga prima", () => {
    const kubo = playerByName("Kubo");
    const generic = valuePlayer(kubo.id, { cacheKey: "2026-07-01" });
    const toPremier = valuePlayer(kubo.id, {
      cacheKey: "2026-07-01",
      buyerClubId: "mun",
    });
    expect(toPremier.expectedPrice).toBeGreaterThan(generic.expectedPrice * 1.1);
    // Antes Kubo salió por 17,0 M€; ahora ni el mínimo baja de ahí.
    expect(toPremier.minimumPrice).toBeGreaterThan(25_000_000);
  });

  it("vender a un rival de la misma liga paga prima", () => {
    const inaki = playerByName("Iñaki Williams");
    const generic = valuePlayer(inaki.id, { cacheKey: "2026-07-01" });
    const toRival = valuePlayer(inaki.id, {
      cacheKey: "2026-07-01",
      buyerClubId: "rso",
    });
    expect(toRival.expectedPrice).toBeGreaterThan(generic.expectedPrice * 1.08);
  });

  it("las cláusulas de estrella son noticia, no ganga", () => {
    // Suelos por nivel y factor español realista.
    expect(releaseClauseFor(20_000_000, 85, "laliga")).toBeGreaterThanOrEqual(46_000_000);
    expect(releaseClauseFor(10_000_000, 82, "premierleague")).toBeGreaterThanOrEqual(27_000_000);
    expect(releaseClauseFor(5_000_000, 79, "laliga")).toBeGreaterThanOrEqual(12_000_000);
  });

  it("la horquilla de una estrella joven llega a territorio bombazo", () => {
    const stars = [...getMarketIndex().byId.values()]
      .filter((p) => p.ovr >= 87 && p.age <= 27 && !p.retired && p.clubId)
      .slice(0, 12);
    expect(stars.length).toBeGreaterThan(0);
    const maxIdeal = Math.max(
      ...stars.map((p) => valuePlayer(p.id, { cacheKey: "2026-07-01" }).idealPrice),
    );
    expect(maxIdeal).toBeGreaterThan(120_000_000);
  });
});
