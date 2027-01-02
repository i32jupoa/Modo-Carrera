/**
 * Historia y palmarés: «Tu carrera», cada temporada cerrada, el palmarés de
 * clubes y jugadores y los récords. Solo lee los archivos que se guardan al
 * cerrar temporada; nunca modifica la partida.
 */
import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, Medal, Star, Trophy } from "lucide-react";
import { teamById } from "@/data/teams";
import { getCurrentSaveId } from "@/lib/savedGames";
import { loadSave } from "@/lib/store";
import { HISTORY_SKIN } from "@/lib/competitionSkin";
import { myTitles } from "@/lib/season/archiveTitles";
import { listSeasonArchives, type SeasonArchive } from "@/lib/season/seasonHistory";
import {
  ClubCrest,
  CompetitionEmpty,
  CompetitionHeader,
  CompetitionPage,
  CompetitionSteps,
  CompetitionTabs,
} from "@/components/competition/CompetitionUi";
import { SubTabs } from "@/components/history/HistoryPrimitives";

const panels = () => import("@/components/history/HistoryPanels");
const competitions = () => import("@/components/history/HistoryCompetitionPanels");
const palmares = () => import("@/components/history/PalmaresPanels");

const CareerHistoryTab = lazy(() =>
  import("@/components/history/CareerPanel").then((m) => ({ default: m.CareerHistoryTab })),
);
const SeasonOverviewPanel = lazy(() => panels().then((m) => ({ default: m.SeasonOverviewPanel })));
const AwardsAndScorersPanel = lazy(() =>
  panels().then((m) => ({ default: m.AwardsAndScorersPanel })),
);
const TeamOfSeasonPanel = lazy(() => panels().then((m) => ({ default: m.TeamOfSeasonPanel })));
const TransferArchivePanel = lazy(() =>
  panels().then((m) => ({ default: m.TransferArchivePanel })),
);
const RetirementsArchivePanel = lazy(() =>
  panels().then((m) => ({ default: m.RetirementsArchivePanel })),
);
const LeagueArchivePanel = lazy(() =>
  competitions().then((m) => ({ default: m.LeagueArchivePanel })),
);
const DomesticCupArchivePanel = lazy(() =>
  competitions().then((m) => ({ default: m.DomesticCupArchivePanel })),
);
const InternationalArchivePanel = lazy(() =>
  competitions().then((m) => ({ default: m.InternationalArchivePanel })),
);
const ClubsPalmaresTab = lazy(() => palmares().then((m) => ({ default: m.ClubsPalmaresTab })));
const PlayersPalmaresTab = lazy(() => palmares().then((m) => ({ default: m.PlayersPalmaresTab })));
const HistoricalRecordsTab = lazy(() =>
  palmares().then((m) => ({ default: m.HistoricalRecordsTab })),
);

export const Route = createFileRoute("/history")({ component: HistoryPage });

const TABS = [
  { value: "carrera", label: "Tu carrera", icon: Star },
  { value: "temporadas", label: "Temporadas", icon: CalendarDays },
  { value: "palmares", label: "Palmarés", icon: Trophy },
  { value: "records", label: "Récords", icon: Medal },
] as const;
type Tab = (typeof TABS)[number]["value"];

const SEASON_TABS = [
  { value: "resumen", label: "Resumen", Panel: SeasonOverviewPanel },
  { value: "ligas", label: "Ligas", Panel: LeagueArchivePanel },
  { value: "copas", label: "Copas", Panel: DomesticCupArchivePanel },
  { value: "internacional", label: "Internacional y supercopas", Panel: InternationalArchivePanel },
  { value: "premios", label: "Premios y goleadores", Panel: AwardsAndScorersPanel },
  { value: "once", label: "Once ideal", Panel: TeamOfSeasonPanel },
  { value: "mercado", label: "Mercado", Panel: TransferArchivePanel },
  { value: "retirados", label: "Retirados", Panel: RetirementsArchivePanel },
] as const;
type SeasonTab = (typeof SEASON_TABS)[number]["value"];

function HistoryPage() {
  const [data, setData] = useState<{
    teamId: string;
    season: string;
    archives: SeasonArchive[];
  } | null>(null);
  const [tab, setTab] = useState<Tab>("carrera");
  const [seasonId, setSeasonId] = useState<string | null>(null);
  const [seasonTab, setSeasonTab] = useState<SeasonTab>("resumen");
  const [ranking, setRanking] = useState<"clubes" | "jugadores">("clubes");

  // Sin partida, la raíz ya muestra su aviso (NoSaveState).
  const refresh = useCallback(() => {
    const save = loadSave();
    const saveId = getCurrentSaveId();
    setData(
      save
        ? {
            teamId: save.myTeamId,
            season: save.season,
            archives: saveId ? listSeasonArchives(saveId) : [],
          }
        : null,
    );
  }, []);

  useEffect(() => {
    refresh();
    const onVisible = () => {
      if (document.visibilityState === "visible") refresh();
    };
    window.addEventListener("pageshow", refresh);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("pageshow", refresh);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [refresh]);

  const archives = useMemo(() => data?.archives ?? [], [data]);
  const teamId = data?.teamId;
  const club = useMemo(() => {
    if (!teamId) return undefined;
    const team = teamById(teamId);
    return { id: teamId, name: team.name, league: String(team.league) };
  }, [teamId]);
  const titles = useMemo(
    () => new Map(archives.map((archive) => [archive.season, myTitles(archive, teamId).length])),
    [archives, teamId],
  );
  const archive = archives.find((item) => item.season === seasonId) ?? archives.at(-1);
  const positions = archives
    .map((item) => item.myFinalPosition)
    .filter((position): position is number => Boolean(position));
  const totalTitles = [...titles.values()].reduce((sum, count) => sum + count, 0);
  const SeasonPanel = SEASON_TABS.find((item) => item.value === seasonTab)!.Panel;

  return (
    <CompetitionPage skin={HISTORY_SKIN}>
      <CompetitionHeader
        emblem={
          teamId ? (
            <ClubCrest id={teamId} size={72} />
          ) : (
            <Trophy aria-hidden="true" className="h-10 w-10 text-[var(--cp-gold)]" />
          )
        }
        eyebrow="Archivo de la partida"
        title="Historia y palmarés"
        status={club?.name}
        meta={data ? `Temporada en curso: ${data.season}` : undefined}
        stats={[
          { label: "Temporadas", value: archives.length, hint: "Temporadas cerradas" },
          { label: "Títulos", value: totalTitles, tone: "accent", hint: "Ganados contigo" },
          {
            label: "Mejor puesto",
            value: positions.length ? `${Math.min(...positions)}.º` : "—",
            hint: "En liga",
          },
          {
            label: "Último título",
            value: [...archives].reverse().find((item) => titles.get(item.season))?.season ?? "—",
            size: "sm",
          },
        ]}
      />

      <CompetitionTabs
        label="Secciones del historial"
        value={tab}
        onChange={setTab}
        tabs={[...TABS]}
      />

      <Suspense fallback={<CompetitionEmpty>Cargando el archivo…</CompetitionEmpty>}>
        {tab === "carrera" && <CareerHistoryTab archives={archives} club={club} />}

        {tab === "temporadas" &&
          (archive ? (
            <div className="cp-stack">
              <CompetitionSteps
                label="Temporadas"
                value={archive.season}
                onChange={setSeasonId}
                steps={archives.map((item) => {
                  const won = titles.get(item.season) ?? 0;
                  return {
                    id: item.season,
                    label: item.season,
                    mark: won ? <Trophy /> : undefined,
                    mine: won > 0,
                    detail: [
                      item.myFinalPosition ? `${item.myFinalPosition}.º en liga` : null,
                      won ? `${won} ${won === 1 ? "título" : "títulos"}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · "),
                  };
                })}
              />
              <SubTabs
                label="Apartados de la temporada"
                tabs={[...SEASON_TABS]}
                value={seasonTab}
                onChange={setSeasonTab}
              />
              <SeasonPanel key={archive.season} archive={archive} />
            </div>
          ) : (
            <CompetitionEmpty>
              Aquí podrás volver a cualquier temporada: campeones, clasificaciones, cuadros,
              premios, mercado y retirados. La primera se guarda al cerrar la que estás jugando.
            </CompetitionEmpty>
          ))}

        {tab === "palmares" && (
          <div className="cp-stack">
            <SubTabs
              label="Tipo de palmarés"
              value={ranking}
              onChange={setRanking}
              tabs={[
                { value: "clubes", label: "Clubes" },
                { value: "jugadores", label: "Jugadores" },
              ]}
            />
            {ranking === "clubes" ? (
              <ClubsPalmaresTab archives={archives} myTeamId={teamId} />
            ) : (
              <PlayersPalmaresTab archives={archives} />
            )}
          </div>
        )}

        {tab === "records" && <HistoricalRecordsTab archives={archives} />}
      </Suspense>
    </CompetitionPage>
  );
}
