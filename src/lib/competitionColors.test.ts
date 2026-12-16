/**
 * Colores distintivos por competición (pedido de Álvaro el 2026-12-16 tras
 * ver el panel SORTEOS: Copa y Libertadores marrones e idénticas, Europa y
 * Supercopa naranjas, Conference y Concacaf verdes parecidos).
 *
 * No se fijan los valores exactos: se comprueba que la paleta siga siendo
 * distinguible de un vistazo en los tres sitios donde se pinta:
 *  - papel claro del calendario (--dc-*: sellos de sorteo, leyenda, chips
 *    de partido),
 *  - fondo oscuro (--comp-*: central, detalle del día, ambiente),
 * y que ambas variantes sean el mismo color (mismo hue) con contraste
 * suficiente para el texto/icono que va encima.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(join(process.cwd(), "src/styles.css"), "utf8");

const COMPS = [
  "league",
  "cup",
  "playoff",
  "ucl",
  "uel",
  "uecl",
  "libertadores",
  "sudamericana",
  "afc",
  "supercup",
  "concacaf",
  "intercontinental",
] as const;
type Comp = (typeof COMPS)[number];

interface Oklch {
  l: number;
  c: number;
  h: number;
}

function token(name: string): Oklch {
  const match = css.match(
    new RegExp(`--${name}:\\s*oklch\\(([\\d.]+)\\s+([\\d.]+)\\s+([\\d.]+)\\)`),
  );
  if (!match) throw new Error(`Token --${name} no encontrado como oklch en styles.css`);
  return { l: Number(match[1]), c: Number(match[2]), h: Number(match[3]) };
}

const bright = Object.fromEntries(COMPS.map((comp) => [comp, token(`comp-${comp}`)])) as Record<
  Comp,
  Oklch
>;
const paper = Object.fromEntries(COMPS.map((comp) => [comp, token(`dc-${comp}`)])) as Record<
  Comp,
  Oklch
>;
const ink = token("dc-ink");
const background = token("background");
const WHITE: Oklch = { l: 1, c: 0, h: 0 };

/** Distancia perceptual en OKLab (ΔE aproximado). */
function delta(a: Oklch, b: Oklch): number {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  const dx = a.c * Math.cos(rad(a.h)) - b.c * Math.cos(rad(b.h));
  const dy = a.c * Math.sin(rad(a.h)) - b.c * Math.sin(rad(b.h));
  return Math.hypot(a.l - b.l, dx, dy);
}

/** Luminancia relativa sRGB (para contraste WCAG) desde OKLCH. */
function luminance({ l, c, h }: Oklch): number {
  const rad = (h * Math.PI) / 180;
  const a = c * Math.cos(rad);
  const b = c * Math.sin(rad);
  const l_ = l + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = l - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = l - 0.0894841775 * a - 1.291485548 * b;
  const [L, M, S] = [l_ ** 3, m_ ** 3, s_ ** 3];
  const clamp = (v: number) => Math.min(1, Math.max(0, v));
  const r = clamp(4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S);
  const g = clamp(-1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S);
  const bl = clamp(-0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S);
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
}

function contrast(a: Oklch, b: Oklch): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function pairs(palette: Record<Comp, Oklch>): { a: Comp; b: Comp; d: number }[] {
  const out: { a: Comp; b: Comp; d: number }[] = [];
  for (let i = 0; i < COMPS.length; i++) {
    for (let j = i + 1; j < COMPS.length; j++) {
      out.push({ a: COMPS[i], b: COMPS[j], d: delta(palette[COMPS[i]], palette[COMPS[j]]) });
    }
  }
  return out.sort((x, y) => x.d - y.d);
}

/** Texto/icono que va sobre el chip de papel, según el bloque [data-comp]. */
function paperForeground(comp: Comp): Oklch {
  const block = css.match(new RegExp(`(?:^|\\n)\\[data-comp="${comp}"\\] \\{([^}]*)\\}`));
  if (!block) throw new Error(`Falta el bloque [data-comp="${comp}"]`);
  // Coherencia: papel, brillante y texto salen de los tokens de la competición.
  expect(block[1]).toContain(`--comp-c: var(--dc-${comp})`);
  expect(block[1]).toContain(`--comp-c-bright: var(--comp-${comp})`);
  if (block[1].includes("--comp-c-fg: var(--dc-ink)")) return ink;
  if (block[1].includes("--comp-c-fg: #fff")) return WHITE;
  throw new Error(`[data-comp="${comp}"] no declara --comp-c-fg legible`);
}

describe("colores de competición · distancia perceptual", () => {
  it("en el papel del calendario ninguna pareja se confunde", () => {
    const [closest] = pairs(paper);
    // Antes del arreglo la pareja más cercana estaba a 0,022 (Liga/Supercopa)
    // y Copa/Libertadores a 0,041: el mismo marrón.
    expect(closest.d, `${closest.a} ↔ ${closest.b}`).toBeGreaterThanOrEqual(0.12);
  });

  it("sobre fondo oscuro ninguna pareja se confunde", () => {
    const [closest] = pairs(bright);
    expect(closest.d, `${closest.a} ↔ ${closest.b}`).toBeGreaterThanOrEqual(0.095);
  });

  it("las parejas que Álvaro señaló están bien separadas en papel y oscuro", () => {
    const critical: [Comp, Comp][] = [
      ["cup", "libertadores"],
      ["uel", "supercup"],
      ["uecl", "concacaf"],
      ["league", "afc"],
      ["league", "supercup"],
      ["sudamericana", "uecl"],
      ["sudamericana", "concacaf"],
      ["ucl", "intercontinental"],
      ["playoff", "intercontinental"],
      ["playoff", "supercup"],
    ];
    for (const [a, b] of critical) {
      expect(delta(paper[a], paper[b]), `papel ${a} ↔ ${b}`).toBeGreaterThanOrEqual(0.12);
      expect(delta(bright[a], bright[b]), `oscuro ${a} ↔ ${b}`).toBeGreaterThanOrEqual(0.095);
    }
  });

  it("papel y oscuro son el mismo color (mismo hue, solo cambia la luz)", () => {
    for (const comp of COMPS) {
      const diff = Math.abs(paper[comp].h - bright[comp].h) % 360;
      expect(Math.min(diff, 360 - diff), comp).toBeLessThanOrEqual(12);
    }
  });
});

describe("colores de competición · contraste", () => {
  it("el texto/icono sobre cada chip de papel se lee (≥ 4,15:1)", () => {
    for (const comp of COMPS) {
      expect(contrast(paperForeground(comp), paper[comp]), comp).toBeGreaterThanOrEqual(4.15);
    }
  });

  it("cada color brillante se lee sobre el fondo oscuro y lleva icono tinta", () => {
    for (const comp of COMPS) {
      expect(contrast(bright[comp], background), `${comp} sobre fondo`).toBeGreaterThanOrEqual(4.5);
      // El sello del detalle oscuro es sólido brillante con icono tinta.
      expect(contrast(ink, bright[comp]), `tinta sobre ${comp}`).toBeGreaterThanOrEqual(4.15);
    }
  });
});

describe("colores de competición · dónde se pintan", () => {
  it("sello de sorteo y chip de partido son sólidos con su texto de contraste", () => {
    const stamp = css.match(/\.dc-stamp \{([^}]*)\}/)?.[1] ?? "";
    expect(stamp).toContain("background: var(--comp-c");
    expect(stamp).toContain("color: var(--comp-c-fg");
    expect(stamp).not.toContain("10%, transparent");

    const match = css.match(/\.dc-match \{([^}]*)\}/)?.[1] ?? "";
    expect(match).toContain("background: var(--comp-c)");
    expect(match).toContain("color: var(--comp-c-fg");
  });

  it("el detalle oscuro usa la variante brillante, no la de papel apagada", () => {
    const detailStamp = css.match(/\.dc-detail \.dc-stamp \{([^}]*)\}/)?.[1] ?? "";
    expect(detailStamp).toContain("var(--comp-c-bright");
    const detailLabel = css.match(/\.dc-detail__comp \{([^}]*)\}/)?.[1] ?? "";
    expect(detailLabel).toContain("var(--comp-c-bright");
  });

  it("el acento de ambiente continental es el mismo token --comp-*", () => {
    for (const comp of ["ucl", "uel", "uecl", "libertadores", "sudamericana", "afc"]) {
      expect(css).toContain(`html[data-comp="${comp}"] {\n  --comp-accent: var(--comp-${comp});`);
    }
  });
});
