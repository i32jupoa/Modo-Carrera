/**
 * Evolución de media (reportes de Álvaro: poca progresión tras un
 * temporadón; recalibración rendimiento 2026-12-18 con Olise máximo
 * goleador+asistente+Balón de Oro +0,67 e Inácio mejor central +0,7).
 * Invariantes permanentes del motor:
 * - El rendimiento manda: histórica en plenitud +2/+3 incluso a 90 OVR,
 *   mejor central +1,5/+2,5, muy buena +1/+2, buena +0,5/+1, normal ~0,
 *   mala bajada visible. El potencial es un plus, no el freno.
 * - Temporadón en plenitud se nota (+1,3/+2 según demarcación), también
 *   en central y portero, y empuja el potencial (techo blando).
 * - Buena temporada normal en plenitud suma poco; temporada mala de
 *   titular y banquillo bajan de verdad.
 * - Joven que explota sube mucho; joven malo titular ya no sube por
 *   jugar; joven sin minutos estanca media y potencial.
 * - Veterano bueno declina suave, temporadón veterano es la excepción,
 *   declive fuerte a los 37.
 * - Atributos coherentes con media/demarcación/edad (nada de SHO +15
 *   con +5 de media ni veterano perdiendo más PAS que PAC).
 * - El potencial conserva decimales: redondearlo cada mes lo volvía un
 *   techo rígido (causa raíz del reporte).
 * Números antes/después: ~/workspace/modo-carrera-data/evolucion/
 * Auditoría de demarcaciones (2026-12-18): los inputs de los casos están
 * en la escala REAL del motor de partido (temporada simulada 6 ligas):
 * la nota mediana del titular regular es 6,36-6,55 según demarcación y
 * un MC normal produce ~2g/3a, no 6g/8a con nota 7,0 (eso es élite).
 */
import { describe, expect, it } from "vitest";
import {
  applyMonthlyProgression,
  applySeasonEndProgression,
  initializeDynamicStats,
  leagueEvolutionFactor,
  normalizeDynamicStats,
} from "./playerProgression";
import type { PosCode } from "./positions";

type Caso = {
  age: number;
  pos: PosCode[];
  ovr: number;
  potential: number;
  apps: number;
  minutes: number;
  goals?: number;
  assists?: number;
  clean?: number;
  rating: number;
  mvps?: number;
  trophies?: number;
  teamOVR?: number;
};

function temporada(c: Caso, leagueId?: string) {
  let dyn = initializeDynamicStats(c.ovr, c.potential);
  const attrs0 = { ...dyn.attributes };
  const MONTHS = [7, 8, 9, 10, 11, 0, 1, 2, 3, 4]; // ago-may, como en partida
  for (let month = 0; month < 10; month++) {
    const f = (month + 1) / 10;
    const apps = Math.round(c.apps * f);
    Object.assign(dyn, {
      seasonGoals: Math.round((c.goals ?? 0) * f),
      seasonAssists: Math.round((c.assists ?? 0) * f),
      seasonAppearances: apps,
      seasonMinutes: Math.round(c.minutes * f),
      seasonMVPs: Math.round((c.mvps ?? 0) * f),
      seasonCleanSheets: Math.round((c.clean ?? 0) * f),
      seasonTrophies: c.trophies ?? 0,
      seasonAverageRating: c.rating,
      seasonRatingCount: apps,
      seasonRatingTotal: c.rating * apps,
    });
    dyn = applyMonthlyProgression(dyn, c.age, c.pos, MONTHS[month], 2026 + (MONTHS[month] < 6 ? 1 : 0), { teamAverageOVR: c.teamOVR ?? 78, leagueId });
  }
  dyn = applySeasonEndProgression(dyn, c.age, c.pos, 1, "club-test", { teamAverageOVR: c.teamOVR ?? 78, leagueId });
  const attrDelta = Object.fromEntries(
    Object.keys(attrs0).map((k) => [
      k,
      dyn.attributes[k as keyof typeof attrs0] - attrs0[k as keyof typeof attrs0],
    ]),
  ) as Record<string, number>;
  return { delta: dyn.currentOVR - c.ovr, potDelta: dyn.potentialOVR - c.potential, attrDelta };
}

describe("evolución: temporadón en plenitud se nota", () => {
  it("estrella DC 88 con 34 goles sube +1,9/+2,7 y su potencial crece", () => {
    const r = temporada({
      age: 27, pos: ["DC"], ovr: 88, potential: 89, apps: 36, minutes: 3000,
      goals: 34, assists: 10, rating: 7.6, mvps: 6,
    });
    expect(r.delta).toBeGreaterThan(1.9);
    expect(r.delta).toBeLessThan(2.7);
    expect(r.potDelta).toBeGreaterThan(0.25);
  });

  it("MC 86 temporadón sube más que con buena temporada normal", () => {
    const temporadon = temporada({
      age: 27, pos: ["MC"], ovr: 86, potential: 87, apps: 34, minutes: 2900,
      goals: 9, assists: 11, rating: 7.2, mvps: 5,
    });
    const buena = temporada({
      age: 27, pos: ["MC"], ovr: 86, potential: 87, apps: 32, minutes: 2700,
      goals: 4, assists: 5, rating: 6.65, mvps: 1,
    });
    expect(temporadon.delta).toBeGreaterThan(1.3);
    expect(buena.delta).toBeGreaterThan(0);
    expect(buena.delta).toBeLessThan(0.6);
    expect(temporadon.delta).toBeGreaterThan(buena.delta + 1);
  });

  it("en su potencial (84/84) un temporadón empuja el techo blando", () => {
    const r = temporada({
      age: 26, pos: ["DC"], ovr: 84, potential: 84, apps: 34, minutes: 2850,
      goals: 28, assists: 7, rating: 7.45, mvps: 5,
    });
    expect(r.delta).toBeGreaterThan(1.5);
    expect(r.potDelta).toBeGreaterThan(0.2);
  });

  it("central y portero también progresan con temporadón sin marcar", () => {
    const central = temporada({
      age: 26, pos: ["DFC"], ovr: 84, potential: 85, apps: 34, minutes: 3000,
      goals: 3, assists: 2, clean: 16, rating: 7.4, mvps: 4,
    });
    const portero = temporada({
      age: 28, pos: ["GK"], ovr: 85, potential: 86, apps: 36, minutes: 3240,
      assists: 1, clean: 18, rating: 7.35, mvps: 4,
    });
    expect(central.delta).toBeGreaterThan(1.6);
    expect(portero.delta).toBeGreaterThan(1.3);
    expect(central.attrDelta.DEF).toBeGreaterThan(central.attrDelta.SHO + 1);
  });
});

describe("evolución: downside real sin hundir al modesto", () => {
  it("temporada mala de titular en plenitud baja la media", () => {
    const r = temporada({
      age: 28, pos: ["MC"], ovr: 85, potential: 86, apps: 30, minutes: 2400,
      goals: 1, assists: 1, rating: 6.05,
    });
    expect(r.delta).toBeLessThan(-0.35);
    expect(r.delta).toBeGreaterThan(-1.1);
  });

  it("banquillo en plenitud pierde ritmo despacio", () => {
    const r = temporada({
      age: 27, pos: ["MC"], ovr: 82, potential: 84, apps: 6, minutes: 300,
      assists: 0, rating: 6.3,
    });
    expect(r.delta).toBeLessThan(-0.12);
    expect(r.delta).toBeGreaterThan(-0.6);
  });

  it("joven malo titular ya no sube solo por jugar minutos", () => {
    const r = temporada({
      age: 21, pos: ["DC"], ovr: 76, potential: 86, apps: 28, minutes: 2100,
      goals: 3, assists: 1, rating: 6.1,
    });
    expect(r.delta).toBeLessThan(0.1);
    expect(r.potDelta).toBeLessThan(-0.15);
  });

  it("joven sin minutos estanca media y potencial", () => {
    const r = temporada({
      age: 19, pos: ["MC"], ovr: 72, potential: 86, apps: 5, minutes: 180, rating: 6.2,
    });
    expect(r.delta).toBeLessThan(-0.15);
    expect(r.potDelta).toBeLessThan(-0.15);
  });
});

describe("evolución: joven que explota y veterano", () => {
  it("joven DC 72 con 18 goles explota sin disparar atributos", () => {
    const r = temporada({
      age: 19, pos: ["DC"], ovr: 72, potential: 86, apps: 30, minutes: 2400,
      goals: 18, assists: 6, rating: 7.25, mvps: 3,
    });
    expect(r.delta).toBeGreaterThan(4.5);
    expect(r.delta).toBeLessThan(7.6);
    // Coherencia: el atributo clave se mueve ~como la media, no 3x.
    expect(r.attrDelta.SHO).toBeLessThan(r.delta * 1.4);
    expect(r.attrDelta.SHO).toBeGreaterThan(r.attrDelta.DEF + 2);
  });

  it("veterano bueno declina suave y el temporadón es la excepción", () => {
    const bueno33 = temporada({
      age: 33, pos: ["MC"], ovr: 84, potential: 84, apps: 30, minutes: 2400,
      goals: 3, assists: 4, rating: 6.6, mvps: 1,
    });
    const temporadon34 = temporada({
      age: 34, pos: ["DC"], ovr: 85, potential: 85, apps: 32, minutes: 2600,
      goals: 26, assists: 6, rating: 7.45, mvps: 5,
    });
    const normal37 = temporada({
      age: 37, pos: ["MC"], ovr: 81, potential: 81, apps: 24, minutes: 1700,
      goals: 1, assists: 2, rating: 6.4,
    });
    expect(bueno33.delta).toBeLessThan(0.1);
    expect(bueno33.delta).toBeGreaterThan(-0.7);
    expect(temporadon34.delta).toBeGreaterThan(0.3);
    expect(normal37.delta).toBeLessThan(-1.3);
    // Declive físico primero: PAC cae más que PAS.
    expect(Math.abs(normal37.attrDelta.PAC)).toBeGreaterThan(Math.abs(normal37.attrDelta.PAS) * 0.8);
    expect(Math.abs(normal37.attrDelta.DEF)).toBeLessThan(Math.abs(normal37.attrDelta.PAC));
  });

  it("portero veterano envejece más tarde que un MC", () => {
    const gk = temporada({
      age: 36, pos: ["GK"], ovr: 84, potential: 84, apps: 34, minutes: 3060,
      clean: 14, rating: 7.1, mvps: 2,
    });
    const mc = temporada({
      age: 36, pos: ["MC"], ovr: 84, potential: 84, apps: 30, minutes: 2400,
      goals: 3, assists: 4, rating: 6.6, mvps: 1,
    });
    expect(gk.delta).toBeGreaterThan(mc.delta + 0.4);
  });
});

describe("evolución: potencial con decimales (causa raíz)", () => {
  it("normalizeDynamicStats no redondea el potencial a entero", () => {
    const dyn = normalizeDynamicStats(
      { currentOVR: 84, baseOVR: 84, potentialOVR: 84.42, lastProgressionDelta: 0 },
      84,
      84,
    );
    expect(dyn.potentialOVR).toBeCloseTo(84.42, 2);
  });

  it("sin inflación élite: 94 con 60 goles no se dispara", () => {
    const r = temporada({
      age: 27, pos: ["DC"], ovr: 94, potential: 96, apps: 38, minutes: 3300,
      goals: 60, assists: 8, rating: 7.8, mvps: 8,
    });
    expect(r.delta).toBeGreaterThan(0);
    expect(r.delta).toBeLessThan(1.2);
  });
});

describe("evolución: rendimiento manda (Olise / Inácio, 2026-12-18)", () => {
  it("Olise histórico 90/92 (máx goleador+asistente) sube +2/+3, también con nota comprimida", () => {
    const base = {
      age: 25, pos: ["MD", "ED", "MCO"] as PosCode[], ovr: 90, potential: 92,
      apps: 46, minutes: 3900, goals: 28, assists: 24, mvps: 10, trophies: 2, teamOVR: 86,
    };
    const historico = temporada({ ...base, rating: 7.65 });
    const notaComprimida = temporada({ ...base, rating: 7.15 });
    expect(historico.delta).toBeGreaterThan(1.9);
    expect(historico.delta).toBeLessThan(2.9);
    expect(historico.potDelta).toBeGreaterThan(0.3);
    expect(notaComprimida.delta).toBeGreaterThan(1.7);
    // Atributos de extremo coherentes: DRI/PAS mandan, DEF apenas.
    expect(historico.attrDelta.DEF).toBeLessThan(historico.attrDelta.DRI);
    expect(historico.attrDelta.PAS).toBeLessThan(historico.delta * 1.35);
  });

  it("Inácio mejor central 84/85 sin porterías registradas sube como temporadón", () => {
    // clean=0 es el input real: las porterías a cero solo se registran al GK.
    const base = {
      age: 26, pos: ["DFC", "LI"] as PosCode[], ovr: 84, potential: 85,
      apps: 42, minutes: 3600, goals: 3, assists: 2, clean: 0, mvps: 6, trophies: 1, teamOVR: 82,
    };
    const notaReal = temporada({ ...base, rating: 7.2 });
    const notaAlta = temporada({ ...base, rating: 7.45 });
    expect(notaReal.delta).toBeGreaterThan(1.2);
    expect(notaReal.delta).toBeLessThan(2.3);
    expect(notaAlta.delta).toBeGreaterThan(1.7);
    expect(notaAlta.delta).toBeLessThan(2.7);
    expect(notaAlta.attrDelta.DEF).toBeGreaterThan(notaAlta.attrDelta.SHO + 0.8);
  });

  it("tiers en plenitud: muy buena +1/+2, buena suma, normal ~0, mala baja", () => {
    const mc = { age: 27, pos: ["MC"] as PosCode[], ovr: 86, potential: 87, apps: 34, minutes: 2900 };
    const muyBuena = temporada({ ...mc, goals: 6, assists: 8, rating: 7.0, mvps: 3 });
    const buena = temporada({ ...mc, apps: 32, minutes: 2700, goals: 4, assists: 5, rating: 6.7, mvps: 1 });
    const normal = temporada({ ...mc, apps: 32, minutes: 2600, goals: 2, assists: 3, rating: 6.4 });
    const mala = temporada({ ...mc, age: 28, ovr: 85, potential: 86, apps: 30, minutes: 2400, goals: 1, assists: 1, rating: 6.05 });
    expect(muyBuena.delta).toBeGreaterThan(1.0);
    expect(muyBuena.delta).toBeLessThan(2.0);
    expect(buena.delta).toBeGreaterThan(0.3);
    expect(buena.delta).toBeLessThan(1.0);
    expect(Math.abs(normal.delta)).toBeLessThan(0.3);
    expect(mala.delta).toBeLessThan(-0.35);
    expect(mala.delta).toBeGreaterThan(-1.2);
  });

  it("el potencial es un plus, no el freno: en su potencial también despega", () => {
    const base = {
      age: 26, pos: ["DC"] as PosCode[], ovr: 84, apps: 34, minutes: 2850,
      goals: 28, assists: 7, rating: 7.45, mvps: 5,
    };
    const enSuPotencial = temporada({ ...base, potential: 84 });
    const conMargen = temporada({ ...base, potential: 90 });
    expect(enSuPotencial.delta).toBeGreaterThan(2.1);
    expect(enSuPotencial.delta).toBeGreaterThan(conMargen.delta - 0.9);
    expect(enSuPotencial.potDelta).toBeGreaterThan(0.8);
  });

  it("veterano: bueno declina suave, malo cae de verdad", () => {
    const bueno = temporada({
      age: 33, pos: ["MC"], ovr: 84, potential: 84, apps: 30, minutes: 2400,
      goals: 3, assists: 4, rating: 6.6, mvps: 1,
    });
    const malo = temporada({
      age: 34, pos: ["MC"], ovr: 84, potential: 84, apps: 28, minutes: 2100,
      goals: 0, assists: 1, rating: 6.0,
    });
    expect(bueno.delta).toBeLessThan(0.1);
    expect(bueno.delta).toBeGreaterThan(-0.55);
    expect(malo.delta).toBeLessThan(-1.2);
  });
});

describe("auditoría de demarcaciones: centros reales por demarcación (2026-12-18)", () => {
  // Inputs = mejor/mediano reales de la temporada simulada con el motor
  // de partido (6 ligas). Antes, con centro de nota único 6,65 y centros
  // de producción de un titular que el motor no produce, el mejor de la
  // temporada en DFC/LD/LI/MCD/MC/MD/MI subía +0,1/+0,5 en ligas de
  // fondo (sin notas registradas) y el mediano puntuaba como discreto.
  it("el mejor central/MCD/lateral de la temporada sube como temporadón, el mediano ~0", () => {
    const mejorCentral = temporada({
      age: 26, pos: ["DFC"], ovr: 84, potential: 86, apps: 34, minutes: 3000,
      goals: 2, assists: 1, clean: 17, rating: 7.3, mvps: 3, teamOVR: 82,
    });
    const medianoCentral = temporada({
      age: 27, pos: ["DFC"], ovr: 79, potential: 81, apps: 34, minutes: 2900,
      goals: 1, assists: 1, clean: 9, rating: 6.42, mvps: 0, teamOVR: 76,
    });
    const mejorMcd = temporada({
      age: 27, pos: ["MCD"], ovr: 85, potential: 86, apps: 34, minutes: 2950,
      goals: 4, assists: 6, clean: 15, rating: 7.15, mvps: 3, teamOVR: 82,
    });
    const medianoMcd = temporada({
      age: 26, pos: ["MCD"], ovr: 78, potential: 80, apps: 34, minutes: 2850,
      goals: 2, assists: 2, clean: 8, rating: 6.36, mvps: 0, teamOVR: 76,
    });
    const mejorLateral = temporada({
      age: 26, pos: ["LD"], ovr: 85, potential: 87, apps: 34, minutes: 2950,
      goals: 4, assists: 8, clean: 16, rating: 7.25, mvps: 3, teamOVR: 82,
    });
    expect(mejorCentral.delta).toBeGreaterThan(1.4);
    expect(Math.abs(medianoCentral.delta)).toBeLessThan(0.45);
    expect(mejorMcd.delta).toBeGreaterThan(1.2);
    expect(Math.abs(medianoMcd.delta)).toBeLessThan(0.45);
    expect(mejorLateral.delta).toBeGreaterThan(1.3);
  });

  it("MD/MI y MC: el mejor de la temporada ya no queda por debajo del delantero", () => {
    const mejorMd = temporada({
      age: 25, pos: ["MD", "ED"], ovr: 86, potential: 88, apps: 34, minutes: 2900,
      goals: 10, assists: 9, rating: 7.1, mvps: 4, teamOVR: 82,
    });
    const medianoMc = temporada({
      age: 26, pos: ["MC"], ovr: 78, potential: 80, apps: 34, minutes: 2800,
      goals: 2, assists: 3, rating: 6.39, mvps: 0, teamOVR: 76,
    });
    const peorMc = temporada({
      age: 28, pos: ["MC"], ovr: 78, potential: 78, apps: 32, minutes: 2600,
      goals: 0, assists: 1, rating: 5.9, mvps: 0, teamOVR: 74,
    });
    expect(mejorMd.delta).toBeGreaterThan(1.1);
    expect(Math.abs(medianoMc.delta)).toBeLessThan(0.45);
    expect(peorMc.delta).toBeLessThan(-0.5);
  });
});


describe("evolución según nivel de liga (2026-12-30)", () => {
  // Caso de la auditoría: DC 26 años 84/86, 28 goles, nota 7,45 subía
  // +3,21 idéntico en Premier, Brasil y Arabia (la función ni recibía
  // la liga). Ahora la subida se escala suave por prestigio de premios.
  const delantero = {
    age: 26, pos: ["DC"] as PosCode[], ovr: 84, potential: 86, apps: 34,
    minutes: 2850, goals: 28, assists: 7, rating: 7.45, mvps: 5,
  };

  it("el mismo temporadón sube menos en Brasil/Arabia que en Premier, pero sigue subiendo visiblemente", () => {
    const premier = temporada(delantero, "premier");
    const brasil = temporada(delantero, "brasileirao");
    const arabia = temporada(delantero, "roshnsaudileague");
    const portugal = temporada(delantero, "ligaportugal");
    expect(premier.delta).toBeGreaterThan(3.0);
    expect(premier.delta).toBeLessThan(3.4);
    // Brasil sobre tres cuartos de la subida Premier; Arabia algo menos.
    expect(brasil.delta).toBeGreaterThan(premier.delta * 0.7);
    expect(brasil.delta).toBeLessThan(premier.delta * 0.85);
    expect(arabia.delta).toBeLessThan(brasil.delta);
    expect(arabia.delta).toBeGreaterThan(2.0);
    // Intermedia en orden de nivel real: Portugal entre Premier y Brasil.
    expect(portugal.delta).toBeLessThan(premier.delta);
    expect(portugal.delta).toBeGreaterThan(brasil.delta);
    // El potencial descubierto también se escala.
    expect(brasil.potDelta).toBeLessThan(premier.potDelta);
    expect(brasil.potDelta).toBeGreaterThan(0);
  });

  it("Olise en Bundesliga e Inácio en Portugal siguen siendo temporadón", () => {
    const olise = temporada(
      {
        age: 25, pos: ["MD", "ED", "MCO"], ovr: 90, potential: 92, apps: 46,
        minutes: 3900, goals: 28, assists: 24, mvps: 10, trophies: 2,
        teamOVR: 86, rating: 7.65,
      },
      "bundesliga",
    );
    const inacio = temporada(
      {
        age: 26, pos: ["DFC", "LI"], ovr: 84, potential: 85, apps: 42,
        minutes: 3600, goals: 3, assists: 2, clean: 0, mvps: 6,
        trophies: 1, teamOVR: 82, rating: 7.45,
      },
      "ligaportugal",
    );
    expect(olise.delta).toBeGreaterThan(1.9);
    expect(inacio.delta).toBeGreaterThan(1.5);
    expect(inacio.delta).toBeLessThan(2.0);
  });

  it("las bajadas no se escalan: mala temporada baja igual en cualquier liga", () => {
    const mala = {
      age: 28, pos: ["MC"] as PosCode[], ovr: 85, potential: 86, apps: 30,
      minutes: 2400, goals: 1, assists: 1, rating: 6.05,
    };
    const premier = temporada(mala, "premier");
    const brasil = temporada(mala, "brasileirao");
    const arabia = temporada(mala, "roshnsaudileague");
    expect(premier.delta).toBeLessThan(-0.35);
    expect(brasil.delta).toBeCloseTo(premier.delta, 6);
    expect(arabia.delta).toBeCloseTo(premier.delta, 6);
  });

  it("sin liga conocida no hay escala (agente libre / save antiguo sin club)", () => {
    const sinLiga = temporada(delantero);
    const premier = temporada(delantero, "premier");
    expect(sinLiga.delta).toBeCloseTo(premier.delta, 6);
    expect(leagueEvolutionFactor(null, 84)).toBe(1);
    expect(leagueEvolutionFactor(undefined, 84)).toBe(1);
  });

  it("puerta por media: al modesto apenas se le frena, a la élite sí", () => {
    expect(leagueEvolutionFactor("premier", 84)).toBe(1);
    expect(leagueEvolutionFactor("brasileirao", 84)).toBeGreaterThan(0.72);
    expect(leagueEvolutionFactor("brasileirao", 84)).toBeLessThan(0.8);
    expect(leagueEvolutionFactor("roshnsaudileague", 84)).toBeLessThan(
      leagueEvolutionFactor("brasileirao", 84),
    );
    // Desarrollo normal en liga menor casi intacto.
    expect(leagueEvolutionFactor("brasileirao", 68)).toBeGreaterThan(0.9);
    expect(leagueEvolutionFactor("brasileirao", 72)).toBeGreaterThan(
      leagueEvolutionFactor("brasileirao", 84),
    );
    const joven = {
      age: 19, pos: ["DC"] as PosCode[], ovr: 72, potential: 86, apps: 30,
      minutes: 2400, goals: 18, assists: 6, rating: 7.25, mvps: 3,
    };
    const jovenBrasil = temporada(joven, "brasileirao");
    const jovenPremier = temporada(joven, "premier");
    expect(jovenBrasil.delta).toBeGreaterThan(jovenPremier.delta * 0.85);
  });

  it("cambio de liga a mitad de temporada: cada mes cuenta con su liga", () => {
    // Mitad de temporada en Brasil y mitad en Premier debe quedar entre
    // temporada entera en Brasil y entera en Premier.
    let dyn = initializeDynamicStats(delantero.ovr, delantero.potential);
    const MONTHS = [7, 8, 9, 10, 11, 0, 1, 2, 3, 4];
    for (let month = 0; month < 10; month++) {
      const f = (month + 1) / 10;
      const apps = Math.round(delantero.apps * f);
      Object.assign(dyn, {
        seasonGoals: Math.round(delantero.goals * f),
        seasonAssists: Math.round(delantero.assists * f),
        seasonAppearances: apps,
        seasonMinutes: Math.round(delantero.minutes * f),
        seasonMVPs: Math.round(delantero.mvps * f),
        seasonAverageRating: delantero.rating,
        seasonRatingCount: apps,
        seasonRatingTotal: delantero.rating * apps,
      });
      dyn = applyMonthlyProgression(
        dyn, delantero.age, delantero.pos, MONTHS[month],
        2026 + (MONTHS[month] < 6 ? 1 : 0),
        { teamAverageOVR: 78, leagueId: month < 5 ? "brasileirao" : "premier" },
      );
    }
    dyn = applySeasonEndProgression(dyn, delantero.age, delantero.pos, 1, "club-test", {
      teamAverageOVR: 78,
      leagueId: "premier",
    });
    const mixta = dyn.currentOVR - delantero.ovr;
    expect(mixta).toBeGreaterThan(temporada(delantero, "brasileirao").delta);
    expect(mixta).toBeLessThan(temporada(delantero, "premier").delta);
  });
});
