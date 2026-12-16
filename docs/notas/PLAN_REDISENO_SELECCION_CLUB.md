# Rediseño integral de selección y presentación de clubes

## 1. Objetivo del rediseño

Convertir la elección del club en una experiencia clara, rápida y atractiva, inspirada en los selectores de clubes de los grandes juegos de fútbol. La pantalla inicial debe mostrar solo lo necesario para orientarse; la información extensa aparece cuando el usuario decide detenerse en un equipo.

La experiencia se organiza en tres principios:

1. **Explorar sin ruido:** país, competición y club se recorren de forma horizontal, sin una cuadrícula interminable ni paneles compitiendo por la atención.
2. **Entender el proyecto antes de comprometerse:** al abrir un club se presenta una ficha completa, con sus datos deportivos, económicos e históricos.
3. **Una única salida para ambos caminos:** la elección manual y la automática terminan en la misma ficha del club y usan la misma acción para comenzar la carrera.

## 2. Flujo manual implementado

### País

- Carrusel horizontal de países, ordenado alfabéticamente.
- Bandera, nombre y número de competiciones disponibles en cada opción.
- Flechas laterales y desplazamiento horizontal táctil.
- El último país y la liga seleccionada se recuerdan localmente cuando el navegador lo permite.

### Liga

- Al elegir país, se muestra una segunda fila con las competiciones de ese país.
- Cada opción presenta el escudo/logotipo de la competición, su nombre y el número de clubes.
- La selección queda marcada sin añadir información secundaria innecesaria.

### Club

- Carrusel horizontal con un club protagonista en el centro.
- Escudos anterior y siguiente a ambos lados, atenuados y ligeramente desenfocados para dar contexto sin quitar protagonismo al club activo.
- Flechas, teclado (izquierda/derecha) y gesto de deslizamiento en pantallas táctiles.
- Contador de posición dentro de la liga.
- La tarjeta central presenta escudo, nombre, ciudad, liga, valoración global, ataque/medio/defensa y nivel de reto.
- La acción principal abre el informe completo del club; no obliga a iniciar la carrera de inmediato.

### Globo geográfico

- Globo ortográfico que gira para llevar la ubicación del club al centro.
- Zoom suave al cambiar de club y marcador luminoso con halo y haz de luz.
- La iluminación toma el color principal del club.
- Hay coordenadas específicas para clubes y ciudades habituales, incluyendo Chelsea/Londres, Boca Juniors y River Plate/Buenos Aires, entre otros.
- Cuando el catálogo no permite reconocer una ciudad, se muestra el centro aproximado del país. No se presenta ese fallback como una localización exacta.

## 3. Flujo automático implementado

- Se conserva el acceso visible «Elegir por mí», separado del proceso manual.
- El usuario elige un nivel de reto: fácil, medio, difícil, desafío definitivo o leyenda.
- El sistema propone tres candidatos y permite generar otras opciones sin volver al inicio.
- Las tarjetas muestran escudo, ciudad, liga, valoración global y estadísticas de ataque/medio/defensa.
- Cada tarjeta usa los colores del club.
- Elegir un candidato sincroniza también país, liga y club activos del selector que queda debajo del informe, para que al volver se mantenga el foco en el equipo elegido.
- Elegir un candidato abre exactamente el mismo informe previo que el proceso manual.

## 4. Informe del club implementado

La ficha se ha convertido en una superficie editorial con cabecera, escudo, identidad cromática, valoración y métricas económicas de arranque. La información se distribuye en pestañas para evitar saturar la primera vista.

### Resumen deportivo

- Valoración global y atributos de ataque, medio y defensa.
- Nivel competitivo de la liga.
- Número de jugadores y media de valoración de plantilla.
- Media de edad cuando la base de jugadores incluye ese dato.
- Punto fuerte y área de mayor margen de mejora según los atributos del equipo.
- Profundidad por líneas: porteros, defensas, centrocampistas y delanteros; se muestra cantidad y media de valoración disponible.
- Principales jugadores de la plantilla.

### Economía

- Presupuesto inicial real que recibe el club al crear la partida.
- Bolsa salarial inicial.
- Masa salarial de la plantilla.
- Valor estimado de la plantilla.
- Potencia financiera y reputación del perfil del club.

### Otras áreas

Se conservan y se visten con el mismo sistema visual las secciones de plantilla, estadio, objetivos, finanzas, rivales y palmarés. Las cifras históricas siguen sujetas a lo que esté registrado en los datos del juego; no se generan títulos ni hechos como si fueran históricos.

## 5. Sistema visual

- El color principal y secundario del club alimentan bordes, fondos, brillos, medidores, botones y acentos de la ficha.
- La identidad del equipo se mantiene al pasar de la tarjeta al informe.
- Se usa una jerarquía clara: escudo y nombre primero; métricas clave después; detalle profundo dentro de pestañas.
- Fondos oscuros, superficies discretas, divisores suaves y estados activos legibles.
- Adaptación móvil: controles táctiles, carruseles compactos y ficha reorganizada en una sola columna.
- Se respeta `prefers-reduced-motion` para reducir animaciones a quien lo tenga activado.

## 6. Ideas adicionales para una segunda iteración

Estas mejoras son recomendaciones de producto y requieren trabajo adicional de interfaz, modelo de datos o persistencia; no se deben confundir con lo que ya está incorporado en este cambio.

### Descubrimiento más inteligente

- Buscador global de clubes por nombre, ciudad o liga, con autocompletado y acceso directo al resultado.
- Favoritos y lista de seguimiento para guardar varios proyectos antes de decidir.
- Historial de clubes visitados y botón «Volver a mi último club».
- Comparador de dos o tres clubes con diferencias de valoración, edad, presupuesto, masa salarial, reputación, plantilla y nivel de liga.
- Filtros opcionales que aparezcan solo al abrir «Afinar búsqueda»: presupuesto, media, división, edad media, potencial joven, dificultad, país y estilo de proyecto.
- Modo sorpresa configurable: sorteo mundial, solo un país, solo una división, clubes históricos, reconstrucciones o presupuestos muy bajos.

### Mejor evaluación del reto

- Sustituir en una futura iteración la dificultad basada principalmente en OVR por un índice compuesto: fuerza de plantilla, economía, división, reputación, profundidad por posición, edad y objetivos.
- Explicar por qué un club se considera fácil o difícil con dos o tres razones concretas.
- Etiquetas editoriales como «reconstrucción», «cantera», «presión por títulos», «ascenso», «estabilidad financiera» o «regreso a Europa», siempre respaldadas por datos disponibles.
- Selector de reto personalizado para que el usuario priorice dificultad deportiva, financiera o de desarrollo.

### Informe deportivo ampliado

- Once ideal y banquillo recomendado, con distribución visual sobre un campo.
- Cobertura por posición y alertas de profundidad (por ejemplo, una sola alternativa natural para lateral derecho).
- Edad, potencial, contratos, internacionalidades, valor de mercado y salario por jugador, si esos campos están completos.
- Distribución de edad, nacionalidades, pie dominante y perfiles de jugador.
- Comparación entre media de titulares, media de plantilla y media de la competición.
- Gráficos de equilibrio por líneas y evolución histórica de valoración, solo cuando exista una serie temporal fiable.

### Identidad y contexto del club

- Datos de fundación, estadio, capacidad, ciudad y rivalidades en una tarjeta editorial.
- Mapa de la ciudad con ubicación del estadio, separado del globo mundial.
- Fotografía ambiental del estadio o de la ciudad cuando exista una fuente local y consistente.
- Palmarés por competición y épocas, distinguiendo títulos confirmados de datos no disponibles.
- Perfil de afición/derbis y objetivos históricos cuando haya datos para sostenerlos.

### Globo y geografía

- Completar una tabla de coordenadas revisada para todos los clubes del catálogo.
- Añadir zoom escalonado (continente → país → ciudad) y etiqueta del estadio cuando haya coordenadas de estadio verificadas.
- Mostrar un pequeño mapa de región/ciudad después de confirmar el club.
- Permitir activar/desactivar la capa geográfica para dispositivos de bajo rendimiento.

### Calidad de vida y accesibilidad

- Navegación completa por teclado, foco visible y etiquetas accesibles en todos los carruseles.
- Atajos para saltar país/liga/club y opción de lista compacta para lectores de pantalla.
- Carga diferida de escudos e imágenes fuera de pantalla.
- Estados vacíos y errores explícitos para clubes sin escudo, estadio, plantilla o historial disponible.
- Caché de estadísticas calculadas para evitar recomputar datos al moverse entre clubes.
- Un modo «rápido» que permita iniciar con un toque desde el informe, sin tener que recorrer todas las pestañas.

## 7. Criterios de aceptación

- Cambiar de país limpia la selección de liga anterior y evita mostrar clubes de otra competición.
- Cambiar de liga reinicia el índice del carrusel de clubes.
- Los botones laterales, teclado y gesto táctil recorren la misma lista sin saltos fuera de sus límites.
- Los clubes de la izquierda y derecha son realmente el anterior y el siguiente de la liga activa.
- El globo enfoca la ubicación del club activo; si no hay geografía de ciudad, indica que el punto es aproximado.
- Elegir manualmente o mediante el sorteo abre la misma ficha y conserva la misma acción de inicio.
- Las métricas de inicio corresponden al presupuesto y la plantilla usados por la partida.
- Los componentes principales heredan el color del club y mantienen contraste legible.
- En móvil no hay desbordamiento horizontal de la ficha ni pérdida de acceso a las pestañas.

## 8. Archivos principales modificados

- `src/components/home/MainMenuWizard.tsx`: nuevo flujo continuo país → liga → club.
- `src/components/home/ClubSelectionGlobe.tsx`: globo geográfico animado.
- `src/lib/teamGeography.ts`: coordenadas de países, ciudades y clubes.
- `src/components/home/ClubPreviewModal.tsx`: informe visual y análisis resumido de plantilla.
- `src/components/home/RandomPickModal.tsx`: presentación renovada de selección automática.
- `src/components/home/club-selection.css`: diseño responsive y paleta dinámica.

## 9. Verificación

Se han comprobado la sintaxis de los componentes TypeScript/TSX modificados. No se pudo ejecutar el build completo porque la instalación de dependencias quedó incompleta al no estar disponible el servidor DNS del registro de paquetes durante la sesión. Por tanto, este cambio necesita una ejecución final de `npm ci`, `npm run typecheck` y `npm run build` en un entorno con acceso al registro de npm antes de publicarse.
