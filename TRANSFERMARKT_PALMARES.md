# Palmarés histórico de clubes — Transfermarkt

## Qué se muestra

La ficha del club contiene nueve contadores acumulados:

1. Copa nacional principal.
2. Champions League (se suma la antigua Copa de Europa).
3. Europa League (se suma la antigua Copa UEFA).
4. Conference League.
5. Liga nacional de primera división.
6. Liga nacional de segunda división.
7. Liga nacional de tercera división.
8. Liga nacional de cuarta división.
9. Copa Libertadores.

No se suman supercopas, copas de liga, Recopa, Copa Sudamericana, Copa Intercontinental ni Mundial de Clubes. El conteo histórico de competiciones continentales antiguas se agrupa bajo su sucesora actual cuando corresponde (Copa de Europa → Champions; Copa UEFA → Europa League).

Un `0` significa que la ficha consultada no registra títulos en esa categoría. Un `null` se representa como `—` y significa que esa categoría no se ha contrastado aún; nunca se presenta como cero.

## Registros incluidos

`src/data/transfermarktHonours.ts` incluye 25 clubes contrastados con sus fichas `erfolge` de Transfermarkt: Liverpool, Manchester City, Manchester United, Chelsea, Real Madrid, FC Barcelona, Atlético de Madrid, AC Milan, Inter, Juventus, Napoli, Roma, Bayern, Borussia Dortmund, Paris Saint-Germain, Ajax, Celtic, Rangers, Galatasaray, Fenerbahçe, Boca Juniors, River Plate, Argentinos Juniors, Estudiantes y Club Brugge.

El catálogo íntegro del juego contiene 613 clubes. En esta entrega, 25 tienen cifras incorporadas manualmente y los otros 588 quedan pendientes hasta ejecutar la importación en un entorno con acceso externo. No se rellenan sus huecos con estimaciones.

El catálogo procesado se guarda en `src/data/transfermarktClubCatalogue.json` (613 nombres únicos: 118 registros estáticos y 495 dinámicos del catálogo versionado).

## Completar el catálogo

El importador consulta la búsqueda de clubes y la ficha de logros del club antes de guardar sus nueve cifras. Compara los nombres antes de asociar el ID y rechaza resultados ambiguos para reducir errores de homónimos. Guarda cada respuesta progresivamente para poder reanudarlo.

```bash
# Importa una pequeña tanda de prueba
npm run import:transfermarkt-honours -- --limit 20

# Procesa todo el catálogo (retoma las entradas ya guardadas)
npm run import:transfermarkt-honours

# O procesa un grupo concreto
npm run import:transfermarkt-honours -- --only "Liverpool,Real Madrid,Boca Juniors"
```

El importador aplica una pausa mínima entre llamadas, valida el nombre y el país cuando el catálogo los proporciona y rechaza coincidencias ambiguas. El listado de países está disponible para 488 de los 613 registros; los demás se cotejan por nombre y quedan en el log si no se puede resolver el club con seguridad.

Los ficheros de salida son:

- `src/data/transfermarktHonours.generated.json`: datos importados que consume la interfaz.
- `src/data/transfermarktHonours.import-log.json`: clubes no resueltos y errores para poder reintentarlos.

El servicio comunitario `transfermarkt-api.fly.dev` documenta un límite de dos peticiones cada tres segundos por IP. Por eso el script espera 1,6 segundos entre peticiones y puede tardar del orden de media hora para los 613 clubes. La API JSON utilizada por el servicio es interna y no documentada por Transfermarkt, puede cambiar o bloquear peticiones. El proyecto de API advierte expresamente que su licencia MIT cubre el código, no los datos, y pide revisar las condiciones de Transfermarkt antes de integrar o redistribuir datos. La importación completa debe ejecutarse con conexión a Internet y revisarse conforme a esas condiciones.

Referencias técnicas:

- https://github.com/felipeall/transfermarkt-api#readme
- https://transfermarkt-api.fly.dev/docs
