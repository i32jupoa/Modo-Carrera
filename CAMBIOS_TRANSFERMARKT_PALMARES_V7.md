# Cambios — Palmarés Transfermarkt (v7)

## Implementado

- Nueva pestaña de palmarés histórico en la ficha previa del club, con nueve contadores: copa nacional, Champions League, Europa League, Conference League, campeonatos nacionales de 1.ª a 4.ª y Copa Libertadores.
- Se agrupan la antigua Copa de Europa con Champions League y la antigua Copa UEFA con Europa League. Se excluyen supercopas, copas de liga, Recopa, Copa Sudamericana, Intercontinental y Mundial de Clubes.
- Un `0` representa una categoría contrastada sin títulos; `—` representa un dato pendiente de verificar.
- Se incluyen 25 registros iniciales contrastados, con enlace individual a Transfermarkt.
- Catálogo de importación con los 613 clubes de la base del juego.
- Importador incremental y reanudable (`scripts/import-transfermarkt-honours.mjs`) con comprobación de coincidencias, validación de país cuando existe, control de frecuencia, reintentos y log de pendientes/errores.
- Comando npm: `npm run import:transfermarkt-honours`.

## Cobertura real de esta entrega

- Clubes del catálogo: 613.
- Registros incorporados manualmente: 25.
- Registros pendientes de importar: 588.
- La importación masiva NO se ha ejecutado en este entorno porque no hay acceso de red desde el proceso local a la API externa. El fichero `transfermarktHonours.generated.json` queda vacío hasta que se ejecute el importador con conexión. No se presentan los 588 restantes como datos recopilados.

## Comprobaciones

- `node --check scripts/import-transfermarkt-honours.mjs`: correcto.
- `node scripts/import-transfermarkt-honours.mjs --self-test`: correcto.
- Búsquedas de registros y alias comprobadas: Liverpool, Barcelona, Lombardia/Inter, Milano/AC Milan, Fenerbahçe, Ajax, Boca, River y Bayern.
- Sintaxis TS/TSX revisada con TypeScript transpile.
- El build completo de Vite/typecheck global queda pendiente: no están instaladas las dependencias del proyecto (`node_modules` ausente).

## Fuentes y límites

Los contadores semilla enlazan a las fichas de logros de Transfermarkt. El importador usa `transfermarkt-api`, un wrapper comunitario no oficial. Su README advierte de un límite de 2 peticiones cada 3 segundos, de que la API JSON subyacente es interna/no documentada y puede cambiar, y de que la licencia del wrapper no concede derechos sobre los datos. Revisar las condiciones de Transfermarkt antes de publicar o redistribuir los datos.
