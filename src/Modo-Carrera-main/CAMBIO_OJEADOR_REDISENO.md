# Rediseño de la pestaña Ojeador

## Novedades
- Misma pieza visual que Central, Plantilla y Mercado: cabecera del club con las cifras del
  departamento (presupuesto, encargos, informes por revisar, cantera, academia y días hasta
  el próximo catálogo), selector de secciones agrupado en Primer equipo · Cantera y foto de
  fondo de la sala.
- Cinco secciones: Mi ojeador, Buscar jugadores, Encargos, Ojeadores de cantera e
  Informes de cantera. La sección y la vista (tabla o tarjetas) se recuerdan.
- Mi ojeador: ficha del ojeador contratado (foto, estrellas, encargos a la vez, plazo, datos
  que detecta, precisión, fecha de llegada, coste y carga de trabajo). El catálogo muestra lo
  que ofrece cada candidato y en qué mejora o empeora frente al que ya tienes, y hay una tabla
  plegable con lo que ofrece cada nivel.
- Buscar jugadores: la misma tabla, filtros y tarjetas que el Mercado, con búsqueda sin
  tildes, filtros por línea, posiciones, edad, media, liga, nacionalidad y agentes libres,
  atajos (Agentes libres, Sub-21, Mi liga, Media 80+), orden y paginación. Los filtros se
  guardan.
- Encargos: separa los informes en curso (con barra de progreso y fecha de entrega) de los
  entregados; los informes sin abrir llevan la etiqueta «Nuevo» y cuentan en «Por revisar».
  Cada encargo dice qué ojeador lo hizo, aunque ya no esté en el club.
- Cantera: cada ojeador de cantera tiene su propia búsqueda (país y hasta 3 posiciones).
  El informe se abre en una ventana con una tabla ordenable de promesas (potencial, media,
  edad o coste) y el botón para negociar su contrato de cantera.
- Avisos en el menú lateral también cuando termina un informe de cantera.

## Errores corregidos
- La ventana del informe del ojeador a veces no se podía cerrar.
- El cupo de encargos contaba también los del ojeador anterior y los ya terminados.
- La foto de un ojeador cambiaba según su posición en el catálogo; ahora depende solo del
  nombre.
- Varios ojeadores de cantera compartían una única búsqueda.
- Quitar un encargo o eliminar un informe de cantera ahora pide confirmación.

## Fotos
- Fondo de la sala: coloca la imagen en public/ojeadores/sala.webp (hay un aviso en
  public/ojeadores/PON_AQUI_LA_FOTO.txt). Mientras no la pongas se ve el fondo de estadio de
  siempre.
- Fotos de ojeadores: cada ojeador tiene su carpeta en public/ojeadores/<nombre>/ (se han
  añadido las 18 de los ojeadores de cantera). El juego prueba avatar.png y luego avatar.svg;
  si no hay ninguna, usa un retrato genérico estable. Mientras no pongas las fotos, la consola
  del navegador mostrará avisos 404 de esas rutas: no afectan al juego.

## Archivos
Nuevos: src/components/scouting/ (scoutingUtils.ts, ScoutIdentity.tsx, ScoutingHeader.tsx,
ScoutingNav.tsx, ScoutCatalog.tsx, ScoutProfile.tsx, ScoutSearch.tsx, ScoutAssignments.tsx,
YouthScouting.tsx), src/lib/transfers/scoutPhotos.ts, public/ojeadores/PON_AQUI_LA_FOTO.txt
y las carpetas de los ojeadores de cantera en public/ojeadores/.
Modificados: src/routes/scouting.tsx (reescrito), src/lib/transfers/Scouting.ts,
src/lib/transfers/YouthScouting.ts, src/components/AppSidebar.tsx y src/styles.css
(sección «Ojeadores», clases sc-*).
Eliminado: src/components/market/YouthScoutingPanel.tsx (sustituido por
src/components/scouting/YouthScouting.tsx). Si copias los archivos sobre tu proyecto en vez
de usar el zip completo, borra ese archivo a mano.

Las partidas guardadas siguen funcionando: los datos antiguos se adaptan solos.
