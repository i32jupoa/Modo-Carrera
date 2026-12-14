# Importador Transfermarkt v8 — continuación de la ejecución local

## Resultado de la ejecución compartida

El registro recibido indica:
- Catálogo: 613 clubes.
- Importados acumulados: 399.
- Sin coincidencia exacta: 201.
- Errores de respuesta: 12.

El archivo de consola no contiene las cifras de los 399 palmarés: esas cifras están en `src/data/transfermarktHonours.generated.json` del ordenador donde se ejecutó el importador.

## Cambios del importador v8

- 196 claves de búsqueda normalizadas para cubrir los nombres pendientes: abreviaturas, nombres alternativos, tildes y transliteraciones.
- 8 identificadores de club confirmados manualmente en fichas de logros de Transfermarkt para casos difíciles o ambiguos: FC Andorra, Gimnasia, SC Austria, Juventud, FK Csíkszereda, FC Corvinul 1921 Hunedoara, Ś. Wrocław y Düsseldorf.
- Se admiten varias formas de respuesta del endpoint de búsqueda.
- Una lista explícitamente vacía de logros se interpreta como cero títulos, no como error. Si faltan los campos de logros, el error ahora identifica los campos recibidos.
- Se contemplan campos `count`, `total`, `times`, `number`, `details` y `seasons` para obtener el número de títulos.
- Se evita asociar un filial/reserva (II, III, B, U21, U23, U19) con el primer equipo.
- La validación nominal es más estricta; el país ya no puede compensar una coincidencia de nombre débil.
- Se añaden excepciones de país para FC Andorra, FC Vaduz y los clubes canadienses de MLS.
- Los títulos de divisiones se clasifican con más precisión: Liga 3 rumana y Regionalliga austríaca (3.ª), Segunda Federación española y Regionalliga alemana (4.ª), entre otros casos.
- Se excluyen copas de liga y supercopas de la categoría de copa nacional.
- Los registros importados se retiran de las listas antiguas de pendientes/errores para evitar recuentos solapados.
- Nuevo modo `--retry-problems`, que vuelve a consultar solo los nombres incluidos en `unresolved` y `failed`.

## Cómo continuar sin perder lo descargado

En el proyecto local donde ya se ejecutó la importación:

1. Sustituye `scripts/import-transfermarkt-honours.mjs` por este archivo v8.
2. Conserva sin sobrescribir estos dos ficheros locales:
   - `src/data/transfermarktHonours.generated.json`
   - `src/data/transfermarktHonours.import-log.json`
3. Ejecuta:

```bash
npm run import:transfermarkt-honours -- --retry-problems
```

El script omitirá los 399 que ya estén en el JSON y reintentará los 201 pendientes más los 12 errores. Los casos sin coincidencia segura seguirán pendientes, en vez de importar el club equivocado.

## Validación local

Ejecutados correctamente:

```bash
node --check scripts/import-transfermarkt-honours.mjs
node scripts/import-transfermarkt-honours.mjs --self-test
```

El build completo de Vite no se ejecutó: no están instaladas las dependencias (`node_modules`).

## Límites

El paquete v8 entregado no incluye los 399 registros de tu ordenador, porque el texto pegado solo contiene el resumen de consola, no el JSON con los contadores. No sobrescribas tu JSON generado con el del ZIP. Para integrar los 399 palmarés en una nueva versión de la app, hay que copiar/subir el `transfermarktHonours.generated.json` real y el `transfermarktHonours.import-log.json` actualizado.
