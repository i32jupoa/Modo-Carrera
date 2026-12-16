/**
 * Contención de escudos (2026-12-16): el Granada CF (ratio 0,45) desbordaba
 * la tarjeta de próximo partido porque el preflight de Tailwind pone
 * `img { height: auto }` y TeamLogo solo fijaba atributos width/height +
 * minWidth/minHeight. La caja debe ser siempre size×size con object-contain
 * y topes max-width/max-height, para cualquier relación de aspecto.
 */
import { afterEach, describe, expect, it } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TeamLogo } from "@/components/TeamLogo";

(globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
let container: HTMLDivElement | null = null;

afterEach(() => {
  if (root) act(() => root!.unmount());
  container?.remove();
  root = null;
  container = null;
});

function renderLogo(teamName: string, leagueName: string, size: number): HTMLImageElement {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  act(() => {
    root!.render(createElement(TeamLogo, { teamName, leagueName, size }));
  });
  const img = container.querySelector("img");
  expect(img, `escudo de ${teamName}`).toBeTruthy();
  return img as HTMLImageElement;
}

/** Ratio ancho/alto real del fichero del catálogo (viewBox del SVG). */
function catalogRatio(relativePath: string): number {
  const svg = readFileSync(join(process.cwd(), "public/logos", relativePath), "utf8");
  const match = /viewBox\s*=\s*"([\d.\-\s]+)"/.exec(svg);
  expect(match, relativePath).toBeTruthy();
  const [, , width, height] = match![1].trim().split(/\s+/).map(Number);
  return width / height;
}

describe("TeamLogo: contención de escudos extremos", () => {
  it("los casos extremos del catálogo son realmente extremos", () => {
    // Alto/estrecho: a 104px de ancho, height:auto daría >200px de alto.
    expect(catalogRatio("LALIGA HYPERMOTION/Granada CF.svg")).toBeLessThan(0.5);
    expect(catalogRatio("LALIGA HYPERMOTION/UD Las Palmas.svg")).toBeLessThan(0.3);
    expect(catalogRatio("EFL League Two/Oldham Athletic.svg")).toBeLessThan(0.45);
    // Con corona, también alto.
    expect(catalogRatio("LALIGA HYPERMOTION/AD Ceuta FC.svg")).toBeLessThan(0.7);
  });

  it.each([
    ["Granada CF", "LALIGA HYPERMOTION", 104],
    ["AD Ceuta FC", "LALIGA HYPERMOTION", 104],
    ["UD Las Palmas", "LALIGA HYPERMOTION", 60],
    ["Oldham Athletic", "EFL League Two", 76],
    ["Kazincbarcika", "Magyar Liga", 60],
  ])("%s (%s) cabe en su caja sin deformarse", (teamName, leagueName, size) => {
    const img = renderLogo(teamName, leagueName, size);
    expect(img.className).toContain("team-logo");
    expect(img.className).toContain("object-contain");
    expect(img.style.width).toBe(`${size}px`);
    expect(img.style.height).toBe(`${size}px`);
    expect(img.style.maxWidth).toBe("100%");
    expect(img.style.maxHeight).toBe("100%");
    expect(img.style.objectFit).toBe("contain");
    // Sin mínimos que fuercen desbordamiento en contenedores pequeños.
    expect(img.style.minWidth).toBe("");
    expect(img.style.minHeight).toBe("");
  });
});
