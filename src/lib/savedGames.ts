import { teamById, getTeamLeagueId } from "@/data/teams";
import {
  DYNAMIC_BY_ID,
  getDynamicMarketPlayers,
  getAcademyPromotionEvents,
  hydrateAcademyPromotionEvents,
  hydrateDynamicMarketPlayers,
} from "@/lib/academy/academyRuntime";
import {
  getInternalContractNegotiationsSnapshot,
  hydrateInternalContractNegotiations,
} from "@/lib/transfers/InternalContractNegotiation";
import { SaveGame } from "./store";
import {
  baseClubOfPlayer,
  fcPlayerById,
  repairedRosterIds,
  setClubOverrides,
  usePlayersStore,
  rebuildMarketPlayerSignalsFromStore,
} from "@/store/playersStore";
import { RAW_CATALOG, isCatalogLoaded } from "@/data/catalog";
import {
  getSaveItem,
  getSaveItemAsync,
  setSaveItem,
  removeSaveItem,
  evictInactiveSaveSlots,
} from "./saveStorage";
import { isSaveWriteBlocked } from "./multiTabLock";
import { resetMarketIndex, setRetiredPlayersLedger } from "@/lib/transfers/PlayerIndex";
import { migrateUserWageBudget } from "@/lib/transfers/SalaryBudget";
import { compactPlayerStats, expandPlayerStats } from "./statsCompact";

const STORAGE_KEY = "fcsim:save:v2";
const STORAGE_KEY_MULTIPLE = "fcsim:saves:v2";
const CURRENT_SAVE_ID_KEY = "fcsim:save:current";
const PLAYERS_PERSIST_KEY = "fcsim:players:v1";
const SAVE_PERSIST_THROTTLE_MS = 1200;
let lastPersistAt = 0;
let pendingPersist: { id: string; save: SaveGame } | null = null;
let pendingPersistTimer: ReturnType<typeof setTimeout> | null = null;

export type SavedGameMeta = {
  id: string;
  teamId: string;
  teamName: string;
  teamColor: string;
  league: string;
  season: string;
  createdAt: string;
  lastPlayed: string;
};

export function getCurrentSaveId(): string | null {
  if (typeof window === "undefined") return null;
  return localStorage.getItem(CURRENT_SAVE_ID_KEY);
}

export function setCurrentSaveId(id: string | null) {
  if (typeof window === "undefined") return;
  // Multi-pestaña (fase M): cambiar la partida activa desde la pestaña en
  // solo-lectura desviaría el siguiente guardado de la pestaña propietaria.
  if (isSaveWriteBlocked()) return;
  if (id) localStorage.setItem(CURRENT_SAVE_ID_KEY, id);
  else localStorage.removeItem(CURRENT_SAVE_ID_KEY);
  // Fase I-A: solo la partida activa queda espejada en RAM; las demás
  // ranuras se recargan bajo demanda desde IndexedDB al abrirlas.
  evictInactiveSaveSlots(id);
}

function snapshotPlayersStore() {
  const s = usePlayersStore.getState();
  return {
    loaded: true,
    myTeamId: s.myTeamId,
    squad: s.squad,
    currentDate: s.currentDate,
    fixtures: s.fixtures,
    // Stats compactadas: sin contadores a cero (ver statsCompact.ts). Se
    // expanden en restorePlayersStoreState; el estado en memoria no cambia.
    stats: compactPlayerStats(s.stats as Record<string, Record<string, unknown>>),
    rosterIds: s.rosterIds,
    loanedPlayers: s.loanedPlayers,
    clubOverrides: s.clubOverrides,
    dynamicPlayers: Object.fromEntries(DYNAMIC_BY_ID.entries()),
    dynamicMarketPlayers: getDynamicMarketPlayers(),
    budget: s.budget,
    wageBudget: s.wageBudget,
    wageBill: s.wageBill,
    dismissedMatchIds: s.dismissedMatchIds,
    academyEvents: getAcademyPromotionEvents(),
    internalContractNegotiations: getInternalContractNegotiationsSnapshot(),
  };
}

function saveKeyFor(id: string) {
  return `${STORAGE_KEY}:${id}`;
}

/**
 * Persist the current SaveGame and a fresh snapshot of the playersStore
 * into the active save slot. Called on every saveSave() during gameplay so
 * that the per-id save stays in sync with the actual progress.
 */
/**
 * Devuelve `true` cuando el guardado de la partida activa (jornada,
 * resultados, plantilla) realmente quedó escrito en `localStorage` antes de
 * volver. Con `immediate: true` (el caso que usa `saveSave`) el resultado es
 * fiable de inmediato; con el guardado diferido no podemos saberlo todavía,
 * así que devolvemos `true` de forma optimista (no es una operación crítica
 * para la navegación).
 */
/**
 * Como persistCurrentSave inmediato, pero devuelve también el JSON ya
 * serializado. El checkpoint del salto lo conserva tal cual y solo lo
 * parsea si hay que revertir, en vez de clonar en profundidad ~20 MB en
 * cada checkpoint (perfil salto 28-12-2026).
 */
export function persistCurrentSaveWithRaw(save: SaveGame): { ok: boolean; raw: string | null } {
  if (typeof window === "undefined" || isSaveWriteBlocked()) return { ok: false, raw: null };
  const id = getCurrentSaveId();
  if (!id) return { ok: false, raw: null };
  try {
    if (pendingPersistTimer) {
      clearTimeout(pendingPersistTimer);
      pendingPersistTimer = null;
      pendingPersist = null;
    }
    const payload = {
      ...save,
      academyEvents: getAcademyPromotionEvents(),
      playersStoreState: snapshotPlayersStore(),
    };
    const raw = JSON.stringify(payload);
    const ok = setSaveItem(saveKeyFor(id), raw);
    lastPersistAt = Date.now();
    const saves = loadAllSaves();
    const meta = saves.find((entry) => entry.id === id);
    if (meta) {
      meta.lastPlayed = new Date().toISOString();
      saveMultipleSaves(saves);
    }
    return { ok, raw: ok ? raw : null };
  } catch (err) {
    console.error("Error persisting current save:", err);
    return { ok: false, raw: null };
  }
}

export function persistCurrentSave(save: SaveGame, options?: { immediate?: boolean }): boolean {
  // Solo-lectura: ni siquiera el guardado diferido finge éxito.
  if (typeof window === "undefined" || isSaveWriteBlocked()) return false;
  const id = getCurrentSaveId();
  if (!id) return false;

  const flush = (targetId: string, targetSave: SaveGame): boolean => {
    const payload = {
      ...targetSave,
      academyEvents: getAcademyPromotionEvents(),
      playersStoreState: snapshotPlayersStore(),
    };
    const ok = setSaveItem(saveKeyFor(targetId), JSON.stringify(payload));
    lastPersistAt = Date.now();
    const saves = loadAllSaves();
    const meta = saves.find((s) => s.id === targetId);
    if (meta) {
      meta.lastPlayed = new Date().toISOString();
      saveMultipleSaves(saves);
    }
    return ok;
  };

  try {
    if (options?.immediate || Date.now() - lastPersistAt >= SAVE_PERSIST_THROTTLE_MS) {
      if (pendingPersistTimer) {
        clearTimeout(pendingPersistTimer);
        pendingPersistTimer = null;
        pendingPersist = null;
      }
      return flush(id, save);
    }

    pendingPersist = { id, save };
    if (!pendingPersistTimer) {
      pendingPersistTimer = setTimeout(() => {
        const pending = pendingPersist;
        pendingPersist = null;
        pendingPersistTimer = null;
        if (!pending) return;
        try {
          flush(pending.id, pending.save);
        } catch (err) {
          console.error("Error persisting current save:", err);
        }
      }, SAVE_PERSIST_THROTTLE_MS);
    }
    return true;
  } catch (err) {
    console.error("Error persisting current save:", err);
    return false;
  }
}

/**
 * Vuelca ya el guardado diferido por throttle (si lo hay). Lo usa el flush
 * de cierre/ocultación de pestaña: sin esto, la última acción dentro de la
 * ventana de 1,2 s se perdía al cerrar.
 */
export function flushPendingPersist(): boolean {
  if (isSaveWriteBlocked()) return false;
  if (!pendingPersist) return true;
  if (pendingPersistTimer) {
    clearTimeout(pendingPersistTimer);
    pendingPersistTimer = null;
  }
  const pending = pendingPersist;
  pendingPersist = null;
  try {
    const payload = {
      ...pending.save,
      academyEvents: getAcademyPromotionEvents(),
      playersStoreState: snapshotPlayersStore(),
    };
    const ok = setSaveItem(saveKeyFor(pending.id), JSON.stringify(payload));
    lastPersistAt = Date.now();
    return ok;
  } catch (err) {
    console.error("Error flushing pending save:", err);
    return false;
  }
}

export function loadAllSaves(): SavedGameMeta[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = localStorage.getItem(STORAGE_KEY_MULTIPLE);
    if (!raw) return [];
    return JSON.parse(raw) as SavedGameMeta[];
  } catch (err) {
    console.error("Error loading all saves:", err);
    return [];
  }
}

export function saveMultipleSaves(saves: SavedGameMeta[]) {
  if (typeof window === "undefined") return;
  if (isSaveWriteBlocked()) return;
  localStorage.setItem(STORAGE_KEY_MULTIPLE, JSON.stringify(saves));
}

export function addSaveToMultiple(save: SaveGame) {
  if (typeof window === "undefined") return;
  const team = teamById(save.myTeamId, save);
  if (!team) {
    console.error("No se encontró el equipo con id:", save.myTeamId);
    return;
  }

  const saves = loadAllSaves();
  const now = new Date().toISOString();

  const meta: SavedGameMeta = {
    id: crypto.randomUUID(),
    teamId: save.myTeamId,
    teamName: team.name,
    teamColor: team.color,
    league: getTeamLeagueId(team, save) ?? team.league,
    season: save.season,
    createdAt: now,
    lastPlayed: now,
  };

  // Activar esta partida como la actual ANTES de persistir el snapshot
  setCurrentSaveId(meta.id);

  const payload = {
    ...save,
    academyEvents: getAcademyPromotionEvents(),
    playersStoreState: snapshotPlayersStore(),
  };
  // Nunca `localStorage.clear()`: eso borraba las demás partidas y el mercado
  // (rumores y traspasos). `safeSetItem` libera sólo cachés reconstruibles.
  if (!setSaveItem(saveKeyFor(meta.id), JSON.stringify(payload))) {
    console.warn("addSaveToMultiple: no hay espacio para guardar la partida nueva");
  }

  // Añadir a la lista de metadatos
  saves.unshift(meta);
  saveMultipleSaves(saves);
}

function clearSaveScopedLocalStorage(id: string): void {
  if (typeof window === "undefined" || !id) return;

  const exactKeys = [
    `fcsim:scouting:v1:${id}`,
    `fcsim:scouting:v2:${id}`,
    `fcsim:scouting-notifications:v2:${id}`,
    `fcsim:scouting-catalog-event:v1:${id}`,
    `fcsim:market-notifications:v1:${id}`,
    `fcsim:generated_stats:${id}`,
    `modo-carrera:pos-history:${id}`,
  ];

  for (const key of exactKeys) localStorage.removeItem(key);

  // Claves con sub-secciones (por ejemplo badges y planes tácticos).
  const prefixes = [
    `fcsim:market-badges:v1:${id}:`,
    `modo-carrera:tactics:${id}:`,
    `modo-carrera:tactic-plans:${id}:`,
  ];

  for (let i = localStorage.length - 1; i >= 0; i -= 1) {
    const key = localStorage.key(i);
    if (key && prefixes.some((prefix) => key.startsWith(prefix))) {
      localStorage.removeItem(key);
    }
  }
}

export async function deleteSave(id: string): Promise<void> {
  if (typeof window === "undefined" || !id) return;
  if (isSaveWriteBlocked()) return;

  // Primero eliminamos TODA la información persistente asociada al id.
  // Esperamos al borrado del mercado para que no exista una ventana en la que
  // otro código pueda volver a leer sus ofertas/rumeros antes de eliminarlo.
  removeSaveItem(saveKeyFor(id));
  clearSaveScopedLocalStorage(id);

  try {
    const { clearTransferSaveFor } = await import("@/lib/transfers/Persistence");
    await clearTransferSaveFor(id);
  } catch (error) {
    console.warn("No se pudo limpiar inmediatamente el mercado de la partida eliminada:", error);
  }
  try {
    const { clearAcademySave } = await import("@/lib/academy/academyPersistence");
    await clearAcademySave(id);
  } catch (error) {
    console.warn("No se pudo limpiar inmediatamente la cantera de la partida eliminada:", error);
  }
  try {
    const { clearAcademyAiRuntimeForSave } = await import("@/lib/academy/academyAiMatchdayRunner");
    await clearAcademyAiRuntimeForSave(id);
  } catch (error) {
    console.warn(
      "No se pudo limpiar inmediatamente las academias IA de la partida eliminada:",
      error,
    );
  }

  const saves = loadAllSaves().filter((s) => s.id !== id);
  saveMultipleSaves(saves);

  // Si era la partida activa, desactivarla y vaciar también el estado en memoria.
  if (getCurrentSaveId() === id) {
    setCurrentSaveId(null);
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(PLAYERS_PERSIST_KEY);
    try {
      usePlayersStore.getState().clear();
      usePlayersStore.getState().resetAllStats();
    } catch {
      /* no crítico */
    }
    try {
      const { resetTransferSystem } = await import("@/lib/transfers");
      resetTransferSystem();
    } catch {
      /* no crítico */
    }
    try {
      const { clearInternalContractNegotiations } =
        await import("@/lib/transfers/InternalContractNegotiation");
      clearInternalContractNegotiations();
    } catch {
      /* no crítico */
    }
    try {
      const { useAcademyStore } = await import("@/lib/academy/academyStore");
      useAcademyStore.setState({ loaded: false, saveId: null, clubs: {} });
    } catch {
      /* no crítico */
    }
  }
}

/**
 * Lectura síncrona: solo garantiza la ranura activa o ya cargada en memoria
 * (fase I-A). Para cualquier otra partida usa `loadSaveByIdAsync`.
 */
export function loadSaveById(id: string): SaveGame | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = getSaveItem(saveKeyFor(id));
    if (!raw) return null;
    return JSON.parse(raw) as SaveGame;
  } catch (err) {
    console.error("Error loading save by id:", err);
    return null;
  }
}

/** Recuperación fiable aunque la lectura masiva inicial de IndexedDB haya agotado su tiempo. */
export async function loadSaveByIdAsync(id: string): Promise<SaveGame | null> {
  if (typeof window === "undefined" || !id) return null;
  try {
    const raw = await getSaveItemAsync(saveKeyFor(id));
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || !parsed.myTeamId) {
      console.error("La ranura de partida no contiene un guardado válido:", id);
      return null;
    }
    return parsed as SaveGame;
  } catch (err) {
    console.error("Error loading save by id asynchronously:", id, err);
    return null;
  }
}

export function updateSaveLastPlayed(id: string) {
  if (typeof window === "undefined") return;

  const saves = loadAllSaves();
  const save = saves.find((s) => s.id === id);
  if (save) {
    save.lastPlayed = new Date().toISOString();
    saveMultipleSaves(saves);
  }
}

export function restorePlayersStoreState(save: SaveGame & { playersStoreState?: any }) {
  hydrateAcademyPromotionEvents(save.academyEvents);
  // Limpia el estado persistido del playersStore para evitar fugas entre partidas
  localStorage.removeItem(PLAYERS_PERSIST_KEY);

  const retiredRecords = save.retiredPlayers ?? [];
  const retiredIds = new Set(retiredRecords.map((record) => String(record.playerId)));
  const normalizeRetiredName = (name: unknown) =>
    String(name ?? "")
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "")
      .trim();
  const retiredNames = new Set(
    retiredRecords.map((record) => normalizeRetiredName(record.playerName)).filter(Boolean),
  );
  const isRetiredIdentity = (playerId: string, candidate?: any) => {
    if (retiredIds.has(String(playerId))) return true;
    const player = candidate ?? fcPlayerById(String(playerId));
    const name = normalizeRetiredName(player?.Name ?? player?.name ?? player?.playerName);
    return name !== "" && retiredNames.has(name);
  };
  // Al cambiar de carrera se descarta el índice anterior y se aplica el ledger
  // de esta partida antes de reconstruir plantilla o agentes libres. Se conserva
  // también el nombre archivado para bloquear duplicados con otro ID.
  resetMarketIndex();
  setRetiredPlayersLedger(retiredRecords);
  const snap = save.playersStoreState;
  if (!snap) {
    // Partidas antiguas sin snapshot: dejar el estado limpio con sólo el equipo,
    // pero conservar los overrides vacíos de los retirados del ledger.
    hydrateInternalContractNegotiations(undefined);
    usePlayersStore.getState().hydrateDynamicPlayers({});
    setClubOverrides(Object.fromEntries(Array.from(retiredIds, (id) => [id, ""])));
    usePlayersStore.setState({
      loaded: false,
      myTeamId: save.myTeamId ?? null,
      rosterIds: [],
      squad: [],
      loanedPlayers: {},
      clubOverrides: Object.fromEntries(Array.from(retiredIds, (id) => [id, ""])),
    } as any);
    return;
  }

  const clubOverrides: Record<string, string> = { ...(snap.clubOverrides ?? {}) };
  // El ledger del SaveGame es la segunda fuente de verdad de una retirada.
  // Así no vuelve a una plantilla si el snapshot de mercado está ausente.
  for (const playerId of retiredIds) clubOverrides[playerId] = "";
  const loanedPlayers = Object.fromEntries(
    Object.entries(snap.loanedPlayers ?? {}).filter(
      ([playerId]) => !isRetiredIdentity(String(playerId)),
    ),
  ) as Record<string, { fromClubId: string; endDate: string }>;
  const dynamicPlayers = Object.fromEntries(
    Object.entries(snap.dynamicPlayers ?? {}).filter(
      ([playerId, player]) => !isRetiredIdentity(String(playerId), player),
    ),
  ) as Record<string, any>;
  const dynamicMarketPlayers = (snap.dynamicMarketPlayers ?? []).filter(
    (player: any) => !isRetiredIdentity(String(player.id ?? player.ID ?? ""), player),
  );
  const myTeamId = snap.myTeamId ?? save.myTeamId ?? null;
  const catalogReady = isCatalogLoaded() && RAW_CATALOG.length > 0;
  const filteredRosterIds = (snap.rosterIds ?? []).filter((playerId: string) => {
    if (isRetiredIdentity(String(playerId))) return false;
    if (!myTeamId) return true;
    if (loanedPlayers[playerId]) return true;
    const override = clubOverrides[playerId];
    if (override !== undefined) return override === myTeamId;
    // Sin detalle del catálogo ningún id resuelve a su club base: filtrar
    // aquí truncaba el roster entero. Se conserva y se repara al cargar.
    if (!catalogReady) return true;
    const baseClub = baseClubOfPlayer(playerId);
    // Una partida antigua no guardaba overrides: jugadores pertenecientes a
    // otro club válido pueden ser fichajes legítimos. Los registros sin club
    // del juego (p. ej. Barcelona SC) sí proceden del emparejamiento erróneo.
    return baseClub === myTeamId || baseClub !== null;
  });

  setClubOverrides(clubOverrides);
  usePlayersStore.getState().hydrateDynamicPlayers(dynamicPlayers);
  // Roster vacío/no resoluble/truncado (p. ej. guardado mientras el
  // catálogo no cargaba): completar desde la plantilla real del club
  // conservando los fichajes válidos y los cedidos.
  const validRosterIds = myTeamId
    ? Array.from(
        new Set([...repairedRosterIds(myTeamId, filteredRosterIds), ...Object.keys(loanedPlayers)]),
      )
    : filteredRosterIds;
  hydrateDynamicMarketPlayers(dynamicMarketPlayers);
  hydrateInternalContractNegotiations(snap.internalContractNegotiations);

  // Restaurar usando setState (mutar el objeto devuelto por getState NO notifica
  // a los componentes ni persiste). Mantener cualquier campo no incluido.
  usePlayersStore.setState({
    // Sin catálogo en memoria no está «cargado»: init()/usePlayersReady
    // deben traer el detalle y rehidratar la plantilla al llegar.
    loaded: catalogReady,
    myTeamId,
    squad: validRosterIds.map((id: string) => fcPlayerById(id)).filter(Boolean),
    currentDate: snap.currentDate,
    fixtures: snap.fixtures ?? [],
    stats: expandPlayerStats(snap.stats ?? {}),
    rosterIds: validRosterIds,
    loanedPlayers,
    clubOverrides,
    dynamicPlayers,
    budget: snap.budget,
    // La restauración de una carrera no pasa por el merge de Zustand. Migramos
    // aquí también el campo salarial para que los guardados existentes vuelvan
    // a mostrar la distribución original (5%-30%, 20% por defecto).
    wageBudget: migrateUserWageBudget(snap.budget ?? 0, snap.wageBudget, snap.wageBill ?? 0, 0.2),
    wageBill: snap.wageBill,
    dismissedMatchIds: snap.dismissedMatchIds ?? [],
  } as any);
  rebuildMarketPlayerSignalsFromStore();
}

/**
 * Registra una partida importada como ranura NUEVA (fase H/J): nunca pisa
 * una existente ni cambia la partida activa, así un archivo erróneo no
 * puede romper la carrera en curso. Devuelve su meta o null si no se pudo
 * escribir.
 */
export function importSavePayload(save: SaveGame): SavedGameMeta | null {
  if (typeof window === "undefined" || !save?.myTeamId || isSaveWriteBlocked()) return null;
  const team = teamById(save.myTeamId, save);
  if (!team || team.id.toLowerCase() !== String(save.myTeamId).toLowerCase()) return null;
  const now = new Date().toISOString();
  const meta: SavedGameMeta = {
    id: crypto.randomUUID(),
    teamId: save.myTeamId,
    teamName: team.name,
    teamColor: team.color,
    league: getTeamLeagueId(team, save) ?? team.league,
    season: save.season,
    createdAt: now,
    lastPlayed: now,
  };
  // Sellar la versión vigente: un heredado sin `version` importado tal
  // cual era rechazado luego por loadSave (version !== 2) y la ranura
  // nacía muerta aunque el import hubiera dicho que todo bien.
  const payload = { ...save, version: 2 as const, saveId: meta.id };
  if (!setSaveItem(saveKeyFor(meta.id), JSON.stringify(payload))) return null;
  const saves = loadAllSaves();
  saves.unshift(meta);
  saveMultipleSaves(saves);
  return meta;
}

export function clearPlayersStorePersist() {
  localStorage.removeItem(PLAYERS_PERSIST_KEY);
  setCurrentSaveId(null);
}
