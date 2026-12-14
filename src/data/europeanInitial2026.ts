/**
 * Participantes reales de la fase liga 2026/27 (primera temporada del juego),
 * investigados el 2026-12-14. Fuentes: Wikipedia (2026-27 UEFA Champions
 * League / Europa League / Conference League league phase) y listas oficiales
 * de clubes de UEFA.com. Nombres tal y como existen en el catálogo del juego
 * (incl. ficticios tipo Lombardia FC = Inter); los clubes sin liga doméstica
 * jugable entran como invitados europeos con plantilla propia.
 */
export const EUROPEAN_INITIAL_2026: Record<"ucl" | "uel" | "uecl", string[]> = {
  ucl: ["Paris SG", "Arsenal", "Manchester City", "Man Utd", "Aston Villa", "Liverpool", "Lombardia FC", "SSC Napoli", "AS Roma", "Como", "FC Barcelona", "Real Madrid", "Villarreal CF", "Atlético de Madrid", "Real Betis", "FC Bayern München", "Borussia Dortmund", "RB Leipzig", "VfB Stuttgart", "RC Lens", "LOSC Lille", "PSV", "Feyenoord", "FC Porto", "Sporting CP", "Club Brugge", "Slavia Praga", "Galatasaray", "Shakhtar Donetsk", "Viking FK", "AEK Atenas", "LASK", "Sabah", "Slovan Bratislava", "FK Bodø/Glimt", "Fenerbahçe"],
  uel: ["Crystal Palace", "AFC Bournemouth", "Sunderland", "Milano FC", "Juventus", "Real Sociedad", "Celta", "TSG Hoffenheim", "Leverkusen", "OM", "Stade Rennais FC", "AZ", "Torreense", "Celtic", "Hapoel Be'er Sheva", "Dinamo Zagreb", "Celje", "Levski Sofia", "OL", "N.E.C. Nimega", "R. Union St.-G.", "Sparta Praga", "Olympiacos", "SK Sturm Graz", "RSC Anderlecht", "Ararat-Armenia", "SL Benfica", "Beşiktaş", "Ferencváros", "Jagiellonia", "Lech Poznań", "Lillestrøm SK", "OFI Creta", "Omonia Nicosia", "RB Salzburgo", "Viktoria Plzeň"],
  uecl: ["STVV", "Trabzonspor", "AGF", "FC Thun", "Mjällby AIF", "Red Star Belgrade", "Univ. Craiova", "CSKA Sofia", "Kairat", "Kauno Žalgiris", "Egnatia", "Iberia 1999", "Brighton", "Bergamo Calcio", "Getafe CF", "SC Freiburg", "AS Monaco", "Ajax", "SC Braga", "KAA Gent", "Jablonec", "Panathinaikos", "SK Brann", "Hajduk Split", "Hearts", "FC Nordsjælland", "F.C. København", "FC Midtjylland", "FC Lugano", "Pafos", "FC Twente", "Borac Banja Luka", "Riga", "KuPS", "Lincoln Red Imps", "Inter Club d'Escaldes"],
};

/** Orden real de asociaciones UEFA (ranking 2025, ciclo 2024-27) para las ligas del juego. */
export const EUROPEAN_ASSOCIATION_RANKING_2026: string[] = [
  "premier", "seriea", "laliga", "bundesliga", "ligue1", "eredivisie",
  "ligaportugal", "trendyolsperlig", "1aproleague", "ceskaliga",
  "ekstraklasa", "hellasliga", "eliteserien", "austrianbundesliga",
  "3fsuperliga", "bracksuperleague", "ukrayinaliha", "ligahrvatska",
  "allsvenskan", "scottish", "superliga", "ligacyprus", "magyarliga",
  "sseairtricitypd",
];
