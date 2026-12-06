# Rediseño de Cantera

Cantera pasa al mismo sistema visual que Central, Plantilla, Ojeador y Mercado
(`ct-` / `sq-`), con un bloque propio `cn-` al final de `src/styles.css`.
La lógica de promoción, cesión, venta, contratos, liberación, mejoras y
promociones **no se ha tocado**: se han conservado los handlers tal cual.

## Archivos

- `src/routes/cantera.tsx` — solo orquesta (estado, filtros, handlers, diálogos).
- `src/components/academy/`
  - `academyUtils.ts` — filas, avisos, orden, necesidades, estrellas de hornada.
  - `AcademyHeader.tsx` — cabecera con escudo y 6 cifras (+ botón Nueva promoción).
  - `AcademyNotices.tsx` — 7 avisos que filtran la lista.
  - `AcademyToolbar.tsx` — buscador, orden, vista, línea y estado.
  - `AcademyList.tsx` — tarjetas, tabla, cabeceras de línea, tendencia, barra de nivel.
  - `AcademyTabs.tsx` — pestañas arriba, en la misma zona que la lista: Canteranos, Academia, Necesidades, Mentores, Once ideal, Hornada y Cesiones (si hay cedidos).
  - `AcademySidebar.tsx` — las tarjetas que muestran las pestañas.
  - `AcademyDialogs.tsx` — liberar, mejorar y nueva promoción, en estilo sobrio.
- `src/styles.css` — bloque `Cantera · academia` al final.
- `public/cantera/sala.webp` — fondo de toda la cantera (campo de entrenamiento al amanecer).

## Novedades

- Vista Tabla por defecto (recordada en `cantera.view` / `cantera.sort`).
- Avisos: Para subir, Potencial, Convocados, Cesiones, Mercado, Contratos, Minutos.
- Tarjeta: OVR, rango POT, rasgo, tendencia de la media en el curso y barra de
  nivel frente a la media de su línea en el primer equipo.
- Ficha con Anterior / Siguiente siguiendo el orden de pantalla.
- Pestañas superiores integradas con la lista (sin columna lateral): Canteranos, Academia, Necesidades, Mentores, Once ideal, Hornada y Cesiones.
- Once ideal con el mismo campo y fichas que Dirección de equipo, con selector de formación.
- Eliminados Candidatos y Comparador.

