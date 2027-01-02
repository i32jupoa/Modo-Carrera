import generatedHonours from "./transfermarktHonours.generated.json";

export type ClubHonoursCounts = {
  nationalCup: number | null;
  championsLeague: number | null;
  europaLeague: number | null;
  conferenceLeague: number | null;
  nationalLeague1: number | null;
  nationalLeague2: number | null;
  nationalLeague3: number | null;
  nationalLeague4: number | null;
  libertadores: number | null;
};

export type ClubHonoursRecord = {
  clubName: string;
  transfermarktId: string;
  transfermarktUrl: string;
  counts: ClubHonoursCounts;
  verifiedAt: string;
  source: "Transfermarkt";
};

const verifiedSeed: Record<string, ClubHonoursRecord> = {
  "liverpool": {
    clubName: "Liverpool FC", transfermarktId: "31", transfermarktUrl: "https://www.transfermarkt.com/liverpool-fc/erfolge/verein/31", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: 8, championsLeague: 6, europaLeague: 3, conferenceLeague: 0, nationalLeague1: 20, nationalLeague2: 4, nationalLeague3: 0, nationalLeague4: 0, libertadores: 0 },
  },
  "manchester city": {
    clubName: "Manchester City", transfermarktId: "281", transfermarktUrl: "https://www.transfermarkt.com/manchester-city/erfolge/verein/281", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: 8, championsLeague: 1, europaLeague: 0, conferenceLeague: 0, nationalLeague1: 10, nationalLeague2: 7, nationalLeague3: 0, nationalLeague4: 0, libertadores: 0 },
  },
  "manchester united": {
    clubName: "Manchester United", transfermarktId: "985", transfermarktUrl: "https://www.transfermarkt.com/manchester-united/erfolge/verein/985", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: 13, championsLeague: 3, europaLeague: 1, conferenceLeague: 0, nationalLeague1: 20, nationalLeague2: 2, nationalLeague3: 0, nationalLeague4: 0, libertadores: 0 },
  },
  "chelsea": {
    clubName: "Chelsea FC", transfermarktId: "631", transfermarktUrl: "https://www.transfermarkt.com/chelsea-fc/erfolge/verein/631", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: 8, championsLeague: 2, europaLeague: 2, conferenceLeague: 1, nationalLeague1: 6, nationalLeague2: 2, nationalLeague3: 0, nationalLeague4: 0, libertadores: 0 },
  },
  "real madrid": {
    clubName: "Real Madrid", transfermarktId: "418", transfermarktUrl: "https://www.transfermarkt.com/real-madrid/erfolge/verein/418", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: 20, championsLeague: 15, europaLeague: 2, conferenceLeague: 0, nationalLeague1: 36, nationalLeague2: 0, nationalLeague3: 0, nationalLeague4: 0, libertadores: 0 },
  },
  "fc barcelona": {
    clubName: "FC Barcelona", transfermarktId: "131", transfermarktUrl: "https://www.transfermarkt.com/fc-barcelona/erfolge/verein/131", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: 32, championsLeague: 5, europaLeague: 0, conferenceLeague: 0, nationalLeague1: 29, nationalLeague2: 0, nationalLeague3: 0, nationalLeague4: 0, libertadores: 0 },
  },
  "atletico de madrid": {
    clubName: "Atlético de Madrid", transfermarktId: "13", transfermarktUrl: "https://www.transfermarkt.com/atletico-de-madrid/erfolge/verein/13", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: 10, championsLeague: 0, europaLeague: 3, conferenceLeague: 0, nationalLeague1: 11, nationalLeague2: 1, nationalLeague3: 0, nationalLeague4: 0, libertadores: 0 },
  },
  "ac milan": {
    clubName: "AC Milan", transfermarktId: "5", transfermarktUrl: "https://www.transfermarkt.com/ac-milan/erfolge/verein/5", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: 5, championsLeague: 7, europaLeague: 0, conferenceLeague: 0, nationalLeague1: 19, nationalLeague2: 2, nationalLeague3: 0, nationalLeague4: 0, libertadores: 0 },
  },
  "inter milan": {
    clubName: "Inter Milan", transfermarktId: "46", transfermarktUrl: "https://www.transfermarkt.com/inter-de-milan/erfolge/verein/46", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: 10, championsLeague: 3, europaLeague: 3, conferenceLeague: 0, nationalLeague1: 21, nationalLeague2: 0, nationalLeague3: 0, nationalLeague4: 0, libertadores: 0 },
  },
  "juventus": {
    clubName: "Juventus FC", transfermarktId: "506", transfermarktUrl: "https://www.transfermarkt.com/juventus-fc/erfolge/verein/506", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: 15, championsLeague: 2, europaLeague: 3, conferenceLeague: 0, nationalLeague1: 36, nationalLeague2: 1, nationalLeague3: 0, nationalLeague4: 0, libertadores: 0 },
  },
  "ssc napoli": {
    clubName: "SSC Napoli", transfermarktId: "6195", transfermarktUrl: "https://www.transfermarkt.com/ssc-napoli/erfolge/verein/6195", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: 6, championsLeague: 0, europaLeague: 1, conferenceLeague: 0, nationalLeague1: 4, nationalLeague2: 1, nationalLeague3: 1, nationalLeague4: 0, libertadores: 0 },
  },
  "as roma": {
    clubName: "AS Roma", transfermarktId: "12", transfermarktUrl: "https://www.transfermarkt.com/as-rom/erfolge/verein/12", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: 9, championsLeague: 0, europaLeague: 0, conferenceLeague: 1, nationalLeague1: 3, nationalLeague2: 1, nationalLeague3: 0, nationalLeague4: 0, libertadores: 0 },
  },
  "bayern munich": {
    clubName: "Bayern Munich", transfermarktId: "27", transfermarktUrl: "https://www.transfermarkt.com/fc-bayern-munchen/erfolge/verein/27", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: 21, championsLeague: 6, europaLeague: 1, conferenceLeague: 0, nationalLeague1: 35, nationalLeague2: 0, nationalLeague3: 0, nationalLeague4: 0, libertadores: 0 },
  },
  "borussia dortmund": {
    clubName: "Borussia Dortmund", transfermarktId: "16", transfermarktUrl: "https://www.transfermarkt.com/borussia-dortmund/erfolge/verein/16", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: 5, championsLeague: 1, europaLeague: 0, conferenceLeague: 0, nationalLeague1: 8, nationalLeague2: 0, nationalLeague3: 0, nationalLeague4: 0, libertadores: 0 },
  },
  "paris saint-germain": {
    clubName: "Paris Saint-Germain", transfermarktId: "583", transfermarktUrl: "https://www.transfermarkt.com/fc-paris-saint-germain/erfolge/verein/583", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: 16, championsLeague: 2, europaLeague: 0, conferenceLeague: 0, nationalLeague1: 14, nationalLeague2: 1, nationalLeague3: 0, nationalLeague4: 0, libertadores: 0 },
  },
  "ajax": {
    clubName: "Ajax Amsterdam", transfermarktId: "610", transfermarktUrl: "https://www.transfermarkt.com/ajax-amsterdam/erfolge/verein/610", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: 20, championsLeague: 4, europaLeague: 1, conferenceLeague: 0, nationalLeague1: 36, nationalLeague2: 0, nationalLeague3: 0, nationalLeague4: 0, libertadores: 0 },
  },
  "celtic": {
    clubName: "Celtic FC", transfermarktId: "371", transfermarktUrl: "https://www.transfermarkt.com/celtic-fc/erfolge/verein/371", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: 43, championsLeague: 1, europaLeague: 0, conferenceLeague: 0, nationalLeague1: 56, nationalLeague2: 0, nationalLeague3: 0, nationalLeague4: 0, libertadores: 0 },
  },
  "rangers": {
    clubName: "Rangers FC", transfermarktId: "124", transfermarktUrl: "https://www.transfermarkt.com/rangers-fc/erfolge/verein/124", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: null, championsLeague: 0, europaLeague: 0, conferenceLeague: 0, nationalLeague1: 55, nationalLeague2: 1, nationalLeague3: 1, nationalLeague4: 1, libertadores: 0 },
  },
  "galatasaray": {
    clubName: "Galatasaray", transfermarktId: "141", transfermarktUrl: "https://www.transfermarkt.com/galatasaray/erfolge/verein/141", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: 19, championsLeague: 0, europaLeague: 1, conferenceLeague: 0, nationalLeague1: 26, nationalLeague2: 0, nationalLeague3: 0, nationalLeague4: 0, libertadores: 0 },
  },
  "fenerbahce": {
    clubName: "Fenerbahce", transfermarktId: "36", transfermarktUrl: "https://www.transfermarkt.com/fenerbahce-istanbul/erfolge/verein/36", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: 7, championsLeague: 0, europaLeague: 0, conferenceLeague: 0, nationalLeague1: 19, nationalLeague2: 0, nationalLeague3: 0, nationalLeague4: 0, libertadores: 0 },
  },
  "boca juniors": {
    clubName: "Boca Juniors", transfermarktId: "189", transfermarktUrl: "https://www.transfermarkt.com/club-atletico-boca-juniors/erfolge/verein/189", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: null, championsLeague: 0, europaLeague: 0, conferenceLeague: 0, nationalLeague1: 35, nationalLeague2: 0, nationalLeague3: 0, nationalLeague4: 0, libertadores: 6 },
  },
  "river plate": {
    clubName: "River Plate", transfermarktId: "209", transfermarktUrl: "https://www.transfermarkt.com/club-atletico-river-plate/erfolge/verein/209", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: 3, championsLeague: 0, europaLeague: 0, conferenceLeague: 0, nationalLeague1: 37, nationalLeague2: 1, nationalLeague3: 0, nationalLeague4: 0, libertadores: 4 },
  },
  "argentinos juniors": {
    clubName: "Argentinos Juniors", transfermarktId: "1030", transfermarktUrl: "https://www.transfermarkt.com/aa-argentinos-juniors/erfolge/verein/1030", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: null, championsLeague: 0, europaLeague: 0, conferenceLeague: 0, nationalLeague1: 3, nationalLeague2: 4, nationalLeague3: 0, nationalLeague4: 0, libertadores: 1 },
  },
  "estudiantes": {
    clubName: "Estudiantes de La Plata", transfermarktId: "288", transfermarktUrl: "https://www.transfermarkt.com/club-estudiantes-de-la-plata/erfolge/verein/288", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: 1, championsLeague: 0, europaLeague: 0, conferenceLeague: 0, nationalLeague1: 7, nationalLeague2: 2, nationalLeague3: 0, nationalLeague4: 0, libertadores: 4 },
  },
  "club brugge": {
    clubName: "Club Brugge KV", transfermarktId: "2282", transfermarktUrl: "https://www.transfermarkt.com/club-brugge-kv/erfolge/verein/2282", verifiedAt: "2026-12-11", source: "Transfermarkt",
    counts: { nationalCup: 12, championsLeague: 0, europaLeague: 0, conferenceLeague: 0, nationalLeague1: 20, nationalLeague2: 4, nationalLeague3: 0, nationalLeague4: 0, libertadores: 0 },
  },
};

// Nombres alternativos del catálogo del juego frente al nombre de Transfermarkt.
const aliases: Record<string, string> = {
  "man utd": "manchester united",
  "man city": "manchester city",
  "manchester utd": "manchester united",
  "inter": "inter milan",
  "internazionale milano": "inter milan",
  "milan": "ac milan",
  "psg": "paris saint-germain",
  "fenerbahce istanbul": "fenerbahce",
  "ca river plate": "river plate",
  "club atletico boca juniors": "boca juniors",
  "lombardia": "inter milan",
  "milano": "ac milan",
  "paris sg": "paris saint-germain",
  "bayern munchen": "bayern munich",
  "ajax amsterdam": "ajax",
  "estudiantes de la plata": "estudiantes",
  "aa argentinos juniors": "argentinos juniors",
};

function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(fc|cf|afc|ac|as|sc|sv|fk|kv|vfl|vfb|ud|sd|rc|cd|club|football club)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const seeded = Object.fromEntries(
  Object.entries(verifiedSeed).map(([key, record]) => [normalize(key), record]),
);
const imported = generatedHonours as Record<string, ClubHonoursRecord>;
const importedNormalized = Object.fromEntries(
  Object.entries(imported).map(([key, record]) => [normalize(key), record]),
);

/**
 * Clubes que, sin las siglas, se llaman igual que otro más conocido: el
 * Barcelona SC ecuatoriano y el Vitória brasileño no tienen ficha propia.
 */
const HOMONYMS = new Set(["barcelona sc", "vitória"]);

export function getClubHonours(teamName: string): ClubHonoursRecord | null {
  if (HOMONYMS.has(teamName.trim().toLowerCase())) return null;
  const normalizedName = normalize(teamName);
  const directImport = importedNormalized[normalizedName];
  if (directImport) return directImport;
  const resolvedName = normalize(aliases[normalizedName] ?? normalizedName);
  return importedNormalized[resolvedName] ?? seeded[resolvedName] ?? seeded[normalizedName] ?? null;
}

export const TRANSFERMARKT_HONOURS_COVERAGE = {
  seededClubCount: Object.keys(verifiedSeed).length,
  note: "Los registros importados se combinan con el conjunto de clubes verificados manualmente.",
};
