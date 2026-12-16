// Uso: node scripts/generate-calendar-background.mjs public/calendar/vestuario.svg
// Genera public/calendar/vestuario.svg: vestuario en perspectiva central.
// Proyección: X ∈ [-1, 1] (pared izq → der), h ∈ [0, 1] (suelo → techo),
// d ≥ 1 (profundidad; 1 = borde de la imagen, DB = pared del fondo).
import fs from "node:fs";
import path from "node:path";

const W = 2000;
const H = 1600;
const VX = 1000;
const VY = 620;
const DB = 2.15;
const P = (X, h, d) => [VX + (1000 * X) / d, VY + (980 - 1600 * h) / d];
const pt = ([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`;
const poly = (pts, attrs = "") => `<polygon points="${pts.map(pt).join(" ")}" ${attrs}/>`;
const out = [];
const push = (s) => out.push(s);

// Mapa afín de un cuadrado unidad (u: a lo largo, v: hacia abajo) sobre un plano.
const affine = (o, u, v) =>
  `matrix(${(u[0] - o[0]).toFixed(3)} ${(u[1] - o[1]).toFixed(3)} ${(v[0] - o[0]).toFixed(3)} ${(v[1] - o[1]).toFixed(3)} ${o[0].toFixed(1)} ${o[1].toFixed(1)})`;

push(
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" preserveAspectRatio="xMidYMid slice">`,
);
push(`<defs>
  <linearGradient id="wallL" x1="0" x2="1"><stop offset="0" stop-color="#151a21"/><stop offset="1" stop-color="#262d37"/></linearGradient>
  <linearGradient id="wallR" x1="1" x2="0"><stop offset="0" stop-color="#151a21"/><stop offset="1" stop-color="#262d37"/></linearGradient>
  <linearGradient id="wallB" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#232a33"/><stop offset="1" stop-color="#2c343e"/></linearGradient>
  <linearGradient id="ceil" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0b0e12"/><stop offset="1" stop-color="#1b2028"/></linearGradient>
  <linearGradient id="floor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#262b33"/><stop offset="1" stop-color="#11141a"/></linearGradient>
  <linearGradient id="wood" x1="0" x2="1"><stop offset="0" stop-color="#4a3221"/><stop offset=".5" stop-color="#6b4a30"/><stop offset="1" stop-color="#4a3221"/></linearGradient>
  <linearGradient id="woodDark" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#0d0a08"/><stop offset=".55" stop-color="#20170f"/><stop offset="1" stop-color="#16100b"/></linearGradient>
  <linearGradient id="bench" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8a6240"/><stop offset="1" stop-color="#5a3e27"/></linearGradient>
  <linearGradient id="shirt" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f4f5f7"/><stop offset="1" stop-color="#c3c8cf"/></linearGradient>
  <linearGradient id="alu" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#eef1f4"/><stop offset=".5" stop-color="#9aa3ad"/><stop offset="1" stop-color="#cfd5db"/></linearGradient>
  <radialGradient id="lamp" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#fff6e2" stop-opacity=".9"/><stop offset="1" stop-color="#fff6e2" stop-opacity="0"/></radialGradient>
  <radialGradient id="pool" cx=".5" cy=".35" r=".6"><stop offset="0" stop-color="#ffe9c4" stop-opacity=".22"/><stop offset="1" stop-color="#ffe9c4" stop-opacity="0"/></radialGradient>
  <radialGradient id="vig" cx=".5" cy=".45" r=".75"><stop offset=".55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".75"/></radialGradient>
  <pattern id="grain" width="14" height="220" patternUnits="userSpaceOnUse"><rect width="14" height="220" fill="none"/><path d="M3 0c2 60-2 120 1 220M9 0c-2 70 3 140 0 220" stroke="#000" stroke-opacity=".12" fill="none" stroke-width="1.4"/></pattern>
  <pattern id="tiles" width="80" height="80" patternUnits="userSpaceOnUse"><path d="M0 0h80v80" fill="none" stroke="#000" stroke-opacity=".25" stroke-width="2"/></pattern>
  <marker id="arw" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 10 5 0 10Z" fill="#14181f"/></marker>
  <marker id="arwR" viewBox="0 0 10 10" refX="7" refY="5" markerWidth="5" markerHeight="5" orient="auto"><path d="M0 0 10 5 0 10Z" fill="#c62828"/></marker>
</defs>`);

// --- Superficies principales ---
const c = (X, h) => P(X, h, DB);
push(poly([P(-1, 1, 1), P(1, 1, 1), c(1, 1), c(-1, 1)], 'fill="url(#ceil)"'));
push(poly([P(-1, 0, 1), P(1, 0, 1), c(1, 0), c(-1, 0)], 'fill="url(#floor)"'));
push(poly([P(-1, 1, 1), c(-1, 1), c(-1, 0), P(-1, 0, 1)], 'fill="url(#wallL)"'));
push(poly([P(1, 1, 1), c(1, 1), c(1, 0), P(1, 0, 1)], 'fill="url(#wallR)"'));
push(poly([c(-1, 1), c(1, 1), c(1, 0), c(-1, 0)], 'fill="url(#wallB)"'));

// Juntas del suelo de caucho (líneas hacia el punto de fuga y transversales)
for (let i = -10; i <= 10; i++) {
  const X = i / 10;
  push(
    `<line x1="${P(X, 0, 1)[0]}" y1="${P(X, 0, 1)[1]}" x2="${c(X, 0)[0]}" y2="${c(X, 0)[1]}" stroke="#000" stroke-opacity=".22" stroke-width="2"/>`,
  );
}
for (let d = 1.08; d < DB; d *= 1.1) {
  const a = P(-1, 0, d);
  const b = P(1, 0, d);
  push(
    `<line x1="${a[0]}" y1="${a[1]}" x2="${b[0]}" y2="${b[1]}" stroke="#000" stroke-opacity=".2" stroke-width="2"/>`,
  );
}
// Círculo central en el suelo (como el escudo del vestuario)
{
  const ctr = P(0, 0, 1.45);
  const rx = (1000 * 0.38) / 1.45;
  const ry = rx * 0.32;
  push(
    `<ellipse cx="${ctr[0]}" cy="${ctr[1]}" rx="${rx}" ry="${ry}" fill="none" stroke="#e9edf2" stroke-opacity=".18" stroke-width="10"/>`,
  );
  push(
    `<ellipse cx="${ctr[0]}" cy="${ctr[1]}" rx="${rx * 0.72}" ry="${ry * 0.72}" fill="none" stroke="#e9edf2" stroke-opacity=".1" stroke-width="5"/>`,
  );
}

// Rodapié y franja horizontal pintada en las tres paredes
const band = (h0, h1, fill, op) => {
  push(
    poly([P(-1, h1, 1), c(-1, h1), c(-1, h0), P(-1, h0, 1)], `fill="${fill}" fill-opacity="${op}"`),
  );
  push(poly([P(1, h1, 1), c(1, h1), c(1, h0), P(1, h0, 1)], `fill="${fill}" fill-opacity="${op}"`));
  push(poly([c(-1, h1), c(1, h1), c(1, h0), c(-1, h0)], `fill="${fill}" fill-opacity="${op}"`));
};
band(0.8, 0.83, "#d7dde4", 0.18);
band(0.845, 0.855, "#d7dde4", 0.12);
band(0, 0.03, "#0a0c10", 0.7);

// --- Luces del techo ---
for (const [x0, x1] of [
  [-0.55, -0.25],
  [0.25, 0.55],
]) {
  for (let d = 1.15; d < 2.0; d += 0.3) {
    const q = [P(x0, 1, d), P(x1, 1, d), P(x1, 1, d + 0.12), P(x0, 1, d + 0.12)];
    push(poly(q, 'fill="#fff4dc" fill-opacity=".9"'));
    const m = P((x0 + x1) / 2, 1, d + 0.06);
    push(
      `<ellipse cx="${m[0]}" cy="${m[1] + 10}" rx="${260 / d}" ry="${70 / d}" fill="url(#lamp)" opacity=".55"/>`,
    );
  }
}

// --- Taquillas ---
const shirtPath =
  "M.34 .2 .14 .3 .04 .52l.16 .08 .06-.12v.58h.48V.48l.06 .12 .16-.08-.1-.22-.2-.1c-.03 .07-.09 .11-.16 .11S.37 .27 .34 .2Z";
let num = 1;
const numbers = [1, 4, 5, 6, 8, 10, 11, 7, 9, 14, 3, 2, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24];

function lockerOnSideWall(side, d0, d1) {
  // side = -1 (izquierda) o 1 (derecha). Taquilla abierta de suelo a h=0.7.
  const X = side;
  const top = 0.7;
  const tl = P(X, top, d0);
  const tr = P(X, top, d1);
  const bl = P(X, 0.03, d0);
  const br = P(X, 0.03, d1);
  push(poly([tl, tr, br, bl], 'fill="url(#wood)"'));
  push(poly([tl, tr, br, bl], 'fill="url(#grain)"'));
  // Hueco interior
  const k = 0.1;
  const di0 = d0 + (d1 - d0) * k;
  const di1 = d1 - (d1 - d0) * k;
  const itl = P(X, top - 0.04, di0);
  const itr = P(X, top - 0.04, di1);
  const ibl = P(X, 0.06, di0);
  const ibr = P(X, 0.06, di1);
  push(poly([itl, itr, ibr, ibl], 'fill="url(#woodDark)"'));
  // Placa con número
  const n = numbers[(num++ - 1) % numbers.length];
  const pm = P(X, top - 0.015, (d0 + d1) / 2);
  const s = 1 / ((d0 + d1) / 2);
  push(
    `<g transform="${affine(P(X, top - 0.0, d0 + (d1 - d0) * 0.3), P(X, top - 0.0, d0 + (d1 - d0) * 0.7), P(X, top - 0.035, d0 + (d1 - d0) * 0.3))}"><rect x="0" y="0" width="1" height="1" fill="#d9dee4"/></g>`,
  );
  push(
    `<text x="${pm[0]}" y="${pm[1] + 9 * s}" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="${30 * s}" text-anchor="middle" fill="#1e2530">${n}</text>`,
  );
  // Balda
  push(
    poly(
      [
        P(X, top - 0.12, di0),
        P(X, top - 0.12, di1),
        P(X * 0.93, top - 0.12, di1),
        P(X * 0.93, top - 0.12, di0),
      ],
      'fill="#5c3f28"',
    ),
  );
  // Camiseta colgada (aproximación afín sobre la pared, separada un poco)
  const sx = X * 0.985;
  const o = P(sx, top - 0.14, di0 + (di1 - di0) * 0.08);
  const u = P(sx, top - 0.14, di1 - (di1 - di0) * 0.08);
  const v = P(sx, top - 0.4, di0 + (di1 - di0) * 0.08);
  push(
    `<g transform="${affine(o, u, v)}"><path d="M.5 .02v.12M.3 .2 .5 .13l.2 .07" stroke="#9aa2ad" stroke-width=".02" fill="none"/><path d="${shirtPath}" fill="url(#shirt)" stroke="#8a929c" stroke-width=".008"/><path d="M.34 .2c.03 .07 .09 .11 .16 .11s.13-.04 .16-.11" stroke="#1d2a44" stroke-width=".03" fill="none"/><text x=".5" y=".7" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size=".24" text-anchor="middle" fill="#1d2a44">${n}</text></g>`,
  );
  // Asiento corrido delante
  const sh = 0.27;
  push(
    poly(
      [P(X, sh, d0), P(X, sh, d1), P(X * 0.86, sh, d1), P(X * 0.86, sh, d0)],
      'fill="url(#bench)"',
    ),
  );
  push(
    poly(
      [P(X * 0.86, sh, d0), P(X * 0.86, sh, d1), P(X * 0.86, 0.03, d1), P(X * 0.86, 0.03, d0)],
      'fill="#2a1d13"',
    ),
  );
  push(
    poly(
      [
        P(X * 0.86, sh, d0),
        P(X * 0.86, sh, d1),
        P(X * 0.86, sh - 0.025, d1),
        P(X * 0.86, sh - 0.025, d0),
      ],
      'fill="#6b4a30"',
    ),
  );
}

// Izquierda y derecha: de cerca (d=1) hacia el fondo. En la pared derecha,
// el tramo central queda libre para la pizarra táctica.
const edges = [1.0, 1.1, 1.22, 1.36, 1.52, 1.7, 1.9, DB];
const BOARD_D0 = 1.22;
const BOARD_D1 = 1.7;
for (let i = edges.length - 2; i >= 0; i--) {
  lockerOnSideWall(-1, edges[i], edges[i + 1]);
  if (edges[i] >= BOARD_D0 && edges[i + 1] <= BOARD_D1) continue;
  lockerOnSideWall(1, edges[i], edges[i + 1]);
}

// Taquillas en la pared del fondo
function lockerOnBack(x0, x1) {
  const tl = c(x0, 0.7);
  const br = c(x1, 0.03);
  const w = br[0] - tl[0];
  const h = br[1] - tl[1];
  push(`<rect x="${tl[0]}" y="${tl[1]}" width="${w}" height="${h}" fill="url(#wood)"/>`);
  push(`<rect x="${tl[0]}" y="${tl[1]}" width="${w}" height="${h}" fill="url(#grain)"/>`);
  push(
    `<rect x="${tl[0] + w * 0.1}" y="${tl[1] + h * 0.06}" width="${w * 0.8}" height="${h * 0.9}" fill="url(#woodDark)"/>`,
  );
  const n = numbers[(num++ - 1) % numbers.length];
  push(
    `<g transform="translate(${tl[0] + w * 0.1} ${tl[1] + h * 0.17}) scale(${w * 0.8} ${h * 0.55})"><path d="M.5 .02v.12M.3 .2 .5 .13l.2 .07" stroke="#9aa2ad" stroke-width=".02" fill="none"/><path d="${shirtPath}" fill="url(#shirt)" stroke="#8a929c" stroke-width=".008"/><path d="M.34 .2c.03 .07 .09 .11 .16 .11s.13-.04 .16-.11" stroke="#1d2a44" stroke-width=".03" fill="none"/><text x=".5" y=".7" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size=".24" text-anchor="middle" fill="#1d2a44">${n}</text></g>`,
  );
  push(
    `<rect x="${tl[0] + w * 0.3}" y="${tl[1] + 3}" width="${w * 0.4}" height="${h * 0.045}" fill="#d9dee4"/>`,
  );
  push(
    `<text x="${tl[0] + w / 2}" y="${tl[1] + 3 + h * 0.038}" font-family="Arial Black, Arial, sans-serif" font-weight="900" font-size="${h * 0.035}" text-anchor="middle" fill="#1e2530">${n}</text>`,
  );
  const bt = c(x0, 0.27);
  push(
    `<rect x="${tl[0] - 2}" y="${bt[1]}" width="${w + 4}" height="${br[1] - bt[1]}" fill="#2a1d13"/>`,
  );
  push(
    `<rect x="${tl[0] - 2}" y="${bt[1]}" width="${w + 4}" height="${h * 0.045}" fill="url(#bench)"/>`,
  );
}
for (let i = 0; i < 11; i++) lockerOnBack(-1 + (i * 2) / 11, -1 + ((i + 1) * 2) / 11);

// --- Pizarra táctica en la pared derecha, en perspectiva ---
// El contenido (600 × 380) se proyecta en franjas verticales, cada una con su
// propio mapa afín: así la pizarra fuga correctamente hacia el fondo.
push(`<defs><g id="board">
  ${Array.from({ length: 10 }, (_, i) => `<rect x="${i * 60}" y="0" width="60" height="380" fill="${i % 2 ? "#3f7d4a" : "#376f42"}"/>`).join("")}
  <g fill="none" stroke="#fff" stroke-opacity=".85" stroke-width="2.5"><rect x="10" y="10" width="580" height="360"/><line x1="300" y1="10" x2="300" y2="370"/><circle cx="300" cy="190" r="48"/><rect x="10" y="95" width="90" height="190"/><rect x="10" y="145" width="32" height="90"/><path d="M100 160a40 40 0 0 1 0 60"/><rect x="500" y="95" width="90" height="190"/><rect x="558" y="145" width="32" height="90"/><path d="M500 160a40 40 0 0 0 0 60"/></g>
  <g fill="none" stroke="#14181f" stroke-width="3.6" stroke-linecap="round"><path d="M230 120c40-40 90-50 140-40" marker-end="url(#arw)"/><path d="M345 295c50 10 100-5 140-40" marker-end="url(#arw)"/><path d="M215 190c45 5 95 0 150-5" stroke-dasharray="8 7" marker-end="url(#arw)"/><path d="M130 300c60 40 160 50 240 30" stroke-dasharray="8 7" marker-end="url(#arw)"/></g>
  <g fill="none" stroke="#c62828" stroke-width="3.6" stroke-linecap="round"><path d="M400 150c-20-30-40-35-60-38" marker-end="url(#arwR)"/><path d="M455 240c-15 25-40 40-80 42" marker-end="url(#arwR)"/><ellipse cx="430" cy="190" rx="52" ry="78" stroke-dasharray="5 6"/></g>
  <text x="372" y="44" transform="rotate(-4 372 44)" font-family="Arial Black, Arial, sans-serif" font-style="italic" font-size="24" fill="#14181f">PRESIÓN ALTA</text>
  <text x="120" y="362" transform="rotate(-3 120 362)" font-family="Arial, sans-serif" font-style="italic" font-weight="700" font-size="17" fill="#fff" fill-opacity=".9">salida por banda</text>
  ${[
    [450, 140],
    [455, 240],
    [505, 90],
    [510, 190],
    [505, 290],
    [400, 150],
    [405, 230],
  ]
    .map(
      ([x, y]) =>
        `<circle cx="${x}" cy="${y}" r="11" fill="#c62828" stroke="#fff" stroke-width="2.5"/>`,
    )
    .join("")}
  ${[
    [40, 190],
    [130, 80],
    [120, 160],
    [120, 220],
    [130, 300],
    [230, 120],
    [215, 190],
    [230, 260],
    [345, 85],
    [370, 190],
    [345, 295],
  ]
    .map(
      ([x, y], i) =>
        `<circle cx="${x}" cy="${y}" r="12" fill="#f2f4f7" stroke="#1d2a44" stroke-width="2.5"/><text x="${x}" y="${y + 4}" text-anchor="middle" font-family="Arial, sans-serif" font-weight="700" font-size="12" fill="#1d2a44">${i + 1}</text>`,
    )
    .join("")}
  <circle cx="372" cy="210" r="6" fill="#fff" stroke="#111" stroke-width="2"/>
</g></defs>`);
{
  const X = 1;
  const hT = 0.8;
  const hB = 0.4;
  const d0 = BOARD_D0 + 0.03;
  const d1 = BOARD_D1 - 0.03;
  // Mirando la pared derecha, su lado izquierdo es el más profundo.
  const dAt = (u) => d1 - (d1 - d0) * u;
  // Marco de aluminio (exacto) y sombra
  const fr = 0.022;
  push(
    poly(
      [
        P(X, hT + fr, dAt(0) - 0.012),
        P(X, hT + fr, dAt(1) + 0.012),
        P(X, hB - fr, dAt(1) + 0.012),
        P(X, hB - fr, dAt(0) - 0.012),
      ],
      'fill="#000" fill-opacity=".35" transform="translate(-14 18)"',
    ),
  );
  push(
    poly(
      [
        P(X, hT + fr, dAt(0) - 0.012),
        P(X, hT + fr, dAt(1) + 0.012),
        P(X, hB - fr, dAt(1) + 0.012),
        P(X, hB - fr, dAt(0) - 0.012),
      ],
      'fill="url(#alu)" stroke="#000" stroke-opacity=".45" stroke-width="2"',
    ),
  );
  const N = 16;
  for (let i = 0; i < N; i++) {
    const u0 = i / N;
    const u1 = (i + 1) / N;
    const A = P(X, hT, dAt(u0));
    const B = P(X, hT, dAt(u1));
    const C = P(X, hB, dAt(u0));
    const a = (B[0] - A[0]) / (600 * (u1 - u0));
    const b = (B[1] - A[1]) / (600 * (u1 - u0));
    const cc = (C[0] - A[0]) / 380;
    const dd = (C[1] - A[1]) / 380;
    const e = A[0] - a * 600 * u0;
    const f = A[1] - b * 600 * u0;
    push(
      `<clipPath id="bs${i}"><rect x="${(600 * u0 - 0.6).toFixed(2)}" y="0" width="${(600 * (u1 - u0) + 1.2).toFixed(2)}" height="380"/></clipPath>`,
    );
    push(
      `<g transform="matrix(${a.toFixed(5)} ${b.toFixed(5)} ${cc.toFixed(5)} ${dd.toFixed(5)} ${e.toFixed(2)} ${f.toFixed(2)})"><use href="#board" clip-path="url(#bs${i})"/></g>`,
    );
  }
  // Bandeja con rotuladores
  const tY = hB - fr;
  push(
    poly(
      [
        P(X, tY, dAt(0.06)),
        P(X, tY, dAt(0.94)),
        P(X * 0.975, tY, dAt(0.94)),
        P(X * 0.975, tY, dAt(0.06)),
      ],
      'fill="#c3c9cf" stroke="#6f7781" stroke-width="1.5"',
    ),
  );
  for (const [k, col] of [
    [0.14, "#14181f"],
    [0.26, "#c62828"],
    [0.38, "#1d4ed8"],
  ]) {
    push(
      poly(
        [
          P(X * 0.99, tY + 0.006, dAt(k)),
          P(X * 0.99, tY + 0.006, dAt(k + 0.08)),
          P(X * 0.985, tY, dAt(k + 0.08)),
          P(X * 0.985, tY, dAt(k)),
        ],
        'fill="#f3f4f6"',
      ),
    );
    push(
      poly(
        [
          P(X * 0.99, tY + 0.006, dAt(k + 0.06)),
          P(X * 0.99, tY + 0.006, dAt(k + 0.08)),
          P(X * 0.985, tY, dAt(k + 0.08)),
          P(X * 0.985, tY, dAt(k + 0.06)),
        ],
        `fill="${col}"`,
      ),
    );
  }
  push(
    poly(
      [
        P(X * 0.99, tY + 0.01, dAt(0.74)),
        P(X * 0.99, tY + 0.01, dAt(0.86)),
        P(X * 0.985, tY, dAt(0.86)),
        P(X * 0.985, tY, dAt(0.74)),
      ],
      'fill="#2b3038"',
    ),
  );
  // Banco corrido bajo la pizarra
  const sh = 0.27;
  push(
    poly(
      [
        P(X, sh, BOARD_D0),
        P(X, sh, BOARD_D1),
        P(X * 0.86, sh, BOARD_D1),
        P(X * 0.86, sh, BOARD_D0),
      ],
      'fill="url(#bench)"',
    ),
  );
  push(
    poly(
      [
        P(X * 0.86, sh, BOARD_D0),
        P(X * 0.86, sh, BOARD_D1),
        P(X * 0.86, 0.03, BOARD_D1),
        P(X * 0.86, 0.03, BOARD_D0),
      ],
      'fill="#2a1d13"',
    ),
  );
  push(
    poly(
      [
        P(X * 0.86, sh, BOARD_D0),
        P(X * 0.86, sh, BOARD_D1),
        P(X * 0.86, sh - 0.025, BOARD_D1),
        P(X * 0.86, sh - 0.025, BOARD_D0),
      ],
      'fill="#6b4a30"',
    ),
  );
}

// --- Iluminación general y viñeta ---
push(`<ellipse cx="${VX}" cy="${VY + 120}" rx="900" ry="620" fill="url(#pool)"/>`);
push(`<rect width="${W}" height="${H}" fill="url(#vig)"/>`);
push(`</svg>`);

const dest = process.argv[2];
fs.mkdirSync(path.dirname(dest), { recursive: true });
fs.writeFileSync(dest, out.join("\n"));
console.log("written", dest, (out.join("\n").length / 1024).toFixed(1) + " KB");
