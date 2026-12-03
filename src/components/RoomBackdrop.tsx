import { useEffect, useState } from "react";

/**
 * Foto de fondo de una sección (despacho, sala de vídeo…). Mientras la imagen
 * no exista se mantiene el estadio de siempre; en cuanto carga, lo sustituye.
 * Va dentro de un contenedor con `position: relative` (p. ej. `.ct-page`).
 */
export function RoomBackdrop({ image }: { image: string }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let alive = true;
    setReady(false);
    const img = new Image();
    img.onload = () => alive && setReady(true);
    img.onerror = () => alive && setReady(false);
    img.src = image;
    return () => {
      alive = false;
    };
  }, [image]);

  useEffect(() => {
    const root = document.documentElement;
    if (ready) root.dataset.roomBackdrop = "ready";
    return () => {
      delete root.dataset.roomBackdrop;
    };
  }, [ready]);

  if (!ready) return null;
  return (
    <div className="ct-room" aria-hidden="true">
      <div className="ct-room__view" style={{ backgroundImage: `url("${image}")` }}>
        <div className="ct-room__shade" />
      </div>
    </div>
  );
}
