# Rediseño del Chat

El Chat pasa al mismo sistema visual que Plantilla y Cantera (`ct-` / `sq-`),
con un bloque propio `ch-` al final de `src/styles.css`.

## Archivos

- `src/routes/chat.tsx` — solo orquesta (estado, filtros, lectura y respuesta).
- `src/components/chat/` — `ChatHeader`, `ChatNotices`, `ConversationList`,
  `ConversationThread`, `ReplyBar`, `PlayerPanel`, `LockerRoomSummary`,
  `chatUtils.ts` y sus tests.
- `public/chat/vestuario.webp` — foto de fondo (todavía no está).

## Cambios de comportamiento

- Se envía la misma frase que se ve en el botón (`answerMailboxMessage` acepta
  `chosenText`).
- La partida se relee al avanzar de día, para no escribir sobre datos antiguos.
- Prometer minutos, decir que no y hablar de una salida piden confirmación.
- `CountUp` ya no se queda en 0 en desarrollo (afectaba a las demás cabeceras).

Las reglas del buzón (ánimo, promesas, límites de mensajes) no cambian.
