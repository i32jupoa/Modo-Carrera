import type { ReactNode } from "react";
import type { Fixture } from "@/lib/season";
import { groupTies, legNumber } from "@/lib/knockoutTie";
import {
  ClubCrest,
  clubName,
  CompetitionEmpty,
  MatchPanel,
  Score,
} from "@/components/competition/CompetitionUi";
import { FixtureRow } from "@/components/competition/FixtureRow";

/**
 * Una eliminatoria: los dos clubes con el global en grande y, debajo, sus
 * partidos. Va siempre dentro de un `MatchPanel`.
 */
export function TieBlock({
  teamA,
  teamB,
  goals,
  winner,
  winnerVerb = "Clasifica",
  meta,
  note,
  myTeamId,
  attrs,
  teamAttr,
  children,
}: {
  teamA: string;
  teamB: string;
  /** Global; null si no se ha jugado nada. */
  goals: [number, number] | null;
  winner?: string | null;
  winnerVerb?: string;
  meta?: ReactNode;
  note?: ReactNode;
  myTeamId?: string;
  /** data-* de la eliminatoria. */
  attrs?: Record<string, string>;
  /** data-* que lleva el id de cada club. */
  teamAttr?: string;
  children: ReactNode;
}) {
  const mine = Boolean(myTeamId) && (teamA === myTeamId || teamB === myTeamId);
  const side = (id: string, which: "home" | "away") => (
    <span
      className="cp-row__side"
      data-side={which}
      data-won={winner === id || undefined}
      data-lost={(winner && winner !== id) || undefined}
      data-mine={id === myTeamId || undefined}
      data-winner={winner === id || undefined}
      {...(teamAttr ? { [teamAttr]: id } : {})}
    >
      <span className="grid h-9 w-9 shrink-0 place-items-center overflow-hidden">
        <ClubCrest id={id} size={36} />
      </span>
      <span className="cp-row__name">{clubName(id)}</span>
    </span>
  );
  return (
    <section className="cp-tie" data-mine={mine || undefined} {...attrs}>
      <header className="cp-tie__head">
        <div className="cp-row__meta">
          {mine && <span className="cp-mine-chip">Tu eliminatoria</span>}
          {meta && <span>{meta}</span>}
        </div>
        <div className="cp-row__main">
          {side(teamA, "home")}
          <Score
            goals={goals}
            winner={winner ? (winner === teamA ? "home" : "away") : null}
            note={note}
          />
          {side(teamB, "away")}
        </div>
        <div className="cp-row__end">
          {winner && (
            <span className="cp-tie__winner">
              <small>{winnerVerb} </small>
              {clubName(winner)}
            </span>
          )}
        </div>
      </header>
      {children}
    </section>
  );
}

/**
 * Eliminatorias en un solo panel. Las de ida y vuelta llevan su global; las de
 * partido único van en filas seguidas. La del usuario, siempre la primera.
 */
export function KnockoutTieList({
  fixtures,
  title,
  detail,
  aside,
  bare = false,
  onOpenFixture,
  myTeamId,
  openPending = false,
  fullRoundName = false,
}: {
  fixtures: Fixture[];
  title?: ReactNode;
  detail?: ReactNode;
  aside?: ReactNode;
  /** Solo las filas, para meterlas en un panel que ya existe. */
  bare?: boolean;
  onOpenFixture?: (fixture: Fixture) => void;
  myTeamId?: string;
  openPending?: boolean;
  /** "Octavos · Ida" en vez de solo "Ida". */
  fullRoundName?: boolean;
}) {
  const ties = groupTies(fixtures);
  if (ties.length === 0)
    return <CompetitionEmpty>Todavía no hay eliminatorias disputadas.</CompetitionEmpty>;

  const isMine = (tie: (typeof ties)[number]) =>
    tie.teamA === myTeamId || tie.teamB === myTeamId ? 1 : 0;
  const ordered = bare ? ties : [...ties].sort((a, b) => isMine(b) - isMine(a));

  const rows = ordered.map((tie) => {
    const twoLegged = tie.legs.length > 1 || legNumber(tie.legs[0]) !== 0;
    const legs = tie.legs.map((leg) => {
      const number = legNumber(leg);
      return (
        <FixtureRow
          key={leg.id}
          fixture={leg}
          myTeamId={myTeamId}
          // A doble partido ya va marcada la eliminatoria entera.
          showMine={!twoLegged}
          label={
            fullRoundName ? leg.round : number === 1 ? "Ida" : number === 2 ? "Vuelta" : undefined
          }
          openPending={openPending}
          onOpen={onOpenFixture}
        />
      );
    });
    if (!twoLegged) return legs;
    return (
      <TieBlock
        key={tie.key}
        teamA={tie.teamA}
        teamB={tie.teamB}
        goals={tie.started ? [tie.goalsA, tie.goalsB] : null}
        winner={tie.winner}
        meta={!tie.started ? "Ida y vuelta" : tie.complete ? "Global" : "Global parcial"}
        note={
          tie.penalties
            ? `Pen. ${tie.penalties.a}–${tie.penalties.b}`
            : tie.extraTime
              ? "Prórroga"
              : undefined
        }
        myTeamId={myTeamId}
      >
        {legs}
      </TieBlock>
    );
  });

  if (bare) return <>{rows}</>;
  const played = fixtures.filter((fixture) => fixture.result).length;
  return (
    <MatchPanel
      title={title}
      detail={detail}
      aside={aside ?? `${played}/${fixtures.length} jugados`}
    >
      {rows}
    </MatchPanel>
  );
}
