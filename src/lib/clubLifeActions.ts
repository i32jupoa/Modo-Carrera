/**
 * Acciones del jugador sobre la vida del club: responder a la prensa y
 * elegir el enfoque de entrenamiento semanal.
 *
 * No hay ofertas de otros clubes ni cambio de equipo dentro de una
 * partida: para dirigir otro club hay que empezar una carrera nueva.
 */
import { saveSaveWithRetry, type SaveGame } from "@/lib/store";
import { usePlayersStore } from "@/store/playersStore";
import {
  answerPressQuestion,
  normalizeClubLife,
  setTrainingFocus,
  type ClubLifeState,
  type PressTone,
  type TrainingFocus,
} from "@/lib/clubLife";

function currentDateOf(save: SaveGame): string {
  return save.currentDate ?? usePlayersStore.getState().currentDate ?? "2026-07-01";
}

function stateOf(save: SaveGame): ClubLifeState {
  return normalizeClubLife(save.clubLife, {
    teamId: save.myTeamId,
    season: save.season,
    date: currentDateOf(save),
  });
}

function persist(save: SaveGame, clubLife: ClubLifeState): SaveGame {
  const next = { ...save, clubLife };
  try {
    saveSaveWithRetry(next);
  } catch (error) {
    console.warn("[clubLife] no se pudo persistir la acción:", error);
  }
  return next;
}

/** Responde a la pregunta de prensa pendiente y aplica la moral. */
export function answerPress(save: SaveGame, tone: PressTone): SaveGame {
  const date = currentDateOf(save);
  const { state, result } = answerPressQuestion(stateOf(save), tone, date);
  if (!result) return save;
  if (result.moraleDelta !== 0) {
    const store = usePlayersStore.getState();
    const squad = store.getSimSquad(save.myTeamId);
    const stats = { ...(store.stats ?? {}) };
    let changed = false;
    for (const player of squad) {
      const current = stats[player.id];
      if (!current) continue;
      stats[player.id] = {
        ...current,
        morale: Math.max(0, Math.min(100, (Number(current.morale) || 70) + result.moraleDelta)),
      };
      changed = true;
    }
    if (changed) usePlayersStore.setState({ stats });
  }
  return persist(save, state);
}

/** Elige el enfoque de entrenamiento; se aplica la próxima semana. */
export function chooseTrainingFocus(save: SaveGame, focus: TrainingFocus): SaveGame {
  return persist(save, setTrainingFocus(stateOf(save), focus));
}
