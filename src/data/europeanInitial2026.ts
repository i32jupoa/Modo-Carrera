/**
 * Participantes reales de la fase liga 2026/27 (primera temporada del juego),
 * investigados el 2026-12-14. Fuentes: Wikipedia (2026-27 UEFA Champions
 * League / Europa League / Conference League league phase) y listas oficiales
 * de clubes de UEFA.com. Nombres tal y como existen en el catálogo del juego
 * (incl. ficticios tipo Lombardia FC = Inter); los clubes sin liga doméstica
 * jugable entran como invitados europeos con plantilla propia.
 */
export const EUROPEAN_INITIAL_2026: Record<"ucl" | "uel" | "uecl", string[]> = {
  ucl: [
    "Paris SG",
    "Arsenal",
    "Manchester City",
    "Man Utd",
    "Aston Villa",
    "Liverpool",
    "Lombardia FC",
    "SSC Napoli",
    "AS Roma",
    "Como",
    "FC Barcelona",
    "Real Madrid",
    "Villarreal CF",
    "Atlético de Madrid",
    "Real Betis",
    "FC Bayern München",
    "Borussia Dortmund",
    "RB Leipzig",
    "VfB Stuttgart",
    "RC Lens",
    "LOSC Lille",
    "PSV",
    "Feyenoord",
    "FC Porto",
    "Sporting CP",
    "Club Brugge",
    "Slavia Praga",
    "Galatasaray",
    "Shakhtar Donetsk",
    "Viking FK",
    "AEK Atenas",
    "LASK",
    "Sabah",
    "Slovan Bratislava",
    "FK Bodø/Glimt",
    "Fenerbahçe",
  ],
  uel: [
    "Crystal Palace",
    "AFC Bournemouth",
    "Sunderland",
    "Milano FC",
    "Juventus",
    "Real Sociedad",
    "Celta",
    "TSG Hoffenheim",
    "Leverkusen",
    "OM",
    "Stade Rennais FC",
    "AZ",
    "Torreense",
    "Celtic",
    "Hapoel Be'er Sheva",
    "Dinamo Zagreb",
    "Celje",
    "Levski Sofia",
    "OL",
    "N.E.C. Nimega",
    "R. Union St.-G.",
    "Sparta Praga",
    "Olympiacos",
    "SK Sturm Graz",
    "RSC Anderlecht",
    "Ararat-Armenia",
    "SL Benfica",
    "Beşiktaş",
    "Ferencváros",
    "Jagiellonia",
    "Lech Poznań",
    "Lillestrøm SK",
    "OFI Creta",
    "Omonia Nicosia",
    "RB Salzburgo",
    "Viktoria Plzeň",
  ],
  uecl: [
    "STVV",
    "Trabzonspor",
    "AGF",
    "FC Thun",
    "Mjällby AIF",
    "Red Star Belgrade",
    "Univ. Craiova",
    "CSKA Sofia",
    "Kairat",
    "Kauno Žalgiris",
    "Egnatia",
    "Iberia 1999",
    "Brighton",
    "Bergamo Calcio",
    "Getafe CF",
    "SC Freiburg",
    "AS Monaco",
    "Ajax",
    "SC Braga",
    "KAA Gent",
    "Jablonec",
    "Panathinaikos",
    "SK Brann",
    "Hajduk Split",
    "Hearts",
    "FC Nordsjælland",
    "F.C. København",
    "FC Midtjylland",
    "FC Lugano",
    "Pafos",
    "FC Twente",
    "Borac Banja Luka",
    "Riga",
    "KuPS",
    "Lincoln Red Imps",
    "Inter Club d'Escaldes",
  ],
};

/**
 * Orden real de asociaciones UEFA para el acceso 2026/27 (ranking 2025,
 * coeficientes 2020/21-2024/25), filtrado a las 24 asociaciones jugables.
 * Fuentes: reglamentos UEFA 2026/27 y Kassies, Access List 2026/2027 /
 * UEFA Country Ranking 2025. España es la asociación nº 3: sus cuatro
 * primeros van directos a la fase liga de Champions, sin previa.
 * Las asociaciones no jugables intercaladas (Israel 18ª, Serbia 22ª,
 * Eslovaquia 27ª...) no aparecen; por eso el rango dentro de la app de
 * Chipre en adelante es algo mejor que su rango UEFA real.
 */
export const EUROPEAN_ASSOCIATION_RANKING_2026: string[] = [
  "premier", // 1 Inglaterra
  "seriea", // 2 Italia
  "laliga", // 3 España
  "bundesliga", // 4 Alemania
  "ligue1", // 5 Francia
  "eredivisie", // 6 Países Bajos
  "ligaportugal", // 7 Portugal
  "1aproleague", // 8 Bélgica
  "ceskaliga", // 9 Chequia
  "trendyolsperlig", // 10 Turquía
  "eliteserien", // 11 Noruega
  "hellasliga", // 12 Grecia
  "austrianbundesliga", // 13 Austria
  "scottish", // 14 Escocia
  "ekstraklasa", // 15 Polonia
  "3fsuperliga", // 16 Dinamarca
  "bracksuperleague", // 17 Suiza
  "ligacyprus", // 19 Chipre
  "allsvenskan", // 20 Suecia
  "ligahrvatska", // 21 Croacia
  "ukrayinaliha", // 23 Ucrania
  "magyarliga", // 24 Hungría
  "superliga", // 25 Rumanía
  "sseairtricitypd", // 31 Irlanda
];

/** Coeficiente quinquenal real 2025 por asociación (Kassies/UEFA). */
export const EUROPEAN_ASSOCIATION_COEFFICIENTS_2026: Record<string, number> = {
  premier: 115.196,
  seriea: 97.231,
  laliga: 94.453,
  bundesliga: 86.331,
  ligue1: 73.093,
  eredivisie: 67.15,
  ligaportugal: 62.266,
  "1aproleague": 56.85,
  ceskaliga: 44.1,
  trendyolsperlig: 43.9,
  eliteserien: 39.687,
  hellasliga: 39.312,
  austrianbundesliga: 36.45,
  scottish: 35.55,
  ekstraklasa: 35.0,
  "3fsuperliga": 33.981,
  bracksuperleague: 33.625,
  ligacyprus: 27.537,
  allsvenskan: 27.125,
  ligahrvatska: 27.025,
  ukrayinaliha: 24.4,
  magyarliga: 24.0,
  superliga: 23.25,
  sseairtricitypd: 14.968,
};

/**
 * EPS 2026/27: Inglaterra y España tuvieron los dos mejores coeficientes
 * de la temporada 2025/26, así que su 5º clasificado (Liverpool y Real
 * Betis) entró directo en la fase liga de Champions.
 */
export const EUROPEAN_EPS_2026: string[] = ["premier", "laliga"];
