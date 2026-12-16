import playersData from "./playersData";
import { getClubBrandColors } from "./clubBrandColors";
import newClubMetaRaw from "./newClubMeta.json";
import { POOL_TEAMS, poolDivisionFor } from "@/lib/leagueFormats/poolClubs";

type NewClubMeta = { city?: string; short?: string; color?: string; secondaryColor?: string };
const NEW_CLUB_META = newClubMetaRaw as Record<string, NewClubMeta>;

export type LeagueId = "laliga" | "premier" | "seriea" | "bundesliga" | "ligue1" | string;

export type TeamLeagueContext = {
  /** Per-career club divisions; absent entries use the static Team.league. */
  teamLeagueOverrides?: Readonly<Record<string, string>> | null;
};

/**
 * Read-only adapter for legacy consumers that do not yet receive SaveGame explicitly.
 * The active career's overrides are registered by lib/store.ts on load/save; the
 * authoritative persisted source remains SaveGame.teamLeagueOverrides. This registry
 * never mutates TEAMS and can always be bypassed by passing an explicit context.
 */
let activeTeamLeagueOverrides: Readonly<Record<string, string>> | undefined;

export function setActiveTeamLeagueOverrides(
  overrides: Readonly<Record<string, string>> | null | undefined,
): void {
  activeTeamLeagueOverrides = overrides && Object.keys(overrides).length > 0 ? overrides : undefined;
}

function resolveTeamLeagueContext(context?: TeamLeagueContext): TeamLeagueContext | undefined {
  if (context !== undefined) return context;
  return activeTeamLeagueOverrides ? { teamLeagueOverrides: activeTeamLeagueOverrides } : undefined;
}

function withEffectiveLeague(team: Team, context?: TeamLeagueContext): Team {
  const overrides = resolveTeamLeagueContext(context)?.teamLeagueOverrides;
  const effectiveLeague = overrides?.[team.id];
  return effectiveLeague && effectiveLeague !== team.league ? { ...team, league: effectiveLeague } : team;
}

export type Team = {
  id: string;
  name: string;
  short: string;
  city: string;
  league: LeagueId;
  att: number;
  mid: number;
  def: number;
  stars: string[]; // mejores jugadores
  color: string; // color base
  secondaryColor?: string; // color de contraste para estadísticas/elementos bicolores
  category?: "Gigante" | "Aspirante" | "Modesto"; // clasificación del equipo
  budget?: number; // presupuesto inicial en millones €
};

const LEAGUE_TO_COUNTRY: Record<string, { country: string; flag: string }> = {
  "LALIGA EA SPORTS": { country: "España", flag: "🇪🇸" },
  "LALIGA HYPERMOTION": { country: "España", flag: "🇪🇸" },
  "Premier League": { country: "Inglaterra", flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿" },
  "EFL Championship": { country: "Inglaterra", flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿" },
  "EFL League One": { country: "Inglaterra", flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿" },
  "EFL League Two": { country: "Inglaterra", flag: "🏴󠁧󠁢󠁥󠁮󠁧󠁿" },
  "Serie A Enilive": { country: "Italia", flag: "🇮🇹" },
  "Serie BKT": { country: "Italia", flag: "🇮🇹" },
  // === GERMAN LEAGUES (strictly Germany/Alemania only) ===
  Bundesliga: { country: "Alemania", flag: "🇩🇪" },
  "Bundesliga 2": { country: "Alemania", flag: "🇩🇪" },
  "3. Liga": { country: "Alemania", flag: "🇩🇪" },
  // === FRENCH LEAGUES ===
  "Ligue 1 McDonald's": { country: "Francia", flag: "🇫🇷" },
  "Ligue 2 BKT": { country: "Francia", flag: "🇫🇷" },
  "2. BUNDESLIGA": { country: "Alemania", flag: "🇩🇪" },
  "Liga Portugal": { country: "Portugal", flag: "🇵🇹" },
  "Primeira Liga": { country: "Portugal", flag: "🇵🇹" },
  "PRIMEIRA LIGA": { country: "Portugal", flag: "🇵🇹" },
  Eredivisie: { country: "Países Bajos", flag: "🇳🇱" },
  "Trendyol Süper Lig": { country: "Turquía", flag: "🇹🇷" },
  MLS: { country: "EE.UU.", flag: "🇺🇸" },
  LPF: { country: "Argentina", flag: "🇦🇷" },
  SUPERLIGA: { country: "Rumanía", flag: "🇷🇴" },
  "Scottish Prem": { country: "Escocia", flag: "🏴󠁧󠁢󠁳󠁣󠁴󠁿" },
  "Scottish Premiership": { country: "Escocia", flag: "🏴󠁧󠁢󠁳󠁣󠁴󠁿" },
  "1A Pro League": { country: "Bélgica", flag: "🇧🇪" },
  "BELGIAN PRO LEAGUE": { country: "Bélgica", flag: "🇧🇪" },
  "PKO BP Ekstraklasa": { country: "Polonia", flag: "🇵🇱" },
  "Ekstraklasa": { country: "Polonia", flag: "🇵🇱" },
  "Brack Super League": { country: "Suiza", flag: "🇨🇭" },
  "3F Superliga": { country: "Dinamarca", flag: "🇩🇰" },
  Allsvenskan: { country: "Suecia", flag: "🇸🇪" },
  Eliteserien: { country: "Noruega", flag: "🇳🇴" },
  "ROSHN Saudi League": { country: "Arabia Saudí", flag: "🇸🇦" },
  // === AUSTRIAN LEAGUE (strictly separate from German Bundesliga) ===
  "Ö. Bundesliga": { country: "Austria", flag: "🇦🇹" },
  // === LIGAS NUEVAS (19) ===
  "Hellas Liga": { country: "Grecia", flag: "🇬🇷" },
  "HELLENIC SUPER LEAGUE": { country: "Grecia", flag: "🇬🇷" },
  "Brasileirão Série A": { country: "Brasil", flag: "🇧🇷" },
  "Liga do Brasil": { country: "Brasil", flag: "🇧🇷" },
  "Liga BBVA MX": { country: "México", flag: "🇲🇽" },
  "Liga BetPlay": { country: "Colombia", flag: "🇨🇴" },
  "Liga Colombia": { country: "Colombia", flag: "🇨🇴" },
  "Liga de Primera": { country: "Chile", flag: "🇨🇱" },
  LigaPro: { country: "Ecuador", flag: "🇪🇨" },
  "Primera División Uruguay": { country: "Uruguay", flag: "🇺🇾" },
  "División de Honor": { country: "Paraguay", flag: "🇵🇾" },
  "Česká Liga": { country: "Chequia", flag: "🇨🇿" },
  "Ukrayina Liha": { country: "Ucrania", flag: "🇺🇦" },
  "Liga Hrvatska": { country: "Croacia", flag: "🇭🇷" },
  "Liga Cyprus": { country: "Chipre", flag: "🇨🇾" },
  "Magyar Liga": { country: "Hungría", flag: "🇭🇺" },
  "SSE Airtricity Men's Premier Division": { country: "Irlanda", flag: "🇮🇪" },
  "K League 1": { country: "Corea del Sur", flag: "🇰🇷" },
  "Chinese Super League": { country: "China", flag: "🇨🇳" },
  CSL: { country: "China", flag: "🇨🇳" },
  "Isuzu UTE A League": { country: "Australia", flag: "🇦🇺" },
  "Indian Super League": { country: "India", flag: "🇮🇳" },
  ISL: { country: "India", flag: "🇮🇳" },
  "J1 League": { country: "Japón", flag: "🇯🇵" },
  // Clubes invitados continentales (sin liga doméstica jugable)
  "Thailand League": { country: "Tailandia", flag: "🇹🇭" },
  "United Emirates League": { country: "EAU", flag: "🇦🇪" },
};

const LEAGUE_NAME_TO_ID: Record<string, string> = {
  "LALIGA EA SPORTS": "laliga",
  "Premier League": "premier",
  "Serie A Enilive": "seriea",
  Bundesliga: "bundesliga",
  "Ligue 1 McDonald's": "ligue1",
  "LALIGA HYPERMOTION": "laliga2",
  "Trendyol Süper Lig": "trendyolsperlig",
  "Scottish Premiership": "scottish",
  "Ekstraklasa": "ekstraklasa",
  "PKO BP Ekstraklasa": "ekstraklasa",
  "3F Superliga": "3fsuperliga",
  "BELGIAN PRO LEAGUE": "1aproleague",
  "Primeira Liga": "ligaportugal",
  "PRIMEIRA LIGA": "ligaportugal",
  "2. BUNDESLIGA": "bundesliga2",
  "EFL Championship": "championship",
  "EFL League One": "leagueone",
  "EFL League Two": "leaguetwo",
  "Serie BKT": "serieb",
  "Bundesliga 2": "bundesliga2",
  "3. Liga": "liga3",
  "Ligue 2 BKT": "ligue2",
  "Liga Portugal": "ligaportugal",
  Eredivisie: "eredivisie",
  "Scottish Prem": "scottish",
  // === AUSTRIAN LEAGUE (strictly separate from German Bundesliga) ===
  "Ö. Bundesliga": "austrianbundesliga",
  // === LIGAS NUEVAS (19) ===
  "Hellas Liga": "hellasliga",
  "HELLENIC SUPER LEAGUE": "hellasliga",
  "Brasileirão Série A": "brasileirao",
  "Liga do Brasil": "brasileirao",
  "Liga BBVA MX": "ligabbvamx",
  "Liga BetPlay": "ligabetplay",
  "Liga Colombia": "ligabetplay",
  "Liga de Primera": "chileprimera",
  LigaPro: "ligaproecuador",
  "Primera División Uruguay": "uruguayprimera",
  "División de Honor": "paraguayprimera",
  "Česká Liga": "ceskaliga",
  "Ukrayina Liha": "ukrayinaliha",
  "Liga Hrvatska": "ligahrvatska",
  "Liga Cyprus": "ligacyprus",
  "Magyar Liga": "magyarliga",
  "SSE Airtricity Men's Premier Division": "sseairtricitypd",
  "K League 1": "kleague1",
  "Chinese Super League": "csl",
  CSL: "csl",
  "Isuzu UTE A League": "aleague",
  "Indian Super League": "isl",
  ISL: "isl",
  "J1 League": "j1league",
  // Clubes invitados sudamericanos (sin liga doméstica jugable)
  "Liga 1 Perú": "liga1peru",
  "División Profesional Bolivia": "divisionprofesionalbolivia",
  "Liga FUTVE": "ligafutve",
  "Thailand League": "thailandleague",
  "United Emirates League": "unitedemiratesleague",
};

function normalizeLeagueLabel(value: string): string {
  return String(value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

const NORMALIZED_LEAGUE_NAME_TO_ID: Record<string, string> = Object.fromEntries(
  Object.entries(LEAGUE_NAME_TO_ID).map(([name, id]) => [normalizeLeagueLabel(name), id]),
);
const NORMALIZED_LEAGUE_TO_COUNTRY: Record<string, { country: string; flag: string }> = Object.fromEntries(
  Object.entries(LEAGUE_TO_COUNTRY).map(([name, mapping]) => [normalizeLeagueLabel(name), mapping]),
);

// Excluded leagues (not loaded into the game)
export const EXCLUDED_LEAGUES = new Set<string>([
  "unitedemiratesleague", // EAU (sin liga doméstica jugable)
  "uaeproleague",
  "libertadores", // competición continental, no liga doméstica
  "sudamericana",
  "conmebollibertadores",
  "conmebolsudamericana",
  "ligaazerbaijan", // Azerbaiyán
  "finnliiga", // Finlandia
  "thailandleague", // Tailandia
  "ligabulgaria", // Bulgaria
  "metropolitandivision", // etiqueta duplicada de la liga danesa en el dataset
  "freeagents",
  "cssl",
  // Ligas domésticas de clubes invitados sudamericanos (Perú/Bolivia/Venezuela):
  // sus clubes existen para Libertadores/Sudamericana, sin liga jugable propia.
  "liga1peru",
  "divisionprofesionalbolivia",
  "ligafutve",
]);

export function leagueIdFromName(leagueName: string): string {
  return LEAGUE_NAME_TO_ID[leagueName] ?? NORMALIZED_LEAGUE_NAME_TO_ID[normalizeLeagueLabel(leagueName)] ?? leagueName.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function extractLeaguesFromJSON(): Record<
  string,
  { id: string; name: string; country: string; flag: string }
> {
  const leagues: Record<string, { id: string; name: string; country: string; flag: string }> = {};
  const dataArray = Array.isArray(playersData) ? playersData : [];
  const seen = new Set<string>();

  dataArray.forEach((p: any) => {
    const leagueName = p.League;
    if (!leagueName || seen.has(leagueName)) return;
    seen.add(leagueName);

    const id = leagueIdFromName(leagueName);

    // Skip excluded leagues - they should not appear in the menu
    if (EXCLUDED_LEAGUES.has(id)) return;

    // Only include leagues that are properly mapped in LEAGUE_TO_COUNTRY
    const mapping = LEAGUE_TO_COUNTRY[leagueName] ?? NORMALIZED_LEAGUE_TO_COUNTRY[normalizeLeagueLabel(leagueName)];
    if (!mapping) return; // Skip unmapped leagues
    // Labels with different casing/legacy names can map to the same canonical league.
    if (leagues[id]) return;

    leagues[id] = { id, name: leagueName, country: mapping.country, flag: mapping.flag };
  });

  return leagues;
}

export const LEAGUES = extractLeaguesFromJSON();

export type LeagueEntry = { id: string; name: string; country: string; flag: string };

export const LEAGUES_BY_COUNTRY: Record<string, LeagueEntry[]> = Object.values(LEAGUES).reduce(
  (acc, lg) => {
    if (!acc[lg.country]) acc[lg.country] = [];
    acc[lg.country].push(lg);
    return acc;
  },
  {} as Record<string, LeagueEntry[]>,
);

/** Returns the canonical primary league id for a country (the one that "owns" the cup). */
export function getPrimaryLeagueForCountry(country: string): LeagueId | undefined {
  return LEAGUES_BY_COUNTRY[country]?.[0]?.id as LeagueId | undefined;
}

// 1. Cargamos la base estática original de 96 equipos para mantener la compatibilidad de rutas de Lovable
export const TEAMS: Team[] = [
  // ===== LALIGA EA SPORTS (20 equipos) =====
  {
    id: "rma",
    name: "Real Madrid",
    short: "RMA",
    city: "Madrid",
    league: "laliga",
    att: 92,
    mid: 90,
    def: 88,
    stars: ["Mbappé", "Bellingham", "Vinicius Jr."],
    color: "#FFFFFF",
  },
  {
    id: "bar",
    name: "FC Barcelona",
    short: "BAR",
    city: "Barcelona",
    league: "laliga",
    att: 90,
    mid: 88,
    def: 84,
    stars: ["Lamine Yamal", "Pedri", "Lewandowski"],
    color: "#A50044",
  },
  {
    id: "atm",
    name: "Atlético de Madrid",
    short: "ATM",
    city: "Madrid",
    league: "laliga",
    att: 85,
    mid: 84,
    def: 87,
    stars: ["Griezmann", "Julián Álvarez", "Oblak"],
    color: "#CB3524",
  },
  {
    id: "ath",
    name: "Athletic Club",
    short: "ATH",
    city: "Bilbao",
    league: "laliga",
    att: 80,
    mid: 79,
    def: 81,
    stars: ["Nico Williams", "Iñaki Williams"],
    color: "#EE2523",
  },
  {
    id: "rso",
    name: "Real Sociedad",
    short: "RSO",
    city: "San Sebastián",
    league: "laliga",
    att: 78,
    mid: 79,
    def: 78,
    stars: ["Take Kubo", "Oyarzabal"],
    color: "#0067B1",
  },
  {
    id: "bet",
    name: "Real Betis",
    short: "BET",
    city: "Sevilla",
    league: "laliga",
    att: 77,
    mid: 77,
    def: 75,
    stars: ["Isco", "Antony"],
    color: "#00954C",
  },
  {
    id: "vil",
    name: "Villarreal CF",
    short: "VIL",
    city: "Villarreal",
    league: "laliga",
    att: 78,
    mid: 77,
    def: 76,
    stars: ["Yeremy Pino", "Barry"],
    color: "#FFE667",
  },
  {
    id: "val",
    name: "Valencia CF",
    short: "VAL",
    city: "Valencia",
    league: "laliga",
    att: 73,
    mid: 72,
    def: 73,
    stars: ["Diego López"],
    color: "#F18E00",
  },
  {
    id: "sev",
    name: "Sevilla FC",
    short: "SEV",
    city: "Sevilla",
    league: "laliga",
    att: 74,
    mid: 73,
    def: 74,
    stars: ["En-Nesyri", "Ocampos"],
    color: "#D40009",
  },
  {
    id: "cel",
    name: "Celta",
    short: "CEL",
    city: "Vigo",
    league: "laliga",
    att: 75,
    mid: 74,
    def: 72,
    stars: ["Iago Aspas"],
    color: "#8AC3EE",
  },
  {
    id: "gir",
    name: "Girona FC",
    short: "GIR",
    city: "Girona",
    league: "laliga2",
    att: 76,
    mid: 75,
    def: 73,
    stars: ["Tsygankov"],
    color: "#CD2229",
  },
  {
    id: "mll",
    name: "RCD Mallorca",
    short: "MLL",
    city: "Palma",
    league: "laliga2",
    att: 70,
    mid: 71,
    def: 74,
    stars: ["Muriqi"],
    color: "#E20613",
  },
  {
    id: "rayo",
    name: "Rayo Vallecano",
    short: "RAY",
    city: "Madrid",
    league: "laliga",
    att: 72,
    mid: 73,
    def: 72,
    stars: ["Isi Palazón"],
    color: "#E53027",
  },
  {
    id: "osa",
    name: "CA Osasuna",
    short: "OSA",
    city: "Pamplona",
    league: "laliga",
    att: 71,
    mid: 72,
    def: 73,
    stars: ["Budimir"],
    color: "#D91A21",
  },
  {
    id: "get",
    name: "Getafe CF",
    short: "GET",
    city: "Getafe",
    league: "laliga",
    att: 70,
    mid: 71,
    def: 74,
    stars: ["Mayoral"],
    color: "#005999",
  },
  {
    id: "ala",
    name: "D. Alavés",
    short: "ALA",
    city: "Vitoria",
    league: "laliga",
    att: 68,
    mid: 69,
    def: 71,
    stars: ["Kike García"],
    color: "#0F2F8C",
  },
  {
    id: "elc",
    name: "Elche CF",
    short: "ELC",
    city: "Elche",
    league: "laliga",
    att: 69,
    mid: 70,
    def: 70,
    stars: ["Mourad"],
    color: "#007FC4",
  },
  {
    id: "esp",
    name: "RCD Espanyol",
    short: "ESP",
    city: "Barcelona",
    league: "laliga",
    att: 69,
    mid: 70,
    def: 70,
    stars: ["Joselu"],
    color: "#007FC4",
  },
  {
    id: "lev",
    name: "Levante UD",
    short: "LEV",
    city: "Valencia",
    league: "laliga",
    att: 68,
    mid: 69,
    def: 69,
    stars: ["Brugué"],
    color: "#B5142C",
  },
  {
    id: "ovi",
    name: "R. Oviedo",
    short: "OVI",
    city: "Oviedo",
    league: "laliga2",
    att: 71,
    mid: 72,
    def: 72,
    stars: ["Santi Cazorla"],
    color: "#0058A3",
  },

  // ===== LALIGA HYPERMOTION (22 equipos según JSON) =====
  {
    id: "lpa",
    name: "UD Las Palmas",
    short: "LPA",
    city: "Las Palmas",
    league: "laliga2",
    att: 70,
    mid: 71,
    def: 70,
    stars: ["Munir"],
    color: "#FFE000",
  },
  {
    id: "leg",
    name: "CD Leganés",
    short: "LEG",
    city: "Leganés",
    league: "laliga2",
    att: 66,
    mid: 67,
    def: 68,
    stars: ["Sergi González"],
    color: "#0043A8",
  },
  {
    id: "racing",
    name: "R. Racing Club",
    short: "RAC",
    city: "Santander",
    league: "laliga",
    att: 65,
    mid: 66,
    def: 65,
    stars: ["Marco Camus"],
    color: "#008747",
  },
  
  
  {
    id: "alb",
    name: "Albacete BP",
    short: "ALB",
    city: "Albacete",
    league: "laliga2",
    att: 63,
    mid: 64,
    def: 63,
    stars: ["Juanma"],
    color: "#000000",
  },
  {
    id: "burgos",
    name: "Burgos CF",
    short: "BUR",
    city: "Burgos",
    league: "laliga2",
    att: 62,
    mid: 63,
    def: 65,
    stars: ["Curro Sánchez"],
    color: "#FFFFFF",
  },
  {
    id: "eibar",
    name: "SD Eibar",
    short: "EIB",
    city: "Eibar",
    league: "laliga2",
    att: 67,
    mid: 67,
    def: 67,
    stars: ["Ager Aketxe"],
    color: "#A21218",
  },
  {
    id: "grana",
    name: "Granada CF",
    short: "GRA",
    city: "Granada",
    league: "laliga2",
    att: 66,
    mid: 66,
    def: 66,
    stars: ["Lucas Boyé"],
    color: "#C8102E",
  },
  {
    id: "sporting",
    name: "R. Sporting",
    short: "SPO",
    city: "Gijón",
    league: "laliga2",
    att: 66,
    mid: 67,
    def: 66,
    stars: ["Gaspar"],
    color: "#FF0000",
  },
  
  {
    id: "castellon",
    name: "CD Castellón",
    short: "CAS",
    city: "Castellón",
    league: "laliga2",
    att: 62,
    mid: 63,
    def: 63,
    stars: ["Marc Mateu"],
    color: "#FFD700",
  },
  {
    id: "depor",
    name: "RC Deportivo",
    short: "DEP",
    city: "La Coruña",
    league: "laliga",
    att: 64,
    mid: 65,
    def: 65,
    stars: ["Yeremay"],
    color: "#FFFFFF",
  },
  {
    id: "malaga",
    name: "Málaga CF",
    short: "MLG",
    city: "Málaga",
    // Málaga debe figurar en Primera en el catálogo de selección.
    // Los datos de jugadores conservan su liga de origen y no reasignan el club.
    league: "laliga",
    att: 63,
    mid: 64,
    def: 64,
    stars: ["Antonio Cordero"],
    color: "#7CFC00",
  },
  {
    id: "cordoba",
    name: "Córdoba CF",
    short: "COR",
    city: "Córdoba",
    league: "laliga2",
    att: 64,
    mid: 65,
    def: 64,
    stars: ["Antonio Casas"],
    color: "#FFFFFF",
  },
  {
    id: "valladolid",
    name: "R. Valladolid CF",
    short: "VAD",
    city: "Valladolid",
    league: "laliga2",
    att: 65,
    mid: 66,
    def: 65,
    stars: ["Víctor Meseguer"],
    color: "#7B1F3E",
  },
  {
    id: "cadiz",
    name: "Cádiz CF",
    short: "CAD",
    city: "Cádiz",
    league: "laliga2",
    att: 65,
    mid: 66,
    def: 66,
    stars: ["Chris Ramos"],
    color: "#FDF200",
  },
  {
    id: "almeria",
    name: "UD Almería",
    short: "ALM",
    city: "Almería",
    league: "laliga2",
    att: 66,
    mid: 66,
    def: 65,
    stars: ["Luis Suárez"],
    color: "#FF0000",
  },
  {
    id: "ceuta",
    name: "AD Ceuta FC",
    short: "CEU",
    city: "Ceuta",
    league: "laliga2",
    att: 62,
    mid: 63,
    def: 63,
    stars: ["Rodri"],
    color: "#0000FF",
  },
  {
    id: "andorra",
    name: "FC Andorra",
    short: "AND",
    city: "Andorra",
    league: "laliga2",
    att: 63,
    mid: 64,
    def: 64,
    stars: ["Martí"],
    color: "#800080",
  },
  
  {
    id: "rsb",
    name: "Real Sociedad B",
    short: "RSB",
    city: "San Sebastián",
    league: "laliga2",
    att: 61,
    mid: 62,
    def: 62,
    stars: ["Jon Ander"],
    color: "#0067B1",
  },

  // ===== PREMIER LEAGUE =====
  {
    id: "mci",
    name: "Manchester City",
    short: "MCI",
    city: "Manchester",
    league: "premier",
    att: 92,
    mid: 91,
    def: 88,
    stars: ["Haaland", "De Bruyne", "Rodri"],
    color: "#6CABDD",
  },
  {
    id: "liv",
    name: "Liverpool",
    short: "LIV",
    city: "Liverpool",
    league: "premier",
    att: 90,
    mid: 88,
    def: 86,
    stars: ["Salah", "Van Dijk", "Szoboszlai"],
    color: "#C8102E",
  },
  {
    id: "ars",
    name: "Arsenal",
    short: "ARS",
    city: "Londres",
    league: "premier",
    att: 88,
    mid: 88,
    def: 87,
    stars: ["Saka", "Ødegaard", "Saliba"],
    color: "#EF0107",
  },
  {
    id: "che",
    name: "Chelsea",
    short: "CHE",
    city: "Londres",
    league: "premier",
    att: 85,
    mid: 84,
    def: 83,
    stars: ["Palmer", "Caicedo"],
    color: "#034694",
  },
  {
    id: "tot",
    name: "Spurs",
    short: "TOT",
    city: "Londres",
    league: "premier",
    att: 84,
    mid: 82,
    def: 79,
    stars: ["Son", "Maddison"],
    color: "#132257",
  },
  {
    id: "mun",
    name: "Man Utd",
    short: "MUN",
    city: "Manchester",
    league: "premier",
    att: 83,
    mid: 82,
    def: 80,
    stars: ["Bruno Fernandes", "Garnacho"],
    color: "#DA291C",
  },
  {
    id: "new",
    name: "Newcastle Utd",
    short: "NEW",
    city: "Newcastle",
    league: "premier",
    att: 82,
    mid: 82,
    def: 83,
    stars: ["Isak", "Bruno G."],
    color: "#241F20",
  },
  {
    id: "avl",
    name: "Aston Villa",
    short: "AVL",
    city: "Birmingham",
    league: "premier",
    att: 81,
    mid: 81,
    def: 80,
    stars: ["Watkins", "McGinn"],
    color: "#670E36",
  },
  {
    id: "bri",
    name: "Brighton",
    short: "BRI",
    city: "Brighton",
    league: "premier",
    att: 79,
    mid: 80,
    def: 77,
    stars: ["Mitoma", "João Pedro"],
    color: "#0057B8",
  },
  
  {
    id: "cry",
    name: "Crystal Palace",
    short: "CRY",
    city: "Londres",
    league: "premier",
    att: 76,
    mid: 76,
    def: 76,
    stars: ["Eze", "Mateta"],
    color: "#1B458F",
  },
  {
    id: "ful",
    name: "Fulham",
    short: "FUL",
    city: "Londres",
    league: "premier",
    att: 75,
    mid: 76,
    def: 75,
    stars: ["Iwobi"],
    color: "#000000",
  },
  {
    id: "bou",
    name: "AFC Bournemouth",
    short: "BOU",
    city: "Bournemouth",
    league: "premier",
    att: 75,
    mid: 74,
    def: 74,
    stars: ["Semenyo"],
    color: "#DA020E",
  },
  {
    id: "bre",
    name: "Brentford",
    short: "BRE",
    city: "Londres",
    league: "premier",
    att: 74,
    mid: 74,
    def: 74,
    stars: ["Mbeumo"],
    color: "#E30613",
  },
  {
    id: "not",
    name: "Nott'm Forest",
    short: "NOT",
    city: "Nottingham",
    league: "premier",
    att: 76,
    mid: 75,
    def: 76,
    stars: ["Wood", "Gibbs-White"],
    color: "#DD0000",
  },
  {
    id: "eve",
    name: "Everton",
    short: "EVE",
    city: "Liverpool",
    league: "premier",
    att: 72,
    mid: 73,
    def: 76,
    stars: ["Calvert-Lewin"],
    color: "#003399",
  },
  
  {
    id: "lee",
    name: "Leeds United",
    short: "LEE",
    city: "Leeds",
    league: "premier",
    att: 72,
    mid: 73,
    def: 72,
    stars: ["Piroe"],
    color: "#FFCD00",
  },
  
  {
    id: "sun",
    name: "Sunderland",
    short: "SUN",
    city: "Sunderland",
    league: "premier",
    att: 70,
    mid: 71,
    def: 71,
    stars: ["Mayenda"],
    color: "#EB172B",
  },

  // ===== SERIE A =====
  {
    id: "int",
    name: "Lombardia FC",
    short: "INT",
    city: "Milán",
    league: "seriea",
    att: 89,
    mid: 87,
    def: 87,
    stars: ["Lautaro", "Thuram", "Barella"],
    color: "#0068A8",
  },
  {
    id: "nap",
    name: "SSC Napoli",
    short: "NAP",
    city: "Nápoles",
    league: "seriea",
    att: 87,
    mid: 86,
    def: 84,
    stars: ["Lukaku", "McTominay", "Kvara"],
    color: "#12A0D7",
  },
  {
    id: "juv",
    name: "Juventus",
    short: "JUV",
    city: "Turín",
    league: "seriea",
    att: 85,
    mid: 84,
    def: 86,
    stars: ["Vlahović", "Yıldız"],
    color: "#000000",
  },
  {
    id: "mil",
    name: "Milano FC",
    short: "MIL",
    city: "Milán",
    league: "seriea",
    att: 85,
    mid: 83,
    def: 82,
    stars: ["Leão", "Pulisic"],
    color: "#FB090B",
  },
  {
    id: "rom",
    name: "AS Roma",
    short: "ROM",
    city: "Roma",
    league: "seriea",
    att: 82,
    mid: 82,
    def: 82,
    stars: ["Dybala", "Pellegrini"],
    color: "#8E1F2F",
  },
  {
    id: "laz",
    name: "Latium",
    short: "LAZ",
    city: "Roma",
    league: "seriea",
    att: 80,
    mid: 81,
    def: 80,
    stars: ["Castellanos", "Zaccagni"],
    color: "#87CEEB",
  },
  {
    id: "ata",
    name: "Bergamo Calcio",
    short: "ATA",
    city: "Bérgamo",
    league: "seriea",
    att: 84,
    mid: 82,
    def: 81,
    stars: ["Lookman", "Retegui"],
    color: "#1A5DAA",
  },
  {
    id: "fio",
    name: "Fiorentina",
    short: "FIO",
    city: "Florencia",
    league: "seriea",
    att: 78,
    mid: 78,
    def: 78,
    stars: ["Kean"],
    color: "#4B2682",
  },
  {
    id: "bol",
    name: "Bologna",
    short: "BOL",
    city: "Bolonia",
    league: "seriea",
    att: 78,
    mid: 78,
    def: 79,
    stars: ["Orsolini"],
    color: "#94262F",
  },
  {
    id: "tor",
    name: "Torino",
    short: "TOR",
    city: "Turín",
    league: "seriea",
    att: 74,
    mid: 75,
    def: 76,
    stars: ["Zapata"],
    color: "#8B1A1A",
  },
  {
    id: "udi",
    name: "Udinese",
    short: "UDI",
    city: "Udine",
    league: "seriea",
    att: 73,
    mid: 74,
    def: 75,
    stars: ["Lucca"],
    color: "#000000",
  },
  {
    id: "gen",
    name: "Genoa",
    short: "GEN",
    city: "Génova",
    league: "seriea",
    att: 72,
    mid: 73,
    def: 73,
    stars: ["Pinamonti"],
    color: "#C8102E",
  },
  
  {
    id: "cag",
    name: "Cagliari",
    short: "CAG",
    city: "Cagliari",
    league: "seriea",
    att: 71,
    mid: 71,
    def: 72,
    stars: ["Piccoli"],
    color: "#B4001F",
  },
  {
    id: "par",
    name: "Parma",
    short: "PAR",
    city: "Parma",
    league: "seriea",
    att: 72,
    mid: 72,
    def: 72,
    stars: ["Bonny"],
    color: "#FFE600",
  },
  {
    id: "lec",
    name: "Lecce",
    short: "LEC",
    city: "Lecce",
    league: "seriea",
    att: 69,
    mid: 70,
    def: 71,
    stars: ["Krstović"],
    color: "#E30613",
  },
  {
    id: "com",
    name: "Como",
    short: "COM",
    city: "Como",
    league: "seriea",
    att: 74,
    mid: 74,
    def: 73,
    stars: ["Nico Paz"],
    color: "#0E2B7C",
  },
  {
    id: "sas",
    name: "Sassuolo",
    short: "SAS",
    city: "Sassuolo",
    league: "seriea",
    att: 73,
    mid: 72,
    def: 71,
    stars: ["Berardi"],
    color: "#00713B",
  },

  // ===== BUNDESLIGA =====
  {
    id: "bay",
    name: "FC Bayern München",
    short: "BAY",
    city: "Múnich",
    league: "bundesliga",
    att: 91,
    mid: 89,
    def: 86,
    stars: ["Kane", "Musiala", "Olise"],
    color: "#DC052D",
  },
  {
    id: "bvb",
    name: "Borussia Dortmund",
    short: "BVB",
    city: "Dortmund",
    league: "bundesliga",
    att: 85,
    mid: 84,
    def: 82,
    stars: ["Adeyemi", "Guirassy"],
    color: "#FDE100",
  },
  {
    id: "rbl",
    name: "RB Leipzig",
    short: "RBL",
    city: "Leipzig",
    league: "bundesliga",
    att: 84,
    mid: 84,
    def: 83,
    stars: ["Openda", "Šeško"],
    color: "#DD0741",
  },
  {
    id: "lev2",
    name: "Leverkusen",
    short: "B04",
    city: "Leverkusen",
    league: "bundesliga",
    att: 87,
    mid: 86,
    def: 85,
    stars: ["Wirtz", "Boniface"],
    color: "#E32221",
  },
  {
    id: "stu",
    name: "VfB Stuttgart",
    short: "STU",
    city: "Stuttgart",
    league: "bundesliga",
    att: 81,
    mid: 81,
    def: 80,
    stars: ["Undav", "Demirović"],
    color: "#E32219",
  },
  {
    id: "ein",
    name: "Frankfurt",
    short: "SGE",
    city: "Frankfurt",
    league: "bundesliga",
    att: 82,
    mid: 81,
    def: 79,
    stars: ["Ekitiké", "Marmoush"],
    color: "#E1000F",
  },
  {
    id: "hof",
    name: "TSG Hoffenheim",
    short: "TSG",
    city: "Sinsheim",
    league: "bundesliga",
    att: 75,
    mid: 75,
    def: 74,
    stars: ["Kramarić"],
    color: "#1961B5",
  },
  
  {
    id: "bre2",
    name: "SV Werder Bremen",
    short: "SVW",
    city: "Bremen",
    league: "bundesliga",
    att: 73,
    mid: 74,
    def: 75,
    stars: ["Ducksch"],
    color: "#1D9053",
  },
  {
    id: "fre",
    name: "SC Freiburg",
    short: "SCF",
    city: "Friburgo",
    league: "bundesliga",
    att: 75,
    mid: 76,
    def: 77,
    stars: ["Grifo"],
    color: "#E2231A",
  },
  {
    id: "mai",
    name: "1. FSV Mainz 05",
    short: "M05",
    city: "Maguncia",
    league: "bundesliga",
    att: 74,
    mid: 75,
    def: 76,
    stars: ["Burkardt"],
    color: "#C3141E",
  },
  {
    id: "bmg",
    name: "M'gladbach",
    short: "BMG",
    city: "Mönchengladbach",
    league: "bundesliga",
    att: 73,
    mid: 73,
    def: 73,
    stars: ["Honorat"],
    color: "#000000",
  },
  {
    id: "fcu",
    name: "Union Berlin",
    short: "FCU",
    city: "Berlín",
    league: "bundesliga",
    att: 72,
    mid: 73,
    def: 76,
    stars: ["Hollerbach"],
    color: "#EB1923",
  },
  {
    id: "fca",
    name: "FC Augsburg",
    short: "FCA",
    city: "Augsburgo",
    league: "bundesliga",
    att: 71,
    mid: 72,
    def: 73,
    stars: ["Tietz"],
    color: "#BA3733",
  },
  
  {
    id: "ham",
    name: "Hamburger SV",
    short: "HSV",
    city: "Hamburgo",
    league: "bundesliga",
    att: 72,
    mid: 72,
    def: 71,
    stars: ["Glatzel"],
    color: "#0F1F4B",
  },
  {
    id: "koe",
    name: "1. FC Köln",
    short: "KOE",
    city: "Colonia",
    league: "bundesliga",
    att: 71,
    mid: 71,
    def: 70,
    stars: ["Kainz"],
    color: "#ED1C24",
  },
  

  // ===== LIGUE 1 =====
  {
    id: "psg",
    name: "Paris SG",
    short: "PSG",
    city: "París",
    league: "ligue1",
    att: 91,
    mid: 89,
    def: 85,
    stars: ["Dembélé", "Doué", "Kvara"],
    color: "#004170",
  },
  {
    id: "mar",
    name: "OM",
    short: "OM",
    city: "Marsella",
    league: "ligue1",
    att: 82,
    mid: 81,
    def: 80,
    stars: ["Aubameyang", "Greenwood"],
    color: "#2FAEE0",
  },
  {
    id: "mon",
    name: "AS Monaco",
    short: "ASM",
    city: "Mónaco",
    league: "ligue1",
    att: 82,
    mid: 81,
    def: 80,
    stars: ["Embolo", "Akliouche"],
    color: "#E1000F",
  },
  {
    id: "lyo",
    name: "OL",
    short: "OL",
    city: "Lyon",
    league: "ligue1",
    att: 80,
    mid: 79,
    def: 78,
    stars: ["Lacazette", "Cherki"],
    color: "#1D2A6C",
  },
  {
    id: "lil",
    name: "LOSC Lille",
    short: "LIL",
    city: "Lille",
    league: "ligue1",
    att: 80,
    mid: 79,
    def: 79,
    stars: ["David", "Cabella"],
    color: "#E20613",
  },
  {
    id: "nic",
    name: "OGC Nice",
    short: "NIC",
    city: "Niza",
    league: "ligue1",
    att: 77,
    mid: 78,
    def: 78,
    stars: ["Guessand"],
    color: "#E2001A",
  },
  {
    id: "ren",
    name: "Stade Rennais FC",
    short: "REN",
    city: "Rennes",
    league: "ligue1",
    att: 77,
    mid: 77,
    def: 76,
    stars: ["Kalimuendo"],
    color: "#E2001A",
  },
  {
    id: "str",
    name: "Strasbourg",
    short: "STR",
    city: "Estrasburgo",
    league: "ligue1",
    att: 76,
    mid: 76,
    def: 75,
    stars: ["Emegha"],
    color: "#0066B3",
  },
  {
    id: "rcl",
    name: "RC Lens",
    short: "RCL",
    city: "Lens",
    league: "ligue1",
    att: 76,
    mid: 76,
    def: 77,
    stars: ["Thomasson"],
    color: "#EFB810",
  },
  {
    id: "tou",
    name: "Toulouse FC",
    short: "TOU",
    city: "Toulouse",
    league: "ligue1",
    att: 73,
    mid: 74,
    def: 74,
    stars: ["Magri"],
    color: "#582C83",
  },
  
  {
    id: "bre3",
    name: "Stade Brestois 29",
    short: "BRE",
    city: "Brest",
    league: "ligue1",
    att: 74,
    mid: 74,
    def: 74,
    stars: ["Ajorque"],
    color: "#C8102E",
  },
  {
    id: "ang",
    name: "Angers SCO",
    short: "ANG",
    city: "Angers",
    league: "ligue1",
    att: 69,
    mid: 70,
    def: 71,
    stars: ["Lepaul"],
    color: "#000000",
  },
  {
    id: "hav",
    name: "Havre AC",
    short: "HAC",
    city: "Le Havre",
    league: "ligue1",
    att: 70,
    mid: 71,
    def: 72,
    stars: ["Soumaré"],
    color: "#00B0F0",
  },
  {
    id: "auxe",
    name: "AJ Auxerre",
    short: "AUX",
    city: "Auxerre",
    league: "ligue1",
    att: 71,
    mid: 71,
    def: 71,
    stars: ["Sinayoko"],
    color: "#0066B3",
  },
  
  {
    id: "par2",
    name: "Paris FC",
    short: "PFC",
    city: "París",
    league: "ligue1",
    att: 71,
    mid: 71,
    def: 71,
    stars: ["López"],
    color: "#0066B3",
  },
  {
    id: "loi",
    name: "FC Lorient",
    short: "FCL",
    city: "Lorient",
    league: "ligue1",
    att: 70,
    mid: 70,
    def: 70,
    stars: ["Bamba"],
    color: "#FF7F00",
  },

  // ===== Ascensos temporada 2025/26 (añadidos automáticamente) =====
  {
    id: "ce",
    name: "CD Eldense",
    short: "CDE",
    city: "CD Eldense",
    league: "laliga2",
    att: 66,
    mid: 67,
    def: 64,
    stars: ["Justin Smith", "Fidel", "Floris Smand"],
    color: "#1a1a2e",
  },
  {
    id: "ct",
    name: "CD Tenerife",
    short: "CDT",
    city: "CD Tenerife",
    league: "laliga2",
    att: 66,
    mid: 66,
    def: 66,
    stars: ["Mauro Pittón", "Enric Gallego", "Nacho Gil"],
    color: "#16213e",
  },
  {
    id: "cf",
    name: "Celta Fortuna",
    short: "CEL",
    city: "Celta Fortuna",
    league: "laliga2",
    att: 64,
    mid: 65,
    def: 65,
    stars: ["Hugo Burcio", "Joel López", "Coke Carrillo"],
    color: "#0f3460",
  },
  {
    id: "csf",
    name: "CE Sabadell FC",
    short: "CSF",
    city: "CE Sabadell FC",
    league: "laliga2",
    att: 66,
    mid: 70,
    def: 66,
    stars: ["Pere Pons", "Nicholas Gioacchini", "Pipa"],
    color: "#533483",
  },
  {
    id: "cc",
    name: "Coventry City",
    short: "COV",
    city: "Coventry City",
    league: "premier",
    att: 73,
    mid: 72,
    def: 72,
    stars: ["Carl Rushworth", "Matt Grimes", "Gustavo Hamer"],
    color: "#e94560",
  },
  {
    id: "hc",
    name: "Hull City",
    short: "HUL",
    city: "Hull City",
    league: "premier",
    att: 69,
    mid: 71,
    def: 71,
    stars: ["Konstantinos Tzolakis", "Hidemasa Morita", "Jack Butland"],
    color: "#2c3e50",
  },
  {
    id: "it",
    name: "Ipswich Town",
    short: "IPS",
    city: "Ipswich Town",
    league: "premier",
    att: 71,
    mid: 74,
    def: 74,
    stars: ["Daizen Maeda", "Saša Lukić", "Julio César Enciso"],
    color: "#8e44ad",
  },
  {
    id: "fro",
    name: "Frosinone",
    short: "FRO",
    city: "Frosinone",
    league: "seriea",
    att: 72,
    mid: 69,
    def: 68,
    stars: ["Romano Schmid", "Florian Grillitsch", "Giacomo Calò"],
    color: "#2980b9",
  },
  {
    id: "monz",
    name: "Monza",
    short: "MON",
    city: "Monza",
    league: "seriea",
    att: 71,
    mid: 69,
    def: 69,
    stars: ["Matteo Pessina", "Andrea Colpani", "Samuele Birindelli"],
    color: "#27ae60",
  },
  {
    id: "ven",
    name: "Venezia",
    short: "VEN",
    city: "Venezia",
    league: "seriea",
    att: 72,
    mid: 70,
    def: 69,
    stars: ["Albion Rrahmani", "Lorenzo Montipò", "Gianluca Busio"],
    color: "#e67e22",
  },
  {
    id: "fs0",
    name: "FC Schalke 04",
    short: "FCS",
    city: "FC Schalke 04",
    league: "bundesliga",
    att: 69,
    mid: 69,
    def: 69,
    stars: ["Robin Gosens", "Edin Džeko", "Loris Karius"],
    color: "#c0392b",
  },
  {
    id: "sp0",
    name: "SC Paderborn 07",
    short: "SCP",
    city: "SC Paderborn 07",
    league: "bundesliga",
    att: 66,
    mid: 69,
    def: 67,
    stars: ["Laurin Curda", "Raphael Obermair", "Felix Götze"],
    color: "#16a085",
  },
  {
    id: "se",
    name: "SV Elversberg",
    short: "SVE",
    city: "SV Elversberg",
    league: "bundesliga",
    att: 68,
    mid: 68,
    def: 68,
    stars: ["Lukas Petkov", "Noel Futkeu", "Luca Sirch"],
    color: "#1a1a2e",
  },
  {
    id: "eta",
    name: "ES Troyes AC",
    short: "ETA",
    city: "ES Troyes AC",
    league: "ligue1",
    att: 64,
    mid: 67,
    def: 66,
    stars: ["Junior Diaz", "Antoine Mille", "Adrien Monfray"],
    color: "#16213e",
  },
  {
    id: "lmf",
    name: "Le Mans FC",
    short: "LMF",
    city: "Le Mans FC",
    league: "ligue1",
    att: 69,
    mid: 65,
    def: 70,
    stars: ["Djibril Sidibé", "Billal Brahimi", "Torrente"],
    color: "#0f3460",
  },
];

// Normalizar la identidad cromática también en el catálogo estático para que
// cualquier pantalla que use TEAMS/teamById (mercado, centro, tácticas, etc.)
// reciba los colores del escudo y no una paleta heredada arbitraria.
for (const team of TEAMS) {
  const brand = getClubBrandColors(team.name);
  if (brand.known) {
    team.color = brand.primary;
    team.secondaryColor = brand.secondary;
  }
}

// Algunos participantes europeos proceden de ligas que no se cargan en el menú
// doméstico (por ejemplo la liga checa). Se incorporan SOLO si forman parte de
// Europa League / Conference League para que tengan plantilla real, sin crear
// una liga doméstica fantasma.
const EUROPEAN_EXTRA_TEAM_NAMES = new Set<string>([
  // Participantes reales 2026/27 de UCL/UEL/UECL sin liga doméstica jugable
  // en el juego: existen como invitados europeos con plantilla propia.
  "Sabah", "Slovan Bratislava", "Torreense", "Hapoel Be'er Sheva", "Celje", "Levski Sofia", "Ararat-Armenia", "Red Star Belgrade", "CSKA Sofia", "Kairat", "Kauno Žalgiris", "Egnatia", "Iberia 1999", "Borac Banja Luka", "Riga", "KuPS", "Lincoln Red Imps", "Inter Club d'Escaldes",
]);
// Clubes sudamericanos sin liga doméstica jugable (Perú/Bolivia/Venezuela):
// existen como equipos para Libertadores/Sudamericana, sin liga fantasma en el menú.
const CONTINENTAL_EXTRA_LEAGUE_IDS = new Set(["liga1peru", "divisionprofesionalbolivia", "ligafutve", "thailandleague", "unitedemiratesleague"]);

function generateDynamicTeams(): Team[] {
  const dataArray = Array.isArray(playersData) ? playersData : [];
  const staticTeamNames = new Set(TEAMS.map((t) => t.name.toLowerCase().replace(/[^a-z0-9]/g, "")));
  const staticLeagues = new Set(TEAMS.map((t) => t.league));

  const teamMap = new Map<string, { name: string; league: string; players: any[] }>();

  // First pass: collect all teams (excluding filtered leagues)
  for (const p of dataArray) {
    const leagueName = p.League;
    if (!leagueName) continue;
    const leagueId = leagueIdFromName(leagueName);
    const teamName = p.Team;
    if (!teamName) continue;
    const isEuropeanExtra = EUROPEAN_EXTRA_TEAM_NAMES.has(teamName) || CONTINENTAL_EXTRA_LEAGUE_IDS.has(leagueId);

    // Los equipos de las ligas principales ya definidos en TEAMS no se duplican.
    // Para los 3 clubes que solo necesitamos en Europa, sí permitimos crear la
    // ficha dinámica aunque su competición doméstica esté excluida del juego.
    if (staticLeagues.has(leagueId) && !isEuropeanExtra) continue;
    if (EXCLUDED_LEAGUES.has(leagueId) && !isEuropeanExtra) continue;

    const teamKey = teamName.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (staticTeamNames.has(teamKey)) continue;

    // Homónimos en ligas distintas (Nacional de Portugal vs Nacional de
    // Uruguay, Santos vs Santos Laguna...): la clave incluye la liga para
    // no mezclar plantillas; el id se desambigua más abajo si hace falta.
    const mapKey = `${leagueId}|${teamKey}`;
    if (!teamMap.has(mapKey)) {
      teamMap.set(mapKey, { name: teamName, league: leagueId, players: [] });
    }
    teamMap.get(mapKey)!.players.push(p);
  }

  // Filter out teams with fewer than 11 players (not a valid squad)
  const validTeams = Array.from(teamMap.entries()).filter(([_, data]) => data.players.length >= 11);

  // Filter out leagues with fewer than 2 teams
  const leagueCounts = new Map<string, number>();
  for (const [_, data] of validTeams) {
    leagueCounts.set(data.league, (leagueCounts.get(data.league) || 0) + 1);
  }
  const playableTeams = validTeams.filter(([_, data]) =>
    (leagueCounts.get(data.league) || 0) >= 2
    || CONTINENTAL_EXTRA_LEAGUE_IDS.has(data.league)
    || EUROPEAN_EXTRA_TEAM_NAMES.has(data.name));

  const usedIds = new Set<string>(TEAMS.map((t) => t.id.toLowerCase()));
  return playableTeams.map(([mapKey, data]) => {
    const key = mapKey.split("|")[1] ?? mapKey;
    // Id único y estable: el primer club con ese nombre conserva el id
    // simple; los homónimos de otras ligas llevan sufijo de liga.
    let teamId = key;
    if (usedIds.has(teamId)) teamId = `${key}${data.league}`;
    let suffix = 2;
    while (usedIds.has(teamId)) teamId = `${key}${data.league}${suffix++}`;
    usedIds.add(teamId);
    const brand = getClubBrandColors(data.name);
    const sorted = data.players.slice().sort((a, b) => (b.OVR || 70) - (a.OVR || 70));
    const top3 = sorted.slice(0, 3).map((p: any) => p.Name || "?");
    const avgOvr =
      sorted.length > 0
        ? Math.round(sorted.reduce((s: number, p: any) => s + (p.OVR || 70), 0) / sorted.length)
        : 70;
    const att =
      Math.round(
        sorted
          .filter((p: any) => ["ST", "CF", "LW", "RW", "LF", "RF", "CAM"].includes(p.Position))
          .reduce((s: number, p: any, _: number, arr: any[]) => s + (p.OVR || 70) / arr.length, 0),
      ) || avgOvr;
    const def =
      Math.round(
        sorted
          .filter((p: any) => ["CB", "LB", "RB", "LWB", "RWB"].includes(p.Position))
          .reduce((s: number, p: any, _: number, arr: any[]) => s + (p.OVR || 70) / arr.length, 0),
      ) || avgOvr;
    const mid =
      Math.round(
        sorted
          .filter((p: any) => ["CM", "CDM", "CAM", "LM", "RM"].includes(p.Position))
          .reduce((s: number, p: any, _: number, arr: any[]) => s + (p.OVR || 70) / arr.length, 0),
      ) || avgOvr;
    const meta = NEW_CLUB_META[`${data.league}|${key}`] ?? NEW_CLUB_META[key] ?? NEW_CLUB_META[data.name] ?? {};
    return {
      id: teamId,
      name: data.name,
      short: meta.short || data.name.replace(/[^A-Z]/g, "").slice(0, 3) || data.name.slice(0, 3).toUpperCase(),
      city: meta.city || data.name,
      league: data.league,
      att: Math.max(50, att || avgOvr),
      mid: Math.max(50, mid || avgOvr),
      def: Math.max(50, def || avgOvr),
      stars: top3,
      color: meta.color || brand.primary,
      secondaryColor: meta.secondaryColor || brand.secondary,
    };
  });
}


let _dynamicTeams: Team[] | null = null;
function getDynamicTeams(): Team[] {
  if (!_dynamicTeams) {
    try {
      _dynamicTeams = generateDynamicTeams() || [];
    } catch (err) {
      console.error("Error generating dynamic teams:", err);
      _dynamicTeams = [];
    }
  }
  return _dynamicTeams;
}

let _allTeamsMap: Map<string, Team> | null = null;
export function getAllTeams(context?: TeamLeagueContext): Team[] {
  const teams = [...TEAMS, ...getDynamicTeams()];
  // Reconciliar colores heredados de catálogos antiguos con la identidad
  // cromática del club. Los nombres no reconocidos mantienen su color base.
  for (const team of teams) {
    const brand = getClubBrandColors(team.name);
    if (brand.known) {
      team.color = brand.primary;
      team.secondaryColor = brand.secondary;
    }
  }
  const overrides = resolveTeamLeagueContext(context)?.teamLeagueOverrides;
  if (!overrides || Object.keys(overrides).length === 0) return teams;
  return teams.map((team) => withEffectiveLeague(team, { teamLeagueOverrides: overrides }));
}

/**
 * Clubes pool de segunda división (F2). No forman parte de `getAllTeams`
 * para no contaminar mercado, cantera ni el catálogo de clubes con equipos
 * sin plantilla completa; se resuelven por id (`teamById`/`findTeamById`),
 * aparecen en `teamsByLeague` cuando un override los asigna a una liga
 * jugable o a su división pool, y el motor de movimientos los incluye
 * explícitamente con `getAllTeamsIncludingPool`.
 */
export function getPoolTeams(context?: TeamLeagueContext): Team[] {
  const overrides = resolveTeamLeagueContext(context)?.teamLeagueOverrides;
  const pool = POOL_TEAMS as unknown as Team[];
  if (!overrides || Object.keys(overrides).length === 0) return pool.slice();
  return pool.map((team) => withEffectiveLeague(team, { teamLeagueOverrides: overrides }));
}

export function getAllTeamsIncludingPool(context?: TeamLeagueContext): Team[] {
  return [...getAllTeams(context), ...getPoolTeams(context)];
}

/** Nombre visible de una liga jugable o de una división pool simulada. */
export function leagueDisplayName(leagueId: string | undefined | null): string {
  if (!leagueId) return "Liga";
  const league = LEAGUES[leagueId];
  if (league) return league.name;
  if (leagueId.startsWith("pool-")) {
    const division = poolDivisionFor(leagueId.slice("pool-".length));
    if (division) return division.divisionName;
  }
  return leagueId;
}

/** País de una liga jugable o de una división pool simulada. */
export function leagueCountry(leagueId: string | undefined | null): string | undefined {
  if (!leagueId) return undefined;
  const league = LEAGUES[leagueId];
  if (league) return league.country;
  if (leagueId.startsWith("pool-")) {
    return poolDivisionFor(leagueId.slice("pool-".length))?.country;
  }
  return undefined;
}

function getTeamsMap(): Map<string, Team> {
  if (!_allTeamsMap) {
    _allTeamsMap = new Map();
    for (const t of TEAMS) _allTeamsMap.set(t.id.toLowerCase(), t);
    for (const t of getDynamicTeams()) _allTeamsMap.set(t.id.toLowerCase(), t);
    for (const t of POOL_TEAMS) _allTeamsMap.set(t.id.toLowerCase(), t as unknown as Team);
  }
  return _allTeamsMap;
}

/** Lookup exacto por ID; a diferencia de teamById, no usa un equipo de respaldo. */
export function findTeamById(id: string, context?: TeamLeagueContext): Team | null {
  const normalized = String(id ?? "").toLowerCase().trim();
  const team = normalized ? getTeamsMap().get(normalized) ?? null : null;
  return team ? withEffectiveLeague(team, context) : null;
}

export function normalizeTeamLookup(value: string): string {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

const TEAM_NAME_ALIASES: Record<string, string> = {
  manutd: "Man Utd",
  manchesterunited: "Man Utd",
  tottenham: "Spurs",
  tottenhamhotspur: "Spurs",
  newcastleunited: "Newcastle Utd",
  nottinghamforest: "Nott'm Forest",
  nottmforest: "Nott'm Forest",
  // Nombre real usado en el dataset de jugadores ("Notting. Forest"),
  // distinto de los alias anteriores: sin este, el Nottingham Forest se
  // quedaba sin ningún jugador.
  nottingforest: "Nott'm Forest",
  // El dataset usa "Leeds Utd", no "Leeds United".
  leedsutd: "Leeds United",
  inter: "Lombardia FC",
  intermilan: "Lombardia FC",
  acmilan: "Milano FC",
  milan: "Milano FC",
  lazio: "Latium",
  atalanta: "Bergamo Calcio",
  alaves: "D. Alavés",
  deportivoalaves: "D. Alavés",
  elche: "Elche CF",
  realoviedo: "R. Oviedo",
  sportinggijon: "R. Sporting",
  racingsantander: "R. Racing Club",
  realvalladolid: "R. Valladolid CF",
  parisstgermain: "Paris SG",
  psg: "Paris SG",
  marseille: "OM",
  lyon: "OL",
  stadebrest: "Stade Brestois 29",
  lehavre: "Havre AC",
  rennes: "Stade Rennais FC",
  // El dataset trae varios equipos con el nombre en español o abreviado de
  // forma distinta al del juego; sin estos alias esos clubes se quedaban
  // con la plantilla vacía.
  bolonia: "Bologna", // dataset: "Bolonia"
  omarsella: "OM", // dataset: "O. Marsella"
  ogcniza: "OGC Nice", // dataset: "OGC Niza"
  olympiquelyon: "OL", // dataset: "Olympique Lyon"
  stadebrestois: "Stade Brestois 29", // dataset: "Stade Brestois" (sin "29")
  lehavreac: "Havre AC", // dataset: "Le Havre AC"
};

let _teamLookupMap: Map<string, Team> | null = null;
function getTeamLookupMap(): Map<string, Team> {
  if (!_teamLookupMap) {
    _teamLookupMap = new Map();
    for (const team of getAllTeams({ teamLeagueOverrides: {} })) {
      _teamLookupMap.set(normalizeTeamLookup(team.id), team);
      _teamLookupMap.set(normalizeTeamLookup(team.name), team);
    }
  }
  return _teamLookupMap;
}

export function findTeamByName(name: string, context?: TeamLeagueContext): Team | null {
  const normalized = normalizeTeamLookup(name);
  if (!normalized) return null;

  const lookup = getTeamLookupMap();
  const direct = lookup.get(normalized);
  if (direct) return withEffectiveLeague(direct, context);

  const aliasTarget = TEAM_NAME_ALIASES[normalized];
  if (aliasTarget) {
    const aliased = lookup.get(normalizeTeamLookup(aliasTarget));
    if (aliased) return withEffectiveLeague(aliased, context);
  }

  const all = getAllTeams(context);
  return (
    all.find((team) => {
      const teamName = normalizeTeamLookup(team.name);
      const teamId = normalizeTeamLookup(team.id);
      return (
        normalized === teamName ||
        normalized === teamId ||
        normalized.includes(teamName) ||
        teamName.includes(normalized) ||
        normalized.includes(teamId) ||
        teamId.includes(normalized)
      );
    }) ?? null
  );
}

export function teamKeyFromName(name: string): string {
  return findTeamByName(name)?.id ?? normalizeTeamLookup(name);
}

/**
 * Emparejamiento ESTRICTO entre el nombre de club del dataset y los equipos
 * del juego. A diferencia de findTeamByName, NO usa coincidencias parciales
 * (que metían, por ejemplo, a los jugadores del "Barcelona SC" de Ecuador en
 * la plantilla del FC Barcelona). Solo acepta:
 *   - igualdad exacta con el id o el nombre normalizado del equipo
 *   - un alias declarado explícitamente
 * Además, si se conoce la liga del jugador en el dataset, esta debe coincidir
 * con la liga del equipo del juego.
 */
export function findTeamStrict(name: string, leagueName?: string, context?: TeamLeagueContext): Team | null {
  const normalized = normalizeTeamLookup(name);
  if (!normalized) return null;

  const lookup = getTeamLookupMap();
  let baseTeam = lookup.get(normalized) ?? null;

  if (!baseTeam) {
    const aliasTarget = TEAM_NAME_ALIASES[normalized];
    if (aliasTarget) baseTeam = lookup.get(normalizeTeamLookup(aliasTarget)) ?? null;
  }

  if (!baseTeam) return null;

  // Disambiguate against the static source-data league before applying career
  // overrides. The players catalogue describes the original club identity; a
  // promotion/relegation must not make an identically named foreign club win
  // the lookup merely because the active career moved the first club.
  if (leagueName) {
    const sourceLeagueId = leagueIdFromName(leagueName);
    if (sourceLeagueId && baseTeam.league !== sourceLeagueId) {
      const sameNameInSourceLeague = getAllTeams({ teamLeagueOverrides: {} }).find(
        (candidate) => candidate.league === sourceLeagueId
          && (normalizeTeamLookup(candidate.name) === normalized || normalizeTeamLookup(candidate.id) === normalized),
      );
      if (sameNameInSourceLeague) baseTeam = sameNameInSourceLeague;
    }
  }

  return withEffectiveLeague(baseTeam, context);
}

// 3. SÚPER RED DE SEGURIDAD: Esta función JAMÁS lanzará un "Team not found"
export function teamById(id: string, context?: TeamLeagueContext): Team {
  const resolvedContext = resolveTeamLeagueContext(context);
  if (!id) {
    const all = getAllTeams(resolvedContext);
    const fallback = all.find((t) => t.id === "liv") || all[0];
    if (!fallback) throw new Error("No hay equipos registrados en el juego");
    return fallback;
  }

  const query = id.toLowerCase().trim();
  const map = getTeamsMap();

  // O(1) lookup by id
  let found = map.get(query);
  if (found) return withEffectiveLeague(found, resolvedContext);

  // Fallback: search by partial match
  const all = getAllTeams(resolvedContext);
  found = all.find((t) => query.includes(t.id.toLowerCase()) || t.id.toLowerCase().includes(query));
  if (found) return withEffectiveLeague(found, resolvedContext);

  // Fallback: search by normalized name
  const cleanQuery = query.replace(/[^a-z0-9]/g, "");
  found = all.find((t) => t.name.toLowerCase().replace(/[^a-z0-9]/g, "") === cleanQuery);
  if (found) return withEffectiveLeague(found, resolvedContext);

  const fallback = all.find((t) => t.id === "liv") || all[0];
  if (!fallback) throw new Error("No hay equipos registrados en el juego");
  return withEffectiveLeague(fallback, resolvedContext);
}

/** League assigned to a club in this career, without mutating the global Team registry. */
export function getTeamLeagueId(teamOrId: Team | string | null | undefined, context?: TeamLeagueContext): LeagueId | null {
  if (!teamOrId) return null;
  const resolvedContext = resolveTeamLeagueContext(context);
  const teamId = typeof teamOrId === "string" ? teamOrId : teamOrId.id;
  // Resolve the base assignment from the static registry first. A Team object
  // may have been rendered under another career's active context; it must not
  // leak that career's category when an explicit SaveGame is supplied here.
  const baseTeam = findTeamById(teamId, { teamLeagueOverrides: {} });
  if (!baseTeam) return null;
  return resolvedContext?.teamLeagueOverrides?.[baseTeam.id] ?? baseTeam.league;
}

/** Returns clubs in the requested league using the career-specific assignments. */
export function teamsByLeague(league: LeagueId, context?: TeamLeagueContext): Team[] {
  const resolvedContext = resolveTeamLeagueContext(context);
  const real = getAllTeams(resolvedContext).filter((team) => team.league === league);
  // Clubes pool ascendidos a esta liga (o miembros de la división pool).
  const pool = getPoolTeams(resolvedContext).filter((team) => team.league === league);
  return pool.length > 0 ? [...real, ...pool] : real;
}

export function overall(t: Team): number {
  return Math.round((t.att + t.mid + t.def) / 3);
}

// ============================================================================
// NIVEL (TIER) DE CADA LIGA DENTRO DE SU PAÍS
// ----------------------------------------------------------------------------
// Solo se modela la jerarquía de divisiones para los países en los que el
// juego incluye varias categorías. El resto de ligas (Portugal, Países
// Bajos, MLS, etc.) son de un único nivel dentro del juego, así que no
// llevan hándicap.
// ============================================================================
const LEAGUE_TIER: Record<string, number> = {
  laliga: 1,
  laliga2: 2,
  premier: 1,
  championship: 2,
  leagueone: 3,
  leaguetwo: 4,
  seriea: 1,
  serieb: 2,
  bundesliga: 1,
  bundesliga2: 2,
  liga3: 3,
  ligue1: 1,
  ligue2: 2,
};

/**
 * Nivel (1 = máxima categoría) de una liga dentro de su país. Acepta tanto
 * una clave de liga como un ID de club; en el segundo caso resuelve primero
 * la categoría efectiva de la carrera activa (o el contexto explícito).
 */
export function getLeagueTier(leagueIdOrTeamId: string, context?: TeamLeagueContext): number {
  if (leagueIdOrTeamId.startsWith("pool-")) return 2;
  let leagueId = leagueIdOrTeamId;
  if (LEAGUE_TIER[leagueId] === undefined) {
    leagueId = getTeamLeagueId(leagueIdOrTeamId, context) ?? leagueIdOrTeamId;
  }
  return LEAGUE_TIER[leagueId] ?? 1;
}

/**
 * Actualiza la media (att/mid/def) de un equipo ya existente, mutando el
 * mismo objeto que devuelven `teamById`/`getAllTeams` para que todas las
 * pantallas y sistemas (fichas de club, partidos, sorteos, IA de mercado...)
 * vean el cambio sin tener que tocar cada punto donde se lee `team.att`.
 * Se llama cada vez que la plantilla real de un club cambia (fichajes,
 * ventas, cesiones) para que la media del equipo esté siempre equiparada a
 * la de sus jugadores actuales.
 */
export function applyTeamRating(
  teamId: string,
  rating: { att: number; mid: number; def: number },
): void {
  const team = getTeamsMap().get(teamId.toLowerCase());
  if (!team) return;
  team.att = rating.att;
  team.mid = rating.mid;
  team.def = rating.def;
}