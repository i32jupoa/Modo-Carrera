# Corrección Málaga CF — versión 6

## Corrección aplicada

- Málaga CF vuelve a estar asignado a `laliga` (LALIGA EA SPORTS / Primera División) en `src/data/teams.ts`.
- Se elimina la asignación accidental a `laliga2` que se introdujo al modificar los objetivos.
- Los registros de jugadores se conservan: el dataset ya identifica la plantilla del Málaga en `LALIGA EA SPORTS`.
- La división del club y los objetivos de la directiva quedan separados. El objetivo se calcula según la posición relativa del equipo entre los clubes de su competición.

## Objetivo del Málaga

Con la valoración de equipo que contiene el catálogo, Málaga ocupa la posición 20 de 20 equipos de Primera en el cálculo de referencia. Por ello, su objetivo principal se mantiene en **asegurar la permanencia en LALIGA EA SPORTS**, sin moverlo a Segunda.

## Pruebas y validación

- Actualizado `scripts/market-club-level-regression.mjs` para exigir que Málaga esté en Primera y que su plantilla conserve la liga del dataset.
- Añadida `src/lib/teamObjectives.test.ts`, que comprueba simultáneamente la división de Primera y el objetivo de permanencia.
- `node scripts/market-club-level-regression.mjs`: correcto.
- Comprobación de integridad del ZIP: incluida en el empaquetado.
- No se ejecutó el build completo ni Vitest: esta copia del proyecto no contiene `node_modules`.
