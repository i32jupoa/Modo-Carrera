import { ArrowRight, CalendarDays, Check, ChevronRight, Play, Trophy } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { LEAGUES, teamById, type LeagueId } from "@/data/teams";
import { TeamBadge } from "@/components/TeamBadge";
import { TeamLogo } from "@/components/TeamLogo";
import type { Fixture } from "@/lib/season";
import type { SaveGame } from "@/lib/store";
import { getCeremonyReveal, type DrawCeremonyKey } from "@/lib/drawCeremonies";
import { getSeasonStartYear } from "@/lib/season/calendarFactory";
import { PreDrawPanel } from "@/components/PreDrawPanel";

/**
 * Rondas clasificatorias europeas con el mismo lenguaje visual que el
 * cuadro de eliminatorias de la propia competición: cabecera con el color
 * de la competición, camino hacia la fase de liga, tarjeta por
 * eliminatoria con escudos contenidos, global (con prórroga/penaltis),
 * clasificado destacado, ida y vuelta clicables solo cuando ya se han
 * jugado (ficha del partido, como en Champions) y la eliminatoria del
 * usuario resaltada con su próximo partido. Antes del sorteo, anti-spoiler:
 * solo clasificados y fecha.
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

function teamName(id: string): string {
  try {
    return teamById(id).name;
  } catch {
    return id;
  }
}

function teamCrest(id: string, size = 30) {
  try {
    const team = teamById(id);
    return (
      <TeamLogo
        teamName={team.name}
        leagueName={LEAGUES[team.league as LeagueId]?.name ?? team.league}
        size={size}
      />
    );
  } catch {
    return <TeamBadge teamId={id} size={size} />;
  }
}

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

function tieStatus(tie: QualifyingTie): string {
  if (tie.winnerId) return `Clasifica ${teamName(tie.winnerId)}`;
  if (tie.complete) return "Global empatado";
  if (tie.aggregate) return "En juego · global parcial";
  return "Pendiente";
}

function TeamRow({
  teamId,
  goals,
  isWinner,
  isLoser,
  mine,
}: {
  teamId: string;
  goals: number | null;
  isWinner: boolean;
  isLoser: boolean;
  mine: boolean;
}) {
  return (
    <div
      data-qualifying-team={teamId}
      data-winner={isWinner || undefined}
      className={`flex min-w-0 items-center gap-2.5 rounded-xl px-2.5 py-2 ${
        isWinner ? "bg-[color-mix(in_oklab,var(--comp-accent,var(--primary))_14%,transparent)]" : ""
      } ${isLoser ? "opacity-55" : ""}`}
    >
      <span className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-background/60 ring-1 ring-border/60">
        {teamCrest(teamId, 30)}
      </span>
      <span
        className={`min-w-0 flex-1 truncate text-sm ${isWinner ? "font-black" : "font-semibold"}`}
      >
        {teamName(teamId)}
        {mine && (
          <span className="ml-2 rounded-full bg-primary/15 px-1.5 py-0.5 text-[0.6rem] font-black uppercase tracking-wide text-primary">
            Tu club
          </span>
        )}
      </span>
      {isWinner && (
        <Check
          className="h-4 w-4 shrink-0 text-[var(--comp-accent,var(--primary))]"
          aria-label="Clasificado"
        />
      )}
      <span
        className={`min-w-7 shrink-0 text-right text-lg font-black tabular-nums ${
          isWinner ? "text-[var(--comp-accent,var(--primary))]" : "text-muted-foreground"
        }`}
      >
        {goals === null ? "–" : goals}
      </span>
    </div>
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
      <div className="mx-auto max-w-3xl rounded-2xl border border-border bg-card/50 p-5">
        <h2 className="text-lg font-black">Rondas clasificatorias</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          Esta temporada no hay rondas clasificatorias jugables de {competitionName}: los
          participantes de la fase de liga ya están definidos. Cuando la clasificación de la próxima
          temporada genere cruces, aparecerán aquí dentro de {competitionName}, con ida, vuelta,
          global y detalle de cada partido.
        </p>
      </div>
    );
  }

  const ties = buildQualifyingTies(qualifyingFixtures, save.myTeamId);
  const rounds = [...new Set(ties.map((tie) => tie.round))];
  const decided = ties.filter((tie) => tie.winnerId).length;
  const myTie = ties.find((tie) => tie.mine) ?? null;
  const myNext = myTie?.legs.find((fixture) => !fixture.result) ?? null;
  const myNextDue = Boolean(myNext?.date && currentDate && myNext.date <= currentDate);
  const myRival = myTie ? (myTie.homeId === save.myTeamId ? myTie.awayId : myTie.homeId) : null;
  const dates = qualifyingFixtures
    .map((fixture) => fixture.date)
    .filter((date): date is string => Boolean(date))
    .sort();

  return (
    <div className="mx-auto w-full max-w-6xl space-y-4">
      {/* Cabecera como la del cuadro de eliminatorias */}
      <section className="overflow-hidden rounded-2xl border border-border/70 bg-card/55 shadow-xl shadow-black/10 backdrop-blur-xl">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-4 py-4 md:px-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--comp-accent,var(--primary))]/30 bg-[var(--comp-accent,var(--primary))]/10 text-[var(--comp-accent,var(--primary))]">
              <Trophy className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-black tracking-wide text-foreground">
                Rondas clasificatorias
              </h2>
              <p className="text-xs text-muted-foreground">
                {competitionName} · Camino a la fase de liga
              </p>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5 text-[10px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
            <span className="rounded-full border border-border/70 bg-background/50 px-3 py-1">
              {ties.length} {ties.length === 1 ? "eliminatoria" : "eliminatorias"}
            </span>
            <span className="rounded-full border border-border/70 bg-background/50 px-3 py-1">
              {ties.length} {ties.length === 1 ? "plaza" : "plazas"} en juego
            </span>
            <span className="rounded-full border border-border/70 bg-background/50 px-3 py-1">
              Ida y vuelta
            </span>
            {decided > 0 && (
              <span className="rounded-full border border-border/70 bg-background/50 px-3 py-1">
                {decided}/{ties.length} decididas
              </span>
            )}
          </div>
        </div>

        {/* Camino: clasificatoria → fase de liga */}
        <div className="flex flex-wrap items-center gap-2 px-4 py-3 text-xs md:px-5">
          <span className="rounded-lg bg-[color-mix(in_oklab,var(--comp-accent,var(--primary))_16%,transparent)] px-2.5 py-1.5 font-black">
            {rounds.join(" · ")}
          </span>
          <ArrowRight className="h-4 w-4 shrink-0 text-[var(--comp-accent,var(--primary))]" />
          <span className="rounded-lg border border-border/70 bg-background/50 px-2.5 py-1.5 font-bold">
            Fase de liga · 36 equipos
          </span>
          {dates.length > 0 && (
            <span className="ml-auto flex items-center gap-1.5 text-muted-foreground">
              <CalendarDays className="h-3.5 w-3.5" />
              {formatDate(dates[0])} — {formatDate(dates[dates.length - 1])}
            </span>
          )}
          <p className="w-full text-muted-foreground">
            Cruces a doble partido por una plaza en la fase de liga de {competitionName}.{" "}
            {LOSER_TEXT[competition]} Pulsa un partido jugado para ver su ficha, igual que en las
            eliminatorias.
          </p>
        </div>

        {/* Camino del usuario */}
        {myTie && myRival && (
          <div
            data-qualifying-my-path
            className="flex flex-wrap items-center gap-3 border-t border-primary/30 bg-primary/10 px-4 py-3 md:px-5"
          >
            <span className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-background/60 ring-1 ring-primary/40">
              {teamCrest(myRival, 34)}
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-black">
                Tu camino: eliminatoria contra {teamName(myRival)}
              </p>
              <p className="text-xs text-muted-foreground">
                {myTie.winnerId === save.myTeamId
                  ? `Clasificado para la fase de liga de ${competitionName} (global ${myTie.aggregate?.home}–${myTie.aggregate?.away}).`
                  : myTie.winnerId
                    ? `${teamName(myTie.winnerId)} se llevó la plaza (global ${myTie.aggregate?.home}–${myTie.aggregate?.away}). ${LOSER_TEXT[competition]}`
                    : myTie.aggregate
                      ? `Global parcial ${myTie.aggregate.home}–${myTie.aggregate.away} a falta de la vuelta.`
                      : "A ida y vuelta por una plaza en la fase de liga."}
                {myNext && !myTie.winnerId ? ` Próximo partido: ${formatDate(myNext.date)}.` : ""}
              </p>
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
                className="flex shrink-0 items-center gap-2 rounded-lg bg-primary px-3 py-1.5 text-xs font-black text-primary-foreground transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                {myNextDue ? "Jugar mi partido en vivo" : `Mi partido: ${myNext.date}`}
              </button>
            )}
          </div>
        )}
      </section>

      {rounds.map((round) => (
        <section key={round} data-qualifying-round={round} className="space-y-3">
          <div className="flex items-center gap-2 px-1">
            <span className="text-[10px] font-black tabular-nums text-[var(--comp-accent,var(--primary))]">
              {String(rounds.indexOf(round) + 1).padStart(2, "0")}
            </span>
            <h3 className="text-xs font-extrabold uppercase tracking-wider">{round}</h3>
            <span className="text-[10px] text-muted-foreground">
              {ties.filter((tie) => tie.round === round).length} eliminatorias · ida y vuelta
            </span>
            <span className="h-px flex-1 bg-border/60" />
          </div>

          <div className="grid gap-3 lg:grid-cols-2">
            {ties
              .filter((tie) => tie.round === round)
              .map((tie) => (
                <article
                  key={tie.key}
                  data-qualifying-tie={tie.key}
                  data-mine={tie.mine || undefined}
                  className={`overflow-hidden rounded-2xl border bg-card/55 shadow-lg shadow-black/5 backdrop-blur-xl ${
                    tie.mine ? "border-primary/60 ring-1 ring-primary/30" : "border-border/70"
                  }`}
                >
                  <header className="flex flex-wrap items-center gap-2 border-b border-border/60 px-3.5 py-2.5">
                    <span className="text-[10px] font-black uppercase tracking-[0.16em] text-muted-foreground">
                      Eliminatoria {tie.index}
                    </span>
                    {tie.mine && (
                      <span className="rounded-full bg-primary/15 px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-primary">
                        Tu eliminatoria
                      </span>
                    )}
                    <span
                      className={`ml-auto rounded-full px-2.5 py-1 text-[11px] font-black ${
                        tie.winnerId
                          ? "bg-[color-mix(in_oklab,var(--comp-accent,var(--primary))_16%,transparent)] text-[var(--comp-accent,var(--primary))]"
                          : "bg-muted text-muted-foreground"
                      }`}
                    >
                      {tieStatus(tie)}
                      {tie.penalties ? ` · Pen. ${tie.penalties.home}-${tie.penalties.away}` : ""}
                    </span>
                  </header>

                  <div className="space-y-1 px-2.5 py-2.5">
                    <TeamRow
                      teamId={tie.homeId}
                      goals={tie.aggregate?.home ?? null}
                      isWinner={tie.winnerId === tie.homeId}
                      isLoser={Boolean(tie.winnerId && tie.winnerId !== tie.homeId)}
                      mine={tie.homeId === save.myTeamId}
                    />
                    <div className="mx-2 h-px bg-border/50" />
                    <TeamRow
                      teamId={tie.awayId}
                      goals={tie.aggregate?.away ?? null}
                      isWinner={tie.winnerId === tie.awayId}
                      isLoser={Boolean(tie.winnerId && tie.winnerId !== tie.awayId)}
                      mine={tie.awayId === save.myTeamId}
                    />
                    {tie.aggregate && (
                      <p className="px-2.5 pt-1 text-center text-[11px] font-bold tabular-nums text-muted-foreground">
                        Global {tie.aggregate.home}–{tie.aggregate.away}
                        {!tie.complete ? " (parcial)" : ""}
                      </p>
                    )}
                  </div>

                  <div className="divide-y divide-border/50 border-t border-border/60">
                    {tie.legs.map((fixture, position) => {
                      const played = Boolean(fixture.result);
                      return (
                        <button
                          key={fixture.id}
                          type="button"
                          data-qualifying-leg={fixture.id}
                          disabled={!played}
                          aria-disabled={!played}
                          aria-label={`${legLabel(fixture, position)}: ${teamName(fixture.homeId)} contra ${teamName(fixture.awayId)}. ${
                            played
                              ? "Ver ficha del partido"
                              : "Pendiente, no disponible hasta jugarse"
                          }`}
                          onClick={() => played && onOpenFixture(fixture)}
                          className={`flex w-full items-center gap-2.5 px-3.5 py-2.5 text-left text-sm transition ${
                            played
                              ? "hover:bg-[color-mix(in_oklab,var(--comp-accent,var(--primary))_8%,transparent)]"
                              : "cursor-not-allowed opacity-70"
                          }`}
                        >
                          <span className="w-12 shrink-0 text-[10px] font-black uppercase tracking-[0.14em] text-[var(--comp-accent,var(--primary))]">
                            {legLabel(fixture, position)}
                          </span>
                          <span className="flex min-w-0 flex-1 items-center justify-end gap-2">
                            <span className="truncate text-right font-semibold">
                              {teamName(fixture.homeId)}
                            </span>
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden">
                              {teamCrest(fixture.homeId, 22)}
                            </span>
                          </span>
                          <span className="min-w-14 shrink-0 rounded bg-muted px-2 py-1 text-center font-black tabular-nums">
                            {fixture.result
                              ? `${goalsFor(fixture, fixture.homeId)} – ${goalsFor(fixture, fixture.awayId)}`
                              : "vs"}
                          </span>
                          <span className="flex min-w-0 flex-1 items-center gap-2">
                            <span className="flex h-6 w-6 shrink-0 items-center justify-center overflow-hidden">
                              {teamCrest(fixture.awayId, 22)}
                            </span>
                            <span className="truncate font-semibold">
                              {teamName(fixture.awayId)}
                            </span>
                          </span>
                          <span className="hidden shrink-0 items-center gap-1 text-[11px] text-muted-foreground sm:flex">
                            {played ? "Ficha" : formatDate(fixture.date)}
                            {played && <ChevronRight className="h-3.5 w-3.5" />}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </article>
              ))}
          </div>
        </section>
      ))}
    </div>
  );
}
