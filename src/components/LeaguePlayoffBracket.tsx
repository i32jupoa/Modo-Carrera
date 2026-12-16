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
import { CalendarDays, Eye, Play, Trophy } from "lucide-react";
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

function TieMatchButton({
  fixture,
  tie,
  myTeamId,
  onOpen,
}: {
  fixture: Fixture;
  tie: PlayoffTieView;
  myTeamId?: string;
  onOpen: (fixture: Fixture, tie: PlayoffTieView) => void;
}) {
  const result = fixture.result;
  const mine = fixture.homeId === myTeamId || fixture.awayId === myTeamId;
  const totalHome = result ? result.homeGoals + (result.extraTime?.homeGoals ?? 0) : 0;
  const totalAway = result ? result.awayGoals + (result.extraTime?.awayGoals ?? 0) : 0;
  const scorers = result ? matchScorers(fixture) : { home: [], away: [] };

  const side = (teamId: string, won: boolean, align: "left" | "right") => (
    <span
      className={`flex min-w-0 items-center gap-2 ${align === "right" ? "flex-row-reverse text-right" : ""}`}
    >
      <TeamLogo teamName={teamName(teamId)} leagueName={leagueNameOf(teamId)} size={28} />
      <span
        className={`truncate text-sm ${
          won ? "font-black" : result ? "font-medium text-muted-foreground" : "font-semibold"
        } ${teamId === myTeamId ? "text-primary" : ""}`}
      >
        {teamName(teamId)}
      </span>
    </span>
  );

  return (
    <button
      type="button"
      onClick={() => onOpen(fixture, tie)}
      aria-label={`${teamName(fixture.homeId)} contra ${teamName(fixture.awayId)}${
        result ? `, ${totalHome} a ${totalAway}. Ver detalle` : ". Ver previa"
      }`}
      className={`group w-full rounded-xl border bg-card/60 p-3 text-left transition hover:bg-card ${
        mine ? "border-primary/60" : "border-border/70"
      }`}
      style={mine ? { boxShadow: "inset 3px 0 0 var(--primary)" } : undefined}
    >
      <span className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.65rem] font-bold uppercase tracking-wide text-muted-foreground">
        <span className="text-primary">{playoffLegLabel(fixture, tie.fixtures)}</span>
        <span className="font-medium normal-case tracking-normal">
          {formatContinentalDate(fixture.date)}
        </span>
        {mine && (
          <span className="rounded-full border border-primary/40 bg-primary/15 px-2 py-0.5 text-[0.55rem] font-black uppercase tracking-wider text-primary">
            Tu partido
          </span>
        )}
        <span className="ml-auto flex items-center gap-1 font-semibold normal-case tracking-normal opacity-0 transition group-hover:opacity-100">
          <Eye className="h-3.5 w-3.5" /> {result ? "Detalle" : "Previa"}
        </span>
      </span>
      <span className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2">
        {side(fixture.homeId, !!result && totalHome > totalAway, "right")}
        <span className="shrink-0 rounded-lg bg-primary/10 px-2.5 py-1 text-center text-lg font-black tabular-nums">
          {result ? `${totalHome} – ${totalAway}` : "vs"}
        </span>
        {side(fixture.awayId, !!result && totalAway > totalHome, "left")}
      </span>
      {result?.extraTime && (
        <span className="mt-1 block text-center text-[0.65rem] font-bold text-muted-foreground">
          Tras prórroga ({result.homeGoals}–{result.awayGoals} en 90')
        </span>
      )}
      {result?.penalties && (
        <span className="mt-1 block text-center text-[0.65rem] font-bold text-muted-foreground">
          Penaltis: {result.penalties.homeGoals}–{result.penalties.awayGoals}
        </span>
      )}
      {result && (scorers.home.length > 0 || scorers.away.length > 0) && (
        <span className="mt-2 grid grid-cols-2 gap-2 border-t border-border/50 pt-2 text-[0.68rem] leading-relaxed text-muted-foreground">
          <span className="text-right">{scorers.home.join(" · ") || "—"}</span>
          <span>{scorers.away.join(" · ") || "—"}</span>
        </span>
      )}
    </button>
  );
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
 * Cuadro completo: eliminatorias agrupadas por ronda, en tarjetas
 * legibles, con detalle Champions para los jugados y previa para los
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

  if (ties.length === 0) {
    return (
      <p className="px-4 py-6 text-center text-sm text-muted-foreground">
        Todavía no se han generado eliminatorias de playoff.
      </p>
    );
  }

  return (
    <div className="space-y-5" aria-label="Eliminatorias de playoff">
      {rounds.map(([label, roundTies]) => (
        <section key={label} aria-label={label}>
          <h3 className="mb-2 flex items-center gap-2 text-[0.68rem] font-black uppercase tracking-wider text-muted-foreground">
            <Trophy className="h-3.5 w-3.5 text-primary" />
            {label}
          </h3>
          <div className="grid gap-3 lg:grid-cols-2">
            {roundTies.map((tie) => {
              const first = tie.fixtures[0];
              const score = playoffTieScore(tie);
              const penalties = tie.fixtures[tie.fixtures.length - 1]?.result?.penalties;
              const mine = first && (first.homeId === myTeamId || first.awayId === myTeamId);
              return (
                <article
                  key={tie.tieId}
                  className={`rounded-2xl border bg-muted/10 p-3 ${
                    mine ? "border-primary/50" : "border-border/60"
                  }`}
                >
                  {first && (
                    <header className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <span className="flex min-w-0 items-center gap-2 text-sm font-bold">
                        <TeamLogo
                          teamName={teamName(first.homeId)}
                          leagueName={leagueNameOf(first.homeId)}
                          size={24}
                        />
                        <span
                          className={
                            tie.winnerId === first.homeId ? "font-black text-emerald-300" : ""
                          }
                        >
                          {teamName(first.homeId)}
                        </span>
                        <span className="font-black tabular-nums">
                          {score.played ? `${score.a} – ${score.b}` : "vs"}
                        </span>
                        <span
                          className={
                            tie.winnerId === first.awayId ? "font-black text-emerald-300" : ""
                          }
                        >
                          {teamName(first.awayId)}
                        </span>
                        <TeamLogo
                          teamName={teamName(first.awayId)}
                          leagueName={leagueNameOf(first.awayId)}
                          size={24}
                        />
                      </span>
                      <span className="text-[0.62rem] font-bold uppercase tracking-wider text-muted-foreground">
                        {isMlsTie(tie)
                          ? tie.fixtures.length > 1
                            ? "Serie al mejor de 3"
                            : "Partido único"
                          : tie.fixtures.length > 1
                            ? "Global · ida y vuelta"
                            : "Partido único"}
                        {penalties && tie.winnerId
                          ? ` · pen. ${penalties.homeGoals}-${penalties.awayGoals}`
                          : ""}
                      </span>
                    </header>
                  )}
                  <div className="space-y-2">
                    {tie.fixtures.map((fixture) => (
                      <TieMatchButton
                        key={fixture.id}
                        fixture={fixture}
                        tie={tie}
                        myTeamId={myTeamId}
                        onOpen={(f, t) => setSelected({ fixture: f, tie: t })}
                      />
                    ))}
                  </div>
                  {tie.winnerId && (
                    <p className="mt-2 flex items-center gap-1.5 text-xs font-black text-emerald-300">
                      <Trophy className="h-3.5 w-3.5" />
                      Pasa {teamName(tie.winnerId)}
                    </p>
                  )}
                </article>
              );
            })}
          </div>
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
