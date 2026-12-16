import clubLogoColors from "./clubLogoColors.json";

/**
 * Identidad cromática de los clubes del catálogo.
 * Las paletas manuales tienen prioridad para los clubes cuya identidad está
 * bien establecida; el resto aprovecha una paleta derivada del escudo local.
 * Se comparte entre selección, ficha, centro de clubes y plantilla.
 */
export type ClubBrandColors = { primary: string; secondary: string; known: boolean };

type Palette = { primary: string; secondary: string };

function normalizeClubName(value: string): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, "and")
    .replace(/[^a-z0-9]/g, "");
}

const PALETTES: Record<string, Palette> = {
  // España
  "real madrid": { primary: "#D6B15E", secondary: "#FFFFFF" },
  "fc barcelona": { primary: "#A50044", secondary: "#004D98" },
  "atletico de madrid": { primary: "#CB3524", secondary: "#FFFFFF" },
  "athletic club": { primary: "#EE2523", secondary: "#FFFFFF" },
  "real sociedad": { primary: "#0067B1", secondary: "#FFFFFF" },
  "real betis": { primary: "#0B8F54", secondary: "#FFFFFF" },
  "villarreal cf": { primary: "#F6D800", secondary: "#153A70" },
  "valencia cf": { primary: "#F28C00", secondary: "#000000" },
  "sevilla fc": { primary: "#D71920", secondary: "#FFFFFF" },
  celta: { primary: "#8AC3EE", secondary: "#D71920" },
  "girona fc": { primary: "#CD2229", secondary: "#FFFFFF" },
  "rcd mallorca": { primary: "#E20613", secondary: "#000000" },
  "rayo vallecano": { primary: "#E53027", secondary: "#FFFFFF" },
  "ca osasuna": { primary: "#D91A21", secondary: "#14234A" },
  "getafe cf": { primary: "#005999", secondary: "#FFFFFF" },
  "d alaves": { primary: "#0F2F8C", secondary: "#FFFFFF" },
  "elche cf": { primary: "#00864A", secondary: "#FFFFFF" },
  elche: { primary: "#00864A", secondary: "#FFFFFF" },
  "rcd espanyol": { primary: "#007FC4", secondary: "#FFFFFF" },
  "levante ud": { primary: "#B5142C", secondary: "#14213D" },
  "r oviedo": { primary: "#0058A3", secondary: "#F4C542" },
  "ud las palmas": { primary: "#F5D000", secondary: "#00539B" },
  "cd leganes": { primary: "#0043A8", secondary: "#FFFFFF" },
  "r racing club": { primary: "#008747", secondary: "#000000" },
  "albacete bp": { primary: "#D71920", secondary: "#FFFFFF" },
  "burgos cf": { primary: "#A71930", secondary: "#111111" },
  "sd eibar": { primary: "#A21218", secondary: "#173C75" },
  "granada cf": { primary: "#C8102E", secondary: "#FFFFFF" },
  "r sporting": { primary: "#E30613", secondary: "#FFFFFF" },
  "cd castellon": { primary: "#F6D500", secondary: "#000000" },
  "rc deportivo": { primary: "#5CB9E6", secondary: "#FFFFFF" },
  "malaga cf": { primary: "#5FB8E8", secondary: "#FFFFFF" },
  "cordoba cf": { primary: "#176B45", secondary: "#FFFFFF" },
  "r valladolid cf": { primary: "#6A2C91", secondary: "#FFFFFF" },
  "cadiz cf": { primary: "#F6D500", secondary: "#00539B" },
  "ud almeria": { primary: "#D71920", secondary: "#FFFFFF" },
  "ad ceuta fc": { primary: "#0066B3", secondary: "#FFFFFF" },
  "fc andorra": { primary: "#E30613", secondary: "#1F3C88" },
  "real sociedad b": { primary: "#0067B1", secondary: "#FFFFFF" },
  "cd eldense": { primary: "#D71920", secondary: "#FFFFFF" },
  "cd tenerife": { primary: "#173A7A", secondary: "#FFFFFF" },
  "ce sabadell fc": { primary: "#0067B1", secondary: "#FFFFFF" },
  "celta fortuna": { primary: "#8AC3EE", secondary: "#D71920" },
  // Inglaterra y Escocia
  "manchester city": { primary: "#6CABDD", secondary: "#FFFFFF" },
  liverpool: { primary: "#C8102E", secondary: "#00B2A9" },
  arsenal: { primary: "#EF0107", secondary: "#FFFFFF" },
  chelsea: { primary: "#034694", secondary: "#FFFFFF" },
  spurs: { primary: "#132257", secondary: "#FFFFFF" },
  "man utd": { primary: "#DA291C", secondary: "#FBE122" },
  "newcastle utd": { primary: "#111111", secondary: "#FFFFFF" },
  "aston villa": { primary: "#670E36", secondary: "#95BFE5" },
  brighton: { primary: "#0057B8", secondary: "#FFFFFF" },
  "crystal palace": { primary: "#1B458F", secondary: "#C41230" },
  fulham: { primary: "#FFFFFF", secondary: "#000000" },
  "afc bournemouth": { primary: "#DA020E", secondary: "#000000" },
  brentford: { primary: "#E30613", secondary: "#FFFFFF" },
  "nottm forest": { primary: "#DD0000", secondary: "#FFFFFF" },
  everton: { primary: "#003399", secondary: "#FFFFFF" },
  "leeds united": { primary: "#FFCD00", secondary: "#1D428A" },
  sunderland: { primary: "#EB172B", secondary: "#FFFFFF" },
  "coventry city": { primary: "#75B9E7", secondary: "#FFFFFF" },
  "hull city": { primary: "#F5A623", secondary: "#111111" },
  "ipswich town": { primary: "#0057B8", secondary: "#D71920" },
  "fc schalke 04": { primary: "#004D9D", secondary: "#FFFFFF" },
  celtic: { primary: "#008A4B", secondary: "#FFFFFF" },
  rangers: { primary: "#0C3C8C", secondary: "#FFFFFF" },
  // Italia
  "lombardia fc": { primary: "#00529F", secondary: "#111111" },
  inter: { primary: "#0068A8", secondary: "#111111" },
  "ssc napoli": { primary: "#12A0D7", secondary: "#FFFFFF" },
  juventus: { primary: "#111111", secondary: "#FFFFFF" },
  "milano fc": { primary: "#C8102E", secondary: "#111111" },
  "ac milan": { primary: "#C8102E", secondary: "#111111" },
  "as roma": { primary: "#8E1F2F", secondary: "#F4A900" },
  latium: { primary: "#87CEEB", secondary: "#FFFFFF" },
  "bergamo calcio": { primary: "#1A5DAA", secondary: "#111111" },
  atalanta: { primary: "#1A5DAA", secondary: "#111111" },
  fiorentina: { primary: "#4B2682", secondary: "#FFFFFF" },
  bologna: { primary: "#94262F", secondary: "#1A2A55" },
  torino: { primary: "#8B1A1A", secondary: "#FFFFFF" },
  udinese: { primary: "#111111", secondary: "#FFFFFF" },
  genoa: { primary: "#C8102E", secondary: "#173C75" },
  cagliari: { primary: "#B4001F", secondary: "#00529B" },
  parma: { primary: "#F5D000", secondary: "#173C75" },
  lecce: { primary: "#E30613", secondary: "#F5D000" },
  como: { primary: "#0E2B7C", secondary: "#FFFFFF" },
  sassuolo: { primary: "#00713B", secondary: "#111111" },
  monza: { primary: "#D71920", secondary: "#FFFFFF" },
  venezia: { primary: "#111111", secondary: "#E97432" },
  frosinone: { primary: "#2980B9", secondary: "#F5D000" },
  // Alemania
  "fc bayern munchen": { primary: "#DC052D", secondary: "#FFFFFF" },
  "borussia dortmund": { primary: "#FDE100", secondary: "#111111" },
  "rb leipzig": { primary: "#DD0741", secondary: "#FFFFFF" },
  leverkusen: { primary: "#E32221", secondary: "#111111" },
  "vfb stuttgart": { primary: "#E32219", secondary: "#FFFFFF" },
  frankfurt: { primary: "#E1000F", secondary: "#111111" },
  "tsg hoffenheim": { primary: "#1961B5", secondary: "#FFFFFF" },
  "sv werder bremen": { primary: "#1D9053", secondary: "#FFFFFF" },
  "sc freiburg": { primary: "#E2231A", secondary: "#111111" },
  "1 fsv mainz 05": { primary: "#C3141E", secondary: "#FFFFFF" },
  "m gladbach": { primary: "#111111", secondary: "#FFFFFF" },
  "union berlin": { primary: "#EB1923", secondary: "#FFFFFF" },
  "fc augsburg": { primary: "#BA3733", secondary: "#FFFFFF" },
  "hamburger sv": { primary: "#0F1F4B", secondary: "#FFFFFF" },
  "1 fc koln": { primary: "#ED1C24", secondary: "#FFFFFF" },
  "sc paderborn 07": { primary: "#005CA9", secondary: "#111111" },
  "sv elversberg": { primary: "#111111", secondary: "#FFFFFF" },
  // Francia
  "paris sg": { primary: "#004170", secondary: "#DA291C" },
  om: { primary: "#2FAEE0", secondary: "#FFFFFF" },
  "as monaco": { primary: "#E1000F", secondary: "#FFFFFF" },
  ol: { primary: "#1D2A6C", secondary: "#D71920" },
  "losc lille": { primary: "#E20613", secondary: "#173C75" },
  "ogc nice": { primary: "#E2001A", secondary: "#111111" },
  "stade rennais fc": { primary: "#E2001A", secondary: "#111111" },
  strasbourg: { primary: "#0066B3", secondary: "#FFFFFF" },
  "rc lens": { primary: "#EFB810", secondary: "#D71920" },
  "toulouse fc": { primary: "#582C83", secondary: "#FFFFFF" },
  "stade brestois 29": { primary: "#C8102E", secondary: "#FFFFFF" },
  "angers sco": { primary: "#111111", secondary: "#FFFFFF" },
  "havre ac": { primary: "#00A8E0", secondary: "#111111" },
  "aj auxerre": { primary: "#0066B3", secondary: "#FFFFFF" },
  "paris fc": { primary: "#0066B3", secondary: "#FFFFFF" },
  "fc lorient": { primary: "#F58220", secondary: "#111111" },
  // Portugal y Países Bajos
  "fc porto": { primary: "#0050A4", secondary: "#FFFFFF" },
  "sl benfica": { primary: "#E30613", secondary: "#FFFFFF" },
  "sporting cp": { primary: "#008B47", secondary: "#FFFFFF" },
  "sc braga": { primary: "#E30613", secondary: "#FFFFFF" },
  ajax: { primary: "#D2122E", secondary: "#FFFFFF" },
  feyenoord: { primary: "#D71920", secondary: "#FFFFFF" },
  psv: { primary: "#D71920", secondary: "#FFFFFF" },
  az: { primary: "#D71920", secondary: "#FFFFFF" },
  "fc twente": { primary: "#D71920", secondary: "#FFFFFF" },
  // Argentina
  "boca juniors": { primary: "#003DA5", secondary: "#F5C400" },
  "river plate": { primary: "#FFFFFF", secondary: "#D71920" },
  "racing club": { primary: "#79C8E8", secondary: "#FFFFFF" },
  independiente: { primary: "#D71920", secondary: "#FFFFFF" },
  "san lorenzo": { primary: "#003B70", secondary: "#D71920" },
  estudiantes: { primary: "#D71920", secondary: "#FFFFFF" },
  "estudiantes de la plata": { primary: "#D71920", secondary: "#FFFFFF" },
  "velez sarsfield": { primary: "#FFFFFF", secondary: "#173C75" },
  "rosario central": { primary: "#F5D000", secondary: "#00539B" },
  newells: { primary: "#D71920", secondary: "#111111" },
  lanus: { primary: "#8B1E3F", secondary: "#FFFFFF" },
  banfield: { primary: "#006B45", secondary: "#FFFFFF" },
  huracan: { primary: "#FFFFFF", secondary: "#D71920" },
  "argentinos jrs": { primary: "#D71920", secondary: "#FFFFFF" },
  belgrano: { primary: "#69BCE8", secondary: "#111111" },
  talleres: { primary: "#0067A5", secondary: "#FFFFFF" },
  union: { primary: "#D71920", secondary: "#FFFFFF" },
  tigre: { primary: "#00539B", secondary: "#D71920" },
  platense: { primary: "#111111", secondary: "#FFFFFF" },
  // Estados Unidos, México y Brasil
  "inter miami": { primary: "#F7A8C4", secondary: "#111111" },
  "la galaxy": { primary: "#00245D", secondary: "#F4C542" },
  lafc: { primary: "#111111", secondary: "#C5A35A" },
  "atlanta united": { primary: "#A6192E", secondary: "#111111" },
  "seattle sounders": { primary: "#005A4A", secondary: "#69BE28" },
  "portland timbers": { primary: "#004812", secondary: "#D6A94A" },
  "sporting kc": { primary: "#91BCEB", secondary: "#111111" },
  "club america": { primary: "#F5D000", secondary: "#173C75" },
  "club leon": { primary: "#008C45", secondary: "#FFFFFF" },
  "club guadalajara": { primary: "#D71920", secondary: "#FFFFFF" },
  chivas: { primary: "#D71920", secondary: "#FFFFFF" },
  "club tigres": { primary: "#F5A800", secondary: "#173C75" },
  monterrey: { primary: "#00539B", secondary: "#FFFFFF" },
  pumas: { primary: "#173C75", secondary: "#F5C400" },
  "cf cruz azul": { primary: "#00539B", secondary: "#FFFFFF" },
  flamengo: { primary: "#C8102E", secondary: "#111111" },
  palmeiras: { primary: "#006B45", secondary: "#FFFFFF" },
  corinthians: { primary: "#111111", secondary: "#FFFFFF" },
  "sao paulo": { primary: "#D71920", secondary: "#111111" },
  santos: { primary: "#111111", secondary: "#FFFFFF" },
  gremio: { primary: "#00539B", secondary: "#111111" },
  // Turquía, Bélgica, Suiza, Arabia Saudí
  galatasaray: { primary: "#A32638", secondary: "#F5A623" },
  fenerbahce: { primary: "#173C75", secondary: "#F5D000" },
  besiktas: { primary: "#111111", secondary: "#FFFFFF" },
  trabzonspor: { primary: "#6A1B3F", secondary: "#69BCE8" },
  "club brugge": { primary: "#00539B", secondary: "#111111" },
  "rsc anderlecht": { primary: "#6F2C91", secondary: "#FFFFFF" },
  "r union st g": { primary: "#00539B", secondary: "#F5D000" },
  "bsc young boys": { primary: "#F5D000", secondary: "#111111" },
  "fc basilea 1893": { primary: "#D71920", secondary: "#00539B" },
  "servette fc": { primary: "#D71920", secondary: "#00539B" },
  "al hilal": { primary: "#0057B8", secondary: "#FFFFFF" },
  "al nassr": { primary: "#F5D000", secondary: "#173C75" },
  "al ahly": { primary: "#D71920", secondary: "#FFFFFF" },
  "al ittihad": { primary: "#111111", secondary: "#F5D000" },
  "al shabab": { primary: "#FFFFFF", secondary: "#111111" },
  "al qadsiah": { primary: "#D71920", secondary: "#F5D000" },
};

const ALIASES: Record<string, string> = {
  bocajuniors: "boca juniors",
  malaga: "malaga cf",
  "malaga cf": "malaga cf",
  riverplate: "river plate",
  manchesterunited: "man utd",
  "manchester city fc": "manchester city",
  "newcastle united": "newcastle utd",
  "tottenham hotspur": "spurs",
  tottenham: "spurs",
  "west ham united": "west ham",
  "west ham": "west ham",
  "nottingham forest": "nottm forest",
  "nott forest": "nottm forest",
  mgladbach: "m gladbach",
  "borussia monchengladbach": "m gladbach",
  "fc bayern": "fc bayern munchen",
  "schalke 04": "fc schalke 04",
  schalke: "fc schalke 04",
  "bayern munich": "fc bayern munchen",
  "bayern munchen": "fc bayern munchen",
  "ac milan": "ac milan",
  milan: "ac milan",
  "inter milan": "inter",
  internazionale: "inter",
  "atalanta bc": "atalanta",
  "ss lazio": "latium",
  lazio: "latium",
  "paris saint germain": "paris sg",
  psg: "paris sg",
  "olympique marseille": "om",
  marseille: "om",
  "olympique lyon": "ol",
  lyon: "ol",
  benfica: "sl benfica",
  "sporting lisbon": "sporting cp",
  porto: "fc porto",
  saopaulo: "sao paulo",
  gremio: "gremio",
  "club tigres": "club tigres",
  "club len": "club leon",
  "tigres uanl": "club tigres",
};

const NORMALIZED_PALETTES = new Map<string, Palette>(
  Object.entries(PALETTES).map(([name, palette]) => [normalizeClubName(name), palette]),
);
const NORMALIZED_ALIASES = new Map<string, string>(
  Object.entries(ALIASES).map(([alias, target]) => [
    normalizeClubName(alias),
    normalizeClubName(target),
  ]),
);
// Colores extraídos de los escudos locales del juego para ampliar la cobertura.
// Las paletas manuales anteriores tienen prioridad en los clubes con identidad conocida.
const LOGO_PALETTES = new Map<string, Palette>(Object.entries(clubLogoColors));

export function getClubBrandColors(
  name: string,
  fallbackPrimary = "#64748B",
  fallbackSecondary = "#E2E8F0",
): ClubBrandColors {
  const key = normalizeClubName(name);
  const direct = NORMALIZED_PALETTES.get(key);
  const aliased = NORMALIZED_ALIASES.get(key);
  const palette =
    direct ??
    (aliased ? (NORMALIZED_PALETTES.get(aliased) ?? LOGO_PALETTES.get(aliased)) : undefined) ??
    LOGO_PALETTES.get(key);
  return palette
    ? { ...palette, known: true }
    : { primary: fallbackPrimary, secondary: fallbackSecondary, known: false };
}
