/**
 * Encargo de búsqueda: el perfil de jugador que se le pide al ojeador.
 * Los jugadores no se muestran hasta que se envía el encargo.
 */
import { LEAGUES, leagueIdFromName, type LeagueId } from "@/data/teams";
import { getCurrentSaveId } from "@/lib/savedGames";
import { resolveCurrentPlayerClub } from "@/lib/playerClub";
import { ALL_POS_CODES, buildPositions, POS_SHORT, type PosCode } from "@/lib/positions";
import type { FcPlayer } from "@/store/playersStore";
import { playStylesOf, preferredFootOf } from "./dossier";

export const ATTRIBUTE_KEYS = ["PAC", "SHO", "PAS", "DRI", "DEF", "PHY"] as const;
export type AttributeKey = (typeof ATTRIBUTE_KEYS)[number];

export const ATTRIBUTE_LABELS: Record<AttributeKey, string> = {
  PAC: "Ritmo",
  SHO: "Tiro",
  PAS: "Pase",
  DRI: "Regate",
  DEF: "Defensa",
  PHY: "Físico",
};

type Num = number | "";

export type Brief = {
  name: string;
  positions: PosCode[];
  ageMin: Num;
  ageMax: Num;
  ovrMin: Num;
  ovrMax: Num;
  league: LeagueId | "all";
  nation: string;
  freeOnly: boolean;
  foot: "any" | "Right" | "Left";
  attrs: Partial<Record<AttributeKey, number>>;
  style: string;
};

export const EMPTY_BRIEF: Brief = {
  name: "",
  positions: [],
  ageMin: "",
  ageMax: "",
  ovrMin: "",
  ovrMax: "",
  league: "all",
  nation: "",
  freeOnly: false,
  foot: "any",
  attrs: {},
  style: "",
};

export type SubmittedSearch = { brief: Brief; date: string; id: number };

const DRAFT_KEY = "fcsim:scouting-brief:v2:";
const SEARCH_KEY = "fcsim:scouting-search:v2:";

function num(value: unknown, min: number, max: number): Num {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, Math.round(value)))
    : "";
}

export function sanitizeBrief(raw: unknown): Brief {
  if (!raw || typeof raw !== "object") return { ...EMPTY_BRIEF };
  const r = raw as Partial<Brief>;
  const attrs: Partial<Record<AttributeKey, number>> = {};
  if (r.attrs && typeof r.attrs === "object") {
    for (const key of ATTRIBUTE_KEYS) {
      const value = num((r.attrs as Record<string, unknown>)[key], 1, 99);
      if (value !== "") attrs[key] = value;
    }
  }
  return {
    name: typeof r.name === "string" ? r.name.slice(0, 60) : "",
    positions: Array.isArray(r.positions)
      ? r.positions.filter((p): p is PosCode => ALL_POS_CODES.includes(p as PosCode))
      : [],
    ageMin: num(r.ageMin, 15, 45),
    ageMax: num(r.ageMax, 15, 45),
    ovrMin: num(r.ovrMin, 1, 99),
    ovrMax: num(r.ovrMax, 1, 99),
    league: typeof r.league === "string" && r.league in LEAGUES ? (r.league as LeagueId) : "all",
    nation: typeof r.nation === "string" ? r.nation : "",
    freeOnly: r.freeOnly === true,
    foot: r.foot === "Left" || r.foot === "Right" ? r.foot : "any",
    attrs,
    style: typeof r.style === "string" ? r.style : "",
  };
}

export function hasCriteria(brief: Brief): boolean {
  return (
    brief.name.trim() !== "" ||
    brief.positions.length > 0 ||
    brief.ageMin !== "" ||
    brief.ageMax !== "" ||
    brief.ovrMin !== "" ||
    brief.ovrMax !== "" ||
    brief.league !== "all" ||
    brief.nation !== "" ||
    brief.freeOnly ||
    brief.foot !== "any" ||
    Object.keys(brief.attrs).length > 0 ||
    brief.style !== ""
  );
}

function storageKey(prefix: string): string | null {
  const saveId = getCurrentSaveId();
  return saveId ? `${prefix}${saveId}` : null;
}

function readJson(prefix: string): unknown {
  if (typeof window === "undefined") return null;
  const key = storageKey(prefix);
  if (!key) return null;
  try {
    return JSON.parse(window.localStorage.getItem(key) || "null");
  } catch {
    return null;
  }
}

function writeJson(prefix: string, value: unknown): void {
  if (typeof window === "undefined") return;
  const key = storageKey(prefix);
  if (!key) return;
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* solo es una preferencia */
  }
}

export function readDraft(): Brief {
  return sanitizeBrief(readJson(DRAFT_KEY));
}

export function writeDraft(brief: Brief): void {
  writeJson(DRAFT_KEY, brief);
}

export function readSearch(): SubmittedSearch | null {
  const raw = readJson(SEARCH_KEY) as Partial<SubmittedSearch> | null;
  if (!raw || typeof raw !== "object" || typeof raw.date !== "string") return null;
  const brief = sanitizeBrief(raw.brief);
  if (!hasCriteria(brief)) return null;
  return { brief, date: raw.date, id: typeof raw.id === "number" ? raw.id : 1 };
}

export function writeSearch(search: SubmittedSearch | null): void {
  writeJson(SEARCH_KEY, search);
}

/* ---------------- Descripción legible ---------------- */

function range(label: string, min: Num, max: Num, unitText = ""): string | null {
  if (min === "" && max === "") return null;
  if (min !== "" && max !== "") return `${label} ${min}–${max}${unitText}`;
  return min !== "" ? `${label} ${min}+${unitText}` : `${label} hasta ${max}${unitText}`;
}

/** Etiquetas del perfil: "DFC · LD", "18–23 años", "Ritmo 80+"… */
export function describeBrief(brief: Brief): string[] {
  const out: string[] = [];
  if (brief.name.trim()) out.push(`«${brief.name.trim()}»`);
  if (brief.positions.length) out.push(brief.positions.map((p) => POS_SHORT[p] ?? p).join(" · "));
  const age = range("", brief.ageMin, brief.ageMax, " años");
  if (age) out.push(age.trim());
  const ovr = range("Media", brief.ovrMin, brief.ovrMax);
  if (ovr) out.push(ovr);
  for (const key of ATTRIBUTE_KEYS) {
    const value = brief.attrs[key];
    if (value) out.push(`${ATTRIBUTE_LABELS[key]} ${value}+`);
  }
  if (brief.foot !== "any") out.push(brief.foot === "Left" ? "Zurdo" : "Diestro");
  if (brief.style) out.push(brief.style);
  if (brief.freeOnly) out.push("Agentes libres");
  if (brief.league !== "all") out.push(LEAGUES[brief.league]?.name ?? brief.league);
  if (brief.nation) out.push(brief.nation);
  return out;
}

/* ---------------- Búsqueda ---------------- */

export type Candidate = {
  p: FcPlayer;
  id: string;
  key: string;
  positions: PosCode[];
  ovr: number;
  age: number;
};

export function normalizeText(value: string): string {
  return value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLocaleLowerCase("es").trim();
}

export function buildCandidateIndex(players: FcPlayer[], rosterIds: string[]): Candidate[] {
  const roster = new Set(rosterIds);
  const out: Candidate[] = [];
  for (const p of players) {
    const id = String(p.ID);
    if (roster.has(id)) continue;
    out.push({
      p,
      id,
      key: normalizeText(p.Name ?? ""),
      positions: buildPositions(p.Position, p["Alternative positions"]),
      ovr: Number(p.OVR) || 0,
      age: Number(p.Age) || 0,
    });
  }
  return out;
}

export function matchBrief(index: Candidate[], brief: Brief): Candidate[] {
  const q = normalizeText(brief.name);
  const needsClub = brief.freeOnly || brief.league !== "all";
  const attrs = ATTRIBUTE_KEYS.filter((key) => brief.attrs[key]);
  return index.filter((item) => {
    if (q && !item.key.includes(q)) return false;
    if (brief.positions.length && !item.positions.some((pos) => brief.positions.includes(pos)))
      return false;
    if (brief.ageMin !== "" && item.age < brief.ageMin) return false;
    if (brief.ageMax !== "" && item.age > brief.ageMax) return false;
    if (brief.ovrMin !== "" && item.ovr < brief.ovrMin) return false;
    if (brief.ovrMax !== "" && item.ovr > brief.ovrMax) return false;
    if (brief.nation && (item.p.Nation ?? "") !== brief.nation) return false;
    for (const key of attrs) if ((Number(item.p[key]) || 0) < (brief.attrs[key] ?? 0)) return false;
    if (brief.foot !== "any" && preferredFootOf(item.p) !== brief.foot) return false;
    if (brief.style && !playStylesOf(item.p).some((s) => s.replace(/\+$/, "") === brief.style))
      return false;
    if (needsClub) {
      const club = resolveCurrentPlayerClub(item.id, item.p);
      if (brief.freeOnly && !club.isFreeAgent) return false;
      if (brief.league !== "all") {
        const leagueId =
          club.team?.league ?? (club.leagueName ? leagueIdFromName(club.leagueName) : "");
        if (leagueId !== brief.league) return false;
      }
    }
    return true;
  });
}

/** Estilos de juego disponibles (sin la variante "+"), por frecuencia. */
export function collectStyles(players: FcPlayer[]): string[] {
  const counts = new Map<string, number>();
  for (const p of players)
    for (const style of playStylesOf(p)) {
      const base = style.replace(/\+$/, "");
      counts.set(base, (counts.get(base) ?? 0) + 1);
    }
  return Array.from(counts.keys()).sort((a, b) => a.localeCompare(b, "es"));
}
