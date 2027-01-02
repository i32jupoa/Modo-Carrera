/**
 * Centro de Clubes: todas las ligas y clubes del juego. Dos vistas: el
 * explorador (país → liga → clubes) y la ficha de un club, con sus colores.
 */
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { ChevronLeft, Globe } from "lucide-react";
import { getAllTeams, LEAGUES, LEAGUES_BY_COUNTRY, teamById, type Team } from "@/data/teams";
import { usePlayersStore, type FcPlayer } from "@/store/playersStore";
import { loadSave, type SaveGame } from "@/lib/store";
import { clubSkin, clubsSkin } from "@/lib/competitionSkin";
import {
  ClubCrest,
  CompetitionHeader,
  CompetitionPage,
} from "@/components/competition/CompetitionUi";
import { PlayerDetailDialog } from "@/components/PlayerDetailDialogLazy";
import { ClubSearch } from "@/components/clubs/ClubSearch";
import { ClubView, type ClubTab } from "@/components/clubs/ClubView";
import { leagueInfo } from "@/components/clubs/clubUtils";
import { LeagueClubs, LeagueRail } from "@/components/clubs/LeagueExplorer";

export const Route = createFileRoute("/teams")({ component: TeamsPage });

function TeamsPage() {
  const [save, setSave] = useState<SaveGame | null>(null);
  const [league, setLeague] = useState("laliga");
  const [team, setTeam] = useState<Team | null>(null);
  const [tab, setTab] = useState<ClubTab>("club");
  const [player, setPlayer] = useState<string | null>(null);
  const [freeAgent, setFreeAgent] = useState<FcPlayer | null>(null);
  const playerStats = usePlayersStore((s) => s.stats);
  const myTeamId = usePlayersStore((s) => s.myTeamId);

  useEffect(() => {
    // Sin partida, la raíz ya muestra su aviso (NoSaveState).
    const loaded = loadSave();
    if (!loaded) return;
    setSave(loaded);
    setLeague(loaded.myLeague);
  }, []);

  if (!save) return null;

  const info = leagueInfo(league);
  const top = () => window.scrollTo({ top: 0 });
  const openLeague = (id: string) => {
    setLeague(id);
    setTeam(null);
  };
  const openTeam = (next: Team, options: { tab?: ClubTab; player?: string } = {}) => {
    setTeam(next);
    setLeague(next.league);
    setPlayer(options.player ?? null);
    if (options.tab) setTab(options.tab);
    top();
  };
  const search = (
    <ClubSearch
      onLeague={(id) => {
        openLeague(id);
        top();
      }}
      onTeam={(next) => openTeam(next, { tab: "club" })}
      onPlayer={(found, club) =>
        club ? openTeam(club, { tab: "plantilla", player: String(found.ID) }) : setFreeAgent(found)
      }
    />
  );

  return (
    <CompetitionPage skin={team ? clubSkin(team) : clubsSkin(info.parent, info.country)}>
      {team ? (
        <>
          <div className="cl-top">
            <button
              type="button"
              className="ct-btn ct-btn--ghost ct-btn--sm"
              onClick={() => {
                setTeam(null);
                top();
              }}
            >
              <ChevronLeft className="h-4 w-4" /> Centro de Clubes
            </button>
            {search}
          </div>
          <ClubView
            key={`${team.id}-${player ?? ""}`}
            save={save}
            team={team}
            tab={tab}
            onTab={setTab}
            initialPlayer={player}
            onOpenTeam={(next) => openTeam(next)}
          />
        </>
      ) : (
        <>
          <CompetitionHeader
            emblem={<Globe aria-hidden="true" className="h-11 w-11 text-[var(--ct-accent)]" />}
            eyebrow="Todo el fútbol de tu partida"
            title="Centro de Clubes"
            meta="Plantillas, tácticas, canteras y palmarés"
            stats={[
              { label: "Clubes", value: getAllTeams().length },
              { label: "Ligas", value: Object.keys(LEAGUES).length },
              { label: "Países", value: Object.keys(LEAGUES_BY_COUNTRY).length },
            ]}
            action={
              <button
                type="button"
                className="ct-btn ct-btn--ghost ct-btn--sm"
                onClick={() => openTeam(teamById(save.myTeamId), { tab: "club" })}
              >
                <ClubCrest id={save.myTeamId} size={18} /> Ver mi club
              </button>
            }
          />
          {search}
          <div className="cl-explorer">
            <LeagueRail save={save} value={league} onChange={openLeague} />
            <LeagueClubs
              key={league}
              save={save}
              leagueId={league}
              onOpen={(next) => openTeam(next, { tab: "club" })}
            />
          </div>
        </>
      )}

      <PlayerDetailDialog
        open={!!freeAgent}
        onClose={() => setFreeAgent(null)}
        player={freeAgent}
        team={null}
        clubLabel="Agente libre"
        stats={freeAgent ? playerStats[String(freeAgent.ID)] : undefined}
        privateMode={false}
        fixtures={[]}
        myTeamId={myTeamId}
        showMorale={false}
      />
    </CompetitionPage>
  );
}
