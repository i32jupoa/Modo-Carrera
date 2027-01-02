import { useMemo } from "react";
import { Link } from "@tanstack/react-router";
import type { Team } from "@/data/teams";
import type { FcPlayer } from "@/store/playersStore";
import { loadTactics } from "@/lib/teamTactics";
import {
  bestFormationForSquad,
  elevenAverage,
  estimatedEleven,
  estimateTactics,
  getTeamStyle,
  levelLabel,
  styleLabel,
} from "@/lib/teamProfile";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { TypicalElevenPitch } from "@/components/TypicalElevenPitch";
import { CompetitionEmpty, MatchPanel } from "@/components/competition/CompetitionUi";
import { OvrBadge } from "@/components/squad/SquadList";

const SAFE_FORMATION = "Táctica 4-2-3-1 (2)";

const LINE_OF_ROLE = { GK: "GK", DEF: "DEF", MID: "MID", ATT: "FWD" } as const;

/** Cualquier fallo de datos deja un plan neutro en vez de romper la pantalla. */
function safely<T>(what: string, run: () => T, fallback: T): T {
  try {
    return run();
  } catch (error) {
    console.error(`No se pudo calcular ${what}.`, error);
    return fallback;
  }
}

/** «Táctica y once»: el plan real si es tu equipo; si no, el que usará la IA. */
export function ClubTactics({
  team,
  squad,
  mine,
  onOpenPlayer,
}: {
  team: Team;
  squad: FcPlayer[];
  mine: boolean;
  onOpenPlayer: (id: string, ids: string[]) => void;
}) {
  const { tactics, eleven } = useMemo(() => {
    const formation = safely<string>(
      "el dibujo",
      () => (squad.length ? bestFormationForSquad(squad, team) : estimateTactics(team).formation),
      SAFE_FORMATION,
    );
    const plan = safely(
      "la táctica",
      () => {
        const { style, pressure, defenseLine } = mine ? loadTactics(team.id) : getTeamStyle(team);
        return { style, pressure, defenseLine };
      },
      { style: "balanced" as const, pressure: "medium" as const, defenseLine: "medium" as const },
    );
    return {
      tactics: { ...plan, formation },
      eleven: safely("el once", () => (squad.length ? estimatedEleven(formation, squad) : []), []),
    };
  }, [team, squad, mine]);
  const ids = eleven.flatMap((slot) => (slot.player ? [String(slot.player.ID)] : []));

  return (
    <div className="cp-stack">
      <MatchPanel
        title="Plan de partido"
        aside={
          mine ? (
            <Link to="/lineup" className="ct-link">
              Editar mis tácticas
            </Link>
          ) : undefined
        }
      >
        <dl className="cl-plan">
          {[
            ["Estilo", styleLabel(tactics.style)],
            ["Presión", levelLabel(tactics.pressure)],
            ["Línea defensiva", levelLabel(tactics.defenseLine)],
            ["Dibujo", tactics.formation.replace(/^Táctica /, "")],
          ].map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <p className="hs-source">
          {mine
            ? "Estilo, presión y línea son los de tu Dirección de equipo, los que se aplican en el partido. El dibujo es el que mejor encaja con tu plantilla."
            : "Es el plan con el que la IA saldrá a jugar, según su ataque, su medio y su defensa."}
        </p>
      </MatchPanel>

      {eleven.length ? (
        <MatchPanel
          title="Once tipo"
          detail={tactics.formation.replace(/^Táctica /, "")}
          aside={<b>{elevenAverage(eleven)} de media</b>}
        >
          <div className="hs-eleven">
            <TypicalElevenPitch
              eleven={eleven}
              formation={tactics.formation}
              className="hs-eleven__pitch"
              showClubCrests={false}
            />
            <div className="hs-list">
              {eleven.map((slot, index) => {
                const { player } = slot;
                return (
                  <button
                    key={`${slot.label}-${index}`}
                    type="button"
                    className="hs-row cl-row"
                    disabled={!player}
                    onClick={() => player && onOpenPlayer(String(player.ID), ids)}
                  >
                    <span className="sq-pos" data-line={LINE_OF_ROLE[roleFromPosition(slot.label)]}>
                      {slot.label}
                    </span>
                    <PlayerFace name={player?.Name ?? "—"} image={player?.card} size={36} />
                    <span className="hs-row__main">
                      <span className="hs-row__title">{player?.Name ?? "Sin jugador"}</span>
                      {player && <span className="hs-row__detail">{player.Age} años</span>}
                    </span>
                    {player && <OvrBadge value={Math.round(player.OVR)} size="sm" />}
                  </button>
                );
              })}
            </div>
          </div>
        </MatchPanel>
      ) : (
        <CompetitionEmpty>No hay jugadores suficientes para formar un once.</CompetitionEmpty>
      )}
    </div>
  );
}
