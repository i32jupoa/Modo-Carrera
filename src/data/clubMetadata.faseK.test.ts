import { describe, expect, it } from "vitest";
import { continentalGuestClubs, deriveTeamShort, getAllTeams, LEAGUES, TEAMS } from "./teams";
import { getClubExtra } from "./clubExtras";
import { EUROPEAN_INITIAL_2026 } from "./europeanInitial2026";

/**
 * Fase K (puntos 7 y 9): metadatos de club e invitados continentales.
 * Antes: ciudad = nombre en 475, siglas de 1 letra en 111, 65 sin estadio,
 * estadios falsos por soft-match (Groupama en Oldham/Ascoli/Lommel) y 82+
 * estrellas estáticas fuera de su club.
 */
describe("metadatos de club (fase K)", () => {
  const teams = getAllTeams({ teamLeagueOverrides: {} });

  it("ningún club tiene sigla de 1 letra", () => {
    expect(teams.filter((t) => (t.short ?? "").length === 1)).toEqual([]);
    expect(deriveTeamShort("Galatasaray", "G")).toBe("GAL");
    expect(deriveTeamShort("Ajax", "A")).toBe("AJA");
    // Las siglas de 2 letras reales se respetan.
    expect(deriveTeamShort("OM", "OM")).toBe("OM");
  });

  it("ciudad = nombre solo cuando el nombre es la ciudad", () => {
    const same = teams.filter((t) => t.city === t.name);
    // 97 clubes tipo Liverpool/Palermo/Riga: el nombre ES la ciudad.
    expect(same.length).toBeLessThanOrEqual(100);
    for (const t of same) expect(t.name).not.toMatch(/\s(FC|CF|City|Town|United|Utd)$/);
    const byName = new Map(teams.map((t) => [t.name, t]));
    expect(byName.get("FK Bodø/Glimt")?.city).toBe("Bodø");
    expect(byName.get("Galatasaray")?.city).toBe("Estambul");
    expect(byName.get("Ajax")?.city).toBe("Ámsterdam");
    expect(byName.get("Kauno Žalgiris")?.city).toBe("Kaunas");
    expect(byName.get("Coventry City")?.city).toBe("Coventry");
  });

  it("todos los clubes tienen estadio y ninguno es de otro club por soft-match", () => {
    for (const t of teams) {
      expect(getClubExtra(t.name)?.stadium, t.name).toBeTruthy();
    }
    expect(getClubExtra("Oldham Athletic")?.stadium).toBe("Boundary Park");
    expect(getClubExtra("Ascoli")?.stadium).toContain("Del Duca");
    expect(getClubExtra("Lommel SK")?.stadium).toBe("Soeverein Stadion");
    expect(getClubExtra("York City")?.stadium).toBe("LNER Community Stadium");
    expect(getClubExtra("Wisła Kraków")?.stadium).toContain("Reymana");
    expect(getClubExtra("Newcastle Utd")?.stadium).toBe("St James' Park");
    // Sin entrada ni alias: vacío antes que estadio falso.
    expect(getClubExtra("Club Inventado XYZ")).toBeNull();
  });

  it("las estrellas estáticas son 3 por club", () => {
    for (const t of TEAMS) expect(t.stars).toHaveLength(3);
  });
});

describe("invitados continentales (fase K)", () => {
  it("35 invitados: 17 por cuota y 18 solo temporada inicial europea", () => {
    const guests = continentalGuestClubs();
    expect(guests).toHaveLength(35);
    expect(guests.filter((g) => g.mode === "quota")).toHaveLength(17);
    expect(guests.filter((g) => g.mode === "initial-only")).toHaveLength(18);
    for (const g of guests) {
      expect(LEAGUES[g.league]).toBeUndefined();
      expect(g.country).not.toBe("—");
    }
  });

  it("los invitados europeos de 2026/27 existen en el catálogo", () => {
    const names = new Set(getAllTeams({ teamLeagueOverrides: {} }).map((t) => t.name));
    for (const list of Object.values(EUROPEAN_INITIAL_2026)) {
      for (const name of list) expect(names.has(name), name).toBe(true);
    }
  });
});
