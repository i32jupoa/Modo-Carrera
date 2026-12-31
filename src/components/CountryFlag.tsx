import { memo, useEffect, useState } from "react";
import { getFlagCode, getFlagUrl, UNKNOWN_FLAG_CODE } from "@/lib/countryFlags";

export { getFlagCode, getFlagUrl };

interface CountryFlagProps {
  /** Nombre del país/nación (español o inglés), alias de la base o código ISO/FIFA. */
  country: string | null | undefined;
  className?: string;
  size?: "xs" | "sm" | "md";
}

const SIZE_CLASSES = {
  xs: "h-3 w-4",
  sm: "h-4 w-5",
  md: "h-4 w-6",
} as const;

/**
 * Bandera de un país. Resuelve cualquier etiqueta de nación del juego
 * ("Holanda", "República de Corea", "EE.UU.", "MRT"...) a su SVG de
 * `public/flags/`; lo vacío o desconocido pinta `xx.svg`, así que un jugador
 * nunca se queda sin bandera.
 */
export const CountryFlag = memo(function CountryFlag({ country, className = "", size = "sm" }: CountryFlagProps) {
  const code = getFlagCode(country);
  const [failed, setFailed] = useState(false);

  useEffect(() => setFailed(false), [code]);

  const src = `/flags/${failed ? UNKNOWN_FLAG_CODE : code}.svg`;
  const label = country?.trim() || "Nación desconocida";

  return (
    <img
      src={src}
      alt={label}
      title={label}
      loading="lazy"
      className={`${SIZE_CLASSES[size]} shrink-0 rounded-sm object-cover ring-1 ring-black/10 ${className}`}
      onError={() => {
        if (!failed) setFailed(true);
      }}
    />
  );
});
