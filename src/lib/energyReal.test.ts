/**
 * Energía real de tu equipo (29-12-2026): descansar un partido o entrar de
 * suplente devolvía la energía a 100, ignorando la regla anunciada de
 * +5/día. Solo equipo del usuario; la CPU sigue empezando como empieza
 * (Álvaro rechazó la fatiga CPU).
 */
import { describe, expect, it } from "vitest";
import { calculateEnergyAtEnd, expectedGoals } from "@/lib/simulation";
import {
  recoverStamina,
  staminaPerformanceMultiplier,
  staminaRatingDelta,
} from "@/lib/liveMatch";

const player = (id: string, energy: number, position = "MC") =>
  ({ id, name: id, energy, positions: [position], rating: 80 }) as never;

describe("energía real sin reset a 100", () => {
  it("suplente a 60 que entra en el 58 acaba según su energía, no desde 100", () => {
    const xi = Array.from({ length: 11 }, (_, i) => player(`xi-${i}`, 100));
    const bench = [player("suplente", 60)];
    const end = calculateEnergyAtEnd(
      xi as never,
      bench as never,
      [
        {
          minute: 58,
          team: "home",
          playerOutId: "xi-5",
          playerInId: "suplente",
        } as never,
      ],
      [],
      [],
      "home",
      null,
      90,
    );
    // 32' de MC a presión media: 60 - 32*0,38 = 47,8 (antes: 87,8 desde 100).
    expect(end.suplente).toBeCloseTo(47.8, 0);
    expect(end.suplente).toBeLessThan(60);
  });

  it("quien no juega conserva su energía y recupera +5/día", () => {
    const xi = Array.from({ length: 11 }, (_, i) => player(`xi-${i}`, 100));
    const bench = [player("descansa", 60)];
    const end = calculateEnergyAtEnd(xi as never, bench as never, [], [], [], "home", null, 90);
    expect(end.descansa).toBe(60);
    // Siguiente partido tres días después: 60 + 3*5 = 75, no 100.
    expect(recoverStamina(end.descansa, 3)).toBe(75);
  });

  it("semana de 3 partidos: rotar en el segundo llega fresco al tercero", () => {
    const play90 = (energy: number) => {
      const xi = [player("mc", energy), ...Array.from({ length: 10 }, (_, i) => player(`xi-${i}`, 100))];
      return calculateEnergyAtEnd(xi as never, [], [], [], [], "home", null, 90).mc;
    };
    // Sin rotar: 100 -> 65,8 -> (+3 días) 81 -> 46,8 -> (+3 días) 62.
    const noRotateStart3 = recoverStamina(play90(recoverStamina(play90(100), 3)), 3);
    // Rotando (descansa el 2º, sin reset): 65,8 -> 81 -> 96 al tercero.
    const rotateStart3 = recoverStamina(recoverStamina(play90(100), 3), 3);
    expect(noRotateStart3).toBe(62);
    expect(rotateStart3).toBe(96);
    // Rotar se nota (~1,1 de media) sin el castigo desproporcionado
    // anterior, que a 62 restaba ~13 de media multiplicando el rating.
    expect(staminaRatingDelta(rotateStart3)).toBe(0);
    expect(staminaRatingDelta(noRotateStart3)).toBeLessThan(-1);
    expect(staminaRatingDelta(noRotateStart3)).toBeGreaterThan(-1.3);
  });

  it("castigo acotado: delta aditivo, no multiplicador de la media entera", () => {
    // Auditoría sistemas/datos: un once a 81 (semana europea) perdía
    // -4,6 de media y su xG caía 1,51->1,12 eclipsando moral/clima/
    // presión. Ahora: 0 desde 90, -0,31 a 81, -1,09 a 62, tope -3.
    expect(staminaRatingDelta(100)).toBe(0);
    expect(staminaRatingDelta(90)).toBe(0);
    expect(staminaRatingDelta(81)).toBeCloseTo(-0.31, 2);
    expect(staminaRatingDelta(70)).toBeCloseTo(-0.74, 2);
    expect(staminaRatingDelta(62)).toBeCloseTo(-1.09, 2);
    expect(staminaRatingDelta(30)).toBeGreaterThan(-3);
    expect(staminaRatingDelta(0)).toBe(-3);
    expect(staminaPerformanceMultiplier(81)).toBeGreaterThan(0.99);
    // Magnitud en xG con onces iguales (media 80, táctica fija): la
    // semana europea se nota sin hundir al equipo; sin rotar en el
    // tercer partido (62) el castigo ya es serio pero creíble.
    const positions = ["GK", "LI", "DFC", "DFC", "LD", "MI", "MC", "MC", "MD", "DC", "DC"];
    const xi = (prefix: string, energy: number) =>
      positions.map(
        (position, index) =>
          ({
            id: `${prefix}-${index}`,
            name: `${prefix}-${index}`,
            positions: [position],
            rating: 80,
            potential: 80,
            age: 26,
            teamId: prefix,
            marketValue: 1,
            isReal: false,
            goals: 0,
            assists: 0,
            appearances: 0,
            injuredUntil: 0,
            energy,
            morale: 70,
            formHistory: [6.5, 6.5, 6.5],
            attributes: { PAC: 78, SHO: 76, PAS: 78, DRI: 77, DEF: 78, PHY: 77 },
          }) as never,
      );
    const team = (id: string) =>
      ({
        id,
        name: id,
        short: id,
        city: "",
        league: "laliga",
        att: 75,
        mid: 75,
        def: 75,
        stars: [],
        color: "#000",
      }) as never;
    const tactics = { system: "possession", aiManaged: false } as never;
    const meanXg = (energy: number) => {
      let state = 424242 >>> 0;
      const original = Math.random;
      Math.random = () => {
        state += 0x6d2b79f5;
        let value = state;
        value = Math.imul(value ^ (value >>> 15), value | 1);
        value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
        return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
      };
      let lh = 0;
      let la = 0;
      const n = 200;
      for (let i = 0; i < n; i++) {
        const xg = expectedGoals(team("home"), team("away"), xi("home", energy), xi("away", 100), tactics, tactics, null, null, {
          home: "Táctica 4-4-2",
          away: "Táctica 4-4-2",
        });
        lh += xg.lh;
        la += xg.la;
      }
      Math.random = original;
      return { lh: lh / n, la: la / n };
    };
    const fresh = meanXg(100);
    const europeanWeek = meanXg(81);
    const noRotate = meanXg(62);
    console.log(
      `[energia-xg] fresco=${fresh.lh.toFixed(3)}/${fresh.la.toFixed(3)} 81=${europeanWeek.lh.toFixed(3)}/${europeanWeek.la.toFixed(3)} 62=${noRotate.lh.toFixed(3)}/${noRotate.la.toFixed(3)}`,
    );
    expect(europeanWeek.lh).toBeLessThan(fresh.lh - 0.01);
    expect(europeanWeek.lh).toBeGreaterThan(fresh.lh - 0.06);
    expect(europeanWeek.la).toBeLessThan(fresh.la + 0.06);
    expect(noRotate.lh).toBeLessThan(fresh.lh - 0.05);
    expect(noRotate.lh).toBeGreaterThan(fresh.lh - 0.16);
  });

  it("titular a 70 que juega 90' baja desde 70 y con 3 días no vuelve a 100", () => {
    const xi = [player("titular", 70), ...Array.from({ length: 10 }, (_, i) => player(`xi-${i}`, 100))];
    const end = calculateEnergyAtEnd(xi as never, [], [], [], [], "home", null, 90);
    expect(end.titular).toBeCloseTo(70 - 90 * 0.38, 0);
    expect(recoverStamina(end.titular, 3)).toBeLessThan(60);
  });
});
