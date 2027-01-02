import { ArrowRight, Play } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import type { Fixture } from "@/lib/season";
import type { SaveGame } from "@/lib/store";
import { getCeremonyReveal, type DrawCeremonyKey } from "@/lib/drawCeremonies";
import { getSeasonStartYear } from "@/lib/season/calendarFactory";
import { PreDrawPanel } from "@/components/PreDrawPanel";
import { ClubCrest, clubName, CompetitionEmpty, MatchPanel } from "./CompetitionUi";
import { FixtureRow } from "./FixtureRow";
import { TieBlock } from "./KnockoutTieList";

/**
 * Rondas clasificatorias europeas: el camino hacia la fase de liga y, por
 * ronda, sus eliminatorias en filas con el global y los dos partidos (solo
 * se abren los jugados). Antes del sorteo, solo clasificados y fecha.
 */

export type QualifyingCompetition = "ucl" | "uel" | "uecl";

export interface QualifyingTie {
  key: string;
  /** Ronda a la que pertenece la eliminatoria (sin «· Ida/Vuelta»). */
  round: string;
  /** Posición estable dentro de su ronda (1-based). */
  index: number;
  homeId: string;
  awayId: string;
  legs: Fixture[];
  /** Goles globales (incl. prórroga) de los partidos ya jugados. */
  aggregate: { home: number; away: number } | null;
  complete: boolean;
  winnerId: string | null;
  penalties: { home: number; away: number } | null;
  mine: boolean;
}

const LOSER_TEXT: Record<QualifyingCompetition, string> = {
  ucl: "Los perdedores caen a la Europa League.",
  uel: "Los perdedores caen a la Conference League.",
  uecl: "Los perdedores quedan fuera de Europa esta temporada.",
};

function goalsFor(fixture: Fixture, teamId: string): number {
  if (!fixture.result) return 0;
  const isHome = fixture.homeId === teamId;
  const regular = isHome ? fixture.result.homeGoals : fixture.result.awayGoals;
  const extra = isHome ? fixture.result.extraTime?.homeGoals : fixture.result.extraTime?.awayGoals;
  return Number(regular ?? 0) + Number(extra ?? 0);
}

function roundBase(fixture: Fixture): string {
  return String(fixture.round ?? "Ronda clasificatoria").replace(/\s*·\s*(Ida|Vuelta)$/i, "");
}

function legLabel(fixture: Fixture, position: number): string {
  if (/·\s*Ida$/i.test(fixture.round ?? "")) return "Ida";
  if (/·\s*Vuelta$/i.test(fixture.round ?? "")) return "Vuelta";
  return position === 0 ? "Ida" : "Vuelta";
}

function formatDate(iso?: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return "Fecha por confirmar";
  return new Date(`${iso.slice(0, 10)}T12:00:00`).toLocaleDateString("es-ES", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/**
 * Agrupa los partidos clasificatorios en eliminatorias por ronda, con
 * global, ganador (penaltis de la vuelta incluidos) y marca del usuario.
 * La eliminatoria del usuario va primera dentro de su ronda.
 */
export function buildQualifyingTies(fixtures: Fixture[], myTeamId: string): QualifyingTie[] {
  const ordered = [...fixtures].sort(
    (a, b) => String(a.date ?? "").localeCompare(String(b.date ?? "")) || a.id.localeCompare(b.id),
  );
  const byKey = new Map<string, Fixture[]>();
  for (const fixture of ordered) {
    const key = `${roundBase(fixture)}|${[fixture.homeId, fixture.awayId].sort().join("|")}`;
    byKey.set(key, [...(byKey.get(key) ?? []), fixture]);
  }

  const ties: QualifyingTie[] = [...byKey.entries()].map(([key, legs]) => {
    const first = legs[0];
    const homeId = first.homeId;
    const awayId = first.awayId;
    const played = legs.filter((fixture) => fixture.result);
    // Completa solo con ida y vuelta jugadas: si la vuelta aún no se ha
    // generado, la ida por sí sola no decide la eliminatoria.
    const complete = legs.length >= 2 && played.length === legs.length;
    const aggregate = played.length
      ? {
          home: played.reduce((sum, fixture) => sum + goalsFor(fixture, homeId), 0),
          away: played.reduce((sum, fixture) => sum + goalsFor(fixture, awayId), 0),
        }
      : null;
    const lastLeg = legs[legs.length - 1];
    const rawPenalties = complete ? lastLeg?.result?.penalties : undefined;
    const penalties = rawPenalties
      ? {
          home: lastLeg.homeId === homeId ? rawPenalties.homeGoals : rawPenalties.awayGoals,
          away: lastLeg.homeId === awayId ? rawPenalties.homeGoals : rawPenalties.awayGoals,
        }
      : null;
    let winnerId: string | null = null;
    if (complete && aggregate) {
      if (aggregate.home !== aggregate.away)
        winnerId = aggregate.home > aggregate.away ? homeId : awayId;
      else if (penalties && penalties.home !== penalties.away)
        winnerId = penalties.home > penalties.away ? homeId : awayId;
    }
    return {
      key,
      round: roundBase(first),
      index: 0,
      homeId,
      awayId,
      legs,
      aggregate,
      complete,
      winnerId,
      penalties,
      mine: homeId === myTeamId || awayId === myTeamId,
    };
  });

  // Numeración estable por ronda según el orden de generación, y la
  // eliminatoria del usuario primero sin perder su número.
  const counters = new Map<string, number>();
  for (const tie of ties) {
    const next = (counters.get(tie.round) ?? 0) + 1;
    counters.set(tie.round, next);
    tie.index = next;
  }
  return ties.sort(
    (a, b) =>
      a.round.localeCompare(b.round, "es") || Number(b.mine) - Number(a.mine) || a.index - b.index,
  );
}

export function QualifyingRounds({
  save,
  competition,
  competitionName,
  currentDate,
  onOpenFixture,
}: {
  save: SaveGame;
  competition: QualifyingCompetition;
  competitionName: string;
  currentDate: string;
  onOpenFixture: (fixture: Fixture) => void;
}) {
  const navigate = useNavigate();
  const qualifyingFixtures = (save.faseL?.fixtures ?? []).filter(
    (fixture) => fixture.faseLKind === "qualifying" && fixture.europeanCompetition === competition,
  );

  // Anti-spoiler: los cruces clasificatorios son resultado de su sorteo;
  // antes solo clasificados y fecha (lo jugado siempre se ve).
  const { ceremony, revealed } = getCeremonyReveal(
    save as never,
    `qualifying-${competition}` as DrawCeremonyKey,
    getSeasonStartYear(save.season),
    currentDate,
    qualifyingFixtures.some((fixture) => fixture.result),
  );
  if (qualifyingFixtures.length > 0 && !revealed) {
    return (
      <PreDrawPanel
        title={`Rondas clasificatorias · ${competitionName}`}
        date={ceremony?.date}
        participants={
          ceremony?.participants ?? [
            ...new Set(qualifyingFixtures.flatMap((fixture) => [fixture.homeId, fixture.awayId])),
          ]
        }
        myTeamId={save.myTeamId}
        note="Eliminatorias a ida y vuelta por una plaza en la fase de liga; los emparejamientos se conocerán en el sorteo."
      />
    );
  }

  if (qualifyingFixtures.length === 0) {
    return (
      <CompetitionEmpty>
        Esta temporada no hay rondas clasificatorias de {competitionName}: los participantes de la
        fase de liga ya están definidos. Cuando se jueguen, sus cruces aparecerán aquí.
      </CompetitionEmpty>
    );
  }

  const ties = buildQualifyingTies(qualifyingFixtures, save.myTeamId);
  const rounds = [...new Set(ties.map((tie) => tie.round))];
  const myTie = ties.find((tie) => tie.mine) ?? null;
  const myNext = myTie?.legs.find((fixture) => !fixture.result) ?? null;
  const myNextDue = Boolean(myNext?.date && currentDate && myNext.date <= currentDate);
  const myRival = myTie ? (myTie.homeId === save.myTeamId ? myTie.awayId : myTie.homeId) : null;
  const dates = qualifyingFixtures
    .map((fixture) => fixture.date)
    .filter((date): date is string => Boolean(date))
    .sort();

  return (
    <div className="cp-stack">
      <section className="cp-qual">
        <div className="cp-qual__steps">
          <h2>Rondas clasificatorias</h2>
          <span>{rounds.join(" · ")}</span>
          <ArrowRight aria-hidden="true" />
          <span data-goal>Fase de liga · 36 equipos</span>
          {dates.length > 0 && (
            <small>
              {formatDate(dates[0])} — {formatDate(dates[dates.length - 1])}
            </small>
          )}
        </div>
        <p>
          Camino a la fase de liga de {competitionName}, a doble partido. {LOSER_TEXT[competition]}
        </p>
        {myTie && myRival && (
          <div data-qualifying-my-path className="cp-qual__mine">
            <ClubCrest id={myRival} size={36} />
            <div className="min-w-0">
              <p>Tu camino: eliminatoria contra {clubName(myRival)}</p>
              <small>
                {myTie.winnerId === save.myTeamId
                  ? `Clasificado para la fase de liga de ${competitionName} (global ${myTie.aggregate?.home}–${myTie.aggregate?.away}).`
                  : myTie.winnerId
                    ? `${clubName(myTie.winnerId)} se llevó la plaza (global ${myTie.aggregate?.home}–${myTie.aggregate?.away}). ${LOSER_TEXT[competition]}`
                    : myTie.aggregate
                      ? `Global parcial ${myTie.aggregate.home}–${myTie.aggregate.away} a falta de la vuelta.`
                      : "A ida y vuelta por una plaza en la fase de liga."}
                {myNext && !myTie.winnerId ? ` Próximo partido: ${formatDate(myNext.date)}.` : ""}
              </small>
            </div>
            {myNext && (
              <button
                type="button"
                disabled={!myNextDue}
                onClick={() =>
                  navigate({
                    to: "/match",
                    state: { matchType: "UCL", fixtureId: myNext.id } as never,
                  })
                }
                className="ct-btn ct-btn--primary ct-btn--sm"
              >
                <Play className="h-3.5 w-3.5" />
                {myNextDue ? "Jugar mi partido en vivo" : `Mi partido: ${formatDate(myNext.date)}`}
              </button>
            )}
          </div>
        )}
      </section>

      {rounds.map((round) => {
        const roundTies = ties.filter((tie) => tie.round === round);
        const decided = roundTies.filter((tie) => tie.winnerId).length;
        return (
          <section key={round} data-qualifying-round={round}>
            <MatchPanel
              as="h3"
              title={round}
              detail="Ida y vuelta"
              aside={`${decided}/${roundTies.length} decididas`}
            >
              {roundTies.map((tie) => (
                <TieBlock
                  key={tie.key}
                  teamA={tie.homeId}
                  teamB={tie.awayId}
                  goals={tie.aggregate ? [tie.aggregate.home, tie.aggregate.away] : null}
                  winner={tie.winnerId}
                  meta={
                    tie.aggregate
                      ? `Global ${tie.aggregate.home}–${tie.aggregate.away}${tie.complete ? "" : " (parcial)"}`
                      : `Eliminatoria ${tie.index}`
                  }
                  note={
                    tie.penalties ? `Pen. ${tie.penalties.home}-${tie.penalties.away}` : undefined
                  }
                  myTeamId={save.myTeamId}
                  attrs={{ "data-qualifying-tie": tie.key }}
                  teamAttr="data-qualifying-team"
                >
                  {tie.legs.map((fixture, position) => (
                    <FixtureRow
                      key={fixture.id}
                      fixture={fixture}
                      myTeamId={save.myTeamId}
                      showMine={false}
                      label={legLabel(fixture, position)}
                      onOpen={onOpenFixture}
                      attrs={{ "data-qualifying-leg": fixture.id }}
                    />
                  ))}
                </TieBlock>
              ))}
            </MatchPanel>
          </section>
        );
      })}
    </div>
  );
}
