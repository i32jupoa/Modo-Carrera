import type { ReactNode } from "react";
import type { Fixture } from "@/lib/season";
import { matchScorers } from "@/lib/continentalView";
import { fixtureWinner, goalsOf } from "@/lib/knockoutTie";
import { clubName, MatchRow } from "./CompetitionUi";

/** "mar, 16 feb". */
export function shortDate(iso?: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return "";
  return new Date(`${iso.slice(0, 10)}T12:00:00`)
    .toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short" })
    .replace(/\./g, "");
}

/** Goleadores sin repetir nombres: "Chalov 1', 45'". */
function scorersOf(fixture: Fixture) {
  const merge = (goals: string[]) => {
    const byPlayer = new Map<string, string[]>();
    for (const goal of goals) {
      const [, name, minute] = /^(.*?) (\d+'.*)$/.exec(goal) ?? [goal, goal, ""];
      byPlayer.set(name, [...(byPlayer.get(name) ?? []), minute]);
    }
    return [...byPlayer].map(([name, minutes]) => `${name} ${minutes.join(", ")}`.trim());
  };
  const { home, away } = matchScorers(fixture);
  return { home: merge(home), away: merge(away) };
}

/** Fila de un partido guardado, igual en todas las competiciones. */
export function FixtureRow({
  fixture,
  myTeamId,
  label,
  date,
  showMine = true,
  showScorers = false,
  openPending = false,
  onOpen,
  attrs,
}: {
  fixture: Fixture;
  myTeamId?: string;
  label?: ReactNode;
  /** Por defecto, la fecha del partido; false para no repetirla. */
  date?: ReactNode | false;
  showMine?: boolean;
  showScorers?: boolean;
  /** Los partidos por jugar también se abren (tienen previa). */
  openPending?: boolean;
  onOpen?: (fixture: Fixture) => void;
  attrs?: Record<string, string>;
}) {
  const { result } = fixture;
  const winner = fixtureWinner(fixture);
  const home = goalsOf(fixture, fixture.homeId);
  const away = goalsOf(fixture, fixture.awayId);
  const canOpen = Boolean(onOpen && (result || openPending));
  return (
    <MatchRow
      attrs={attrs}
      homeId={fixture.homeId}
      awayId={fixture.awayId}
      myTeamId={myTeamId}
      showMine={showMine}
      label={label}
      date={date === false ? undefined : (date ?? shortDate(fixture.date))}
      goals={result ? [home, away] : null}
      note={
        result?.penalties
          ? `Pen. ${result.penalties.homeGoals}–${result.penalties.awayGoals}`
          : result?.extraTime
            ? "Prórroga"
            : undefined
      }
      winner={winner ? (winner === fixture.homeId ? "home" : "away") : null}
      scorers={showScorers && result ? scorersOf(fixture) : undefined}
      onOpen={canOpen ? () => onOpen?.(fixture) : undefined}
      ariaLabel={`${clubName(fixture.homeId)} contra ${clubName(fixture.awayId)}${
        result ? `, ${home} a ${away}. Ver detalle` : ". Ver previa"
      }`}
    />
  );
}
