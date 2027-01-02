/**
 * Lesiones: la enfermería de tu equipo, el historial de la temporada y las
 * bajas del resto de clubes.
 */
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import { Globe, History, Stethoscope } from "lucide-react";
import { LEAGUES, teamById, type LeagueId } from "@/data/teams";
import { getMyUpcomingFixturesAny, loadSave, type SaveGame } from "@/lib/store";
import { competitionSkin, INJURIES_SKIN } from "@/lib/competitionSkin";
import { seasonInjuries } from "@/lib/injuryReport";
import { teamMatches } from "@/lib/teamSeasonStats";
import { resolveCurrentPlayerClub } from "@/lib/playerClub";
import type { Fixture } from "@/lib/season";
import {
  dynamicFcPlayerById,
  fcPlayerById,
  injuryRemainingDays,
  selectInjuredPlayers,
  usePlayersStore,
} from "@/store/playersStore";
import { clubMatches } from "@/components/clubs/clubUtils";
import {
  ClubCrest,
  CompetitionHeader,
  CompetitionPage,
  CompetitionTabs,
} from "@/components/competition/CompetitionUi";
import { shortDate } from "@/components/competition/FixtureRow";
import { MatchStatsModal } from "@/components/MatchStatsModal";
import { PlayerDetailDialog } from "@/components/PlayerDetailDialogLazy";
import { PlayersLoading, usePlayersReady } from "@/components/PlayersLoading";
import {
  InjuryHistory,
  MyInjuries,
  totalDaysOut,
  withDates,
  WorldInjuries,
} from "@/components/injuries/InjuryPanels";

export const Route = createFileRoute("/injuries")({ component: InjuriesPage });

const TABS = [
  { value: "equipo", label: "Mi equipo", icon: Stethoscope },
  { value: "historial", label: "Historial", icon: History },
  { value: "otros", label: "Otros equipos", icon: Globe },
] as const;
type Tab = (typeof TABS)[number]["value"];

function InjuriesPage() {
  const { ready } = usePlayersReady();
  const currentDate = usePlayersStore((s) => s.currentDate);
  const [save, setSave] = useState<SaveGame | null>(null);

  useEffect(() => {
    // Sin partida, la raíz ya muestra su aviso (NoSaveState).
    const loaded = loadSave();
    if (loaded) setSave(loaded);
  }, [currentDate]);

  if (!save || !ready) return <PlayersLoading message="Cargando parte médico…" />;
  return <Injuries save={save} currentDate={currentDate} />;
}

function Injuries({ save, currentDate }: { save: SaveGame; currentDate: string }) {
  const { myTeamId } = save;
  const playerStats = usePlayersStore((s) => s.stats);
  const getSimSquad = usePlayersStore((s) => s.getSimSquad);
  const [tab, setTab] = useState<Tab>("equipo");
  const [league, setLeague] = useState<LeagueId | "all">("all");
  const [fixture, setFixture] = useState<Fixture | null>(null);
  const [opened, setOpened] = useState<{ id: string; ids: string[] } | null>(null);

  // Del que vuelve antes al que más tarda.
  const everyone = useMemo(
    () =>
      selectInjuredPlayers(currentDate, undefined, save.currentMatchday).map((player) =>
        withDates(
          player,
          injuryRemainingDays(
            player,
            currentDate,
            save.currentMatchday[teamById(player.teamId).league],
          ),
          currentDate,
        ),
      ),
    // Las lesiones viven en las estadísticas del jugador.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [save, currentDate, playerStats],
  );
  const mine = useMemo(
    () => everyone.filter(({ player }) => player.teamId === myTeamId),
    [everyone, myTeamId],
  );
  const squad = useMemo(
    () => getSimSquad(myTeamId),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [myTeamId, currentDate, playerStats],
  );
  const upcoming = useMemo(() => getMyUpcomingFixturesAny(save, 60), [save]);
  const injuries = useMemo(
    () =>
      seasonInjuries(
        teamMatches(clubMatches(save, teamById(myTeamId)).played, myTeamId),
        currentDate,
      ),
    [save, myTeamId, currentDate],
  );
  const next = upcoming[0];
  const rivalId = next && (next.homeId === myTeamId ? next.awayId : next.homeId);

  const open = (id: string, ids: string[]) => setOpened({ id, ids });
  const place = opened ? opened.ids.indexOf(opened.id) : -1;
  const step = (delta: number) => {
    const other = opened?.ids[place + delta];
    return other ? () => setOpened({ id: other, ids: opened!.ids }) : undefined;
  };
  const skin =
    tab === "otros" && league !== "all"
      ? {
          ...INJURIES_SKIN,
          main: competitionSkin("league", { league, country: LEAGUES[league]?.country }).main,
        }
      : INJURIES_SKIN;

  return (
    <CompetitionPage skin={skin}>
      <CompetitionHeader
        emblem={<ClubCrest id={myTeamId} size={72} />}
        eyebrow="Servicios médicos"
        title="Lesiones"
        meta={teamById(myTeamId).name}
        stats={[
          { label: "De baja", value: mine.length, tone: "accent" },
          {
            label: "Próxima vuelta",
            value: mine[0] ? shortDate(mine[0].until).replace(/^\S+ /, "") : "—",
            hint: mine[0]?.player.name,
            size: "sm",
          },
          {
            label: "Esta temporada",
            value: injuries.length,
            hint: "Lesiones de tus jugadores en partido",
          },
          {
            label: "Días de baja",
            value: totalDaysOut(injuries),
            hint: "Suma de toda la temporada",
          },
        ]}
      />
      <CompetitionTabs
        label="Secciones de Lesiones"
        value={tab}
        onChange={setTab}
        tabs={[...TABS]}
      />

      {tab === "equipo" && (
        <MyInjuries
          injured={mine}
          squad={squad}
          currentDate={currentDate}
          upcoming={upcoming}
          myTeamId={myTeamId}
          rival={
            rivalId
              ? {
                  id: rivalId,
                  date: next.date,
                  injured: everyone.filter(({ player }) => player.teamId === rivalId),
                }
              : null
          }
          onOpen={open}
        />
      )}
      {tab === "historial" && (
        <InjuryHistory
          injuries={injuries}
          currentDate={currentDate}
          onOpen={open}
          onOpenMatch={setFixture}
        />
      )}
      {tab === "otros" && (
        <WorldInjuries
          injured={everyone}
          league={league}
          onLeague={setLeague}
          myTeamId={myTeamId}
          onOpen={open}
        />
      )}

      <MatchStatsModal fixture={fixture} onClose={() => setFixture(null)} />
      <PlayerDetailDialog
        open={!!opened}
        onClose={() => setOpened(null)}
        player={(opened && (dynamicFcPlayerById(opened.id) ?? fcPlayerById(opened.id))) ?? null}
        team={opened ? resolveCurrentPlayerClub(opened.id).team : null}
        stats={opened ? playerStats[opened.id] : undefined}
        privateMode={false}
        fixtures={[]}
        myTeamId={myTeamId}
        showMorale={false}
        onPrev={step(-1)}
        onNext={step(1)}
        navLabel={
          opened && opened.ids.length > 1 ? `${place + 1} de ${opened.ids.length}` : undefined
        }
      />
    </CompetitionPage>
  );
}
