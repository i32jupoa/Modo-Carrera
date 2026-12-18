import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";

import { useState, useEffect } from "react";

import { ALL_LEAGUES, loadSave, SaveGame, getMatchdayFixtures } from "@/lib/store";

import { LEAGUES, leagueCountry, leagueDisplayName, teamById, type LeagueId } from "@/data/teams";

import { usePlayersStore } from "@/store/playersStore";

import { TeamLogo } from "@/components/TeamLogo";
import { LeagueLogo } from "@/components/LeagueLogo";
import { MatchStatsModal } from "@/components/MatchStatsModal";
import {
  LeaguePlayoffBracket,
  LeaguePlayoffMatchPreview,
  type PlayoffTieView,
} from "@/components/LeaguePlayoffBracket";
import { resolvePlayoffTieWinner } from "@/lib/season/promotionPlayoffs";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import { ChevronDown } from "lucide-react";
import type { Fixture } from "@/lib/season";

// Helper to get league name from league ID

function getLeagueName(leagueId: string): string {
  return LEAGUES[leagueId as LeagueId]?.name || leagueId;
}

// Helper to format cup result with extra time or penalties
function formatCupResult(result: any): string {
  if (!result) return "vs";

  const { homeGoals, awayGoals, extraTime, penalties } = result;

  if (penalties) {
    // Format: Argentina 3 (4) - (2) 3 Francia
    // The score shown is the result after 120 minutes (regular + extra time)
    const totalHome = homeGoals + (extraTime?.homeGoals || 0);
    const totalAway = awayGoals + (extraTime?.awayGoals || 0);
    return `${totalHome} (${penalties.homeGoals}) - (${penalties.awayGoals}) ${totalAway}`;
  } else if (extraTime) {
    // Only show (prórroga) if there's a winner after extra time (not tied)
    const totalHome = homeGoals + extraTime.homeGoals;
    const totalAway = awayGoals + extraTime.awayGoals;
    if (totalHome !== totalAway) {
      // Format: España 1 - 0 Países Bajos (prórroga)
      return `${totalHome} - ${totalAway} (prórroga)`;
    }
    // If still tied after extra time, don't show (prórroga) since it went to penalties
    return `${totalHome} - ${totalAway}`;
  }

  return `${homeGoals} - ${awayGoals}`;
}

export const Route = createFileRoute("/fixtures")({
  // Permite llegar desde Equipos con ?league=...&team=teamId
  validateSearch: (search: Record<string, unknown>): { league?: string; team?: string } => ({
    league: typeof search.league === "string" ? search.league : "",
    team: typeof search.team === "string" ? search.team : "",
  }),
  component: FixturesPage,
});

export function FixturesPage() {
  const navigate = useNavigate();

  const { league: leagueParam, team: focusTeam } = Route.useSearch();

  const [save, setSave] = useState<SaveGame | null>(null);

  const [league, setLeague] = useState<LeagueId>("laliga");

  const [viewMd, setViewMd] = useState(1);

  const [showPlayoffs, setShowPlayoffs] = useState(false);

  const [selectedFixture, setSelectedFixture] = useState<Fixture | null>(null);

  useEffect(() => {
    const s = loadSave();

    if (!s) {
      // Sin partida: la raíz muestra NoSaveState (fase J), sin redirección silenciosa.
      return;
    }

    const lg = (leagueParam || s.myLeague) as LeagueId;

    setSave(s);
    setLeague(lg);
    setViewMd(s.currentMatchday[lg] ?? 1);
    setShowPlayoffs(false);
  }, [navigate, leagueParam]);

  if (!save) return null;

  // La jornada visible siempre existe en la liga elegida: al pasar de
  // Hypermotion (42) a EA Sports (38) se acota a la última de destino, y
  // entrar con la liga terminada (currentMatchday = total + 1) tampoco
  // deja una jornada fantasma vacía. El máximo es el generado, no el
  // planificado: las fases futuras aún no tienen partidos que enseñar.
  const totalMd = Math.max(
    1,
    ...(save.fixtures[league] ?? []).map((fixture) => Number(fixture.matchday) || 0),
  );
  const effectiveViewMd = Math.min(Math.max(viewMd, 1), totalMd);

  const countryForLeague = leagueCountry(league);
  const leaguePlayoffFixtures = Object.values(save.cupFixtures ?? {})
    .filter((list): list is Fixture[] => Array.isArray(list))
    .flat()
    .filter(
      (fixture) =>
        Boolean(fixture.promotionPlayoff) && fixture.promotionPlayoff?.country === countryForLeague,
    );
  const fixtures = showPlayoffs
    ? leaguePlayoffFixtures
        .slice()
        .sort(
          (a, b) =>
            String(a.date ?? "").localeCompare(String(b.date ?? "")) || a.id.localeCompare(b.id),
        )
    : getMatchdayFixtures(save, league, effectiveViewMd);

  // Cuadro de playoffs (mismo que clasificación/Champions): eliminatorias
  // agrupadas por ronda con global y partidos clicables.
  const playoffTies: PlayoffTieView[] = (() => {
    const byTie = new Map<string, Fixture[]>();
    for (const fixture of leaguePlayoffFixtures) {
      const tieId = fixture.promotionPlayoff!.tieId;
      byTie.set(tieId, [...(byTie.get(tieId) ?? []), fixture]);
    }
    return [...byTie.entries()]
      .map(([tieId, tieFixtures]) => ({
        tieId,
        fixtures: tieFixtures
          .slice()
          .sort((a, b) => (a.promotionPlayoff?.leg ?? 1) - (b.promotionPlayoff?.leg ?? 1)),
        winnerId: resolvePlayoffTieWinner(tieFixtures as never),
        label: tieFixtures[0]?.round?.replace(/ · (Ida|Vuelta)$/, "") ?? "Playoff",
      }))
      .sort(
        (a, b) =>
          String(a.fixtures[0]?.date ?? "").localeCompare(String(b.fixtures[0]?.date ?? "")) ||
          a.tieId.localeCompare(b.tieId),
      );
  })();
  const formFixtures = [
    ...Object.values(save.fixtures ?? {})
      .filter(Array.isArray)
      .flat(),
    ...Object.values(save.cupFixtures ?? {})
      .filter(Array.isArray)
      .flat(),
  ] as Fixture[];
  // Eliminatoria del partido seleccionado (para global/serie en la previa).
  const selectedTie: PlayoffTieView | null = (() => {
    if (!selectedFixture) return null;
    const tieId = selectedFixture.leaguePlayoff?.tieId ?? selectedFixture.promotionPlayoff?.tieId;
    if (!tieId) return null;
    const tieFixtures = formFixtures
      .filter((f) => f.leaguePlayoff?.tieId === tieId || f.promotionPlayoff?.tieId === tieId)
      .sort(
        (a, b) =>
          (a.leaguePlayoff?.leg ?? a.promotionPlayoff?.leg ?? 1) -
          (b.leaguePlayoff?.leg ?? b.promotionPlayoff?.leg ?? 1),
      );
    if (tieFixtures.length === 0) return null;
    return {
      tieId,
      fixtures: tieFixtures,
      label:
        selectedFixture.phaseLabel ??
        selectedFixture.round?.replace(/ · (Ida|Vuelta)$/, "") ??
        "Playoff",
    };
  })();

  return (
    <div className="p-4 md:p-6 max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-6 flex-wrap gap-3">
        <Link to="/season" className="text-sm text-muted-foreground hover:text-foreground">
          ← Temporada
        </Link>
        <h1 className="text-2xl font-black tracking-tight">Jornadas</h1>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button className="bg-secondary border border-border rounded px-3 py-1.5 text-sm flex items-center gap-2 hover:border-primary/60 transition">
              <LeagueLogo
                league={leagueDisplayName(league)}
                size="sm"
                fallback={<span className="text-xs">{LEAGUES[league]?.flag ?? "⚽"}</span>}
              />
              {leagueDisplayName(league)}
              <ChevronDown className="w-3 h-3" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            {ALL_LEAGUES.map((lg) => (
              <DropdownMenuItem
                key={lg}
                onClick={() => {
                  setLeague(lg);
                  setShowPlayoffs(false);
                }}
                className="flex items-center gap-2"
              >
                <LeagueLogo
                  league={LEAGUES[lg].name}
                  size="sm"
                  fallback={<span className="text-xs">{LEAGUES[lg].flag}</span>}
                />
                {LEAGUES[lg].name}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
        <div className="flex items-center gap-2">
          {!showPlayoffs ? (
            <>
              <button
                onClick={() => setViewMd(Math.max(1, effectiveViewMd - 1))}
                disabled={effectiveViewMd <= 1}
                className="px-3 py-1.5 rounded bg-card border border-border text-sm disabled:opacity-30"
              >
                ←
              </button>
              <h2 className="text-xl md:text-2xl font-bold">
                Jornada {effectiveViewMd}{" "}
                <span className="text-muted-foreground text-base font-normal">/ {totalMd}</span>
              </h2>
              <button
                onClick={() => setViewMd(Math.min(totalMd, effectiveViewMd + 1))}
                disabled={effectiveViewMd >= totalMd}
                className="px-3 py-1.5 rounded bg-card border border-border text-sm disabled:opacity-30"
              >
                →
              </button>
            </>
          ) : (
            <h2 className="text-xl md:text-2xl font-bold">Playoffs de ascenso y permanencia</h2>
          )}
        </div>
        {leaguePlayoffFixtures.length > 0 && (
          <button
            onClick={() => setShowPlayoffs((value) => !value)}
            className={`px-3 py-1.5 rounded border text-sm transition ${showPlayoffs ? "bg-primary text-primary-foreground border-primary" : "bg-card border-border hover:border-primary/50"}`}
          >
            {showPlayoffs ? "Volver a jornadas de liga" : "Ver playoffs"}
          </button>
        )}
      </div>

      {showPlayoffs ? (
        fixtures.length === 0 ? (
          <div className="panel px-5 py-10 text-center text-sm text-muted-foreground">
            Todavía no se han generado partidos de playoff para esta liga.
          </div>
        ) : (
          <LeaguePlayoffBracket
            ties={playoffTies}
            myTeamId={save.myTeamId}
            formFixtures={formFixtures}
          />
        )
      ) : (
        <div className="panel divide-y divide-border/40">
          {[...fixtures]
            .sort((a, b) => {
              const aMine = a.homeId === save.myTeamId || a.awayId === save.myTeamId;
              const bMine = b.homeId === save.myTeamId || b.awayId === save.myTeamId;
              return aMine === bMine ? 0 : aMine ? -1 : 1;
            })
            .map((f) => {
              const home = teamById(f.homeId);

              const away = teamById(f.awayId);

              const isMine = f.homeId === save.myTeamId || f.awayId === save.myTeamId;

              const isFocus =
                !!focusTeam && (f.homeId === focusTeam || f.awayId === focusTeam) && !isMine;

              const isHome = f.homeId === save.myTeamId;

              return (
                <div
                  key={f.id}
                  className={`grid grid-cols-[1fr_auto_1fr] items-center gap-4 px-5 py-3 cursor-pointer hover:bg-accent/20 transition ${isMine ? "bg-primary/10 border-l-4 border-primary ring-1 ring-inset ring-primary/20" : isFocus ? "bg-accent/10 ring-1 ring-inset ring-accent/40" : ""}`}
                  onClick={() => setSelectedFixture(f)}
                  role="button"
                  tabIndex={0}
                  onKeyDown={(event) => {
                    if (event.key === "Enter" || event.key === " ") {
                      event.preventDefault();
                      setSelectedFixture(f);
                    }
                  }}
                  aria-label={`${home.name} contra ${away.name}${f.result ? ". Ver detalle" : ". Ver previa"}`}
                >
                  <div className="flex items-center gap-3 justify-end min-w-0">
                    <span
                      className={`font-semibold truncate ${isMine && f.homeId === save.myTeamId ? "text-primary" : ""}`}
                    >
                      {home.name}
                    </span>

                    <TeamLogo
                      teamName={home.name}
                      leagueName={getLeagueName(home.league)}
                      size={30}
                    />
                  </div>

                  <div className="flex min-w-[70px] flex-col items-center text-center">
                    {isMine && (
                      <span className="mb-1 rounded-full border border-primary/40 bg-primary/15 px-2 py-0.5 text-[0.55rem] font-black uppercase tracking-wider text-primary">
                        Tu partido
                      </span>
                    )}
                    {f.promotionPlayoff && (
                      <span className="mb-1 max-w-[220px] text-[10px] leading-tight text-muted-foreground">
                        {f.round} · {f.date}
                      </span>
                    )}
                    {!f.promotionPlayoff && f.phaseId && f.phaseId !== "regular" && (
                      <span className="mb-1 max-w-[220px] text-[10px] leading-tight text-muted-foreground">
                        {f.phaseLabel}
                      </span>
                    )}
                    <div className="scoreline text-lg font-bold">
                      {f.competition === "cup" ? (
                        formatCupResult(f.result)
                      ) : f.result ? (
                        `${f.result.homeGoals} - ${f.result.awayGoals}`
                      ) : (
                        <span className="text-muted-foreground text-sm font-normal">vs</span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 min-w-0">
                    <TeamLogo
                      teamName={away.name}
                      leagueName={getLeagueName(away.league)}
                      size={30}
                    />

                    <span
                      className={`font-semibold truncate ${isMine && f.awayId === save.myTeamId ? "text-primary" : ""}`}
                    >
                      {away.name}
                    </span>
                  </div>
                </div>
              );
            })}
        </div>
      )}

      {selectedFixture?.result ? (
        <MatchStatsModal fixture={selectedFixture} onClose={() => setSelectedFixture(null)} />
      ) : (
        <LeaguePlayoffMatchPreview
          fixture={selectedFixture}
          tie={selectedTie}
          formFixtures={formFixtures}
          myTeamId={save.myTeamId}
          onClose={() => setSelectedFixture(null)}
        />
      )}
    </div>
  );
}
