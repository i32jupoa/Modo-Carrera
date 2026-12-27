/**
 * Momentos interactivos tipo penalti (plan «Partidos bonitos e interactivos»).
 *
 * Cuando salta una ocasión clara o una falta peligrosa, el usuario elige
 * cómo resolverla y el azar —acotado— decide. La elección importa de verdad
 * (acertar el lado del portero o el del remate rival mejora mucho), pero
 * ninguna opción es segura ni imposible: la probabilidad de éxito vive
 * siempre entre 0,12 y 0,65, modulada por la media del rematador y del
 * portero sin romper ese rango.
 *
 * Significado de `success` según el momento:
 * - `ocasion-propia` / `falta-propia`: gol tuyo.
 * - `parada-rival` / `falta-rival`: parada de tu portero (sin gol rival).
 *
 * Números base con medias iguales (75 contra 75), antes del ajuste por media:
 *
 * Ocasión propia (el portero se vence a izquierda 38% / derecha 38% /
 * aguanta centro 24%; palo corto = izquierda, palo largo = derecha):
 * - Al palo: 0,20 si el portero adivina ese palo, 0,46 si se va al otro,
 *   0,40 si aguanta en el centro. Esperado ≈ 0,35.
 * - Picarla: 0,44 si el portero se vence a un lado, 0,12 si aguanta en el
 *   centro. Esperado ≈ 0,36, pero con mucha varianza: es la opción de
 *   premio gordo y batacazo.
 * - Pase al compañero: 0,32 fijo, dé igual el lado del portero. Más seguro
 *   que picarla (nunca cae a 0,12) pero con menos premio (nunca sube a
 *   0,44): decide otro y el techo es el suyo.
 *
 * Parada rival (el remate va a izquierda 40% / derecha 40% / centro 20%):
 * - Lanzarte al lado del remate: 0,60 de parada; al centro con remate a un
 *   lado: 0,34; al lado contrario: 0,16. Aguantar y que vaya al centro: 0,55.
 *
 * Falta propia peligrosa:
 * - Directa al palo: 0,14 si el portero cubre ese palo, 0,32 si se va al
 *   otro, 0,27 si aguanta. Esperado ≈ 0,24.
 * - Centrar al área: 0,20 fijo (remate de un compañero), sin varianza.
 *
 * Falta rival peligrosa (el tiro va a un palo 42% + 42%, al centro 16%):
 * - Cubrir el palo del tiro: 0,52 de parada; centro con tiro a un palo:
 *   0,30; palo contrario: 0,14. Aguantar y que vaya al centro: 0,48.
 *
 * Ajuste por medias: ±0,006 por punto de diferencia rematador-portero
 * (o portero-rematador al parar), con tope ±0,09, y clamp final 0,12-0,65.
 *
 * Puro y determinista con el `rng` inyectado. Sin imports de React.
 */

/** Momento interactivo que se le presenta al usuario. */
export type InteractiveMomentKind =
  | "ocasion-propia" // ocasión clara tuya: eliges remate o pase
  | "parada-rival" // ocasión clara rival: eliges lado para parar
  | "falta-propia" // falta peligrosa a favor: palo o centro
  | "falta-rival"; // falta peligrosa en contra: lado a cubrir

/** Elección del usuario. Cada momento admite solo las suyas (`choicesFor`). */
export type InteractiveChoiceId =
  | "palo-corto" // ocasión propia: remate al primer palo (izquierda)
  | "palo-largo" // ocasión propia: remate cruzado al segundo palo (derecha)
  | "picarla" // ocasión propia: vaselina suave por encima del portero
  | "pase" // ocasión propia: pase al compañero mejor colocado
  | "izquierda" // parada/falta rival: lanzarte o cubrir tu izquierda
  | "centro" // parada/falta rival: aguantar en el centro
  | "derecha" // parada/falta rival: lanzarte o cubrir tu derecha
  | "palo" // falta propia: tiro directo buscando el palo
  | "centro-falta"; // falta propia: centrar al área

/** Lado de la portería, desde el punto de vista del usuario. */
export type GoalSide = "izquierda" | "centro" | "derecha";

export type InteractiveChoice = {
  id: InteractiveChoiceId;
  /** Etiqueta corta del botón, en español y en palabras. */
  label: string;
  /** Una línea que explica el riesgo y el premio, sin flechas. */
  detail: string;
};

export type InteractiveMomentResult = {
  kind: InteractiveMomentKind;
  choice: InteractiveChoiceId;
  /**
   * true = gol tuyo en ocasión/falta propia; parada (sin gol rival) en
   * parada/falta rival.
   */
  success: boolean;
  /** Probabilidad de éxito que se sorteó, siempre entre 0,12 y 0,65. */
  probability: number;
  /**
   * Lado al que se venció el portero: el rival en ocasión/falta propia, el
   * tuyo (tu elección) en parada/falta rival.
   */
  keeperSide: GoalSide;
  /**
   * Lado al que fue el remate: el de tu elección en ocasión/falta propia
   * (null si elegiste pase o centro, remata un compañero), el lado oculto
   * del tiro rival en parada/falta rival.
   */
  shooterSide: GoalSide | null;
  /** Titular corto del desenlace, en español. */
  headline: string;
  /** Una frase que explica qué pasó y por qué. */
  detail: string;
};

/** Banda dura de probabilidad: nunca segura, nunca imposible. */
export const INTERACTIVE_PROBABILITY_CAPS = { min: 0.12, max: 0.65 } as const;

const clamp = (value: number, min: number, max: number) =>
  Math.max(min, Math.min(max, Number.isFinite(value) ? value : min));

const finite = (value: unknown, fallback: number) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
};

const CHOICES: Record<InteractiveMomentKind, InteractiveChoice[]> = {
  "ocasion-propia": [
    {
      id: "palo-corto",
      label: "Al palo corto",
      detail: "Remate seco al primer palo; si el portero lo lee, la para.",
    },
    {
      id: "palo-largo",
      label: "Al palo largo",
      detail: "Cruzado al segundo palo, lejos del portero si se vence pronto.",
    },
    {
      id: "picarla",
      label: "Picarla",
      detail: "Si el portero se vence entra suave; si aguanta, te la caza.",
    },
    {
      id: "pase",
      label: "Pase al compañero",
      detail: "Más seguro, menos premio: decide otro mejor colocado.",
    },
  ],
  "parada-rival": [
    {
      id: "izquierda",
      label: "A tu izquierda",
      detail: "Lanzarte a ese lado con todo.",
    },
    {
      id: "centro",
      label: "Aguantar en el centro",
      detail: "Esperar el remate y reaccionar; cubre el tiro centrado.",
    },
    {
      id: "derecha",
      label: "A tu derecha",
      detail: "Lanzarte a ese lado con todo.",
    },
  ],
  "falta-propia": [
    {
      id: "palo",
      label: "Directa al palo",
      detail: "Buscar la escuadra; si el portero cubre ese palo, llega.",
    },
    {
      id: "centro-falta",
      label: "Centrar al área",
      detail: "Balón al área para el remate de un compañero, sin varianza.",
    },
  ],
  "falta-rival": [
    {
      id: "izquierda",
      label: "Cubrir tu izquierda",
      detail: "Colocarte hacia ese palo antes del tiro.",
    },
    {
      id: "centro",
      label: "Aguantar en el centro",
      detail: "Quedarte centrado tras la barrera y reaccionar.",
    },
    {
      id: "derecha",
      label: "Cubrir tu derecha",
      detail: "Colocarte hacia ese palo antes del tiro.",
    },
  ],
};

/** Elecciones válidas de cada momento, con su texto para los botones. */
export function choicesFor(kind: InteractiveMomentKind): InteractiveChoice[] {
  return (CHOICES[kind] ?? []).map((choice) => ({ ...choice }));
}

function assertValidChoice(kind: InteractiveMomentKind, choice: InteractiveChoiceId): void {
  if (!CHOICES[kind]?.some((entry) => entry.id === choice)) {
    throw new RangeError(`Elección «${choice}» no válida para el momento «${kind}».`);
  }
}

/** Lado del remate que implica cada elección propia (null = remata otro). */
function ownShooterSide(choice: InteractiveChoiceId): GoalSide | null {
  switch (choice) {
    case "palo-corto":
    case "palo":
      return "izquierda";
    case "palo-largo":
      return "derecha";
    case "picarla":
      return "centro";
    default:
      return null; // pase / centro-falta
  }
}

/** Distribución del lado oculto: portero rival o remate rival. */
function drawHiddenSide(kind: InteractiveMomentKind, rng: () => number): GoalSide {
  const roll = clamp(rng(), 0, 0.999999);
  // [izquierda, centro, derecha] según el momento (ver cabecera).
  const weights: [number, number, number] =
    kind === "ocasion-propia"
      ? [0.38, 0.24, 0.38]
      : kind === "falta-propia"
        ? [0.38, 0.24, 0.38]
        : kind === "parada-rival"
          ? [0.4, 0.2, 0.4]
          : [0.42, 0.16, 0.42]; // falta-rival: el tiro busca un palo
  if (roll < weights[0]) return "izquierda";
  if (roll < weights[0] + weights[1]) return "centro";
  return "derecha";
}

/** Probabilidad base (medias iguales) según elección y lado oculto. */
function baseProbability(
  kind: InteractiveMomentKind,
  choice: InteractiveChoiceId,
  hiddenSide: GoalSide,
): number {
  if (kind === "ocasion-propia") {
    if (choice === "pase") return 0.32; // seguro y con techo, ver cabecera
    if (choice === "picarla") return hiddenSide === "centro" ? 0.12 : 0.44;
    const side = ownShooterSide(choice);
    if (hiddenSide === side) return 0.2; // el portero adivinó el palo
    if (hiddenSide === "centro") return 0.4; // aguantó y el palo queda lejos
    return 0.46; // se venció al otro lado
  }
  if (kind === "falta-propia") {
    if (choice === "centro-falta") return 0.2;
    if (hiddenSide === "izquierda") return 0.14; // cubre el palo del tiro
    if (hiddenSide === "centro") return 0.27;
    return 0.32; // se fue al otro palo
  }
  // Parada o falta rival: la elección es el lado de tu portero y el lado
  // oculto es el del remate rival.
  const keeperChoice = choice as GoalSide;
  if (kind === "parada-rival") {
    if (keeperChoice === hiddenSide) return hiddenSide === "centro" ? 0.55 : 0.6;
    if (keeperChoice === "centro" || hiddenSide === "centro") return 0.34;
    return 0.16; // te lanzaste al lado contrario
  }
  // falta-rival
  if (keeperChoice === hiddenSide) return hiddenSide === "centro" ? 0.48 : 0.52;
  if (keeperChoice === "centro") return 0.3;
  if (hiddenSide === "centro") return 0.26;
  return 0.14; // cubriste el palo contrario
}

export type InteractiveProbabilityArgs = {
  kind: InteractiveMomentKind;
  choice: InteractiveChoiceId;
  /** Media del rematador (tuyo en ocasión/falta propia, rival al parar). */
  playerRating: number;
  /** Media del portero (rival en ocasión/falta propia, tuyo al parar). */
  keeperRating: number;
  /**
   * Lado oculto ya sorteado: el del portero rival en ocasión/falta propia,
   * el del remate rival en parada/falta rival.
   */
  hiddenSide: GoalSide;
};

/**
 * Probabilidad de éxito de una elección dado el lado oculto, acotada siempre
 * a 0,12–0,65. Útil para medir el efecto de la elección sin sortear.
 */
export function interactiveProbability(args: InteractiveProbabilityArgs): number {
  assertValidChoice(args.kind, args.choice);
  const player = clamp(finite(args.playerRating, 75), 40, 99);
  const keeper = clamp(finite(args.keeperRating, 75), 40, 99);
  const ownMoment = args.kind === "ocasion-propia" || args.kind === "falta-propia";
  // Al rematar manda tu media contra el portero; al parar, al revés.
  const ratingEdge = clamp(((ownMoment ? player - keeper : keeper - player) * 0.006), -0.09, 0.09);
  return clamp(
    baseProbability(args.kind, args.choice, args.hiddenSide) + ratingEdge,
    INTERACTIVE_PROBABILITY_CAPS.min,
    INTERACTIVE_PROBABILITY_CAPS.max,
  );
}

const SIDE_TEXT: Record<GoalSide, string> = {
  izquierda: "la izquierda",
  centro: "el centro",
  derecha: "la derecha",
};

function outcomeText(
  kind: InteractiveMomentKind,
  choice: InteractiveChoiceId,
  success: boolean,
  hiddenSide: GoalSide,
): { headline: string; detail: string } {
  const keeperGuessed =
    (kind === "ocasion-propia" || kind === "falta-propia") &&
    ownShooterSide(choice) !== null &&
    ownShooterSide(choice) === hiddenSide;
  const keeperRead = (kind === "parada-rival" || kind === "falta-rival") && choice === hiddenSide;

  if (kind === "ocasion-propia") {
    if (success) {
      return choice === "picarla"
        ? { headline: "¡Gol de vaselina!", detail: "El portero se venció y la picada entró suave." }
        : choice === "pase"
          ? { headline: "¡Gol del compañero!", detail: "El pase lo dejó solo y no perdonó." }
          : {
              headline: "¡Gol! Remate colocado.",
              detail: `El portero se fue a ${SIDE_TEXT[hiddenSide]} y el balón entró por el otro lado.`,
            };
    }
    return choice === "picarla" && hiddenSide === "centro"
      ? { headline: "¡La caza el portero!", detail: "Aguantó en el centro y atrapó la vaselina." }
      : choice === "pase"
        ? { headline: "¡La falla el compañero!", detail: "El pase era bueno, pero el remate se fue fuera." }
        : keeperGuessed
          ? { headline: "¡Paradón del portero!", detail: "Leyó el remate y llegó a ese palo." }
          : { headline: "¡Fuera por poco!", detail: "El remate buscaba el palo y se marchó rozándolo." };
  }

  if (kind === "falta-propia") {
    if (success) {
      return choice === "centro-falta"
        ? { headline: "¡Gol de cabeza!", detail: "El centro encontró compañero y el remate entró." }
        : { headline: "¡Gol de falta!", detail: "Directa a la escuadra, imposible para el portero." };
    }
    return choice === "centro-falta"
      ? { headline: "Despeja la defensa.", detail: "El centro al área lo sacó un central." }
      : keeperGuessed
        ? { headline: "¡La saca el portero!", detail: "Cubrió ese palo y desvió el tiro de falta." }
        : { headline: "¡Al palo y fuera!", detail: "La falta rozó la escuadra y se marchó." };
  }

  if (kind === "parada-rival") {
    if (success) {
      return keeperRead
        ? { headline: "¡Paradón de tu portero!", detail: "Leyó el remate y llegó a ese lado." }
        : { headline: "¡La salva tu portero!", detail: "Reaccionó a tiempo y desvió el remate." };
    }
    return choice === "centro"
      ? { headline: "Gol rival.", detail: `El remate fue a ${SIDE_TEXT[hiddenSide]} y tu portero aguantó en el centro.` }
      : { headline: "Gol rival.", detail: `El remate fue a ${SIDE_TEXT[hiddenSide]}, al lado contrario de tu portero.` };
  }

  // falta-rival
  if (success) {
    return keeperRead
      ? { headline: "¡La para tu portero!", detail: "Cubrió ese palo y sacó el tiro de falta." }
      : { headline: "¡Desviada!", detail: "Tu portero llegó a tocarla y la mandó a córner." };
  }
  return { headline: "Gol de falta rival.", detail: `El tiro fue a ${SIDE_TEXT[hiddenSide]} y no llegó tu portero.` };
}

/**
 * Resuelve el momento: sortea el lado oculto (portero rival o remate rival)
 * salvo que venga dado en `hiddenSide`, calcula la probabilidad acotada de
 * la elección y sortea el desenlace. Determinista con el `rng` inyectado:
 * consume 1 número para el lado oculto (si no viene dado) y 1 para el éxito.
 */
export function resolveInteractiveMoment(args: {
  kind: InteractiveMomentKind;
  choice: InteractiveChoiceId;
  playerRating: number;
  keeperRating: number;
  rng: () => number;
  /** Lado oculto ya sorteado por la interfaz, si lo tiene. */
  hiddenSide?: GoalSide;
}): InteractiveMomentResult {
  assertValidChoice(args.kind, args.choice);
  const hiddenSide = args.hiddenSide ?? drawHiddenSide(args.kind, args.rng);
  const probability = interactiveProbability({
    kind: args.kind,
    choice: args.choice,
    playerRating: args.playerRating,
    keeperRating: args.keeperRating,
    hiddenSide,
  });
  const success = clamp(args.rng(), 0, 0.999999) < probability;
  const ownMoment = args.kind === "ocasion-propia" || args.kind === "falta-propia";
  const { headline, detail } = outcomeText(args.kind, args.choice, success, hiddenSide);

  return {
    kind: args.kind,
    choice: args.choice,
    success,
    probability,
    keeperSide: ownMoment ? hiddenSide : (args.choice as GoalSide),
    shooterSide: ownMoment ? ownShooterSide(args.choice) : hiddenSide,
    headline,
    detail,
  };
}
