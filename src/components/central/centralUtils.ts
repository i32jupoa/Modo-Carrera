import type { SaveGame } from "@/lib/store";
import type { Fixture } from "@/lib/season";
import { LEAGUES, type LeagueId } from "@/data/teams";
import { getSeasonStartYear } from "@/lib/season/calendarFactory";
import { getCupFixtureDateIso, getEuropeanFixtureDateIso } from "@/lib/fixtureDates";

/** Competición de un partido, con la misma clave que usan los colores --comp-*. */
export type CentralComp = "league" | "cup" | "ucl" | "uel" | "uecl";

export function compOf(fixture: Fixture): CentralComp {
  if (fixture.competition === "cup") return "cup";
  if (fixture.competition === "ucl") {
    if (fixture.europeanCompetition === "uel") return "uel";
    if (fixture.europeanCompetition === "uecl") return "uecl";
    return "ucl";
  }
  return "league";
}

export const COMP_NAME: Record<CentralComp, string> = {
  league: "Liga",
  cup: "Copa",
  ucl: "Champions League",
  uel: "Europa League",
  uecl: "Conference League",
};

const ROUND_NAMES: Record<string, string> = {
  R32: "Treintaidosavos",
  R16: "Dieciseisavos",
  Octavos: "Octavos de final",
  QF: "Cuartos de final",
  SF: "Semifinales",
  Final: "Final",
  Preliminar: "Preliminar",
};

/** "Jornada 4", "Cuartos de final", "Fase de liga"… */
export function roundLabel(fixture: Fixture): string {
  const comp = compOf(fixture);
  if (comp === "league") return `Jornada ${fixture.matchday}`;
  if (comp === "cup") return ROUND_NAMES[fixture.round ?? ""] ?? fixture.round ?? "Eliminatoria";
  return ROUND_NAMES[fixture.round ?? ""] ?? fixture.round ?? "Fase de liga";
}

/** Nombre de la competición tal y como se enseña en el cartel. */
export function competitionTitle(fixture: Fixture, save: SaveGame): string {
  if (fixture.faseLName) return fixture.faseLName;
  const league = String(fixture.league ?? "");
  if (league === "libertadores") return "Copa Libertadores";
  if (league === "sudamericana") return "Copa Sudamericana";
  if (league === "afc") return "AFC Champions League Elite";
  const comp = compOf(fixture);
  if (comp === "league") return LEAGUES[save.myLeague]?.name ?? "Liga";
  if (comp === "cup") return "Copa nacional";
  return COMP_NAME[comp];
}

/** Fecha ISO (AAAA-MM-DD) de un partido, sea de liga, copa o Europa. */
export function fixtureDateIso(save: SaveGame, fixture: Fixture, fallback: string): string {
  // Continental y fase L llevan fecha propia en el fixture.
  if (
    fixture.faseLCompetition ||
    ["libertadores", "sudamericana", "afc"].includes(String(fixture.league ?? ""))
  ) {
    return (fixture.date ?? "").slice(0, 10) || fallback;
  }
  const seasonStartYear = getSeasonStartYear(save.season);
  const comp = compOf(fixture);
  if (comp === "league") return (fixture.date ?? "").slice(0, 10) || fallback;
  if (comp === "cup") return getCupFixtureDateIso(fixture, seasonStartYear) || fallback;
  return (
    getEuropeanFixtureDateIso(fixture, comp, seasonStartYear) ||
    (fixture.date ?? "").slice(0, 10) ||
    fallback
  );
}

export function daysBetween(fromIso: string, toIso: string): number {
  const from = Date.parse(`${fromIso}T00:00:00Z`);
  const to = Date.parse(`${toIso}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to)) return 0;
  return Math.round((to - from) / 86_400_000);
}

const dateFmt = (opts: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("es-ES", { timeZone: "UTC", ...opts });
const LONG = dateFmt({ weekday: "long", day: "numeric", month: "long", year: "numeric" });
const SHORT = dateFmt({ weekday: "short", day: "numeric", month: "short" });
const DAY_MONTH = dateFmt({ day: "numeric", month: "short" });

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "Sábado, 15 de agosto de 2026" */
export function formatLongDate(iso: string): string {
  const ms = Date.parse(`${iso}T12:00:00Z`);
  return Number.isFinite(ms) ? capitalize(LONG.format(ms)) : iso;
}

/** "sáb, 15 ago" */
export function formatShortDate(iso: string): string {
  const ms = Date.parse(`${iso}T12:00:00Z`);
  return Number.isFinite(ms) ? SHORT.format(ms).replace(/\./g, "") : iso;
}

/** "15 ago" */
export function formatDayMonth(iso: string): string {
  const ms = Date.parse(`${iso}T12:00:00Z`);
  return Number.isFinite(ms) ? DAY_MONTH.format(ms).replace(/\./g, "") : iso;
}

export type Outcome = "V" | "E" | "D";

export function outcomeFor(fixture: Fixture, teamId: string): Outcome | null {
  const r = fixture.result;
  if (!r || typeof r.homeGoals !== "number" || typeof r.awayGoals !== "number") return null;
  const mine = fixture.homeId === teamId ? r.homeGoals : r.awayGoals;
  const theirs = fixture.homeId === teamId ? r.awayGoals : r.homeGoals;
  return mine > theirs ? "V" : mine < theirs ? "D" : "E";
}

export const OUTCOME_LABEL: Record<Outcome, string> = { V: "Victoria", E: "Empate", D: "Derrota" };

/** 182500000 → "182,5 M€" */
export function formatMoney(value: number): string {
  const v = Math.max(0, Number(value) || 0);
  if (v >= 1_000_000) {
    const millions = v / 1_000_000;
    return `${millions.toLocaleString("es-ES", { maximumFractionDigits: millions >= 100 ? 0 : 1 })} M€`;
  }
  if (v >= 1_000) return `${Math.round(v / 1_000).toLocaleString("es-ES")} mil €`;
  return `${Math.round(v).toLocaleString("es-ES")} €`;
}

export function leagueNameOf(leagueId: string): string {
  return LEAGUES[leagueId as LeagueId]?.name ?? leagueId;
}
