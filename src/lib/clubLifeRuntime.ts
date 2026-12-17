/**
 * Pegamento entre el núcleo puro (`clubLife.ts`) y la partida real:
 * evalúa partidos del usuario, aplica entrenamiento semanal, genera
 * prensa y deja avisos en el buzón. Nunca despide ni ofrece cambiar
 * de club: la carrera es siempre en el club elegido al crearla.
 *
 * Se llama desde `applyDailyMailboxMessages` (avance diario), así que
 * funciona igual jugando día a día que saltando el calendario.
 */
import { getAllTeams, overall, teamById } from "@/data/teams";
import { usePlayersStore } from "@/store/playersStore";
import type { SeasonInboxNotification } from "@/lib/seasonInbox";
import {
  evaluateMatch,
  expireClubLifeItems,
  markTrainingApplied,
  maybeGeneratePressQuestion,
  normalizeClubLife,
  rolloverClubLifeSeason,
  trainingEffectForWeek,
  trainingOvrBoostForPlayer,
  type ClubLifeEvent,
  type ClubLifeState,
} from "@/lib/clubLife";

/** Forma mínima del save que necesita este módulo (sin importar store). */
export interface ClubLifeSaveLike {
  myTeamId: string;
  myLeague: string;
  season: string;
  currentDate?: string;
  teamLeagueOverrides?: Record<string, string>;
  fixtures?: Record<string, FixtureLike[]>;
  cupFixtures?: Record<string, FixtureLike[]>;
  uclFixtures?: FixtureLike[];
  uelFixtures?: FixtureLike[];
  ueclFixtures?: FixtureLike[];
  libertadoresFixtures?: FixtureLike[];
  sudamericanaFixtures?: FixtureLike[];
  afcFixtures?: FixtureLike[];
  seasonNotifications?: SeasonInboxNotification[];
  standings?: Record<string, Array<{ teamId: string; played?: number }> | undefined>;
  clubLife?: ClubLifeState;
  [key: string]: unknown;
}

interface FixtureLike {
  id: string;
  date?: string;
  homeId: string;
  awayId: string;
  result?: { homeGoals: number; awayGoals: number } | null;
}

const SOURCES: Array<{
  key: string;
  label: string;
  weight: number;
  fixtures: (save: ClubLifeSaveLike) => FixtureLike[];
}> = [
  { key: "liga", label: "liga", weight: 1, fixtures: (s) => s.fixtures?.[s.myLeague] ?? [] },
  { key: "copa", label: "copa", weight: 0.8, fixtures: (s) => s.cupFixtures?.[s.myLeague] ?? [] },
  { key: "ucl", label: "Champions League", weight: 1.2, fixtures: (s) => s.uclFixtures ?? [] },
  { key: "uel", label: "Europa League", weight: 1.1, fixtures: (s) => s.uelFixtures ?? [] },
  { key: "uecl", label: "Conference League", weight: 1, fixtures: (s) => s.ueclFixtures ?? [] },
  {
    key: "libertadores",
    label: "Copa Libertadores",
    weight: 1.2,
    fixtures: (s) => s.libertadoresFixtures ?? [],
  },
  {
    key: "sudamericana",
    label: "Copa Sudamericana",
    weight: 1.1,
    fixtures: (s) => s.sudamericanaFixtures ?? [],
  },
  {
    key: "afc",
    label: "AFC Champions League Elite",
    weight: 1.2,
    fixtures: (s) => s.afcFixtures ?? [],
  },
];

function teamRating(teamId: string, save: ClubLifeSaveLike): number {
  try {
    const team = teamById(teamId, {
      teamLeagueOverrides: save.teamLeagueOverrides as never,
    });
    return team ? overall(team) : 75;
  } catch {
    return 75;
  }
}

function teamName(teamId: string, save: ClubLifeSaveLike): string {
  try {
    return (
      teamById(teamId, { teamLeagueOverrides: save.teamLeagueOverrides as never })?.name ??
      "el rival"
    );
  } catch {
    return "el rival";
  }
}

/**
 * Cumplimiento deportivo de objetivos: posición actual frente a la
 * esperada por nivel de plantilla. Termómetro informativo para la
 * confianza; no puede provocar despido ni cambio de club.
 */
function objectiveScore(save: ClubLifeSaveLike): number | null {
  try {
    const table = save.standings?.[save.myLeague] ?? [];
    const actualIndex = table.findIndex((row) => row.teamId === save.myTeamId);
    if (actualIndex < 0 || (table[actualIndex]?.played ?? 0) < 3) return null;
    const leagueTeams = getAllTeams({
      teamLeagueOverrides: save.teamLeagueOverrides as never,
    }).filter((team) => String(team.league) === save.myLeague);
    const expectedIndex = [...leagueTeams]
      .sort((a, b) => overall(b) - overall(a) || a.id.localeCompare(b.id))
      .findIndex((team) => team.id === save.myTeamId);
    if (expectedIndex < 0) return null;
    return Math.max(15, Math.min(90, Math.round(55 + (expectedIndex - actualIndex) * 4)));
  } catch {
    return null;
  }
}

function appendEvents(save: ClubLifeSaveLike, events: ClubLifeEvent[]): SeasonInboxNotification[] {
  const existing = save.seasonNotifications ?? [];
  if (events.length === 0) return existing;
  const known = new Set(existing.map((item) => item.id));
  const additions: SeasonInboxNotification[] = [];
  for (const event of events) {
    const id = `${save.season}:club_life:${event.kind}:${event.date}:${save.myTeamId}:${additions.length}`;
    // El id determinista por fecha/tipo evita duplicados si el día se
    // reprocesa.
    if (known.has(id)) continue;
    additions.push({
      id,
      type: "club_life",
      season: save.season,
      date: event.date,
      teamId: save.myTeamId,
      message: event.message,
      read: false,
    });
    known.add(id);
  }
  return [...existing, ...additions].slice(-250);
}

/** Aplica energía/moral/progresión del entrenamiento a la plantilla. */
function applyTrainingToSquad(
  save: ClubLifeSaveLike,
  effect: NonNullable<ReturnType<typeof trainingEffectForWeek>>,
): void {
  const store = usePlayersStore.getState();
  const squad = store.getSimSquad(save.myTeamId);
  if (squad.length === 0) return;
  const stats = { ...(store.stats ?? {}) };
  let changed = false;
  for (const player of squad) {
    const current = stats[player.id];
    if (!current) continue;
    const seasonBoostSoFar =
      current.trainingOvrBoostSeason === save.season ? Number(current.trainingOvrBoost) || 0 : 0;
    const dynamic = current.dynamicStats;
    const boost = dynamic
      ? trainingOvrBoostForPlayer({
          effect,
          age: player.age,
          currentOvr: dynamic.currentOVR,
          potentialOvr: dynamic.potentialOVR,
          seasonBoostSoFar,
        })
      : 0;
    const injured = Boolean(
      current.injuredUntilDate && current.injuredUntilDate > (save.currentDate ?? ""),
    );
    stats[player.id] = {
      ...current,
      // Los lesionados no cargan físico: recuperan como en descanso.
      energy: Math.max(
        0,
        Math.min(
          100,
          (Number(current.energy) || 0) +
            (injured ? Math.max(0, effect.energyDelta) : effect.energyDelta),
        ),
      ),
      morale: Math.max(0, Math.min(100, (Number(current.morale) || 70) + effect.moraleDelta)),
      trainingOvrBoost: Math.max(0, seasonBoostSoFar + boost),
      trainingOvrBoostSeason: save.season,
      dynamicStats:
        dynamic && boost !== 0 ? { ...dynamic, currentOVR: dynamic.currentOVR + boost } : dynamic,
    };
    changed = true;
  }
  if (changed) usePlayersStore.setState({ stats });
}

/**
 * Avance diario de la vida del club. Devuelve el save con `clubLife`
 * (y avisos del buzón) actualizados; nunca lanza.
 */
export function applyClubLifeDaily<T extends ClubLifeSaveLike>(save: T, date: string): T {
  try {
    if (!save?.myTeamId || !date) return save;
    let state = normalizeClubLife(save.clubLife, {
      teamId: save.myTeamId,
      season: save.season,
      date,
    });
    const events: ClubLifeEvent[] = [];

    const rolled = rolloverClubLifeSeason(state, save.season, date);
    state = rolled.state;
    events.push(...rolled.events);

    state = expireClubLifeItems(state, date);

    // --- Partidos nuevos por evaluar (en orden cronológico) ---
    let lastMatchDate: string | null = null;
    {
      const pending: Array<{
        key: string;
        fixture: FixtureLike;
        label: string;
        weight: number;
      }> = [];
      const evaluatedKeys = new Set(state.evaluatedFixtureKeys);
      for (const source of SOURCES) {
        for (const fixture of source.fixtures(save)) {
          if (!fixture.result || !fixture.date || fixture.date > date) continue;
          // Solo cuentan partidos desde el inicio de esta carrera: un
          // save antiguo no evalúa el pasado retroactivamente.
          if (state.joinedAt && fixture.date < state.joinedAt) continue;
          if (fixture.homeId !== save.myTeamId && fixture.awayId !== save.myTeamId) continue;
          const key = `${save.season}:${source.key}:${fixture.id}`;
          if (evaluatedKeys.has(key)) continue;
          pending.push({ key, fixture, label: source.label, weight: source.weight });
        }
      }
      pending.sort((a, b) => String(a.fixture.date).localeCompare(String(b.fixture.date)));
      if (pending.length > 0) {
        const score = objectiveScore(save);
        const myRating = teamRating(save.myTeamId, save);
        for (const item of pending) {
          const isHome = item.fixture.homeId === save.myTeamId;
          const opponentId = isHome ? item.fixture.awayId : item.fixture.homeId;
          const evaluated = evaluateMatch(state, {
            key: item.key,
            date: item.fixture.date as string,
            opponentName: teamName(opponentId, save),
            goalsFor: isHome ? item.fixture.result!.homeGoals : item.fixture.result!.awayGoals,
            goalsAgainst: isHome ? item.fixture.result!.awayGoals : item.fixture.result!.homeGoals,
            myRating,
            opponentRating: teamRating(opponentId, save),
            competitionWeight: item.weight,
            competitionLabel: item.label,
            objectiveScore: score,
          });
          state = evaluated.state;
          events.push(...evaluated.events);
          if (evaluated.evaluated) lastMatchDate = item.fixture.date as string;
        }
      }
    }

    // --- Entrenamiento de la semana ---
    const effect = trainingEffectForWeek(state, date);
    if (effect) {
      applyTrainingToSquad({ ...save, currentDate: date }, effect);
      state = markTrainingApplied(state, effect, date);
    }

    // --- Prensa tras el último partido reciente ---
    state = maybeGeneratePressQuestion(state, { date, lastMatchDate });

    return {
      ...save,
      clubLife: state,
      seasonNotifications: appendEvents(save, events),
    };
  } catch (error) {
    console.warn("[clubLife] avance diario omitido:", error);
    return save;
  }
}
