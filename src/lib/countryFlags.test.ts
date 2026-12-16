import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { getFlagCode, getFlagUrl, hasFlag, UNKNOWN_FLAG_CODE } from "./countryFlags";

const ROOT = path.resolve(__dirname, "../..");
const FLAGS_DIR = path.join(ROOT, "public/flags");

function flagFileExists(code: string): boolean {
  return existsSync(path.join(FLAGS_DIR, `${code}.svg`));
}

/** Todas las etiquetas Nation distintas de la base de jugadores. */
function playerNations(): Map<string, number> {
  const nations = new Map<string, number>();
  const dataDir = path.join(ROOT, "src/data");
  for (const file of readdirSync(dataDir).filter((f) => /^players\.part\d+\.json$/.test(f))) {
    const players = JSON.parse(readFileSync(path.join(dataDir, file), "utf8")) as Array<{
      Nation?: string;
    }>;
    for (const player of players) {
      const nation = player.Nation ?? "";
      nations.set(nation, (nations.get(nation) ?? 0) + 1);
    }
  }
  return nations;
}

/** Países en español que usa el juego para ligas/equipos (src/data/teams.ts). */
function teamCountries(): Set<string> {
  const source = readFileSync(path.join(ROOT, "src/data/teams.ts"), "utf8");
  return new Set([...source.matchAll(/country: "([^"]+)"/g)].map((m) => m[1]));
}

describe("banderas de país", () => {
  it("hay un set completo de banderas en public/flags", () => {
    const files = readdirSync(FLAGS_DIR).filter((f) => f.endsWith(".svg"));
    expect(files.length).toBeGreaterThanOrEqual(250);
    expect(files).toContain(`${UNKNOWN_FLAG_CODE}.svg`);
    // Nombres consistentes: código ISO en minúsculas, sin espacios ni acentos.
    for (const file of files) expect(file).toMatch(/^[a-z]{2}(-[a-z]{2,3})?\.svg$|^[a-z]+\.svg$/);
  });

  it("toda Nation de la base resuelve a un fichero existente", () => {
    const nations = playerNations();
    expect(nations.size).toBeGreaterThan(150);
    const unresolved: string[] = [];
    for (const [nation, count] of nations) {
      const code = getFlagCode(nation);
      if (!flagFileExists(code)) unresolved.push(`${JSON.stringify(nation)} (${count}) -> ${code}`);
      // Solo la nación vacía puede caer en el recurso xx; el resto, bandera real.
      if (nation.trim() && !hasFlag(nation))
        unresolved.push(`${JSON.stringify(nation)} (${count}) -> xx`);
    }
    expect(unresolved).toEqual([]);
  });

  it("todo país de liga/equipo de teams.ts resuelve a bandera real", () => {
    const unresolved = [...teamCountries()].filter(
      (country) => !hasFlag(country) || !flagFileExists(getFlagCode(country)),
    );
    expect(unresolved).toEqual([]);
  });

  it("resuelve los alias conocidos de la base y del juego", () => {
    const aliases: Record<string, string> = {
      Holanda: "nl",
      "Países Bajos": "nl",
      "Paises Bajos": "nl",
      "República de Corea": "kr",
      "Corea del Sur": "kr",
      "RPD Corea": "kp",
      "EE.UU.": "us",
      "Estados Unidos": "us",
      "Irlanda del N.": "gb-nir",
      "Irlanda del Norte": "gb-nir",
      "República de Irlanda": "ie",
      Irlanda: "ie",
      Inglaterra: "gb-eng",
      Escocia: "gb-sct",
      Gales: "gb-wls",
      "RD Congo": "cd",
      "RD del Congo": "cd",
      Congo: "cg",
      "China Taipéi": "tw",
      Taiwán: "tw",
      "República Checa": "cz",
      Chequia: "cz",
      Comoros: "km",
      Comoras: "km",
      "Guinea-Bissau": "gw",
      "Guinea-Bisáu": "gw",
      Malawi: "mw",
      Malaui: "mw",
      Mali: "ml",
      Malí: "ml",
      "St. Lucia": "lc",
      "Santa Lucía": "lc",
      "Emiratos Árabes": "ae",
      EAU: "ae",
      "Arabia Saudí": "sa",
      MRT: "mr",
      NIC: "ni",
      España: "es",
      espana: "es",
      Spain: "es",
      es: "es",
      ESP: "es",
      "gb-eng": "gb-eng",
      ENG: "gb-eng",
      Kosovo: "xk",
    };
    for (const [name, code] of Object.entries(aliases)) {
      expect(getFlagCode(name), name).toBe(code);
      expect(getFlagUrl(name), name).toBe(`/flags/${code}.svg`);
    }
  });

  it("nunca devuelve null: vacío o desconocido cae en xx.svg", () => {
    for (const name of ["", "   ", null, undefined, "Narnia", "???"]) {
      expect(getFlagCode(name)).toBe(UNKNOWN_FLAG_CODE);
      expect(flagFileExists(getFlagCode(name))).toBe(true);
    }
  });
});
