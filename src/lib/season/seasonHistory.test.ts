/**
 * Once de la temporada archivado: demarcaciones naturales.
 *
 * Auditoría cierre de temporada 22-12-2026: el once archivado salió con
 * tres laterales izquierdos y ningún central (y otra vez con cuatro
 * laterales derechos), porque la puntuación premia goles/asistencias y
 * la línea DEF se llenaba con los laterales más ofensivos. Lateral es
 * lateral y central es central, como pidió Álvaro para los premios.
 */
import { describe, expect, it } from "vitest";
import { buildSeasonTeamOfSeason, type PlayerSeasonArchiveRecord } from "./seasonHistory";

function record(
  playerName: string,
  positions: string[],
  ovr: number,
  goals = 0,
  assists = 0,
): PlayerSeasonArchiveRecord {
  return {
    playerId: playerName.toLowerCase().replace(/\s+/g, "-"),
    playerName,
    clubId: "rma",
    goals,
    assists,
    appearances: 34,
    positions,
    ovr,
  };
}

describe("once de la temporada archivado", () => {
  it("la defensa es LD-DFC-DFC-LI aunque los laterales puntúen más", () => {
    const records = [
      record("Portero", ["GK"], 88),
      // Laterales izquierdos muy ofensivos: puntúan por encima de los centrales.
      record("Lateral Izquierdo A", ["LI", "MI"], 87, 6, 12),
      record("Lateral Izquierdo B", ["LI", "MI"], 86, 5, 11),
      record("Lateral Izquierdo C", ["LI", "EI"], 85, 7, 9),
      record("Lateral Derecho A", ["LD", "MD"], 86, 4, 10),
      record("Lateral Derecho B", ["LD", "MD"], 85, 3, 9),
      record("Central A", ["DFC"], 86, 2, 0),
      record("Central B", ["DFC"], 85, 1, 1),
      record("Central C", ["DFC"], 84, 0, 0),
      record("Pivote", ["MCD", "MC"], 86, 2, 4),
      record("Interior", ["MC"], 87, 5, 6),
      record("Mediapunta", ["MCO", "MC"], 88, 10, 12),
      record("Extremo Izquierdo", ["EI", "DC"], 89, 15, 10),
      record("Delantero", ["DC"], 90, 28, 5),
      record("Extremo Derecho", ["ED", "MD"], 88, 14, 11),
    ];
    const eleven = buildSeasonTeamOfSeason(records);
    expect(eleven).toHaveLength(11);
    const defs = eleven.filter((player) => player.slot === "DEF");
    expect(defs.map((player) => player.position.split("/")[0]).sort()).toEqual([
      "DFC",
      "DFC",
      "LD",
      "LI",
    ]);
    const mids = eleven.filter((player) => player.slot === "MID");
    expect(mids.map((player) => player.position.split("/")[0]).sort()).toEqual([
      "MC",
      "MCD",
      "MCO",
    ]);
    const fwds = eleven.filter((player) => player.slot === "FWD");
    expect(fwds.map((player) => player.position.split("/")[0]).sort()).toEqual([
      "DC",
      "ED",
      "EI",
    ]);
  });

  it("si falta una demarcación, la línea se rellena sin duplicados", () => {
    const records = [
      record("Portero", ["GK"], 88),
      record("Lateral Izquierdo A", ["LI"], 87, 6, 12),
      record("Lateral Izquierdo B", ["LI"], 86, 5, 11),
      record("Central A", ["DFC"], 86),
      record("Central B", ["DFC"], 85),
      record("Pivote", ["MCD"], 86),
      record("Interior", ["MC"], 87),
      record("Mediapunta", ["MCO"], 88),
      record("Extremo Izquierdo", ["EI"], 89),
      record("Delantero", ["DC"], 90),
      record("Extremo Derecho", ["ED"], 88),
    ];
    const eleven = buildSeasonTeamOfSeason(records);
    expect(eleven).toHaveLength(11);
    expect(new Set(eleven.map((player) => player.playerId)).size).toBe(11);
    expect(eleven.filter((player) => player.slot === "DEF")).toHaveLength(4);
  });
});
