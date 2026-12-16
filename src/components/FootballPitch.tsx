import { PositionCoordinate } from "@/lib/formations";
import { PlayerFace } from "@/components/PlayerFace";
import { CountryFlag } from "@/components/CountryFlag";
import { faceUrl } from "@/lib/playerFaces";
import { Ambulance, Ban, HeartPulse } from "lucide-react";
import { moodLabel } from "@/components/MoodFace";
import type { SquadRole } from "@/lib/transfers/types";
import { SQUAD_ROLE_LABELS } from "@/lib/squadRoles";

interface FootballPitchProps {
  children: React.ReactNode;
}

/** Campo de la pizarra: césped, líneas y, encima, las fichas de los jugadores. */
export function FootballPitch({ children }: FootballPitchProps) {
  return (
    <div className="lu-pitch">
      <div className="lu-pitch__stripes" aria-hidden="true" />
      <div className="lu-pitch__lines" aria-hidden="true">
        <span className="lu-pitch__half" />
        <span className="lu-pitch__circle" />
        <span className="lu-pitch__box lu-pitch__box--top" />
        <span className="lu-pitch__small lu-pitch__small--top" />
        <span className="lu-pitch__box lu-pitch__box--bottom" />
        <span className="lu-pitch__small lu-pitch__small--bottom" />
      </div>
      {children}
    </div>
  );
}

interface PlayerNodeProps {
  player: {
    id: string;
    name: string;
    rating: number;
    energy?: number;
    position: string;
    /** Demarcación del hueco que ocupa en el campo ("EI"). */
    slotLabel?: string;
    /** Resto de demarcaciones del jugador: ["MD", "DC"]. */
    otherPositions?: string[];
    injured?: boolean;
    forcedInjury?: boolean;
    suspended?: boolean;
    cardImage?: string;
    /** Nación del jugador (etiqueta de la base); se pinta su bandera. */
    nation?: string;
    morale?: number;
    squadRole?: SquadRole;
  };
  coordinates: PositionCoordinate;
  /** Bandera junto al apellido (Dirección de equipo la apaga; cantera la mantiene). */
  showFlags?: boolean;
  isSelected: boolean;
  /** El jugador seleccionado en la lista puede ocupar este puesto. */
  isTarget?: boolean;
  onClick: () => void;
}

/** Apellido corto para que la ficha no se coma a las vecinas. */
function getShortName(name: string): string {
  const parts = name.trim().split(" ");
  if (parts.length === 1) return name;
  const lastName = parts[parts.length - 1];
  // "Vinícius Jr." se lee "Vinícius" y no un "Jr." suelto.
  if (/^(jr.?|junior|júnior|filho|neto)$/i.test(lastName)) {
    const previous = parts[parts.length - 2];
    return previous.length <= 7 ? `${previous} Jr.` : previous;
  }
  if (lastName.length <= 9) return lastName;
  const firstName = parts[0];
  if (firstName.length <= 9) return firstName;
  return lastName.substring(0, 9);
}

/** Etiqueta visible de una demarcación (el portero se lee "POR"). */
export function slotText(code?: string): string {
  if (!code) return "";
  return code === "GK" ? "POR" : code;
}

function energyLevel(energy: number): "ok" | "low" | "critical" {
  if (energy < 35) return "critical";
  if (energy < 60) return "low";
  return "ok";
}

/**
 * Ficha de un titular: cara con la media, apellido, demarcación del hueco y,
 * debajo, una barra de energía con su % (verde, amarilla por debajo de 60 y
 * roja por debajo de 35). El ánimo, el rol y las otras
 * posiciones van en el texto al pasar el ratón.
 */
export function PlayerNode({
  player,
  coordinates,
  showFlags = true,
  isSelected,
  isTarget = false,
  onClick,
}: PlayerNodeProps) {
  const shortName = getShortName(player.name);
  const isUnavailable = (player.injured || player.suspended) && !player.forcedInjury;
  const energy = Math.round(player.energy ?? 100);
  const positions = [player.slotLabel, ...(player.otherPositions ?? [])]
    .filter(Boolean)
    .map((code) => slotText(code))
    .join(" · ");
  const title = [
    `${player.name} · media ${player.rating}`,
    positions || player.position,
    `Energía ${energy}%`,
    typeof player.morale === "number" ? `Ánimo: ${moodLabel(player.morale).label}` : "",
    player.squadRole ? `Rol: ${SQUAD_ROLE_LABELS[player.squadRole]}` : "",
    player.forcedInjury ? "Lesionado · cambio obligatorio" : player.injured ? "Lesionado" : "",
    player.suspended ? "Sancionado" : "",
  ]
    .filter(Boolean)
    .join("\n");

  return (
    <button
      type="button"
      onClick={onClick}
      className="lu-node"
      data-selected={isSelected || undefined}
      data-target={isTarget || undefined}
      data-unavailable={isUnavailable || undefined}
      style={{ top: `${coordinates.top}%`, left: `${coordinates.left}%` }}
      title={title}
      aria-label={title.replace(/\n/g, ". ")}
      aria-pressed={isSelected}
      disabled={isUnavailable}
    >
      <span className="lu-node__face">
        <PlayerFace
          name={player.name}
          image={faceUrl(player.id, player.cardImage)}
          size={46}
          showRing={false}
        />
        <span className="lu-node__ovr">{player.rating}</span>
        {(player.injured || player.forcedInjury || player.suspended) && (
          <span className="lu-node__flag" aria-hidden="true">
            {player.forcedInjury ? <Ambulance /> : player.injured ? <HeartPulse /> : <Ban />}
          </span>
        )}
      </span>
      <span className="lu-node__name">
        {showFlags && player.nation !== undefined && (
          <CountryFlag country={player.nation} size="xs" />
        )}
        <span className="truncate">{shortName}</span>
      </span>
      <span className="lu-node__slot">{player.slotLabel && slotText(player.slotLabel)}</span>
      <span className="lu-node__energy" data-level={energyLevel(energy)}>
        <span className="lu-node__bar" aria-hidden="true">
          <span style={{ width: `${Math.max(4, Math.min(100, energy))}%` }} />
        </span>
        <span className="lu-node__pct">{energy}%</span>
      </span>
    </button>
  );
}
