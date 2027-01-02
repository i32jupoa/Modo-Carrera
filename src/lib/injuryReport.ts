/** Historial de lesiones de un equipo, sacado de sus partidos de la temporada. */
import type { TeamMatch } from "@/lib/teamSeasonStats";

const DAY = 86_400_000;
const time = (iso: string) => Date.parse(`${iso.slice(0, 10)}T12:00:00Z`);

export function daysBetween(from: string, to: string): number {
  const days = Math.round((time(to) - time(from)) / DAY);
  return Number.isFinite(days) ? days : 0;
}

export function addDays(iso: string, days: number): string {
  const date = new Date(time(iso) + days * DAY);
  return Number.isNaN(date.getTime()) ? "" : date.toISOString().slice(0, 10);
}

export type SeasonInjury = {
  playerId: string;
  playerName: string;
  /** Día del partido en que se lesionó y día del alta. */
  date: string;
  returnDate: string;
  days: number;
  /** Días de baja ya cumplidos. */
  daysOut: number;
  area: string;
  diagnosis: string;
  minute: number | null;
  relapse: boolean;
  match: TeamMatch;
};

/** Lesiones de los jugadores del equipo, de la más reciente a la más antigua. */
export function seasonInjuries(matches: TeamMatch[], today: string): SeasonInjury[] {
  return matches
    .flatMap((match) => {
      const date = match.fixture.date?.slice(0, 10) ?? "";
      const side = match.home ? "home" : "away";
      const list = (match.fixture.result?.injuries ?? []) as Record<string, unknown>[];
      if (!date || !Array.isArray(list)) return [];
      return list
        .filter((injury) => injury.team === side && injury.playerId)
        .map((injury): SeasonInjury => {
          const days = Number(injury.durationDays ?? Number(injury.weeks ?? 1) * 7) || 7;
          const [reason, place] = String(injury.reason ?? "").split(" · ");
          const diagnosis = String(injury.diagnosis ?? (reason || injury.injuryType || "Lesión"));
          return {
            playerId: String(injury.playerId),
            playerName: String(injury.playerName ?? "Jugador"),
            date,
            returnDate: addDays(date, days),
            days,
            daysOut: Math.max(0, Math.min(days, daysBetween(date, today))),
            area: String(injury.bodyPart ?? place ?? ""),
            diagnosis,
            minute: Number.isFinite(Number(injury.minute)) ? Number(injury.minute) : null,
            relapse: /reca[ií]da/i.test(`${diagnosis} ${reason}`),
            match,
          };
        });
    })
    .reverse();
}

/** Cuántas veces aparece cada zona del cuerpo, de más a menos. */
export function countAreas(areas: (string | undefined)[]) {
  const counts = new Map<string, number>();
  for (const area of areas) if (area) counts.set(area, (counts.get(area) ?? 0) + 1);
  return [...counts]
    .map(([area, count]) => ({ area, count }))
    .sort((a, b) => b.count - a.count || a.area.localeCompare(b.area));
}
