import playersData from "@/data/playersData";
import { baseClubIdForPlayer } from "@/data/catalog";
import type { Player } from "@/data/players";
import { buildPositions, type PosCode } from "@/lib/positions";

/**
 * Plantillas reales del catálogo para tests (fase M).
 *
 * Sustituye a la antigua `generateAllSquads()` de `@/data/players`, borrada
 * por muerta y peligrosa: recorría el catálogo completo calculando valores
 * de mercado de ~25k jugadores (>120 s) y volcaba a `free_agent` todo club
 * no registrado; en producción nadie la llamaba, solo dos tests la usaban
 * como fuente de plantillas. Aquí se construye lo mínimo que esos tests
 * necesitan (id, nombre, posiciones, media, potencial, edad) agrupando por
 * el club base precalculado del índice ligero, sin valores de mercado.
 * El setup de vitest ya precarga el catálogo completo.
 */

let cached: Record<string, Player[]> | null = null;

const POSITION_ORDER: Record<PosCode, number> = {
  GK: 0,
  DFC: 1,
  LD: 2,
  LI: 3,
  MCD: 4,
  MC: 5,
  MCO: 6,
  MD: 7,
  MI: 8,
  ED: 9,
  EI: 10,
  DC: 11,
};

export function allSquadPlayers(): Record<string, Player[]> {
  if (cached) return cached;
  const map: Record<string, Player[]> = {};
  for (const raw of Array.isArray(playersData) ? playersData : []) {
    const p = raw as Record<string, unknown>;
    if (p.ID == null) continue;
    const teamId = baseClubIdForPlayer(p.ID as string | number) ?? "free_agent";
    const rating = Number(p.OVR ?? p.rating ?? 70);
    const player: Player = {
      id: String(p.ID),
      name: String(p.Name ?? p.name ?? "Jugador"),
      positions: buildPositions(
        (p.Position ?? p.position ?? "MC") as string,
        p["Alternative positions"] as string | undefined,
      ),
      rating,
      potential: Math.max(rating, Math.round(Number(p.potential ?? rating))),
      age: Number(p.Age ?? p.age ?? 24),
      teamId,
      marketValue: 0,
      isReal: true,
      goals: 0,
      assists: 0,
      appearances: 0,
      injuredUntil: 0,
      morale: 70,
      formHistory: [],
      cardImage: String(p.card ?? p.cardImage ?? p.PhotoUrl ?? ""),
      penalties: Number(p.Penalties ?? p.penalties ?? 0),
      passing: Number(p.PAS ?? p.Passing ?? p["Short Passing"] ?? 0),
      longPassing: Number(p["Long Passing"] ?? p.longPassing ?? 0),
      freeKickAccuracy: Number(p["Free Kick Accuracy"] ?? p.freeKickAccuracy ?? 0),
    };
    (map[teamId] ??= []).push(player);
  }
  for (const squad of Object.values(map)) {
    squad.sort(
      (a, b) =>
        (POSITION_ORDER[a.positions[0]] ?? 99) - (POSITION_ORDER[b.positions[0]] ?? 99) ||
        b.rating - a.rating,
    );
  }
  cached = map;
  return map;
}

export function squadPlayers(teamId: string): Player[] {
  return allSquadPlayers()[teamId] ?? [];
}
