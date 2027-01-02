/**
 * Identidad visual de cada competición: dos colores propios, el motivo del
 * fondo y la foto opcional. La usan todas las pantallas de Competiciones a
 * través de `CompetitionPage`, que publica --cp y --cp-2 como variables CSS.
 *
 * Las competiciones internacionales salen de los tokens --comp-* de
 * styles.css (los mismos del calendario). La Liga cambia con cada campeonato
 * y la Copa y las Supercopas con cada país.
 *
 * Fotos: public/competiciones/<photo>.webp (también vale .png o .jpg).
 * Mientras no existan se ve el fondo dibujado.
 */
export type CompetitionSkinKey =
  | "league"
  | "cup"
  | "ucl"
  | "uel"
  | "uecl"
  | "libertadores"
  | "sudamericana"
  | "afc"
  | "supercup"
  | "concacaf"
  | "clubworld";

export type CompetitionMotif =
  | "pitch"
  | "ribbons"
  | "stars"
  | "energy"
  | "hex"
  | "sun"
  | "waves"
  | "arcs"
  | "diamonds"
  | "chevrons"
  | "globe"
  | "spotlights"
  | "pulse";

export type CompetitionSkin = {
  /** Color principal. */
  main: string;
  /** Color de apoyo. */
  second: string;
  motif: CompetitionMotif;
  /** Nombre del archivo en public/competiciones, sin extensión. */
  photo: string;
};

type Palette = readonly [main: string, second: string];

const SKINS: Record<CompetitionSkinKey, CompetitionSkin> = {
  league: { main: "var(--comp-league)", second: "#e8ecf4", motif: "pitch", photo: "liga" },
  cup: { main: "var(--comp-cup)", second: "#e8ecf4", motif: "ribbons", photo: "copa" },
  ucl: { main: "var(--comp-ucl)", second: "#cfdcff", motif: "stars", photo: "champions" },
  uel: { main: "var(--comp-uel)", second: "#ffd08a", motif: "energy", photo: "europa" },
  uecl: { main: "var(--comp-uecl)", second: "#d9ffe0", motif: "hex", photo: "conference" },
  libertadores: {
    main: "var(--comp-libertadores)",
    second: "#d6452f",
    motif: "sun",
    photo: "libertadores",
  },
  sudamericana: {
    main: "var(--comp-sudamericana)",
    second: "#3f6fe6",
    motif: "waves",
    photo: "sudamericana",
  },
  afc: { main: "var(--comp-afc)", second: "#9a78e8", motif: "arcs", photo: "afc" },
  supercup: {
    main: "var(--comp-supercup)",
    second: "#ffcf70",
    motif: "diamonds",
    photo: "supercopas",
  },
  concacaf: {
    main: "var(--comp-concacaf)",
    second: "#ffd76a",
    motif: "chevrons",
    photo: "concacaf",
  },
  clubworld: {
    main: "var(--comp-intercontinental)",
    second: "#f0cf83",
    motif: "globe",
    photo: "intercontinental",
  },
};

const WHITE = "#e8ecf4";

/** Colores de cada país: copa nacional, supercopa y ligas sin color propio. */
const COUNTRY_PALETTES: Record<string, Palette> = {
  España: ["#e5263f", "#ffc72c"],
  Inglaterra: ["#e4263a", "#c9d3e6"],
  Italia: ["#12a862", "#e5314a"],
  Alemania: ["#22a565", "#e5c15a"],
  Francia: ["#3f72ff", "#ef4135"],
  Portugal: ["#14995e", "#e4303a"],
  "Países Bajos": ["#ff7a1a", "#4a78dd"],
  Turquía: ["#e6202a", WHITE],
  "EE.UU.": ["#4a78e8", "#e0324b"],
  Argentina: ["#74b4e4", "#f6b92e"],
  Rumanía: ["#3a6ae0", "#fcd116"],
  Escocia: ["#3a74ea", WHITE],
  Bélgica: ["#f4d02a", "#ef3340"],
  Polonia: ["#e4304a", WHITE],
  Suiza: ["#e33434", WHITE],
  Dinamarca: ["#dc3046", WHITE],
  Suecia: ["#3086d8", "#fecc00"],
  Noruega: ["#de3444", "#4a70d4"],
  "Arabia Saudí": ["#22a45e", "#e8d9a0"],
  Austria: ["#e23644", WHITE],
  Grecia: ["#3686e6", WHITE],
  Brasil: ["#1fbb5c", "#ffdf00"],
  México: ["#12a862", "#e4304a"],
  Colombia: ["#fcd116", "#3a6ae0"],
  Chile: ["#e2304a", "#4a78e8"],
  Ecuador: ["#ffd100", "#3a6ae0"],
  Uruguay: ["#5caae8", "#f6c244"],
  Paraguay: ["#e2304a", "#4a78e8"],
  Chequia: ["#447ce0", "#e2304a"],
  Ucrania: ["#4490f4", "#ffd500"],
  Croacia: ["#ea3044", "#5080e4"],
  Chipre: ["#ec9034", "#74ad5c"],
  Hungría: ["#dc424f", "#45a56a"],
  Irlanda: ["#22ac66", "#ff8a3c"],
  "Corea del Sur": ["#e63c52", "#4a78d8"],
  China: ["#ee3636", "#ffde00"],
  Australia: ["#24a868", "#ffcd00"],
  India: ["#ff9933", "#30ae50"],
  Japón: ["#e43252", WHITE],
};

/** Ligas con color propio; el resto usa el de su país. */
const LEAGUE_PALETTES: Record<string, Palette> = {
  laliga: ["#ff4b44", "#ffb02e"],
  laliga2: ["#14d8c8", "#2f86c9"],
  premier: ["#c455ee", "#04e3f0"],
  championship: ["#d8b45a", "#5577dd"],
  leagueone: ["#e23a46", "#5577dd"],
  leaguetwo: ["#e23a46", WHITE],
  bundesliga: ["#ea1c30", WHITE],
  bundesliga2: ["#ea1c30", "#9aa3ad"],
  liga3: ["#c3cad4", "#ea1c30"],
  ligue1: ["#cdf02a", "#4668ff"],
  ligue2: ["#5a84ff", "#cdf02a"],
  seriea: ["#2491ff", "#27d3c3"],
  serieb: ["#1ea85f", "#ee7a2e"],
  mls: ["#e4384c", "#4a78e8"],
  brasileirao: ["#c6e22b", "#1da04b"],
  trendyolsperlig: ["#ea2c33", "#c3cad4"],
  ligaportugal: ["#3a74ff", "#22bb84"],
  roshnsaudileague: ["#35c578", "#4a94ff"],
  "1aproleague": ["#e43c36", "#f2c230"],
  hellasliga: ["#2495e4", WHITE],
  eredivisie: ["#3a84ec", "#ff7a1a"],
  lpf: ["#e8c35a", "#5bc0eb"],
  ligabbvamx: ["#b8d432", "#ea4a34"],
  ceskaliga: ["#5a74f4", "#e2304a"],
  eliteserien: ["#2a8eec", "#e23a50"],
  scottish: ["#6a84ec", "#f5c242"],
  "3fsuperliga": ["#e23a50", "#9fb0d0"],
  kleague1: ["#ee4040", "#6480e0"],
  uruguayprimera: ["#4a94ea", "#f6c244"],
  magyarliga: ["#74c436", "#ec4a40"],
  bracksuperleague: ["#e62a68", WHITE],
  ligabetplay: ["#3a84e6", "#f2c230"],
  austrianbundesliga: ["#e42a34", "#ffd100"],
  csl: ["#f28026", "#e83a34"],
  ekstraklasa: ["#3a74ff", "#e63448"],
  chileprimera: ["#f5c818", "#447ce6"],
  superliga: ["#f03630", "#fcd116"],
  allsvenskan: ["#3a84e0", "#ffd43b"],
  isl: ["#4a86e6", "#f45a34"],
  sseairtricitypd: ["#22c8c4", "#22ac66"],
  j1league: ["#e6224e", WHITE],
};

/** Historia y palmarés: el color del club y el oro de las copas. */
export const HISTORY_SKIN: CompetitionSkin = {
  main: "var(--club)",
  second: "#f0cf83",
  motif: "spotlights",
  photo: "historia",
};

export function competitionSkin(
  key: CompetitionSkinKey,
  scope: { league?: string | null; country?: string | null } = {},
): CompetitionSkin {
  const base = SKINS[key];
  const palette =
    (key === "league" && scope.league ? LEAGUE_PALETTES[scope.league] : undefined) ??
    (scope.country && ["league", "cup", "supercup"].includes(key)
      ? COUNTRY_PALETTES[scope.country]
      : undefined);
  return palette ? { ...base, main: palette[0], second: palette[1] } : base;
}

/** Centro de Clubes: el color de la liga que se mira… */
export function clubsSkin(league: string, country?: string | null): CompetitionSkin {
  return { ...competitionSkin("league", { league, country }), motif: "globe", photo: "clubes" };
}

/** …y el del club cuando se abre su ficha. */
export function clubSkin(team: { color?: string; secondaryColor?: string }): CompetitionSkin {
  const main = team.color || "var(--club)";
  return { main, second: team.secondaryColor || main, motif: "pitch", photo: "clubes" };
}

/** Premios: la noche de gala, en oro. */
export const AWARDS_SKIN: CompetitionSkin = {
  main: "#a87a22",
  second: "#f6dd9a",
  motif: "spotlights",
  photo: "premios",
};

/** Estadísticas de equipo: el color del club sobre una pizarra. */
export const TEAM_STATS_SKIN: CompetitionSkin = {
  main: "var(--club)",
  second: "color-mix(in oklab, var(--club) 42%, white)",
  motif: "chevrons",
  photo: "estadisticas",
};

/** Lesiones: el color del club con el latido de un monitor. */
export const INJURIES_SKIN: CompetitionSkin = {
  main: "var(--club)",
  second: "#ff6b6b",
  motif: "pulse",
  photo: "lesiones",
};

/** Buzón: el color del club, sobrio, para leer. */
export const INBOX_SKIN: CompetitionSkin = {
  main: "var(--club)",
  second: "color-mix(in oklab, var(--club) 42%, white)",
  motif: "arcs",
  photo: "buzon",
};
