/**
 * Mapa central competición / copa nacional -> logo real.
 *
 * Los ficheros viven en `public/logos/competitions/` (descargados de
 * Wikipedia/Wikimedia; ver `public/logos/competitions/SOURCES.md`).
 * Cualquier UI que muestre una competición debe resolver el logo desde
 * aquí en vez de hardcodear rutas.
 */

export type CompetitionLogoInfo = {
  /** Nombre visible de la competición/copa. */
  name: string;
  /** Ruta pública del logo. */
  logo: string;
  /**
   * El logo lleva texto/trazos oscuros sobre transparente y se pierde
   * sobre la UI oscura: se pinta con un halo claro (drop-shadow) en vez
   * de una caja blanca detrás. Verificado en la contact sheet de la
   * fase 5 (`logos-contact-dark.png`).
   */
  halo?: boolean;
};

/**
 * Halo claro para logos con texto oscuro sobre la UI oscura.
 * Sin caja blanca: solo el contorno del propio logo brilla.
 */
export const DARK_LOGO_HALO_FILTER =
  "drop-shadow(0 0 2px rgba(255,255,255,0.85)) drop-shadow(0 0 6px rgba(255,255,255,0.45))";

/** Filtro CSS a aplicar a un logo resuelto (undefined si no lo necesita). */
export function logoHaloFilter(info?: CompetitionLogoInfo | null): string | undefined {
  return info?.halo ? DARK_LOGO_HALO_FILTER : undefined;
}

const BASE = "/logos/competitions";

/** Competiciones continentales. Claves = ids usados en el juego. */
export const CONTINENTAL_LOGOS: Record<string, CompetitionLogoInfo> = {
  ucl: { name: "UEFA Champions League", logo: `${BASE}/champions-league.svg` },
  "champions-league": { name: "UEFA Champions League", logo: `${BASE}/champions-league.svg` },
  uel: { name: "UEFA Europa League", logo: `${BASE}/europa-league.svg` },
  "europa-league": { name: "UEFA Europa League", logo: `${BASE}/europa-league.svg` },
  uecl: { name: "UEFA Conference League", logo: `${BASE}/conference-league.svg` },
  "conference-league": { name: "UEFA Conference League", logo: `${BASE}/conference-league.svg` },
  libertadores: { name: "Copa Libertadores", logo: `${BASE}/libertadores.svg`, halo: true },
  sudamericana: { name: "Copa Sudamericana", logo: `${BASE}/sudamericana.svg` },
  afc: { name: "AFC Champions League Elite", logo: `${BASE}/afc.svg` },
};

/** Logo genérico de copa nacional (fallback cuando no se conoce el país). */
export const NATIONAL_CUP_FALLBACK: CompetitionLogoInfo = {
  name: "Copa nacional",
  logo: `${BASE}/national-cup.svg`,
};

/**
 * Copa nacional de cada país con liga en el juego.
 * La clave es el país tal como aparece en `LEAGUES[*].country`
 * (src/data/teams.ts). El test `competitionLogos.test.ts` verifica que
 * todo país del catálogo está aquí y que el fichero existe.
 */
export const NATIONAL_CUPS: Record<string, CompetitionLogoInfo> = {
  España: { name: "Copa del Rey", logo: `${BASE}/cup-espana.svg` },
  Inglaterra: { name: "FA Cup", logo: `${BASE}/cup-inglaterra.svg` },
  Italia: { name: "Coppa Italia", logo: `${BASE}/cup-italia.svg` },
  Alemania: { name: "DFB-Pokal", logo: `${BASE}/cup-alemania.svg`, halo: true },
  Francia: { name: "Coupe de France", logo: `${BASE}/cup-francia.svg` },
  Portugal: { name: "Taça de Portugal", logo: `${BASE}/cup-portugal.png`, halo: true },
  "Países Bajos": { name: "KNVB Beker", logo: `${BASE}/cup-paises-bajos.png` },
  Turquía: { name: "Copa de Turquía", logo: `${BASE}/cup-turquia.webp` },
  "EE.UU.": { name: "U.S. Open Cup", logo: `${BASE}/cup-eeuu.svg`, halo: true },
  Argentina: { name: "Copa Argentina", logo: `${BASE}/cup-argentina.webp` },
  Rumanía: { name: "Cupa României", logo: `${BASE}/cup-rumania.svg` },
  Escocia: { name: "Scottish Cup", logo: `${BASE}/cup-escocia.webp` },
  Bélgica: { name: "Copa de Bélgica", logo: `${BASE}/cup-belgica.png` },
  Polonia: { name: "Copa de Polonia", logo: `${BASE}/cup-polonia.png` },
  Suiza: { name: "Copa Suiza", logo: `${BASE}/cup-suiza.webp` },
  Dinamarca: { name: "Copa de Dinamarca", logo: `${BASE}/cup-dinamarca.svg` },
  Suecia: { name: "Svenska Cupen", logo: `${BASE}/cup-suecia.webp` },
  Noruega: { name: "Copa de Noruega", logo: `${BASE}/cup-noruega.webp` },
  "Arabia Saudí": { name: "Copa del Rey de Arabia Saudí", logo: `${BASE}/cup-arabia-saudi.webp` },
  Austria: { name: "Copa de Austria", logo: `${BASE}/cup-austria.webp` },
  Grecia: { name: "Copa de Grecia", logo: `${BASE}/cup-grecia.png` },
  Brasil: { name: "Copa do Brasil", logo: `${BASE}/cup-brasil.svg`, halo: true },
  México: { name: "Copa MX", logo: `${BASE}/cup-mexico.svg`, halo: true },
  Colombia: { name: "Copa Colombia", logo: `${BASE}/cup-colombia.png` },
  Chile: { name: "Copa Chile", logo: `${BASE}/cup-chile.png` },
  Ecuador: { name: "Copa Ecuador", logo: `${BASE}/cup-ecuador.png` },
  Uruguay: { name: "Copa Uruguay", logo: `${BASE}/cup-uruguay.webp`, halo: true },
  Paraguay: { name: "Copa Paraguay", logo: `${BASE}/cup-paraguay.png` },
  Chequia: { name: "Copa Checa", logo: `${BASE}/cup-chequia.png` },
  Ucrania: { name: "Copa de Ucrania", logo: `${BASE}/cup-ucrania.svg` },
  Croacia: { name: "Copa de Croacia", logo: `${BASE}/cup-croacia.webp` },
  Chipre: { name: "Copa de Chipre", logo: `${BASE}/cup-chipre.png` },
  Hungría: { name: "Magyar Kupa", logo: `${BASE}/cup-hungria.webp` },
  Irlanda: { name: "FAI Cup", logo: `${BASE}/cup-irlanda.webp` },
  "Corea del Sur": { name: "Copa de Corea", logo: `${BASE}/cup-corea-del-sur.svg`, halo: true },
  China: { name: "Copa FA de China", logo: `${BASE}/cup-china.svg` },
  Australia: { name: "Australia Cup", logo: `${BASE}/cup-australia.webp` },
  India: { name: "Super Cup de India", logo: `${BASE}/cup-india.webp`, halo: true },
  Japón: { name: "Copa del Emperador", logo: `${BASE}/cup-japon.svg` },
};

function normalize(value: string): string {
  return String(value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Copa nacional de un país (fallback genérico si el país no está mapeado). */
export function getNationalCup(country?: string | null): CompetitionLogoInfo {
  if (country && NATIONAL_CUPS[country]) return NATIONAL_CUPS[country];
  return NATIONAL_CUP_FALLBACK;
}

/**
 * Resuelve el logo de una competición a partir de su id del juego
 * ("ucl", "uel", "uecl", "libertadores", "sudamericana", "afc", "cup")
 * o de su nombre visible ("Champions League", "Copa Libertadores"…).
 * Para "cup" pasa el país para obtener la copa nacional concreta.
 */
export function getCompetitionLogo(
  competition?: string | null,
  country?: string | null,
): CompetitionLogoInfo | null {
  if (!competition) return null;
  const key = normalize(competition);
  if (CONTINENTAL_LOGOS[key]) return CONTINENTAL_LOGOS[key];
  if (key === "cup" || key === "copa" || key === "copa nacional" || key === "national-cup") {
    return getNationalCup(country);
  }
  if (key.includes("libertadores")) return CONTINENTAL_LOGOS.libertadores;
  if (key.includes("sudamericana")) return CONTINENTAL_LOGOS.sudamericana;
  if (key.includes("afc") || key.includes("asia")) return CONTINENTAL_LOGOS.afc;
  if (key.includes("conference")) return CONTINENTAL_LOGOS.uecl;
  if (key.includes("europa league") || key === "uel") return CONTINENTAL_LOGOS.uel;
  if (key.includes("champions")) return CONTINENTAL_LOGOS.ucl;
  if (key.includes("copa") || key.includes("cup")) return getNationalCup(country);
  return null;
}
