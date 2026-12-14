import { useState } from "react";
import {
  getCompetitionLogo,
  getNationalCup,
  logoHaloFilter,
  type CompetitionLogoInfo,
} from "@/lib/competitionLogos";

type CompetitionLogoProps = {
  /** Id del juego ("ucl", "uel", "uecl", "libertadores", "sudamericana", "afc", "cup") o nombre visible. */
  competition?: string | null;
  /** País para resolver la copa nacional cuando competition es "cup". */
  country?: string | null;
  /** Info ya resuelta (alternativa a competition/country). */
  info?: CompetitionLogoInfo | null;
  className?: string;
};

/**
 * Logo real de una competición continental o copa nacional.
 * Resuelve desde el mapa central `lib/competitionLogos`.
 *
 * Sin caja blanca detrás (fase 5): el logo va directo sobre la UI
 * oscura, como los escudos de club. Los logos con texto oscuro sobre
 * transparente llevan `halo: true` en el mapa y se pintan con un
 * drop-shadow claro que sigue su contorno.
 */
export function CompetitionLogo({
  competition,
  country,
  info,
  className = "h-6 w-6",
}: CompetitionLogoProps) {
  const [error, setError] = useState(false);
  const resolved =
    info ??
    (competition
      ? getCompetitionLogo(competition, country)
      : country
        ? getNationalCup(country)
        : null);
  if (!resolved || error) return null;
  const filter = logoHaloFilter(resolved);
  return (
    <img
      src={resolved.logo}
      alt={resolved.name}
      title={resolved.name}
      className={`${className} shrink-0 object-contain`}
      style={filter ? { filter } : undefined}
      onError={() => setError(true)}
    />
  );
}
