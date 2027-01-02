/**
 * Cuadro de eliminatorias de playoff de liga (2026-12-16): la misma
 * presentación que Champions/continental para TODOS los playoffs de liga
 * (MLS, Argentina, Colombia, Liguilla mexicana, EFL, España, splits
 * europeos, A-League, ISL...), en vez de la lista pobre anterior.
 *
 * - Cada eliminatoria es una tarjeta con escudos, global/serie y ganador.
 * - Cada partido es clicable: jugado abre el detalle compartido de
 *   Champions/continental (`MatchStatsModal`: goleadores/asistencias con
 *   minuto, tarjetas, alineaciones, valoraciones, MVP, estadísticas y
 *   crónica, solo con datos guardados); por jugar abre la previa
 *   (`LeaguePlayoffMatchPreview`: fecha, ronda, ida/global o serie al
 *   mejor de 3, forma reciente y acceso a jugarlo si es del usuario).
 */
import { useMemo, useState } from "react";
import { CalendarDays, GitFork, Play, Swords, Trophy } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TeamLogo } from "@/components/TeamLogo";
import { MatchStatsModal } from "@/components/MatchStatsModal";
import { FormChips } from "@/components/ContinentalMatchPreview";
import { LEAGUES, teamById } from "@/data/teams";
import type { Fixture } from "@/lib/season";
import { formatContinentalDate, matchScorers, teamForm } from "@/lib/continentalView";
import { CompetitionBracket } from "@/components/competition/CompetitionBracket";
import { CompetitionTabs, MatchPanel } from "@/components/competition/CompetitionUi";
import { FixtureRow } from "@/components/competition/FixtureRow";
import { TieBlock } from "@/components/competition/KnockoutTieList";
import type { BracketRound } from "@/lib/knockoutTie";
import { resolveMlsGameWinner } from "@/lib/leagueFormats/mlsFormat";

export type PlayoffTieView = {
  tieId: string;
  /** Ronda visible («Semifinales», «Primera ronda (mejor de 3)», «Liguilla · Cuartos»...). */
  label: string;
  fixtures: Fixture[];
  winnerId?: string | null;
};

function teamName(id: string): string {
  try {
    return teamById(id).name;
  } catch {
    return id;
  }
}

function leagueNameOf(id: string): string {
  try {
    const team = teamById(id);
    return LEAGUES[String(team.league)]?.name ?? String(team.league);
  } catch {
    return "";
  }
}

const isMlsTie = (tie: PlayoffTieView) => tie.fixtures[0]?.leaguePlayoff?.kind === "mls-playoff";

/** Etiqueta de la manga: Partido N (serie MLS), Ida/Vuelta o Partido único. */
export function playoffLegLabel(fixture: Fixture, tieFixtures: Fixture[]): string {
  if (fixture.leaguePlayoff?.kind === "mls-playoff") {
    return tieFixtures.length > 1 || fixture.leaguePlayoff.stage === "round-one"
      ? `Partido ${fixture.leaguePlayoff.leg}`
      : "Partido único";
  }
  const leg = fixture.leaguePlayoff?.leg ?? fixture.promotionPlayoff?.leg;
  if (tieFixtures.length <= 1) return "Partido único";
  return leg === 1 ? "Ida" : leg === 2 ? "Vuelta" : `Partido ${leg}`;
}

/** Global (goles) o serie (partidos ganados, MLS) de una eliminatoria. */
export function playoffTieScore(tie: PlayoffTieView): { a: number; b: number; played: boolean } {
  const first = tie.fixtures[0];
  if (!first) return { a: 0, b: 0, played: false };
  const scoreOf = (teamId: string) =>
    isMlsTie(tie)
      ? tie.fixtures.filter((fixture) => resolveMlsGameWinner(fixture as never) === teamId).length
      : tie.fixtures.reduce((total, fixture) => {
          if (!fixture.result) return total;
          return (
            total +
            (fixture.homeId === teamId
              ? fixture.result.homeGoals + (fixture.result.extraTime?.homeGoals ?? 0)
              : fixture.result.awayGoals + (fixture.result.extraTime?.awayGoals ?? 0))
          );
        }, 0);
  return {
    a: scoreOf(first.homeId),
    b: scoreOf(first.awayId),
    played: tie.fixtures.some((fixture) => Boolean(fixture.result)),
  };
}

/** Cuántas llaves tiene cada ronda según su nombre; null si no es de cuadro. */
function stageSize(tie: PlayoffTieView): number | null {
  const label = tie.label.toLowerCase();
  if (isMlsTie(tie)) {
    if (label.includes("primera ronda")) return 8;
    if (label.includes("semifinal de conferencia")) return 4;
    if (label.includes("final de conferencia")) return 2;
    return label.includes("mls cup") ? 1 : null;
  }
  if (label.includes("octavos")) return 8;
  if (label.includes("cuartos")) return 4;
  if (label.includes("semifinal")) return 2;
  return /\bfinal\b/.test(label) ? 1 : null;
}

const STAGE_NAMES: Record<number, string> = {
  8: "Octavos",
  4: "Cuartos",
  2: "Semifinales",
  1: "Final",
};
const MLS_STAGE_NAMES: Record<number, string> = {
  8: "Primera ronda",
  4: "Semifinal de conf.",
  2: "Final de conf.",
  1: "MLS Cup",
};

/**
 * Cuadros que se pueden dibujar con estas eliminatorias: uno por torneo
 * (Apertura y Clausura van aparte). Solo cuenta desde la primera ronda
 * completa; las que faltan salen como plazas por decidir.
 */
export function playoffBrackets(
  ties: PlayoffTieView[],
): { id: string; title: string; rounds: BracketRound[] }[] {
  const groups = new Map<string, PlayoffTieView[]>();
  for (const tie of ties) {
    if (stageSize(tie) === null) continue;
    const title = isMlsTie(tie) ? "Playoffs MLS" : tie.label.split(" · ")[0];
    groups.set(title, [...(groups.get(title) ?? []), tie]);
  }
  return [...groups.entries()].flatMap(([title, list]) => {
    const names = isMlsTie(list[0]) ? MLS_STAGE_NAMES : STAGE_NAMES;
    const at = (size: number) => list.filter((tie) => stageSize(tie) === size);
    const start = [8, 4, 2].find((size) => at(size).length === size);
    if (!start) return [];
    const sizes = [8, 4, 2, 1].filter((size) => size <= start);
    if (sizes.some((size) => at(size).length > size)) return [];
    return [
      {
        id: title,
        title,
        rounds: sizes.map((size) => ({
          id: `${title}-${size}`,
          label: names[size],
          size,
          ties: at(size).map((tie) => {
            const score = playoffTieScore(tie);
            const first = tie.fixtures[0];
            const penalties = tie.fixtures[tie.fixtures.length - 1]?.result?.penalties;
            return {
              id: tie.tieId,
              teamA: first?.homeId,
              teamB: first?.awayId,
              scoreA: score.played ? score.a : null,
              scoreB: score.played ? score.b : null,
              winner: tie.winnerId,
              note: penalties && tie.winnerId ? "Penaltis" : undefined,
              legs: tie.fixtures,
            };
          }),
        })),
      },
    ];
  });
}

/**
 * Previa de un partido de playoff por jugar: fecha, ronda y manga,
 * ida/global o estado de la serie, forma reciente de ambos y, si es del
 * usuario, acceso al calendario para jugarlo (el partido se juega desde
 * el flujo habitual, como el resto de partidos del usuario).
 */
export function LeaguePlayoffMatchPreview({
  fixture,
  tie,
  formFixtures,
  myTeamId,
  onClose,
}: {
  fixture: Fixture | null;
  tie?: PlayoffTieView | null;
  /** Fixtures para la forma reciente (liga del usuario + eliminatoria). */
  formFixtures: Fixture[];
  myTeamId?: string;
  onClose: () => void;
}) {
  if (!fixture) return null;
  const tieFixtures = tie?.fixtures ?? [fixture];
  const isMine = fixture.homeId === myTeamId || fixture.awayId === myTeamId;
  const label = tie?.label ?? fixture.phaseLabel ?? fixture.round ?? "Playoff";
  const score = tie ? playoffTieScore(tie) : null;
  const first = tieFixtures[0];
  const otherLegs = tieFixtures.filter((f) => f.id !== fixture.id && f.result);
  const mls = fixture.leaguePlayoff?.kind === "mls-playoff";

  const side = (teamId: string) => (
    <div className="flex min-w-0 flex-1 flex-col items-center gap-1.5 text-center">
      <TeamLogo teamName={teamName(teamId)} leagueName={leagueNameOf(teamId)} size={52} />
      <span
        className={`text-sm leading-tight ${teamId === myTeamId ? "font-black text-primary" : "font-bold"}`}
      >
        {teamName(teamId)}
      </span>
      <span className="text-[0.65rem] uppercase tracking-wide text-muted-foreground">
        {leagueNameOf(teamId)}
      </span>
      <FormChips form={teamForm(formFixtures, teamId)} />
    </div>
  );

  return (
    <Dialog open={!!fixture} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto border-border/70 bg-background/95 backdrop-blur-xl sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-black">
            <Trophy className="h-5 w-5 text-primary" />
            Previa del partido
          </DialogTitle>
          <DialogDescription>
            {label} · {playoffLegLabel(fixture, tieFixtures)}
            {isMine ? " · Tu partido" : ""}
          </DialogDescription>
        </DialogHeader>

        <div className="rounded-xl border border-primary/30 bg-primary/5 p-4">
          <div className="flex items-start justify-between gap-3">
            {side(fixture.homeId)}
            <span className="shrink-0 pt-4 text-xs font-black uppercase tracking-widest text-primary">
              vs
            </span>
            {side(fixture.awayId)}
          </div>
          <p className="mt-4 flex items-center justify-center gap-1.5 border-t border-border/60 pt-3 text-xs text-muted-foreground">
            <CalendarDays className="h-3.5 w-3.5" />
            {formatContinentalDate(fixture.date)}
          </p>
          {score?.played && first && (
            <p className="mt-2 text-center text-xs font-semibold">
              {mls ? "Serie" : "Global provisional"}: {teamName(first.homeId)} {score.a}–{score.b}{" "}
              {teamName(first.awayId)}
              {mls ? " (al mejor de 3)" : ""}
            </p>
          )}
          {otherLegs.map((leg) => (
            <p key={leg.id} className="mt-1 text-center text-xs text-muted-foreground">
              {playoffLegLabel(leg, tieFixtures)}: {teamName(leg.homeId)}{" "}
              {leg.result!.homeGoals + (leg.result!.extraTime?.homeGoals ?? 0)}–
              {leg.result!.awayGoals + (leg.result!.extraTime?.awayGoals ?? 0)}{" "}
              {teamName(leg.awayId)}
              {leg.result!.penalties
                ? ` (pen. ${leg.result!.penalties.homeGoals}–${leg.result!.penalties.awayGoals})`
                : ""}
            </p>
          ))}
          {isMine && (
            <a
              href={fixture.date ? `/calendar?ver=${fixture.date.slice(0, 10)}` : "/calendar"}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-black text-primary-foreground transition hover:brightness-110"
            >
              <Play className="h-4 w-4" /> Jugar desde el calendario
            </a>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/**
 * Cuadro completo: el dibujo del torneo cuando sus rondas lo
 * permiten y las eliminatorias agrupadas por ronda, en filas, con detalle Champions para los jugados y previa para los
 * pendientes. Lo usan la pestaña Playoffs de clasificación y la vista
 * de playoffs del calendario de jornadas.
 */
export function LeaguePlayoffBracket({
  ties,
  myTeamId,
  formFixtures,
}: {
  ties: PlayoffTieView[];
  myTeamId?: string;
  formFixtures: Fixture[];
}) {
  const [selected, setSelected] = useState<{ fixture: Fixture; tie: PlayoffTieView } | null>(null);

  const rounds = useMemo(() => {
    const byLabel = new Map<string, PlayoffTieView[]>();
    for (const tie of ties) {
      byLabel.set(tie.label, [...(byLabel.get(tie.label) ?? []), tie]);
    }
    return [...byLabel.entries()];
  }, [ties]);

  const [tab, setTab] = useState<"partidos" | "cuadro">("partidos");
  const brackets = useMemo(() => playoffBrackets(ties), [ties]);
  const openFixture = (fixture: Fixture) => {
    const tie = ties.find((candidate) => candidate.fixtures.some((leg) => leg.id === fixture.id));
    if (tie) setSelected({ fixture, tie });
  };

  if (ties.length === 0) {
    return (
      <p className="px-4 py-6 text-center text-sm text-muted-foreground">
        Todavía no se han generado eliminatorias de playoff.
      </p>
    );
  }

  return (
    <div className="cp-scope cp-stack" aria-label="Eliminatorias de playoff">
      {brackets.length > 0 && (
        <CompetitionTabs
          label="Secciones de los playoffs"
          value={tab}
          onChange={setTab}
          tabs={[
            { value: "partidos", label: "Partidos", icon: Swords },
            { value: "cuadro", label: "Cuadro", icon: GitFork },
          ]}
        />
      )}
      {tab === "cuadro" && brackets.length > 0
        ? brackets.map((bracket) => (
            <CompetitionBracket
              key={bracket.id}
              title={bracket.title}
              subtitle="El camino se dibuja al conocerse los cruces"
              rounds={bracket.rounds}
              openDraw
              openPending
              myTeamId={myTeamId}
              onOpenFixture={openFixture}
            />
          ))
        : rounds.map(([label, roundTies]) => (
            <section key={label} aria-label={label}>
              <MatchPanel
                as="h3"
                title={label}
                aside={`${roundTies.filter((tie) => tie.winnerId).length}/${roundTies.length} decididas`}
              >
                {roundTies.map((tie) => {
                  const first = tie.fixtures[0];
                  if (!first) return null;
                  const score = playoffTieScore(tie);
                  const penalties = tie.fixtures[tie.fixtures.length - 1]?.result?.penalties;
                  return (
                    <TieBlock
                      key={tie.tieId}
                      teamA={first.homeId}
                      teamB={first.awayId}
                      goals={score.played ? [score.a, score.b] : null}
                      winner={tie.winnerId}
                      winnerVerb="Pasa"
                      meta={
                        tie.fixtures.length <= 1
                          ? "Partido único"
                          : isMlsTie(tie)
                            ? "Serie al mejor de 3"
                            : "Global · ida y vuelta"
                      }
                      note={
                        penalties && tie.winnerId
                          ? `Pen. ${penalties.homeGoals}–${penalties.awayGoals}`
                          : undefined
                      }
                      myTeamId={myTeamId}
                    >
                      {tie.fixtures.map((fixture) => (
                        <FixtureRow
                          key={fixture.id}
                          fixture={fixture}
                          myTeamId={myTeamId}
                          label={playoffLegLabel(fixture, tie.fixtures)}
                          showScorers
                          openPending
                          onOpen={(f) => setSelected({ fixture: f, tie })}
                        />
                      ))}
                    </TieBlock>
                  );
                })}
              </MatchPanel>
            </section>
          ))}

      {selected?.fixture.result ? (
        <MatchStatsModal fixture={selected.fixture} onClose={() => setSelected(null)} />
      ) : (
        <LeaguePlayoffMatchPreview
          fixture={selected?.fixture ?? null}
          tie={selected?.tie ?? null}
          formFixtures={formFixtures}
          myTeamId={myTeamId}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}
