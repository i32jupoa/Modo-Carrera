import { afterEach, describe, expect, it } from "vitest";
import type { Player } from "@/data/players";
import type { Team } from "@/data/teams";
import { expectedGoals, sampleScoreline } from "@/lib/simulation";
import {
  DEFAULT_TACTICS,
  normalizeTactics,
  setBallTempo,
  setPressing,
  tacticsModifiers,
  type TeamTactics,
} from "@/lib/teamTactics";

/**
 * Presión y ritmo de tu equipo (2026-12-29).
 * Antes: pressure/tempo eran campos antiguos sin selector propio, movidos
 * solo por los presets de sistema/estilo, con efecto pequeño en
 * tacticsModifiers (ataque ±1,2 %). Ahora: selector propio en Dirección de
 * equipo (presión alta/bloque medio/repliegue, ritmo alto/normal/pausado)
 * con efecto acotado y contrapartida, solo para el equipo del usuario
 * (aiManaged conserva el criterio CPU anterior).
 */

const originalRandom = Math.random;
afterEach(() => {
  Math.random = originalRandom;
});

function seededRandom(seed: number) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const POSITIONS = ["GK", "LD", "DFC", "DFC", "LI", "MCD", "MC", "MCO", "ED", "DC", "EI"];

function makeXI(prefix: string, base: number): Player[] {
  return POSITIONS.map(
    (position, index) =>
      ({
        id: `${prefix}-${index}`,
        name: `${prefix}-${index}`,
        positions: [position],
        rating: base + ((index * 7) % 9) - 4,
        potential: base,
        age: 26,
        teamId: prefix,
        marketValue: 1,
        isReal: false,
        goals: 0,
        assists: 0,
        appearances: 0,
        injuredUntil: 0,
        energy: 100,
        morale: 70,
        formHistory: [6.5, 6.5, 6.5],
        attributes: {
          PAC: base - 2,
          SHO: base - 4,
          PAS: base - 2,
          DRI: base - 3,
          DEF: base - 2,
          PHY: base - 3,
        },
      }) as Player,
  );
}

function makeTeam(id: string): Team {
  return {
    id,
    name: id,
    short: id,
    city: "",
    league: "laliga",
    att: 75,
    mid: 75,
    def: 75,
    stars: [],
    color: "#000000",
  } as Team;
}

const home = makeTeam("home");
const away = makeTeam("away");

function meanXg(homeTactics: TeamTactics, homeBase = 80, awayBase = 80) {
  Math.random = seededRandom(20261229);
  const homeXI = makeXI("home", homeBase);
  const awayXI = makeXI("away", awayBase);
  let lh = 0;
  let la = 0;
  const matches = 2000;
  for (let i = 0; i < matches; i++) {
    const xg = expectedGoals(home, away, homeXI, awayXI, homeTactics, null);
    lh += xg.lh;
    la += xg.la;
  }
  return { lh: lh / matches, la: la / matches };
}

describe("presión y ritmo: elección guardada y neutro en saves antiguos", () => {
  it("sin campos nuevos = bloque medio y ritmo normal exactos", () => {
    const old = normalizeTactics({ system: "gegenpress", pressure: "high", tempo: "high" });
    expect(old.pressing).toBe("mid");
    expect(old.ballTempo).toBe("normal");
    expect(DEFAULT_TACTICS.pressing).toBe("mid");
    expect(DEFAULT_TACTICS.ballTempo).toBe("normal");
  });

  it("elegir presión/ritmo sincroniza los campos antiguos que lee el vivo", () => {
    const high = setPressing(DEFAULT_TACTICS, "high");
    expect(high.pressing).toBe("high");
    expect(high.pressure).toBe("high");
    expect(high.defenseLine).toBe("high");
    const low = setPressing(DEFAULT_TACTICS, "low");
    expect(low.pressure).toBe("low");
    expect(low.defenseLine).toBe("low");
    expect(setBallTempo(DEFAULT_TACTICS, "high").tempo).toBe("high");
    expect(setBallTempo(DEFAULT_TACTICS, "slow").tempo).toBe("slow");
    // La CPU no hereda tu elección: aiManaged conserva su criterio.
    const cpu = tacticsModifiers({ ...high, aiManaged: true }, makeXI("cpu", 80));
    const cpuNeutral = tacticsModifiers(
      { ...DEFAULT_TACTICS, pressure: "high", defenseLine: "high", aiManaged: true },
      makeXI("cpu", 80),
    );
    expect(cpu.attack).toBeCloseTo(cpuNeutral.attack, 10);
    expect(cpu.stamina).toBeCloseTo(cpuNeutral.stamina, 10);
  });
});

describe("presión y ritmo: efecto medido con onces iguales", () => {
  it("presión alta genera más y concede más; repliegue al revés, con desgaste", () => {
    const xi = makeXI("home", 80);
    const high = setPressing(DEFAULT_TACTICS, "high");
    const mid = DEFAULT_TACTICS;
    const low = setPressing(DEFAULT_TACTICS, "low");
    const xgHigh = meanXg(high);
    const xgMid = meanXg(mid);
    const xgLow = meanXg(low);
    const modsHigh = tacticsModifiers(high, xi);
    const modsMid = tacticsModifiers(mid, xi);
    const modsLow = tacticsModifiers(low, xi);
    console.log(
      `[presion] xG propio alta=${xgHigh.lh.toFixed(3)} media=${xgMid.lh.toFixed(3)} repliegue=${xgLow.lh.toFixed(3)} | xG rival alta=${xgHigh.la.toFixed(3)} media=${xgMid.la.toFixed(3)} repliegue=${xgLow.la.toFixed(3)} | desgaste alta=${modsHigh.stamina.toFixed(3)} media=${modsMid.stamina.toFixed(3)} repliegue=${modsLow.stamina.toFixed(3)} | robos altos alta=${modsHigh.highRecoveries.toFixed(3)} repliegue=${modsLow.highRecoveries.toFixed(3)} | faltas alta=${modsHigh.foulRisk.toFixed(3)} repliegue=${modsLow.foulRisk.toFixed(3)}`,
    );
    expect(xgHigh.lh).toBeGreaterThan(xgMid.lh + 0.02);
    expect(xgLow.lh).toBeLessThan(xgMid.lh - 0.02);
    // Contrapartida: a la espalda conceden más; replegado concede menos.
    expect(xgHigh.la).toBeGreaterThan(xgMid.la + 0.01);
    expect(xgLow.la).toBeLessThan(xgMid.la - 0.01);
    expect(modsHigh.stamina).toBeGreaterThan(modsMid.stamina + 0.04);
    expect(modsLow.stamina).toBeLessThan(modsMid.stamina - 0.02);
    expect(modsHigh.highRecoveries).toBeGreaterThan(modsLow.highRecoveries + 0.08);
    expect(modsHigh.foulRisk).toBeGreaterThan(modsLow.foulRisk);
    // Sin locura: el volumen total sigue cerca del ritmo de la liga.
    for (const xg of [xgHigh, xgMid, xgLow]) {
      expect(xg.lh + xg.la).toBeGreaterThan(2.3);
      expect(xg.lh + xg.la).toBeLessThan(3.25);
    }
  });

  it("ritmo alto abre el partido y cansa; pausado controla y ahorra", () => {
    const xi = makeXI("home", 80);
    const fast = setBallTempo(DEFAULT_TACTICS, "high");
    const slow = setBallTempo(DEFAULT_TACTICS, "slow");
    const xgFast = meanXg(fast);
    const xgMid = meanXg(DEFAULT_TACTICS);
    const xgSlow = meanXg(slow);
    const modsFast = tacticsModifiers(fast, xi);
    const modsSlow = tacticsModifiers(slow, xi);
    console.log(
      `[ritmo] xG propio alto=${xgFast.lh.toFixed(3)} normal=${xgMid.lh.toFixed(3)} pausado=${xgSlow.lh.toFixed(3)} | xG rival alto=${xgFast.la.toFixed(3)} pausado=${xgSlow.la.toFixed(3)} | posesión alto=${modsFast.possession.toFixed(3)} pausado=${modsSlow.possession.toFixed(3)} | desgaste alto=${modsFast.stamina.toFixed(3)} pausado=${modsSlow.stamina.toFixed(3)}`,
    );
    expect(xgFast.lh).toBeGreaterThan(xgMid.lh + 0.01);
    expect(xgSlow.lh).toBeLessThan(xgMid.lh - 0.005);
    expect(xgFast.la).toBeGreaterThan(xgSlow.la);
    expect(modsSlow.possession).toBeGreaterThan(modsFast.possession);
    expect(modsFast.stamina).toBeGreaterThan(modsSlow.stamina + 0.04);
  });

  it("presionar a un grande con un equipo flojo es arriesgado y ninguna opción domina", () => {
    // Flojo (72) contra grande (88): la presión alta concede mucho más de lo
    // que genera; el repliegue protege mejor el marcador.
    const weakHigh = meanXg(setPressing(DEFAULT_TACTICS, "high"), 72, 88);
    const weakLow = meanXg(setPressing(DEFAULT_TACTICS, "low"), 72, 88);
    console.log(
      `[presion-flojo] vs grande xG propio alta=${weakHigh.lh.toFixed(3)} repliegue=${weakLow.lh.toFixed(3)} | xG rival alta=${weakHigh.la.toFixed(3)} repliegue=${weakLow.la.toFixed(3)}`,
    );
    expect(weakHigh.la - weakLow.la).toBeGreaterThan(weakHigh.lh - weakLow.lh);

    // Puntos con onces iguales, ida y vuelta de sede: ninguna de las tres
    // presiones se sale de la banda 40-60 % contra el bloque medio.
    const pointsRate = (tactics: TeamTactics) => {
      Math.random = seededRandom(777);
      const homeXI = makeXI("home", 80);
      const awayXI = makeXI("away", 80);
      let points = 0;
      let matches = 0;
      for (const [h, a, hXI, aXI, hTac, aTac, mine] of [
        [home, away, homeXI, awayXI, tactics, null, "home"],
        [away, home, awayXI, homeXI, null, tactics, "away"],
      ] as const) {
        let lh = 0;
        let la = 0;
        let rho = 0;
        for (let i = 0; i < 25; i++) {
          const xg = expectedGoals(h, a, hXI, aXI, hTac, aTac);
          lh += xg.lh;
          la += xg.la;
          rho = xg.drawRho;
        }
        for (let game = 0; game < 1500; game++) {
          const score = sampleScoreline(lh / 25, la / 25, rho);
          const mineGoals = mine === "home" ? score.homeGoals : score.awayGoals;
          const theirs = mine === "home" ? score.awayGoals : score.homeGoals;
          points += mineGoals > theirs ? 3 : mineGoals === theirs ? 1 : 0;
          matches += 1;
        }
      }
      return points / (matches * 3);
    };
    for (const pressing of ["high", "low"] as const) {
      const rate = pointsRate(setPressing(DEFAULT_TACTICS, pressing));
      console.log(`[presion-puntos] ${pressing} vs bloque medio: ${(rate * 100).toFixed(1)}%`);
      expect(rate).toBeGreaterThanOrEqual(0.4);
      expect(rate).toBeLessThanOrEqual(0.6);
    }
    for (const tempo of ["high", "slow"] as const) {
      const rate = pointsRate(setBallTempo(DEFAULT_TACTICS, tempo));
      console.log(`[ritmo-puntos] ${tempo} vs normal: ${(rate * 100).toFixed(1)}%`);
      expect(rate).toBeGreaterThanOrEqual(0.4);
      expect(rate).toBeLessThanOrEqual(0.6);
    }
  });
});
