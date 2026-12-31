/**
 * Exportar / importar partida en JSON (fase H/J).
 *
 * El archivo es un sobre versionado con la partida completa: el SaveGame
 * (con su snapshot de plantilla), el mercado de esa ranura (clave principal
 * y archivos de ventanas cerradas) y la cantera. Importar valida versión y
 * estructura antes de tocar nada y siempre crea una ranura nueva: la
 * partida actual y las demás guardadas quedan intactas aunque el archivo
 * sea erróneo o de otra versión.
 */
import { findTeamById } from "@/data/teams";
import {
  getCurrentSaveId,
  importSavePayload,
  loadAllSaves,
  loadSaveByIdAsync,
  saveMultipleSaves,
  type SavedGameMeta,
} from "./savedGames";
import {
  flushSaveStorage,
  getSaveItemAsync,
  listQuarantineKeysFor,
  quarantineSaveRaw,
  setSaveItem,
  SAVE_KEY_PREFIX,
} from "./saveStorage";
import { stripLegacySettings } from "./saveMigration";
import { idbGetItem, idbListKeys, idbSetItem } from "./transfers/marketIdb";
import { isSaveWriteBlocked } from "./multiTabLock";
import { MARKET_STATE_VERSION } from "./transfers/constants";
import type { SaveGame } from "./store";

export const SAVE_TRANSFER_KIND = "modo-carrera-save";
export const SAVE_TRANSFER_VERSION = 1;
const MAX_TRANSFER_BYTES = 96 * 1024 * 1024;
const MARKET_PREFIX = "fcsim:market:v1";
const ACADEMY_PREFIX = "fcsim:academy:v1";

export type SaveTransferEnvelope = {
  kind: typeof SAVE_TRANSFER_KIND;
  version: number;
  exportedAt: string;
  meta: { teamId: string; teamName?: string; season: string };
  save: SaveGame & { playersStoreState?: unknown };
  /** Mercado por sufijo de clave ("" = principal, ":w:…" = ventana archivada). */
  market?: Record<string, unknown>;
  academy?: unknown;
};

export type SaveTransferValidation =
  { ok: true; envelope: SaveTransferEnvelope; legacy: boolean } | { ok: false; error: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function isRecordOfArrays(value: unknown): value is Record<string, unknown[]> {
  return isPlainObject(value) && Object.values(value).every((entry) => Array.isArray(entry));
}

function isArrayOfObjects(value: unknown): boolean {
  return Array.isArray(value) && value.every((entry) => isPlainObject(entry));
}

function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

/**
 * Forma mínima CARGABLE de un SaveGame. Antes bastaba myTeamId+season:
 * un archivo basura (o heredado sin `version`) se importaba «bien» y
 * luego `loadSave()` lo rechazaba por `version !== 2`, dejando una
 * ranura muerta en la lista. Ahora lo incompatible se rechaza aquí con
 * mensaje y lo heredado cargable se normaliza (ver normalizeLegacySave).
 */
function validateSaveShape(save: unknown): string | null {
  if (!isPlainObject(save)) return "El archivo no contiene una partida válida.";
  if (save.version !== undefined && save.version !== 2) {
    return `Versión de guardado no compatible (${String(save.version)}). Esta partida no se puede cargar en esta versión del juego.`;
  }
  if (typeof save.myTeamId !== "string" || !save.myTeamId) {
    return "La partida no indica el equipo del jugador (myTeamId).";
  }
  if (!findTeamById(save.myTeamId, { teamLeagueOverrides: {} })) {
    return `El equipo «${save.myTeamId}» no existe en esta versión del juego.`;
  }
  if (typeof save.season !== "string" || !/^\d{4}(-\d{2})?$/.test(save.season)) {
    return "La partida no indica una temporada válida.";
  }
  const seasonYear = Number(save.season.slice(0, 4));
  if (seasonYear < 2000 || seasonYear > 2100) {
    return "La partida no indica una temporada válida.";
  }
  if (save.myLeague !== undefined && typeof save.myLeague !== "string") {
    return "La liga de la partida está corrupta (myLeague).";
  }
  if (save.currentDate !== undefined && !isValidIsoDate(save.currentDate)) {
    return "La fecha actual de la partida está corrupta (currentDate).";
  }
  for (const field of ["fixtures", "standings", "cupFixtures", "suspensions"] as const) {
    if (save[field] !== undefined && !isRecordOfArrays(save[field])) {
      return `La partida está corrupta (${field}).`;
    }
  }
  // Entradas basura dentro de los calendarios/clasificaciones también
  // tumbaban la carga (migraciones sobre strings/números).
  for (const field of ["fixtures", "cupFixtures"] as const) {
    const record = save[field] as Record<string, unknown[]> | undefined;
    if (!record) continue;
    for (const list of Object.values(record)) {
      for (const fixture of list) {
        if (!isPlainObject(fixture)) return `La partida está corrupta (${field}).`;
        if (fixture.result !== undefined && fixture.result !== null && !isPlainObject(fixture.result)) {
          return `La partida está corrupta (${field}).`;
        }
      }
    }
  }
  for (const field of [
    "uclFixtures",
    "uelFixtures",
    "ueclFixtures",
    "libertadoresFixtures",
    "sudamericanaFixtures",
    "afcFixtures",
  ] as const) {
    if (save[field] !== undefined && !isArrayOfObjects(save[field])) {
      return `La partida está corrupta (${field}).`;
    }
  }
  if (save.currentMatchday !== undefined) {
    if (
      !isPlainObject(save.currentMatchday) ||
      Object.values(save.currentMatchday).some(
        (value) => typeof value !== "number" || !Number.isFinite(value),
      )
    ) {
      return "Las jornadas actuales de la partida están corruptas (currentMatchday).";
    }
  }
  for (const field of ["lineups", "substitutes"] as const) {
    if (save[field] === undefined) continue;
    if (
      !isPlainObject(save[field]) ||
      Object.values(save[field] as Record<string, unknown>).some(
        (value) => !Array.isArray(value) || value.some((id) => typeof id !== "string"),
      )
    ) {
      return `Las alineaciones de la partida están corruptas (${field}).`;
    }
  }
  if (save.formations !== undefined) {
    if (
      !isPlainObject(save.formations) ||
      Object.values(save.formations).some((value) => typeof value !== "string")
    ) {
      return "Las formaciones de la partida están corruptas (formations).";
    }
  }
  if (save.cupChampion !== undefined) {
    if (
      !isPlainObject(save.cupChampion) ||
      Object.values(save.cupChampion).some(
        (value) => value !== null && typeof value !== "string",
      )
    ) {
      return "Los campeones de copa de la partida están corruptos (cupChampion).";
    }
  }
  if (save.teamLeagueOverrides !== undefined) {
    if (!isPlainObject(save.teamLeagueOverrides)) {
      return "Las asignaciones de liga de la partida están corruptas (teamLeagueOverrides).";
    }
    for (const leagueId of Object.values(save.teamLeagueOverrides)) {
      if (typeof leagueId !== "string") {
        return "Las asignaciones de liga de la partida están corruptas (teamLeagueOverrides).";
      }
    }
  }
  if (save.playersStoreState !== undefined) {
    if (!isPlainObject(save.playersStoreState)) {
      return "El snapshot de plantilla de la partida está corrupto (playersStoreState).";
    }
    const snap = save.playersStoreState;
    if (
      (snap.rosterIds !== undefined &&
        (!Array.isArray(snap.rosterIds) ||
          snap.rosterIds.some((id) => typeof id !== "string"))) ||
      (snap.stats !== undefined && !isPlainObject(snap.stats)) ||
      (snap.squad !== undefined && !Array.isArray(snap.squad)) ||
      (snap.fixtures !== undefined && !Array.isArray(snap.fixtures)) ||
      (snap.clubOverrides !== undefined && !isPlainObject(snap.clubOverrides)) ||
      (snap.currentDate !== undefined && !isValidIsoDate(snap.currentDate))
    ) {
      return "El snapshot de plantilla de la partida está corrupto (playersStoreState).";
    }
  }
  return null;
}

/**
 * Normaliza un heredado cargable a la forma vigente ANTES de escribirlo:
 * sella `version: 2` (sin esto loadSave lo rechazaba), completa la liga
 * desde el equipo y la fecha de inicio de temporada si faltan, y deja
 * los contenedores principales presentes para las migraciones de carga.
 */
function normalizeLegacySave(save: Record<string, unknown>): void {
  save.version = 2;
  if (typeof save.myLeague !== "string" || !save.myLeague) {
    const team = findTeamById(String(save.myTeamId), { teamLeagueOverrides: {} });
    if (team) save.myLeague = team.league;
  }
  if (!isValidIsoDate(save.currentDate)) {
    save.currentDate = `${String(save.season).slice(0, 4)}-07-01`;
  }
  for (const field of [
    "fixtures",
    "standings",
    "currentMatchday",
    "lineups",
    "formations",
    "suspensions",
    "cupFixtures",
    "cupChampion",
  ] as const) {
    if (!isPlainObject(save[field])) save[field] = {};
  }
}

/**
 * Valida el texto de un archivo exportado sin tocar el almacenamiento.
 * Acepta también un SaveGame «desnudo» (sin sobre) como formato heredado.
 */
export function validateSaveTransferText(text: string): SaveTransferValidation {
  if (!text || !text.trim()) return { ok: false, error: "El archivo está vacío." };
  if (text.length > MAX_TRANSFER_BYTES) {
    return {
      ok: false,
      error: "El archivo es demasiado grande para ser una partida de Modo Carrera.",
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return {
      ok: false,
      error:
        "El archivo no es un JSON válido. ¿Seguro que es una partida exportada de Modo Carrera?",
    };
  }
  if (!isPlainObject(parsed))
    return { ok: false, error: "El archivo no contiene una partida válida." };

  if (parsed.kind === SAVE_TRANSFER_KIND || "save" in parsed) {
    if (parsed.kind !== SAVE_TRANSFER_KIND) {
      return { ok: false, error: "El archivo no es una partida exportada de Modo Carrera." };
    }
    const version = Number(parsed.version);
    if (!Number.isInteger(version) || version < 1) {
      return { ok: false, error: "El archivo no indica una versión de exportación válida." };
    }
    if (version > SAVE_TRANSFER_VERSION) {
      return {
        ok: false,
        error: `Esta partida se exportó con una versión más nueva del juego (v${version}). Actualiza Modo Carrera para importarla.`,
      };
    }
    const shapeError = validateSaveShape(parsed.save);
    if (shapeError) return { ok: false, error: shapeError };
    if (parsed.market !== undefined) {
      if (
        !isPlainObject(parsed.market) ||
        Object.values(parsed.market).some(
          (value) => !isPlainObject(value) || value.version !== MARKET_STATE_VERSION,
        )
      ) {
        return {
          ok: false,
          error: "El mercado incluido en el archivo está corrupto o es de una versión no compatible.",
        };
      }
    }
    if (parsed.academy !== undefined && parsed.academy !== null) {
      const academy = parsed.academy;
      if (
        !isPlainObject(academy) ||
        (academy.clubs !== undefined &&
          (!isPlainObject(academy.clubs) ||
            Object.values(academy.clubs).some(
              (club) =>
                !isPlainObject(club) ||
                (club.players !== undefined && !Array.isArray(club.players)),
            )))
      ) {
        return { ok: false, error: "La cantera incluida en el archivo está corrupta." };
      }
    }
    normalizeLegacySave(parsed.save as Record<string, unknown>);
    return { ok: true, envelope: parsed as unknown as SaveTransferEnvelope, legacy: false };
  }

  // SaveGame desnudo (exportaciones manuales/antiguas).
  const shapeError = validateSaveShape(parsed);
  if (shapeError) return { ok: false, error: shapeError };
  normalizeLegacySave(parsed);
  const save = parsed as unknown as SaveGame;
  return {
    ok: true,
    legacy: true,
    envelope: {
      kind: SAVE_TRANSFER_KIND,
      version: SAVE_TRANSFER_VERSION,
      exportedAt: new Date().toISOString(),
      meta: { teamId: save.myTeamId, season: save.season },
      save,
    },
  };
}

export function buildSaveTransferEnvelope(input: {
  save: SaveGame;
  teamName?: string;
  market?: Record<string, unknown>;
  academy?: unknown;
}): SaveTransferEnvelope {
  return {
    kind: SAVE_TRANSFER_KIND,
    version: SAVE_TRANSFER_VERSION,
    exportedAt: new Date().toISOString(),
    meta: { teamId: input.save.myTeamId, teamName: input.teamName, season: input.save.season },
    save: input.save,
    market: input.market,
    academy: input.academy,
  };
}

function downloadJson(filename: string, text: string): void {
  const blob = new Blob([text], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Exporta una ranura a un archivo JSON descargable. Si es la partida
 * activa, primero hace flush completo para que el archivo incluya la
 * última acción aunque aún no se hubiera escrito a disco.
 */
export async function exportSaveToFile(meta: SavedGameMeta): Promise<string> {
  if (getCurrentSaveId() === meta.id) {
    const { flushPendingSaveNow } = await import("./store");
    flushPendingSaveNow();
    await flushSaveStorage();
  }
  const save = await loadSaveByIdAsync(meta.id);
  if (!save) throw new Error("No se ha podido leer esta partida del almacenamiento.");

  const market: Record<string, unknown> = {};
  const marketBase = `${MARKET_PREFIX}:${meta.id}`;
  for (const key of await idbListKeys(marketBase)) {
    if (key !== marketBase && !key.startsWith(`${marketBase}:w:`)) continue;
    const raw = await idbGetItem(key);
    if (!raw) continue;
    try {
      market[key.slice(marketBase.length)] = JSON.parse(raw);
    } catch {
      /* ventana corrupta: se omite, la partida sigue siendo exportable */
    }
  }
  let academy: unknown;
  const academyRaw = await idbGetItem(`${ACADEMY_PREFIX}:${meta.id}`);
  if (academyRaw) {
    try {
      academy = JSON.parse(academyRaw);
    } catch {
      academy = undefined;
    }
  }

  const envelope = buildSaveTransferEnvelope({
    save,
    teamName: meta.teamName,
    market: Object.keys(market).length ? market : undefined,
    academy,
  });
  const safeTeam =
    meta.teamName.replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-|-$/g, "") || "partida";
  const filename = `modo-carrera-${safeTeam}-${save.season}.json`;
  downloadJson(filename, JSON.stringify(envelope));
  return filename;
}

export type ImportSaveResult =
  | { ok: true; meta: SavedGameMeta; legacy: boolean; warnings: string[] }
  | { ok: false; error: string };

/**
 * Importa el texto de un archivo exportado como ranura nueva. Valida antes
 * de escribir nada; si algo falla, la partida actual queda intacta.
 */
export async function importSaveFromText(text: string): Promise<ImportSaveResult> {
  if (isSaveWriteBlocked()) {
    return {
      ok: false,
      error:
        "Esta pestaña está en solo-lectura (la partida está abierta en otra). Ciérrala o recarga esta pestaña para importar.",
    };
  }
  const validation = validateSaveTransferText(text);
  if (!validation.ok) return validation;
  const { envelope, legacy } = validation;

  // Saves antiguos: fuera ajustes/dificultades; se conserva el mánager.
  stripLegacySettings(envelope.save as Record<string, unknown>);
  const meta = importSavePayload(envelope.save);
  if (!meta) {
    return {
      ok: false,
      error: "No se ha podido guardar la partida importada (¿sin espacio en el navegador?).",
    };
  }

  const warnings: string[] = [];
  if (envelope.market) {
    const marketBase = `${MARKET_PREFIX}:${meta.id}`;
    for (const [suffix, value] of Object.entries(envelope.market)) {
      if (suffix !== "" && !suffix.startsWith(":w:")) continue;
      const ok = await idbSetItem(`${marketBase}${suffix}`, JSON.stringify(value));
      if (!ok)
        warnings.push(
          "El mercado de la partida no se pudo restaurar; se reconstruirá al cargarla.",
        );
    }
  }
  if (envelope.academy) {
    const ok = await idbSetItem(`${ACADEMY_PREFIX}:${meta.id}`, JSON.stringify(envelope.academy));
    if (!ok) warnings.push("La cantera de la partida no se pudo restaurar.");
  }
  await flushSaveStorage();
  return { ok: true, meta, legacy, warnings };
}

// ---------------------------------------------------------------------------
// Renombrar / duplicar / cuarentena de ranuras (fase J, P1-4)
// ---------------------------------------------------------------------------

/**
 * Meta con nombre personalizado de ranura. El nombre vive en el índice
 * `fcsim:saves:v2` junto al resto de metadatos (persistente por ranura);
 * las partidas sin renombrar muestran el nombre del equipo.
 */
export type SavedGameMetaWithName = SavedGameMeta & { name?: string };

export function savedGameDisplayName(meta: SavedGameMetaWithName): string {
  const name = typeof meta.name === "string" ? meta.name.trim() : "";
  return name || meta.teamName;
}

/** Renombra una ranura. Nombre vacío = volver al nombre del equipo. */
export function renameSavedGame(id: string, name: string): SavedGameMetaWithName | null {
  // Solo-lectura: saveMultipleSaves no escribiría, así que devolver la
  // meta renombrada fingía un éxito que se perdía al recargar.
  if (typeof window === "undefined" || !id || isSaveWriteBlocked()) return null;
  const saves = loadAllSaves() as SavedGameMetaWithName[];
  const meta = saves.find((save) => save.id === id);
  if (!meta) return null;
  const trimmed = name.trim().slice(0, 60);
  if (trimmed) meta.name = trimmed;
  else delete meta.name;
  saveMultipleSaves(saves);
  return meta;
}

export type SaveSlotInspection = { ok: true; save: SaveGame } | { ok: false; error: string };

/** Valida el JSON crudo de una ranura sin tocar el almacenamiento. */
export function inspectSaveSlotRaw(raw: string | null): SaveSlotInspection {
  if (!raw)
    return { ok: false, error: "La ranura está vacía o no se pudo leer del almacenamiento." };
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, error: "El JSON de la partida está corrupto." };
  }
  if (!isPlainObject(parsed))
    return { ok: false, error: "La ranura no contiene una partida válida." };
  if (typeof parsed.myTeamId !== "string" || !parsed.myTeamId) {
    return { ok: false, error: "La partida no indica el equipo del jugador (myTeamId)." };
  }
  if (parsed.version !== undefined && parsed.version !== 2) {
    return { ok: false, error: `Versión de guardado no compatible (${String(parsed.version)}).` };
  }
  return { ok: true, save: parsed as unknown as SaveGame };
}

/**
 * Lee una ranura y, si está corrupta, pone el crudo en cuarentena (sin
 * borrar ni sobrescribir la ranura original) para poder descargarlo.
 * La partida corrupta sigue en la lista: no desaparece en silencio.
 */
export async function inspectAndQuarantineSaveSlot(id: string): Promise<{
  inspection: SaveSlotInspection;
  raw: string | null;
  quarantineKey: string | null;
}> {
  const key = `${SAVE_KEY_PREFIX}${id}`;
  const raw = await getSaveItemAsync(key);
  const inspection = inspectSaveSlotRaw(raw);
  const quarantineKey = !inspection.ok && raw ? quarantineSaveRaw(key, raw) : null;
  return { inspection, raw, quarantineKey };
}

/** JSON crudo en cuarentena de una ranura (para descargar), o null. */
export async function loadQuarantinedRawSave(id: string): Promise<string | null> {
  const keys = listQuarantineKeysFor(`${SAVE_KEY_PREFIX}${id}`);
  for (const key of keys.reverse()) {
    const raw = await getSaveItemAsync(key);
    if (raw) return raw;
  }
  return null;
}

export type DuplicateSaveResult =
  { ok: true; meta: SavedGameMetaWithName; warnings: string[] } | { ok: false; error: string };

/**
 * Duplica una ranura: copia profunda (JSON completo, con snapshot de
 * plantilla y ajustes) en una ranura nueva con id nuevo, más su mercado
 * y cantera. La original y la partida activa quedan intactas. Si la
 * ranura está corrupta se pone en cuarentena y no se duplica nada.
 */
export async function duplicateSavedGame(id: string): Promise<DuplicateSaveResult> {
  if (typeof window === "undefined" || !id) return { ok: false, error: "Partida no encontrada." };
  if (isSaveWriteBlocked()) {
    return {
      ok: false,
      error:
        "Esta pestaña está en solo-lectura (la partida está abierta en otra). Ciérrala o recarga esta pestaña para duplicar.",
    };
  }
  const saves = loadAllSaves() as SavedGameMetaWithName[];
  const source = saves.find((save) => save.id === id);
  if (!source) return { ok: false, error: "Partida no encontrada." };

  // Si es la activa, flush completo para duplicar también la última acción.
  if (getCurrentSaveId() === id) {
    const { flushPendingSaveNow } = await import("./store");
    flushPendingSaveNow();
    await flushSaveStorage();
  }

  const { inspection, quarantineKey } = await inspectAndQuarantineSaveSlot(id);
  if (!inspection.ok) {
    return {
      ok: false,
      error:
        `No se puede duplicar: ${inspection.error}` +
        (quarantineKey ? " El archivo crudo quedó en cuarentena para descargarlo." : ""),
    };
  }

  const now = new Date().toISOString();
  const meta: SavedGameMetaWithName = {
    ...source,
    id: crypto.randomUUID(),
    name: `${savedGameDisplayName(source)} (copia)`.slice(0, 60),
    createdAt: now,
    lastPlayed: now,
  };
  // Copia profunda: se reserializa el objeto parseado, sin referencias
  // compartidas con la ranura original; id propio de la copia.
  const payload = JSON.parse(JSON.stringify(inspection.save)) as SaveGame & {
    playersStoreState?: unknown;
  };
  payload.saveId = meta.id;
  // Una ranura heredada sin version duplicada tal cual nacía muerta
  // para loadSave; la copia se sella a la versión vigente.
  (payload as Record<string, unknown>).version = 2;
  stripLegacySettings(payload as Record<string, unknown>);
  if (!setSaveItem(`${SAVE_KEY_PREFIX}${meta.id}`, JSON.stringify(payload))) {
    return {
      ok: false,
      error: "No se ha podido escribir la copia (¿sin espacio en el navegador?).",
    };
  }
  const flushed = await flushSaveStorage();
  if (!flushed) {
    return {
      ok: false,
      error: "No se ha podido guardar la copia en disco (¿sin espacio?). La original está intacta.",
    };
  }

  const warnings: string[] = [];
  const sourceMarketBase = `${MARKET_PREFIX}:${id}`;
  const targetMarketBase = `${MARKET_PREFIX}:${meta.id}`;
  for (const key of await idbListKeys(sourceMarketBase)) {
    if (key !== sourceMarketBase && !key.startsWith(`${sourceMarketBase}:w:`)) continue;
    const raw = await idbGetItem(key);
    if (!raw) continue;
    const ok = await idbSetItem(`${targetMarketBase}${key.slice(sourceMarketBase.length)}`, raw);
    if (!ok)
      warnings.push("El mercado de la copia no se pudo duplicar; se reconstruirá al cargarla.");
  }
  const academyRaw = await idbGetItem(`${ACADEMY_PREFIX}:${id}`);
  if (academyRaw) {
    const ok = await idbSetItem(`${ACADEMY_PREFIX}:${meta.id}`, academyRaw);
    if (!ok) warnings.push("La cantera de la copia no se pudo duplicar.");
  }

  const updated = loadAllSaves() as SavedGameMetaWithName[];
  updated.unshift(meta);
  saveMultipleSaves(updated);
  return { ok: true, meta, warnings };
}

/** Descarga el JSON crudo (cuarentena o ranura) de una partida dañada. */
export async function downloadRawSaveJson(meta: SavedGameMetaWithName): Promise<boolean> {
  const raw =
    (await loadQuarantinedRawSave(meta.id)) ??
    (await getSaveItemAsync(`${SAVE_KEY_PREFIX}${meta.id}`));
  if (!raw) return false;
  const safeTeam =
    savedGameDisplayName(meta)
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-|-$/g, "") || "partida";
  downloadJson(`modo-carrera-${safeTeam}-crudo.json`, raw);
  return true;
}
