import { afterEach, describe, expect, it } from "vitest";
import type { Player } from "@/data/players";
import type { Team } from "@/data/teams";
import {
  assistCreatorWeight,
  expectedGoals,
  goalScorerWeight,
  sampleScoreline,
  simulateMatch,
  simulateMatchFast,
} from "@/lib/simulation";
import {
  formationDescription,
  formationMatchupFactor,
  formationModifiers,
  formationPossessionDelta,
  formationProfile,
  formationXgFactor,
  slotFit,
} from "@/lib/formationEffect";
import { ALL_FORMATIONS, type FormationName } from "@/lib/formations";

/**
 * Formación con efecto real (2026-12-29).
 * Antes: con el mismo once y la misma semilla, 5-3-2, 4-2-4 y 3-4-3 daban
 * resultado, xG y goleadores idénticos en rápido y detallado (reproducido:
 * 4-1, xG 1,574/1,249 en las tres), y cada jugador remataba según su
 * demarcación natural aunque jugara en otro hueco.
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

// Once en orden de huecos de un 4-4-2: GK, LI, DFC, DFC, LD, MI, MC, MC, MD, DC, DC
const POSITIONS = ["GK", "LI", "DFC", "DFC", "LD", "MI", "MC", "MC", "MD", "DC", "DC"];

function makeXI(prefix: string, base = 80): Player[] {
  return POSITIONS.map(
    (position, index) =>
      ({
        id: `${prefix}-${index}`,
        name: `${prefix}-${index}`,
        positions: [position],
        rating: base,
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
const NEUTRAL = "Táctica 4-4-2" as FormationName;

function meanXg(formation: FormationName, opponent: FormationName = NEUTRAL) {
  Math.random = seededRandom(20261229);
  const homeXI = makeXI("home");
  const awayXI = makeXI("away");
  let lh = 0;
  let la = 0;
  const matches = 2000;
  for (let i = 0; i < matches; i++) {
    const xg = expectedGoals(home, away, homeXI, awayXI, null, null, null, null, {
      home: formation,
      away: opponent,
    });
    lh += xg.lh;
    la += xg.la;
  }
  return { lh: lh / matches, la: la / matches };
}

describe("formación: neutro exacto y perfiles", () => {
  it("4-4-2 y sin formación son neutros exactos", () => {
    const mods = formationModifiers(NEUTRAL);
    expect(mods.attack).toBe(1);
    expect(mods.defense).toBe(1);
    expect(mods.possession).toBe(1);
    expect(mods.openness).toBe(0);
    expect(formationModifiers(null)).toEqual(mods);
    expect(formationXgFactor(NEUTRAL, NEUTRAL)).toBe(1);
    expect(formationMatchupFactor(NEUTRAL, NEUTRAL)).toBe(1);
    expect(formationPossessionDelta(NEUTRAL, NEUTRAL)).toBe(0);
    expect(formationProfile("Táctica 5-3-2").defenders).toBe(5);
    expect(formationProfile("Táctica 4-2-4").attackers).toBe(4);
    expect(formationProfile("Táctica 3-4-3").wideAttackers).toBeGreaterThan(
      formationProfile(NEUTRAL).wideAttackers,
    );
  });

  it("la descripción dice qué ganas y qué cedes", () => {
    expect(formationDescription("Táctica 5-3-2").advantage).toContain("Cinco atrás");
    expect(formationDescription("Táctica 4-2-4").risk).toContain("Concedes más");
    expect(formationDescription("Táctica 4-5-1").advantage).toContain("posesión");
  });
});

describe("formación: efecto medido con el mismo once", () => {
  it("5-3-2 cierra, 4-2-4 y 3-4-3 abren, con contrapartida", () => {
    const neutral = meanXg(NEUTRAL);
    const five = meanXg("Táctica 5-3-2");
    const fourTwoFour = meanXg("Táctica 4-2-4");
    const threeFourThree = meanXg("Táctica 3-4-3");
    const fourFiveOne = meanXg("Táctica 4-5-1");
    console.log(
      `[formacion] xG propio 5-3-2=${five.lh.toFixed(3)} 4-4-2=${neutral.lh.toFixed(3)} 4-5-1=${fourFiveOne.lh.toFixed(3)} 3-4-3=${threeFourThree.lh.toFixed(3)} 4-2-4=${fourTwoFour.lh.toFixed(3)} | xG rival 5-3-2=${five.la.toFixed(3)} 4-4-2=${neutral.la.toFixed(3)} 3-4-3=${threeFourThree.la.toFixed(3)} 4-2-4=${fourTwoFour.la.toFixed(3)} | total 5-3-2=${(five.lh + five.la).toFixed(3)} 4-4-2=${(neutral.lh + neutral.la).toFixed(3)} 4-2-4=${(fourTwoFour.lh + fourTwoFour.la).toFixed(3)}`,
    );
    // Cinco atrás: genera menos y concede menos.
    expect(five.lh).toBeLessThan(neutral.lh - 0.02);
    expect(five.la).toBeLessThan(neutral.la - 0.02);
    // Cuatro delanteros: genera más y concede más.
    expect(fourTwoFour.lh).toBeGreaterThan(neutral.lh + 0.05);
    expect(fourTwoFour.la).toBeGreaterThan(neutral.la + 0.03);
    expect(threeFourThree.lh).toBeGreaterThan(neutral.lh + 0.03);
    expect(threeFourThree.la).toBeGreaterThan(neutral.la + 0.02);
    // Volumen total en banda realista de liga.
    for (const xg of [five, neutral, fourTwoFour, threeFourThree]) {
      expect(xg.lh + xg.la).toBeGreaterThan(2.3);
      expect(xg.lh + xg.la).toBeLessThan(3.3);
    }
    // Posesión: medio poblado manda.
    expect(formationPossessionDelta("Táctica 4-5-1", NEUTRAL)).toBeGreaterThan(2);
    expect(formationPossessionDelta("Táctica 4-2-4", NEUTRAL)).toBeLessThan(-2);
    // Tarjetas/desgaste: cinco atrás defiende más; carrileros cansan.
    expect(formationModifiers("Táctica 5-3-2").foulRisk).toBeGreaterThan(
      formationModifiers("Táctica 4-2-4").foulRisk,
    );
    expect(formationModifiers("Táctica 3-5-2").stamina).toBeGreaterThan(1.02);
    // Carrileros: amenaza por banda positiva sin regalar volumen.
    expect(formationModifiers("Táctica 3-5-2").crossThreat).toBeGreaterThan(
      formationModifiers(NEUTRAL).crossThreat,
    );
  });

  it("interacción: medio poblado y banda desbordada pesan, acotado", () => {
    // El medio poblado cuenta una sola vez y con tope ±2 %: antes
    // sumaba también en posesión, riesgo y factor de xG.
    expect(formationMatchupFactor("Táctica 4-5-1", "Táctica 4-2-4")).toBeCloseTo(1.02, 6);
    expect(formationMatchupFactor("Táctica 4-2-4", "Táctica 4-5-1")).toBeCloseTo(0.98, 6);
    expect(formationMatchupFactor("Táctica 3-5-2", "Táctica 3-4-3")).toBeGreaterThan(1);
    for (const own of ALL_FORMATIONS) {
      for (const opponent of ALL_FORMATIONS) {
        const factor = formationMatchupFactor(own, opponent);
        expect(factor).toBeGreaterThanOrEqual(0.98);
        expect(factor).toBeLessThanOrEqual(1.02);
      }
    }
    // La posesión del dibujo se pinta en la estadística, no suma fuerza.
    expect(formationModifiers("Táctica 4-5-1").possession).toBe(1);
    expect(formationPossessionDelta("Táctica 4-5-1", NEUTRAL)).toBeGreaterThan(2);
  });

  it("los 24 dibujos con once coherente: sin dominador contra el 4-4-2", () => {
    // Auditoría sistemas/datos: el 3-4-2-1 sacaba ~+3,5 pts/temporada
    // gratis con onces iguales porque la superioridad en el medio se
    // contaba por varias vías; el test solo miraba 5 dibujos. Ahora se
    // miden los 24, ida y vuelta, con táctica fija para aislar el
    // dibujo, y puntos esperados analíticos desde el xG medio.
    const coherentXI = (prefix: string, formation: FormationName): Player[] =>
      formationProfile(formation).slots.map(
        (position, index) =>
          ({ ...makeXI(prefix)[index], id: `${prefix}-${index}`, positions: [position] }) as Player,
      );
    const tactics = { system: "possession", aiManaged: false } as never;
    const meanXgFixed = (hForm: FormationName, aForm: FormationName) => {
      Math.random = seededRandom(424242);
      let lh = 0;
      let la = 0;
      const n = 200;
      for (let i = 0; i < n; i++) {
        const xg = expectedGoals(
          home,
          away,
          coherentXI("home", hForm),
          coherentXI("away", aForm),
          tactics,
          tactics,
          null,
          null,
          { home: hForm, away: aForm },
        );
        lh += xg.lh;
        la += xg.la;
      }
      return { lh: lh / n, la: la / n };
    };
    const factorial = [1, 1, 2, 6, 24, 120, 720, 5040, 40320, 362880, 3628800];
    const expPoints = (lf: number, la: number) => {
      let pts = 0;
      for (let i = 0; i <= 10; i++)
        for (let j = 0; j <= 10; j++) {
          const p =
            ((Math.exp(-lf) * Math.pow(lf, i)) / factorial[i]) *
            ((Math.exp(-la) * Math.pow(la, j)) / factorial[j]);
          pts += p * (i > j ? 3 : i === j ? 1 : 0);
        }
      return pts;
    };
    const neutralXg = meanXgFixed(NEUTRAL, NEUTRAL);
    // Puntos del 4-4-2 promediando ida y vuelta, como cada dibujo.
    const neutralPts = (expPoints(neutralXg.lh, neutralXg.la) + expPoints(neutralXg.la, neutralXg.lh)) / 2;
    const rows = ALL_FORMATIONS.map((formation) => {
      const asHome = meanXgFixed(formation, NEUTRAL);
      const asAway = meanXgFixed(NEUTRAL, formation);
      const pts = (expPoints(asHome.lh, asHome.la) + expPoints(asAway.la, asAway.lh)) / 2;
      const xgFor = (asHome.lh + asAway.la) / 2;
      const xgAgainst = (asHome.la + asAway.lh) / 2;
      return { formation, pts, xgFor, xgAgainst };
    });
    for (const row of rows) {
      console.log(
        `[formacion24] ${row.formation} pts/partido=${row.pts.toFixed(3)} (${((row.pts - neutralPts) * 38).toFixed(1)} pts/temp vs 4-4-2) xG=${row.xgFor.toFixed(3)}/${row.xgAgainst.toFixed(3)}`,
      );
      // Ningún dibujo regala ni quita más de ~1,3 pts/temporada.
      expect(Math.abs(row.pts - neutralPts)).toBeLessThanOrEqual(0.035);
    }
    // El estilo se mantiene: 5-3-2 cierra los dos lados, 3-4-3 abre.
    const byName = new Map(rows.map((r) => [r.formation, r]));
    const neutralAvg = (neutralXg.lh + neutralXg.la) / 2;
    expect(byName.get("Táctica 5-3-2")!.xgFor).toBeLessThan(neutralAvg - 0.02);
    expect(byName.get("Táctica 5-3-2")!.xgAgainst).toBeLessThan(neutralAvg - 0.02);
    expect(byName.get("Táctica 3-4-3")!.xgFor).toBeGreaterThan(neutralAvg + 0.05);
    expect(byName.get("Táctica 3-4-3")!.xgAgainst).toBeGreaterThan(neutralAvg + 0.05);
  });

  it("ninguna formación domina siempre contra el 4-4-2", () => {
    const pointsRate = (formation: FormationName) => {
      Math.random = seededRandom(777);
      const homeXI = makeXI("home");
      const awayXI = makeXI("away");
      let points = 0;
      let matches = 0;
      for (const [h, a, hXI, aXI, hForm, aForm, mine] of [
        [home, away, homeXI, awayXI, formation, NEUTRAL, "home"],
        [away, home, awayXI, homeXI, NEUTRAL, formation, "away"],
      ] as const) {
        let lh = 0;
        let la = 0;
        let rho = 0;
        for (let i = 0; i < 25; i++) {
          const xg = expectedGoals(h, a, hXI, aXI, null, null, null, null, {
            home: hForm,
            away: aForm,
          });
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
    for (const formation of [
      "Táctica 5-3-2",
      "Táctica 4-2-4",
      "Táctica 3-4-3",
      "Táctica 4-5-1",
      "Táctica 3-5-2",
    ] as FormationName[]) {
      const rate = pointsRate(formation);
      console.log(`[formacion-puntos] ${formation} vs 4-4-2: ${(rate * 100).toFixed(1)}%`);
      expect(rate).toBeGreaterThanOrEqual(0.4);
      expect(rate).toBeLessThanOrEqual(0.6);
    }
  });

  it("con once coherente para cada dibujo tampoco hay dominador", () => {
    const coherentXI = (prefix: string, formation: FormationName): Player[] =>
      formationProfile(formation).slots.map(
        (position, index) =>
          ({
            ...makeXI(prefix)[index],
            id: `${prefix}-${index}`,
            positions: [position],
          }) as Player,
      );
    const pointsRate = (formation: FormationName) => {
      Math.random = seededRandom(999);
      let points = 0;
      let matches = 0;
      for (const [h, a, hForm, aForm, mine] of [
        [home, away, formation, NEUTRAL, "home"],
        [away, home, NEUTRAL, formation, "away"],
      ] as const) {
        let lh = 0;
        let la = 0;
        let rho = 0;
        for (let i = 0; i < 25; i++) {
          const xg = expectedGoals(
            h,
            a,
            coherentXI("home", hForm),
            coherentXI("away", aForm),
            null,
            null,
            null,
            null,
            { home: hForm, away: aForm },
          );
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
    for (const formation of [
      "Táctica 5-3-2",
      "Táctica 4-2-4",
      "Táctica 3-4-3",
      "Táctica 4-5-1",
      "Táctica 3-5-2",
    ] as FormationName[]) {
      const rate = pointsRate(formation);
      console.log(`[formacion-coherente] ${formation} vs 4-4-2: ${(rate * 100).toFixed(1)}%`);
      expect(rate).toBeGreaterThanOrEqual(0.42);
      expect(rate).toBeLessThanOrEqual(0.58);
    }
  });

  it("rápido y detallado ya no dan idéntico al cambiar la formación", () => {
    const run = (formation: FormationName, fast: boolean) => {
      Math.random = seededRandom(42);
      const result = fast
        ? simulateMatchFast(home, away, makeXI("home"), makeXI("away"), {
            homeFormation: formation,
            awayFormation: NEUTRAL,
          })
        : simulateMatch(home, away, makeXI("home"), makeXI("away"), {
            homeFormation: formation,
            awayFormation: NEUTRAL,
          });
      return [result.xgHome, result.xgAway, result.stats.home.possession];
    };
    for (const fast of [true, false]) {
      const five = run("Táctica 5-3-2", fast);
      const attacking = run("Táctica 4-2-4", fast);
      console.log(
        `[formacion-${fast ? "rapido" : "detallado"}] 5-3-2 xG=${five[0].toFixed(3)}/${five[1].toFixed(3)} pos=${five[2]} | 4-2-4 xG=${attacking[0].toFixed(3)}/${attacking[1].toFixed(3)} pos=${attacking[2]}`,
      );
      expect(attacking[0]).toBeGreaterThan(five[0]);
      expect(attacking[1]).toBeGreaterThan(five[1]);
    }
  });
});

describe("formación: el hueco que juega cada uno cuenta", () => {
  it("un delantero de lateral remata como lateral improvisado", () => {
    const striker = makeXI("home")[9];
    const natural = goalScorerWeight(striker, "DC");
    const asFullback = goalScorerWeight(striker, "LI");
    const noSlot = goalScorerWeight(striker);
    console.log(
      `[hueco] DC de DC=${natural.toFixed(2)} de LI=${asFullback.toFixed(2)} sin hueco=${noSlot.toFixed(2)} | asistencia DC=${assistCreatorWeight(striker, "DC").toFixed(2)} LI=${assistCreatorWeight(striker, "LI").toFixed(2)}`,
    );
    expect(asFullback).toBeLessThan(natural * 0.2);
    expect(assistCreatorWeight(striker, "LI")).toBeLessThan(
      assistCreatorWeight(striker, "DC"),
    );
    // En su hueco, el peso es el de siempre (sin doble conteo).
    expect(natural).toBeCloseTo(noSlot, 6);
    expect(slotFit(striker, "DC")).toBe(1);
    expect(slotFit(striker, "LI")).toBeLessThan(0.9);
    // Un lateral de delantero llega más que de lateral, penalizado.
    const fullback = makeXI("home")[1];
    expect(goalScorerWeight(fullback, "DC")).toBeGreaterThan(
      goalScorerWeight(fullback, "LI") * 3,
    );
    expect(goalScorerWeight(fullback, "DC")).toBeLessThan(goalScorerWeight(striker, "DC"));
  });

  it("once fuera de sitio rinde menos que el mismo once en su sitio", () => {
    const coherent = meanXg(NEUTRAL);
    Math.random = seededRandom(20261229);
    const scrambled = makeXI("home");
    // Delanteros a los laterales y laterales arriba, mismo once y formación.
    [scrambled[1], scrambled[9]] = [scrambled[9], scrambled[1]];
    [scrambled[4], scrambled[10]] = [scrambled[10], scrambled[4]];
    let lh = 0;
    let la = 0;
    for (let i = 0; i < 2000; i++) {
      const xg = expectedGoals(home, away, scrambled, makeXI("away"), null, null, null, null, {
        home: NEUTRAL,
        away: NEUTRAL,
      });
      lh += xg.lh;
      la += xg.la;
    }
    console.log(
      `[hueco-once] coherente xG=${coherent.lh.toFixed(3)}/${coherent.la.toFixed(3)} descolocado=${(lh / 2000).toFixed(3)}/${(la / 2000).toFixed(3)}`,
    );
    expect(lh / 2000).toBeLessThan(coherent.lh);
    expect(la / 2000).toBeGreaterThan(coherent.la);
  });
});
