/**
 * Vista de las competiciones continentales (Libertadores / Sudamericana /
 * AFC Champions League Elite): agrupación de fixtures para la pantalla
 * `SouthAmericanPage` sin lista infinita.
 *
 * Solo lógica pura sobre los fixtures ya guardados en el save:
 * - fase de grupos por jornada (J1..J6) y por grupo (A..H / A..F),
 * - eliminatorias emparejadas en llaves (ida/vuelta o partido único)
 *   con global y clasificado,
 * - forma reciente de un equipo dentro de la competición,
 * - goleadores/asistentes desde los eventos guardados (sin inventar:
 *   los eventos sin goleador identificado no cuentan).
 *
 * Los rounds continentales tienen la forma "Grupo A · J1",
 * "Octavos · Ida", "Octavos · Vuelta", "Cuartos", "Semifinales", "Final"
 * y los ids "libertadores-g1-md1-1", "afc-r16-3-l2", "sudamericana-final".
 */
import type { Fixture } from "@/lib/season";

export type ContinentalKey = "libertadores" | "sudamericana" | "afc";

export const CONTINENTAL_NAMES: Record<ContinentalKey, string> = {
  libertadores: "Copa Libertadores",
  sudamericana: "Copa Sudamericana",
  afc: "AFC Champions League Elite",
};

/** Acento propio de cada competición (mismos tokens que styles.css). */
export const CONTINENTAL_ACCENTS: Record<ContinentalKey, string> = {
  libertadores: "oklch(0.82 0.16 85)", // dorado
  sudamericana: "oklch(0.78 0.14 195)", // turquesa
  afc: "oklch(0.66 0.22 25)", // rojo AFC
};

export const CONTINENTAL_FORMAT: Record<ContinentalKey, string> = {
  libertadores: "32 clubes · 8 grupos · eliminatorias a doble partido y final única",
  sudamericana: "32 clubes · 8 grupos · eliminatorias a doble partido y final única",
  afc: "24 clubes · 6 grupos · octavos a doble partido, cuartos/semis/final a partido único",
};

export function continentalPhaseLabel(phase: string | undefined): string {
  switch (phase) {
    case "groups":
      return "Fase de grupos";
    case "r16":
      return "Octavos de final";
    case "qf":
      return "Cuartos de final";
    case "sf":
      return "Semifinales";
    case "final":
      return "Final";
    case "done":
      return "Temporada finalizada";
    default:
      return "Fase de grupos";
  }
}

/** "Grupo A · J3" -> { group: "A", matchday: 3 }; null si no es de grupos. */
export function parseGroupRound(
  round: string | undefined,
): { group: string; matchday: number } | null {
  const m = /^Grupo ([A-Z]) · J(\d+)$/.exec(round ?? "");
  if (!m) return null;
  return { group: m[1], matchday: Number(m[2]) };
}

export function isGroupFixture(f: Fixture): boolean {
  return parseGroupRound(f.round) !== null;
}

export type MatchdayBucket = {
  matchday: number;
  date: string | null;
  fixtures: Fixture[];
  played: number;
};

/** Fixtures de grupos agrupados por jornada, ordenados J1..J6. */
export function groupMatchdays(fixtures: Fixture[]): MatchdayBucket[] {
  const byMd = new Map<number, Fixture[]>();
  for (const f of fixtures) {
    const parsed = parseGroupRound(f.round);
    if (!parsed) continue;
    const list = byMd.get(parsed.matchday) ?? [];
    list.push(f);
    byMd.set(parsed.matchday, list);
  }
  return [...byMd.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([matchday, list]) => {
      const sorted = [...list].sort(
        (a, b) => (a.round ?? "").localeCompare(b.round ?? "") || a.id.localeCompare(b.id),
      );
      return {
        matchday,
        date: sorted.find((f) => f.date)?.date ?? null,
        fixtures: sorted,
        played: sorted.filter((f) => f.result).length,
      };
    });
}

/**
 * Jornada a mostrar por defecto: la primera con partidos sin jugar;
 * si la fase de grupos ya terminó, la última.
 */
export function defaultMatchday(fixtures: Fixture[]): number {
  const buckets = groupMatchdays(fixtures);
  if (buckets.length === 0) return 1;
  const pending = buckets.find((b) => b.played < b.fixtures.length);
  return (pending ?? buckets[buckets.length - 1]).matchday;
}

/** Fixtures de un grupo concreto agrupados por jornada (para su tabla). */
export function fixturesOfGroup(fixtures: Fixture[], groupIndex: number): MatchdayBucket[] {
  const letter = String.fromCharCode(65 + groupIndex);
  return groupMatchdays(fixtures.filter((f) => parseGroupRound(f.round)?.group === letter));
}

export const KNOCKOUT_ROUNDS = [
  { key: "r16", label: "Octavos de final", short: "Octavos" },
  { key: "qf", label: "Cuartos de final", short: "Cuartos" },
  { key: "sf", label: "Semifinales", short: "Semifinales" },
  { key: "final", label: "Final", short: "Final" },
] as const;

export type KnockoutKey = (typeof KNOCKOUT_ROUNDS)[number]["key"];

export type KnockoutTie = {
  /** Id estable de la llave, p. ej. "libertadores-r16-3". */
  id: string;
  roundKey: KnockoutKey;
  /** Partido único (cuartos/semis/final AFC y finales) o ida+vuelta. */
  legs: Fixture[];
  /** Equipos de la llave en orden de la ida (o del partido único). */
  teamA: string;
  teamB: string;
  aggregateA: number;
  aggregateB: number;
  /** true cuando todos los partidos de la llave están jugados. */
  complete: boolean;
  winnerId: string | null;
  /** Penaltis que decidieron la llave, si los hubo. */
  penalties: { homeGoals: number; awayGoals: number } | null;
};

function knockoutKeyOf(f: Fixture): KnockoutKey | null {
  const round = f.round ?? "";
  if (round.startsWith("Octavos")) return "r16";
  if (round.startsWith("Cuartos")) return "qf";
  if (round.startsWith("Semifinales")) return "sf";
  if (round === "Final") return "final";
  return null;
}

function goalsFor(f: Fixture, teamId: string): number {
  if (!f.result) return 0;
  return f.homeId === teamId ? f.result.homeGoals : f.result.awayGoals;
}

/**
 * Llaves de eliminatorias por ronda. La ida y la vuelta se emparejan por
 * el sufijo del id (-l1/-l2); los partidos únicos van solos. El global y
 * el clasificado se calculan de los resultados guardados (penaltis de la
 * vuelta o del partido único incluidos).
 */
export function knockoutTies(fixtures: Fixture[]): Record<KnockoutKey, KnockoutTie[]> {
  const out: Record<KnockoutKey, KnockoutTie[]> = { r16: [], qf: [], sf: [], final: [] };
  const byTie = new Map<string, { roundKey: KnockoutKey; legs: Fixture[] }>();
  for (const f of fixtures) {
    const roundKey = knockoutKeyOf(f);
    if (!roundKey) continue;
    const tieId = f.id.replace(/-l[12]$/, "");
    const entry = byTie.get(tieId) ?? { roundKey, legs: [] };
    entry.legs.push(f);
    byTie.set(tieId, entry);
  }
  for (const [tieId, { roundKey, legs }] of byTie) {
    const sorted = [...legs].sort((a, b) => a.id.localeCompare(b.id));
    const first = sorted[0];
    const teamA = first.homeId;
    const teamB = first.awayId;
    const aggregateA = sorted.reduce((sum, f) => sum + goalsFor(f, teamA), 0);
    const aggregateB = sorted.reduce((sum, f) => sum + goalsFor(f, teamB), 0);
    const complete = sorted.every((f) => f.result);
    const last = sorted[sorted.length - 1];
    const penalties =
      (last.result as { penalties?: { homeGoals: number; awayGoals: number } } | undefined)
        ?.penalties ?? null;
    let winnerId: string | null = null;
    if (complete) {
      if (aggregateA !== aggregateB) {
        winnerId = aggregateA > aggregateB ? teamA : teamB;
      } else if (penalties) {
        winnerId = penalties.homeGoals > penalties.awayGoals ? last.homeId : last.awayId;
      }
    }
    out[roundKey].push({
      id: tieId,
      roundKey,
      legs: sorted,
      teamA,
      teamB,
      aggregateA,
      aggregateB,
      complete,
      winnerId,
      penalties,
    });
  }
  for (const key of Object.keys(out) as KnockoutKey[]) {
    out[key].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
  }
  return out;
}

export type FormResult = "W" | "D" | "L";

/** Últimos resultados del equipo en la competición, del más antiguo al más reciente. */
export function teamForm(fixtures: Fixture[], teamId: string, limit = 5): FormResult[] {
  return fixtures
    .filter((f) => f.result && (f.homeId === teamId || f.awayId === teamId))
    .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? "") || a.id.localeCompare(b.id))
    .slice(-limit)
    .map((f) => {
      const gf = goalsFor(f, teamId);
      const ga = f.homeId === teamId ? f.result!.awayGoals : f.result!.homeGoals;
      return gf > ga ? "W" : gf < ga ? "L" : "D";
    });
}

export type ScorerRow = {
  playerId: string;
  playerName: string;
  teamId: string;
  goals: number;
  assists: number;
};

/**
 * Goleadores y asistentes de la competición desde los eventos guardados.
 * Los goles en propia puerta no cuentan como gol del autor y los eventos
 * sin goleador identificado (saves muy antiguos) se ignoran.
 */
export function continentalScorers(fixtures: Fixture[], limit = 20): ScorerRow[] {
  const byPlayer = new Map<string, ScorerRow>();
  const row = (playerId: string, playerName: string, teamId: string) => {
    const existing = byPlayer.get(playerId);
    if (existing) return existing;
    const created: ScorerRow = { playerId, playerName, teamId, goals: 0, assists: 0 };
    byPlayer.set(playerId, created);
    return created;
  };
  for (const f of fixtures) {
    for (const event of f.result?.events ?? []) {
      const teamId = event.team === "home" ? f.homeId : f.awayId;
      if (event.type !== "own_goal" && event.scorerId) {
        row(event.scorerId, event.scorerName || event.scorerId, teamId).goals += 1;
      }
      const assistId = (event as { assistId?: string }).assistId;
      const assistName = (event as { assistName?: string }).assistName;
      if (assistId) {
        row(assistId, assistName || assistId, teamId).assists += 1;
      }
    }
  }
  return [...byPlayer.values()]
    .filter((r) => r.goals > 0 || r.assists > 0)
    .sort(
      (a, b) =>
        b.goals - a.goals || b.assists - a.assists || a.playerName.localeCompare(b.playerName),
    )
    .slice(0, limit);
}

/** Fecha ISO -> "mié, 17 sept 2026" (sin inventar si falta). */
export function formatContinentalDate(iso: string | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}/.test(iso)) return "Fecha por confirmar";
  const date = new Date(`${iso.slice(0, 10)}T12:00:00`);
  return new Intl.DateTimeFormat("es-ES", {
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  })
    .format(date)
    .replace(/\./g, "");
}

/** Goleadores de un partido jugado, por equipo, para la tarjeta resumen. */
export function matchScorers(f: Fixture): { home: string[]; away: string[] } {
  const home: string[] = [];
  const away: string[] = [];
  const events = [...(f.result?.events ?? [])]
    .filter((e) => e.scorerName)
    .sort((a, b) => (a.minute ?? 0) - (b.minute ?? 0));
  for (const e of events) {
    const label = `${e.scorerName} ${e.minute}'${e.type === "own_goal" ? " (p.p.)" : ""}`;
    // Un gol en propia puerta suma para el equipo contrario al del autor:
    // el evento ya viene con el equipo beneficiado en la simulación, así
    // que se respeta event.team tal cual está guardado.
    (e.team === "home" ? home : away).push(label);
  }
  return { home, away };
}
