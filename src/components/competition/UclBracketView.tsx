/**
 * Fase M: cuadro de eliminatorias de la Champions League, extraído tal cual
 * de la antigua ruta `src/routes/ucl.tsx` (antes duplicado en variantes
 * muertas dentro de Europa/Conference). La página europea compartida
 * (`EuropeanCompetitionPage`) lo usa solo para UCL; UEL/UECL siguen con
 * `EuropeanKnockoutBracket`. Sin cambios de aspecto ni de comportamiento.
 */
import { useState } from "react";
import { Trophy } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { teamById, LEAGUES, type LeagueId } from "@/data/teams";
import { TeamBadge } from "@/components/TeamBadge";
import { TeamLogo } from "@/components/TeamLogo";
import { teamLogoUrl } from "@/lib/teamLogos";
import type { UCLBracketSlot } from "@/data/ucl";
import type { Fixture } from "@/lib/season";
import {
  orderPlayoffByR16,
  orderTieBySecondLegHome,
  splitUclBracketSides,
} from "@/lib/uclBracketLayout";

function teamName(id: string) {
  try {
    return teamById(id).name;
  } catch {
    return id;
  }
}

function getLeagueName(leagueId: string): string {
  return LEAGUES[leagueId as LeagueId]?.name || leagueId;
}

interface BracketMatchup {
  id: string; // "R16-1", "QF-1", etc.
  round: string; // "playoff", "r16", "qf", "sf", "final"
  homeTeam: string | null; // ID del equipo original (inmutable una vez se establece)
  awayTeam: string | null; // ID del equipo original (inmutable una vez se establece)
  winner: string | null; // ID del ÚNICO ganador de esta llave que avanza a la siguiente ronda
}

interface ImmutableBracketState {
  playoff: BracketMatchup[];
  r16: BracketMatchup[];
  qf: BracketMatchup[];
  sf: BracketMatchup[];
  final: BracketMatchup;
}

// Build immutable bracket state from fixtures (not bracket slots)
function isBracketFixture(value: unknown): value is Fixture {
  if (!value || typeof value !== "object") return false;
  const f = value as Partial<Fixture>;
  return (
    typeof f.homeId === "string" && typeof f.awayId === "string" && typeof f.round === "string"
  );
}

function getFixturesForBracketMatchup(matchup: BracketMatchup, fixtures: Fixture[]) {
  const safeFixtures = Array.isArray(fixtures) ? fixtures.filter(isBracketFixture) : [];
  if (matchup.round === "final") {
    return {
      single: safeFixtures.find((fixture) => fixture.round === "Final") ?? null,
      leg1: null,
      leg2: null,
    };
  }

  if (!matchup.homeTeam || !matchup.awayTeam) {
    return { single: null, leg1: null, leg2: null };
  }

  const roundPrefix = matchup.round === "playoff" ? "Playoff" : matchup.round.toUpperCase();
  const teams = [matchup.homeTeam, matchup.awayTeam].sort().join("|");
  const tieFixtures = safeFixtures.filter(
    (fixture) =>
      fixture.round?.startsWith(roundPrefix) &&
      (fixture.matchday == null || fixture.matchday > 0) &&
      [fixture.homeId, fixture.awayId].sort().join("|") === teams,
  );

  return {
    single: null,
    leg1: tieFixtures.find((fixture) => fixture.round?.endsWith("-Leg1")) ?? null,
    leg2: tieFixtures.find((fixture) => fixture.round?.endsWith("-Leg2")) ?? null,
  };
}

function buildImmutableBracketState(fixtures: Fixture[]): ImmutableBracketState {
  const playoff: BracketMatchup[] = [];
  const r16: BracketMatchup[] = [];
  const qf: BracketMatchup[] = [];
  const sf: BracketMatchup[] = [];
  let final: BracketMatchup = {
    id: "F",
    round: "final",
    homeTeam: null,
    awayTeam: null,
    winner: null,
  };

  const safeFixtures = Array.isArray(fixtures) ? fixtures.filter(isBracketFixture) : [];

  // Helper to group fixtures by tie (same teams in both legs)
  const groupFixturesByTie = (roundPrefix: string): Map<string, Fixture[]> => {
    const ties = new Map<string, Fixture[]>();
    const roundFixtures = safeFixtures.filter(
      (f) =>
        typeof f.round === "string" &&
        f.round.startsWith(roundPrefix) &&
        (f.matchday == null || f.matchday > 0),
    );

    for (const f of roundFixtures) {
      const key = [f.homeId, f.awayId].sort().join("-");
      if (!ties.has(key)) {
        ties.set(key, []);
      }
      ties.get(key)!.push(f);
    }

    return ties;
  };

  // Helper to calculate winner from leg1 and leg2
  const calculateWinnerFromLegs = (leg1: Fixture, leg2: Fixture): string | null => {
    if (!leg1.result || !leg2.result) return null;

    // The second leg decides ties level on aggregate via extra time/penalties.
    if (leg2.result.penalties) {
      return leg2.result.penalties.homeGoals > leg2.result.penalties.awayGoals
        ? leg2.homeId
        : leg2.awayId;
    }

    const aggHome =
      leg1.result.homeGoals + leg2.result.awayGoals + (leg2.result.extraTime?.awayGoals || 0);
    const aggAway =
      leg1.result.awayGoals + leg2.result.homeGoals + (leg2.result.extraTime?.homeGoals || 0);

    return aggHome > aggAway ? leg1.homeId : leg1.awayId;
  };

  // Build playoff matchups from fixtures
  const playoffTies = groupFixturesByTie("Playoff");
  let playoffIndex = 0;
  for (const [key, tieFixtures] of [...playoffTies.entries()].sort((a, b) =>
    (a[1][0]?.id ?? "").localeCompare(b[1][0]?.id ?? "", undefined, { numeric: true }),
  )) {
    if (tieFixtures.length >= 1) {
      const leg1 = tieFixtures.find((f) => f.round?.includes("Leg1"));
      const leg2 = tieFixtures.find((f) => f.round?.includes("Leg2"));

      playoff.push({
        id: `PO-${playoffIndex + 1}`,
        round: "playoff",
        homeTeam: leg1?.homeId || null,
        awayTeam: leg1?.awayId || null,
        winner: leg1 && leg2 ? calculateWinnerFromLegs(leg1, leg2) : null,
      });
      playoffIndex++;
    }
  }

  // Build R16 matchups from fixtures
  const r16Ties = groupFixturesByTie("R16");
  let r16Index = 0;
  for (const [key, tieFixtures] of [...r16Ties.entries()].sort((a, b) =>
    (a[1][0]?.id ?? "").localeCompare(b[1][0]?.id ?? "", undefined, { numeric: true }),
  )) {
    if (tieFixtures.length >= 1) {
      const leg1 = tieFixtures.find((f) => f.round?.includes("Leg1"));
      const leg2 = tieFixtures.find((f) => f.round?.includes("Leg2"));

      r16.push({
        id: `R16-${r16Index + 1}`,
        round: "r16",
        homeTeam: leg1?.homeId || null,
        awayTeam: leg1?.awayId || null,
        winner: leg1 && leg2 ? calculateWinnerFromLegs(leg1, leg2) : null,
      });
      r16Index++;
    }
  }

  // Build QF matchups from fixtures
  const qfTies = groupFixturesByTie("QF");
  let qfIndex = 0;
  for (const [key, tieFixtures] of [...qfTies.entries()].sort((a, b) =>
    (a[1][0]?.id ?? "").localeCompare(b[1][0]?.id ?? "", undefined, { numeric: true }),
  )) {
    if (tieFixtures.length >= 1) {
      const leg1 = tieFixtures.find((f) => f.round?.includes("Leg1"));
      const leg2 = tieFixtures.find((f) => f.round?.includes("Leg2"));

      qf.push({
        id: `QF-${qfIndex + 1}`,
        round: "qf",
        homeTeam: leg1?.homeId || null,
        awayTeam: leg1?.awayId || null,
        winner: leg1 && leg2 ? calculateWinnerFromLegs(leg1, leg2) : null,
      });
      qfIndex++;
    }
  }

  // Build SF matchups from fixtures
  const sfTies = groupFixturesByTie("SF");
  let sfIndex = 0;
  for (const [key, tieFixtures] of [...sfTies.entries()].sort((a, b) =>
    (a[1][0]?.id ?? "").localeCompare(b[1][0]?.id ?? "", undefined, { numeric: true }),
  )) {
    if (tieFixtures.length >= 1) {
      const leg1 = tieFixtures.find((f) => f.round?.includes("Leg1"));
      const leg2 = tieFixtures.find((f) => f.round?.includes("Leg2"));

      sf.push({
        id: `SF-${sfIndex + 1}`,
        round: "sf",
        homeTeam: leg1?.homeId || null,
        awayTeam: leg1?.awayId || null,
        winner: leg1 && leg2 ? calculateWinnerFromLegs(leg1, leg2) : null,
      });
      sfIndex++;
    }
  }

  // Build final from fixtures
  const finalFixture = safeFixtures.find((f) => f.round === "Final");
  if (finalFixture) {
    final = {
      id: "F",
      round: "final",
      homeTeam: finalFixture.homeId,
      awayTeam: finalFixture.awayId,
      winner: finalFixture.result
        ? finalFixture.result.homeGoals > finalFixture.result.awayGoals
          ? finalFixture.homeId
          : finalFixture.awayId
        : null,
    };
  }

  return { playoff, r16, qf, sf, final };
}

// Calculate real aggregate result from fixtures by tie
function getRealMatchResult(
  matchup: BracketMatchup,
  fixtures: Fixture[],
): {
  homeGoals: number;
  awayGoals: number;
  winner: string;
  extraTime?: boolean;
  penalties?: { homeGoals: number; awayGoals: number };
  lastLeg?: Fixture;
} | null {
  if (
    !matchup ||
    typeof matchup !== "object" ||
    typeof matchup.homeTeam !== "string" ||
    typeof matchup.awayTeam !== "string"
  )
    return null;
  const safeFixtures = Array.isArray(fixtures) ? fixtures.filter(isBracketFixture) : [];

  // For final, find the single fixture
  if (matchup.round === "final") {
    const finalMatch = safeFixtures.find((f) => f.round === "Final");
    if (finalMatch?.result) {
      const extraTime = !!finalMatch.result.extraTime;
      const penalties = finalMatch.result.penalties
        ? {
            homeGoals: finalMatch.result.penalties.homeGoals,
            awayGoals: finalMatch.result.penalties.awayGoals,
          }
        : undefined;
      return {
        homeGoals: finalMatch.result.homeGoals,
        awayGoals: finalMatch.result.awayGoals,
        winner: finalMatch.result.penalties
          ? finalMatch.result.penalties.homeGoals > finalMatch.result.penalties.awayGoals
            ? finalMatch.homeId
            : finalMatch.awayId
          : finalMatch.result.homeGoals > finalMatch.result.awayGoals
            ? finalMatch.homeId
            : finalMatch.awayId,
        extraTime,
        penalties,
        lastLeg: finalMatch,
      };
    }
    return null;
  }

  // For two-legged ties, find both legs by team IDs
  const roundPrefix = matchup.round === "playoff" ? "Playoff" : matchup.round.toUpperCase();
  const roundFixtures = safeFixtures.filter(
    (f) =>
      typeof f.round === "string" &&
      f.round.startsWith(roundPrefix) &&
      (f.matchday == null || f.matchday > 0),
  );

  // Find the two legs for this tie
  const leg1 = roundFixtures.find(
    (f) => f.homeId === matchup.homeTeam && f.awayId === matchup.awayTeam,
  );
  const leg2 = roundFixtures.find(
    (f) => f.homeId === matchup.awayTeam && f.awayId === matchup.homeTeam,
  );

  if (leg1?.result && leg2?.result) {
    // Check if leg2 went to extra time or penalties
    const extraTime = !!leg2.result.extraTime;
    const penalties = leg2.result.penalties
      ? { homeGoals: leg2.result.penalties.homeGoals, awayGoals: leg2.result.penalties.awayGoals }
      : undefined;

    // Determine winner based on penalties if they exist
    let winner: string;
    if (penalties) {
      winner = penalties.homeGoals > penalties.awayGoals ? leg2.homeId : leg2.awayId;
    } else if (extraTime) {
      const homeAgg =
        leg1.result.homeGoals + leg2.result.awayGoals + (leg2.result.extraTime?.awayGoals || 0);
      const awayAgg =
        leg1.result.awayGoals + leg2.result.homeGoals + (leg2.result.extraTime?.homeGoals || 0);
      winner = homeAgg > awayAgg ? leg1.homeId : leg1.awayId;
    } else {
      const homeAgg = leg1.result.homeGoals + leg2.result.awayGoals;
      const awayAgg = leg1.result.awayGoals + leg2.result.homeGoals;
      winner = homeAgg > awayAgg ? leg1.homeId : leg1.awayId;
    }

    // Correct aggregate calculation for two-legged ties
    const homeAgg =
      leg1.result.homeGoals + leg2.result.awayGoals + (leg2.result.extraTime?.awayGoals || 0);
    const awayAgg =
      leg1.result.awayGoals + leg2.result.homeGoals + (leg2.result.extraTime?.homeGoals || 0);
    return { homeGoals: homeAgg, awayGoals: awayAgg, winner, extraTime, penalties, lastLeg: leg2 };
  }

  // If only leg1 is played, show leg1 result
  if (leg1?.result) {
    return {
      homeGoals: leg1.result.homeGoals,
      awayGoals: leg1.result.awayGoals,
      winner: leg1.result.homeGoals > leg1.result.awayGoals ? leg1.homeId : leg1.awayId,
      lastLeg: leg1,
    };
  }

  return null;
}

export function UclBracketView({
  bracket,
  fixtures,
  onOpenFixture,
}: {
  bracket: UCLBracketSlot[];
  fixtures: Fixture[];
  onOpenFixture?: (fixture: Fixture) => void;
}) {
  const [selectedTie, setSelectedTie] = useState<{
    matchup: BracketMatchup;
    leg1: Fixture | null;
    leg2: Fixture | null;
  } | null>(null);

  if (!Array.isArray(bracket) || bracket.length === 0) {
    return (
      <div className="rounded-2xl border border-border/60 bg-card/50 p-5 text-sm text-muted-foreground">
        El cuadro se generará tras el sorteo de play-offs.
      </div>
    );
  }

  let bracketState: ImmutableBracketState;
  try {
    // Fixtures are authoritative: each displayed tie and its route must match
    // the real fixture IDs and the persisted competition progression.
    bracketState = buildImmutableBracketState(Array.isArray(fixtures) ? fixtures : []);
  } catch (error) {
    console.error("[BracketView] Error construyendo cuadro:", error);
    return (
      <div className="rounded-2xl border border-border/60 bg-card/50 p-6 text-center text-muted-foreground">
        <p className="font-semibold">No se pudo cargar el cuadro</p>
        <p className="mt-1 text-sm">
          Los partidos y resultados siguen guardados; el cuadro se reconstruirá con los datos
          válidos.
        </p>
      </div>
    );
  }

  const withPlaceholders = (
    items: BracketMatchup[],
    count: number,
    round: string,
    prefix: string,
  ) =>
    Array.from(
      { length: count },
      (_, index) =>
        items[index] ??
        ({
          id: `${prefix}-${index + 1}`,
          round,
          homeTeam: null,
          awayTeam: null,
          winner: null,
        } satisfies BracketMatchup),
    );

  const r16 = withPlaceholders(bracketState.r16, 8, "r16", "R16");
  const playoff = withPlaceholders(bracketState.playoff, 8, "playoff", "PO");
  const qf = withPlaceholders(bracketState.qf, 4, "qf", "QF");
  const sf = withPlaceholders(bracketState.sf, 2, "sf", "SF");

  // The playoff order must first match its destination in the R16. Only then
  // do we split both halves and mirror the right-hand route around the final.
  const playoffByR16 = orderPlayoffByR16(playoff, r16).map(
    (matchup, index) =>
      matchup ??
      ({
        id: `PO-TBD-${index + 1}`,
        round: "playoff",
        homeTeam: null,
        awayTeam: null,
        winner: null,
      } satisfies BracketMatchup),
  );
  const sides = splitUclBracketSides(playoffByR16, r16, qf, sf);

  const safeTeamName = (id: string): string => {
    if (typeof id !== "string" || !id || id.startsWith("winner-")) return "Por definir";
    try {
      return teamName(id);
    } catch {
      return id;
    }
  };

  const getTeamLogoPath = (teamId: string): string => {
    if (
      typeof teamId !== "string" ||
      !teamId ||
      teamId.startsWith("PO-WINNER-") ||
      teamId.startsWith("winner-")
    ) {
      return "";
    }

    // Fase I-C: escudo directo por manifiesto, sin construir rutas
    // /logos/<liga>/<equipo>.png que ya no existen tras el dedupe/WebP.
    try {
      return teamLogoUrl(teamById(teamId).name) ?? "";
    } catch {
      return "";
    }
  };

  const finalMatchup: BracketMatchup = bracketState.final ?? {
    id: "F",
    round: "final",
    homeTeam: null,
    awayTeam: null,
    winner: null,
  };

  const openMatchup = (matchup: BracketMatchup) => {
    const tie = getFixturesForBracketMatchup(matchup, fixtures);
    // Finals are single matches and open only after being played. For a
    // two-legged tie, open the selector even when both legs are pending;
    // played-only navigation is enforced by each leg button in the dialog.
    if (matchup.round === "final") {
      if (tie.single?.result) onOpenFixture?.(tie.single);
      return;
    }
    if (!matchup.homeTeam || !matchup.awayTeam) return;
    setSelectedTie({ matchup, leg1: tie.leg1, leg2: tie.leg2 });
  };

  const selectLeg = (fixture: Fixture) => {
    if (!fixture.result) return;
    setSelectedTie(null);
    onOpenFixture?.(fixture);
  };

  const formatFixtureDate = (date?: string) => {
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return "Fecha por confirmar";
    return new Date(`${date}T12:00:00`).toLocaleDateString("es-ES", {
      day: "numeric",
      month: "long",
      year: "numeric",
    });
  };

  const columns = [
    { title: "Play-off", subtitle: "Acceso a octavos" },
    { title: "Octavos", subtitle: "16 equipos" },
    { title: "Cuartos", subtitle: "8 equipos" },
    { title: "Semifinal", subtitle: "Ida y vuelta" },
    { title: "Final", subtitle: "Por el título" },
    { title: "Semifinal", subtitle: "Ida y vuelta" },
    { title: "Cuartos", subtitle: "8 equipos" },
    { title: "Octavos", subtitle: "16 equipos" },
    { title: "Play-off", subtitle: "Acceso a octavos" },
  ];

  const renderMatchCard = (matchup: BracketMatchup) => (
    <ImmutableMatchCard
      matchup={matchup}
      fixtures={fixtures}
      safeTeamName={safeTeamName}
      getTeamLogoPath={getTeamLogoPath}
      onOpenMatchup={openMatchup}
    />
  );

  const renderCell = (matchup: BracketMatchup, column: number, row: string, className = "") => (
    <div
      key={matchup.id}
      className={`ucl-bracket-cell ${className}`}
      style={{ gridColumn: column, gridRow: row }}
    >
      {renderMatchCard(matchup)}
    </div>
  );

  return (
    <section className="ucl-bracket-shell overflow-hidden rounded-2xl border border-border/70 bg-card/55 shadow-xl shadow-black/10 backdrop-blur-xl">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/60 px-4 py-4 md:px-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-[var(--comp-accent)]/30 bg-[var(--comp-accent)]/10 text-[var(--comp-accent)]">
            <Trophy className="h-5 w-5" />
          </div>
          <div>
            <h3 className="text-sm font-black tracking-wide text-foreground">Camino a la final</h3>
            <p className="text-xs text-muted-foreground">
              Dos caminos simétricos que terminan en la final central
            </p>
          </div>
        </div>
        <div className="rounded-full border border-border/70 bg-background/50 px-3 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
          Eliminatorias · Ida y vuelta
        </div>
      </div>

      <div className="overflow-x-auto px-3 py-4 md:px-5 md:py-5">
        <div className="ucl-bracket-content">
          <div className="ucl-bracket-headings">
            {columns.map((column, index) => (
              <div
                key={`${column.title}-${index}`}
                className={`flex min-w-0 items-center gap-2 px-1 ${index === 4 ? "justify-center text-center" : ""}`}
              >
                <span className="text-[10px] font-black tabular-nums text-[var(--comp-accent)]">
                  {String(index + 1).padStart(2, "0")}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-xs font-extrabold uppercase tracking-wider text-foreground">
                    {column.title}
                  </div>
                  <div className="truncate text-[10px] text-muted-foreground">
                    {column.subtitle}
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div
            className="ucl-bracket-board"
            aria-label="Cuadro de eliminatorias de la Champions League con la final en el centro"
          >
            {sides.left.playoff.map((matchup, index) =>
              renderCell(matchup, 1, `${index * 4 + 1} / span 4`, "ucl-bracket-advance-right"),
            )}
            {sides.left.r16.map((matchup, index) =>
              renderCell(matchup, 2, `${index * 4 + 1} / span 4`, "ucl-bracket-advance-right"),
            )}
            {sides.left.qf.map((matchup, index) =>
              renderCell(
                matchup,
                3,
                `${index * 8 + 1} / span 8`,
                "ucl-bracket-merge-left ucl-bracket-advance-right",
              ),
            )}
            {sides.left.sf &&
              renderCell(
                sides.left.sf,
                4,
                "1 / span 16",
                "ucl-bracket-merge-left ucl-bracket-advance-right",
              )}

            <div
              className="ucl-bracket-cell ucl-bracket-final"
              style={{ gridColumn: 5, gridRow: "1 / span 16" }}
            >
              <div className="w-full rounded-2xl border border-amber-400/30 bg-gradient-to-b from-amber-500/10 to-background/90 p-3 text-center shadow-lg shadow-amber-950/10">
                <div className="mb-3 flex items-center justify-center gap-2 text-[10px] font-black uppercase tracking-[0.18em] text-amber-500">
                  <Trophy className="h-4 w-4" /> Final
                </div>
                {renderMatchCard(finalMatchup)}
              </div>
            </div>

            {sides.right.sf &&
              renderCell(
                sides.right.sf,
                6,
                "1 / span 16",
                "ucl-bracket-merge-right ucl-bracket-advance-left",
              )}
            {sides.right.qf.map((matchup, index) =>
              renderCell(
                matchup,
                7,
                `${index * 8 + 1} / span 8`,
                "ucl-bracket-merge-right ucl-bracket-advance-left",
              ),
            )}
            {sides.right.r16.map((matchup, index) =>
              renderCell(matchup, 8, `${index * 4 + 1} / span 4`, "ucl-bracket-advance-left"),
            )}
            {sides.right.playoff.map((matchup, index) =>
              renderCell(matchup, 9, `${index * 4 + 1} / span 4`, "ucl-bracket-advance-left"),
            )}
          </div>
        </div>
      </div>

      <Dialog open={!!selectedTie} onOpenChange={(open) => !open && setSelectedTie(null)}>
        <DialogContent className="max-w-2xl border-border/70 bg-background/95 backdrop-blur-xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-black">
              {selectedTie
                ? `${safeTeamName(selectedTie.leg2?.homeId ?? selectedTie.matchup.awayTeam ?? "")} vs ${safeTeamName(selectedTie.leg2?.awayId ?? selectedTie.matchup.homeTeam ?? "")}`
                : "Eliminatoria"}
            </DialogTitle>
            <DialogDescription>
              Selecciona la ida o la vuelta para consultar ese partido y su resultado.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            {(
              [
                { label: "IDA", fixture: selectedTie?.leg1 },
                { label: "VUELTA", fixture: selectedTie?.leg2 },
              ] as const
            ).map(({ label, fixture }) =>
              fixture ? (
                <button
                  key={label}
                  type="button"
                  disabled={!fixture.result}
                  aria-disabled={!fixture.result}
                  onClick={() => selectLeg(fixture)}
                  className={`rounded-xl border border-border/70 bg-card/70 p-3 text-left transition ${fixture.result ? "hover:border-[var(--comp-accent)]/60 hover:bg-card" : "cursor-not-allowed opacity-55"}`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-black tracking-[0.14em] text-[var(--comp-accent)]">
                      {label}
                    </span>
                    <span className="text-[10px] font-semibold text-muted-foreground">
                      {fixture.result ? "Disputado" : "Pendiente"}
                    </span>
                  </div>
                  <div className="mt-2 space-y-2">
                    {[fixture.homeId, fixture.awayId].map((teamId, teamIndex) => {
                      let crest = <TeamBadge teamId={teamId} size={27} />;
                      try {
                        const team = teamById(teamId);
                        crest = (
                          <TeamLogo
                            teamName={team.name}
                            leagueName={getLeagueName(team.league)}
                            size={27}
                          />
                        );
                      } catch {
                        // Keep the short-name badge when a legacy team has no catalogue entry.
                      }
                      const score =
                        teamIndex === 0 ? fixture.result?.homeGoals : fixture.result?.awayGoals;
                      return (
                        <div
                          key={`${label}-${teamId}-${teamIndex}`}
                          className="flex min-w-0 items-center gap-2 rounded-lg bg-background/55 px-2 py-1.5"
                        >
                          <span className="flex h-7 w-7 shrink-0 items-center justify-center">
                            {crest}
                          </span>
                          <span className="min-w-0 flex-1 truncate text-sm font-semibold">
                            {safeTeamName(teamId)}
                          </span>
                          <span className="min-w-5 text-right font-mono text-base font-black tabular-nums">
                            {score ?? "–"}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                  <div className="mt-2 border-t border-border/60 pt-2 text-[11px] text-muted-foreground">
                    {formatFixtureDate(fixture.date)} ·{" "}
                    {fixture.result
                      ? "Ver ficha del partido"
                      : "Pendiente · no disponible hasta jugarse"}
                  </div>
                </button>
              ) : (
                <div
                  key={label}
                  className="rounded-xl border border-dashed border-border/70 bg-background/40 p-4 text-sm text-muted-foreground"
                >
                  <div className="text-xs font-black tracking-[0.14em]">{label}</div>
                  <p className="mt-3">Partido aún no generado.</p>
                </div>
              ),
            )}
          </div>
        </DialogContent>
      </Dialog>

      <style>{`
        .ucl-bracket-content {
          --ucl-bracket-line: color-mix(in oklab, var(--comp-accent, var(--primary)) 62%, transparent);
          min-width: 1420px;
        }
        .ucl-bracket-headings,
        .ucl-bracket-board {
          display: grid;
          grid-template-columns: 138px 148px 148px 148px 176px 148px 148px 148px 138px;
          column-gap: 10px;
        }
        .ucl-bracket-headings {
          margin-bottom: 16px;
        }
        .ucl-bracket-board {
          grid-template-rows: repeat(16, 30px);
          align-items: stretch;
        }
        .ucl-bracket-cell {
          position: relative;
          z-index: 1;
          display: flex;
          min-width: 0;
          align-items: center;
        }
        .ucl-bracket-advance-right::after,
        .ucl-bracket-advance-left::before {
          position: absolute;
          z-index: 0;
          top: 50%;
          width: 14px;
          height: 2px;
          background: var(--ucl-bracket-line);
          content: "";
          transform: translateY(-50%);
        }
        .ucl-bracket-advance-right::after { right: -14px; }
        .ucl-bracket-advance-left::before { left: -14px; }
        .ucl-bracket-merge-left::before,
        .ucl-bracket-merge-right::after {
          position: absolute;
          z-index: 0;
          top: 25%;
          width: 14px;
          height: 50%;
          border-top: 2px solid var(--ucl-bracket-line);
          border-bottom: 2px solid var(--ucl-bracket-line);
          content: "";
          pointer-events: none;
        }
        .ucl-bracket-merge-left::before {
          left: -14px;
          border-left: 2px solid var(--ucl-bracket-line);
          border-radius: 8px 0 0 8px;
        }
        .ucl-bracket-merge-right::after {
          right: -14px;
          border-right: 2px solid var(--ucl-bracket-line);
          border-radius: 0 8px 8px 0;
        }
        .ucl-bracket-final { z-index: 2; }
        .ucl-bracket-card {
          position: relative;
          z-index: 2;
          display: flex;
          width: 100%;
          min-width: 0;
          min-height: 62px;
          align-items: stretch;
          gap: 4px;
          overflow: hidden;
          border: 1px solid color-mix(in oklab, var(--border) 78%, transparent);
          border-radius: 12px;
          background: color-mix(in oklab, var(--background) 92%, transparent);
          padding: 5px 6px;
          text-align: left;
          box-shadow: 0 5px 16px rgb(0 0 0 / 0.08);
          transition: border-color 160ms ease, background 160ms ease, transform 160ms ease;
        }
        .ucl-bracket-card:not(:disabled):hover {
          border-color: var(--ucl-bracket-line);
          background: color-mix(in oklab, var(--card) 96%, transparent);
          transform: translateY(-1px);
        }
        .ucl-bracket-card:disabled { cursor: not-allowed; opacity: 0.72; }
        .ucl-bracket-team {
          display: flex;
          min-width: 0;
          height: 24px;
          align-items: center;
          gap: 5px;
          border-radius: 6px;
          padding: 1px 2px;
          color: var(--foreground);
        }
        .ucl-bracket-team.is-winner {
          background: color-mix(in oklab, var(--comp-accent, var(--primary)) 12%, transparent);
          color: var(--foreground);
        }
        .ucl-bracket-logo {
          display: flex;
          width: 18px;
          height: 18px;
          flex: 0 0 18px;
          align-items: center;
          justify-content: center;
          overflow: hidden;
        }
        .ucl-bracket-logo img { width: 18px; height: 18px; object-fit: contain; }
        .ucl-bracket-score {
          min-width: 13px;
          margin-left: auto;
          text-align: right;
          font-variant-numeric: tabular-nums;
          font-size: 11px;
          font-weight: 900;
        }
        @media (prefers-reduced-motion: reduce) {
          .ucl-bracket-card { transition: none; }
        }
      `}</style>
    </section>
  );
}

// One card represents a full two-legged tie. Pressing it opens an explicit
// leg selector rather than guessing which fixture the user wanted to inspect.
function ImmutableMatchCard({
  matchup,
  fixtures,
  safeTeamName,
  getTeamLogoPath,
  onOpenMatchup,
}: {
  matchup: BracketMatchup;
  fixtures: Fixture[];
  safeTeamName: (id: string) => string;
  getTeamLogoPath: (id: string) => string;
  onOpenMatchup?: (matchup: BracketMatchup) => void;
}) {
  if (!matchup || typeof matchup !== "object") return null;

  const home = typeof matchup.homeTeam === "string" ? matchup.homeTeam : null;
  const away = typeof matchup.awayTeam === "string" ? matchup.awayTeam : null;
  const result = getRealMatchResult(matchup, fixtures);
  const isFinal = matchup.round === "final";
  const tieFixtures = getFixturesForBracketMatchup(matchup, fixtures);
  // Open the tie selector as soon as both clubs are known, even when its
  // fixtures are still pending. Only individual played legs can open details.
  const canOpen = Boolean(onOpenMatchup && (isFinal ? tieFixtures.single?.result : home && away));
  const isTieCompleted = isFinal || Boolean(result?.lastLeg?.round?.includes("Leg2"));
  // El equipo local en la vuelta siempre aparece arriba. En la final, de partido
  // único, se mantiene el orden local/visitante normal.
  const displayOrder = isFinal
    ? { top: home, bottom: away }
    : orderTieBySecondLegHome(home, away, tieFixtures.leg2, false);
  const topTeam = displayOrder.top;
  const bottomTeam = displayOrder.bottom;
  const topIsWinner = isTieCompleted && result?.winner === topTeam;
  const bottomIsWinner = isTieCompleted && result?.winner === bottomTeam;
  const scoreForTeam = (teamId: string | null) => {
    if (!result || !teamId) return null;
    return teamId === home ? result.homeGoals : teamId === away ? result.awayGoals : null;
  };

  const renderTeam = (teamId: string | null, isWinner: boolean) => {
    const logoPath = teamId ? getTeamLogoPath(teamId) : "";
    const score = scoreForTeam(teamId);

    return (
      <div className={`ucl-bracket-team ${isWinner ? "is-winner" : ""}`}>
        <span className="ucl-bracket-logo">
          {logoPath ? (
            <img
              src={logoPath}
              alt=""
              onError={(event) => {
                event.currentTarget.style.display = "none";
              }}
            />
          ) : teamId && !teamId.startsWith("winner-") ? (
            <TeamBadge teamId={teamId} size={18} />
          ) : (
            <span className="flex h-5 w-5 items-center justify-center rounded-full border border-border/70 bg-muted/50 text-[9px] font-bold text-muted-foreground">
              ?
            </span>
          )}
        </span>
        <span
          className={`min-w-0 flex-1 truncate text-[11px] ${isWinner ? "font-extrabold" : "font-semibold"}`}
        >
          {teamId ? safeTeamName(teamId) : "Por definir"}
        </span>
        <span
          className={`ucl-bracket-score ${isWinner ? "text-[var(--comp-accent)]" : "text-muted-foreground"}`}
        >
          {score === null ? "·" : score}
        </span>
      </div>
    );
  };

  const status = result ? (isFinal ? "FINAL" : isTieCompleted ? "GLOBAL" : "IDA") : "PENDIENTE";

  return (
    <button
      type="button"
      disabled={!canOpen}
      aria-disabled={!canOpen}
      onClick={() => onOpenMatchup?.(matchup)}
      aria-label={`${safeTeamName(topTeam ?? "")} contra ${safeTeamName(bottomTeam ?? "")}${result ? `, ${status.toLowerCase()} ${scoreForTeam(topTeam) ?? 0} a ${scoreForTeam(bottomTeam) ?? 0}` : ", pendiente"}. ${canOpen ? `Abrir ${isFinal ? "partido" : "ida o vuelta"}` : "No disponible hasta jugarse"}`}
      className="ucl-bracket-card"
    >
      <div className="min-w-0 flex-1">
        {renderTeam(topTeam, topIsWinner)}
        <div className="mx-1 h-px bg-border/50" />
        {renderTeam(bottomTeam, bottomIsWinner)}
      </div>
    </button>
  );
}
