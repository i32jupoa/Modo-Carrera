import { memo, useEffect, useState } from "react";
import { faceFrameStyle, normalizeFaceUrl, realFaceByName } from "@/lib/playerFaces";
import { ensurePhotoCacheRegistered, isFaceUrlFailed, markFaceUrlFailed } from "@/lib/photoCache";

export type PosRole = "GK" | "DEF" | "MID" | "ATT";

/** Demarcaciones (etiquetas ES e inglesas) → grupo de posición. */
export function roleFromPosition(pos: string): PosRole {
  const p = (pos || "").toUpperCase();
  if (["GK", "POR"].includes(p)) return "GK";
  if (["CB", "RB", "LB", "RWB", "LWB", "DFC", "LD", "LI", "DEF"].includes(p)) return "DEF";
  if (["CDM", "CM", "CAM", "RM", "LM", "MCD", "MC", "MCO", "MD", "MI", "MID"].includes(p))
    return "MID";
  return "ATT";
}

export const ROLE_TEXT: Record<PosRole, string> = {
  GK: "text-muted-foreground",
  DEF: "text-muted-foreground",
  MID: "text-muted-foreground",
  ATT: "text-muted-foreground",
};

export const ROLE_BORDER: Record<PosRole, string> = {
  GK: "border-border",
  DEF: "border-border",
  MID: "border-border",
  ATT: "border-border",
};

export const ROLE_BG: Record<PosRole, string> = {
  GK: "bg-secondary/60",
  DEF: "bg-secondary/60",
  MID: "bg-secondary/60",
  ATT: "bg-secondary/60",
};

function initialsOf(name: string): string {
  const parts = (name || "?").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "?";
  const first = parts[0][0] ?? "?";
  const last = parts.length > 1 ? parts[parts.length - 1][0] : "";
  return (first + last).toUpperCase();
}

interface PlayerFaceProps {
  name: string;
  image?: string;
  role?: PosRole;
  size?: number;
  className?: string;
  /** Borde neutro del retrato; ya no depende de la demarcación. */
  showRing?: boolean;
  /** Use a rectangular card crop in expanded player details. */
  shape?: "circle" | "square";
}

/**
 * Cara del jugador tomada de la imagen de su carta en la base de datos.
 * Recorta la parte superior de la carta (donde está el retrato) y cae en
 * las iniciales si no hay imagen o falla la carga.
 */
export const PlayerFace = memo(function PlayerFace({
  name,
  image,
  role = "MID",
  size = 32,
  className = "",
  showRing = true,
  shape = "circle",
}: PlayerFaceProps) {
  const [failed, setFailed] = useState(false);
  // Si la pantalla solo pasa `card` vacío pero el jugador tiene foto real
  // (url) en la base, se usa esa foto: misma cara en todas las pantallas.
  const resolvedImage = image || realFaceByName(name);
  // Encuadre headshot uniforme según fuente/recorte (ver playerFaces.ts):
  // Wikimedia/TheSportsDB se recortan a la cara con metadatos; si la foto
  // no tiene cara fiable, iniciales antes que un cuerpo entero.
  const frame = resolvedImage ? faceFrameStyle(resolvedImage) : null;
  const normalizedImage = resolvedImage ? normalizeFaceUrl(resolvedImage) : undefined;
  const [src, setSrc] = useState(normalizedImage);
  // Fase I-C: caché de fotos remotas (service worker cache-first). Se
  // registra una vez, al pintar la primera cara; el encuadre/recorte y el
  // fallback a iniciales no cambian.
  useEffect(() => {
    ensurePhotoCacheRegistered();
  }, []);
  useEffect(() => {
    setSrc(normalizedImage);
    setFailed(isFaceUrlFailed(normalizedImage) || isFaceUrlFailed(resolvedImage));
  }, [normalizedImage, resolvedImage]);
  const showImage =
    !!resolvedImage &&
    !failed &&
    !frame?.blocked &&
    !isFaceUrlFailed(src) &&
    !isFaceUrlFailed(resolvedImage);

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden ${shape === "square" ? "rounded-xl" : "rounded-full"} ${
        showRing ? `border-2 ${ROLE_BORDER[role]} ${ROLE_BG[role]}` : "border-0 bg-secondary"
      } ${className}`}
      style={{ width: size, height: size }}
      aria-hidden={showImage ? undefined : true}
    >
      {showImage ? (
        <img
          src={src}
          alt={name}
          loading="lazy"
          onError={() => {
            // URL muerta (403 EA, etc.): se marca fallida para no volver
            // a pedirla en cada remontaje y se pintan iniciales. Solo el
            // thumb normalizado de Wikimedia reintenta la original, una
            // vez; si también falla, queda marcada igual.
            markFaceUrlFailed(src);
            if (src !== resolvedImage && !isFaceUrlFailed(resolvedImage)) {
              setSrc(resolvedImage);
            } else {
              markFaceUrlFailed(resolvedImage);
              setFailed(true);
            }
          }}
          className={
            frame?.style.position === "absolute" ? "absolute" : "h-full w-full object-cover"
          }
          style={frame?.style}
        />
      ) : (
        <span
          className="font-black text-muted-foreground"
          style={{ fontSize: Math.max(10, Math.round(size * 0.38)) }}
        >
          {initialsOf(name)}
        </span>
      )}
    </span>
  );
});
