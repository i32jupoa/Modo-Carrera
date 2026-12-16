# Chat de futbolistas local (sin API)

El chat genera las respuestas dentro del propio juego. No llama a ninguna API
ni a un servicio de IA externo, y no necesita claves, créditos, suscripciones
ni pagos por mensaje.

## Qué reconoce mejor esta versión

- Posiciones de campo y abreviaturas: MC, MI, MCD, MCO, ED, EI, DFC, etc.
- Variantes de nombres de posición: interior izquierdo, pivote defensivo,
  mediapunta, guardameta y otras expresiones comunes.
- Peticiones de alineación y cambios de demarcación, distinguiendo «sal de
  titular» de «vete del equipo».
- Preferencias entre dos posiciones según las posiciones reales de la ficha.
- Disponibilidad y ganas de jugar el siguiente partido.
- Insultos personales, bromas sobre el aspecto físico y críticas al rendimiento.
- Órdenes de traspaso, mensajes de confianza, contrato y preguntas sobre sueldo.
- Elogios por el partido anterior y preguntas sobre expulsiones.
- Seguimientos como «¿qué dices?» usando el mensaje anterior como contexto.
- Errores tipográficos y abreviaturas frecuentes en español.

Para preguntas sobre expulsiones, el chat consulta los datos guardados del
último partido del futbolista. Si el acta contiene una roja, puede mencionar el
minuto, rival y motivo registrados. Si esos datos no existen, no inventa una
causa.

## Archivos principales

- `src/lib/playerChatLocal.ts`: clasificación de mensajes, detección de
  preguntas y generación local de respuestas.
- `src/lib/mailbox.ts`: conserva el historial y entrega el contexto anterior
  al motor de conversación.
- `src/routes/chat.tsx`: pasa al motor las estadísticas del futbolista y los
  datos disponibles del último partido.
- `src/lib/__tests__/mailbox.test.ts`: pruebas de regresión de las
  conversaciones descritas.

## Límite importante

Esto es un motor local de reglas y plantillas, no un modelo generativo como
ChatGPT. La mejora amplía las formas habituales de hablar y evita respuestas
que cambian de tema, pero no puede comprender de forma fiable cualquier frase
imprevisible, doble sentido o referencia nueva. Cuando falte información, debe
preguntar o reconocer que no tiene el dato en vez de inventarlo.

## Ejemplos cubiertos

- «¿De qué posición juegas?» → consulta las posiciones de la ficha.
- «¿Te importaría salir de MI?» → responde sin ambigüedad y comprueba si MI
  figura entre sus demarcaciones.
- «¿Prefieres MI o MC?» → compara ambas con su posición principal.
- «¿Por qué sacaste una roja?» → usa el acta reciente, si está disponible.
- «Que te vayas del equipo, eres malísimo» → reconoce una petición de salida
  junto con la crítica al rendimiento.
- «¿Quieres aumentar tu sueldo?» → responde sobre una posible mejora salarial.

Para ejecutar toda la aplicación en Windows, instala las dependencias del
proyecto y arráncalo con los comandos descritos en el README del proyecto.
