# Rediseño de la pestaña Mercado (v3)

## Novedades de esta versión
- Avisos y mensajes con formato editorial: los avisos son un memo (etiqueta en versalitas
  + texto) sin bordes de color ni iconos; lo que dicen clubes y jugadores aparece como cita;
  cada fase de una negociación es una sección separada por un filete, no una caja.
- Informe del ojeador con la misma estructura que la ficha del jugador de Plantilla:
  cabecera con foto, media y potencial estimado, y pestañas Informe · Temporada ·
  Contrato y mercado, cada una dividida en secciones.
- Presentaciones y despedidas con textos distintos según la operación y la situación del
  jugador (components/market/ceremonyMessages.ts, 333 frases en 23 situaciones):
  estrella, gran inversión, titular, rotación, promesa, veterano, agente libre, cláusula,
  cesiones (estrella, joven, con opción) y, en las salidas, referente, venta récord,
  canterano, veterano, quería salir, cláusula ejecutada, pocos minutos y cesiones.
  El mismo traspaso siempre muestra el mismo texto; dos traspasos casi nunca coinciden.

## Archivos (todos los de versiones anteriores siguen incluidos)
Modificados: src/routes/transfers.tsx, src/routes/__root.tsx, src/styles.css,
src/components/MarketNotificationInbox.tsx y en src/components/market/: DealCard,
NegotiationModal, NegotiationDetailsModal, ScoutingDetailsModal (también se usa en
Ojeadores), MarketFeed, TransferHistoryCard.
Nuevos: src/components/market/marketUtils.ts, MarketHeader.tsx, MarketBudgetCard.tsx,
MarketNav.tsx, MarketPlayerList.tsx, TransferCeremony.tsx, ceremonyMessages.ts y
public/mercado/secretaria.webp.
