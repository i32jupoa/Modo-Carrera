import { createFileRoute, useNavigate } from "@tanstack/react-router";

import { useEffect, useState } from "react";
import { GitFork, Route as RouteIcon, Swords, Target } from "lucide-react";

import {
  getSurvivingCupTeams,
  advanceNationalCupsToDate,
  loadSave,
  saveSave,
  SaveGame,
} from "@/lib/store";
import { usePlayersStore } from "@/store/playersStore";
import { PreDrawPanel } from "@/components/PreDrawPanel";
import { isDrawRevealed } from "@/lib/drawCeremonies";

import { LEAGUES, LeagueId, LEAGUES_BY_COUNTRY, getPrimaryLeagueForCountry } from "@/data/teams";

import { CentralCard, OutcomePill } from "@/components/central/CentralCard";
import {
  ChampionBanner,
  ClubCrest,
  clubName,
  CompetitionEmpty,
  CompetitionHeader,
  CompetitionPage,
  CompetitionPicker,
  CompetitionSteps,
  CompetitionTabs,
  MatchPanel,
  ScorersCard,
} from "@/components/competition/CompetitionUi";
import { FixtureRow } from "@/components/competition/FixtureRow";
import { CompetitionBracket } from "@/components/competition/CompetitionBracket";
import { bracketTie, groupTies, isBracketShape } from "@/lib/knockoutTie";
import { continentalScorers } from "@/lib/continentalView";
import { competitionSkin } from "@/lib/competitionSkin";

import { CountryFlag } from "@/components/CountryFlag";

import { CompetitionLogo } from "@/components/CompetitionLogo";
import { getNationalCup } from "@/lib/competitionLogos";

import { MatchStatsModal } from "@/components/MatchStatsModal";

import { getCupStructureForCountry, initCup } from "@/lib/cups";
import { nationalCupStartForSeason } from "@/lib/calendarRules";
import { getSeasonStartYear } from "@/lib/season/calendarFactory";
import type { Fixture } from "@/lib/season";

/** Marcador de copa: goles tras la prórroga y, aparte, cómo se resolvió. */
function cupScore(result: any): { score: string; note?: string } | null {
  if (!result) return null;
  const { homeGoals, awayGoals, extraTime, penalties } = result;
  const home = homeGoals + (extraTime?.homeGoals || 0);
  const away = awayGoals + (extraTime?.awayGoals || 0);
  return {
    score: `${home} – ${away}`,
    note: penalties
      ? `Pen. ${penalties.homeGoals}–${penalties.awayGoals}`
      : extraTime
        ? "Prórroga"
        : undefined,
  };
}

// Helper to determine winner of a cup match (considering extra time and penalties)

function getCupMatchWinner(result: any): "home" | "away" | null {
  if (!result) return null;

  // If penalties exist, they determine the winner

  if (result.penalties) {
    return result.penalties.homeGoals >= result.penalties.awayGoals ? "home" : "away";
  }

  // If extra time exists, use total score (regular + extra time)

  if (result.extraTime) {
    const totalHome = result.homeGoals + result.extraTime.homeGoals;

    const totalAway = result.awayGoals + result.extraTime.awayGoals;

    return totalHome >= totalAway ? "home" : "away";
  }

  // Regular time only

  return result.homeGoals >= result.awayGoals ? "home" : "away";
}

export const Route = createFileRoute("/cup")({ component: CupPage });

const ROUND_LABEL: Record<string, string> = {
  Preliminar: "Fase Preliminar",

  R32: "Treintaidosavos",

  R16: "Dieciseisavos",

  Octavos: "Octavos de Final",

  QF: "Cuartos",

  SF: "Semifinales",

  Final: "Final",
};

export function CupPage() {
  const navigate = useNavigate();
  const currentDate = usePlayersStore((s) => s.currentDate);

  const [save, setSave] = useState<SaveGame | null>(null);

  const [country, setCountry] = useState<string>("");

  const [selectedFixture, setSelectedFixture] = useState<Fixture | null>(null);
  const [selectedRound, setSelectedRound] = useState<string | null>(null);

  const [tab, setTab] = useState<"partidos" | "cuadro">("partidos");

  useEffect(() => {
    setSelectedRound(null);
  }, [country]);

  useEffect(() => {
    const s = loadSave();

    if (!s) {
      // Sin partida: la raíz muestra NoSaveState (fase J), sin redirección silenciosa.
      return;
    }

    // Copa parada en un save antiguo: se pone al día (sorteo que falte y
    // partidos vencidos ajenos); el partido del usuario no se toca y si
    // sigue vivo manda su ceremonia mientras no llegue el día del partido.
    try {
      // Fecha del reloj del store, no la atrasada del save tras un salto;
      // el partido vencido del usuario también se cierra, el de hoy no.
      const cupCutoff =
        String(s.currentDate ?? "") > currentDate ? String(s.currentDate) : currentDate;
      const resumed = advanceNationalCupsToDate(s, cupCutoff);
      if (resumed !== s) saveSave(resumed);
      setSave(resumed);
    } catch {
      setSave(s);
    }

    // Set initial country based on user's league

    const userCountry = LEAGUES[s.myLeague]?.country;

    if (userCountry) {
      setCountry(userCountry);
    }
  }, [navigate]);

  if (!save) return null;

  // Get unique countries from all leagues

  const allCountries = Object.keys(LEAGUES_BY_COUNTRY);

  // Define priority countries (Big 5 leagues)

  const priorityCountries = ["Alemania", "España", "Inglaterra", "Italia", "Francia"];

  // Sort countries: priority first, then alphabetical

  const uniqueCountries = [
    ...priorityCountries.filter((c) => allCountries.includes(c)),

    ...allCountries.filter((c) => !priorityCountries.includes(c)).sort(),
  ];

  // Get the primary league for the selected country

  const countryLeagues = LEAGUES_BY_COUNTRY[country] || [];

  const primaryLeague = (getPrimaryLeagueForCountry(country) ?? countryLeagues[0]?.id) as LeagueId;

  // Get the dynamic cup structure for the selected country (use saved structure if available)

  const cupStructure =
    (save.cupFixtures as any)[`${primaryLeague}_structure`] ||
    getCupStructureForCountry(country, getSeasonStartYear(save.season));

  const cupSchedule = cupStructure.schedule;

  // Get fixtures for the selected country's cup

  const fixtures = primaryLeague ? (save.cupFixtures[primaryLeague] ?? []) : [];

  const champion = primaryLeague ? save.cupChampion[primaryLeague] : null;

  const myId = save.myTeamId;

  const cupInfo = getNationalCup(country);
  const cupSteps: any[] = Array.isArray(cupSchedule) ? cupSchedule : [];
  const playedFixtures = fixtures.filter((fixture) => fixture.result);
  // El cuadro empieza en dieciseisavos: antes hay demasiados cruces para leerlo.
  const bracketSteps = cupSteps.slice(
    cupSteps.findIndex((_, i) => {
      const sizes = cupSteps.slice(i).map((round) => Number(round.size) / 2);
      return sizes[0] <= 16 && isBracketShape(sizes);
    }),
  );
  const goals = playedFixtures.reduce(
    (sum, fixture) =>
      sum +
      Number(fixture.result?.homeGoals ?? 0) +
      Number(fixture.result?.awayGoals ?? 0) +
      Number(fixture.result?.extraTime?.homeGoals ?? 0) +
      Number(fixture.result?.extraTime?.awayGoals ?? 0),
    0,
  );
  const scorers = continentalScorers(playedFixtures, 200).filter((row) => row.goals > 0);
  const drawnTeams = new Set(fixtures.flatMap((fixture) => [fixture.homeId, fixture.awayId]));

  // Camino del usuario en la copa de su país, ronda a ronda.
  const myPath = cupSteps
    .map((step) =>
      fixtures.find((f) => f.round === step.round && (f.homeId === myId || f.awayId === myId)),
    )
    .filter((fixture): fixture is Fixture => Boolean(fixture));
  const isMyCup = LEAGUES[save.myLeague]?.country === country;
  const lastMine = myPath[myPath.length - 1];
  const wonFixture = (fixture: Fixture) =>
    getCupMatchWinner(fixture.result) === (fixture.homeId === myId ? "home" : "away");
  const myStatus = !isMyCup
    ? { value: "Juega en otro país", out: true }
    : champion === myId
      ? { value: "¡Campeón!" }
      : lastMine?.result && !wonFixture(lastMine)
        ? {
            value: `Eliminado en ${(ROUND_LABEL[lastMine.round ?? ""] ?? lastMine.round ?? "").toLowerCase()}`,
            out: true,
          }
        : lastMine
          ? {
              value: "Sigue en la copa",
              detail: `Última ronda: ${(ROUND_LABEL[lastMine.round ?? ""] ?? lastMine.round ?? "").toLowerCase()}`,
            }
          : { value: "Por debutar" };

  return (
    <CompetitionPage skin={competitionSkin("cup", { country })}>
      <CompetitionHeader
        emblem={<CompetitionLogo key={country} country={country} className="h-full w-full" />}
        eyebrow="Copa nacional"
        title={country ? cupInfo.name : "Copa nacional"}
        status={champion ? "Finalizada" : "Eliminatoria a partido único"}
        meta={save.season ? `Temporada ${save.season}` : undefined}
        action={
          <CompetitionPicker
            value={country}
            onChange={setCountry}
            label="Cambiar de país"
            options={uniqueCountries.map((name) => ({
              value: name,
              label: name,
              icon: <CountryFlag country={name} />,
            }))}
          />
        }
        stats={[
          { label: "Rondas", value: cupSteps.length },
          { label: "Partidos", value: playedFixtures.length },
          { label: "Goles", value: goals, tone: "accent" },
          {
            label: "Por partido",
            value: playedFixtures.length
              ? (goals / playedFixtures.length).toLocaleString("es-ES", {
                  maximumFractionDigits: 2,
                })
              : "—",
            hint: "Media de goles por partido",
          },
        ]}
        club={{ teamId: myId, label: "Tu equipo", ...myStatus }}
      />

      {champion && <ChampionBanner teamId={champion} title={`Campeón · ${cupInfo.name}`} />}

      {(() => {
        const steps = Array.isArray(cupSchedule) ? cupSchedule : [];
        const firstUnfinished = steps.find((step: any) =>
          fixtures.some((fixture) => fixture.round === step.round && !fixture.result),
        );
        const firstNotDrawn = steps.find(
          (step: any) => !fixtures.some((fixture) => fixture.round === step.round),
        );
        const defaultRound =
          firstUnfinished?.round ?? firstNotDrawn?.round ?? steps[steps.length - 1]?.round;
        const activeRound =
          selectedRound && steps.some((step: any) => step.round === selectedRound)
            ? selectedRound
            : defaultRound;
        const activeIndex = Math.max(
          0,
          steps.findIndex((step: any) => step.round === activeRound),
        );
        const step = steps[activeIndex];
        if (!step)
          return <CompetitionEmpty>No hay rondas configuradas para esta copa.</CompetitionEmpty>;
        const rf = fixtures
          .filter((fixture) => fixture.round === step.round)
          .sort((a, b) => {
            const aMine = a.homeId === myId || a.awayId === myId;
            const bMine = b.homeId === myId || b.awayId === myId;
            return aMine === bMine ? 0 : aMine ? -1 : 1;
          });
        const dateLabel =
          rf.find((fixture) => !!fixture.date)?.date ||
          save.pendingBackgroundSims?.find(
            (pending) =>
              pending.isCup &&
              pending.league === primaryLeague &&
              pending.matchday === step.matchday,
          )?.date;
        // Anti-spoiler: los cruces de copa nacen en su sorteo (applyCupDraw).
        // Antes de la fecha —o con la ceremonia del usuario pendiente, cuando
        // aún no hay fixtures— solo clasificados y fecha del sorteo.
        const seasonStartYear = getSeasonStartYear(save.season);
        const drawOf = (round: any) => {
          const start = new Date(`${nationalCupStartForSeason(seasonStartYear)}T00:00:00Z`);
          start.setUTCDate(start.getUTCDate() + Number(round.drawMatchday ?? 0));
          return start.toISOString().slice(0, 10);
        };
        const isRoundRevealed = (round: any) => {
          const list = fixtures.filter((fixture) => fixture.round === round.round);
          const date = drawOf(round);
          return (
            list.length > 0 &&
            isDrawRevealed({
              date,
              currentDate,
              userParticipates: list.some(
                (fixture) => fixture.homeId === myId || fixture.awayId === myId,
              ),
              // Fixtures existentes con la fecha ya llegada = sorteo aplicado
              // (ceremonia completada o automático sin el usuario).
              recordDone: Boolean(currentDate && currentDate >= date),
              hasPlayed: list.some((fixture) => fixture.result),
            })
          );
        };
        const drawDateIso = drawOf(step);
        const roundRevealed = isRoundRevealed(step);
        let preDrawParticipants: string[] = [];
        let preDrawPendingSlots = 0;
        if (!roundRevealed) {
          if (rf.length > 0) {
            preDrawParticipants = [
              ...new Set(rf.flatMap((fixture) => [fixture.homeId, fixture.awayId])),
            ];
          } else {
            try {
              const cupData = initCup(country, seasonStartYear);
              if (activeIndex === 0) {
                preDrawParticipants =
                  step.round === "Preliminar"
                    ? cupData.preliminaryParticipants
                    : cupData.participants;
              } else {
                const previousStep = steps[activeIndex - 1];
                const previousFixtures = fixtures.filter(
                  (fixture) => fixture.round === previousStep.round,
                );
                if (
                  previousFixtures.length > 0 &&
                  previousFixtures.every((fixture) => fixture.result)
                ) {
                  const winners = getSurvivingCupTeams(save, primaryLeague);
                  // Exentos: solo quienes aún no han jugado ninguna ronda.
                  const byes = cupData.participants.filter(
                    (id) => !drawnTeams.has(id) && !cupData.preliminaryParticipants.includes(id),
                  );
                  preDrawParticipants = [...new Set([...winners, ...byes])];
                } else {
                  preDrawPendingSlots = Number(step.size ?? 0);
                }
              }
            } catch {
              preDrawPendingSlots = Number(step.size ?? 0);
            }
          }
        }
        return (
          <div className="cp-stack">
            {bracketSteps.length > 1 && (
              <CompetitionTabs
                label="Secciones de la copa"
                value={tab}
                onChange={setTab}
                tabs={[
                  { value: "partidos", label: "Partidos", icon: Swords },
                  { value: "cuadro", label: "Cuadro", icon: GitFork },
                ]}
              />
            )}
            {tab === "cuadro" && bracketSteps.length > 1 ? (
              <CompetitionBracket
                subtitle="Cada ronda se sortea aparte: el camino se dibuja al conocerse los cruces"
                badge="Partido único"
                openDraw
                myTeamId={myId}
                onOpenFixture={setSelectedFixture}
                rounds={bracketSteps.map((round: any) => ({
                  id: round.round,
                  label: ROUND_LABEL[round.round] || round.round,
                  subtitle: round.size === 2 ? "Por el título" : `${round.size} equipos`,
                  size: round.size / 2,
                  ties: isRoundRevealed(round)
                    ? groupTies(fixtures.filter((fixture) => fixture.round === round.round)).map(
                        bracketTie,
                      )
                    : [],
                }))}
              />
            ) : (
              <>
                <CompetitionSteps
                  label="Rondas"
                  value={step.round}
                  onChange={setSelectedRound}
                  steps={steps.map((round: any) => {
                    const roundFixtures = fixtures.filter(
                      (fixture) => fixture.round === round.round,
                    );
                    return {
                      id: round.round,
                      label: ROUND_LABEL[round.round] || round.round,
                      done:
                        roundFixtures.length > 0 &&
                        roundFixtures.every((fixture) => !!fixture.result),
                      detail: roundFixtures.length
                        ? `${roundFixtures.filter((fixture) => fixture.result).length}/${roundFixtures.length} jugados`
                        : "Por sortear",
                    };
                  })}
                />
                <div className="cp-layout" data-side="">
                  <div className="cp-stack">
                    {!roundRevealed ? (
                      <PreDrawPanel
                        title={`Clasificados · ${ROUND_LABEL[step.round] || step.round}`}
                        date={drawDateIso}
                        participants={preDrawParticipants}
                        myTeamId={myId}
                        pendingSlots={preDrawPendingSlots}
                        pendingLabel="Plaza por decidir en la ronda anterior"
                        note="Pendiente de sortear: los emparejamientos se conocerán en el sorteo de esta ronda."
                      />
                    ) : (
                      <MatchPanel
                        title={ROUND_LABEL[step.round] || step.round}
                        detail={formatCupDateLabel(dateLabel, step.matchday, seasonStartYear)}
                        aside={`${rf.filter((fixture) => fixture.result).length}/${rf.length} jugados`}
                      >
                        {rf.map((fixture) => (
                          <FixtureRow
                            key={fixture.id}
                            fixture={fixture}
                            myTeamId={myId}
                            date={false}
                            onOpen={setSelectedFixture}
                          />
                        ))}
                      </MatchPanel>
                    )}
                  </div>
                  <aside className="cp-side">
                    {isMyCup && (
                      <CentralCard icon={RouteIcon} title="Tu camino">
                        {myPath.length === 0 ? (
                          <p className="text-sm text-muted-foreground">
                            Tu equipo todavía no ha entrado en juego.
                          </p>
                        ) : (
                          <ol className="cp-path">
                            {myPath
                              // Anti-spoiler: un cruce sin jugar solo se ve en su ronda ya sorteada.
                              .filter(
                                (fixture) =>
                                  fixture.result || (fixture.round === step.round && roundRevealed),
                              )
                              .map((fixture) => {
                                const rival =
                                  fixture.homeId === myId ? fixture.awayId : fixture.homeId;
                                const score = cupScore(fixture.result);
                                return (
                                  <li key={fixture.id}>
                                    {fixture.result ? (
                                      <OutcomePill outcome={wonFixture(fixture) ? "V" : "D"} />
                                    ) : (
                                      <span className="ct-outcome" data-outcome="none" />
                                    )}
                                    <span className="min-w-0">
                                      <span className="cp-path__round">
                                        {ROUND_LABEL[fixture.round ?? ""] ?? fixture.round}
                                      </span>
                                      <span className="cp-path__rival">
                                        <ClubCrest id={rival} size={18} />
                                        <span className="truncate">{clubName(rival)}</span>
                                      </span>
                                    </span>
                                    <span className="cp-path__score">
                                      {/* Los goles del usuario, siempre primero. */}
                                      {score
                                        ? fixture.homeId === myId
                                          ? score.score
                                          : score.score.split(" – ").reverse().join(" – ")
                                        : "vs"}
                                    </span>
                                  </li>
                                );
                              })}
                          </ol>
                        )}
                      </CentralCard>
                    )}
                    <ScorersCard
                      icon={Target}
                      title="Máximos goleadores"
                      rows={scorers}
                      myTeamId={myId}
                      emptyText="Aún no hay goles registrados en esta copa."
                    />
                  </aside>
                </div>
              </>
            )}
          </div>
        );
      })()}

      <MatchStatsModal fixture={selectedFixture} onClose={() => setSelectedFixture(null)} />
    </CompetitionPage>
  );
}

function formatCupMatchDate(matchday: number, seasonStartYear = 2026): string {
  const start = new Date(`${nationalCupStartForSeason(seasonStartYear)}T00:00:00Z`);
  start.setUTCDate(start.getUTCDate() + matchday);

  return new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(start);
}

function formatCupDateLabel(
  dateIso: string | undefined,
  fallbackMatchday: number,
  seasonStartYear = 2026,
): string {
  if (!dateIso) return formatCupMatchDate(fallbackMatchday, seasonStartYear);
  const date = new Date(`${String(dateIso).slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return formatCupMatchDate(fallbackMatchday, seasonStartYear);
  return new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(date);
}
