/**
 * Cuadro de la Champions, la Europa League y la Conference: traduce sus
 * llaves guardadas al cuadro común (`CompetitionBracket`). Los play-offs van
 * como ronda de acceso: cada uno alimenta a un cruce de octavos. Sin cuadro
 * guardado (archivo de temporadas) se reconstruye con los partidos.
 */
import { useMemo } from "react";
import type { UCLBracketSlot } from "@/data/ucl";
import type { Fixture } from "@/lib/season";
import { bracketTie, groupTies, type BracketRound, type BracketTie } from "@/lib/knockoutTie";
import { orderPlayoffByR16 } from "@/lib/uclBracketLayout";
import { CompetitionBracket } from "./CompetitionBracket";
import { CompetitionEmpty } from "./CompetitionUi";

type Round = "playoff" | "r16" | "qf" | "sf" | "final";

const ROUNDS: Record<
  Round,
  { label: string; subtitle: string; size: number; slot: string; fixtures: RegExp }
> = {
  playoff: {
    label: "Play-offs",
    subtitle: "Acceso a octavos",
    size: 8,
    slot: "PO",
    fixtures: /^Playoff/,
  },
  r16: { label: "Octavos", subtitle: "16 equipos", size: 8, slot: "R16", fixtures: /^R16/ },
  qf: { label: "Cuartos", subtitle: "8 equipos", size: 4, slot: "QF", fixtures: /^QF/ },
  sf: { label: "Semifinales", subtitle: "4 equipos", size: 2, slot: "SF", fixtures: /^SF/ },
  final: { label: "Final", subtitle: "Por el título", size: 1, slot: "F", fixtures: /^Final$/ },
};

/** Descarta las plazas provisionales: "winner-R16-1", "PO-WINNER-3"… */
function realTeam(id: unknown): string | null {
  return typeof id === "string" && id && !/^(po-)?winner-/i.test(id) ? id : null;
}

/** De dónde sale cada plaza que todavía no tiene equipo. */
function placeLabels(round: Round, index: number): [string?, string?] {
  const from = index * 2 + 1;
  if (round === "r16") return ["Top 8", "Play-off"];
  if (round === "qf") return [`Octavos ${from}`, `Octavos ${from + 1}`];
  if (round === "sf") return [`Cuartos ${from}`, `Cuartos ${from + 1}`];
  if (round === "final") return ["Semifinal 1", "Semifinal 2"];
  return [];
}

function slotNumber(slot: UCLBracketSlot): number {
  return Number(/(\d+)$/.exec(String(slot.id ?? ""))?.[1] ?? 1);
}

function roundTies(round: Round, slots: UCLBracketSlot[], fixtures: Fixture[]): BracketTie[] {
  const { size, slot: prefix, fixtures: pattern } = ROUNDS[round];
  const pending = groupTies(
    fixtures.filter(
      (fixture) =>
        pattern.test(fixture.round ?? "") &&
        (fixture.matchday == null || fixture.matchday > 0) &&
        realTeam(fixture.homeId) &&
        realTeam(fixture.awayId),
    ),
  );
  const take = (matches: (tie: (typeof pending)[number]) => boolean) => {
    const at = pending.findIndex(matches);
    return at >= 0 ? pending.splice(at, 1)[0] : undefined;
  };
  const places = Array.from({ length: size }, (_, i) => {
    const slot = slots.find((s) => s?.round === round && slotNumber(s) === i + 1);
    const home = realTeam(slot?.homeId);
    const away = realTeam(slot?.awayId);
    return { home, away };
  });
  // Primero los cruces que ya figuran en el cuadro guardado; los demás, por el
  // número de su partido ("ucl-qf-2-leg1") o en el orden en que aparecen.
  const found = places.map(({ home, away }) =>
    home && away
      ? take((tie) => [tie.teamA, tie.teamB].sort().join() === [home, away].sort().join())
      : undefined,
  );
  places.forEach((place, i) => {
    if (found[i] || (place.home && place.away)) return;
    found[i] =
      take((tie) => Number(/-(\d+)-leg\d$/i.exec(tie.legs[0].id)?.[1] ?? -1) === i) ??
      take((tie) => !/-\d+-leg\d$/i.test(tie.legs[0].id));
  });
  return places.map(({ home, away }, i) => {
    const id = `${prefix}-${i + 1}`;
    const tie = found[i];
    if (tie) return { ...bracketTie(tie), id };
    const [labelA, labelB] = placeLabels(round, i);
    return { id, legs: [], teamA: home, teamB: away, labelA, labelB };
  });
}

export function EuropeanKnockoutBracket({
  bracket,
  fixtures,
  onOpenFixture,
  competitionName,
  myTeamId,
}: {
  bracket: UCLBracketSlot[];
  fixtures: Fixture[];
  onOpenFixture?: (fixture: Fixture) => void;
  competitionName: string;
  myTeamId?: string;
}) {
  const { entry, rounds } = useMemo(() => {
    const build = (round: Round): BracketRound => ({
      id: round,
      label: ROUNDS[round].label,
      subtitle: ROUNDS[round].subtitle,
      size: ROUNDS[round].size,
      ties: roundTies(round, bracket, fixtures),
    });
    const playoff = build("playoff");
    const main = (["r16", "qf", "sf", "final"] as const).map(build);
    return {
      rounds: main,
      entry: {
        ...playoff,
        ties: orderPlayoffByR16(playoff.ties, main[0].ties).map(
          (tie, i) => tie ?? { id: `PO-hueco-${i + 1}`, legs: [] },
        ),
      },
    };
  }, [bracket, fixtures]);

  if (bracket.length === 0 && !entry.ties.some((tie) => tie.legs.length > 0))
    return (
      <CompetitionEmpty>
        El cuadro de {competitionName} se conocerá tras el sorteo de play-offs.
      </CompetitionEmpty>
    );

  return (
    <CompetitionBracket
      entry={entry}
      rounds={rounds}
      subtitle={`${competitionName} · Dos caminos que se cruzan en la final`}
      badge="Ida y vuelta · Final única"
      myTeamId={myTeamId}
      onOpenFixture={onOpenFixture}
    />
  );
}
