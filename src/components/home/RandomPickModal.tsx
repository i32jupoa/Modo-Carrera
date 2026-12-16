import React, { useMemo, useState } from "react";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { getAllTeams, overall, LEAGUES, type Team } from "@/data/teams";
import { TeamLogo } from "@/components/TeamLogo";
import { getTeamLocationName } from "@/lib/teamGeography";
import { LeagueLogo } from "@/components/LeagueLogo";
import { buildBalancedChallengePools, type ClubChallengeLevel } from "@/lib/clubDifficultyPools";
import { ArrowLeft, Dice5 } from "lucide-react";

type Difficulty = ClubChallengeLevel | "random";
type ChallengeLevel = ClubChallengeLevel;

const CHALLENGE_LEVELS: {
  id: ChallengeLevel;
  title: string;
  subtitle: string;
  accent: string;
}[] = [
  {
    id: "easy",
    title: "Fácil",
    subtitle: "Los 15 clubes con mayor nivel deportivo del catálogo.",
    accent: "#58b889",
  },
  {
    id: "medium",
    title: "Intermedio",
    subtitle: "Los siguientes 75 clubes, considerando también su posición en el fútbol nacional.",
    accent: "#66a8d4",
  },
  {
    id: "hard",
    title: "Competitivo",
    subtitle:
      "Proyectos modestos de primera división y equipos de nivel medio en categorías inferiores.",
    accent: "#d2a24f",
  },
  {
    id: "veryHard",
    title: "Difícil",
    subtitle: "Clubes de divisiones inferiores o con una posición deportiva delicada.",
    accent: "#df824d",
  },
  {
    id: "ultimate",
    title: "Desafío máximo",
    subtitle:
      "Los equipos más débiles de las divisiones inferiores y los últimos niveles nacionales.",
    accent: "#c96a79",
  },
];

function pickThree(teams: Team[]): Team[] {
  const unique = Array.from(new Map(teams.map((team) => [team.id, team])).values());
  const pool = unique.slice();
  for (let index = pool.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [pool[index], pool[swapIndex]] = [pool[swapIndex], pool[index]];
  }
  return pool.slice(0, 3);
}

function overallRange(teams: Team[]): string {
  if (!teams.length) return "Sin clubes";
  const ratings = teams.map(overall);
  return `OVR ${Math.min(...ratings)}–${Math.max(...ratings)}`;
}

export default function RandomPickModal({
  open,
  onOpenChange,
  onPickTeam,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onPickTeam: (id: string) => void;
}) {
  const [difficulty, setDifficulty] = useState<Difficulty | null>(null);
  const [rollSeed, setRollSeed] = useState(0);
  const [excludedIds, setExcludedIds] = useState<string[]>([]);
  const allTeams = useMemo(() => getAllTeams({ teamLeagueOverrides: {} }), []);
  const pools = useMemo(() => buildBalancedChallengePools(allTeams), [allTeams]);
  const selectedPool = difficulty === "random" ? allTeams : difficulty ? pools[difficulty] : [];
  const remainingPool = useMemo(
    () => selectedPool.filter((team) => !excludedIds.includes(team.id)),
    [selectedPool, excludedIds],
  );
  const drawPool = remainingPool.length >= 3 ? remainingPool : selectedPool;
  const candidates = useMemo(() => pickThree(drawPool), [drawPool, rollSeed]);

  function close() {
    onOpenChange(false);
    setDifficulty(null);
    setExcludedIds([]);
  }

  function chooseLevel(level: Difficulty) {
    setExcludedIds([]);
    setDifficulty(level);
    setRollSeed((seed) => seed + 1);
  }

  function selectTeam(teamId: string) {
    onOpenChange(false);
    setDifficulty(null);
    setExcludedIds([]);
    window.setTimeout(() => onPickTeam(teamId), 80);
  }

  function reroll() {
    setExcludedIds((previous) =>
      Array.from(new Set([...previous, ...candidates.map((team) => team.id)])),
    );
    setRollSeed((seed) => seed + 1);
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (!value) close();
        else onOpenChange(value);
      }}
    >
      <DialogContent className="club-random-dialog club-random-dialog--professional max-w-4xl w-full p-0 overflow-hidden">
        <div className="club-random-dialog__inner">
          <header className="club-random-header">
            <div className="club-random-header__eyebrow">
              NUEVA CARRERA <span>/</span> SELECCIÓN AUTOMÁTICA
            </div>
            <h2>{difficulty ? "Clubes propuestos" : "Selecciona el nivel del proyecto"}</h2>
            <p>
              {difficulty
                ? difficulty === "random"
                  ? "Tres clubes elegidos al azar entre todas las competiciones disponibles."
                  : "Tres alternativas dentro del nivel deportivo elegido, según la plantilla y el contexto competitivo."
                : "La dificultad combina nivel de plantilla, división nacional y posición relativa dentro de la liga."}
            </p>
          </header>

          {!difficulty ? (
            <div className="club-random-levels" aria-label="Niveles de dificultad">
              {CHALLENGE_LEVELS.map((level) => {
                const pool = pools[level.id];
                return (
                  <button
                    key={level.id}
                    type="button"
                    className={`club-random-level club-random-level--${level.id}`}
                    style={{ "--challenge-accent": level.accent } as React.CSSProperties}
                    disabled={!pool.length}
                    onClick={() => chooseLevel(level.id)}
                  >
                    <span className="club-random-level__title">
                      <i className="club-random-level__swatch" aria-hidden="true" />
                      {level.title}
                    </span>
                    <span className="club-random-level__description">{level.subtitle}</span>
                    <span className="club-random-level__meta">
                      <span>{pool.length} clubes</span>
                      <span>{overallRange(pool)}</span>
                    </span>
                  </button>
                );
              })}
              <button
                type="button"
                className="club-random-level club-random-level--random"
                disabled={allTeams.length === 0}
                onClick={() => chooseLevel("random")}
              >
                <span className="club-random-level__title">
                  <Dice5 size={16} /> Aleatorio
                </span>
                <span className="club-random-level__description">
                  Sin filtros de nivel, país ni competición.
                </span>
                <span className="club-random-level__meta">
                  <span>{allTeams.length} clubes disponibles</span>
                  <span>3 propuestas</span>
                </span>
              </button>
            </div>
          ) : (
            <section className="club-random-results" aria-label="Clubes propuestos">
              <div className="club-random-results__heading">
                <div>
                  <span>PROPUESTAS</span>
                  <strong
                    className={difficulty !== "random" ? "club-random-results__level" : undefined}
                    style={
                      difficulty !== "random"
                        ? {
                            color: CHALLENGE_LEVELS.find((level) => level.id === difficulty)
                              ?.accent,
                          }
                        : undefined
                    }
                  >
                    {difficulty === "random"
                      ? "Selección aleatoria"
                      : CHALLENGE_LEVELS.find((level) => level.id === difficulty)?.title}
                  </strong>
                </div>
                <span>{candidates.length} de 3 clubes</span>
              </div>
              {candidates.length ? (
                <div className="club-random-candidates">
                  {candidates.map((team) => {
                    const leagueName = LEAGUES[team.league]?.name ?? team.league;
                    return (
                      <button
                        key={team.id}
                        type="button"
                        className="club-random-candidate club-random-candidate--professional"
                        style={{ "--club-accent": team.color || "#94a3b8" } as React.CSSProperties}
                        onClick={() => selectTeam(team.id)}
                      >
                        <span className="club-random-candidate__crest">
                          <TeamLogo teamName={team.name} leagueName={leagueName} size={52} />
                        </span>
                        <span className="club-random-candidate__copy">
                          <strong>{team.name}</strong>
                          <small>
                            {getTeamLocationName(team) ??
                              LEAGUES[team.league]?.country ??
                              "Ubicación no disponible"}
                          </small>
                          <span>
                            <LeagueLogo league={leagueName} size="sm" /> {leagueName}
                          </span>
                        </span>
                        <span className="club-random-candidate__rating">
                          <strong>{overall(team)}</strong>
                          <small>OVR</small>
                        </span>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="club-random-empty">
                  No hay clubes disponibles para esta selección.
                </div>
              )}
              <div className="club-random-actions">
                <button
                  type="button"
                  className="club-random-back"
                  onClick={() => setDifficulty(null)}
                >
                  <ArrowLeft size={15} /> Cambiar nivel
                </button>
                <button type="button" className="club-random-refresh" onClick={reroll}>
                  <Dice5 size={15} /> Otras propuestas
                </button>
              </div>
            </section>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
