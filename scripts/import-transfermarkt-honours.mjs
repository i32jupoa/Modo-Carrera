#!/usr/bin/env node
/**
 * Importa títulos históricos de clubes desde la API comunitaria que expone datos de Transfermarkt.
 * Respeta el límite documentado de 2 peticiones cada 3 segundos: por defecto espera 1.6 s entre ellas.
 *
 * Uso:
 *   node scripts/import-transfermarkt-honours.mjs --limit 20
 *   node scripts/import-transfermarkt-honours.mjs --from 21
 *   node scripts/import-transfermarkt-honours.mjs --retry-problems
 *   node scripts/import-transfermarkt-honours.mjs --only "Liverpool,Real Madrid,Boca Juniors"
 *
 * El resultado se guarda incrementalmente en src/data/transfermarktHonours.generated.json.
 */
import { readFile, writeFile } from "node:fs/promises";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import assert from "node:assert/strict";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CATALOGUE_PATH = path.join(ROOT, "src/data/transfermarktClubCatalogue.json");
const OUTPUT_PATH = path.join(ROOT, "src/data/transfermarktHonours.generated.json");
const LOG_PATH = path.join(ROOT, "src/data/transfermarktHonours.import-log.json");
const API = "https://transfermarkt-api.fly.dev";
const SOURCE = "Transfermarkt";

const args = new Map();
for (let i = 2; i < process.argv.length; i += 1) {
  const item = process.argv[i];
  if (item.startsWith("--")) args.set(item.slice(2), process.argv[i + 1] ?? "true");
}
const delayMs = Math.max(1500, Number(args.get("delay-ms") || 1600));
const from = Math.max(1, Number(args.get("from") || 1));
const limit = args.has("limit") ? Math.max(1, Number(args.get("limit"))) : Infinity;
const only = args.has("only") ? new Set(String(args.get("only")).split(",").map(normalize).filter(Boolean)) : null;

function normalize(value) {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[øØ]/g, "o").replace(/[æÆ]/g, "ae").replace(/[åÅ]/g, "a")
    .replace(/[łŁ]/g, "l").replace(/[ß]/g, "ss")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(fc|cf|afc|ac|as|sc|sv|fk|kv|vfl|vfb|ud|sd|rc|cd|club|football club)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const searchAliases = {
  // Identidades alternativas ya presentes en el catálogo del juego.
  "lombardia": "Inter Milan", "milano": "AC Milan", "paris sg": "Paris Saint-Germain",
  "man utd": "Manchester United", "man city": "Manchester City", "spurs": "Tottenham Hotspur",
  "ajax": "Ajax Amsterdam", "psv": "PSV Eindhoven", "d alaves": "Deportivo Alaves",
  "r oviedo": "Real Oviedo", "r sporting": "Sporting Gijon", "r racing": "Racing Santander",
  "m gladbach": "Borussia Monchengladbach", "frankfurt": "Eintracht Frankfurt",
  "rcd espanyol": "Espanyol Barcelona", "rcd mallorca": "Mallorca", "cd leganes": "Leganes",
  "ud las palmas": "Las Palmas", "ud almeria": "Almeria", "ad ceuta": "AD Ceuta",
  "bayern munchen": "Bayern Munich", "bergamo calcio": "Atalanta", "leverkusen": "Bayer 04 Leverkusen",
  "om": "Olympique Marseille", "ol": "Olympique Lyon", "athletic": "Athletic Bilbao",
  "celta": "Celta Vigo", "r valladolid": "Real Valladolid", "racing": "Racing Club de Avellaneda",
  "estudiantes": "Estudiantes de La Plata",

  // Equivalencias revisadas a partir de los nombres que el importador no resolvió.
  // La consulta sigue pasando por la validación de país y similitud: nunca asigna por alias a ciegas.
  "real betis": "Real Betis Balompie", "rcd mallorca": "RCD Mallorca",
  "albacete bp": "Albacete Balompie", "rc deportivo": "Deportivo La Coruna",
  "newcastle utd": "Newcastle United", "brighton": "Brighton and Hove Albion",
  "nott": "Nottingham Forest", "latium": "Lazio", "fiorentina": "ACF Fiorentina",
  "bologna": "Bologna FC 1909", "udinese": "Udinese Calcio", "genoa": "Genoa CFC",
  "cagliari": "Cagliari Calcio", "parma": "Parma Calcio 1913", "lecce": "US Lecce",
  "como": "Como 1907", "sassuolo": "US Sassuolo", "tsg hoffenheim": "1899 Hoffenheim",
  "1 fsv mainz 05": "FSV Mainz 05", "m": "Borussia Monchengladbach",
  "as monaco": "AS Monaco", "strasbourg": "RC Strasbourg Alsace", "havre ac": "Le Havre AC",
  "frosinone": "Frosinone Calcio", "es troyes ac": "ESTAC Troyes",
  "al hilal": "Al-Hilal Saudi FC", "al qadsiah": "Al-Qadsiah FC", "al ahli": "Al-Ahli Saudi FC",
  "besiktas": "Besiktas JK", "al shabab": "Al-Shabab FC", "lafc": "Los Angeles FC",
  "belgrano": "CA Belgrano", "whitecaps fc": "Vancouver Whitecaps FC",
  "slavia praha": "SK Slavia Praha", "r union st g": "Royale Union Saint-Gilloise",
  "toluca fc": "Deportivo Toluca FC", "n e c nimega": "NEC Nijmegen",
  "al fateh": "Al-Fateh SC", "al diriyah": "Al-Diriyah Club", "club guadalajara": "Chivas Guadalajara",
  "lanus": "CA Lanus", "wolves": "Wolverhampton Wanderers", "al khaleej": "Al-Khaleej Club",
  "club tigres": "Tigres UANL", "la galaxy": "Los Angeles Galaxy", "al faisaly": "Al-Faisaly FC",
  "feyenoord": "Feyenoord Rotterdam", "sounders fc": "Seattle Sounders FC",
  "argentinos jrs": "Argentinos Juniors", "cf cruz azul": "Cruz Azul", "al riyadh": "Al-Riyadh SC",
  "al ettifaq": "Al-Ettifaq FC", "talleres": "CA Talleres", "al fayha": "Al-Fayha FC",
  "az": "AZ Alkmaar", "fc twente": "FC Twente Enschede", "defensa": "Defensa y Justicia",
  "atlas fc": "Atlas Guadalajara", "fc basilea 1893": "FC Basel", "hearts": "Heart of Midlothian FC",
  "sj earth quakes": "San Jose Earthquakes", "sj earthquakes": "San Jose Earthquakes",
  "sp charleroi": "Sporting Charleroi", "velez sarsfield": "CA Velez Sarsfield",
  "red bulls": "New York Red Bulls", "rb salzburgo": "Red Bull Salzburg",
  "ind rivadavia": "Independiente Rivadavia", "swansea city": "Swansea City",
  "heidenheim": "1.FC Heidenheim 1846", "union": "Union de Santa Fe",
  "real salt lake": "Real Salt Lake", "f c kopenhagen": "FC Copenhagen", "f c kobenhavn": "FC Copenhagen",
  "agf": "Aarhus GF", "toronto": "Toronto FC", "dusseldorf": "Fortuna Dusseldorf",
  "s wroclaw": "Slask Wroclaw", "fc corvinul 1921 hunedoara": "Corvinul Hunedoara",
  "instituto": "Instituto Atletico Central Cordoba", "philadelphia u": "Philadelphia Union",
  "cf montreal": "CF Montreal", "cremonese": "US Cremonese", "al hazem": "Al-Hazem",
  "corum futbol kulubu": "Corum FK", "jagiellonia": "Jagiellonia Bialystok",
  "atltico de sl": "Atletico de San Luis", "atletico de sl": "Atletico de San Luis",
  "padova": "Calcio Padova", "club len": "Club Leon", "bolton": "Bolton Wanderers",
  "stvv": "Sint-Truidense VV", "sampdoria": "UC Sampdoria", "pisa": "Pisa Sporting Club",
  "fc malinas": "KV Mechelen", "vitoria sc": "Vitoria Guimaraes", "amed sportif faaliyetler": "Amed SK",
  "idv": "Independiente del Valle", "huracan": "CA Huracan", "aldosivi": "CA Aldosivi",
  "fc juarez": "FC Juarez", "jurez": "FC Juarez", "dep riestra": "Deportivo Riestra", "erzurumspor futbol kulubu": "Erzurumspor FK",
  "ks wieczysta krakow": "Wieczysta Krakow", "indep santa fe": "Independiente Santa Fe",
  "platense": "CA Platense", "uni catolica": "Universidad Catolica", "san lorenzo": "CA San Lorenzo de Almagro",
  "avellino": "US Avellino", "west bromwich": "West Bromwich Albion", "royal amberes fc": "Royal Antwerp FC",
  "stade de reims": "Stade Reims", "oh leuven": "Oud-Heverlee Leuven", "qpr": "Queens Park Rangers",
  "cfr 1907 cluj": "CFR Cluj", "circulo brujas": "Cercle Brugge", "banfield": "CA Banfield",
  "newell s": "Newell's Old Boys", "wrexham": "Wrexham AFC", "preston": "Preston North End",
  "vfl bochum 1848": "VfL Bochum", "fc st gallen": "FC St. Gallen", "genclerbirligi": "Genclerbirligi SK",
  "blackburn": "Blackburn Rovers", "hammarby": "Hammarby IF", "al kholood": "Al-Kholood Club",
  "tigre": "CA Tigre", "montpellier": "Montpellier HSC", "sporting kc": "Sporting Kansas City",
  "quertaro fc": "Queretaro FC", "quertaro": "Queretaro FC", "catanzaro": "US Catanzaro", "mantova": "Mantova 1911",
  "newcastle jets": "Newcastle United Jets", "atlante fc": "CF Atlante", "kv cortrique": "KV Kortrijk",
  "benevento": "Benevento Calcio", "fc univ cluj": "FC Universitatea Cluj", "sk rapid": "Rapid Vienna",
  "indep medellin": "Independiente Medellin", "central cordoba": "Central Cordoba Santiago del Estero",
  "sarmiento": "CA Sarmiento", "laval mfc": "Stade Lavallois", "excelsior": "Excelsior Rotterdam",
  "ucv fc": "Universidad Central de Venezuela", "asociacion atletica estudiantes": "Estudiantes de Rio Cuarto",
  "waasland beveren": "SK Beveren", "wisla plock": "Wisla Plock", "odense bk": "Odense Boldklub",
  "rakow": "Rakow Czestochowa", "ascoli": "Ascoli Calcio", "en avant guingamp": "EA Guingamp",
  "wycombe": "Wycombe Wanderers", "melb victory": "Melbourne Victory", "entella": "Virtus Entella",
  "alianza atltico": "Alianza Atletico", "cardiff city": "Cardiff City", "mk dons": "Milton Keynes Dons",
  "city torque": "Montevideo City Torque", "fc arges": "FC Arges Pitesti", "dynamo dresden": "SG Dynamo Dresden",
  "macar": "Macara SC", "gc zurich": "Grasshopper Club Zurich", "puerto cabello": "Academia Puerto Cabello",
  "kfum kameratene": "KFUM Oslo", "willem ii": "Willem II Tilburg", "arezzo": "SS Arezzo",
  "sc cambuur": "SC Cambuur Leeuwarden", "aleman aachen": "Alemannia Aachen", "as nancy lorraine": "AS Nancy-Lorraine",
  "dep la guaira": "Deportivo La Guaira", "l r vicenza": "LR Vicenza", "sv oberbank ried": "SV Ried",
  "hamkam fotball": "HamKam", "ind petrolero": "Independiente Petrolero", "dep cuenca": "Deportivo Cuenca",
  "boston river": "CA Boston River", "lyngby bk": "Lyngby Boldklub", "stockport": "Stockport County",
  "maritimo da madeira": "CS Maritimo", "blooming": "Club Blooming", "wanderers": "Western Sydney Wanderers FC", "doncaster": "Doncaster Rovers",
  "huddersfield": "Huddersfield Town", "sonderjyske": "Sonderjyske", "st pats": "St Patrick's Athletic",
  "fc petrolul": "FC Petrolul Ploiesti", "grazer ak": "Grazer AK 1902", "well phoenix": "Wellington Phoenix",
  "sepsi osk": "Sepsi OSK Sfantu Gheorghe", "fc vaduz": "FC Vaduz", "tsg hoffenheim ii": "TSG 1899 Hoffenheim II",
  "dijon football cote d or": "Dijon FCO", "northampton": "Northampton Town", "sv waldhof": "SV Waldhof Mannheim",
  "fk csiksereda": "FK Csikszereda", "sc fortuna colonia": "Fortuna Koln", "accrington": "Accrington Stanley",
  "newport county": "Newport County AFC",
};

// Las claves de alias pasan por la misma normalización que el catálogo (FC, CF, acentos, etc.).
const normalizedSearchAliases = Object.fromEntries(
  Object.entries(searchAliases).map(([key, value]) => [normalize(key), value]),
);

// IDs confirmados manualmente en fichas públicas de logros de Transfermarkt.
// Se usan solo para resolver nombres especialmente ambiguos o clubes con diferencias de país/denominación.
const verifiedClubOverrides = {
  "FC Andorra": { id: "10718", name: "FC Andorra", url: "https://www.transfermarkt.com/fc-andorra/erfolge/verein/10718" },
  "Gimnasia": { id: "1106", name: "Club de Gimnasia y Esgrima La Plata", url: "https://www.transfermarkt.com/club-de-gimnasia-y-esgrima-la-plata/erfolge/verein/1106" },
  "SC Austria": { id: "541", name: "SC Austria Lustenau", url: "https://www.transfermarkt.com/sc-austria-lustenau/erfolge/verein/541" },
  "Juventud": { id: "17428", name: "CA Juventud", url: "https://www.transfermarkt.com/juventud-de-las-piedras/erfolge/verein/17428" },
  "FK Csíkszereda": { id: "37255", name: "FK Csikszereda Miercurea Ciuc", url: "https://www.transfermarkt.com/afk-csikszereda-miercurea-ciuc/erfolge/verein/37255" },
  "FC Corvinul 1921 Hunedoara": { id: "41061", name: "Corvinul Hunedoara", url: "https://www.transfermarkt.com/corvinul-hunedoara/erfolge/verein/41061" },
  "Ś. Wrocław": { id: "759", name: "Slask Wroclaw", url: "https://www.transfermarkt.com/slask-wroclaw/erfolge/verein/759" },
  "Düsseldorf": { id: "38", name: "Fortuna Düsseldorf", url: "https://www.transfermarkt.com/fortuna-duesseldorf/erfolge/verein/38" },
};
const normalizedVerifiedClubOverrides = Object.fromEntries(
  Object.entries(verifiedClubOverrides).map(([name, record]) => [normalize(name), record]),
);

function levenshtein(a, b) {
  const row = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    let previous = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const old = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, previous + (a[i - 1] === b[j - 1] ? 0 : 1));
      previous = old;
    }
  }
  return row[b.length];
}

function similarity(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  return 1 - levenshtein(a, b) / Math.max(a.length, b.length);
}

const COUNTRY_NAMES = {
  "España": ["spain"], "Inglaterra": ["england"], "Alemania": ["germany"],
  "Francia": ["france"], "Italia": ["italy"], "EE.UU.": ["usa", "united states", "united states of america"],
  "Turquía": ["turkey", "türkiye"], "Portugal": ["portugal"], "Arabia Saudí": ["saudi arabia"],
  "Bélgica": ["belgium"], "Países Bajos": ["netherlands", "holland"], "Argentina": ["argentina"],
  "Noruega": ["norway"], "Suiza": ["switzerland"], "Austria": ["austria"],
  "Rumanía": ["romania"], "Suecia": ["sweden"], "Escocia": ["scotland"],
};

const COUNTRY_OVERRIDE_BY_TEAM = {
  // Clubes que compiten en una liga extranjera o cuyo catálogo nacional es genérico.
  "fc andorra": ["andorra", "spain"],
  "fc vaduz": ["liechtenstein", "switzerland"],
  "toronto": ["canada"],
  "cf montreal": ["canada"],
  "whitecaps": ["canada"],
};

const normalizedCountryOverridesByTeam = Object.fromEntries(
  Object.entries(COUNTRY_OVERRIDE_BY_TEAM).map(([name, countries]) => [normalize(name), countries]),
);

const COUNTRY_BY_LEAGUE = {
  laliga: "España", laliga2: "España", premier: "Inglaterra", championship: "Inglaterra",
  leagueone: "Inglaterra", leaguetwo: "Inglaterra", seriea: "Italia", serieb: "Italia",
  bundesliga: "Alemania", bundesliga2: "Alemania", liga3: "Alemania", ligue1: "Francia", ligue2: "Francia",
  roshnsaudileague: "Arabia Saudí", trendyolsperlig: "Turquía", mls: "EE.UU.", eskliga: "Chequia",
  "1aproleague": "Bélgica", eredivisie: "Países Bajos", lpf: "Argentina", metropolitandivision: "Dinamarca",
  bracksuperleague: "Suiza", austrianbundesliga: "Austria", ekstraklasa: "Polonia", isuzuutealeague: "Australia",
  sseairtricitymenspremierdivision: "Irlanda", superliga: "Rumanía", eliteserien: "Noruega", allsvenskan: "Suecia",
};

function countryMatches(catalogueCountry, resultCountry, league, teamName) {
  if (!resultCountry) return null;
  const overrides = normalizedCountryOverridesByTeam[normalize(teamName)];
  if (overrides) return overrides.some((country) => normalize(country) === normalize(resultCountry));
  const effectiveCountry = catalogueCountry || COUNTRY_BY_LEAGUE[league];
  if (!effectiveCountry) return null;
  const allowed = COUNTRY_NAMES[effectiveCountry] ?? [normalize(effectiveCountry)];
  return allowed.some((country) => normalize(country) === normalize(resultCountry));
}

async function getJson(url) {
  let response;
  try {
    response = await fetch(url, { headers: { accept: "application/json", "user-agent": "ModoCarrera-Honours-Importer/1.0" } });
  } finally {
    await sleep(delayMs);
  }
  if (!response.ok) {
    const detail = await response.text().catch(() => "");
    const error = new Error(`HTTP ${response.status} en ${url}${detail ? `: ${detail.slice(0, 180)}` : ""}`);
    error.status = response.status;
    throw error;
  }
  return response.json();
}

async function getJsonWithRetry(url) {
  for (let attempt = 1; attempt <= 4; attempt += 1) {
    try {
      return await getJson(url);
    } catch (error) {
      const retryable = [429, 502, 503, 504].includes(error.status) || !error.status;
      if (!retryable || attempt === 4) throw error;
      const pause = Math.min(60_000, 5000 * attempt);
      console.warn(`  Reintentando en ${pause / 1000}s (${error.message})`);
      await sleep(pause);
    }
  }
  throw new Error("No se pudo completar la petición.");
}

function searchResults(payload) {
  if (Array.isArray(payload)) return payload;
  for (const candidate of [payload?.results, payload?.clubs, payload?.data?.results, payload?.data?.clubs, payload?.items]) {
    if (Array.isArray(candidate)) return candidate;
  }
  return [];
}

function matchClub(team, results, query) {
  const needle = normalize(query ?? normalizedSearchAliases[normalize(team.name)] ?? team.name);
  const scored = results
    .map((result) => {
      const id = result?.id ?? result?.clubId ?? result?.tmId;
      const name = result?.name ?? result?.clubName ?? result?.officialName ?? result?.title;
      if (!id || !name) return null;
      const sameCountry = countryMatches(team.country, result.country ?? result.countryName, team.league, team.name);
      const normalizedResultName = normalize(name);
      const queryIsReserve = /(?:^| )(ii|iii|b|u21|u23|u19|reserves|reserve)(?: |$)/.test(needle);
      const resultIsReserve = /(?:^| )(ii|iii|b|u21|u23|u19|reserves|reserve)(?: |$)/.test(normalizedResultName);
      // Nunca asociar un filial/reserva al primer equipo, ni a la inversa.
      if (resultIsReserve && !queryIsReserve) return null;
      if (queryIsReserve && !resultIsReserve) return null;
      const nameScore = Math.max(
        similarity(needle, normalizedResultName),
        similarity(needle, normalize(result.shortName ?? "")),
      );
      return { result: { ...result, id, name }, sameCountry, nameScore, score: nameScore + (sameCountry === true ? 0.12 : 0) };
    })
    .filter((candidate) => candidate && candidate.sameCountry !== false)
    .sort((a, b) => b.score - a.score);
  if (!scored.length) return null;
  const best = scored[0];
  const second = scored[1];
  // Rechaza coincidencias ambiguas: no importar títulos de otro club por un nombre parecido.
  // El bonus del país no debe compensar una coincidencia nominal débil.
  if (best.nameScore < 0.90) return null;
  if (second && best.nameScore - second.nameScore < 0.04 && best.nameScore < 0.999) return null;
  return best.result;
}

function achievementRows(payload) {
  if (Array.isArray(payload)) return payload;
  for (const candidate of [payload?.achievements, payload?.titles, payload?.data?.achievements, payload?.clubAchievements, payload?.data?.titles]) {
    // Una lista vacía es una respuesta válida: significa que no hay títulos publicados.
    if (Array.isArray(candidate)) return candidate;
  }
  if (Array.isArray(payload?.data)) return payload.data;
  return null;
}

function titleToCategory(title) {
  const value = normalize(title);
  if (!value) return null;

  if (value.includes("copa libertadores")) return "libertadores";
  if (value.includes("conference league") && value.includes("winner")) return "conferenceLeague";
  if ((value.includes("uefa cup winner") || value.includes("europa league winner")) && !value.includes("runner")) return "europaLeague";
  if ((value.includes("uefa champions league winner") || value.includes("european champion clubs cup winner")) && !value.includes("runner")) return "championsLeague";

  if (/german regionalliga.*champion/.test(value)) return "nationalLeague4";
  if (/austrian regionalliga.*champion/.test(value)) return "nationalLeague3";
  if (/(4th tier|fourth (league|division)|4th division|league two champion|segunda (rfef|federacion)|liga 4|4 liga|serie d champion|polish 3 liga.*champion)/.test(value)) return "nationalLeague4";
  if (/(3rd tier|third (league|division)|3rd division|league one champion|primera (rfef|federacion)|liga 3|3 liga|serie c champion|lega pro|tweede divisie champion)/.test(value)) return "nationalLeague3";
  if (/(2nd tier|second (league|division)|2nd division|serie b champion|serie b winner|segunda division|primera nacional|eerste divisie champion|2 bundesliga|liga 2|2 liga|tff 1 lig champion)/.test(value)) return "nationalLeague2";

  if (value.includes("champion vorarlberg liga") || value.includes("regional cup")) return null;
  if ((value.includes("champion") || value.includes("campeon")) && !/(super|autumn|winter|regional|regionalliga|vorarlberg|youth|junior|reserve|amateur|champions league|cup|league cup)/.test(value)) return "nationalLeague1";

  if (/(cup winner|copa .* winner|winner copa .*|coppa .* winner|taca .* winner|taça .* winner|pokal winner)/.test(value)) {
    if (/(supercup|super cup|league cup|copa de la liga|cup winners cup|uefa|fifa|world cup|intercontinental|libertadores|sudamericana|recopa|regional|south german)/.test(value)) return null;
    return "nationalCup";
  }
  return null;
}

function countsFromAchievements(payload) {
  const fields = ["nationalCup", "championsLeague", "europaLeague", "conferenceLeague", "nationalLeague1", "nationalLeague2", "nationalLeague3", "nationalLeague4", "libertadores"];
  const counts = Object.fromEntries(fields.map((field) => [field, 0]));
  const rows = achievementRows(payload);
  if (rows === null) {
    const keys = payload && typeof payload === "object" ? Object.keys(payload).join(", ") : typeof payload;
    throw new Error(`La respuesta no contiene el listado de logros esperado (campos: ${keys || "ninguno"}).`);
  }
  for (const row of rows) {
    const title = typeof row?.title === "string" ? row.title
      : row?.title?.name ?? row?.title?.label ?? row?.name ?? row?.achievement?.name ?? "";
    const category = titleToCategory(title);
    if (!category) continue;
    const rawAmount = row?.count ?? row?.total ?? row?.times ?? row?.number ?? row?.details?.length ?? row?.seasons?.length ?? 0;
    const parsedAmount = typeof rawAmount === "number" ? rawAmount : Number(String(rawAmount).match(/\d+(?:\.\d+)?/)?.[0] ?? 0);
    if (Number.isFinite(parsedAmount) && parsedAmount >= 0) counts[category] += parsedAmount;
  }
  return counts;
}

if (args.has("self-test")) {
  const result = countsFromAchievements({ achievements: [
    { title: "FA Cup Winner", count: 2 },
    { title: "UEFA Champions League winner", count: 1 },
    { title: "European Champion Clubs' Cup winner", count: 2 },
    { title: "UEFA Cup Winner", count: 3 },
    { title: "Conference League winner", count: 1 },
    { title: "English Champion", count: 8 },
    { title: "English 2nd tier champion", count: 2 },
    { title: "Italian Lega Pro Champion (B)", count: 1 },
    { title: "Scottish Fourth League Champion", count: 1 },
    { title: "Romanian Liga 3 champion", count: 1 },
    { title: "Romanian 2nd Division Champion", count: 4 },
    { title: "German 2. Bundesliga Champion", count: 2 },
    { title: "Spanish Primera Federación champion", count: 1 },
    { title: "Spanish Segunda Federación champion", count: 1 },
    { title: "German Regionalliga champion", count: 1 },
    { title: "Austrian Regionalliga West Champion", count: 1 },
    { title: "Winner Copa Centenario", count: 1 },
    { title: "Copa Libertadores Winner", count: 4 },
    { title: "English League Cup winner", count: 7 },
    { title: "UEFA Supercup Winner", count: 5 },
  ] });
  assert.deepEqual(result, {
    nationalCup: 3, championsLeague: 3, europaLeague: 3, conferenceLeague: 1,
    nationalLeague1: 8, nationalLeague2: 8, nationalLeague3: 4, nationalLeague4: 3, libertadores: 4,
  });
  const emptyHonours = countsFromAchievements({ achievements: [] });
  assert.equal(Object.values(emptyHonours).every((count) => count === 0), true);
  assert.equal(normalizedSearchAliases[normalize("M")], "Borussia Monchengladbach");
  assert.equal(normalizedSearchAliases[normalize("FC Juarez")], "FC Juarez");
  assert.equal(normalizedSearchAliases[normalize("Club Len")], "Club Leon");
  assert.equal(normalizedSearchAliases[normalize("AGF")], "Aarhus GF");
  assert.equal(normalizedVerifiedClubOverrides[normalize("FC Andorra")].id, "10718");
  assert.equal(normalizedVerifiedClubOverrides[normalize("Gimnasia")].id, "1106");
  assert.equal(countryMatches("España", "Andorra", "laliga2", "FC Andorra"), true);
  assert.equal(countryMatches("EE.UU.", "Canada", "mls", "Toronto FC"), true);
  assert.equal(matchClub(
    { name: "Vålerenga Fotball", country: "Noruega", league: "eliteserien" },
    [{ id: "reserve-1", name: "Vålerenga Fotball II", country: "Norway" }],
    "Vålerenga Fotball",
  ), null);
  assert.equal(matchClub(
    { name: "Vålerenga Fotball", country: "Noruega", league: "eliteserien" },
    [{ id: "first-1", name: "Vålerenga Fotball", country: "Norway" }],
    "Vålerenga Fotball",
  )?.id, "first-1");
  console.log("Transfermarkt honours parser, aliases and first-team safeguards: OK");
  process.exit(0);
}

function achievementsUrl(club) {
  const id = String(club.id);
  const sourceUrl = club.url ? new URL(club.url, "https://www.transfermarkt.com") : null;
  const slug = sourceUrl?.pathname.match(/^\/([^/]+)/)?.[1];
  return slug ? `https://www.transfermarkt.com/${slug}/erfolge/verein/${id}` : `https://www.transfermarkt.com/erfolge/verein/${id}`;
}

async function readJson(file, fallback) {
  try { return JSON.parse(await readFile(file, "utf8")); } catch { return fallback; }
}

const catalogue = await readJson(CATALOGUE_PATH, []);
if (!Array.isArray(catalogue) || catalogue.length === 0) throw new Error(`No se pudo leer el catálogo ${CATALOGUE_PATH}`);
const imported = await readJson(OUTPUT_PATH, {});
const log = await readJson(LOG_PATH, { completed: [], unresolved: [], failed: [] });
const retryProblems = args.has("retry-problems");
const problemNames = new Set([
  ...(log.unresolved ?? []),
  ...(log.failed ?? []).map((item) => item.name),
]);
const selected = only
  ? catalogue.filter((team) => only.has(normalize(team.name)))
  : retryProblems
    ? catalogue.filter((team) => problemNames.has(team.name))
    : catalogue.slice(from - 1, from - 1 + limit);

console.log(`Clubes del catálogo: ${catalogue.length}. A procesar: ${selected.length}. Pausa: ${delayMs} ms por petición.`);
console.log(retryProblems ? "Modo: reintentar solo los clubes pendientes/erróneos." : "La carga completa puede tardar aproximadamente media hora por el límite público del servicio.");

for (let index = 0; index < selected.length; index += 1) {
  const team = selected[index];
  const key = normalize(team.name);
  if (imported[key]) {
    // Limpia estados antiguos: un club importado no debe seguir contando como pendiente/error.
    log.completed = [...new Set([...(log.completed ?? []), team.name])];
    log.unresolved = (log.unresolved ?? []).filter((name) => name !== team.name);
    log.failed = (log.failed ?? []).filter((item) => item.name !== team.name);
    await writeFile(LOG_PATH, JSON.stringify(log, null, 2));
    console.log(`[${index + 1}/${selected.length}] ${team.name}: ya importado, se omite.`);
    continue;
  }
  try {
    const verifiedOverride = normalizedVerifiedClubOverrides[key];
    const alias = normalizedSearchAliases[normalize(team.name)];
    const queries = [...new Set([alias, team.name].filter(Boolean))];
    let match = verifiedOverride ? { ...verifiedOverride, country: team.country ?? null } : null;
    let lastSearchError = null;
    for (const query of match ? [] : queries) {
      try {
        const search = await getJsonWithRetry(`${API}/clubs/search/${encodeURIComponent(query.replaceAll("/", " "))}?page_number=1`);
        match = matchClub(team, searchResults(search), query);
        if (match) break;
      } catch (error) {
        lastSearchError = error;
        // Un alias puede no existir como búsqueda; se prueba el nombre original a continuación.
      }
    }
    if (!match) {
      if (lastSearchError && queries.length === 1) throw lastSearchError;
      log.unresolved = [...new Set([...(log.unresolved ?? []), team.name])];
      console.warn(`[${index + 1}/${selected.length}] ${team.name}: sin coincidencia exacta y segura${lastSearchError ? ` (${lastSearchError.message})` : ""}.`);
      await writeFile(LOG_PATH, JSON.stringify(log, null, 2));
      continue;
    }
    const payload = await getJsonWithRetry(`${API}/clubs/${encodeURIComponent(match.id)}/achievements`);
    const counts = countsFromAchievements(payload);
    imported[key] = {
      clubName: match.name,
      transfermarktId: String(match.id),
      transfermarktUrl: achievementsUrl(match),
      counts,
      verifiedAt: new Date().toISOString().slice(0, 10),
      source: SOURCE,
    };
    log.completed = [...new Set([...(log.completed ?? []), team.name])];
    log.unresolved = (log.unresolved ?? []).filter((name) => name !== team.name);
    log.failed = (log.failed ?? []).filter((item) => item.name !== team.name);
    await writeFile(OUTPUT_PATH, JSON.stringify(imported, null, 2));
    await writeFile(LOG_PATH, JSON.stringify(log, null, 2));
    console.log(`[${index + 1}/${selected.length}] ${team.name} → ${match.name} OK`);
  } catch (error) {
    log.failed = [...(log.failed ?? []).filter((item) => item.name !== team.name), { name: team.name, error: error.message, at: new Date().toISOString() }];
    await writeFile(LOG_PATH, JSON.stringify(log, null, 2));
    console.error(`[${index + 1}/${selected.length}] ${team.name}: ${error.message}`);
  }
}

console.log(`
Importados acumulados: ${Object.keys(imported).length}`);
console.log(`Sin coincidencia segura: ${(log.unresolved ?? []).length}`);
console.log(`Errores pendientes: ${(log.failed ?? []).length}`);
console.log(`Ficheros: ${OUTPUT_PATH} y ${LOG_PATH}`);
