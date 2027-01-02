import { createFileRoute, useNavigate, Link } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { CalendarDays, ChartNoAxesColumn, Target, Trophy } from "lucide-react";
import { ALL_LEAGUES, loadSave, SaveGame, getSortedStandings } from "@/lib/store";
import { LEAGUES, leagueDisplayName, type LeagueId } from "@/data/teams";
import { LeagueTable } from "@/components/LeagueTable";
import { getTeamFormsForCompetition } from "@/lib/teamForm";
import { LeagueLogo } from "@/components/LeagueLogo";
import { CentralCard } from "@/components/central/CentralCard";
import {
  clubName,
  CompetitionHeader,
  CompetitionPage,
  FactList,
  ScorersCard,
  type ScorerLine,
} from "@/components/competition/CompetitionUi";
import { usePlayersReady } from "@/components/PlayersLoading";
import { competitionSkin } from "@/lib/competitionSkin";
import { selectTopScorers } from "@/store/playersStore";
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

  const { ready: playersReady } = usePlayersReady();
  const scorers = useMemo<ScorerLine[]>(
    () =>
      save && playersReady
        ? selectTopScorers(viewLeague, 5, "league").map((player) => ({
            playerId: String(player.id),
            playerName: player.name,
            teamId: player.teamId,
            goals: player.goals ?? 0,
            assists: player.assists ?? 0,
          }))
        : [],
    [save, playersReady, viewLeague],
  );

  if (!save) return null;

  const standings = getSortedStandings(save, viewLeague);

  // Jornadas reales del calendario guardado (los saves antiguos conservan su
  // formato; las partidas nuevas usan los topes C4a).
  const leagueSaveFixtures = save.fixtures[viewLeague] ?? [];
  const splitFormat = leagueSaveFixtures.some((f) => f.phaseId)
    ? getSplitLeagueFormat(viewLeague)
    : undefined;
  const shortFormat = leagueSaveFixtures.some(
    (f) => f.phaseId === "apertura" || f.phaseId === "clausura",
  )
    ? getShortLeagueFormat(viewLeague)
    : undefined;
  const mlsFormat = hasMlsFixtures(leagueSaveFixtures) ? getMlsFormat(viewLeague) : undefined;
  const rounds =
    splitFormat?.leagueRounds ??
    shortFormat?.totalRounds ??
    mlsFormat?.totalRounds ??
    Math.max(0, ...leagueSaveFixtures.map((f) => Number(f.matchday) || 0));

  const country = LEAGUES[viewLeague]?.country ?? null;
  const leader = standings[0];
  const hasPlayed = standings.some((row) => row.played > 0);
  const matchesPlayed = standings.reduce((sum, row) => sum + row.played, 0) / 2;
  const goals = standings.reduce((sum, row) => sum + row.gf, 0);
  const currentRound = Math.max(0, ...standings.map((row) => row.played));
  const bestBy = (score: (row: (typeof standings)[number]) => number) =>
    standings.reduce((best, row) => (score(row) > score(best) ? row : best), standings[0]);
  const attack = hasPlayed ? bestBy((row) => row.gf) : null;
  const defense = hasPlayed ? bestBy((row) => -row.ga) : null;
  const mostWins = hasPlayed ? bestBy((row) => row.won) : null;

  const myIndex = standings.findIndex((row) => row.teamId === save.myTeamId);
  const myRow = myIndex >= 0 ? standings[myIndex] : undefined;
  const gap = myRow && leader ? leader.points - myRow.points : 0;
  const chaser = myIndex === 0 ? standings[1] : undefined;

  return (
    <CompetitionPage skin={competitionSkin("league", { league: viewLeague, country })}>
      <CompetitionHeader
        plate="light"
        emblem={
          <LeagueLogo
            key={viewLeague}
            league={LEAGUES[viewLeague]?.name ?? ""}
            size="lg"
            fallback={<Trophy aria-hidden="true" />}
          />
        }
        eyebrow="Clasificación"
        title={leagueDisplayName(viewLeague)}
        status={rounds > 0 ? `Jornada ${Math.min(currentRound, rounds)} de ${rounds}` : undefined}
        meta={[country, `Temporada ${save.season}`].filter(Boolean).join(" · ")}
        action={
          <Select value={viewLeague} onValueChange={(value) => setViewLeague(value as LeagueId)}>
            <SelectTrigger className="cp-select" aria-label="Cambiar de liga">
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
        }
        stats={[
          { label: "Equipos", value: standings.length },
          { label: "Partidos", value: Math.round(matchesPlayed) },
          { label: "Goles", value: goals, tone: "accent" },
          {
            label: "Por partido",
            value: matchesPlayed
              ? (goals / matchesPlayed).toLocaleString("es-ES", { maximumFractionDigits: 2 })
              : "—",
            hint: "Media de goles por partido",
          },
        ]}
        club={
          myRow
            ? {
                teamId: save.myTeamId,
                label: "Tu equipo",
                value: hasPlayed ? `${myIndex + 1}.º con ${myRow.points} puntos` : "Sin debutar",
                detail: !hasPlayed
                  ? undefined
                  : myIndex > 0
                    ? `A ${gap} ${gap === 1 ? "punto" : "puntos"} del líder`
                    : chaser
                      ? `Líder con ${myRow.points - chaser.points} de ventaja`
                      : undefined,
              }
            : {
                teamId: save.myTeamId,
                label: "Tu equipo",
                value: "Juega en otra liga",
                out: true,
              }
        }
      />

      <div className="cp-layout" data-side="">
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
        <aside className="cp-side">
          <ScorersCard
            icon={Target}
            title="Máximos goleadores"
            rows={scorers}
            myTeamId={save.myTeamId}
            emptyText="Aún no hay goles registrados en esta liga."
          />
          <CentralCard icon={ChartNoAxesColumn} title="Lo mejor de la liga">
            {leader && attack && defense && mostWins ? (
              <FactList
                facts={[
                  { label: "Líder", value: clubName(leader.teamId), teamId: leader.teamId },
                  {
                    label: "Más goles",
                    value: `${clubName(attack.teamId)} (${attack.gf})`,
                    teamId: attack.teamId,
                  },
                  {
                    label: "Menos encajados",
                    value: `${clubName(defense.teamId)} (${defense.ga})`,
                    teamId: defense.teamId,
                  },
                  {
                    label: "Más victorias",
                    value: `${clubName(mostWins.teamId)} (${mostWins.won})`,
                    teamId: mostWins.teamId,
                  },
                ]}
              />
            ) : (
              <p className="text-sm text-muted-foreground">
                Los datos aparecerán tras la primera jornada.
              </p>
            )}
          </CentralCard>
          <Link to="/fixtures" className="ct-btn ct-btn--ghost">
            <CalendarDays className="h-4 w-4" aria-hidden="true" /> Ver las jornadas
          </Link>
        </aside>
      </div>
    </CompetitionPage>
  );
}
