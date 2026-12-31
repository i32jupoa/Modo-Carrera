import { describe, expect, it } from "vitest";
import playersData from "./playersData";
import { CATALOG_INDEX } from "./catalog";

/**
 * Duplicados de persona (auditoría sistemas/datos).
 *
 * Antes: 28 URL de foto compartidas por 57 jugadores (Preciado en
 * Sparta y Mineiro, Tetê en Panathinaikos y Grêmio…) y 58 grupos
 * nombre+mes-día. Se fusionaron 24 parejas probadas (mismo nombre,
 * nacionalidad y foto, mes-día igual con año desplazado o fecha
 * placeholder, o mismo club) con `scripts/dedupe-players-audit.mjs`;
 * el catálogo pasa de 24.803 a 24.779 jugadores.
 *
 * No se fusionaron los homónimos con foto copiada (Juninho x3, Bruno
 * Henrique x2, Riquelme x2, José Hernández Chile/Ecuador): siguen
 * existiendo, sin la cara de otro. Quedan como sospechosos sin foto
 * compartida Carlos Rojas, Maiken González y José Flores (Kryvbas
 * frente a su liga de origen): documentados, sin tocar sin prueba.
 *
 * Saves antiguos: un ID borrado se ignora al construir plantillas y
 * al resolver el once, así que la carga no se rompe; este test fija
 * además que los 848 clubes conservan plantilla (>= 23).
 */

const MERGED_AWAY = [
  904964, 904966, 905092, 900010, 900092, 900119, 900265, 900304, 900730, 900764, 900772, 901033,
  901070, 901505, 900152, 900266, 900316, 900650, 900909, 901032, 901231, 901752, 901767, 904655,
];
const KEPT = [
  85152, 87785, 241087, 902193, 903659, 904250, 905069, 902004, 904267, 903433, 903817, 902186,
  904750, 905071, 9000147, 9000191, 9000055, 9000356, 9000350, 9000297, 9000386, 9000373, 9000313,
  904287,
];
// Homónimos que deben seguir existiendo (no son la misma persona).
const HOMONYMS = [900807, 902203, 904055, 902147, 902209, 902172, 902191, 902964, 903352];

describe("duplicados de persona en el catálogo", () => {
  const players = playersData as any[];
  const byId = new Map(players.map((p) => [Number(p.ID), p]));

  it("ninguna foto se comparte entre dos jugadores", () => {
    const byUrl = new Map<string, number[]>();
    for (const p of players) {
      const url = String(p.url ?? "").trim();
      if (!url) continue;
      byUrl.set(url, [...(byUrl.get(url) ?? []), Number(p.ID)]);
    }
    const shared = [...byUrl.entries()].filter(([, ids]) => ids.length > 1);
    expect(shared).toEqual([]);
  });

  it("las 24 copias fusionadas ya no están y la conservada sí", () => {
    expect(players.length).toBe(24779);
    for (const id of MERGED_AWAY) expect(byId.has(id), `borrado ${id}`).toBe(false);
    for (const id of KEPT) expect(byId.has(id), `conservado ${id}`).toBe(true);
    // Casos con nombre de la auditoría, una sola vez y en su club.
    expect(byId.get(902004)?.Team).toBe("Atlético Mineiro"); // Ángelo Preciado
    expect(byId.get(902193)?.Team).toBe("Grêmio"); // Tetê
    expect(players.filter((p) => p.Name === "Ángelo Preciado")).toHaveLength(1);
    expect(players.filter((p) => p.Name === "Tetê" && p.Nation === "Brasil" && p.Age > 21)).toHaveLength(1);
  });

  it("los homónimos siguen existiendo, sin la cara de otro", () => {
    for (const id of HOMONYMS) expect(byId.has(id), `homónimo ${id}`).toBe(true);
    // Solo el dueño probable conserva la foto compartida.
    expect(byId.get(904055)?.url).toBeTruthy(); // Juninho de Pumas
    expect(byId.get(902147)?.url).toBeTruthy(); // Bruno Henrique de Flamengo
    for (const id of [900807, 902203, 902209, 902172, 902191, 902964, 903352]) {
      expect(byId.get(id)?.url ?? "").toBe("");
      expect(byId.get(id)?.card ?? "").toBe("");
    }
  });

  it("los 848 clubes conservan plantilla tras la fusión", () => {
    const clubByTeam = CATALOG_INDEX.clubByTeam;
    expect(Object.keys(clubByTeam)).toHaveLength(848);
    for (const [teamId, ids] of Object.entries(clubByTeam)) {
      expect(ids.length, teamId).toBeGreaterThanOrEqual(23);
      for (const id of ids) expect(byId.has(Number(id)), `${teamId}:${id}`).toBe(true);
    }
  });
});
