/**
 * Estadísticas de equipo: resultados, juego y jugadores de tu club en la
 * temporada. Los cálculos de partidos viven en lib/teamSeasonStats.
 */
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { BarChart3, ListOrdered, Medal, Users } from "lucide-react";
import { teamById } from "@/data/teams";
import { loadSave, type SaveGame } from "@/lib/store";
import { TEAM_STATS_SKIN } from "@/lib/competitionSkin";
import { teamMatches, teamRecord, type Venue } from "@/lib/teamSeasonStats";
import type { Fixture } from "@/lib/season";
import { usePlayersStore } from "@/store/playersStore";
import { clubMatches, leagueInfo } from "@/components/clubs/clubUtils";
import { ClubSquad } from "@/components/clubs/ClubSquad";
import { useClubSquad } from "@/components/clubs/useClubSquad";
import {
  ClubCrest,
  CompetitionHeader,
  CompetitionPage,
  CompetitionTabs,
} from "@/components/competition/CompetitionUi";
import { MatchStatsModal } from "@/components/MatchStatsModal";
import { PlayerDetailDialog } from "@/components/PlayerDetailDialogLazy";
import { PlayersLoading, usePlayersReady } from "@/components/PlayersLoading";
import {
  LeadersPanel,
  MatchFilters,
  PlayPanel,
  ResultsPanel,
} from "@/components/teamstats/TeamPanels";

export const Route = createFileRoute("/team-stats")({ component: TeamStatsPage });

const TABS = [
  { value: "resultados", label: "Resultados", icon: ListOrdered },
  { value: "juego", label: "Juego", icon: BarChart3 },
  { value: "jugadores", label: "Jugadores", icon: Users },
  { value: "lideres", label: "Líderes", icon: Medal },
] as const;
type Tab = (typeof TABS)[number]["value"];

function TeamStatsPage() {
  const { ready } = usePlayersReady();
  const currentDate = usePlayersStore((s) => s.currentDate);
  const [save, setSave] = useState<SaveGame | null>(null);

  useEffect(() => {
    // Sin partida, la raíz ya muestra su aviso (NoSaveState).
    const loaded = loadSave();
    if (loaded) setSave(loaded);
  }, [currentDate]);

  if (!save || !ready) return <PlayersLoading message="Cargando estadísticas de equipo…" />;
  return <TeamStats save={save} />;
}

function TeamStats({ save }: { save: SaveGame }) {
  const team = teamById(save.myTeamId);
  const league = leagueInfo(save.myLeague);
  const playerStats = usePlayersStore((s) => s.stats);
  const [tab, setTab] = useState<Tab>("resultados");
  const [competition, setCompetition] = useState<string | null>(null);
  const [venue, setVenue] = useState<Venue | null>(null);
  const [fixture, setFixture] = useState<Fixture | null>(null);
  const [player, setPlayer] = useState<{ id: string; ids: string[] } | null>(null);
  const { squad, rows } = useClubSquad(save, save.myTeamId);
  const matches = useMemo(
    () => teamMatches(clubMatches(save, teamById(save.myTeamId)).played, save.myTeamId),
    [save],
  );
  const filtered = useMemo(
    () =>
      matches.filter(
        (match) =>
          (!competition || match.competition === competition) &&
          (!venue || match.home === (venue === "home")),
      ),
    [matches, competition, venue],
  );

  const record = teamRecord(matches);
  const rated = rows.filter((row) => row.apps > 0 && row.rating > 0);
  const apps = rated.reduce((sum, row) => sum + row.apps, 0);
  const rating = apps ? rated.reduce((sum, row) => sum + row.rating * row.apps, 0) / apps : 0;

  const openPlayer = (id: string, ids: string[]) => setPlayer({ id, ids });
  const selected = player ? squad.find((item) => String(item.ID) === player.id) : undefined;
  const place = player ? player.ids.indexOf(player.id) : -1;
  const step = (delta: number) => {
    const next = player?.ids[place + delta];
    return next ? () => setPlayer({ id: next, ids: player!.ids }) : undefined;
  };

  return (
    <CompetitionPage skin={TEAM_STATS_SKIN}>
      <CompetitionHeader
        emblem={<ClubCrest id={team.id} size={72} />}
        eyebrow={`${team.name} · ${league.name}`}
        title="Estadísticas de equipo"
        meta={`Temporada ${save.season} · todas las competiciones`}
        stats={[
          { label: "Partidos", value: record.played },
          {
            label: "Victorias",
            value: record.won,
            tone: "accent",
            hint: `${record.won} victorias, ${record.drawn} empates y ${record.lost} derrotas`,
          },
          { label: "Goles", value: record.goalsFor },
          { label: "Encajados", value: record.goalsAgainst },
          { label: "A cero", value: record.cleanSheets, hint: "Partidos sin encajar" },
          {
            label: "Nota media",
            value: rating ? rating.toFixed(2).replace(".", ",") : "—",
            hint: "De los jugadores de la plantilla, por partido jugado",
          },
        ]}
      />
      <CompetitionTabs
        label="Secciones de Estadísticas de equipo"
        value={tab}
        onChange={setTab}
        tabs={[...TABS]}
      />

      {(tab === "resultados" || tab === "juego") && (
        <MatchFilters
          matches={matches}
          competition={competition}
          onCompetition={setCompetition}
          venue={venue}
          onVenue={setVenue}
        />
      )}
      {tab === "resultados" && (
        <ResultsPanel matches={filtered} myTeamId={save.myTeamId} onOpenMatch={setFixture} />
      )}
      {tab === "juego" && <PlayPanel matches={filtered} save={save} venue={venue} />}
      {tab === "jugadores" && <ClubSquad statsOnly rows={rows} onOpen={openPlayer} />}
      {tab === "lideres" && <LeadersPanel rows={rows} onOpen={openPlayer} />}

      <MatchStatsModal fixture={fixture} onClose={() => setFixture(null)} />
      <PlayerDetailDialog
        open={!!selected}
        onClose={() => setPlayer(null)}
        player={selected ?? null}
        team={team}
        stats={selected ? playerStats[String(selected.ID)] : undefined}
        privateMode={false}
        fixtures={[]}
        myTeamId={save.myTeamId}
        showMorale={false}
        onPrev={step(-1)}
        onNext={step(1)}
        navLabel={place >= 0 ? `${place + 1} de ${player!.ids.length}` : undefined}
      />
    </CompetitionPage>
  );
}
