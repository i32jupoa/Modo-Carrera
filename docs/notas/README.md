# Notas históricas

En la fase M (limpieza) se movieron aquí las 79 notas `.md`/`.txt` que
vivían sueltas en la raíz del proyecto (informes de cambios, notas de
mercado/canterá, fases 1–6, resultados de tests, etc.). Se conservan tal
cual, sin reformatear (`.prettierignore` excluye esta carpeta).

En la raíz quedan solo `README.md` y `AGENTS.md`, que son los que leen
Lovable y las herramientas. Ningún script ni config referenciaba las notas
movidas (verificado por búsqueda antes de moverlas).

## Lockfile único: npm

Había doble lockfile (`package-lock.json` + `bun.lock`). Se conserva
**`package-lock.json`** y se borró `bun.lock`:

- El README manda `npm install` / `npm run dev` y `.npmrc` existe por un
  fallo de `npm install` (legacy-peer-deps por react-simple-maps).
- `package-lock.json` estaba en sincronía exacta con `package.json`;
  `bun.lock` ya estaba desfasado (no contenía `expo`, que sí estaba en
  `package.json`).
- `bunfig.toml` se conserva de momento: es de la plantilla de Lovable
  (guard de antigüedad de paquetes) y no estorba si Lovable usa bun por
  dentro; si regenera `bun.lock` al sincronizar, volver a borrarlo o
  decidir entonces con ese dato.
