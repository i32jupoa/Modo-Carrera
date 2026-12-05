import { useEffect, useId, useMemo, useState } from "react";
import { scoutPhotoSources, type ScoutKind } from "@/lib/transfers/scoutPhotos";
import { ratingText } from "./scoutingUtils";

/** Rutas que ya sabemos que no existen: no se vuelven a pedir en esta sesión. */
const missing = new Set<string>();

/**
 * Foto del ojeador: prueba `public/ojeadores/<nombre>/avatar.png`, luego
 * `avatar.svg` y, si no hay ninguna, un retrato genérico fijo para ese nombre.
 */
export function ScoutPhoto({
  name,
  kind = "standard",
  size = 56,
}: {
  name: string;
  kind?: ScoutKind;
  size?: number;
}) {
  const sources = useMemo(() => scoutPhotoSources(name, kind), [name, kind]);
  const firstAvailable = () =>
    sources.find((src) => !missing.has(src)) ?? sources[sources.length - 1];
  const [src, setSrc] = useState(firstAvailable);

  useEffect(() => {
    setSrc(firstAvailable());
  }, [sources]);

  return (
    <span className="sc-photo" style={{ width: size, height: size }}>
      <img
        src={src}
        alt=""
        loading="lazy"
        onError={() => {
          missing.add(src);
          const next = sources.find((candidate) => !missing.has(candidate));
          if (next && next !== src) setSrc(next);
        }}
      />
    </span>
  );
}

function StarIcon({ fill }: { fill: "full" | "half" | "empty" }) {
  const id = `sc-star-${useId().replace(/:/g, "")}`;
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" data-fill={fill}>
      {fill === "half" && (
        <defs>
          <linearGradient id={id}>
            <stop offset="50%" stopColor="currentColor" />
            <stop offset="50%" stopColor="transparent" />
          </linearGradient>
        </defs>
      )}
      <path
        d="M10 1.6l2.47 5.2 5.68.7-4.18 3.93 1.07 5.63L10 14.3l-5.04 2.76 1.07-5.63L1.85 7.5l5.68-.7L10 1.6z"
        fill={fill === "full" ? "currentColor" : fill === "half" ? `url(#${id})` : "none"}
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Valoración del ojeador: cinco estrellas sobrias y la cifra. */
export function ScoutStars({ rating, showValue = true }: { rating: number; showValue?: boolean }) {
  return (
    <span className="sc-stars" role="img" aria-label={`${ratingText(rating)} de 5 estrellas`}>
      <span className="sc-stars__icons">
        {Array.from({ length: 5 }, (_, index) => (
          <StarIcon
            key={index}
            fill={rating >= index + 1 ? "full" : rating >= index + 0.5 ? "half" : "empty"}
          />
        ))}
      </span>
      {showValue && <b>{ratingText(rating)}</b>}
    </span>
  );
}
