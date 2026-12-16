# Fase L — Vida del club (directiva, prensa, entrenamientos)

## Qué entró
- **Directiva viva** (`src/lib/clubLife.ts` + `clubLifeRuntime.ts`): confianza
  0-100 que se mueve partido a partido (máx. ±9) según resultado frente a lo
  esperado por nivel del rival, cumplimiento de objetivos (la misma métrica
  de Finanzas, fase J), racha y ambiente. Cada movimiento queda explicado en
  el historial del panel. Aviso <35, ultimátum <22 (3 partidos para volver a
  32), despido si no se supera o si la confianza cae a ≤8. Periodo de gracia
  de 8 partidos al llegar a un club.
- **Ofertas de otros clubes**: en activo si la confianza ≥74 (paso arriba,
  comprobación semanal determinista); tras un despido, tanda de 3 acordes a
  la reputación y nuevas tandas si caducan/rechazas (nunca soft-lock).
  Aceptar cambia de club en la misma partida (`clubLifeActions.acceptJobOffer`):
  `myTeamId`/`myLeague`, buzón reiniciado, alineación saneada, presupuesto
  recalculado y reputación conservada. Rechazar en activo da +2 confianza y
  +3 afición con enfriamiento de 75 días (no farmeable).
- **Prensa interactiva**: pregunta tras algunos partidos (siempre en
  ultimátum), 3 tonos con ventajas/inconvenientes según contexto, efectos
  acotados (moral plantilla, confianza, afición; máx. ±4), enfriamiento de
  6 días, caducidad sin castigo y fatiga al repetir tono (×0.5, ×0.25).
- **Entrenamientos semanales**: físico/técnico/táctico/descanso, aplicados
  una vez por semana al avanzar el día a la plantilla del usuario
  (energía/moral/progresión OVR con techo 0.6 por jugador y temporada).
  Repetir enfoque reduce el beneficio (1 → 0.6 → 0.35 → 0.15) pero el coste
  se paga entero; el descanso repetido quita ritmo. Saltar semanas no
  acumula aplicaciones.

## Dónde se ve
- Finanzas → panel «Vida del club» (directiva con historial, ofertas,
  prensa, entrenamiento) y cabecera con la confianza real.
- Buzón/Novedades: avisos `club_life` (aviso, ultimátum, despido, ofertas,
  nuevo club, nueva temporada).
- Barra lateral: punto en Finanzas y aviso en el pie cuando hay ultimátum,
  despido, oferta, prensa pendiente o aviso.

## Compatibilidad
- Save antiguo sin `clubLife`: arranca neutro (60/100) y solo evalúa
  partidos desde la fecha de carga (sin despido retroactivo). Al cambiar
  de club tampoco se evalúa el pasado del nuevo equipo.
- Nueva temporada: la confianza se acerca a 60 y se retiran
  aviso/ultimátum/ofertas/prensa pendiente.
- No se tocó calendario de competiciones, motor live, palmarés ni formatos.

## Tests
- `npm run test:fase-l`: núcleo (17), runtime (3) y panel (3).
- `npm run test:fase-j`: regresión de Finanzas/buzón afectada.

## Pendiente / límites conocidos
- La verificación visual es solo jsdom (sin captura de navegador real):
  pendiente de la prueba de Álvaro el panel en Finanzas y el aviso lateral.
- Al cambiar de club, la cantera se asegura para el nuevo club al navegar
  (efecto existente de la barra lateral); las cesiones del club anterior
  quedan como estaban en el mercado.
- La afición influye en la confianza solo en extremos (≥80 / ≤25) y vía
  prensa; no hay taquilla ni ingresos ligados a ella.
