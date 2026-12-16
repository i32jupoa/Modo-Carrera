# Implementación: selección y ficha de clubes

## Cambios realizados

- La entrada a una nueva carrera ahora presenta dos acciones simples: explorar clubes o usar la elección automática.
- La navegación manual conserva el flujo país → liga → club, con una barra de pasos más discreta.
- El mapa incorpora búsqueda por país, filtros por región más limpios, marcadores simplificados y una lista de países disponible para acceso rápido.
- El catálogo de equipos presenta tarjetas compactas y neutras. Añade búsqueda por club/ciudad, filtros por nivel y ordenación por valoración o nombre.
- La elección automática usa la misma estética neutra, explica el rango de valoración de cada dificultad y reinicia correctamente su estado al cerrar.
- La ficha de club conserva los siete apartados y sus fuentes de datos. Se refuerzan la cabecera, los colores primario/secundario, las métricas, la navegación adaptable y la legibilidad en clubes con colores muy claros.
- Los objetivos y perfiles derivados de la valoración del equipo se identifican como orientativos.
- Al cerrar la ficha, se elimina el color ambiental del club para que el catálogo vuelva a ser neutro.

## Decisión sobre el mapa

Se ha mejorado el mapa existente sin añadir un motor WebGL/3D. La proyección actual mantiene una carga ligera y evita introducir un coste de renderizado o una dependencia adicional. El globo 3D queda como posible evolución independiente, no como requisito para completar la selección.

## Validación

- Se verificó el parseo y la transpilación TSX de los seis archivos modificados.
- No se pudo ejecutar `npm run build` ni `npm run typecheck`: la instalación de dependencias quedó bloqueada porque el entorno no pudo resolver `registry.npmjs.org` (`EAI_AGAIN`). No se ha modificado el lockfile.
