/**
 * Pool de clubes reales de segunda división por país (bloque F2).
 *
 * Donde la app no tiene segunda división jugable, el descenso se resuelve
 * con rotación contra este pool: clubes reales de la segunda categoría
 * actual (2025-26/2026, nombres aproximados a la composición vigente) con
 * fuerza estimada y sin plantilla completa jugable. Si un club del pool
 * asciende, entra en la liga con su escudo/fallback existente y la cantera
 * de emergencia le genera XI; si un club de la liga desciende, pasa al pool
 * y puede volver en temporadas siguientes. El tamaño del pool es constante
 * (cada ascenso se compensa con un descenso), así ninguna liga cambia de
 * número de equipos en el rollover.
 *
 * La división pool se identifica como `pool-<liga>` (p. ej.
 * `pool-ligaportugal`). Solo se materializa con fixtures cuando el equipo
 * del usuario desciende a ella («segunda simulada» jugable); el resto de
 * temporadas su clasificación se simula por fuerza y forma determinista.
 */

export type PoolClubDefinition = {
  name: string;
  /** Fuerza estimada global (media att/mid/def aproximada). */
  rating: number;
  city?: string;
};

export type PoolDivisionDefinition = {
  /** Liga jugable a la que alimenta el pool. */
  parentLeague: string;
  /** Nombre real de la segunda división. */
  divisionName: string;
  country: string;
  clubs: PoolClubDefinition[];
};

function clubs(entries: Array<[string, number]>): PoolClubDefinition[] {
  return entries.map(([name, rating]) => ({ name, rating }));
}

export const POOL_DIVISIONS: PoolDivisionDefinition[] = [
  {
    parentLeague: "leaguetwo",
    divisionName: "National League",
    country: "Inglaterra",
    clubs: clubs([
      ["Forest Green Rovers", 66],
      ["Southend United", 66],
      ["Carlisle United", 65],
      ["Hartlepool United", 64],
      ["Scunthorpe United", 64],
      ["Yeovil Town", 63],
      ["FC Halifax Town", 63],
      ["Altrincham", 62],
      ["Boreham Wood", 62],
      ["Gateshead", 61],
    ]),
  },
  {
    parentLeague: "laliga2",
    divisionName: "Primera Federación",
    country: "España",
    clubs: clubs([
      ["Real Murcia", 68],
      ["Hércules CF", 67],
      ["CD Lugo", 67],
      ["Ponferradina", 66],
      ["Gimnàstic de Tarragona", 66],
      ["UD Ibiza", 65],
      ["Unionistas de Salamanca", 65],
      ["FC Cartagena", 65],
      ["Mérida AD", 64],
      ["Zamora CF", 64],
    ]),
  },
  {
    parentLeague: "serieb",
    divisionName: "Serie C",
    country: "Italia",
    clubs: clubs([
      ["US Salernitana", 68],
      ["Catania FC", 67],
      ["Trapani Calcio", 66],
      ["FC Crotone", 66],
      ["Ternana Calcio", 65],
      ["AC Perugia", 65],
      ["Calcio Foggia", 64],
      ["SPAL", 64],
      ["Novara FC", 63],
      ["Calcio Lecco", 62],
    ]),
  },
  {
    parentLeague: "liga3",
    divisionName: "Regionalliga",
    country: "Alemania",
    clubs: clubs([
      ["Kickers Offenbach", 66],
      ["Chemnitzer FC", 65],
      ["Carl Zeiss Jena", 65],
      ["Hallescher FC", 64],
      ["VfB Lübeck", 64],
      ["FSV Frankfurt", 63],
      ["Babelsberg 03", 62],
      ["Wuppertaler SV", 62],
    ]),
  },
  {
    parentLeague: "ligue2",
    divisionName: "National",
    country: "Francia",
    clubs: clubs([
      ["Valenciennes FC", 67],
      ["FC Versailles", 66],
      ["Bourg-en-Bresse Péronnas", 65],
      ["US Concarneau", 65],
      ["LB Châteauroux", 64],
      ["Aubagne FC", 63],
      ["FC Villefranche Beaujolais", 63],
      ["Le Puy Foot", 62],
    ]),
  },
  {
    parentLeague: "ligaportugal",
    divisionName: "Liga Portugal 2",
    country: "Portugal",
    clubs: clubs([
      ["SC Farense", 71],
      ["GD Chaves", 70],
      ["FC Vizela", 70],
      ["Portimonense SC", 69],
      ["FC Penafiel", 68],
      ["CD Feirense", 67],
      ["Leixões SC", 67],
      ["UD Oliveirense", 66],
      ["CD Mafra", 65],
      ["Lusitânia Lourosa", 64],
    ]),
  },
  {
    parentLeague: "eredivisie",
    divisionName: "Eerste Divisie",
    country: "Países Bajos",
    clubs: clubs([
      ["De Graafschap", 70],
      ["FC Emmen", 69],
      ["Roda JC Kerkrade", 69],
      ["FC Den Bosch", 68],
      ["MVV Maastricht", 67],
      ["Helmond Sport", 66],
      ["FC Eindhoven", 66],
      ["VVV-Venlo", 65],
      ["FC Dordrecht", 65],
      ["TOP Oss", 63],
    ]),
  },
  {
    parentLeague: "1aproleague",
    divisionName: "Challenger Pro League",
    country: "Bélgica",
    clubs: clubs([
      ["SK Beveren", 69],
      ["Beerschot VA", 68],
      ["RWDM Brussels", 68],
      ["Patro Eisden", 67],
      ["Lierse SK", 66],
      ["KSC Lokeren", 65],
      ["RFC Seraing", 64],
      ["Francs Borains", 63],
    ]),
  },
  {
    parentLeague: "scottish",
    divisionName: "Scottish Championship",
    country: "Escocia",
    clubs: clubs([
      ["Ross County", 69],
      ["Ayr United", 67],
      ["Partick Thistle", 67],
      ["Raith Rovers", 66],
      ["Dunfermline Athletic", 65],
      ["Greenock Morton", 64],
      ["Arbroath", 63],
      ["Queen's Park", 63],
      ["Airdrieonians", 62],
      ["Hamilton Academical", 61],
    ]),
  },
  {
    parentLeague: "bracksuperleague",
    divisionName: "Challenge League",
    country: "Suiza",
    clubs: clubs([
      ["FC Aarau", 69],
      ["Yverdon Sport", 68],
      ["Neuchâtel Xamax", 67],
      ["FC Wil", 66],
      ["Stade Lausanne Ouchy", 66],
      ["Étoile Carouge", 65],
      ["FC Rapperswil-Jona", 64],
      ["Stade Nyonnais", 63],
      ["FC Bellinzona", 62],
      ["FC Schaffhausen", 61],
    ]),
  },
  {
    parentLeague: "austrianbundesliga",
    divisionName: "2. Liga",
    country: "Austria",
    clubs: clubs([
      ["FC Admira Wacker", 68],
      ["SKN St. Pölten", 67],
      ["SV Austria Salzburg", 66],
      ["First Vienna FC", 65],
      ["Kapfenberger SV", 64],
      ["SV Stripfing", 63],
      ["FC Hertha Wels", 62],
      ["SK Vorwärts Steyr", 61],
    ]),
  },
  {
    parentLeague: "3fsuperliga",
    divisionName: "1st Division",
    country: "Dinamarca",
    clubs: clubs([
      ["AaB", 69],
      ["Esbjerg fB", 67],
      ["Kolding IF", 66],
      ["Hvidovre IF", 65],
      ["HB Køge", 64],
      ["B.93", 63],
      ["Middelfart BK", 62],
      ["Aarhus Fremad", 61],
    ]),
  },
  {
    parentLeague: "ceskaliga",
    divisionName: "FNL (2. liga)",
    country: "Chequia",
    clubs: clubs([
      ["FC Zbrojovka Brno", 69],
      ["MFK Chrudim", 66],
      ["FC Vysočina Jihlava", 65],
      ["SFC Opava", 65],
      ["FK Viktoria Žižkov", 64],
      ["1. FK Příbram", 63],
      ["FC Vlašim", 62],
      ["MFK Prostějov", 61],
    ]),
  },
  {
    parentLeague: "superliga",
    divisionName: "Liga II",
    country: "Rumanía",
    clubs: clubs([
      ["CSA Steaua București", 68],
      ["FC Bihor Oradea", 66],
      ["CSM Reșița", 65],
      ["FC Metalul Buzău", 64],
      ["CS Dinamo București", 64],
      ["FC Gloria Bistrița", 63],
      ["AFC Chindia Târgoviște", 62],
      ["FC Bacău", 61],
    ]),
  },
  {
    parentLeague: "hellasliga",
    divisionName: "Super League 2",
    country: "Grecia",
    clubs: clubs([
      ["Iraklis Thessaloniki", 68],
      ["Kalamata FC", 67],
      ["Niki Volos", 66],
      ["Panionios", 65],
      ["Chania FC", 64],
      ["Anagennisi Karditsa", 63],
      ["GS Marko", 62],
      ["Kavala FC", 61],
    ]),
  },
  {
    parentLeague: "ligacyprus",
    divisionName: "Second Division",
    country: "Chipre",
    clubs: clubs([
      ["Nea Salamina Famagusta", 64],
      ["Doxa Katokopias", 63],
      ["MEAP Nisou", 62],
      ["ASIL Lysi", 61],
      ["Chalkanoras Idaliou", 60],
      ["Digenis Morphou", 60],
      ["Achyronas-Onisilos", 59],
      ["Spartakos Kitiou", 58],
    ]),
  },
  {
    parentLeague: "kleague1",
    divisionName: "K League 2",
    country: "Corea del Sur",
    clubs: clubs([
      ["Suwon Samsung Bluewings", 71],
      ["Seoul E-Land", 69],
      ["Busan IPark", 68],
      ["Seongnam FC", 68],
      ["Jeonnam Dragons", 67],
      ["Gyeongnam FC", 66],
      ["Chungnam Asan", 65],
      ["Gimpo FC", 64],
      ["Hwaseong FC", 63],
      ["Cheonan City", 62],
    ]),
  },
  {
    parentLeague: "magyarliga",
    divisionName: "NB II",
    country: "Hungría",
    clubs: clubs([
      ["Vasas FC", 67],
      ["Budapest Honvéd", 66],
      ["Szeged-Csanád", 64],
      ["BVSC-Zugló", 63],
      ["FC Ajka", 62],
      ["Budafoki MTE", 62],
      ["Békéscsaba 1912", 61],
      ["Kozármisleny", 60],
    ]),
  },
  {
    parentLeague: "ligahrvatska",
    divisionName: "Prva NL",
    country: "Croacia",
    clubs: clubs([
      ["HNK Šibenik", 67],
      ["NK Rudeš", 65],
      ["NK Orijent", 64],
      ["HNK Cibalia", 64],
      ["NK Dugopolje", 63],
      ["NK BSK Bijelo Brdo", 62],
      ["NK Karlovac 1919", 61],
      ["NK Sesvete", 60],
    ]),
  },
  {
    parentLeague: "sseairtricitypd",
    divisionName: "First Division",
    country: "Irlanda",
    clubs: clubs([
      ["Finn Harps", 63],
      ["Bray Wanderers", 62],
      ["Cobh Ramblers", 62],
      ["Treaty United", 61],
      ["Longford Town", 60],
      ["Athlone Town", 60],
      ["Wexford FC", 59],
      ["Kerry FC", 58],
    ]),
  },
  {
    parentLeague: "allsvenskan",
    divisionName: "Superettan",
    country: "Suecia",
    clubs: clubs([
      ["Helsingborgs IF", 69],
      ["Landskrona BoIS", 68],
      ["Örebro SK", 67],
      ["GIF Sundsvall", 66],
      ["IK Brage", 65],
      ["Trelleborgs FF", 64],
      ["Varbergs BoIS", 64],
      ["Falkenbergs FF", 63],
      ["Östersunds FK", 62],
      ["Utsiktens BK", 61],
    ]),
  },
  {
    parentLeague: "eliteserien",
    divisionName: "1. divisjon (OBOS-ligaen)",
    country: "Noruega",
    clubs: clubs([
      ["Stabæk Fotball", 68],
      ["Kongsvinger IL", 67],
      ["Sogndal Fotball", 66],
      ["Ranheim Fotball", 65],
      ["Moss FK", 64],
      ["Egersunds IK", 63],
      ["Raufoss IL", 63],
      ["Åsane Fotball", 62],
      ["IL Hødd", 61],
      ["Lyn 1896", 60],
    ]),
  },
  {
    parentLeague: "ekstraklasa",
    divisionName: "I liga",
    country: "Polonia",
    clubs: clubs([
      ["Puszcza Niepołomice", 70],
      ["Stal Mielec", 69],
      ["ŁKS Łódź", 68],
      ["Ruch Chorzów", 68],
      ["Polonia Warszawa", 67],
      ["Miedź Legnica", 66],
      ["GKS Tychy", 65],
      ["Odra Opole", 64],
      ["Znicz Pruszków", 63],
      ["Chrobry Głogów", 62],
    ]),
  },
  {
    parentLeague: "ukrayinaliha",
    divisionName: "Persha Liha",
    country: "Ucrania",
    clubs: clubs([
      ["FC Chornomorets Odesa", 69],
      ["FC Vorskla Poltava", 68],
      ["FC Inhulets Petrove", 66],
      ["FC Bukovyna Chernivtsi", 65],
      ["FC Livyi Bereh Kyiv", 64],
      ["FC Ahrobiznes Volochysk", 63],
      ["FC Prykarpattia", 62],
      ["FC Feniks-Mariupol", 61],
    ]),
  },
  {
    parentLeague: "trendyolsperlig",
    divisionName: "1. Lig",
    country: "Turquía",
    clubs: clubs([
      ["Sivasspor", 72],
      ["Hatayspor", 70],
      ["Adana Demirspor", 69],
      ["Boluspor", 68],
      ["Sakaryaspor", 68],
      ["Bandırmaspor", 67],
      ["Keçiörengücü", 66],
      ["Manisa FK", 65],
      ["Ümraniyespor", 64],
      ["İstanbulspor", 63],
    ]),
  },
  {
    parentLeague: "brasileirao",
    divisionName: "Brasileirão Série B",
    country: "Brasil",
    clubs: clubs([
      ["Fortaleza EC", 74],
      ["Ceará SC", 73],
      ["Sport Recife", 72],
      ["EC Juventude", 71],
      ["América Mineiro", 70],
      ["Goiás EC", 70],
      ["Vila Nova FC", 69],
      ["Operário Ferroviário", 68],
      ["CRB", 67],
      ["Avaí FC", 67],
    ]),
  },
  {
    parentLeague: "chileprimera",
    divisionName: "Primera B",
    country: "Chile",
    clubs: clubs([
      ["Santiago Wanderers", 68],
      ["Cobreloa", 67],
      ["Unión Española", 67],
      ["Deportes Iquique", 66],
      ["Deportes Antofagasta", 65],
      ["Rangers de Talca", 64],
      ["Deportes Temuco", 63],
      ["Curicó Unido", 62],
    ]),
  },
  {
    parentLeague: "j1league",
    divisionName: "J2 League",
    country: "Japón",
    clubs: clubs([
      ["Hokkaido Consadole Sapporo", 72],
      ["Júbilo Iwata", 71],
      ["Albirex Niigata", 70],
      ["Yokohama FC", 70],
      ["Shonan Bellmare", 69],
      ["Sagan Tosu", 68],
      ["Tokushima Vortis", 67],
      ["Vegalta Sendai", 67],
      ["Omiya Ardija", 66],
      ["Iwaki FC", 65],
    ]),
  },
  {
    parentLeague: "csl",
    divisionName: "China League One",
    country: "China",
    clubs: clubs([
      ["Guangxi Pingguo", 68],
      ["Shaanxi Union", 67],
      ["Guangdong GZ-Power", 66],
      ["Yanbian Longding", 65],
      ["Shijiazhuang Gongfu", 64],
      ["Suzhou Dongwu", 63],
      ["Nanjing City", 62],
      ["Foshan Nanshi", 61],
    ]),
  },
  {
    parentLeague: "roshnsaudileague",
    divisionName: "Saudi First Division",
    country: "Arabia Saudí",
    clubs: clubs([
      ["Al Wehda", 71],
      ["Al Orobah", 69],
      ["Al Tai", 68],
      ["Al Jabalain", 67],
      ["Al Batin", 66],
      ["Al Adalah", 65],
      ["Al Jubail", 64],
      ["Al Bukiryah", 63],
    ]),
  },
  {
    parentLeague: "isl",
    divisionName: "I-League",
    country: "India",
    clubs: clubs([
      ["Gokulam Kerala", 65],
      ["Real Kashmir FC", 64],
      ["Sreenidi Deccan", 64],
      ["Shillong Lajong", 63],
      ["Dempo SC", 62],
      ["Namdhari FC", 61],
      ["Aizawl FC", 60],
      ["Rajasthan United", 59],
    ]),
  },
  {
    parentLeague: "paraguayprimera",
    divisionName: "División Intermedia",
    country: "Paraguay",
    clubs: clubs([
      ["Deportivo Capiatá", 67],
      ["River Plate Asunción", 66],
      ["Sportivo Carapeguá", 66],
      ["Fernando de la Mora", 65],
      ["Deportivo Santaní", 65],
      ["Independiente FBC", 64],
      ["12 de Octubre", 64],
      ["Resistencia SC", 63],
      ["Guaireña FC", 63],
      ["Martín Ledesma", 62],
    ]),
  },
  {
    parentLeague: "ligaproecuador",
    divisionName: "LigaPro Serie B",
    country: "Ecuador",
    clubs: clubs([
      ["9 de Octubre", 68],
      ["Atlético Santo Domingo", 67],
      ["Gualaceo SC", 66],
      ["Cumbayá FC", 66],
      ["Leones del Norte", 65],
      ["Vargas Torres", 64],
      ["Atlético Vinotinto", 64],
      ["Imbabura SC", 63],
      ["Chacaritas FC", 62],
      ["San Antonio FC", 62],
    ]),
  },
  {
    parentLeague: "lpf",
    divisionName: "Primera Nacional",
    country: "Argentina",
    clubs: clubs([
      ["Godoy Cruz", 68],
      ["San Martín de San Juan", 66],
      ["Colón de Santa Fe", 66],
      ["San Martín de Tucumán", 65],
      ["Deportivo Madryn", 65],
      ["Chacarita Juniors", 64],
      ["Quilmes", 64],
      ["Ferro Carril Oeste", 64],
      ["Atlanta", 63],
      ["Patronato", 63],
    ]),
  },
  {
    parentLeague: "ligabetplay",
    divisionName: "Torneo BetPlay",
    country: "Colombia",
    clubs: clubs([
      ["Envigado FC", 67],
      ["Unión Magdalena", 66],
      ["Deportes Quindío", 66],
      ["Real Cartagena", 65],
      ["Inter de Palmira", 65],
      ["Patriotas", 64],
      ["Boca Juniors de Cali", 64],
      ["Independiente Valle del Cauca", 63],
      ["Bogotá FC", 63],
      ["Itagüí Leones", 62],
    ]),
  },
  {
    parentLeague: "uruguayprimera",
    divisionName: "Segunda División Profesional",
    country: "Uruguay",
    clubs: clubs([
      ["Plaza Colonia", 67],
      ["River Plate Montevideo", 66],
      ["Rentistas", 66],
      ["Fénix", 65],
      ["Miramar Misiones", 65],
      ["Colón Montevideo", 64],
      ["Atenas de San Carlos", 64],
      ["Cerrito", 63],
      ["Oriental", 63],
      ["La Luz", 62],
    ]),
  },
];

export function poolDivisionFor(parentLeague: string): PoolDivisionDefinition | undefined {
  return POOL_DIVISIONS.find((division) => division.parentLeague === parentLeague);
}

export function poolClubSlug(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "");
}

export function poolClubId(parentLeague: string, name: string): string {
  return `pool-${parentLeague}-${poolClubSlug(name)}`;
}

const POOL_COLORS: Array<[string, string]> = [
  ["#b91c1c", "#ffffff"],
  ["#1d4ed8", "#ffffff"],
  ["#15803d", "#ffffff"],
  ["#f59e0b", "#111827"],
  ["#7c3aed", "#ffffff"],
  ["#0f766e", "#ffffff"],
  ["#111827", "#facc15"],
  ["#be123c", "#ffffff"],
  ["#0369a1", "#ffffff"],
  ["#ea580c", "#ffffff"],
];

export type PoolTeam = {
  id: string;
  name: string;
  short: string;
  city: string;
  league: string;
  att: number;
  mid: number;
  def: number;
  stars: string[];
  color: string;
  secondaryColor: string;
  category: "Modesto";
  budget: number;
};

/** Equipos pool como objetos Team compatibles (sin plantilla completa). */
export const POOL_TEAMS: PoolTeam[] = POOL_DIVISIONS.flatMap((division) =>
  division.clubs.map((club, index) => {
    const [color, secondaryColor] =
      POOL_COLORS[(index + division.parentLeague.length) % POOL_COLORS.length];
    const words = club.name
      .replace(/^(FC|CD|UD|SC|AC|NK|HNK|SK|FK|CF|SD|RC|Real|Deportes)\s+/i, "")
      .split(/\s+/);
    const short = (
      words
        .map((word) => word[0])
        .join("")
        .slice(0, 3) || club.name.slice(0, 3)
    ).toUpperCase();
    return {
      id: poolClubId(division.parentLeague, club.name),
      name: club.name,
      short,
      city: club.city ?? words[0] ?? club.name,
      league: `pool-${division.parentLeague}`,
      att: club.rating,
      mid: Math.max(50, club.rating - 1),
      def: Math.max(50, club.rating - 2),
      stars: [],
      color,
      secondaryColor,
      category: "Modesto" as const,
      budget: 2,
    };
  }),
);

/**
 * Invitado Intercontinental: campeón CAF real de la primera temporada.
 * No hay liga sudafricana jugable; vive como club pool para poder
 * materializar una plantilla creíble cuando juega contra el usuario.
 */
export const MAMELODI_SUNDOWNS_TEAM: PoolTeam = {
  id: "mamelodisundowns",
  name: "Mamelodi Sundowns",
  short: "MSU",
  city: "Pretoria",
  league: "pool-cafchampions",
  att: 74,
  mid: 73,
  def: 72,
  stars: [],
  color: "#facc15",
  secondaryColor: "#15803d",
  category: "Modesto",
  budget: 8,
};

POOL_TEAMS.push(MAMELODI_SUNDOWNS_TEAM);

export const POOL_TEAM_BY_ID = new Map(POOL_TEAMS.map((team) => [team.id, team] as const));

export function isPoolTeamId(teamId: string | undefined | null): boolean {
  return Boolean(teamId && POOL_TEAM_BY_ID.has(teamId));
}
