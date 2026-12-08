MEJORA DEL CHAT DE JUGADORES
============================

Qué cambia
----------
- Clasificación más amplia de mensajes: saludos, estado personal, cumplidos,
  elogios, ánimo, confianza, minutos, críticas, insultos, cesiones/traspasos,
  contrato, lesiones, entrenamientos, táctica, agradecimientos, disculpas,
  despedidas, preguntas y conversación general.
- Normalización de tildes, puntuación, abreviaturas frecuentes y letras
  alargadas para reconocer escritura informal.
- Respuestas de seguimiento con contexto: el jugador puede aclarar lo que
  quiso decir en función del mensaje anterior y de su propia respuesta previa.
- Los mensajes legibles que no encajan en una categoría reciben una respuesta
  conversacional, en vez de activar siempre un aviso de incomprensión.
- Solo cadenas que parecen ruido de teclado se responden como texto ilegible.
- Se amplían las pruebas de regresión para la conversación de Dayot Upamecano.

Archivos modificados
-------------------
- src/lib/mailbox.ts
- src/lib/__tests__/mailbox.test.ts

Limitación importante
---------------------
El proyecto no tenía integrado un modelo de lenguaje ni un servicio de IA para
el chat. Esta mejora utiliza reconocimiento de patrones, contexto y respuestas
con variación; por eso aumenta mucho la cobertura de mensajes cotidianos, pero
no puede comprender literalmente cualquier frase, idioma, ironía o referencia
como lo haría un modelo conversacional conectado a una API.

Validación
----------
Se comprobó la transpilación TypeScript, el tipado aislado del módulo del buzón
con las dependencias externas sustituidas por tipos de prueba y una batería de
casos de ejecución que incluye los cinco mensajes de ejemplo. La suite completa
de Vitest y el build de la aplicación no se pudieron ejecutar porque el ZIP no
incluía node_modules ni están instaladas las dependencias del proyecto.
