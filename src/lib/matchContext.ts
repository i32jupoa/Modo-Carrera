import { LEAGUES, type Team } from "@/data/teams";
import { getClubExtra } from "@/data/clubExtras";
import { dynamicRivalryFor, type DynamicRivalry } from "./dynamicRivalries";

/**
 * Contexto de partido: clima, árbitro y derbi con efecto real (2026-12-28).
 *
 * Antes el clima y el árbitro solo se pintaban en el cartel de Central
 * (seasonExtras: weatherFor/refereeFor por id de fixture, sin que el motor
 * los leyera nunca) y el derbi solo aparecía como texto en el previo
 * (matchPreviewAnalysis). Efecto medido en el motor: cero.
 *
 * Ahora el contexto se deriva de forma determinista del fixture
 * (id + equipos; la fecha solo acota qué clima es plausible) y entra en un
 * único ajuste acotado que consumen igual el motor rápido, el detallado,
 * la prórroga y el partido en vivo original (que revela el resultado
 * pre-simulado en store). Refrescar o reanudar no re-sortea nada: mismo
 * fixture, mismo clima, mismo árbitro, mismo derbi.
 */

export type WeatherKind =
  | "despejado"
  | "nublado"
  | "lluvia"
  | "lluvia-intensa"
  | "viento"
  | "niebla"
  | "tormenta"
  | "calor"
  | "frio";

export type MatchWeather = {
  kind: WeatherKind;
  label: string;
  icon: string;
  temp: number;
};

export type MatchReferee = {
  name: string;
  /** 0-100, perfil propio del árbitro (estable entre partidos). */
  strictness: number;
  /** Multiplicador de penaltis señalados, ~0,75-1,35. */
  penaltyTendency: number;
  label: "Permisivo" | "Equilibrado" | "Estricto";
};

export type MatchDerby = {
  title: string;
  /** 0,55 rivalidad mutua · 0,65 derbi local · 1 clásico histórico.
   *  La rivalidad dinámica (duelos grandes recientes) llega hasta 0,85. */
  intensity: number;
  /** Rivalidad nacida en esta partida, si la hay, con su motivo. */
  dynamic?: DynamicRivalry;
} | null;

export type MatchContextEffects = {
  homeXg: number;
  awayXg: number;
  /** 0-1: cuánto se comprime la diferencia de calidad (derbi). */
  qualityCompression: number;
  /** Desplazamiento de cuota hacia el local por ambiente (derbi). */
  homeShareShift: number;
  yellow: number;
  red: number;
  foul: number;
  /** Multiplicador sobre la cuota de goles de penalti y penaltis fallados. */
  penalty: number;
  /** Multiplicador sobre la cuota de autogoles. */
  ownGoal: number;
  injury: number;
  energyDrain: number;
  passAccuracyDelta: number;
};

export type MatchContext = {
  seed: string;
  weather: MatchWeather;
  referee: MatchReferee;
  derby: MatchDerby;
  effects: MatchContextEffects;
};

export type MatchContextFixtureLike = {
  id?: string;
  date?: string;
  league?: string;
  competition?: string;
  europeanCompetition?: string;
  faseLCompetition?: string;
  homeId?: string;
  awayId?: string;
  homeTeam?: string;
  awayTeam?: string;
};

// ---------- RNG determinista ----------
export function hashMatchSeed(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
function mulberry(seed: number) {
  return function () {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const clamp = (v: number, min: number, max: number) => Math.max(min, Math.min(max, v));
function norm(s: string): string {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// ---------- Clima ----------
type ClimateZone = "hot" | "warm" | "temperate" | "cold" | "rainy";

const HOT_COUNTRIES = new Set([
  "arabia saudi",
  "catar",
  "emiratos arabes unidos",
  "mexico",
  "brasil",
  "colombia",
  "ecuador",
  "paraguay",
  "india",
  "australia",
  "egipto",
  "marruecos",
  "peru",
]);
const WARM_COUNTRIES = new Set([
  "espana",
  "italia",
  "portugal",
  "grecia",
  "chipre",
  "croacia",
  "turquia",
  "argentina",
  "chile",
  "uruguay",
  "ee uu",
  "estados unidos",
  "corea del sur",
  "japon",
  "china",
  "sudafrica",
]);
const COLD_COUNTRIES = new Set([
  "suecia",
  "noruega",
  "dinamarca",
  "finlandia",
  "ucrania",
  "polonia",
  "rusia",
  "alemania",
  "austria",
  "suiza",
  "chequia",
  "republica checa",
  "hungria",
  "rumania",
  "canada",
]);
const RAINY_COUNTRIES = new Set([
  "inglaterra",
  "escocia",
  "irlanda",
  "gales",
  "paises bajos",
  "belgica",
  "francia",
]);
const SOUTHERN_COUNTRIES = new Set([
  "argentina",
  "brasil",
  "chile",
  "uruguay",
  "paraguay",
  "australia",
  "sudafrica",
  "nueva zelanda",
  "peru",
]);

export function teamCountry(team: Team): string {
  const fromLeague = LEAGUES[String(team.league)]?.country;
  if (fromLeague) return fromLeague;
  return getClubExtra(team.name)?.country ?? "";
}

export function climateZoneFor(team: Team): ClimateZone {
  const country = norm(teamCountry(team));
  if (HOT_COUNTRIES.has(country)) return "hot";
  if (RAINY_COUNTRIES.has(country)) return "rainy";
  if (COLD_COUNTRIES.has(country)) return "cold";
  if (WARM_COUNTRIES.has(country)) return "warm";
  return "temperate";
}

const ZONE_TEMP: Record<ClimateZone, { base: number; amplitude: number }> = {
  hot: { base: 27, amplitude: 4 },
  warm: { base: 19, amplitude: 7 },
  temperate: { base: 14, amplitude: 8 },
  cold: { base: 9, amplitude: 10 },
  rainy: { base: 12, amplitude: 7 },
};

const WEATHER_META: Record<WeatherKind, { label: string; icon: string }> = {
  despejado: { label: "Despejado", icon: "🌤️" },
  nublado: { label: "Nublado", icon: "☁️" },
  lluvia: { label: "Lluvia ligera", icon: "🌦️" },
  "lluvia-intensa": { label: "Lluvia intensa", icon: "🌧️" },
  viento: { label: "Viento fuerte", icon: "💨" },
  niebla: { label: "Niebla", icon: "🌫️" },
  tormenta: { label: "Tormenta", icon: "⛈️" },
  calor: { label: "Calor", icon: "🥵" },
  frio: { label: "Frío", icon: "🥶" },
};

function weatherForMatch(seed: string, home: Team, dateIso?: string): MatchWeather {
  const rng = mulberry(hashMatchSeed("wx:" + seed));
  const zone = climateZoneFor(home);
  const country = norm(teamCountry(home));
  const monthMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateIso ?? ""));
  const month = monthMatch ? Number(monthMatch[2]) : 10;
  // +1 en julio y -1 en enero en el norte; al revés en el sur.
  const seasonFactor =
    Math.cos(((month - 7) * Math.PI) / 6) * (SOUTHERN_COUNTRIES.has(country) ? -1 : 1);
  const { base, amplitude } = ZONE_TEMP[zone];
  const temp = Math.round(
    clamp(base + amplitude * seasonFactor + (rng() * 6 - 3), zone === "hot" ? 17 : -4, 39),
  );

  const weights: Array<[WeatherKind, number]> = [
    ["despejado", zone === "hot" || zone === "warm" ? 34 : 24],
    ["nublado", 24],
    ["lluvia", zone === "rainy" ? 24 : zone === "hot" ? 6 : 13],
    ["lluvia-intensa", zone === "rainy" ? 8 : 3],
    ["viento", zone === "rainy" || zone === "cold" ? 9 : 6],
    ["niebla", temp <= 10 ? 6 : 1],
    // Sin tormenta con frío ni calor sin calor: nada de nieve en Sevilla
    // en agosto ni tormenta en enero en Múnich.
    ["tormenta", temp >= 19 ? 4 : 0],
    ["calor", temp >= 29 ? 22 : temp >= 26 ? 7 : 0],
    ["frio", temp <= 5 ? 20 : temp <= 8 ? 6 : 0],
  ];
  const total = weights.reduce((sum, [, w]) => sum + w, 0);
  let roll = rng() * total;
  let kind: WeatherKind = "nublado";
  for (const [candidate, weight] of weights) {
    roll -= weight;
    if (roll <= 0) {
      kind = candidate;
      break;
    }
  }
  return { kind, ...WEATHER_META[kind], temp };
}

// ---------- Árbitro ----------
const REFEREE_POOLS: Record<string, string[]> = {
  espana: [
    "Mateu Lahoz",
    "De Burgos Bengoetxea",
    "Munuera Montero",
    "Hernández Hernández",
    "Gil Manzano",
    "Cuadra Fernández",
    "Sánchez Martínez",
    "Soto Grado",
    "Pizarro Gómez",
    "González Fuertes",
    "Martínez Munuera",
    "Figueroa Vázquez",
  ],
  inglaterra: [
    "Michael Oliver",
    "Anthony Taylor",
    "Stuart Attwell",
    "Peter Bankes",
    "Craig Pawson",
    "Simon Hooper",
    "Paul Tierney",
    "Chris Kavanagh",
  ],
  italia: ["Daniele Orsato", "Maurizio Mariani", "Marco Guida", "Davide Massa", "Simone Sozza"],
  alemania: ["Felix Brych", "Daniel Siebert", "Felix Zwayer", "Sascha Stegemann", "Harm Osmers"],
  francia: [
    "Clément Turpin",
    "François Letexier",
    "Benoît Bastien",
    "Jérôme Brisard",
    "Willy Delajod",
  ],
  portugal: ["Artur Soares Dias", "João Pinheiro", "Luís Godinho", "António Nobre"],
  "paises bajos": ["Danny Makkelie", "Serdar Gözübüyük", "Allard Lindhout", "Sander van der Eijk"],
  escocia: ["Nick Walsh", "Don Robertson", "Kevin Clancy", "John Beaton"],
  argentina: ["Fernando Rapallini", "Nicolás Ramírez", "Yael Falcón Pérez", "Facundo Tello"],
  brasil: ["Wilton Pereira Sampaio", "Raphael Claus", "Anderson Daronco", "Flávio Rodrigues"],
  mexico: ["César Ramos", "Marco Antonio Ortiz", "Fernando Hernández", "Adonai Escobedo"],
  turquia: ["Halil Umut Meler", "Arda Kardeşler", "Atilla Karaoğlan", "Zorbay Küçük"],
  belgica: ["Lawrence Visser", "Bram Van Driessche", "Nathan Verboomen"],
  internacional: [
    "Daniele Orsato",
    "Felix Brych",
    "Anthony Taylor",
    "Clément Turpin",
    "Slavko Vinčić",
    "István Kovács",
    "Szymon Marciniak",
    "Michael Oliver",
    "Danny Makkelie",
    "François Letexier",
  ],
};

/** Perfil consistente del árbitro: el mismo nombre arbitra igual siempre. */
export function refereeProfile(name: string): MatchReferee {
  const h = hashMatchSeed("ref-profile:" + norm(name));
  const strictness = 22 + (h % 74); // 22-95
  const jitter = (((h >> 9) % 21) - 10) / 100; // ±0,10
  const penaltyTendency = clamp(0.72 + (strictness / 100) * 0.55 + jitter, 0.72, 1.38);
  return {
    name,
    strictness,
    penaltyTendency: Number(penaltyTendency.toFixed(3)),
    label: strictness >= 68 ? "Estricto" : strictness <= 40 ? "Permisivo" : "Equilibrado",
  };
}

function refereeForMatch(
  seed: string,
  home: Team,
  fixture?: MatchContextFixtureLike,
): MatchReferee {
  const international =
    !!fixture?.europeanCompetition ||
    fixture?.competition === "ucl" ||
    !!fixture?.faseLCompetition ||
    ["libertadores", "sudamericana", "afc"].includes(String(fixture?.league ?? ""));
  const pool = international
    ? REFEREE_POOLS.internacional
    : (REFEREE_POOLS[norm(teamCountry(home))] ?? REFEREE_POOLS.internacional);
  const rng = mulberry(hashMatchSeed("ref:" + seed));
  return refereeProfile(pool[Math.floor(rng() * pool.length)]);
}

// ---------- Derbi ----------
/**
 * Clásicos históricos por nombre (alias del catálogo incluidos). La lista
 * del previo (matchPreviewAnalysis) se unifica aquí para que lo que se
 * anuncia y lo que mueve el motor sea el mismo derbi.
 */
const CLASSICS: Array<{ a: string[]; b: string[]; title: string }> = [
  { a: ["Real Madrid"], b: ["FC Barcelona", "Barcelona"], title: "El Clásico" },
  { a: ["Real Madrid"], b: ["Atlético de Madrid", "Atletico Madrid"], title: "Derbi madrileño" },
  { a: ["FC Barcelona", "Barcelona"], b: ["Espanyol"], title: "Derbi barcelonés" },
  { a: ["Sevilla FC", "Sevilla"], b: ["Real Betis", "Real Betis Seville"], title: "El Gran Derbi" },
  { a: ["Athletic Club", "Athletic Bilbao"], b: ["Real Sociedad"], title: "Derbi vasco" },
  { a: ["Valencia CF", "Valencia"], b: ["Levante UD", "Levante"], title: "Derbi valenciano" },
  { a: ["RC Celta", "Celta de Vigo", "Celta"], b: ["RC Deportivo", "Deportivo"], title: "Derbi gallego" },
  { a: ["Manchester United", "Man Utd"], b: ["Manchester City"], title: "Derbi de Manchester" },
  { a: ["Manchester United", "Man Utd"], b: ["Liverpool"], title: "Clásico de Inglaterra" },
  { a: ["Arsenal"], b: ["Tottenham Hotspur", "Tottenham"], title: "Derbi del norte de Londres" },
  { a: ["Liverpool"], b: ["Everton"], title: "Derbi de Merseyside" },
  { a: ["Chelsea"], b: ["Tottenham Hotspur", "Tottenham"], title: "Derbi londinense" },
  { a: ["Newcastle United", "Newcastle Utd"], b: ["Sunderland"], title: "Derbi del Tyne-Wear" },
  { a: ["Celtic"], b: ["Rangers"], title: "Old Firm" },
  { a: ["Inter", "Internazionale", "Lombardia FC"], b: ["AC Milan", "Milan", "Milano FC"], title: "Derby della Madonnina" },
  { a: ["AS Roma", "Roma"], b: ["Lazio"], title: "Derbi della Capitale" },
  { a: ["Juventus"], b: ["Torino"], title: "Derby della Mole" },
  { a: ["Juventus"], b: ["Inter", "Internazionale", "Lombardia FC"], title: "Derby d'Italia" },
  { a: ["Napoli"], b: ["AS Roma", "Roma"], title: "Derby del Sole" },
  { a: ["Bayern München", "Bayern Munich"], b: ["Borussia Dortmund", "Dortmund"], title: "Der Klassiker" },
  { a: ["Borussia Dortmund", "Dortmund"], b: ["Schalke 04"], title: "Derbi del Ruhr" },
  { a: ["FC St. Pauli", "St. Pauli"], b: ["Hamburger SV", "Hamburgo"], title: "Derbi de Hamburgo" },
  { a: ["Paris Saint-Germain", "PSG", "Paris SG"], b: ["Olympique de Marseille", "Marseille"], title: "Le Classique" },
  { a: ["Olympique Lyonnais", "Lyon"], b: ["AS Saint-Étienne", "Saint-Étienne"], title: "Derby Rhône-Alpes" },
  { a: ["Ajax"], b: ["Feyenoord"], title: "De Klassieker" },
  { a: ["Ajax"], b: ["PSV"], title: "Clásico neerlandés" },
  { a: ["Benfica"], b: ["Porto", "FC Porto"], title: "O Clássico" },
  { a: ["Benfica"], b: ["Sporting CP"], title: "Derbi de Lisboa" },
  { a: ["Porto", "FC Porto"], b: ["Sporting CP"], title: "Clásico portugués" },
  { a: ["Galatasaray"], b: ["Fenerbahçe", "Fenerbahce"], title: "Derbi de Estambul" },
  { a: ["Galatasaray"], b: ["Beşiktaş", "Besiktas"], title: "Derbi de Estambul" },
  { a: ["Fenerbahçe", "Fenerbahce"], b: ["Beşiktaş", "Besiktas"], title: "Derbi de Estambul" },
  { a: ["Olympiacos"], b: ["Panathinaikos"], title: "Derbi de los eternos rivales" },
  { a: ["Anderlecht"], b: ["Club Brugge"], title: "Clásico belga" },
  { a: ["Boca Juniors"], b: ["River Plate"], title: "Superclásico argentino" },
  { a: ["Independiente"], b: ["Racing Club", "Racing"], title: "Clásico de Avellaneda" },
  { a: ["San Lorenzo"], b: ["Huracán", "Huracan"], title: "Clásico porteño" },
  { a: ["Rosario Central"], b: ["Newell's Old Boys", "Newells"], title: "Clásico rosarino" },
  { a: ["Flamengo"], b: ["Fluminense"], title: "Fla-Flu" },
  { a: ["Corinthians"], b: ["Palmeiras"], title: "Derby Paulista" },
  { a: ["São Paulo", "Sao Paulo"], b: ["Corinthians"], title: "Majestoso" },
  { a: ["Grêmio", "Gremio"], b: ["Internacional"], title: "Gre-Nal" },
  { a: ["Atlético Mineiro"], b: ["Cruzeiro"], title: "Clásico mineiro" },
  { a: ["América", "Club América"], b: ["Guadalajara", "Chivas"], title: "Clásico Nacional" },
  { a: ["América", "Club América"], b: ["Cruz Azul"], title: "Clásico Joven" },
  { a: ["Tigres UANL", "Tigres"], b: ["Monterrey"], title: "Clásico Regio" },
  { a: ["Colo-Colo", "Colo Colo"], b: ["Universidad de Chile"], title: "Superclásico chileno" },
  { a: ["Nacional"], b: ["Peñarol", "Penarol"], title: "Clásico uruguayo" },
  { a: ["Olimpia"], b: ["Cerro Porteño", "Cerro Porteno"], title: "Superclásico paraguayo" },
  { a: ["Atlético Nacional"], b: ["Millonarios"], title: "Clásico colombiano" },
  { a: ["América de Cali"], b: ["Deportivo Cali"], title: "Clásico vallecaucano" },
  { a: ["LA Galaxy"], b: ["Los Angeles FC", "LAFC"], title: "El Tráfico" },
  { a: ["Seattle Sounders"], b: ["Portland Timbers"], title: "Derbi de Cascadia" },
  { a: ["Al-Hilal"], b: ["Al-Nassr"], title: "Derbi de Riad" },
  { a: ["Al-Ahly"], b: ["Zamalek"], title: "Derbi de El Cairo" },
];

function teamMatches(team: Team, aliases: string[]): boolean {
  const name = norm(team.name);
  return aliases.some((alias) => {
    const target = norm(alias);
    return (
      name === target ||
      (target.length >= 6 && name.includes(target)) ||
      (name.length >= 6 && target.includes(name))
    );
  });
}

export function derbyFor(home: Team, away: Team): MatchDerby {
  for (const classic of CLASSICS) {
    if (
      (teamMatches(home, classic.a) && teamMatches(away, classic.b)) ||
      (teamMatches(home, classic.b) && teamMatches(away, classic.a))
    ) {
      return { title: classic.title, intensity: 1 };
    }
  }
  // Derbi local: misma ciudad en el catálogo.
  const homeCity = norm(home.city ?? "");
  const awayCity = norm(away.city ?? "");
  if (homeCity.length > 2 && homeCity === awayCity) {
    return { title: `Derbi de ${home.city}`, intensity: 0.65 };
  }
  // Rivalidad mutua registrada en los datos de clubes (ambos se citan).
  const homeExtra = getClubExtra(home.name);
  const awayExtra = getClubExtra(away.name);
  const lists = (extra: ReturnType<typeof getClubExtra>, other: Team) =>
    [extra?.rival1, extra?.rival2].some(
      (rival) => rival && teamMatches(other, [rival]),
    );
  if (lists(homeExtra, away) && lists(awayExtra, home)) {
    return { title: "Derbi", intensity: 0.55 };
  }
  return null;
}

/**
 * Derbi efectivo del partido: el fijo de siempre y la rivalidad que ha
 * crecido en esta partida no se suman (sin doble conteo): manda la
 * intensidad mayor, con los mismos topes del derbi. Un clásico
 * histórico (1) nunca baja; una rivalidad nueva puede superar a un
 * derbi local flojo y entonces pone ella el título y el motivo.
 */
export function effectiveDerbyFor(home: Team, away: Team): MatchDerby {
  const fixed = derbyFor(home, away);
  const dynamic = dynamicRivalryFor(home.id, away.id);
  if (!dynamic) return fixed;
  if (!fixed || dynamic.intensity > fixed.intensity) {
    return { title: dynamic.level, intensity: dynamic.intensity, dynamic };
  }
  return { ...fixed, dynamic };
}

// ---------- Efectos ----------
const WEATHER_EFFECTS: Record<
  WeatherKind,
  { xg: number; yellow: number; ownGoal: number; injury: number; drain: number; pass: number }
> = {
  despejado: { xg: 1, yellow: 1, ownGoal: 1, injury: 1, drain: 1, pass: 0 },
  nublado: { xg: 1, yellow: 1, ownGoal: 1, injury: 1, drain: 1, pass: 0 },
  lluvia: { xg: 0.96, yellow: 1.08, ownGoal: 1.5, injury: 1.1, drain: 1.04, pass: -3 },
  "lluvia-intensa": { xg: 0.92, yellow: 1.15, ownGoal: 1.8, injury: 1.18, drain: 1.08, pass: -5 },
  viento: { xg: 0.97, yellow: 1.03, ownGoal: 1.3, injury: 1.03, drain: 1.03, pass: -4 },
  niebla: { xg: 0.95, yellow: 1.02, ownGoal: 1.25, injury: 1.04, drain: 1, pass: -3 },
  tormenta: { xg: 0.92, yellow: 1.15, ownGoal: 1.8, injury: 1.18, drain: 1.08, pass: -5 },
  calor: { xg: 0.94, yellow: 1.05, ownGoal: 1.15, injury: 1.12, drain: 1.15, pass: -2 },
  frio: { xg: 0.97, yellow: 1.04, ownGoal: 1.2, injury: 1.08, drain: 1.03, pass: -2 },
};

/** ¿Está el equipo acostumbrado a este clima en su zona? */
function weatherAdaptation(team: Team, kind: WeatherKind): number {
  const zone = climateZoneFor(team);
  const adapted =
    (kind === "calor" && zone === "hot") ||
    ((kind === "lluvia" || kind === "lluvia-intensa" || kind === "viento") && zone === "rainy") ||
    ((kind === "frio" || kind === "niebla") && zone === "cold");
  // El local, además de su zona, juega en su campo: sufre algo menos.
  return adapted ? 0.55 : 1;
}

export function contextEffects(
  weather: MatchWeather,
  referee: MatchReferee,
  derby: MatchDerby,
  home: Team,
  away: Team,
): MatchContextEffects {
  const w = WEATHER_EFFECTS[weather.kind];
  const homeAdapt = weatherAdaptation(home, weather.kind) * 0.9;
  const awayAdapt = weatherAdaptation(away, weather.kind);
  const intensity = derby?.intensity ?? 0;
  const strict = referee.strictness;
  return {
    homeXg: clamp((1 + (w.xg - 1) * homeAdapt) * (1 + 0.05 * intensity), 0.88, 1.08),
    awayXg: clamp((1 + (w.xg - 1) * awayAdapt) * (1 + 0.05 * intensity), 0.88, 1.08),
    qualityCompression: 0.14 * intensity,
    homeShareShift: 0.012 * intensity,
    yellow: clamp((0.72 + (strict / 100) * 0.55) * w.yellow * (1 + 0.28 * intensity), 0.7, 1.65),
    red: clamp((0.65 + (strict / 100) * 0.7) * w.yellow * (1 + 0.35 * intensity), 0.6, 1.9),
    foul: clamp((0.8 + (strict / 100) * 0.4) * (1 + 0.18 * intensity), 0.75, 1.45),
    penalty: clamp(referee.penaltyTendency * (1 + 0.08 * intensity), 0.7, 1.5),
    ownGoal: clamp(w.ownGoal, 1, 1.9),
    injury: clamp(w.injury * (1 + 0.08 * intensity), 1, 1.3),
    energyDrain: clamp(w.drain * (1 + 0.04 * intensity), 1, 1.22),
    passAccuracyDelta: w.pass,
  };
}

export function neutralMatchContext(): MatchContext {
  const weather: MatchWeather = { kind: "despejado", label: "Despejado", icon: "🌤️", temp: 18 };
  const referee: MatchReferee = {
    name: "Árbitro",
    strictness: 51,
    penaltyTendency: 1,
    label: "Equilibrado",
  };
  return {
    seed: "neutral",
    weather,
    referee,
    derby: null,
    effects: {
      homeXg: 1,
      awayXg: 1,
      qualityCompression: 0,
      homeShareShift: 0,
      yellow: 1,
      red: 1,
      foul: 1,
      penalty: 1,
      ownGoal: 1,
      injury: 1,
      energyDrain: 1,
      passAccuracyDelta: 0,
    },
  };
}

/** Contexto determinista de un fixture real. Sin fixture = neutro. */
export function matchContextForFixture(
  fixture: MatchContextFixtureLike | null | undefined,
  home: Team,
  away: Team,
): MatchContext {
  if (!fixture?.id) return neutralMatchContext();
  const seed = `${fixture.id}|${home.id}|${away.id}`;
  const weather = weatherForMatch(seed, home, fixture.date);
  const referee = refereeForMatch(seed, home, fixture);
  const derby = effectiveDerbyFor(home, away);
  return { seed, weather, referee, derby, effects: contextEffects(weather, referee, derby, home, away) };
}

/** Contexto a partir de piezas, para calibrar y para tests. */
export function matchContextFromParts(params: {
  home: Team;
  away: Team;
  weatherKind: WeatherKind;
  temp?: number;
  refereeStrictness?: number;
  derbyIntensity?: number;
  derbyTitle?: string;
}): MatchContext {
  const weather: MatchWeather = {
    kind: params.weatherKind,
    ...WEATHER_META[params.weatherKind],
    temp: params.temp ?? 18,
  };
  const strictness = clamp(params.refereeStrictness ?? 51, 0, 100);
  const referee: MatchReferee = {
    name: "Árbitro de calibración",
    strictness,
    penaltyTendency: clamp(0.72 + (strictness / 100) * 0.55, 0.72, 1.38),
    label: strictness >= 68 ? "Estricto" : strictness <= 40 ? "Permisivo" : "Equilibrado",
  };
  const derby: MatchDerby =
    params.derbyIntensity && params.derbyIntensity > 0
      ? { title: params.derbyTitle ?? "Derbi", intensity: clamp(params.derbyIntensity, 0, 1) }
      : null;
  return {
    seed: "calibration",
    weather,
    referee,
    derby,
    effects: contextEffects(weather, referee, derby, params.home, params.away),
  };
}

/** Frases claras para cartel/previo: qué se espera y por qué. */
export function describeMatchContext(context: MatchContext): string[] {
  const lines: string[] = [];
  const { weather, referee, derby } = context;
  if (weather.kind === "lluvia" || weather.kind === "lluvia-intensa" || weather.kind === "tormenta") {
    lines.push(`${weather.label}: campo pesado, más errores y menos ocasiones claras.`);
  } else if (weather.kind === "calor") {
    lines.push(`Calor (${weather.temp}°C): ritmo más bajo y más desgaste.`);
  } else if (weather.kind === "frio") {
    lines.push(`Frío (${weather.temp}°C): partido más trabado y con más riesgo muscular.`);
  } else if (weather.kind === "viento") {
    lines.push("Viento fuerte: centros y pases largos más difíciles.");
  } else if (weather.kind === "niebla") {
    lines.push("Niebla: menos visibilidad y menos ocasiones claras.");
  }
  if (referee.label === "Estricto") {
    lines.push(`${referee.name} es estricto: se esperan más tarjetas y penaltis señalados.`);
  } else if (referee.label === "Permisivo") {
    lines.push(`${referee.name} es permisivo: deja jugar y saca pocas tarjetas.`);
  }
  if (derby) {
    lines.push(
      `${derby.title}: más intensidad, más tarjetas y el favorito lo tendrá más difícil.`,
    );
    if (derby.dynamic) {
      lines.push(`Rivalidad nacida en tu partida: ${derby.dynamic.reason}.`);
    }
  }
  return lines;
}
