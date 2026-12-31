import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { calendarLineupIds, usePlayersStore } from "@/store/playersStore";
import {
  applyFixtureResult,
  involvesTeam,
  simulateScheduleFixture,
  unplayedOnDate,
} from "@/lib/matchEngine";
import { teamById, overall, LEAGUES, type LeagueId } from "@/data/teams";
import { TeamBadge } from "@/components/TeamBadge";
import { TeamLogo } from "@/components/TeamLogo";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Zap } from "lucide-react";
import { getCalendarMatchTeamData, loadSave, type SaveGame } from "@/lib/store";
import { loadTactics } from "@/lib/teamTactics";
import { getEuropeanFixtureDateIso, getCupFixtureDateIso } from "@/lib/fixtureDates";
import { getSeasonStartYear } from "@/lib/season/calendarFactory";
import { themeForScheduleFixture } from "@/lib/seasonExtras";
import { useCalendarJumpState } from "@/lib/calendarJumpState";

// Helper to get league name from league ID
function getLeagueName(leagueId: string): string {
  return LEAGUES[leagueId as LeagueId]?.name || leagueId;
}

export function MatchDayModal() {
  const navigate = useNavigate();
  const pending = usePlayersStore((s) => s.pendingUserMatch);
  const myTeamId = usePlayersStore((s) => s.myTeamId);
  const currentDate = usePlayersStore((s) => s.currentDate);
  const fixtures = usePlayersStore((s) => s.fixtures);
  const lastUserMatchResult = usePlayersStore((s) => s.lastUserMatchResult);
  const clearPendingMatch = usePlayersStore((s) => s.clearPendingMatch);
  const dismissMatch = usePlayersStore((s) => s.dismissMatch);
  const dismissedMatchIds = usePlayersStore((s) => s.dismissedMatchIds);
  const [save, setSave] = useState<SaveGame | null>(null);
  // Durante un salto de calendario los partidos intermedios se resuelven solos:
  // no hay que abrir el aviso de "Día de partido" en cada fecha que se cruza.
  const jumpActive = useCalendarJumpState((s) => s.active);

  // loadSave can migrate old careers and update shared stores. Keep that work
  // out of render so the global sidebar/other subscribers are never updated
  // while MatchDayModal is rendering.
  useEffect(() => {
    setSave(loadSave());
  }, [currentDate, fixtures, myTeamId]);

  useEffect(() => {
    if (!myTeamId || pending || jumpActive) return;

    // Check league fixtures first
    const onDay = unplayedOnDate(fixtures, currentDate);
    const today = onDay.find((f) => involvesTeam(f, myTeamId));

    if (today && !dismissedMatchIds.includes(today.id)) {
      const store = usePlayersStore.getState();
      // Los demás partidos del día también se juegan con el once y la
      // formación reales de cada club; el once genérico queda solo como
      // último recurso si no hay partida cargada o no sale un once legal.
      const currentSave = loadSave() ?? save;
      let nextFixtures = store.fixtures;
      for (const f of onDay) {
        if (f.id === today.id) continue;
        const homeData = currentSave
          ? getCalendarMatchTeamData(currentSave, f.homeTeam, f)
          : null;
        const awayData = currentSave
          ? getCalendarMatchTeamData(currentSave, f.awayTeam, f)
          : null;
        const scores =
          homeData?.players.length === 11 && awayData?.players.length === 11
            ? simulateScheduleFixture(
                f,
                (teamId) =>
                  teamId === f.homeTeam ? homeData.players : awayData.players,
                {
                  homeBench: homeData.bench,
                  awayBench: awayData.bench,
                  homeTactics: loadTactics(f.homeTeam),
                  awayTactics: loadTactics(f.awayTeam),
                  homeFormation: homeData.formation,
                  awayFormation: awayData.formation,
                },
              )
            : simulateScheduleFixture(f, (teamId, md) => {
                const squad = store.getSimSquad(teamId);
                return store.getSimXI(teamId, calendarLineupIds(squad), md);
              });
        nextFixtures = applyFixtureResult(nextFixtures, f.id, scores);
      }
      usePlayersStore.setState({
        fixtures: nextFixtures,
        pendingUserMatch: today,
        lastUserMatchResult: null,
      });
      return;
    }

    // Check cup fixtures if no league match today
    if (save) {
      // Check cup fixtures
      for (const lg of Object.keys(save.cupFixtures || {})) {
        const cupList = save.cupFixtures[lg as LeagueId];
        // cupFixtures also contains `${league}_structure` metadata entries.
        // They are objects, not match arrays, and must never be iterated here.
        if (!Array.isArray(cupList)) continue;

        for (const f of cupList) {
          if (f.result) continue;
          if (f.homeId !== myTeamId && f.awayId !== myTeamId) continue;

          const cupMatchDateIso = getCupFixtureDateIso(f, getSeasonStartYear(save.season));

          // También un partido de copa vencido sin jugar (sorteo reanudado
          // tarde en un save parado): se presenta para jugarlo en vez de
          // quedar invisible porque su fecha ya pasó. Si el usuario lo
          // descarta y avanza, la puesta al día de copas lo simula.
          if (
            cupMatchDateIso &&
            cupMatchDateIso <= currentDate &&
            !dismissedMatchIds.includes(f.id)
          ) {
            usePlayersStore.setState({
              pendingUserMatch: {
                id: f.id,
                date: currentDate,
                homeTeam: f.homeId,
                awayTeam: f.awayId,
                isPlayed: false,
                homeScore: null,
                awayScore: null,
                competition: "cup" as const,
                matchday: f.matchday,
                round: f.round,
                promotionPlayoff: Boolean(f.promotionPlayoff),
              },
              lastUserMatchResult: null,
            });
            return;
          }
        }
      }

      // Check UCL fixtures
      if (save.uclFixtures) {
        for (const f of save.uclFixtures) {
          if (f.result) continue;
          if (f.homeId !== myTeamId && f.awayId !== myTeamId) continue;

          const uclMatchDateIso = getEuropeanFixtureDateIso(
            f,
            "ucl",
            getSeasonStartYear(save.season),
          );

          if (uclMatchDateIso === currentDate && !dismissedMatchIds.includes(f.id)) {
            usePlayersStore.setState({
              pendingUserMatch: {
                id: f.id,
                date: currentDate,
                homeTeam: f.homeId,
                awayTeam: f.awayId,
                isPlayed: false,
                homeScore: null,
                awayScore: null,
                competition: "ucl" as const,
                matchday: f.matchday,
              },
              lastUserMatchResult: null,
            });
            return;
          }
        }
      }

      // Continental en vivo (Libertadores/Sudamericana/AFC) y fase L
      // (supercopas, Concacaf, Intercontinental, rondas clasificatorias europeas):
      // fecha propia en el fixture; se juegan minuto a minuto en /match.
      const continentalLists = [
        save.libertadoresFixtures ?? [],
        save.sudamericanaFixtures ?? [],
        save.afcFixtures ?? [],
        save.faseL?.fixtures ?? [],
      ];
      for (const list of continentalLists) {
        for (const f of list) {
          if (f.result || !f.date) continue;
          if (f.homeId !== myTeamId && f.awayId !== myTeamId) continue;
          if (f.date === currentDate && !dismissedMatchIds.includes(f.id)) {
            usePlayersStore.setState({
              pendingUserMatch: {
                id: f.id,
                date: currentDate,
                homeTeam: f.homeId,
                awayTeam: f.awayId,
                isPlayed: false,
                homeScore: null,
                awayScore: null,
                competition: "ucl" as const,
                matchday: f.matchday,
                round: f.round,
                label:
                  (f as any).faseLName ??
                  (String(f.league) === "libertadores"
                    ? "Copa Libertadores"
                    : String(f.league) === "sudamericana"
                      ? "Copa Sudamericana"
                      : String(f.league) === "afc"
                        ? "AFC Champions League Elite"
                        : undefined),
              } as any,
              lastUserMatchResult: null,
            });
            return;
          }
        }
      }

      // Check Europa League / Conference League fixtures
      const europeanCompetitions = [
        ["uel", save.uelFixtures ?? []] as const,
        ["uecl", save.ueclFixtures ?? []] as const,
      ];
      for (const [competition, europeanFixtures] of europeanCompetitions) {
        for (const f of europeanFixtures) {
          if (f.result) continue;
          if (f.homeId !== myTeamId && f.awayId !== myTeamId) continue;
          const matchDate = getEuropeanFixtureDateIso(
            f,
            competition,
            getSeasonStartYear(save.season),
          );
          if (matchDate === currentDate && !dismissedMatchIds.includes(f.id)) {
            usePlayersStore.setState({
              pendingUserMatch: {
                id: f.id,
                date: currentDate,
                homeTeam: f.homeId,
                awayTeam: f.awayId,
                isPlayed: false,
                homeScore: null,
                awayScore: null,
                competition: "ucl" as const,
                matchday: f.matchday,
                europeanCompetition: competition,
              } as any,
              lastUserMatchResult: null,
            });
            return;
          }
        }
      }
    }
  }, [currentDate, fixtures, myTeamId, pending, dismissedMatchIds, save, jumpActive]);

  const live = useMemo(() => {
    if (!pending) return null;
    return fixtures.find((f) => f.id === pending.id) ?? pending;
  }, [pending, fixtures]);

  if (jumpActive || !pending || !myTeamId || !live) return null;

  const theme = themeForScheduleFixture(live);
  const competitionLabel = (live as any).label ?? theme.label;
  const home = teamById(live.homeTeam);
  const away = teamById(live.awayTeam);
  const isHome = live.homeTeam === myTeamId;
  const myTeam = isHome ? home : away;
  const rival = isHome ? away : home;

  const played = live.isPlayed && live.homeScore != null && live.awayScore != null;

  const myGoals = played ? (isHome ? live.homeScore! : live.awayScore!) : null;
  const rivalGoals = played ? (isHome ? live.awayScore! : live.homeScore!) : null;

  const scorers = lastUserMatchResult?.events ?? [];

  function handleDismiss() {
    if (pending) {
      dismissMatch(pending.id);
    }
  }

  function handleNavigateToMatch(e: React.MouseEvent) {
    e.preventDefault();
    e.stopPropagation();
    if (pending) {
      dismissMatch(pending.id);
      // Determine match type from pending match
      const matchType =
        pending.competition === "cup" ? "CUP" : pending.competition === "ucl" ? "UCL" : "LEAGUE";
      const cupRound = pending.competition === "cup" ? `R${pending.matchday}` : undefined;
      navigate({
        to: "/match",
        state: {
          matchType,
          cupRound,
          fixtureId: pending.id,
          europeanCompetition: (pending as any).europeanCompetition,
        } as any,
      });
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(isOpen) => {
        if (!isOpen) handleDismiss();
      }}
    >
      <DialogContent
        className={`sm:max-w-lg ${theme.cardBorder} bg-gradient-to-b from-card to-background p-0 overflow-hidden gap-0 shadow-2xl`}
        onPointerDownOutside={(e) => e.preventDefault()}
        onInteractOutside={(e) => e.preventDefault()}
      >
        <div className={`h-1.5 w-full ${theme.primaryBtn}`} />
        <div className="relative p-6">
          <div className={`pointer-events-none absolute inset-x-0 top-0 h-40 ${theme.bgOverlay}`} />
          <DialogHeader className="relative text-center space-y-2 mb-6">
            <span
              className={`mx-auto inline-flex items-center rounded-full border px-3 py-1 text-[0.65rem] font-black uppercase tracking-[0.16em] ${theme.badge}`}
            >
              {competitionLabel} ·{" "}
              {live.promotionPlayoff
                ? live.round || "Playoff de ascenso/permanencia"
                : live.matchday > 0
                  ? `Jornada ${live.matchday}`
                  : "Partido"}
            </span>
            <DialogTitle className={`text-2xl font-black tracking-tight ${theme.accent}`}>
              {played ? "Resultado final" : "Día de partido"}
            </DialogTitle>
            <DialogDescription>
              {played
                ? "Partido disputado. Revisa el marcador y los goleadores."
                : "Tu equipo juega hoy. Simula el encuentro para continuar la temporada."}
            </DialogDescription>
          </DialogHeader>

          <div
            className={`relative rounded-xl border ${theme.cardBorder} bg-background/70 p-6 mb-4 overflow-hidden ring-1 ${theme.ring}`}
          >
            <div className={`absolute inset-0 pointer-events-none ${theme.bgOverlay}`} />
            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-4 relative">
              <div className="flex flex-col items-center gap-2 text-center">
                <TeamLogo teamName={home.name} leagueName={getLeagueName(home.league)} size={56} />
                <span className="font-black text-sm leading-tight">{home.name}</span>
                <span className="text-[0.65rem] text-muted-foreground uppercase tracking-wider">
                  OVR {overall(home)}
                </span>
              </div>
              <div className="flex flex-col items-center min-w-[5.5rem]">
                {played ? (
                  <div className={`scoreline text-4xl font-black ${theme.accent} tabular-nums`}>
                    {live.homeScore} - {live.awayScore}
                  </div>
                ) : (
                  <span className="text-2xl font-black text-muted-foreground">VS</span>
                )}
                {played && (
                  <span className="text-[0.6rem] uppercase tracking-widest text-muted-foreground mt-1">
                    Final
                  </span>
                )}
              </div>
              <div className="flex flex-col items-center gap-2 text-center">
                <TeamLogo teamName={away.name} leagueName={getLeagueName(away.league)} size={56} />
                <span className="font-black text-sm leading-tight">{away.name}</span>
                <span className="text-[0.65rem] text-muted-foreground uppercase tracking-wider">
                  OVR {overall(away)}
                </span>
              </div>
            </div>
          </div>

          {played && scorers.length > 0 && (
            <div className="mb-4 rounded-lg border border-border/60 bg-muted/10 p-3 max-h-36 overflow-y-auto">
              <p className="text-[0.65rem] font-bold uppercase tracking-wider text-muted-foreground mb-2">
                Goleadores
              </p>
              <ul className="space-y-1 text-xs">
                {scorers.map((ev, i) => (
                  <li
                    key={`${ev.scorerId}-${ev.minute}-${i}`}
                    className="flex justify-between gap-2"
                  >
                    <span>
                      <span className="text-muted-foreground">{ev.minute}&apos;</span>{" "}
                      {ev.scorerName}
                      {ev.assistName ? (
                        <span className="text-muted-foreground"> ({ev.assistName})</span>
                      ) : null}
                    </span>
                    <span className="text-muted-foreground shrink-0">
                      {ev.team === "home" ? home.short : away.short}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {!played ? (
            <button
              type="button"
              onClick={handleNavigateToMatch}
              className={`w-full inline-flex items-center justify-center gap-2 py-3.5 rounded-lg ${theme.primaryBtn} font-bold text-sm hover:brightness-110 transition shadow-lg`}
            >
              <Zap className="h-4 w-4" />
              Simular partido
            </button>
          ) : (
            <button
              type="button"
              onClick={handleDismiss}
              className="w-full py-3 rounded-lg border border-border bg-card font-bold text-sm hover:border-primary/60 transition"
            >
              Continuar
            </button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
