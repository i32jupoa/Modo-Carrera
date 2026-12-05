# Rediseño de la pestaña Ojeador (v2)

La pestaña ya no se parece al Mercado: todo gira en torno al trabajo del ojeador. Primero le
das un encargo con el perfil que buscas, él te presenta candidatos y tú pides informes. Desde
el Ojeador no se negocia con nadie: para fichar a un jugador del primer equipo, ve al Mercado.

## Cómo funciona
1. **Mi ojeador**: ficha del ojeador contratado y catálogo para cambiarlo (igual que en v1).
2. **Nueva búsqueda**: un formulario de encargo. No aparece ningún jugador hasta que lo envías.
   - Plantillas rápidas: Joven promesa, Agentes libres, Extremo veloz, Goleador, Cerebro y
     Central dominante.
   - 1 Demarcación (posiciones sobre un campo), 2 Perfil (edad, media, pie bueno, estilo de
     juego), 3 Procedencia (liga, nacionalidad, solo agentes libres, nombre opcional) y
     4 Atributos mínimos (ritmo, tiro, pase, regate, defensa y físico).
   - Barra fija con el resumen del encargo y el botón «Enviar al ojeador», que está desactivado
     si no hay ningún criterio o no tienes ojeador. El borrador se guarda.
3. **Resultados**: otra pestaña con los candidatos del encargo enviado: fecha, número de
   jugadores que encajan, criterios usados, «Modificar encargo», orden y paginación. Cada
   tarjeta tiene una sola acción: «Encargar informe». Después muestra «En ojeo · N días» con
   su progreso, o «Ver informe» cuando ya está listo.
4. **Informes**, un tablero de ojeo:
   - Trabajo de campo: un anillo de progreso por encargo, la fase en la que está el ojeador
     (vídeos, partidos, en directo, entorno, redacción) y la fecha de entrega.
   - Archivo de informes: expedientes con el veredicto, el potencial estimado, el puesto que
     ocuparía en tu plantilla y la fecha. Filtros: Todos, Sin abrir, Recomendados, En
     observación y Descartables.

## El informe (dossier)
- Cabecera de expediente (número OJ-AAAA-NNNN y fecha), foto, media, posiciones, edad,
  nacionalidad, club, pie, pierna mala, filigranas y situación (transferible, quiere salir).
- Sello del veredicto: «Fichaje recomendado», «Seguir observando» o «No mejora tu plantilla»,
  con el motivo. Se calcula comparándolo con tu plantilla.
- Radar de seis atributos con la franja de error del ojeador: cuanto mejor es el ojeador, más
  estrecha es la franja.
- Nota del ojeador escrita a partir del perfil del jugador.
- Potencial estimado, fortalezas, aspectos a mejorar y estilos de juego.
- Encaje en tu plantilla: el puesto que ocuparía en su posición frente a tus jugadores.
- Valoración económica: valor, precio que pide su club, salario actual y salario que pediría,
  todo en horquillas según lo que haya detectado el ojeador.
- Atributos detallados (29). Los que el ojeador no ha llegado a ver salen como «Sin
  observar»; cuantas más estrellas tiene, más ve.
- Estadísticas de la temporada y un botón para eliminar el informe.

## Cantera
- El informe de cantera usa tarjetas de promesa en vez de tabla. Cada tarjeta muestra:
  - una barra de potencial con la media actual, la franja estimada y el margen de mejora;
  - su categoría: Joya en bruto, Gran proyección o Proyecto a largo plazo;
  - sus atributos más destacados;
  - el carácter, si el ojeador tiene 3 estrellas o más;
  - el club de formación y el coste.
- Arriba hay una nota del ojeador sobre el viaje y unas cifras: promesas, joyas, el techo más
  alto y la edad media. El informe lleva número de expediente CA-AAAA-NNNN.
- El botón ahora se llama «Incorporar a la academia» y abre el contrato de cantera de siempre.

## Lo que se mantiene de v1
- Cabecera del departamento, selector de secciones agrupado (Primer equipo · Cantera), foto de
  fondo de la sala y avisos en el menú lateral.
- Se mantienen las correcciones de v1:
  - la ventana del informe se puede cerrar siempre;
  - el cupo de encargos se cuenta bien;
  - la foto de cada ojeador es estable;
  - cada ojeador de cantera tiene su propia búsqueda;
  - quitar o eliminar algo pide confirmación.

## Fotos
- Fondo de la sala: coloca la imagen en public/ojeadores/sala.webp (hay un aviso en
  public/ojeadores/PON_AQUI_LA_FOTO.txt). Mientras no la pongas se ve el fondo de estadio de
  siempre.
- Fotos de ojeadores: cada ojeador tiene su carpeta en public/ojeadores/<nombre>/. El juego
  prueba avatar.png y luego avatar.svg; si no hay ninguna, usa un retrato genérico estable.
  Mientras no pongas las fotos, la consola del navegador mostrará avisos 404 de esas rutas: no
  afectan al juego.

## Archivos
- **Nuevos en v2**, en src/components/scouting/:
  - dossier.ts: lógica del informe;
  - scoutBrief.ts: encargo y búsqueda;
  - ScoutDossier.tsx: el informe;
  - ScoutBriefForm.tsx: Nueva búsqueda;
  - ScoutResults.tsx: Resultados.
- **Reescritos en v2**:
  - src/components/scouting/ScoutAssignments.tsx: el tablero de informes;
  - src/routes/scouting.tsx: ya no tiene enlaces al Mercado ni botón Negociar.
- **Modificados en v2**:
  - src/components/scouting/YouthScouting.tsx;
  - src/components/scouting/ScoutingNav.tsx;
  - src/components/scouting/ScoutProfile.tsx;
  - src/components/scouting/scoutingUtils.ts;
  - src/styles.css: clases sc-* nuevas al final.
- **Eliminados**:
  - src/components/scouting/ScoutSearch.tsx, que ha quedado sustituido por la búsqueda y los
    resultados;
  - src/components/market/YouthScoutingPanel.tsx, eliminado ya en v1.

  Si copias los archivos sobre tu proyecto en vez de usar el zip completo, borra esos dos
  archivos a mano.
- **De v1**:
  - scoutingUtils.ts, ScoutIdentity.tsx, ScoutingHeader.tsx, ScoutingNav.tsx, ScoutCatalog.tsx,
    ScoutProfile.tsx, YouthScouting.tsx;
  - src/lib/transfers/scoutPhotos.ts;
  - cambios en src/lib/transfers/Scouting.ts, src/lib/transfers/YouthScouting.ts y
    src/components/AppSidebar.tsx.

Las partidas guardadas siguen funcionando: los informes y encargos existentes se ven con el
nuevo diseño. El borrador del encargo y la última búsqueda enviada se guardan por partida
(claves fcsim:scouting-brief:v2 y fcsim:scouting-search:v2).
