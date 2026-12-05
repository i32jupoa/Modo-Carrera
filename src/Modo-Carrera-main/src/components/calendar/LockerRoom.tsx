/**
 * Escenario del calendario: el vestuario del primer equipo.
 *
 * El fondo es una foto del vestuario (public/calendar/vestuario.webp) con
 * taquillas, banquillos, pizarra táctica y luces de techo. Encima se añade un
 * brillo con los colores del club y una viñeta que mantiene legible la
 * cabecera. La mesa sobre la que se apoya el calendario forma parte de
 * DeskCalendar, para que quede siempre alineada con la peana.
 */
export function LockerRoom() {
  return (
    <div className="lr-room" aria-hidden="true">
      <div className="lr-light" />
      <div className="lr-vignette" />
    </div>
  );
}
