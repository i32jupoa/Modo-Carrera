import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { ALL_LEAGUES, loadSave, SaveGame, getSortedStandings } from "@/lib/store";
import { LEAGUES, leagueDisplayName, type LeagueId } from "@/data/teams";
import { LeagueTable } from "@/components/LeagueTable";
import { getTeamFormsForCompetition } from "@/lib/teamForm";
import { LeagueLogo } from "@/components/LeagueLogo";
import type { ScheduleFixture } from "@/lib/leagueSchedule";
import { getSplitLeagueFormat } from "@/lib/leagueFormats/splitFormats";
import { getShortLeagueFormat } from "@/lib/leagueFormats/shortTournaments";
import { getMlsFormat, hasMlsFixtures } from "@/lib/leagueFormats/mlsFormat";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/standings")({
  // Permite llegar desde Equipos con ?league=...&highlight=teamId
  validateSearch: (search: Record<string, unknown>): { league?: string; highlight?: string } => ({
    league: typeof search.league === "string" ? search.league : "",
    highlight: typeof search.highlight === "string" ? search.highlight : "",
  }),
  component: StandingsPage,
});

function StandingsPage() {
  const navigate = useNavigate();
  const { league: leagueParam, highlight } = Route.useSearch();
  const [save, setSave] = useState<SaveGame | null>(null);
  const [viewLeague, setViewLeague] = useState<LeagueId>("laliga");

  useEffect(() => {
    const s = loadSave();
    if (!s) {
      // Sin partida: la raíz muestra NoSaveState (fase J), sin redirección silenciosa.
      return;
    }
    setSave(s);
    setViewLeague(leagueParam || s.myLeague);
  }, [navigate, leagueParam]);

  // Adaptador save.fixtures (homeId/result + metadatos de fase del split)
  // -> ScheduleFixture, que es lo que consume la API de clasificación.
  // Fuera playoffs de ascenso/descenso y el playoff europeo: no suman a la
  // tabla de liga.
  const leagueFixtures = useMemo<ScheduleFixture[]>(() => {
    if (!save) return [];
    return (save.fixtures[viewLeague] ?? [])
      .filter((f) => {
        const ext = f as typeof f & { countsForStandings?: boolean };
        return (
          f.competition === "league" && !f.promotionPlayoff && ext.countsForStandings !== false
        );
      })
      .map((f) => {
        const ext = f as typeof f & {
          phaseId?: string;
          phaseLabel?: string;
          groupId?: string;
          groupLabel?: string;
          countsForStandings?: boolean;
        };
        return {
          id: f.id,
          date: f.date ?? "",
          homeTeam: f.homeId,
          awayTeam: f.awayId,
          isPlayed: Boolean(f.result),
          homeScore: f.result?.homeGoals ?? null,
          awayScore: f.result?.awayGoals ?? null,
          competition: "Liga",
          matchday: f.matchday,
          round: f.round,
          phaseId: ext.phaseId,
          phaseLabel: ext.phaseLabel,
          groupId: ext.groupId,
          groupLabel: ext.groupLabel,
          countsForStandings: ext.countsForStandings,
        } as ScheduleFixture;
      });
  }, [save, viewLeague]);

  const formsByTeam = useMemo(
    () => (save ? getTeamFormsForCompetition(save, 5, "league") : new Map()),
    [save],
  );

  if (!save) return null;

  const standings = getSortedStandings(save, viewLeague);

  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <Link to="/season" className="text-sm text-muted-foreground hover:text-foreground">
            ← Temporada
          </Link>
          <h1 className="text-2xl font-black mt-2">Clasificación</h1>
          <p className="text-xs text-muted-foreground mt-1">
            {leagueDisplayName(viewLeague)}
            {(() => {
              // Jornadas reales del calendario guardado (los saves antiguos
              // conservan su formato; las partidas nuevas usan los topes C4a).
              const leagueSaveFixtures = save.fixtures[viewLeague] ?? [];
              const splitFormat = leagueSaveFixtures.some((f) => f.phaseId)
                ? getSplitLeagueFormat(viewLeague)
                : undefined;
              const shortFormat = leagueSaveFixtures.some(
                (f) => f.phaseId === "apertura" || f.phaseId === "clausura",
              )
                ? getShortLeagueFormat(viewLeague)
                : undefined;
              const mlsFormat = hasMlsFixtures(leagueSaveFixtures)
                ? getMlsFormat(viewLeague)
                : undefined;
              const rounds =
                splitFormat?.leagueRounds ??
                shortFormat?.totalRounds ??
                mlsFormat?.totalRounds ??
                Math.max(0, ...leagueSaveFixtures.map((f) => Number(f.matchday) || 0));
              return rounds > 0 ? ` · ${rounds} jornadas` : "";
            })()}{" "}
            · calculada en vivo desde los partidos jugados
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Select value={viewLeague} onValueChange={(value) => setViewLeague(value as LeagueId)}>
            <SelectTrigger className="w-[200px]">
              <SelectValue placeholder="Selecciona liga" />
            </SelectTrigger>
            <SelectContent>
              {ALL_LEAGUES.map((lg) => (
                <SelectItem key={lg} value={lg}>
                  <div className="flex items-center gap-2">
                    <LeagueLogo league={LEAGUES[lg].name} size="sm" />
                    <span>{LEAGUES[lg].name}</span>
                  </div>
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Link to="/fixtures" className="text-xs font-semibold text-primary hover:underline">
            Ver calendario de jornadas →
          </Link>
        </div>
      </div>

      <LeagueTable
        league={viewLeague}
        fixtures={leagueFixtures}
        teamIds={standings.map((s) => s.teamId)}
        myTeamId={save.myTeamId}
        highlightTeamId={highlight || undefined}
        formsByTeam={formsByTeam}
        save={save}
        fallbackRows={standings}
      />
    </div>
  );
}
