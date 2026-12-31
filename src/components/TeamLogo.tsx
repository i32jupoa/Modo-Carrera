import { memo, useState, useMemo, useEffect } from "react";
import { POOL_TEAMS } from "@/lib/leagueFormats/poolClubs";
import { normalizeTeamLogoName, teamLogoUrl } from "@/lib/teamLogos";

interface TeamLogoProps {
  teamName: string;
  leagueName: string;
  size?: number;
  className?: string;
}

export const TeamLogo = memo(function TeamLogo({ teamName, leagueName, size = 32, className = "" }: TeamLogoProps) {
  const [failed, setFailed] = useState(false);

  // Fase I-C: resolución directa por manifiesto (sin probar ~150 URL ni
  // generar 404). El escudo es del club, no de su liga actual, así que
  // leagueName ya no interviene en la ruta; se mantiene en la API porque
  // decenas de pantallas lo pasan.
  void leagueName;
  const src = useMemo(() => teamLogoUrl(teamName), [teamName]);

  useEffect(() => {
    setFailed(false);
  }, [teamName]);

  // Club pool ascendido (fase H): si no hay escudo, el fallback usa sus
  // colores e iniciales de ficha, no un color aleatorio.
  const poolTeam = useMemo(() => {
    const normalized = normalizeTeamLogoName(teamName);
    return POOL_TEAMS.find((team) => normalizeTeamLogoName(team.name) === normalized) ?? null;
  }, [teamName]);

  // Generate consistent background color based on team name.
  const backgroundColor = useMemo(() => {
    if (poolTeam) return poolTeam.color;
    let hash = 0;
    for (let i = 0; i < teamName.length; i++) {
      hash = teamName.charCodeAt(i) + ((hash << 5) - hash);
    }
    const hue = Math.abs(hash % 360);
    return `hsl(${hue}, 70%, 45%)`;
  }, [teamName, poolTeam]);

  const initials = useMemo(() => {
    if (poolTeam) return poolTeam.short;
    const words = teamName
      .replace(/^(FC|CD|UD|SC|AC|NK|HNK|SK|FK|CF|SD|RC|Real|Deportes)\s+/i, "")
      .split(/\s+/)
      .filter((word) => word.length > 0);
    if (words.length === 1) return words[0].substring(0, 3).toUpperCase();
    return words
      .slice(0, 3)
      .map((word) => word[0])
      .join("")
      .toUpperCase();
  }, [teamName, poolTeam]);

  // Contención del escudo (2026-12-16): el preflight de Tailwind pone
  // `img { max-width: 100%; height: auto }`, así que con solo los atributos
  // width/height un escudo alto y estrecho (Granada CF, ratio 0,45; UD Las
  // Palmas, 0,27) se renderizaba a `size` de ancho y `size / ratio` de alto
  // (104×233 en la tarjeta de próximo partido), tapando el título y el
  // nombre. La caja es siempre size×size con object-contain: el escudo cabe
  // entero, sin deformarse y sin desbordar su contenedor; maxWidth/maxHeight
  // 100% permiten además que encoja si el contenedor es más pequeño.
  const boxStyle = {
    width: size,
    height: size,
    maxWidth: "100%",
    maxHeight: "100%",
    flexShrink: 0,
  } as const;

  if (!src || failed) {
    return (
      <div
        className={`team-logo flex items-center justify-center rounded-md font-bold text-white ${className}`}
        style={{
          ...boxStyle,
          backgroundColor,
          color: poolTeam?.secondaryColor,
          fontSize: size * (initials.length > 2 ? 0.3 : 0.4),
        }}
        title={teamName}
        aria-label={`${teamName} (escudo no disponible)`}
      >
        {initials}
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={teamName}
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      className={`team-logo object-contain ${className}`}
      onError={() => setFailed(true)}
      style={{ ...boxStyle, objectFit: "contain" }}
    />
  );
});
