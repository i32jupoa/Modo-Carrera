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
import { teamLogoUrl } from "@/lib/teamLogos";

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

/**
 * Ratio ancho/alto real del escudo que resuelve el manifiesto (fase I-C):
 * viewBox si sigue en SVG, cabecera VP8X si pasó a WebP.
 */
function catalogRatio(teamName: string): number {
  const url = teamLogoUrl(teamName);
  expect(url, teamName).toBeTruthy();
  const path = join(process.cwd(), "public", decodeURIComponent(url!.replace(/^\//, "")));
  if (path.endsWith(".svg")) {
    const svg = readFileSync(path, "utf8");
    const match = /viewBox\s*=\s*"([\d.\-\s]+)"/.exec(svg);
    expect(match, path).toBeTruthy();
    const [, , width, height] = match![1].trim().split(/\s+/).map(Number);
    return width / height;
  }
  const webp = readFileSync(path);
  expect(webp.subarray(12, 16).toString("ascii"), path).toBe("VP8X");
  const width = 1 + webp.readUIntLE(24, 3);
  const height = 1 + webp.readUIntLE(27, 3);
  return width / height;
}

describe("TeamLogo: contención de escudos extremos", () => {
  it("los casos extremos del catálogo son realmente extremos", () => {
    // Alto/estrecho: a 104px de ancho, height:auto daría >200px de alto.
    expect(catalogRatio("Granada CF")).toBeLessThan(0.5);
    expect(catalogRatio("UD Las Palmas")).toBeLessThan(0.65);
    expect(catalogRatio("Oldham Athletic")).toBeLessThan(0.45);
    // Con corona, también alto.
    expect(catalogRatio("AD Ceuta FC")).toBeLessThan(0.7);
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

  it("Lesiones usa la misma caja contenida en escudo y logo de liga", () => {
    // La ruta de lesiones pintaba sus propios <img> solo con atributos
    // width/height: un escudo alto desbordaba igual que en su día el
    // Granada. Ambos logos locales deben fijar la caja size×size.
    const source = readFileSync(join(process.cwd(), "src/routes/injuries.tsx"), "utf8");
    const containedBoxes = source.match(/maxWidth: "100%",\s*\n\s*maxHeight: "100%",/g) ?? [];
    expect(containedBoxes.length).toBeGreaterThanOrEqual(2);
    expect(source).toContain("objectFit: \"contain\"");
  });
});
