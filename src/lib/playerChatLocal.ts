import type { Player } from "@/data/players";
import { POS_NAME, toPosCode, type PosCode } from "@/lib/positions";
import { TEAMS } from "@/data/teams";

/**
 * Motor conversacional local del modo carrera.
 *
 * No utiliza API, red, claves, servicios externos ni modelos descargados.
 * Combina detección de intención, datos reales del futbolista, contexto del
 * hilo y fragmentos lingüísticos para producir muchas respuestas distintas.
 */
export type FreeformMessageIntent =
  | "greeting"
  | "compliment"
  | "praise"
  | "encouragement"
  | "trust"
  | "playing_time"
  | "criticism"
  | "insult"
  | "transfer"
  | "contract"
  | "injury"
  | "training"
  | "tactics"
  | "wellbeing"
  | "gratitude"
  | "apology"
  | "farewell"
  | "question"
  | "personal"
  | "conversation"
  | "unintelligible"
  | "neutral";

type ReplyContext = {
  player: Player;
  text: string;
  intent: FreeformMessageIntent;
  morale: number;
  variationSeed: string;
  date: string;
  previousManagerText?: string;
  previousPlayerText?: string;
  playerStats?: PlayerChatSeasonContext;
};

export type PlayerChatSeasonContext = {
  goals?: number;
  assists?: number;
  appearances?: number;
  redCards?: number;
  yellowCards?: number;
  recentMatch?: {
    date?: string;
    opponent?: string;
    played: boolean;
    redCard?: {
      minute?: number;
      reason?: string;
      secondYellow?: boolean;
    };
  };
};

type QuestionKind =
  | "position"
  | "position_preference"
  | "position_assignment"
  | "discipline"
  | "availability"
  | "age"
  | "rating"
  | "goals"
  | "assists"
  | "appearances"
  | "playstyle"
  | "club"
  | "future"
  | "injury"
  | "opinion"
  | "other";

function normalizeText(text: string): string {
  return text
    .toLocaleLowerCase("es")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[’']/g, " ")
    .replace(/([a-zñ])\1{2,}/g, "$1$1")
    .replace(/\bmailisimo\b/g, "malisimo")
    .replace(/\bmailisima\b/g, "malisima")
    .replace(/\bsiguienta\b/g, "siguiente")
    .replace(/\bpartio\b/g, "partido")
    .replace(/\bmalisimo\b/g, "malisimo")
    .replace(/\bxq\b/g, "porque")
    .replace(/\bpq\b/g, "porque")
    .replace(/\bq\b/g, "que")
    .replace(/\bk\b/g, "que")
    .replace(/\btoy\b/g, "estoy")
    .replace(/\btas\b/g, "estas")
    .replace(/\bpa\b/g, "para")
    .replace(/\bpal\b/g, "para el")
    .replace(/\btmb\b/g, "tambien")
    .replace(/\btb\b/g, "tambien")
    .replace(/\btoi\b/g, "estoy")
    .replace(/\bna\b/g, "nada");
}

function cleanForMatching(text: string): string {
  return normalizeText(text)
    .replace(/[^a-zñ0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isLikelyUnreadableMessage(text: string): boolean {
  const value = cleanForMatching(text);
  if (!value) return false;
  const words = value.split(/\s+/).filter(Boolean);
  const noiseWord = (word: string) => {
    if (word.length < 10) return false;
    const impossibleQ = /q(?!u)/.test(word);
    const consonantRun = /[bcdfghjklmnpqrstvwxyzñ]{5,}/.test(word);
    const rareRatio = (word.match(/[jqwxkz]/g)?.length ?? 0) / word.length;
    const vowels = (word.match(/[aeiou]/g) ?? []).length;
    return impossibleQ || consonantRun || rareRatio > 0.18 || vowels / word.length < 0.16;
  };
  return words.length === 1 ? noiseWord(words[0]) : words.length <= 4 && words.every(noiseWord);
}

function has(value: string, patterns: readonly (string | RegExp)[]): boolean {
  return patterns.some((pattern) =>
    typeof pattern === "string" ? value.includes(pattern) : pattern.test(value),
  );
}

const POSITION_CODE_PATTERN =
  /\b(?:de|como|en|posicion|puesto)\s+(gk|por|pt|dfc|cb|ld|rb|li|lb|mcd|cdm|mc|cm|mco|cam|md|rm|mi|lm|ed|rw|ei|lw|dc|st)\b/g;
const LONG_POSITION_NAMES: ReadonlyArray<[RegExp, PosCode]> = [
  [/\b(?:portero|guardameta|arquero)\b/, "GK"],
  [/\b(?:defensa central|central|zaguero)\b/, "DFC"],
  [/\blateral derecho\b/, "LD"],
  [/\blateral izquierdo\b/, "LI"],
  [/\b(?:mediocentro defensivo|centrocampista defensivo|pivote defensivo|pivote)\b/, "MCD"],
  [/(?:\bmediocentro ofensivo\b|\bmediapunta\b|\benganche\b)/, "MCO"],
  [/\b(?:medio derecho|interior derecho|volante derecho)\b/, "MD"],
  [/\b(?:medio izquierdo|interior izquierdo|volante izquierdo)\b/, "MI"],
  [/\b(?:mediocentro|centrocampista)\b(?!\s+(?:ofensivo|defensivo))/, "MC"],
  [/\b(?:extremo derecho|extremo por derecha)\b/, "ED"],
  [/\b(?:extremo izquierdo|extremo por izquierda)\b/, "EI"],
  [/\b(?:delantero centro|punta|nueve)\b/, "DC"],
];

function extractMentionedPositions(text: string): PosCode[] {
  const value = cleanForMatching(text);
  const found: PosCode[] = [];
  for (const match of value.matchAll(POSITION_CODE_PATTERN)) {
    const code = toPosCode(match[1]);
    const rest = value.slice((match.index ?? 0) + match[0].length);
    // «mi» también es un posesivo habitual en español; no lo confundimos con
    // la abreviatura de medio izquierdo en «de mi equipo / mi club».
    if (
      code === "MI" &&
      /^\s+(?:equipo|club|plantilla|contrato|casa|vida|parte|familia|partido|partidazo|juego|rendimiento|temporada|historia|opinion|mensaje|pregunta)\b/.test(
        rest,
      )
    )
      continue;
    // «jugar el siguiente partido de mi» = «de mí» (disponibilidad), no la
    // posición MI; «salir de mi el partido que viene» sí es posición.
    if (code === "MI" && /\bpartido\s+$/.test(value.slice(0, match.index ?? 0))) continue;
    if (code && !found.includes(code)) found.push(code);
  }
  const directPair = value.match(
    /\b(mi|mc|mcd|mco|md|ed|ei|dc|dfc|ld|li|gk)\s+o\s+(mi|mc|mcd|mco|md|ed|ei|dc|dfc|ld|li|gk)\b/,
  );
  if (directPair) {
    for (const rawCode of directPair.slice(1)) {
      const code = toPosCode(rawCode);
      if (code && !found.includes(code)) found.push(code);
    }
  }
  for (const [pattern, code] of LONG_POSITION_NAMES) {
    if (pattern.test(value) && !found.includes(code)) found.push(code);
  }
  return found;
}

export function classifyFreeformMessage(text: string): FreeformMessageIntent {
  const value = cleanForMatching(text);
  if (!value) return "neutral";
  if (isLikelyUnreadableMessage(text)) return "unintelligible";

  // Primero se reconocen las frases de permanencia: sin esta prioridad,
  // «no quiero que te vayas» podía confundirse con una orden de traspaso.
  if (
    has(value, [
      "no quiero que salgas del equipo",
      "no quiero que salgas de mi equipo",
      "no quiero que te vayas",
      "no quiero que te vayas de mi equipo",
      "no quiero que te marches",
      "quiero que te quedes",
      "quiero que sigas aqui",
      "no te vayas",
      "cuento contigo",
      "cuentas conmigo",
      "confio en ti",
      "confio plenamente en ti",
      "eres importante para el equipo",
      "tendras una oportunidad",
      "vas a ser titular",
      "seras titular",
    ])
  )
    return "trust";

  // Las decisiones explícitas sobre el futuro tienen prioridad sobre la crítica
  // deportiva incluida en el mismo mensaje. Evitamos el ambiguo «quiero que salgas»,
  // que en fútbol suele significar salir al campo o ser titular.
  if (
    has(value, [
      "vete del equipo",
      "vete del club",
      "vete de mi equipo",
      "que te vayas del equipo",
      "que te marches del equipo",
      "quiero que te vayas del equipo",
      "quiero que te vayas de mi equipo",
      "quiero que te marches del equipo",
      "quiero que salgas del equipo",
      "quiero que salgas de mi equipo",
      "quiero que te vayas del club",
      "quiero que te marches del club",
      "debes irte del equipo",
      "tienes que irte del equipo",
      "buscate otro equipo",
      "no tienes sitio en el equipo",
      "no te quiero en el equipo",
      "no te quiero en mi equipo",
      "quiero que te largues",
      "quiero venderte",
      "te voy a vender",
      "te pongo en venta",
      "ponerte en venta",
      "traspas",
      "cesion",
      "ceder",
      "salir del club",
      "buscar una salida",
      "buscar otro equipo",
      "nuevo equipo",
      "fuera del equipo",
    ])
  )
    return "transfer";

  // Una crítica al nivel futbolístico no debe recibir la misma respuesta que
  // un insulto personal. Así, «eres malísimo» habla del rendimiento y «tonto» del respeto.
  if (
    has(value, [
      "eres malisimo",
      "eres malisima",
      "eres muy malo",
      "eres muy mala",
      "juegas fatal",
      "juegas mal",
      "has jugado fatal",
      "jugaste fatal",
      "no sabes jugar",
      "no vales para jugar",
      "no das una",
      "no haces nada en el campo",
      "estas jugando fatal",
      "menudo partido has hecho",
      "vaya partido",
      "eres un paquete",
      "eres una paquete",
      "eres un desastre en el campo",
      "no estas a la altura",
      "me has decepcionado",
      "no estoy contento con tu rendimiento",
      "eres el peor",
      "eres pesimo",
      "eres pesima",
      "juegas horrible",
      "no sirves para jugar",
      "estoy descontento con tu rendimiento",
      "estoy decepcionado con tu rendimiento",
      "debes mejorar",
      "tienes que mejorar",
      "necesitas mejorar",
      "has estado horrible",
    ])
  )
    return "criticism";

  const insults =
    /\b(tonto|tonta|tontos|tontas|bobo|boba|idiota|idiotas|estupido|estupida|gilipollas|imbecil|inutil|payaso|payasa|subnormal|tarado|tarada|capullo|cabron|cabrona|mamon|mamona|pelotudo|pelotuda|boludo|boluda|memo|mema|zoquete|burro|burra|pringado|desgraciado|malnacido|patetico|mierda|puto|puta|hijo de puta|hija de puta|hijoputa|hdp|jodete|feo|fea|asqueroso|asquerosa|repugnante|horroroso|horrorosa)\b/;
  const appearanceInsult = has(value, [
    "eres muy feo",
    "eres muy fea",
    "eres feo",
    "eres fea",
    "que feo eres",
    "que fea eres",
    "eres horrible",
    "eres un horror",
  ]);
  if (
    insults.test(value) ||
    appearanceInsult ||
    has(value, [
      "eres una basura",
      "eres un mierda",
      "que te den",
      "vete a tomar por culo",
      "me tienes hasta los huevos",
      "tu puta madre",
      "la puta madre",
      "me cago en ti",
      "te odio",
      "das pena",
      "no entiendes nada",
    ])
  ) {
    if (!/\bno (eres|estas|pareces)\b.{0,30}\b(tonto|bobo|idiota|estupido|feo|fea)\b/.test(value))
      return "insult";
  }

  if (
    has(value, [
      "como estas",
      "que tal",
      "como te encuentras",
      "todo bien",
      "como va todo",
      "que pasa",
      "que haces",
      "que cuentas",
      "espero que estes bien",
      "espero que te encuentres bien",
      "ojala estes bien",
      "estas bien",
      "como lo llevas",
    ])
  ) {
    return "wellbeing";
  }
  if (
    /^(hola|hol+a|ola|hey|ey|buenas|buenass|wenas|buenos dias|buenas tardes|buenas noches)( [a-zñ]+)?$/.test(
      value,
    )
  )
    return "greeting";

  if (
    has(value, [
      "te quiero a tope",
      "quiero que estes a tope",
      "te necesito a tope",
      "a tope para el partido",
      "al maximo para el partido",
      "con todo en el partido",
      "mucha suerte",
      "buena suerte",
      "animo",
      "dale con todo",
      "a por todas",
      "vamos a ganar",
      "vamos a por ellos",
      "hoy toca ganar",
      "manana ganamos",
      "te necesitamos",
      "necesitamos de ti",
      "confio en que lo haras bien",
    ])
  )
    return "encouragement";
  if (
    has(value, [
      "proximo partido",
      "siguiente partido",
      "partido que viene",
      "encuentro que viene",
      "para el domingo",
      "para manana",
    ]) &&
    has(value, [
      "quiero que",
      "espero que",
      "ojala",
      "te quiero",
      "te necesito",
      "llegues",
      "estes bien",
      "estes preparado",
      "estes listo",
      "a tope",
    ])
  )
    return "encouragement";

  if (
    /\b(espero que|ojala que|quiero que)\b.{0,70}\b(juegues bien|hagas un buen partido|te salga bien|tengas un buen partido|estes preparado|estes listo|des lo mejor|rindas|te esfuerces)\b/.test(
      value,
    )
  )
    return "encouragement";

  if (
    has(value, [
      "eres el mejor",
      "eres la mejor",
      "eres un crack",
      "eres una maquina",
      "eres un fenomeno",
      "enhorabuena",
      "felicidades",
      "te felicito",
      "enhorabuena por el partido",
      "buen partido ayer",
      "gran partido ayer",
      "partidazo ayer",
      "me encanto tu partido",
      "me ha encantado tu partido",
      "jugaste genial",
      "estuviste genial",
      "buen trabajo",
      "gran trabajo",
      "buen partido",
      "gran partido",
      "partidazo",
      "muy bien",
      "te felicito",
      "estoy orgulloso",
      "estoy orgullosa",
      "me alegro de tu",
      "has estado genial",
      "que bueno eres",
      "que grande eres",
      "eres buenisimo",
      "eres buenisima",
      "juegas muy bien",
      "estoy muy contento con tu rendimiento",
      "estoy contento con tu rendimiento",
      "estoy satisfecho con tu rendimiento",
    ])
  )
    return "praise";

  if (
    has(value, [
      "guapo",
      "guapa",
      "guapisimo",
      "guapisima",
      "atractivo",
      "atractiva",
      "hermoso",
      "hermosa",
      "sexy",
      "precioso",
      "preciosa",
      "estas bueno",
      "estas buena",
      "me encantas",
      "me gustas",
      "te quiero",
      "te adoro",
      "me caes muy bien",
      "eres un encanto",
      "me pareces especial",
    ])
  )
    return "compliment";

  if (
    has(value, [
      "contrato",
      "renovacion",
      "renovar",
      "salario",
      "sueldo",
      "clausula",
      "prima",
      "bonus",
      "oferta economica",
    ])
  )
    return "contract";
  if (
    has(value, [
      "lesion",
      "lesionado",
      "lesionada",
      "recuperacion",
      "rehabilitacion",
      "fisio",
      "molestias fisicas",
      "te has hecho dano",
      "te encuentras mejor fisicamente",
    ])
  )
    return "injury";
  if (
    has(value, [
      "gracias",
      "te lo agradezco",
      "se agradece",
      "mil gracias",
      "muchas gracias",
      "agradecido",
      "agradecida",
    ])
  )
    return "gratitude";
  if (
    has(value, [
      "perdon",
      "lo siento",
      "te pido disculpas",
      "disculpame",
      "ha sido culpa mia",
      "no queria molestarte",
    ])
  )
    return "apology";
  if (
    has(value, [
      "adios",
      "hasta luego",
      "hasta pronto",
      "nos vemos",
      "cuidate",
      "hablamos luego",
      "me voy ya",
    ])
  )
    return "farewell";

  if (
    has(value, [
      "dame minutos",
      "quiero minutos",
      "quiero jugar mas",
      "necesito jugar mas",
      "quiero ser titular",
      "merezo jugar",
      "merezco jugar",
      "quiero tener oportunidades",
      "necesito una oportunidad",
      "cuando voy a jugar",
      "por que no juego",
      "porque no juego",
      "hablar de tus minutos",
      "hablar de mis minutos",
      "hablar de los minutos",
      "mis minutos",
      "tus minutos",
    ])
  )
    return "playing_time";
  if (
    has(value, [
      "entrena",
      "entrenamiento",
      "trabaja mas",
      "esfuerzo",
      "mejorar",
      "mejora",
      "disciplina",
      "actitud",
      "concentracion",
      "llega puntual",
      "cuida la alimentacion",
      "descansa",
      "duerme",
    ])
  )
    return "training";
  if (
    has(value, [
      "juega de",
      "juega como",
      "quiero que juegues de",
      "quiero que juegues como",
      "quiero que salgas de titular",
      "quiero que salgas de inicio",
      "quiero que seas titular",
      "salgas de titular",
      "salir de inicio",
      "colocate",
      "ponte de",
      "cambia de posicion",
      "presiona",
      "presionar",
      "marca a",
      "defiende",
      "sube al ataque",
      "baja a defender",
      "abre el campo",
      "cierra espacios",
      "juega mas abierto",
      "juega mas adelantado",
      "tactica",
      "formacion",
    ])
  )
    return "tactics";
  if (
    has(value, [
      "mi familia",
      "mi padre",
      "mi madre",
      "mi hermano",
      "mi hermana",
      "mi hijo",
      "mi hija",
      "mi mujer",
      "mi marido",
      "mi pareja",
      "mi amigo",
      "mi amiga",
      "problema personal",
      "estoy pasando por",
      "me ha pasado algo",
    ])
  )
    return "personal";
  if (
    has(value, [
      "no confio en ti",
      "no te necesito",
      "no eres importante",
      "no estoy satisfecho",
      "no me ha gustado",
      "me has fallado",
      "me tienes harto",
      "estoy harto de ti",
      "no vas a jugar",
      "no quiero que juegues",
      "no tendras minutos",
      "no contaras contigo",
    ])
  )
    return "criticism";

  const mentionedPositions = extractMentionedPositions(value);
  const asksPositionChoice =
    mentionedPositions.length >= 2 &&
    (has(value, ["prefieres", "prefieres jugar", "te gusta mas", "mas comodo"]) ||
      /\bo\b/.test(value));
  const asksPositionAssignment =
    mentionedPositions.length === 1 &&
    has(value, [
      "salir",
      "jugar",
      "poner",
      "colocar",
      "alinear",
      "partido",
      "titular",
      "importaria",
      "gustaria",
    ]);
  const asksDiscipline = has(value, [
    "roja",
    "tarjeta roja",
    "expulsado",
    "expulsada",
    "expulsion",
    "te echaron",
    "te expulsaron",
    "te expulso",
    "el arbitro te expulso",
    "sacaste una roja",
    "viste la roja",
    "te dieron una roja",
    "te mostraron la roja",
    "doble amarilla",
  ]);
  if (
    asksPositionChoice ||
    asksPositionAssignment ||
    asksDiscipline ||
    /[¿?]/.test(text) ||
    has(value, [
      "que dices",
      "como que",
      "que quieres decir",
      "no entiendo",
      "no te entiendo",
      "por que",
      "porque no",
      "a que te refieres",
      "puedes explicarlo",
      "puedes aclararlo",
      "que significa",
      "como lo ves",
      "que opinas",
      "que piensas",
      "crees que",
      "puedes jugar",
      "estas disponible",
      "te ves capaz",
      "serias capaz",
      "quieres seguir",
      "quieres quedarte",
      "donde juegas",
      "de que juegas",
      "que posicion",
      "cuantos goles",
      "cuantos años",
      "que media",
      "prefieres",
      "te importaria",
      "quieres jugar",
      "te gustaria jugar",
    ])
  )
    return "question";

  if (
    has(value, [
      "partido",
      "equipo",
      "vestuario",
      "entrenamiento",
      "temporada",
      "compañeros",
      "companeros",
      "futbol",
      "jugar",
      "campo",
      "rival",
    ])
  )
    return "conversation";
  return "conversation";
}

function hashSeed(seed: string): number {
  let hash = 2166136261;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function pick<T>(items: readonly T[], seed: string, slot: string): T {
  return items[hashSeed(`${seed}:${slot}`) % items.length];
}

function sentence(
  seed: string,
  opener: readonly string[],
  core: readonly string[],
  ending: readonly string[],
  includePersonalTouch = false,
): string {
  const personalTouches = [
    "Quiero que eso se note en el campo.",
    "Al final, lo importante es ayudar al equipo.",
    "Me quedo con lo que hemos hablado.",
    "Voy a tenerlo presente desde el próximo entrenamiento.",
    "Prefiero demostrarlo con hechos.",
    "Me parece importante que podamos hablar así.",
    "Cada semana intento dar un paso adelante.",
    "No quiero quedarme solo en palabras.",
    "Para mí, el grupo está por encima de todo.",
    "Lo digo con sinceridad.",
    "Quiero que se vea en mi actitud.",
    "Me motiva seguir creciendo.",
    "La temporada es larga y toca mantener la cabeza fría.",
    "Estoy centrado en hacer bien mi trabajo.",
    "También quiero cuidar el ambiente del vestuario.",
  ];
  const touch = includePersonalTouch ? ` ${pick(personalTouches, seed, "personal-touch")}` : "";
  return `${pick(opener, seed, "opener")} ${pick(core, seed, "core")}${touch} ${pick(ending, seed, "ending")}`;
}

function isClarificationQuestion(text: string): boolean {
  const value = cleanForMatching(text);
  return /^(y )?(que dices|como que|que quieres decir|no entiendo|no te entiendo|a que te refieres|puedes explicarlo|puedes aclararlo|por que|porque|que ha pasado)( (tio|mister|exactamente|entonces))?$/.test(
    value,
  );
}

function detectQuestionKind(text: string): QuestionKind {
  const value = cleanForMatching(text);
  const mentionedPositions = extractMentionedPositions(value);
  const asksChoice =
    mentionedPositions.length >= 2 &&
    (has(value, ["prefieres", "prefieres jugar", "te gusta mas", "mas comodo"]) ||
      /\bo\b/.test(value));
  if (asksChoice) return "position_preference";
  if (
    mentionedPositions.length === 1 &&
    has(value, [
      "salir",
      "jugar",
      "poner",
      "colocar",
      "alinear",
      "partido",
      "titular",
      "importaria",
      "gustaria",
    ])
  )
    return "position_assignment";
  if (
    has(value, [
      "roja",
      "tarjeta roja",
      "expulsado",
      "expulsada",
      "expulsion",
      "te echaron",
      "te expulsaron",
      "te expulso",
      "el arbitro te expulso",
      "sacaste una roja",
      "viste la roja",
      "te dieron una roja",
      "te mostraron la roja",
      "doble amarilla",
    ])
  )
    return "discipline";
  if (
    has(value, [
      "posicion",
      "demarcacion",
      "de que juegas",
      "donde juegas",
      "en que zona juegas",
      "que puesto ocupas",
      "eres delantero",
      "eres defensa",
      "eres centrocampista",
      "eres portero",
    ])
  )
    return "position";
  if (
    has(value, [
      "proximo partido",
      "siguiente partido",
      "partido que viene",
      "puedes jugar",
      "podrias jugar",
      "podras jugar",
      "quieres jugar",
      "te gustaria jugar",
      "estas disponible",
      "te ves capaz",
      "estas para jugar",
      "llegas al partido",
      "puedes estar convocado",
      "puedes estar convocada",
    ])
  )
    return "availability";
  if (has(value, ["cuantos años", "que edad", "cuantos tienes", "edad tienes"])) return "age";
  if (
    has(value, [
      "cuantos goles",
      "cuantos tantos",
      "goles llevas",
      "has marcado",
      "has metido goles",
      "anotaciones",
    ])
  )
    return "goals";
  if (has(value, ["cuantas asistencias", "asistencias llevas", "has dado asistencias"]))
    return "assists";
  if (
    has(value, [
      "cuantos partidos",
      "partidos llevas",
      "cuantas veces has jugado",
      "apariciones",
      "cuantas titularidades",
    ])
  )
    return "appearances";
  if (
    has(value, [
      "que media",
      "cuanto tienes de media",
      "que valoracion",
      "cuanto vales en el juego",
      "que nota tienes",
      "tu rating",
    ])
  )
    return "rating";
  if (
    has(value, [
      "en que destacas",
      "cual es tu fuerte",
      "que se te da mejor",
      "como juegas",
      "cual es tu estilo",
      "que aportas al equipo",
      "por que juegas de",
      "por que eres",
      "por que ocupas",
    ])
  )
    return "playstyle";
  if (
    has(value, [
      "en que equipo juegas",
      "en que club estas",
      "cual es tu equipo",
      "donde juegas ahora",
    ])
  )
    return "club";
  if (
    has(value, [
      "quieres salir del equipo",
      "quieres salir de mi equipo",
      "quieres irte del equipo",
      "quieres marcharte del equipo",
      "quieres dejar el club",
      "te gustaria dejar el club",
      "te planteas salir del club",
    ])
  )
    return "future";
  if (
    has(value, [
      "que lesion tienes",
      "cuando vuelves",
      "cuando estaras recuperado",
      "como va tu lesion",
      "estas lesionado",
    ])
  )
    return "injury";
  if (
    has(value, [
      "que opinas",
      "que piensas",
      "como lo ves",
      "crees que",
      "te parece",
      "estas de acuerdo",
    ])
  )
    return "opinion";
  return "other";
}

function joinSpanishList(items: string[]): string {
  if (items.length < 2) return items[0] ?? "";
  if (items.length === 2) return `${items[0]} y ${items[1]}`;
  return `${items.slice(0, -1).join(", ")} y ${items[items.length - 1]}`;
}

function readableDate(date: string): string {
  const parsed = new Date(`${date}T12:00:00`);
  return Number.isNaN(parsed.getTime())
    ? date
    : parsed.toLocaleDateString("es-ES", { day: "numeric", month: "long" });
}

function positionAnswer(player: Player, seed: string): string {
  const positions = (player.positions ?? [])
    .map((code) => POS_NAME[code] ?? String(code))
    .filter(Boolean);
  const primary = positions[0] ?? "una posición del equipo";
  const alternatives = positions.slice(1);
  if (!alternatives.length) {
    return pick(
      [
        `Juego principalmente de ${primary}. Es mi demarcación natural y donde mejor puedo aportar al equipo, míster.`,
        `Mi posición es ${primary}. Ahí conozco mejor los espacios y puedo rendir a mi nivel.`,
        `Soy ${primary}. Puedo ayudar al equipo desde esa zona del campo y adaptarme a lo que necesites.`,
        `Normalmente juego de ${primary}. Es el puesto en el que me siento más cómodo.`,
      ],
      seed,
      "position-main",
    );
  }
  return pick(
    [
      `Mi posición principal es ${primary}, aunque también puedo jugar de ${joinSpanishList(alternatives)}. Me adapto según lo que necesite el equipo.`,
      `Me siento más cómodo como ${primary}, míster, pero también puedo ocupar ${joinSpanishList(alternatives)}.`,
      `Juego sobre todo de ${primary}; también puedo cubrir ${joinSpanishList(alternatives)}. Puedo adaptarme si hace falta.`,
    ],
    seed,
    "position-alternatives",
  );
}

function positionPreferenceAnswer(player: Player, text: string, seed: string): string {
  const playerPositions = (player.positions ?? []).filter(
    (code): code is PosCode => code in POS_NAME,
  );
  const requested = extractMentionedPositions(text);
  const primary = playerPositions[0];
  const labels = requested.map((code) => `${code} (${POS_NAME[code]})`);
  if (requested.length >= 2) {
    const preferred = requested.includes(primary as PosCode)
      ? (primary as PosCode)
      : (playerPositions.find((code) => requested.includes(code)) ?? requested[0]);
    const alternative = requested.find((code) => code !== preferred) ?? requested[1];
    const canPlayBoth = requested.every((code) => playerPositions.includes(code));
    if (canPlayBoth) {
      return pick(
        [
          `Entre ${labels[0]} y ${labels[1]}, me siento más cómodo como ${preferred} (${POS_NAME[preferred]}), míster. Es mi posición principal, aunque también puedo rendir en ${alternative} (${POS_NAME[alternative]}).`,
          `Prefiero ${preferred} (${POS_NAME[preferred]}) porque es donde tengo más automatismos. Pero ${alternative} (${POS_NAME[alternative]}) también me encaja y puedo jugar ahí sin problema.`,
          `Diría que ${preferred} (${POS_NAME[preferred]}). De todas formas, puedo ocupar ${alternative} (${POS_NAME[alternative]}) si la táctica del equipo lo necesita.`,
        ],
        seed,
        "position-choice-both",
      );
    }
    const available = requested.filter((code) => playerPositions.includes(code));
    if (available.length) {
      return `De esas dos opciones, puedo jugar de ${available.map((code) => `${code} (${POS_NAME[code]})`).join(" o ")}. Mi posición principal es ${primary ? `${primary} (${POS_NAME[primary]})` : POS_NAME[available[0]]}. La otra no figura entre mis demarcaciones habituales, así que prefiero no asegurarte algo que no está en mi perfil.`;
    }
    return `En mi ficha no aparecen ${labels.join(" ni ")} como posiciones habituales. Mi posición principal es ${primary ? `${primary} (${POS_NAME[primary]})` : "la que tengo asignada en el equipo"}; puedo intentar adaptarme, pero necesitaría trabajarlo.`;
  }
  return positionAnswer(player, seed);
}

function positionAssignmentAnswer(player: Player, text: string, seed: string): string {
  const requested = extractMentionedPositions(text)[0];
  const playerPositions = (player.positions ?? []).filter(
    (code): code is PosCode => code in POS_NAME,
  );
  if (!requested) return positionAnswer(player, seed);
  if (playerPositions.includes(requested)) {
    const isPrimary = playerPositions[0] === requested;
    return pick(
      [
        `No me importaría, míster. Puedo jugar de ${POS_NAME[requested]} (${requested})${isPrimary ? "; es mi posición principal" : "; también es una de mis posiciones naturales"}. Si me colocas ahí, intentaré cumplir la función que necesitas.`,
        `No me importaría, míster. Estoy cómodo en ${POS_NAME[requested]} (${requested}) y es una demarcación que aparece en mi perfil${isPrimary ? " como principal" : " como alternativa"}.`,
        `Claro, míster. Puedo ocupar ${POS_NAME[requested]} (${requested}) y adaptar mis movimientos a lo que pida el equipo.`,
      ],
      seed,
      "position-assignment",
    );
  }
  const primary = playerPositions[0];
  return `Puedo intentar adaptarme, míster, pero ${requested} (${POS_NAME[requested]}) no aparece entre mis posiciones habituales. Mi demarcación principal es ${primary ? `${primary} (${POS_NAME[primary]})` : "la que tengo asignada"}${
    playerPositions.length > 1
      ? ` y también puedo jugar de ${playerPositions
          .slice(1)
          .map((code) => `${code} (${POS_NAME[code]})`)
          .join(", ")}`
      : ""
  }.`;
}

function disciplineAnswer(context: ReplyContext): string {
  const recent = context.playerStats?.recentMatch;
  const redCard = recent?.redCard;
  if (recent?.played && redCard) {
    const minute = typeof redCard.minute === "number" ? ` en el minuto ${redCard.minute}` : "";
    const match = recent.opponent ? ` contra ${recent.opponent}` : " en el último partido";
    if (redCard.secondYellow) {
      return `Fue por doble amarilla${minute}${match}, míster. Ya tenía una amonestación y la segunda me dejó fuera. Debí medir mejor la acción: dejar al equipo con diez fue una irresponsabilidad y asumo mi parte.`;
    }
    const reason = redCard.reason ? ` por ${redCard.reason}` : "";
    return `Vi la roja directa${minute}${match}${reason ? ` (${redCard.reason})` : ""}, míster. No voy a poner excusas: una expulsión perjudica al equipo. Tengo que controlar mejor esas acciones y no volver a dejaros con diez.`;
  }
  if (recent?.played) {
    const match = recent.opponent ? ` contra ${recent.opponent}` : " en ese encuentro";
    return `He revisado el último partido que tengo registrado${match} y no aparece ninguna expulsión mía en el acta. Puede que te refieras a otra jornada, míster. No quiero inventarme una explicación.`;
  }
  const redCards = Number(context.playerStats?.redCards ?? 0);
  if (redCards > 0) {
    return `En mis estadísticas de esta temporada figuran ${redCards} ${redCards === 1 ? "expulsión" : "expulsiones"}, míster, pero aquí no tengo el acta del partido anterior para confirmar el minuto ni el motivo. No quiero inventarme una excusa: una roja perjudica al equipo y debo asumir la responsabilidad.`;
  }
  return "No tengo delante el acta del partido anterior, míster, así que no quiero inventar el motivo de una roja. Si me dices el partido o el minuto, puedo hablar de la jugada; en cualquier caso, una expulsión perjudica al equipo y tendría que asumir mi responsabilidad.";
}

function answerQuestion(context: ReplyContext): string | null {
  const { player, text, variationSeed: seed, date } = context;
  const kind = detectQuestionKind(text);
  switch (kind) {
    case "position":
      return positionAnswer(player, seed);
    case "position_preference":
      return positionPreferenceAnswer(player, text, seed);
    case "position_assignment":
      return positionAssignmentAnswer(player, text, seed);
    case "discipline":
      return disciplineAnswer(context);
    case "availability": {
      const injuryDate = player.injuredUntilDate;
      if (injuryDate && injuryDate > date) {
        const injury = player.injuryType ? ` por ${player.injuryType.toLocaleLowerCase("es")}` : "";
        return `Ahora mismo sigo recuperándome${injury}, míster. La fecha que figura para mi regreso es el ${readableDate(injuryDate)}; prefiero volver cuando esté al cien por cien. La decisión final sobre la convocatoria es tuya.`;
      }
      const availabilityText = cleanForMatching(text);
      if (
        has(availabilityText, ["te importaria jugar", "te importaria salir", "te importaria estar"])
      ) {
        return pick(
          [
            "No me importaría en absoluto, míster; al contrario, tengo muchas ganas de jugar el siguiente partido. Después tú decides si salgo de inicio o tengo minutos desde el banquillo.",
            "Por supuesto que no me importaría. Estoy preparado y me haría ilusión ayudar al equipo desde el campo.",
            "Claro que puedo estar. Me apetece competir y llegaré preparado si decides contar conmigo.",
          ],
          seed,
          "availability-would-mind",
        );
      }
      if (
        has(availabilityText, [
          "quieres jugar",
          "lo quieres jugar",
          "te gustaria jugar",
          "te apetece jugar",
        ])
      ) {
        return pick(
          [
            "Sí, míster, claro que quiero jugar el siguiente partido. Tengo ganas de competir y ayudar al equipo; después tú decides si salgo de inicio o entro desde el banquillo.",
            "Por supuesto que quiero jugarlo. Estoy con ganas y, si me eliges, intentaré responder con un buen partido.",
            "Sí, estoy deseando jugar. Me prepararé bien esta semana para estar listo cuando me necesites.",
          ],
          seed,
          "availability-desire",
        );
      }
      return pick(
        [
          "Sí, míster, me veo preparado para jugar el próximo partido. Si decides contar conmigo, voy a darlo todo para ayudar al equipo.",
          "Por mi parte estoy disponible según la información que tenemos y con ganas de competir. Tú decides si entro en el once o espero mi oportunidad.",
          "Creo que puedo estar. Me encuentro preparado y trabajaré en los entrenamientos para llegar en las mejores condiciones al siguiente encuentro.",
          "Claro que quiero jugar, míster. Estoy listo para competir; después será decisión tuya elegir la convocatoria y los minutos.",
        ],
        seed,
        "availability",
      );
    }
    case "age":
      return `Tengo ${player.age} años, míster. Sigo centrado en crecer como futbolista y aprovechar cada temporada.`;
    case "rating":
      return `En el juego tengo una valoración de ${player.rating} puntos de media. Aun así, lo importante es demostrarlo en el campo, míster.`;
    case "goals": {
      const goals = Number(context.playerStats?.goals ?? player.goals ?? 0);
      return `Esta temporada llevo ${goals} ${goals === 1 ? "gol" : "goles"}. Quiero seguir aportando en ataque y ayudar al equipo.`;
    }
    case "assists": {
      const assists = Number(context.playerStats?.assists ?? player.assists ?? 0);
      return `Llevo ${assists} ${assists === 1 ? "asistencia" : "asistencias"} esta temporada. Siempre intento crear ocasiones para mis compañeros.`;
    }
    case "appearances": {
      const appearances = Number(context.playerStats?.appearances ?? player.appearances ?? 0);
      return `He participado en ${appearances} ${appearances === 1 ? "partido" : "partidos"} esta temporada. Quiero aprovechar cada oportunidad que tenga.`;
    }
    case "playstyle": {
      const primary = (player.positions ?? [])[0];
      const role = primary ? POS_NAME[primary] : "mi posición";
      const style =
        primary === "GK"
          ? "ayudar con las paradas, la colocación y el juego desde atrás"
          : ["DFC", "LD", "LI", "MCD"].includes(String(primary))
            ? "defender con intensidad, anticiparme y sacar el balón con criterio"
            : ["ED", "EI", "DC"].includes(String(primary))
              ? "atacar los espacios, generar peligro y buscar ocasiones de gol"
              : "participar en la construcción, mover el balón y conectar las líneas";
      return `Por mi posición de ${role}, intento ${style}. También procuro adaptarme a la idea del equipo y a lo que pida cada partido.`;
    }
    case "club": {
      const clubName = TEAMS.find((team) => team.id === player.teamId)?.name;
      return clubName
        ? `Ahora mismo juego en ${clubName}, míster. Estoy centrado en ayudar al equipo y ganarme mi sitio cada semana.`
        : "Estoy centrado en el equipo en el que juego en esta partida, míster. Mi prioridad es entrenar bien y ayudar al grupo cada vez que tenga minutos.";
    }
    case "future":
      if (context.morale < 30) {
        return pick(
          [
            "No te voy a engañar, míster: últimamente me está costando encontrar mi sitio y eso pesa. Antes de decidir irme, me gustaría hablar de qué papel tendría y si podemos cambiar la situación.",
            "He tenido dudas cuando no llegan los minutos o la confianza, pero no quiero tomar una decisión en caliente. Prefiero hablarlo contigo y valorar el proyecto.",
          ],
          seed,
          "future-low-morale",
        );
      }
      return pick(
        [
          "No es algo que me esté planteando ahora, míster. Quiero seguir en el equipo, competir por mi puesto y ayudar a conseguir los objetivos.",
          "Mi intención es continuar aquí y ganarme mi sitio. Si algún día cambia mi situación, hablaría contigo antes de tomar una decisión.",
          "Estoy centrado en este club y quiero seguir aportando. Lo que quiero es tener oportunidades y responder en el campo.",
        ],
        seed,
        "future-positive",
      );
    case "injury":
      if (player.injuredUntilDate && player.injuredUntilDate > date) {
        return `Sigo de baja${player.injuryType ? ` por ${player.injuryType.toLocaleLowerCase("es")}` : ""}. La fecha prevista de regreso que figura es el ${readableDate(player.injuredUntilDate)}. No quiero precipitar la vuelta.`;
      }
      return "No tengo una baja activa registrada en este momento, míster. Me encuentro disponible según los datos de la partida, aunque el cuerpo médico siempre tiene la última palabra.";
    case "opinion":
      if (
        has(cleanForMatching(text), [
          "proximo partido",
          "siguiente partido",
          "partido que viene",
          "encuentro que viene",
        ])
      ) {
        return pick(
          [
            "Creo que tenemos que salir concentrados desde el principio, competir cada duelo y aprovechar las ocasiones. Si mantenemos el orden, podemos hacer un buen partido.",
            "Veo un partido exigente, míster. Será importante estar juntos, no perder la cabeza cuando no tengamos el balón y aprovechar nuestros momentos.",
            "Creo que podemos competirlo. Tenemos que respetar al rival, pero también confiar en nuestro trabajo y jugar con personalidad.",
            "La clave será mantener la intensidad y tomar buenas decisiones. Si hacemos lo que hemos preparado, tendremos opciones.",
          ],
          seed,
          "opinion-next-match",
        );
      }
      return pick(
        [
          "Creo que lo importante es que seamos claros y pensemos en lo que más beneficia al equipo. Puedo darte mi punto de vista, pero quiero saber qué decisión estás valorando.",
          "Desde mi posición, intentaría buscar el equilibrio entre competir ahora y construir algo sólido para toda la temporada. ¿Qué parte te preocupa más?",
          "Tengo mi opinión, míster, pero depende de la situación concreta. Cuéntame qué escenario tienes en mente y te diré cómo lo veo.",
        ],
        seed,
        "opinion",
      );
    default:
      return null;
  }
}

function clarificationReply(context: ReplyContext): string {
  const { previousManagerText, previousPlayerText, variationSeed: seed } = context;
  if (!previousManagerText || !previousPlayerText) {
    return pick(
      [
        "Me refiero a lo que acabo de comentarte, míster. Dime qué parte te ha sorprendido y te lo explico mejor.",
        "Quería explicarme con claridad, no dejarte con dudas. ¿Qué frase quieres que aclare?",
        "Te lo digo de otra manera: quiero que hablemos directamente y sin rodeos. ¿Qué punto no ha quedado claro?",
      ],
      seed,
      "clarification-empty",
    );
  }
  const previousIntent = classifyFreeformMessage(previousManagerText);
  if (previousIntent === "insult") {
    const quotedMessage =
      previousManagerText.length > 85
        ? `${previousManagerText.slice(0, 82).trim()}…`
        : previousManagerText;
    return pick(
      [
        `Que me ha sentado mal que me hayas dicho «${quotedMessage}», míster. Acepto que me exijas y que critiques mi rendimiento, pero quiero que nos hablemos con respeto.`,
        `Me refiero a tu mensaje «${quotedMessage}». Podemos discutir de fútbol todo lo que quieras, pero los insultos personales no ayudan.`,
        `Te digo que no me ha gustado cómo me has hablado con «${quotedMessage}». Puedo aceptar una bronca después de un mal partido, pero prefiero que hablemos de lo que puedo mejorar.`,
      ],
      seed,
      "clarification-insult",
    );
  }
  if (previousIntent === "criticism") {
    return pick(
      [
        "Quería decir que entiendo que no estés satisfecho con mi rendimiento. No voy a poner excusas: trabajaré para mejorar y demostrarte más en el campo.",
        "Me refiero a que sé que puedo hacerlo mejor. Si hay algo concreto de mi juego que quieres corregir, estoy dispuesto a escucharlo.",
      ],
      seed,
      "clarification-criticism",
    );
  }
  if (previousIntent === "encouragement") {
    const mentionedNextMatch = /\b(partido|encuentro|rival|proximo|siguiente|viene|manana)\b/.test(
      cleanForMatching(previousManagerText),
    );
    return mentionedNextMatch
      ? pick(
          [
            "Quería decir que he entendido tu mensaje: quieres que llegue al próximo partido al máximo nivel. Voy a prepararme y darlo todo para ayudar al equipo.",
            "Que voy a llegar con toda la concentración posible al siguiente partido. Gracias por el apoyo, míster; intentaré responder en el campo.",
            "Me refería a que me tomo en serio lo que me pides para el próximo encuentro. Estoy centrado y voy a dar el máximo.",
          ],
          seed,
          "clarification-next-match",
        )
      : pick(
          [
            "Quería decir que he entendido tu mensaje y agradezco que me animes. Voy a intentar responderte con trabajo y rendimiento.",
            "Que me ha quedado claro que cuentas conmigo. Lo valoro y voy a prepararme para estar a la altura cuando me necesites.",
          ],
          seed,
          "clarification-support",
        );
  }
  if (previousIntent === "trust" || previousIntent === "praise") {
    return pick(
      [
        "Quería decir que he entendido tu mensaje y agradezco que confíes en mí. Voy a intentar responderte con trabajo y rendimiento.",
        "Que me ha quedado claro que cuentas conmigo. Lo valoro y voy a prepararme para estar a la altura cuando me necesites.",
      ],
      seed,
      "clarification-support",
    );
  }
  const previous =
    previousPlayerText.length > 150
      ? `${previousPlayerText.slice(0, 147).trim()}…`
      : previousPlayerText;
  return pick(
    [
      `Me refería a esto: «${previous}». Si quieres, te explico esa parte con más detalle.`,
      `Lo que quería decirte es: «${previous}». No pretendía cambiar de tema; estoy respondiendo a lo que me has comentado.`,
      `Te estaba diciendo que «${previous}». ¿Qué parte quieres que concretemos?`,
    ],
    seed,
    "clarification-context",
  );
}

function messageTopic(text: string): string {
  const value = cleanForMatching(text);
  const topics: Array<[RegExp, string]> = [
    [
      /\b(partido|encuentro|rival|marcador|resultado)\b/,
      "el próximo partido y lo que podemos hacer para competir mejor",
    ],
    [/\b(entrenamiento|entrenar|sesion|preparacion)\b/, "el trabajo de los entrenamientos"],
    [/\b(tactica|formacion|presion|defensa|ataque|presionar)\b/, "la idea táctica del equipo"],
    [
      /\b(companero|vestuario|grupo|equipo)\b/,
      "el ambiente del vestuario y cómo funciona el grupo",
    ],
    [/\b(contrato|sueldo|salario|renovar)\b/, "mi situación contractual"],
    [/\b(traspaso|cesion|club|equipo)\b/, "mi futuro y mi papel dentro del equipo"],
    [/\b(familia|amigo|pareja|casa|personal)\b/, "lo que me cuentas de tu vida personal"],
    [/\b(ganar|victoria|perder|derrota|campeon)\b/, "los objetivos que tenemos esta temporada"],
    [
      /\b(gol|marcar|asistencia|delantero|portero|defensa)\b/,
      "lo que puedo aportar dentro del campo",
    ],
  ];
  const match = topics.find(([pattern]) => pattern.test(value));
  if (match) return match[1];
  const stripped = text
    .replace(/\b(mister|míster|hola|oye|eh|gavi|dayot|harry|vini|por favor)\b/gi, " ")
    .replace(/[¿?¡!.,;:]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return stripped.length > 3 ? `«${stripped.slice(0, 85)}»` : "lo que me acabas de comentar";
}

function genericConversationReply(context: ReplyContext): string {
  const text = context.text.trim();
  const value = cleanForMatching(text);
  const seed = context.variationSeed;
  const topic = messageTopic(text);

  // El fallback no inventa el tema de la conversación ni recicla una respuesta
  // corporativa larga. Reconoce el mensaje y pregunta solo cuando falta contexto.
  if (
    /[¿?]/.test(text) ||
    has(value, ["que opinas", "que piensas", "crees que", "como lo ves", "te parece"])
  ) {
    return pick(
      [
        `Te he entendido, míster. Sobre «${text.slice(0, 100)}», quiero contestarte con sentido y no inventar detalles. ¿Te refieres a mi rendimiento o a una decisión del equipo?`,
        `Buena pregunta. Lo que me planteas sobre ${topic} depende de la situación concreta. Dame ese detalle y te digo cómo lo veo.`,
        `Puedo hablarlo contigo, míster. No tengo suficiente información para asegurarte una respuesta concreta sobre eso, pero prefiero ser claro antes que cambiar de tema.`,
      ],
      seed,
      "fallback-question",
    );
  }

  if (
    has(value, [
      "me gusta",
      "me encanta",
      "odio",
      "no me gusta",
      "estoy cansado",
      "estoy contento",
      "estoy triste",
    ])
  ) {
    return pick(
      [
        "Entiendo, míster. Gracias por contármelo. ¿Qué es lo que más te preocupa de todo eso?",
        "Te escucho. No quiero sacar conclusiones precipitadas; cuéntame un poco más y te doy mi opinión sincera.",
        "Vale, entiendo cómo lo planteas. ¿Ha pasado algo en concreto o es una sensación que llevas teniendo un tiempo?",
      ],
      seed,
      "fallback-feeling",
    );
  }

  return pick(
    [
      `Vale, míster, te he leído. Sobre ${topic}, quiero asegurarme de no entenderte al revés. ¿Qué es lo que quieres que haga o que te responda?`,
      `Te sigo. No quiero contestarte con una frase que no venga al caso: ¿qué parte de «${text.slice(0, 90)}» quieres que comentemos?`,
      "Te escucho, míster. Dime un poco más para responderte a lo que realmente quieres decir, no a otra cosa.",
      "Entiendo la idea general, pero me falta un detalle para responderte bien. ¿Me lo concretas un poco?",
    ],
    seed,
    "fallback-statement",
  );
}

export function generateLocalPlayerReply(context: ReplyContext): string {
  const { text, intent, variationSeed: seed, player } = context;
  const value = cleanForMatching(text);
  const choose = <T>(items: readonly T[], slot: string) => pick(items, seed, slot);

  // Las preguntas con datos de ficha se contestan antes de cualquier respuesta genérica.
  // No se ejecuta en mensajes afirmativos que solo mencionan «el siguiente partido».
  const specificAnswer = intent === "question" ? answerQuestion(context) : null;
  if (specificAnswer) return specificAnswer;

  if (isClarificationQuestion(text)) return clarificationReply(context);

  // Las bromas sobre el aspecto físico se contestan con humor, no con un sermón.
  if (
    intent === "insult" &&
    has(value, ["feo", "fea", "asqueroso", "asquerosa", "horroroso", "horrorosa"])
  ) {
    return choose(
      [
        "Vaya, míster, hoy has venido fino. Espero que me valores más por lo que hago con el balón que por la cara.",
        "Jajaja, eso no lo puedo entrenar, míster. Mejor juzga cómo juego el fin de semana.",
        "Qué directo eres. No seré modelo, pero espero ganarme los elogios en el campo.",
        "Bueno, para gustos los colores. Yo voy a intentar que te guste más mi rendimiento.",
      ],
      "appearance-tease",
    );
  }

  switch (intent) {
    case "greeting":
      return sentence(
        seed,
        [
          "¡Hombre, míster!",
          "¡Buenas!",
          "¡Hola, míster!",
          "¡Ey, míster!",
          "¡Qué pasa, míster!",
          "¡Muy buenas!",
          "¡Aquí estamos!",
          "¡Me alegra leerte!",
          "¡Hombre, cuánto tiempo!",
          "¡Buenas, entrenador!",
        ],
        [
          "¿Cómo va todo?",
          "Todo bien por aquí, preparado para trabajar.",
          "Me alegra que te hayas pasado por aquí.",
          "¿Qué tal va el club?",
          "Aquí, con ganas de entrenar y competir.",
          "¿Cómo llevas el día?",
          "Todo tranquilo por mi parte.",
          "Siempre es buen momento para saludar.",
        ],
        [
          "¿Qué tal tú?",
          "Cuando quieras hablamos.",
          "Un saludo, míster.",
          "¿Qué me cuentas?",
          "¡Nos vemos en el campo!",
          "Espero que vaya todo bien.",
        ],
      );
    case "wellbeing":
      if (
        has(value, ["partido", "encuentro", "rival", "proximo", "siguiente", "viene", "manana"])
      ) {
        return sentence(
          seed,
          [
            "Gracias por preocuparte, míster.",
            "Estoy bien, entrenador, gracias.",
            "Por mi parte todo va bien.",
            "Se agradece que estés pendiente.",
            "Me encuentro bien y con ganas.",
          ],
          [
            "Estoy centrado en preparar el próximo partido y llegar en las mejores condiciones.",
            "Sigo trabajando para estar listo cuando llegue el siguiente encuentro.",
            "Tengo ganas de competir y ayudar al equipo en el partido que viene.",
            "Voy a cuidar los detalles para llegar preparado al próximo rival.",
          ],
          [
            "Ojalá podamos darte una alegría.",
            "Voy a darlo todo.",
            "Gracias por el apoyo.",
            "¡A por el partido!",
          ],
        );
      }
      return sentence(
        seed,
        [
          "Estoy bien, gracias por preguntar.",
          "Por aquí todo en orden, míster.",
          "Bien, poco a poco.",
          "Todo tranquilo por mi parte.",
          "Me encuentro bien y con ganas.",
          "Gracias por preocuparte.",
          "No me puedo quejar, entrenador.",
        ],
        [
          "Estoy centrado en entrenar y ayudar al equipo.",
          "Voy día a día, intentando mejorar y mantener la concentración.",
          "Con ganas de que llegue el siguiente partido.",
          "El grupo está trabajando y eso siempre ayuda.",
          "Intento cuidar los detalles para estar preparado cuando me necesites.",
          "Estoy enfocado en hacer bien mi trabajo.",
        ],
        [
          "¿Y tú, cómo estás?",
          "¿Qué tal va todo por el club?",
          "Gracias por estar pendiente.",
          "A ver si pronto te damos una alegría.",
          "Seguimos trabajando.",
        ],
      );
    case "compliment":
      return sentence(
        seed,
        [
          "Jajaja, gracias, míster.",
          "Vaya, no me esperaba ese cumplido.",
          "Así da gusto empezar el día.",
          "Me has sacado una sonrisa.",
          "Gracias por el comentario, entrenador.",
          "No sé qué decirte, míster.",
          "¡Qué grande eres!",
          "Se agradece que me lo digas.",
        ],
        [
          "Me alegra que me tengas ese cariño.",
          "Intentaré no ponerme colorado.",
          "Lo importante es que también te guste lo que hago en el campo.",
          "Me quedo con el buen rollo.",
          "Prometo seguir dando motivos para que hables bien de mí.",
          "No todos los días se recibe un mensaje así.",
        ],
        [
          "¡Un abrazo!",
          "Ahora toca demostrarlo jugando.",
          "Gracias de verdad.",
          "Me has alegrado el día.",
          "Seguimos, míster.",
        ],
      );
    case "praise":
      if (
        has(value, [
          "enhorabuena",
          "ayer",
          "partido de ayer",
          "buen partido ayer",
          "partidazo ayer",
          "jugaste genial",
          "estuviste genial",
        ])
      ) {
        return choose(
          [
            "Gracias, míster. Me alegra que te gustara el partido. Intenté ayudar al equipo en todo lo que pude y ojalá podamos repetirlo en el siguiente.",
            "¡Gracias! Sabía que era importante hacer un buen encuentro y me voy contento por haber podido aportar. Ahora toca mantener el nivel.",
            "Se agradece, míster. Me encontré bien en el campo y traté de cumplir con lo que pedía el partido. A seguir trabajando.",
            "Gracias, míster. Me alegra que te gustara el partido de ayer; intenté ayudar al equipo y cumplir con el plan.",
          ],
          "match-praise",
        );
      }
      return context.morale < 40
        ? sentence(
            seed,
            [
              "Gracias, míster.",
              "Te agradezco mucho que me lo digas.",
              "Me viene muy bien escuchar eso.",
              "Es importante para mí que lo valores.",
            ],
            [
              "Últimamente necesitaba un poco de confianza y voy a aprovecharla para recuperar mi mejor nivel.",
              "Sé que puedo dar más y este apoyo me ayuda a seguir apretando.",
              "Quiero mantener esta línea y demostrar que puedo ser importante.",
              "Voy a seguir trabajando para que no se quede solo en palabras.",
            ],
            [
              "Gracias por estar pendiente.",
              "No pienso conformarme.",
              "Quiero devolver esa confianza en el campo.",
            ],
          )
        : sentence(
            seed,
            [
              "Gracias, míster.",
              "Me alegra que lo veas así.",
              "Se agradece mucho, entrenador.",
              "Gracias por reconocerlo.",
              "¡Eso da energía!",
            ],
            [
              "Estoy trabajando para mantener el nivel y ayudar al equipo.",
              "Quiero seguir creciendo y aportar cada vez más.",
              "La temporada es larga y toca mantener la concentración.",
              "Intento hacer mi trabajo y darlo todo en cada partido.",
              "Me motiva saber que confías en lo que puedo aportar.",
            ],
            [
              "Vamos a por más.",
              "No voy a bajar el ritmo.",
              "Ojalá sigamos celebrando buenos partidos.",
              "Gracias por la confianza.",
            ],
          );
    case "encouragement":
      return sentence(
        seed,
        [
          "¡Así será, míster!",
          "Gracias por el empujón.",
          "He captado el mensaje.",
          "Puedes contar con mi compromiso.",
          "Eso es lo que quería escuchar.",
          "Se agradece la confianza.",
          "Voy con todo.",
        ],
        [
          "Voy a prepararme a conciencia para llegar al próximo partido al máximo.",
          "Estoy centrado en competir y ayudar al equipo desde el primer minuto del siguiente encuentro.",
          "Trabajaré esta semana para estar listo cuando llegue el partido que viene.",
          "Quiero responder a ese apoyo con intensidad y concentración en el próximo partido.",
          "Me motiva saber que cuentas conmigo para el siguiente encuentro.",
          "Voy a darlo todo en el próximo partido y no guardarme nada en el campo.",
        ],
        [
          "Vamos a por ello.",
          "Ojalá podamos darte una alegría.",
          "No te voy a fallar en actitud.",
          "Ahora toca demostrarlo en el césped.",
          "¡A por el rival!",
          "Gracias, míster.",
        ],
      );
    case "trust":
      return sentence(
        seed,
        [
          "Gracias por confiar en mí, míster.",
          "Lo valoro mucho, entrenador.",
          "Me alegra saber que cuentas conmigo.",
          "Eso significa mucho para mí.",
          "Puedes contar con mi compromiso.",
        ],
        [
          "Voy a responder a esa confianza con trabajo y rendimiento.",
          "Quiero ser importante para este proyecto y ayudar al grupo.",
          "No pienso relajarme; seguiré peleando por mi sitio.",
          "Estoy preparado para asumir la responsabilidad que me des.",
          "Me da tranquilidad saber cuál es mi papel.",
        ],
        [
          "Seguimos juntos.",
          "Vamos a por los objetivos.",
          "Gracias por dejarlo claro.",
          "Lo demostraré en el campo.",
        ],
      );
    case "playing_time":
      return sentence(
        seed,
        [
          "Entiendo, míster.",
          "Sé que quieres hablar de mis minutos.",
          "Te agradezco que lo pongas sobre la mesa.",
          "Quiero tener un papel importante.",
        ],
        [
          "Estoy preparado para competir por un puesto y aprovechar cada oportunidad.",
          "Sé que hay competencia, pero creo que puedo aportar cosas al equipo.",
          "Voy a trabajar para que tengas motivos para darme más minutos.",
          "Me gustaría participar más, aunque entiendo que las decisiones dependen del equipo.",
          "Quiero que valoremos qué necesito mejorar para entrar más en tus planes.",
        ],
        [
          "¿Qué esperas de mí para dar ese paso?",
          "Estoy dispuesto a demostrarlo.",
          "No quiero que esto afecte al grupo.",
          "Hablemos con sinceridad.",
        ],
      );
    case "criticism":
      return sentence(
        seed,
        [
          "Entiendo que estés enfadado, míster.",
          "Sé que no ha sido suficiente.",
          "No voy a esconderme detrás de excusas.",
          "Acepto que me lo digas de frente.",
          "Tienes derecho a exigirme más.",
        ],
        [
          "No he estado al nivel que se espera de mí y tengo que reaccionar.",
          "Puedo mejorar mi rendimiento y voy a trabajar en ello.",
          "Quiero revisar qué estoy haciendo mal y corregirlo en el próximo entrenamiento.",
          "No me gusta fallar al equipo, pero prefiero responder con trabajo.",
          "Sé que puedo ofrecer mucho más de lo que has visto últimamente.",
        ],
        [
          "Dame la oportunidad de demostrarlo.",
          "Voy a intentar que se note el cambio.",
          "No quiero que vuelva a pasar.",
          "Gracias por ser claro conmigo.",
          "Lo hablaré también con el cuerpo técnico.",
        ],
      );
    case "insult": {
      const openings = [
        "Míster, eso me ha molestado y quiero que nos tratemos con respeto.",
        "No te voy a engañar: no me ha sentado bien que me insultes.",
        "Entiendo que puedas estar enfadado, pero necesito respeto.",
        "Eso ha estado fuera de lugar; prefiero que mantengamos el respeto.",
        "Podemos hablar claro, pero sin insultos.",
        "No me parece justo que me hables así; también merezco respeto.",
        "Prefiero que mantengamos el respeto, aunque no estemos de acuerdo.",
        "Una cosa es exigirme y otra faltarme al respeto.",
        "No esperaba ese trato por tu parte; hablemos con respeto.",
        "Vamos a bajar un poco el tono y a tratarnos con respeto.",
      ];
      const cores = [
        "Acepto las críticas sobre mi juego y sé que tengo cosas que mejorar.",
        "Si he hecho un mal partido, dímelo y lo analizaré; los ataques personales no ayudan.",
        "Quiero trabajar para el equipo y responderte con hechos.",
        "No tengo problema en escuchar lo que piensas, aunque no sea agradable.",
        "Estoy dispuesto a asumir responsabilidades y corregir lo que no haya hecho bien.",
        "Podemos resolver cualquier problema hablando de fútbol y de hechos.",
      ];
      const endings = [
        "¿Podemos hablarlo sin faltarnos?",
        "Dime qué quieres que cambie en el campo.",
        "Prefiero centrarme en encontrar una solución.",
        "No quiero que esto se convierta en una pelea.",
        "Estoy aquí para competir y mejorar.",
        "Hablemos claro y seguimos adelante.",
      ];
      return sentence(seed, openings, cores, endings, false);
    }
    case "transfer": {
      const directDemand = has(value, [
        "vete del equipo",
        "vete del club",
        "vete de mi equipo",
        "que te vayas del equipo",
        "que te marches del equipo",
        "quiero que te vayas del equipo",
        "quiero que te vayas de mi equipo",
        "quiero que te marches del equipo",
        "quiero que salgas del equipo",
        "quiero que salgas de mi equipo",
        "no te quiero en el equipo",
        "no te quiero en mi equipo",
        "quiero que te largues",
        "quiero venderte",
        "te voy a vender",
        "no tienes sitio en el equipo",
        "buscate otro equipo",
      ]);
      const alsoCriticises = has(value, [
        "malisimo",
        "malisima",
        "eres muy malo",
        "eres muy mala",
        "juegas fatal",
        "eres un paquete",
        "no vales",
        "eres pesimo",
        "eres pesima",
      ]);
      if (directDemand && alsoCriticises) {
        return pick(
          [
            "Entiendo que estás muy descontento con mi rendimiento y que quieres que salga del club, míster. No voy a esquivar lo que dices: si tu decisión es definitiva, prefiero que hablemos de una salida; si aún puedo cambiar tu opinión, dime qué necesitas ver de mí.",
            "Veo que no es solo una crítica: me estás diciendo que no me quieres en el equipo. Me duele escucharlo, pero quiero saber si has tomado ya la decisión de venderme o si esperas una reacción por mi parte.",
            "Sé que no he estado a la altura de lo que esperabas y entiendo que te plantees prescindir de mí. No voy a discutir tu autoridad; hablemos claro sobre si mi futuro está fuera del club.",
          ],
          seed,
          "transfer-demand-with-criticism",
        );
      }
      if (directDemand) {
        return pick(
          [
            "Entiendo, míster: quieres que salga del club. No es lo que me gustaría, pero prefiero que hablemos con claridad sobre si la decisión es definitiva y qué opciones tenemos.",
            "No es fácil escuchar que ya no cuentas conmigo. Quiero saber si hay margen para recuperar mi sitio o si el club prefiere buscarme una salida.",
            "Veo que mi futuro aquí está en duda. Estoy dispuesto a escuchar al club y a hablar de una posible salida con respeto.",
          ],
          seed,
          "transfer-direct-demand",
        );
      }
      return sentence(
        seed,
        [
          "Es un tema serio, míster.",
          "No voy a tomarme a la ligera lo que planteas.",
          "Prefiero que hablemos con total sinceridad.",
          "Entiendo que quieras valorar mi futuro.",
        ],
        [
          "Quiero saber qué papel tendría aquí antes de tomar cualquier decisión.",
          "Mi prioridad es jugar y sentir que tengo un proyecto deportivo claro.",
          "Si no entro en tus planes, tendremos que hablar de las opciones con respeto.",
          "No quiero que la situación se alargue sin saber qué esperas de mí.",
        ],
        [
          "¿Cuál es tu idea para mi futuro?",
          "Estoy dispuesto a escuchar la propuesta.",
          "Hablemos antes de dar ningún paso.",
          "Quiero que encontremos la mejor salida para todos.",
        ],
      );
    }
    case "contract": {
      if (
        has(value, [
          "aumentar tu sueldo",
          "subir tu sueldo",
          "subida de sueldo",
          "aumentarte el sueldo",
          "mejorar tu salario",
          "subir el salario",
          "aumentar tu salario",
          "subirte el sueldo",
          "mejorar el sueldo",
        ])
      ) {
        return pick(
          [
            "Sí, me gustaría hablar de una mejora si el club considera que mi rendimiento y mi papel la justifican. No quiero precipitarme: prefiero escuchar la propuesta y valorar también el proyecto deportivo.",
            "No te voy a decir que no, míster. Una mejora salarial sería positiva, pero para mí también cuenta la confianza y el papel que voy a tener en el equipo. Hablemos de una propuesta concreta.",
            "Me gustaría que se reconociera mi trabajo, aunque no quiero que todo se reduzca al dinero. Si tienes una oferta, la estudiaré con calma.",
          ],
          seed,
          "contract-salary-increase",
        );
      }
      if (
        has(value, [
          "bajarme el sueldo",
          "reducirme el sueldo",
          "bajada de sueldo",
          "recortarme el sueldo",
          "reducir mi salario",
        ])
      ) {
        return pick(
          [
            "No sería una decisión sencilla, míster. Tendría que entender por qué propone el club esa reducción y qué papel tendría en el proyecto antes de responder.",
            "Prefiero revisar todos los detalles. El salario importa, pero también la estabilidad, los objetivos del equipo y la confianza deportiva.",
          ],
          seed,
          "contract-salary-cut",
        );
      }
      if (
        has(value, [
          "quieres renovar",
          "te gustaria renovar",
          "quieres renovar tu contrato",
          "renovarias",
          "renovacion de contrato",
        ])
      ) {
        return pick(
          [
            "Estoy abierto a renovar si el club sigue contando conmigo y podemos llegar a un acuerdo que satisfaga a las dos partes. Me gustaría conocer el proyecto y las condiciones.",
            "Me gustaría seguir si tengo un papel importante y el proyecto me convence. Hablemos de duración, condiciones y expectativas deportivas.",
          ],
          seed,
          "contract-renewal",
        );
      }
      return sentence(
        seed,
        [
          "Es importante hablarlo con claridad, míster.",
          "Gracias por sacar el tema.",
          "Quiero entender bien qué propone el club.",
          "Prefiero que seamos transparentes.",
        ],
        [
          "Me gustaría conocer las condiciones y el papel que tendría en el proyecto.",
          "Para mí cuentan tanto las condiciones como la confianza deportiva.",
          "No quiero precipitarme; prefiero valorar la propuesta con calma.",
          "Estoy abierto a hablar, aunque necesitaría revisar los detalles.",
        ],
        [
          "Cuando tengas una propuesta concreta, la estudiamos.",
          "Lo mejor es que lo hablemos sin presión.",
          "Quiero tomar una decisión bien pensada.",
        ],
      );
    }
    case "injury":
      if (player.injuredUntilDate && player.injuredUntilDate > context.date) {
        return `Sigo recuperándome${player.injuryType ? ` de ${player.injuryType.toLocaleLowerCase("es")}` : ""}, míster. La fecha prevista de regreso que figura es el ${readableDate(player.injuredUntilDate)}. No quiero precipitar la vuelta.`;
      }
      return sentence(
        seed,
        [
          "Gracias por preocuparte, míster.",
          "Te agradezco que preguntes.",
          "Por ahora no tengo una baja activa registrada.",
          "Estoy en contacto con el cuerpo médico.",
        ],
        [
          "Quiero estar al cien por cien y avisar si noto cualquier molestia.",
          "Según los datos de la partida, estoy disponible y puedo seguir entrenando con normalidad.",
          "Lo importante es cuidarse para poder ayudar al equipo.",
          "No tengo una lesión activa registrada, aunque el cuerpo médico siempre tiene la última palabra.",
        ],
        [
          "Te iré informando de cualquier novedad.",
          "Gracias por estar pendiente.",
          "Prefiero ser prudente y cuidar los detalles.",
          "Seguimos trabajando.",
        ],
      );
    case "training":
      return sentence(
        seed,
        [
          "Entendido, míster.",
          "Tomo nota.",
          "Lo tendré presente.",
          "De acuerdo, entrenador.",
          "Gracias por marcarme el camino.",
        ],
        [
          "Voy a centrarme en ese aspecto durante los entrenamientos.",
          "Intentaré corregirlo y trasladarlo al campo.",
          "Trabajaré con intensidad para mejorar ese detalle.",
          "Sé que la constancia es lo que marca la diferencia.",
          "Quiero que veas una evolución real en mi trabajo diario.",
        ],
        [
          "Te iré demostrando el progreso.",
          "Cuento con el apoyo del cuerpo técnico.",
          "No voy a dejar de esforzarme.",
          "Vamos paso a paso.",
        ],
      );
    case "tactics":
      if (
        has(value, [
          "salir de titular",
          "salir de inicio",
          "salgas de titular",
          "salgas de inicio",
          "quiero que seas titular",
        ])
      ) {
        return pick(
          [
            "Perfecto, míster. Si cuentas conmigo de inicio, me prepararé para salir concentrado desde el primer minuto y cumplir el plan de partido.",
            "Me motiva que me des la titularidad. Voy a llegar preparado y a darlo todo desde el comienzo.",
            "Entendido. Si voy a salir de titular, estudiaré bien lo que necesitas de mí y trataré de marcar el ritmo del partido desde el inicio.",
          ],
          seed,
          "lineup-starting",
        );
      }
      return sentence(
        seed,
        [
          "Entendido, míster.",
          "De acuerdo, entrenador.",
          "He captado la indicación.",
          "Lo puedo trabajar.",
          "Tomo nota de lo que me pides.",
        ],
        [
          "Intentaré respetar esa función y mantener el equilibrio del equipo.",
          "Me adaptaré a la posición y a los movimientos que necesitas.",
          "Lo importante será coordinarnos bien con los compañeros.",
          "Voy a tenerlo presente en el entrenamiento y en el partido.",
          "Si cambiamos la altura o la presión, estaré atento a las coberturas.",
        ],
        [
          "Si hay algún detalle concreto, dímelo.",
          "Quiero que el equipo lo ejecute bien.",
          "Trabajaremos para que salga natural.",
          "Estoy preparado para adaptarme.",
        ],
      );
    case "gratitude":
      return sentence(
        seed,
        [
          "No hay de qué, míster.",
          "Gracias a ti.",
          "Se agradece que lo valores.",
          "Un placer, entrenador.",
        ],
        [
          "Estamos en el mismo barco y quiero aportar todo lo que pueda.",
          "El apoyo del cuerpo técnico también cuenta mucho.",
          "Voy a seguir trabajando para el equipo.",
          "Me alegra que podamos hablar con confianza.",
        ],
        [
          "Seguimos adelante.",
          "Cuenta conmigo.",
          "Vamos a por los objetivos.",
          "¡A por la próxima!",
        ],
      );
    case "apology":
      return sentence(
        seed,
        [
          "No te preocupes, míster.",
          "Está bien, entrenador.",
          "Agradezco que me lo digas.",
          "Por mi parte no hay problema.",
        ],
        [
          "Lo importante es que podamos hablar las cosas y seguir trabajando juntos.",
          "Todos podemos equivocarnos; lo importante es aprender y avanzar.",
          "Prefiero que dejemos atrás el malentendido y nos centremos en el equipo.",
          "Entiendo lo que quieres decir y acepto tus disculpas.",
        ],
        [
          "Seguimos adelante.",
          "No le demos más vueltas.",
          "Estamos juntos en esto.",
          "Todo bien por mi parte.",
        ],
      );
    case "farewell":
      return sentence(
        seed,
        [
          "¡Hasta luego, míster!",
          "Nos vemos, entrenador.",
          "Cuídate.",
          "Ha sido un placer hablar contigo.",
        ],
        [
          "Mañana seguiré trabajando para llegar preparado.",
          "Me quedo con lo que hemos hablado.",
          "Seguimos centrados en el equipo.",
          "Espero que tengas buen día.",
        ],
        [
          "¡Nos vemos en el entrenamiento!",
          "Un abrazo.",
          "Hasta la próxima.",
          "¡A por el siguiente partido!",
        ],
      );
    case "question": {
      if (has(value, ["que tal", "como estas", "que haces", "que cuentas"])) {
        return "Estoy bien, míster, gracias por preguntar. ¿Y tú, cómo llevas el día?";
      }
      if (
        has(value, ["puedes", "podrias", "podras", "serias capaz", "te ves capaz", "quieres jugar"])
      ) {
        return choose(
          [
            "Por mi parte, tengo ganas y me veo preparado para ayudar al equipo. Si decides contar conmigo, intentaré estar a la altura.",
            "Creo que puedo aportar, míster. Tendrás que valorar cómo estoy en los entrenamientos y qué necesita el equipo.",
            "Estoy dispuesto a hacerlo. Dime qué papel tienes pensado para mí y trabajaré para cumplirlo.",
          ],
          "ability-question",
        );
      }
      if (
        has(value, [
          "por que no juego",
          "porque no juego",
          "por que no me pones",
          "porque no me pones",
        ])
      ) {
        return "No puedo saber exactamente qué estás valorando desde el banquillo, míster. Yo seguiré trabajando para ganarme minutos; también me gustaría saber qué necesitas ver de mí.";
      }
      if (has(value, ["quien eres", "como te llamas"]))
        return `Soy ${player.name}, míster. Estoy aquí para competir, trabajar y ayudar al equipo.`;
      if (has(value, ["te gusta", "te mola", "estas contento", "eres feliz"])) {
        return choose(
          [
            "Me gusta formar parte del equipo y sentir que puedo aportar. Como en cualquier temporada, hay cosas que podemos mejorar.",
            "Estoy contento cuando puedo competir y ayudar a mis compañeros. Lo importante es que el grupo siga creciendo.",
            "Lo disfruto, míster. Cada partido es una oportunidad para demostrar lo que podemos hacer juntos.",
          ],
          "like-question",
        );
      }
      return choose(
        [
          `No quiero darte una respuesta inventada, míster. Entiendo que me preguntas: «${text.trim()}». ¿Lo dices por mi situación deportiva o por algo fuera del campo?`,
          `Buena pregunta. No tengo ese dato concreto en mi ficha, así que prefiero ser sincero antes que improvisar. ¿Qué aspecto quieres saber exactamente?`,
          `Te sigo, míster, pero esa pregunta puede tener varias lecturas. ¿Te refieres a lo que pienso como futbolista o a mi situación en el equipo?`,
        ],
        "unknown-question",
      );
    }
    case "personal":
      return sentence(
        seed,
        [
          "Gracias por contármelo, míster.",
          "Te agradezco que compartas eso conmigo.",
          "Entiendo, no siempre es fácil hablar de estos temas.",
        ],
        [
          "Espero que la situación mejore y que puedas encontrar algo de tranquilidad.",
          "Si necesitas hablarlo, podemos hacerlo con calma.",
          "No quiero dar por hecho cómo te sientes, pero te deseo lo mejor.",
          "Lo importante es que no tengas que cargar con todo tú solo.",
        ],
        [
          "Cuídate mucho.",
          "Gracias por confiar en mí.",
          "Espero que todo vaya bien.",
          "Aquí tienes a un compañero para escucharte.",
        ],
      );
    case "unintelligible":
      return choose(
        [
          "Perdona, míster, ese mensaje parece tener caracteres mezclados y no consigo descifrarlo. ¿Puedes escribirlo de otra manera?",
          "No logro entender esa cadena de letras. Prueba a enviármelo de nuevo y te contesto.",
          "Creo que el texto ha llegado ilegible, míster. ¿Puedes repetirlo con otras palabras?",
        ],
        "unintelligible",
      );
    case "conversation":
      return genericConversationReply(context);
    case "neutral":
    default:
      return genericConversationReply(context);
  }
}
