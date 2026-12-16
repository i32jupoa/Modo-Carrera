import { Play } from "lucide-react";
import { useNavigate } from "@tanstack/react-router";
import { teamById } from "@/data/teams";
import type { Fixture } from "@/lib/season";
import type { SaveGame } from "@/lib/store";
import { getCeremonyReveal, type DrawCeremonyKey } from "@/lib/drawCeremonies";
import { getSeasonStartYear } from "@/lib/season/calendarFactory";
import { PreDrawPanel } from "@/components/PreDrawPanel";

function teamName(id: string): string {
  try {
    return teamById(id).name;
  } catch {
    return id;
  }
}

export function QualifyingRounds({
  save,
  competition,
  competitionName,
  currentDate,
  onOpenFixture,
}: {
  save: SaveGame;
  competition: "ucl" | "uel" | "uecl";
  competitionName: string;
  currentDate: string;
  onOpenFixture: (fixture: Fixture) => void;
}) {
  const navigate = useNavigate();
  const qualifyingFixtures = (save.faseL?.fixtures ?? [])
    .filter(
      (fixture) =>
        fixture.faseLKind === "qualifying" && fixture.europeanCompetition === competition,
    )
    .sort((a, b) => String(a.date).localeCompare(String(b.date)) || a.id.localeCompare(b.id));
  const ties = new Map<string, Fixture[]>();
  for (const fixture of qualifyingFixtures) {
    const key = [fixture.homeId, fixture.awayId].sort().join("|");
    ties.set(key, [...(ties.get(key) ?? []), fixture]);
  }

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

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <div>
        <h2 className="text-lg font-black">Rondas clasificatorias</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Cruces a doble partido por una plaza en la fase de liga de {competitionName}. Los
          perdedores caen a la competición europea inferior cuando corresponde.
        </p>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {[...ties.values()].map((legs) => {
          const first = legs[0];
          const second = legs[1];
          const aggregate =
            first?.result && second?.result
              ? {
                  home: first.result.homeGoals + second.result.awayGoals,
                  away: first.result.awayGoals + second.result.homeGoals,
                }
              : null;
          const mine = legs.some(
            (fixture) => fixture.homeId === save.myTeamId || fixture.awayId === save.myTeamId,
          );
          const myNext = legs.find(
            (fixture) =>
              !fixture.result &&
              (fixture.homeId === save.myTeamId || fixture.awayId === save.myTeamId),
          );
          const myNextDue = Boolean(myNext?.date && currentDate && myNext.date <= currentDate);
          return (
            <section
              key={first.id}
              className={`rounded-2xl border bg-card/50 p-4 ${mine ? "border-primary/60" : "border-border"}`}
            >
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="font-black">
                  {teamName(first.homeId)} – {teamName(first.awayId)}
                </h3>
                {aggregate && (
                  <span className="ml-auto rounded-full bg-primary/15 px-2.5 py-1 text-xs font-black text-primary">
                    Global {aggregate.home}–{aggregate.away}
                  </span>
                )}
              </div>
              <div className="mt-3 divide-y divide-border rounded-xl border border-border">
                {legs.map((fixture) => (
                  <button
                    key={fixture.id}
                    type="button"
                    onClick={() => onOpenFixture(fixture)}
                    className="flex w-full items-center gap-3 px-3 py-2.5 text-left text-sm transition hover:bg-muted/30"
                  >
                    <span className="min-w-0 flex-1 truncate font-semibold">
                      {teamName(fixture.homeId)}
                    </span>
                    <span className="shrink-0 rounded bg-muted px-2 py-1 font-black tabular-nums">
                      {fixture.result
                        ? `${fixture.result.homeGoals} – ${fixture.result.awayGoals}`
                        : "vs"}
                    </span>
                    <span className="min-w-0 flex-1 truncate text-right font-semibold">
                      {teamName(fixture.awayId)}
                    </span>
                    <span className="hidden shrink-0 text-xs text-muted-foreground sm:block">
                      {fixture.round} · {fixture.date}
                    </span>
                  </button>
                ))}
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
                  className="mt-3 flex items-center gap-2 rounded-lg bg-primary px-3 py-1.5 text-xs font-black text-primary-foreground transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  <Play className="h-3.5 w-3.5" />
                  {myNextDue ? "Jugar mi partido en vivo" : `Mi partido: ${myNext.date}`}
                </button>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
