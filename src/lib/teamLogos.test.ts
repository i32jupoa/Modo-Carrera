/**
 * Fase I-C: manifiesto de escudos sin 404, dedupe exacto y resolución
 * directa (antes TeamLogo probaba ~150 URL por escudo).
 */
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { getAllTeams, LEAGUES } from "@/data/teams";
import { getLeagueLogoUrl } from "@/components/LeagueLogo";
import { TEAM_LOGO_MANIFEST, normalizeTeamLogoName, teamLogoUrl } from "@/lib/teamLogos";

const ROOT = join(__dirname, "..", "..");

function publicPath(url: string): string {
  return join(ROOT, "public", decodeURIComponent(url.replace(/^\//, "")));
}

function walk(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? walk(path) : [path];
  });
}

describe("teamLogos: manifiesto de escudos (fase I-C)", () => {
  it("todo equipo del catálogo resuelve a un fichero existente (sin 404)", () => {
    const teams = getAllTeams({ teamLeagueOverrides: {} });
    expect(teams.length).toBeGreaterThanOrEqual(800);
    const missing: string[] = [];
    for (const team of teams) {
      const url = teamLogoUrl(team.name);
      if (!url || !existsSync(publicPath(url)) || statSync(publicPath(url)).size === 0) {
        missing.push(`${team.name} -> ${url ?? "sin entrada"}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("ninguna entrada del manifiesto (alias incluidos) apunta a un 404", () => {
    const entries = Object.entries(TEAM_LOGO_MANIFEST);
    expect(entries.length).toBeGreaterThanOrEqual(900);
    const missing = entries.filter(([, url]) => !existsSync(publicPath(url)));
    expect(missing).toEqual([]);
    // Las URL van codificadas por segmento: nada de barras crudas del
    // nombre del club (el caso FK Bodø/Glimt) ni espacios sin codificar.
    for (const [, url] of entries) {
      expect(url.startsWith("/logos/")).toBe(true);
      expect(url).not.toContain(" ");
      expect(decodeURIComponent(url)).not.toContain("//");
    }
  });

  it("FK Bodø/Glimt tiene escudo (la barra ya no rompe la URL)", () => {
    const url = teamLogoUrl("FK Bodø/Glimt");
    expect(url).toBeTruthy();
    expect(existsSync(publicPath(url!))).toBe(true);
  });

  it("los alias históricos resuelven al escudo canónico", () => {
    expect(teamLogoUrl("ESTAC Troyes")).toBe(teamLogoUrl("ES Troyes AC"));
    expect(teamLogoUrl("Shrewsbury")).toBe(teamLogoUrl("Shrewsbury Town"));
    // Club pool con escudo en disco y club pool sin escudo (iniciales).
    expect(teamLogoUrl("Godoy Cruz")).toBeTruthy();
    expect(teamLogoUrl("Forest Green Rovers")).toBeNull();
    expect(teamLogoUrl("Equipo Que No Existe")).toBeNull();
    expect(teamLogoUrl("")).toBeNull();
  });

  it("no quedan duplicados exactos en public/logos", () => {
    const files = walk(join(ROOT, "public", "logos"));
    // Agrupar por tamaño primero: solo se hashean candidatos a duplicado.
    const bySize = new Map<number, string[]>();
    for (const file of files) {
      const size = statSync(file).size;
      bySize.set(size, [...(bySize.get(size) ?? []), file]);
    }
    const byHash = new Map<string, string[]>();
    for (const group of bySize.values()) {
      if (group.length < 2) continue;
      for (const file of group) {
        const hash = createHash("sha256").update(readFileSync(file)).digest("hex");
        byHash.set(hash, [...(byHash.get(hash) ?? []), file]);
      }
    }
    const dupes = [...byHash.values()].filter((group) => group.length > 1);
    expect(dupes).toEqual([]);
  });

  it("cada liga del catálogo tiene logo de liga existente", () => {
    for (const league of Object.values(LEAGUES)) {
      const url = getLeagueLogoUrl(league.name);
      expect(existsSync(publicPath(url)), `${league.name} -> ${url}`).toBe(true);
    }
  });

  it("la normalización coincide con la del manifiesto generado", () => {
    expect(normalizeTeamLogoName("FK Bodø/Glimt")).toBe("fkbodglimt");
    expect(normalizeTeamLogoName("Atlético de Madrid")).toBe("atleticodemadrid");
    expect(TEAM_LOGO_MANIFEST[normalizeTeamLogoName("Real Madrid")]).toBe(
      teamLogoUrl("Real Madrid"),
    );
  });
});
