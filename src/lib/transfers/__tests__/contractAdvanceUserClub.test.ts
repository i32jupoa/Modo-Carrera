import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { newSave, saveSave } from "@/lib/store";
import { getClubPlayers, getPlayer } from "@/lib/transfers/PlayerIndex";
import { advanceSeason } from "@/lib/transfers/ContractEngine";
import { getUserClubId, setUserClubBridge } from "@/lib/transfers/BudgetManager";

/**
 * Regresión once vacío septiembre T2 (2026-12-17).
 *
 * En dos corridas completas T1→rollover→septiembre T2 (harness jsdom sin
 * React), el Real Madrid del usuario pasó de 33 a 27 jugadores al cerrar la
 * T1: salieron libres Courtois, Lunin, Rüdiger, Mendy, Endrick y Fortea,
 * exactamente los seis con 2 años de contrato al arrancar. Causa:
 * `advanceSeason` protegía al club del usuario solo si el puente ambiental
 * de React (`useMarketClock`) estaba montado; sin él descontaba un año a
 * su plantilla y después el bucle propio del rollover descontaba otro y
 * liberaba a los que quedaban a 1. Quedó un solo portero (Mestre), se
 * lesionó en la jornada 3 y el XI salió vacío ([]) en ≥6 partidos,
 * resueltos por el fallback determinista.
 *
 * El arreglo: el rollover pasa `userClubId` explícito desde el SaveGame y
 * activa el puente al principio del cierre. Este test reproduce el caso
 * sin puente y exige que la plantilla del usuario no se toque mientras la
 * IA sí descuenta su año.
 */
describe("advanceSeason · club del usuario explícito", () => {
  it("sin puente de React, no descuenta ni libera a la plantilla del usuario", () => {
    const save: any = newSave("rma");
    saveSave(save);
    // Condición del fallo: nadie ha montado el puente del reloj de mercado.
    setUserClubBridge(null);
    expect(getUserClubId()).toBeNull();

    const before = new Map(
      getClubPlayers("rma").map((p: any) => [p.id, { name: p.name, years: p.contract.yearsLeft }]),
    );
    expect(before.size).toBeGreaterThanOrEqual(25);
    const twoYearNames = [...before.values()].filter((p) => p.years === 2).map((p) => p.name);
    expect(twoYearNames.length).toBeGreaterThan(0);

    // Club IA de control: sus contratos sí deben avanzar un año.
    const aiBefore = new Map(
      getClubPlayers("bar").map((p: any) => [p.id, p.contract.yearsLeft as number]),
    );
    expect(aiBefore.size).toBeGreaterThanOrEqual(20);

    const expiries = advanceSeason("2027-06-30", { userClubId: save.myTeamId });

    // Nadie del usuario sale libre ni pierde un año en esta etapa: su
    // descuento lo hace una sola vez el bucle propio del rollover.
    expect(expiries.filter((e) => e.fromClubId === "rma")).toEqual([]);
    expect(getClubPlayers("rma")).toHaveLength(before.size);
    for (const [id, prev] of before) {
      const player: any = getPlayer(id);
      expect(player?.clubId, prev.name).toBe("rma");
      expect(player?.contract.yearsLeft, prev.name).toBe(prev.years);
    }

    // La IA sí avanza: quien tenía ≥2 años queda con uno menos y quien
    // tenía 1 queda libre.
    let aiDecremented = 0;
    for (const [id, years] of aiBefore) {
      const player: any = getPlayer(id);
      if (years >= 2 && player?.clubId === "bar") {
        expect(player.contract.yearsLeft).toBe(years - 1);
        aiDecremented++;
      }
      if (years <= 1) expect(player?.clubId).not.toBe("bar");
    }
    expect(aiDecremented).toBeGreaterThan(0);
  }, 180_000);

  it("el rollover pasa el club explícito y activa el puente antes de contratos", () => {
    const rollover = readFileSync(
      path.resolve(__dirname, "../../season/seasonRollover.ts"),
      "utf8",
    );
    expect(rollover).toContain("userClubId: current.myTeamId");
    const bridgeAt = rollover.indexOf("setRolloverUserClubBridge({");
    const contractsAt = rollover.indexOf('"contracts:advance"');
    expect(bridgeAt).toBeGreaterThan(-1);
    expect(contractsAt).toBeGreaterThan(bridgeAt);
  });
});
