import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  CONTINENTAL_LOGOS,
  NATIONAL_CUP_FALLBACK,
  NATIONAL_CUPS,
  getCompetitionLogo,
  getNationalCup,
} from "./competitionLogos";

const ROOT = join(__dirname, "..", "..");

function publicFileExists(logo: string): boolean {
  return existsSync(join(ROOT, "public", logo.replace(/^\//, "")));
}

/** Países con liga doméstica jugable según el catálogo (src/data/teams.ts). */
function countriesWithLeague(): string[] {
  const src = readFileSync(join(ROOT, "src", "data", "teams.ts"), "utf8");
  const block = src.slice(src.indexOf("LEAGUE_TO_COUNTRY"), src.indexOf("LEAGUE_NAME_TO_ID"));
  const countries = new Set<string>();
  for (const match of block.matchAll(/country:\s*"([^"]+)"/g)) countries.add(match[1]);
  // Ligas excluidas del juego (clubes invitados continentales, sin copa propia):
  // ver EXCLUDED_LEAGUES en teams.ts.
  countries.delete("Tailandia");
  countries.delete("EAU");
  return [...countries];
}

describe("competitionLogos", () => {
  it("cada competición continental resuelve a un fichero existente y no vacío", () => {
    const unique = new Map(Object.values(CONTINENTAL_LOGOS).map((i) => [i.logo, i]));
    expect(unique.size).toBe(6);
    for (const info of unique.values()) {
      expect(publicFileExists(info.logo), info.logo).toBe(true);
      expect(statSync(join(ROOT, "public", info.logo.slice(1))).size).toBeGreaterThan(500);
    }
    // SouthAmericanPage carga /logos/competitions/${comp}.svg directamente.
    for (const comp of ["libertadores", "sudamericana", "afc"]) {
      expect(publicFileExists(`/logos/competitions/${comp}.svg`)).toBe(true);
    }
  });

  it("cada país con liga tiene copa nacional con logo existente", () => {
    const countries = countriesWithLeague();
    expect(countries.length).toBeGreaterThanOrEqual(39);
    for (const country of countries) {
      const cup = NATIONAL_CUPS[country];
      expect(cup, `falta copa para ${country}`).toBeDefined();
      expect(publicFileExists(cup.logo), `${country}: ${cup.logo}`).toBe(true);
      expect(statSync(join(ROOT, "public", cup.logo.slice(1))).size).toBeGreaterThan(500);
    }
  });

  it("no hay copas mapeadas sin fichero ni fallback roto", () => {
    for (const [country, cup] of Object.entries(NATIONAL_CUPS)) {
      expect(publicFileExists(cup.logo), `${country}: ${cup.logo}`).toBe(true);
    }
    expect(publicFileExists(NATIONAL_CUP_FALLBACK.logo)).toBe(true);
  });

  it("getCompetitionLogo resuelve ids y nombres", () => {
    expect(getCompetitionLogo("ucl")?.logo).toContain("champions-league");
    expect(getCompetitionLogo("Champions League")?.logo).toContain("champions-league");
    expect(getCompetitionLogo("uel")?.logo).toContain("europa-league");
    expect(getCompetitionLogo("uecl")?.logo).toContain("conference-league");
    expect(getCompetitionLogo("Copa Libertadores")?.logo).toContain("libertadores");
    expect(getCompetitionLogo("sudamericana")?.logo).toContain("sudamericana");
    expect(getCompetitionLogo("afc")?.logo).toContain("afc");
    expect(getCompetitionLogo("cup", "España")?.name).toBe("Copa del Rey");
    expect(getCompetitionLogo("cup", "Brasil")?.name).toBe("Copa do Brasil");
    expect(getCompetitionLogo("cup")?.logo).toBe(NATIONAL_CUP_FALLBACK.logo);
    expect(getNationalCup("País Inexistente").logo).toBe(NATIONAL_CUP_FALLBACK.logo);
    expect(getCompetitionLogo("league")).toBeNull();
  });
});
