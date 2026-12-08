# Mejora adicional del chat local

Esta versión corrige los errores de interpretación observados en la última
conversación de Gavi.

## Respuestas corregidas

- La frase «te importaría salir de MI» recibe «No me importaría» o una
  afirmación equivalente, sin el ambiguo «sí».
- «Prefieres salir de MI o de MC» compara las dos posiciones que aparecen en
  la ficha y da prioridad a la posición principal.
- «Quiero que salgas de titular» se interpreta como una instrucción de
  alineación, no como una orden de abandonar el club.
- «No quiero que salgas del equipo» se interpreta como confianza/permanencia;
  «quiero que salgas del equipo» sí se interpreta como petición de salida.
- «Que te vayas del equipo, eres malísimo» conserva los dos sentidos: la
  petición explícita de salida y la crítica al rendimiento.
- «¿Quieres aumentar tu sueldo?» recibe una respuesta sobre salario, no una
  frase genérica sobre el próximo partido.
- «Enhorabuena por el partido de ayer» activa una respuesta de agradecimiento
  por el partido anterior.
- Las preguntas sobre tarjetas rojas consultan el acta guardada y no inventan
  el motivo si no existe información.

También se amplían los sinónimos de demarcaciones (por ejemplo, interior
izquierdo, pivote, mediapunta y guardameta) y las formas coloquiales de
preguntar por una expulsión.

## Validación realizada

- Casos conversacionales de ejemplo ejecutados directamente contra el motor
  local y revisados por su intención y respuesta.
- Tipado aislado correcto de `playerChatLocal.ts` y `mailbox.ts` con las
  interfaces necesarias.
- Sintaxis TypeScript/TSX comprobada en los módulos modificados, la ruta del
  chat y las pruebas.
- La suite completa de Vitest y el build general no se ejecutaron porque el
  entorno de trabajo no incluye `node_modules`.

## Sin costes de IA

No se añade ninguna API, clave secreta, modelo descargado ni dependencia de
servicios externos. El chat no genera consumo de API por mensaje.
