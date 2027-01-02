/**
 * Premios: el resumen, cada premio individual con su clasificación, los de
 * Europa y los de cada liga. Los cálculos viven en lib/awards.
 */
import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useMemo, useState } from "react";
import {
  Award,
  Crown,
  Footprints,
  Globe,
  Goal,
  LayoutGrid,
  Shield,
  Sparkles,
  Trophy,
} from "lucide-react";
import { LEAGUES, type LeagueId } from "@/data/teams";
import { loadSave, type SaveGame } from "@/lib/store";
import {
  getAllLeagueIds,
  getAwardPlayers,
  getAwardsSnapshot,
  getLeagueSeasonXI,
  getMonthlyAward,
  getMonthlyPeriods,
  type AwardPlayer,
  type AwardsSnapshot,
  type MonthlyAward,
  type MonthlyPeriod,
} from "@/lib/awards";
import type { EuropeanCompetition } from "@/lib/awardsCore";
import { AWARDS_SKIN, competitionSkin } from "@/lib/competitionSkin";
import { resolveCurrentPlayerClub } from "@/lib/playerClub";
import { dynamicFcPlayerById, fcPlayerById, usePlayersStore } from "@/store/playersStore";
import {
  CompetitionEmpty,
  CompetitionHeader,
  CompetitionPage,
  CompetitionTabs,
} from "@/components/competition/CompetitionUi";
import { PlayerDetailDialog } from "@/components/PlayerDetailDialogLazy";
import { PlayersLoading, usePlayersReady } from "@/components/PlayersLoading";
import {
  BallonSection,
  EuropeSection,
  IndividualSection,
  LeaguesSection,
  periodId,
  SummarySection,
  type AwardTab,
  type LeagueScope,
} from "@/components/awards/AwardSections";

export const Route = createFileRoute("/awards")({ component: AwardsPage });

const TABS = [
  { value: "resumen", label: "Resumen", icon: LayoutGrid },
  { value: "balon", label: "Balón de Oro", icon: Crown },
  { value: "golden-boy", label: "Golden Boy", icon: Sparkles },
  { value: "bota", label: "Bota de Oro", icon: Goal },
  { value: "pase", label: "Pase de Oro", icon: Footprints },
  { value: "guante", label: "Guante de Oro", icon: Shield },
  { value: "europa", label: "Europa", icon: Globe },
  { value: "ligas", label: "Ligas", icon: Trophy },
] as const;

const FAILED = "No se han podido calcular los premios.";

/** Calcula sin bloquear el pintado; undefined mientras tanto, null si falla. */
function useDeferred<T>(run: (() => T) | null, deps: unknown[]): T | null | undefined {
  const [result, setResult] = useState<{ value: T | null } | null>(null);
  useEffect(() => {
    setResult(null);
    if (!run) return;
    const timer = window.setTimeout(() => {
      try {
        setResult({ value: run() });
      } catch (error) {
        console.error("No se pudieron calcular los premios.", error);
        setResult({ value: null });
      }
    }, 0);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return result ? result.value : undefined;
}

function AwardsPage() {
  const { ready } = usePlayersReady();
  const currentDate = usePlayersStore((state) => state.currentDate);
  const playerStats = usePlayersStore((state) => state.stats);
  const [save, setSave] = useState<SaveGame | null>(null);
  const [tab, setTab] = useState<AwardTab>("resumen");
  const [europe, setEurope] = useState<EuropeanCompetition>("ucl");
  const [leagueId, setLeagueId] = useState<LeagueId>(() => getAllLeagueIds()[0] ?? "laliga");
  const [scope, setScope] = useState<LeagueScope>("temporada");
  const [month, setMonth] = useState<string | null>(null);
  const [opened, setOpened] = useState<{ id: string; ids: string[] } | null>(null);

  useEffect(() => {
    // Sin partida, la raíz ya muestra su aviso (NoSaveState).
    const loaded = loadSave();
    if (!loaded) return;
    setSave(loaded);
    if (LEAGUES[loaded.myLeague]) setLeagueId(loaded.myLeague);
  }, [currentDate]);

  const data = useDeferred<{ players: AwardPlayer[]; snapshot: AwardsSnapshot }>(
    ready && save
      ? () => {
          const players = getAwardPlayers(save);
          return { players, snapshot: getAwardsSnapshot(save, players) };
        }
      : null,
    [ready, save],
  );
  const players = data?.players;
  const inLeagues = tab === "ligas" && save && players ? { save, players } : null;

  const seasonXI = useMemo(
    () => (tab === "ligas" && players ? getLeagueSeasonXI(leagueId, players) : []),
    [tab, leagueId, players],
  );
  const periods = useDeferred<MonthlyPeriod[]>(
    inLeagues && (() => getMonthlyPeriods(leagueId, inLeagues.players, inLeagues.save)),
    [tab === "ligas", leagueId, players],
  );
  const period = periods?.find((item) => periodId(item) === month) ?? periods?.[0] ?? null;
  const monthly = useDeferred<MonthlyAward>(
    inLeagues && period && scope === "mes"
      ? () =>
          getMonthlyAward(leagueId, period.year, period.month, inLeagues.players, inLeagues.save)
      : null,
    [scope, period, players],
  );

  if (!save) return <PlayersLoading message="Cargando partida…" />;

  const snapshot = data?.snapshot;
  const mine = (snapshot?.ballonRanking ?? []).flatMap((entry, index) =>
    resolveCurrentPlayerClub(entry.id).clubId === save.myTeamId
      ? [{ name: entry.name, place: index + 1 }]
      : [],
  );
  const onTab = (next: AwardTab) => {
    setTab(next);
    window.scrollTo({ top: 0 });
  };
  const section = {
    myTeamId: save.myTeamId,
    onOpen: (id: string, ids: string[]) => setOpened({ id, ids }),
  };
  const skin =
    tab === "europa"
      ? { ...competitionSkin(europe), photo: "premios" }
      : tab === "ligas"
        ? {
            ...competitionSkin("league", { league: leagueId, country: LEAGUES[leagueId]?.country }),
            motif: "spotlights" as const,
            photo: "premios",
          }
        : AWARDS_SKIN;

  const place = opened ? opened.ids.indexOf(opened.id) : -1;
  const step = (delta: number) => {
    const next = opened?.ids[place + delta];
    return next ? () => setOpened({ id: next, ids: opened!.ids }) : undefined;
  };

  return (
    <CompetitionPage skin={skin}>
      <CompetitionHeader
        emblem={<Award aria-hidden="true" className="h-11 w-11 text-[var(--ct-accent)]" />}
        eyebrow={`Temporada ${save.season}`}
        title="Premios"
        status={snapshot && (snapshot.ballon.provisional ? "Provisionales" : "Definitivos")}
        meta={
          snapshot?.ballon.provisional
            ? "Se deciden al acabar la temporada"
            : "Los mejores de la temporada"
        }
        stats={[
          {
            label: "Tu mejor",
            value: mine[0] ? `${mine[0].place}.º` : "—",
            tone: "accent",
            hint: mine[0] && `${mine[0].name}, en el Balón de Oro`,
          },
          {
            label: "Candidatos",
            value: mine.length,
            hint: "Jugadores tuyos entre los 30 del Balón de Oro",
          },
          {
            label: "En el once",
            value: (snapshot?.seasonXI ?? []).filter(
              (player) => resolveCurrentPlayerClub(player.id).clubId === save.myTeamId,
            ).length,
            hint: "Jugadores tuyos en el once de la temporada",
          },
        ]}
      />
      <CompetitionTabs
        label="Secciones de Premios"
        value={tab}
        onChange={setTab}
        tabs={[...TABS]}
      />

      {data === null ? (
        <CompetitionEmpty>{FAILED}</CompetitionEmpty>
      ) : !snapshot ? (
        <PlayersLoading message="Calculando los premios…" />
      ) : tab === "resumen" ? (
        <SummarySection
          snapshot={snapshot}
          {...section}
          onTab={onTab}
          onEurope={(id) => {
            setEurope(id);
            onTab("europa");
          }}
        />
      ) : tab === "balon" ? (
        <BallonSection snapshot={snapshot} {...section} />
      ) : tab === "europa" ? (
        <EuropeSection
          snapshot={snapshot}
          onOpen={section.onOpen}
          value={europe}
          onChange={setEurope}
          finished={Boolean(
            { ucl: save.uclChampion, uel: save.uelChampion, uecl: save.ueclChampion }[europe],
          )}
        />
      ) : tab === "ligas" ? (
        periods === null || monthly === null ? (
          <CompetitionEmpty>{FAILED}</CompetitionEmpty>
        ) : (
          <LeaguesSection
            leagues={getAllLeagueIds()}
            leagueId={leagueId}
            onLeague={setLeagueId}
            scope={scope}
            onScope={setScope}
            seasonXI={seasonXI}
            periods={periods ?? []}
            period={period}
            onPeriod={setMonth}
            monthly={monthly ?? null}
            onOpen={section.onOpen}
          />
        )
      ) : (
        <IndividualSection award={tab} snapshot={snapshot} {...section} />
      )}

      <PlayerDetailDialog
        open={!!opened}
        onClose={() => setOpened(null)}
        player={(opened && (dynamicFcPlayerById(opened.id) ?? fcPlayerById(opened.id))) ?? null}
        team={opened ? resolveCurrentPlayerClub(opened.id).team : null}
        stats={opened ? playerStats[opened.id] : undefined}
        privateMode={false}
        fixtures={[]}
        myTeamId={save.myTeamId}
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
