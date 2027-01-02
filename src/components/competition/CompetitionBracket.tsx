/**
 * Cuadro de eliminatorias con la final en el centro, común a todas las
 * competiciones: la pantalla le pasa sus rondas y aquí se ordenan y se pintan
 * los caminos.
 */
import { useMemo, useState, type ReactNode } from "react";
import { Trophy } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { Fixture } from "@/lib/season";
import {
  arrangeBracket,
  goalsOf,
  legNumber,
  type BracketRound,
  type BracketTie,
} from "@/lib/knockoutTie";
import { ClubCrest, clubName } from "./CompetitionUi";

type Cell = {
  tie: BracketTie;
  column: number;
  row: number;
  span: number;
  /** Une esta llave con las dos que la alimentan. */
  merge?: "left" | "right";
  /** Une esta llave con la siguiente. */
  advance?: "left" | "right";
  /** Remata la línea que llega de una sola llave. */
  enter?: "left" | "right" | "both";
  final?: boolean;
};

const ROWS_PER_TIE = 4;

function hasTeams(tie: BracketTie | undefined): boolean {
  return Boolean(tie?.teamA && tie.teamB);
}

/** Mitad izquierda, final y mitad derecha en espejo. */
function mirroredCells(
  rounds: BracketTie[][],
  openDraw: boolean,
  entryOf?: (tie: BracketTie) => BracketTie,
): Cell[] {
  const last = rounds.length - 1;
  // La ronda de acceso ocupa una columna más a cada lado.
  const offset = entryOf ? 1 : 0;
  const lastColumn = (last + offset) * 2 + 1;
  const cells: Cell[] = [];
  rounds.forEach((ties, r) => {
    if (r === last) return;
    const span = ROWS_PER_TIE * 2 ** r;
    const half = ties.length / 2;
    ties.forEach((tie, i) => {
      const right = i >= half;
      const index = right ? i - half : i;
      // Con sorteo puro en cada ronda no hay camino hasta que se conoce el cruce.
      const known = !openDraw || hasTeams(tie);
      // A la final siempre van las dos semifinales, haya sorteo o no.
      const nextKnown = !openDraw || r + 1 === last || hasTeams(rounds[r + 1][Math.floor(i / 2)]);
      const entry = r === 0 ? entryOf?.(tie) : undefined;
      if (entry)
        cells.push({
          tie: entry,
          column: right ? lastColumn : 1,
          row: index * span + 1,
          span,
          advance: right ? "left" : "right",
        });
      cells.push({
        tie,
        column: right ? lastColumn - offset - r : r + 1 + offset,
        row: index * span + 1,
        span,
        merge: r > 0 && known ? (right ? "right" : "left") : undefined,
        advance: nextKnown ? (right ? "left" : "right") : undefined,
        enter: entry ? (right ? "right" : "left") : undefined,
      });
    });
  });
  cells.push({
    tie: rounds[last][0],
    column: last + 1 + offset,
    enter: last > 0 ? "both" : undefined,
    row: 1,
    span: ROWS_PER_TIE * 2 ** Math.max(0, last - 1),
    final: true,
  });
  return cells;
}

/**
 * Escalera de la Intercontinental: los campeones entran en rondas distintas,
 * así que el camino va solo de izquierda a derecha.
 */
function ladderCells(rounds: BracketTie[][]): Cell[] {
  const [[playoff], [second, derby], [challenger], [final]] = rounds;
  return [
    { tie: playoff, column: 1, row: 1, span: 4, advance: "right" },
    { tie: second, column: 2, row: 1, span: 4, enter: "left", advance: "right" },
    { tie: derby, column: 2, row: 5, span: 4, advance: "right" },
    { tie: challenger, column: 3, row: 1, span: 8, merge: "left", advance: "right" },
    { tie: final, column: 4, row: 1, span: 8, enter: "left", final: true },
  ];
}

function legLabel(fixture: Fixture, index: number, total: number): string {
  const leg = legNumber(fixture);
  if (total === 1) return "Partido único";
  return leg === 1 ? "Ida" : leg === 2 ? "Vuelta" : `Partido ${index + 1}`;
}

function longDate(date?: string): string {
  if (!date || !/^\d{4}-\d{2}-\d{2}/.test(date)) return "Fecha por confirmar";
  return new Date(`${date.slice(0, 10)}T12:00:00`).toLocaleDateString("es-ES", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
}

function Side({
  team,
  label,
  score,
  tie,
  myTeamId,
}: {
  team?: string | null;
  label?: string;
  score?: number | null;
  tie: BracketTie;
  myTeamId?: string;
}) {
  return (
    <span
      className="cp-bracket__team"
      data-winner={(team && tie.winner === team) || undefined}
      data-lost={(team && tie.winner && tie.winner !== team) || undefined}
      data-mine={(team && team === myTeamId) || undefined}
      title={team ? clubName(team) : label}
    >
      <span className="cp-bracket__crest">
        {team ? <ClubCrest id={team} size={20} /> : <i aria-hidden="true">?</i>}
      </span>
      <span className="cp-bracket__name">{team ? clubName(team) : (label ?? "Por definir")}</span>
      <span className="cp-bracket__score">{score ?? "·"}</span>
    </span>
  );
}

export function CompetitionBracket({
  rounds,
  entry,
  title = "Camino a la final",
  icon,
  subtitle,
  badge,
  layout = "mirror",
  openDraw = false,
  openPending = false,
  myTeamId,
  onOpenFixture,
}: {
  /** De la primera a la final. */
  rounds: BracketRound[];
  /**
   * Ronda de acceso (play-offs de Champions): su llave `i` da rival a la
   * llave `i` de la primera ronda.
   */
  entry?: BracketRound;
  title?: string;
  /** Bandera u otro distintivo en lugar de la copa. */
  icon?: ReactNode;
  subtitle?: string;
  /** Formato: "Ida y vuelta", "Partido único"… */
  badge?: string;
  layout?: "mirror" | "ladder";
  /** Se sortea ronda a ronda: sin líneas hasta conocer el cruce. */
  openDraw?: boolean;
  /** Los partidos por jugar también se abren (tienen previa). */
  openPending?: boolean;
  myTeamId?: string;
  /** Sin función, los partidos solo se leen (archivo de temporadas). */
  onOpenFixture?: (fixture: Fixture) => void;
}) {
  const [selected, setSelected] = useState<BracketTie | null>(null);
  const cells = useMemo(() => {
    const arranged = arrangeBracket(rounds);
    if (layout === "ladder") return ladderCells(arranged);
    return mirroredCells(
      arranged,
      openDraw,
      entry && ((tie) => entry.ties[rounds[0].ties.indexOf(tie)]),
    );
  }, [rounds, entry, layout, openDraw]);

  const path = entry ? [entry, ...rounds] : rounds;
  const columns = layout === "ladder" ? path : [...path, ...path.slice(0, -1).reverse()];
  const finalColumn = path.length - 1;
  const rowCount = Math.max(...cells.map((cell) => cell.row + cell.span - 1));

  const canOpenLeg = (fixture: Fixture) =>
    Boolean(onOpenFixture) && (Boolean(fixture.result) || openPending);
  const open = (tie: BracketTie) => {
    if (tie.legs.length > 1) setSelected(tie);
    else if (tie.legs[0] && canOpenLeg(tie.legs[0])) onOpenFixture?.(tie.legs[0]);
  };

  const card = (tie: BracketTie) => (
    <button
      type="button"
      className="cp-bracket__card"
      data-mine={(myTeamId && (tie.teamA === myTeamId || tie.teamB === myTeamId)) || undefined}
      disabled={tie.legs.length === 0 || (tie.legs.length === 1 && !canOpenLeg(tie.legs[0]))}
      onClick={() => open(tie)}
      aria-label={
        hasTeams(tie)
          ? `${clubName(tie.teamA!)} contra ${clubName(tie.teamB!)}${
              tie.scoreA != null ? `, ${tie.scoreA} a ${tie.scoreB}` : ", pendiente"
            }`
          : "Cruce por definir"
      }
    >
      <Side team={tie.teamA} label={tie.labelA} score={tie.scoreA} tie={tie} myTeamId={myTeamId} />
      <Side team={tie.teamB} label={tie.labelB} score={tie.scoreB} tie={tie} myTeamId={myTeamId} />
      {tie.note && <span className="cp-bracket__note">{tie.note}</span>}
    </button>
  );

  return (
    <section className="cp-bracket" aria-label="Cuadro de eliminatorias">
      <header className="cp-bracket__head">
        <span className="ct-card__icon" aria-hidden="true">
          {icon ?? <Trophy className="h-4 w-4" />}
        </span>
        <div className="min-w-0">
          <h2>{title}</h2>
          {subtitle && <p>{subtitle}</p>}
        </div>
        {badge && <span className="cp-bracket__badge">{badge}</span>}
      </header>

      <div className="cp-bracket__scroll">
        <div
          className="cp-bracket__content"
          style={{
            minWidth: `${columns.length * 8.3}rem`,
            ["--cols" as string]: columns
              .map((_, i) => (i === finalColumn ? "minmax(9.6rem, 1.2fr)" : "minmax(7.4rem, 1fr)"))
              .join(" "),
          }}
        >
          <div className="cp-bracket__grid cp-bracket__titles">
            {columns.map((round, i) => (
              <div key={i} data-final={i === finalColumn || undefined}>
                <h3>{round.label}</h3>
                {round.subtitle && <p>{round.subtitle}</p>}
              </div>
            ))}
          </div>
          <div
            className="cp-bracket__grid"
            style={{
              gridTemplateRows: `repeat(${rowCount}, minmax(${rowCount > 16 ? 1.3 : 1.95}rem, auto))`,
            }}
          >
            {cells.map(({ tie, column, row, span, merge, advance, enter, final }) => (
              <div
                key={`${column}-${row}`}
                className="cp-bracket__cell"
                data-merge={merge}
                data-advance={advance}
                data-enter={enter}
                style={{ gridColumn: column, gridRow: `${row} / span ${span}` }}
              >
                {final ? (
                  <div className="cp-bracket__final">
                    <span>
                      <Trophy aria-hidden="true" /> Final
                    </span>
                    {card(tie)}
                    {tie.winner && (
                      <p className="cp-bracket__champion">
                        <ClubCrest id={tie.winner} size={44} />
                        <span>
                          <small>Campeón</small>
                          {clubName(tie.winner)}
                        </span>
                      </p>
                    )}
                  </div>
                ) : (
                  card(tie)
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      <Dialog open={!!selected} onOpenChange={(isOpen) => !isOpen && setSelected(null)}>
        <DialogContent className="max-w-xl border-border/70 bg-background/95 backdrop-blur-xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-black">
              {hasTeams(selected ?? undefined)
                ? `${clubName(selected!.teamA!)} vs ${clubName(selected!.teamB!)}`
                : "Eliminatoria"}
            </DialogTitle>
            <DialogDescription>
              {onOpenFixture
                ? "Elige un partido de la eliminatoria."
                : "Los dos partidos de la eliminatoria."}
            </DialogDescription>
          </DialogHeader>
          <div className="divide-y divide-border/60">
            {selected?.legs.map((fixture, i, all) => (
              <button
                key={fixture.id}
                type="button"
                disabled={!canOpenLeg(fixture)}
                data-pending={!fixture.result || undefined}
                onClick={() => {
                  setSelected(null);
                  onOpenFixture?.(fixture);
                }}
                className="block w-full rounded-lg px-2 py-3 text-center transition enabled:hover:bg-muted/50 disabled:cursor-default data-[pending]:disabled:opacity-60"
              >
                <span className="block text-xs font-bold text-muted-foreground">
                  {legLabel(fixture, i, all.length)} · {longDate(fixture.date)}
                </span>
                <span className="mt-1.5 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 text-sm font-semibold">
                  <span className="flex min-w-0 items-center justify-end gap-2">
                    <span className="truncate">{clubName(fixture.homeId)}</span>
                    <ClubCrest id={fixture.homeId} size={24} />
                  </span>
                  <span className="min-w-14 text-base font-black tabular-nums">
                    {fixture.result
                      ? `${goalsOf(fixture, fixture.homeId)} – ${goalsOf(fixture, fixture.awayId)}`
                      : "vs"}
                  </span>
                  <span className="flex min-w-0 items-center gap-2">
                    <ClubCrest id={fixture.awayId} size={24} />
                    <span className="truncate">{clubName(fixture.awayId)}</span>
                  </span>
                </span>
              </button>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </section>
  );
}
