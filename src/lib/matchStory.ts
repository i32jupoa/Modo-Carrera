/**
 * Historia continua del partido: previo → descanso → final.
 *
 * Funciones puras y sin dependencias del store/catálogo. Todo el texto se
 * deriva exclusivamente de los datos que el llamador pasa por parámetros:
 * - El previo ni siquiera acepta resultado/eventos, así que no puede filtrar
 *   spoilers aunque el partido ya esté pre-simulado por dentro.
 * - El descanso ignora eventos posteriores al minuto indicado.
 * - El final solo nombra goleadores, mejor jugador o efecto de órdenes si
 *   esos datos se pasan; si faltan, devuelve `null` en vez de inventarlos.
 */

export type MatchStorySide = "home" | "away";
export type MatchStoryFormResult = "W" | "D" | "L";
export type MatchStoryTone = "positive" | "warning" | "danger" | "neutral";

export interface MatchStoryBlock {
  id: string;
  /** Etiqueta corta de sección, p. ej. "Plan probable". */
  label: string;
  title: string;
  body: string;
  tone: MatchStoryTone;
}

export interface MatchStoryPlayerInput {
  name: string;
  team?: MatchStorySide;
  teamName?: string;
  position?: string;
  /** Media/calidad (escala del juego, p. ej. 0-99). */
  overall?: number;
  /** Nota del partido (p. ej. 0-10). */
  rating?: number;
  goals?: number;
  assists?: number;
  /** Energía restante 0-100. */
  energy?: number;
  yellowCards?: number;
  injured?: boolean;
}

export interface MatchStoryTeamInput {
  name: string;
  formation?: string;
  system?: string;
  style?: string;
  mentality?: string;
  /** Fuerza/media del equipo si se conoce. */
  strength?: number;
  overall?: number;
  /** Últimos resultados, del más antiguo al más reciente. */
  form?: readonly MatchStoryFormResult[];
  leaguePosition?: number;
  points?: number;
  goalsFor?: number;
  goalsAgainst?: number;
  /** Plantilla/once conocido; se usa para el jugador a vigilar. */
  players?: readonly MatchStoryPlayerInput[];
}

/** Subconjunto compatible con TeamStats de matchStats.ts. */
export interface MatchStoryTeamStatsInput {
  possession?: number;
  shots?: number;
  shotsOnTarget?: number;
  corners?: number;
  fouls?: number;
  saves?: number;
  passAccuracy?: number;
  xg?: number;
}

export interface MatchStoryEventInput {
  minute: number;
  /** "goal" | "penalty_goal" | "free_kick_goal" | "own_goal" | "card" | "red_card" | "injury" | ... */
  type?: string;
  team?: MatchStorySide;
  playerName?: string;
  scorerName?: string;
  assistName?: string;
  cardType?: string;
  detail?: string;
}

export interface MatchStoryOrderEffectInput {
  label: string;
  minute?: number;
  untilMinute?: number;
  /** Lectura ya calculada por el director de partido; se respeta tal cual. */
  summary?: string;
  outcome?: "positive" | "negative" | "neutral";
  chancesFor?: number;
  chancesAgainst?: number;
  goalsFor?: number;
  goalsAgainst?: number;
}

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */

function finite(value: unknown): number | undefined {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : undefined;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/** Número con coma decimal, como se lee en español: 1.85 → "1,85". */
function fmt(value: number, decimals = 0): string {
  return value.toFixed(decimals).replace(".", ",");
}

function other(side: MatchStorySide): MatchStorySide {
  return side === "home" ? "away" : "home";
}

function teamStrength(team: MatchStoryTeamInput): number | undefined {
  return finite(team.strength) ?? finite(team.overall);
}

function formPoints(form: readonly MatchStoryFormResult[] | undefined): number | undefined {
  if (!form || form.length === 0) return undefined;
  return form.reduce((sum, r) => sum + (r === "W" ? 3 : r === "D" ? 1 : 0), 0);
}

function formLabel(form: readonly MatchStoryFormResult[] | undefined): string | null {
  if (!form || form.length === 0) return null;
  const map: Record<MatchStoryFormResult, string> = { W: "V", D: "E", L: "D" };
  return form.map((r) => map[r]).join("-");
}

function playerQuality(player: MatchStoryPlayerInput): number {
  const overall = finite(player.overall) ?? 0;
  const rating = finite(player.rating) ?? 0;
  const output = (finite(player.goals) ?? 0) * 2 + (finite(player.assists) ?? 0);
  return overall * 10 + rating * 5 + output;
}

function bestPlayerOf(
  players: readonly MatchStoryPlayerInput[] | undefined,
): MatchStoryPlayerInput | null {
  if (!players || players.length === 0) return null;
  const named = players.filter((p) => p && typeof p.name === "string" && p.name.trim());
  if (named.length === 0) return null;
  return [...named].sort((a, b) => playerQuality(b) - playerQuality(a))[0];
}

/** Hechos citables de un jugador: solo los campos que realmente se pasaron. */
function playerFacts(player: MatchStoryPlayerInput): string[] {
  const facts: string[] = [];
  if (player.position) facts.push(player.position);
  const overall = finite(player.overall);
  if (overall !== undefined) facts.push(`media ${fmt(overall)}`);
  const rating = finite(player.rating);
  if (rating !== undefined) facts.push(`nota ${fmt(rating, 1)}`);
  const goals = finite(player.goals);
  const assists = finite(player.assists);
  if (goals !== undefined && assists !== undefined) {
    facts.push(`${fmt(goals)} goles y ${fmt(assists)} asistencias`);
  } else if (goals !== undefined) {
    facts.push(`${fmt(goals)} goles`);
  } else if (assists !== undefined) {
    facts.push(`${fmt(assists)} asistencias`);
  }
  return facts;
}

const GOAL_TYPES = new Set([
  "goal",
  "gol",
  "penalty_goal",
  "penalty-goal",
  "free_kick_goal",
  "free-kick-goal",
  "own_goal",
  "own-goal",
]);

function isGoalEvent(event: MatchStoryEventInput): boolean {
  return GOAL_TYPES.has(String(event.type ?? "").toLowerCase());
}

function isRedCardEvent(event: MatchStoryEventInput): boolean {
  const type = String(event.type ?? "").toLowerCase();
  const card = String(event.cardType ?? "").toLowerCase();
  return (
    type === "red_card" ||
    type === "red-card" ||
    card === "red" ||
    card === "roja" ||
    card === "second_yellow" ||
    card === "second-yellow"
  );
}

function sortedEvents(events: readonly MatchStoryEventInput[] | undefined): MatchStoryEventInput[] {
  if (!events) return [];
  return events
    .filter((e) => e && finite(e.minute) !== undefined)
    .map((e) => ({ ...e, minute: Math.max(0, Math.round(finite(e.minute)!)) }))
    .sort((a, b) => a.minute - b.minute);
}

function eventPlayerName(event: MatchStoryEventInput): string | null {
  const name = event.scorerName || event.playerName;
  return name && name.trim() ? name.trim() : null;
}

function stat(
  stats: { home?: MatchStoryTeamStatsInput; away?: MatchStoryTeamStatsInput } | undefined,
  side: MatchStorySide,
  key: keyof MatchStoryTeamStatsInput,
): number | undefined {
  return finite(stats?.[side]?.[key]);
}

/* ------------------------------------------------------------------ */
/* Previo                                                              */
/* ------------------------------------------------------------------ */

export interface MatchPreviewStoryInput {
  home: MatchStoryTeamInput;
  away: MatchStoryTeamInput;
  /** Equipo del usuario; si se omite, la lectura es neutral. */
  userSide?: MatchStorySide;
  competitionName?: string;
  stageLabel?: string;
  venueLabel?: string;
  /** Jugador señalado a mano; si falta se busca en las plantillas pasadas. */
  watchPlayer?: MatchStoryPlayerInput | null;
  /** Duelo clave ya conocido; si falta se deriva de dibujos/estilos/fuerza. */
  keyBattle?: string | { title?: string; body: string } | null;
}

export interface MatchPreviewStory {
  headline: string;
  subheadline: string | null;
  likelyPlan: MatchStoryBlock;
  mainRisk: MatchStoryBlock;
  /** `null` si no se pasó ningún jugador: no se inventa un nombre. */
  playerToWatch: MatchStoryBlock | null;
  keyBattle: MatchStoryBlock;
  /** Bloques en orden de lectura para render genérico. */
  blocks: MatchStoryBlock[];
}

function describePlan(team: MatchStoryTeamInput, opponent: MatchStoryTeamInput): string {
  const parts: string[] = [];
  if (team.formation) parts.push(`dibujo ${team.formation}`);
  if (team.system) parts.push(`sistema ${team.system}`);
  if (team.style) parts.push(`estilo ${team.style}`);
  if (team.mentality) parts.push(`mentalidad ${team.mentality}`);
  if (parts.length > 0) {
    return `${team.name} apunta a salir con ${parts.join(", ")}: el plan probable pasa por imponer ese guion antes de que ${opponent.name} lo rompa.`;
  }
  const own = teamStrength(team);
  const rival = teamStrength(opponent);
  if (own !== undefined && rival !== undefined && own - rival >= 3) {
    return `Por fuerza de plantilla, el plan probable de ${team.name} es llevar la iniciativa, jugar en campo rival y obligar a ${opponent.name} a defender cerca de su área.`;
  }
  if (own !== undefined && rival !== undefined && rival - own >= 3) {
    return `El plan probable de ${team.name} es juntar líneas, proteger el centro y salir rápido tras robo, sin regalar espacios a ${opponent.name}.`;
  }
  return `Sin un favorito claro por plantilla, el plan probable de ${team.name} es disputar el centro del campo y acelerar solo cuando aparezca ventaja en banda o entre líneas.`;
}

export function buildMatchPreviewStory(input: MatchPreviewStoryInput): MatchPreviewStory {
  const { home, away } = input;
  const userTeam = input.userSide ? input[input.userSide] : null;
  const rivalTeam = input.userSide ? input[other(input.userSide)] : null;

  const homeStrength = teamStrength(home);
  const awayStrength = teamStrength(away);
  const strengthDiff =
    homeStrength !== undefined && awayStrength !== undefined
      ? homeStrength - awayStrength
      : undefined;
  const homeForm = formPoints(home.form);
  const awayForm = formPoints(away.form);

  let headline: string;
  if (strengthDiff !== undefined && Math.abs(strengthDiff) >= 5) {
    const favourite = strengthDiff > 0 ? home : away;
    const underdog = strengthDiff > 0 ? away : home;
    headline = `${favourite.name} parte con ventaja de plantilla, pero ${underdog.name} tiene partido para incomodarle`;
  } else if (
    homeForm !== undefined &&
    awayForm !== undefined &&
    Math.abs(homeForm - awayForm) >= 6
  ) {
    const inForm = homeForm > awayForm ? home : away;
    headline = `${inForm.name} llega en mejor racha a un duelo que se decidirá en los detalles`;
  } else {
    headline = `${home.name} – ${away.name}: duelo abierto, sin un guion escrito`;
  }

  const subParts = [input.competitionName, input.stageLabel, input.venueLabel].filter(Boolean);
  const homeFormLabel = formLabel(home.form);
  const awayFormLabel = formLabel(away.form);
  if (homeFormLabel && awayFormLabel) {
    subParts.push(`Forma: ${home.name} ${homeFormLabel} · ${away.name} ${awayFormLabel}`);
  }
  const subheadline = subParts.length > 0 ? subParts.join(" · ") : null;

  const likelyPlan: MatchStoryBlock =
    userTeam && rivalTeam
      ? {
          id: "likely-plan",
          label: "Plan probable",
          title: `El plan de ${userTeam.name}, y la respuesta esperada`,
          body: `${describePlan(userTeam, rivalTeam)} ${describePlan(rivalTeam, userTeam)}`,
          tone: "neutral",
        }
      : {
          id: "likely-plan",
          label: "Plan probable",
          title: "Dos planes frente a frente",
          body: `${describePlan(home, away)} ${describePlan(away, home)}`,
          tone: "neutral",
        };

  /* Riesgo principal: se elige el candidato con más respaldo en los datos. */
  const riskTeam = userTeam ?? home;
  const threatTeam = rivalTeam ?? away;
  const riskCandidates: Array<{ score: number; block: MatchStoryBlock }> = [];

  const threatPlayer = bestPlayerOf(threatTeam.players);
  if (threatPlayer && finite(threatPlayer.overall) !== undefined) {
    const facts = playerFacts(threatPlayer);
    riskCandidates.push({
      score: finite(threatPlayer.overall)!,
      block: {
        id: "main-risk",
        label: "Riesgo principal",
        title: `Que ${threatPlayer.name} reciba cómodo`,
        body: `${threatPlayer.name} es la referencia de ${threatTeam.name}${facts.length ? ` (${facts.join(", ")})` : ""}. Si gira entre líneas o ataca el espacio a la espalda, ${riskTeam.name} sufrirá cerca de su área.`,
        tone: "warning",
      },
    });
  }

  const threatForm = formPoints(threatTeam.form);
  const ownForm = formPoints(riskTeam.form);
  if (threatForm !== undefined && threatTeam.form && threatTeam.form.length >= 3) {
    const wins = threatTeam.form.filter((r) => r === "W").length;
    const unbeaten = threatTeam.form.every((r) => r !== "L");
    if (unbeaten || wins >= 3) {
      riskCandidates.push({
        score: 60 + threatForm,
        block: {
          id: "main-risk",
          label: "Riesgo principal",
          title: `La racha de ${threatTeam.name}`,
          body: `${threatTeam.name} llega ${unbeaten ? "sin perder" : "ganando"} en sus últimos ${threatTeam.form.length} partidos (${formLabel(threatTeam.form)}). Dejarle marcar el ritmo al principio puede convertir esa confianza en dominio.`,
          tone: "warning",
        },
      });
    }
  }
  if (ownForm !== undefined && threatForm !== undefined && threatForm - ownForm >= 6) {
    riskCandidates.push({
      score: 62 + (threatForm - ownForm),
      block: {
        id: "main-risk",
        label: "Riesgo principal",
        title: "Llegar por detrás en confianza",
        body: `La forma reciente juega en contra de ${riskTeam.name} (${formLabel(riskTeam.form)} frente a ${formLabel(threatTeam.form)}). Un gol temprano en contra pesaría el doble.`,
        tone: "warning",
      },
    });
  }

  const riskStrength = teamStrength(riskTeam);
  const threatStrength = teamStrength(threatTeam);
  if (
    riskStrength !== undefined &&
    threatStrength !== undefined &&
    threatStrength - riskStrength >= 3
  ) {
    riskCandidates.push({
      score: 58 + (threatStrength - riskStrength) * 2,
      block: {
        id: "main-risk",
        label: "Riesgo principal",
        title: "La diferencia de plantilla",
        body: `${threatTeam.name} presenta una media de ${fmt(threatStrength)} frente a ${fmt(riskStrength)} de ${riskTeam.name}. Cada pérdida en salida puede acabar en ocasión clara.`,
        tone: "warning",
      },
    });
  }

  const ownAgainst = finite(riskTeam.goalsAgainst);
  const threatFor = finite(threatTeam.goalsFor);
  if (ownAgainst !== undefined && threatFor !== undefined && ownAgainst > 0 && threatFor > 0) {
    riskCandidates.push({
      score: 55,
      block: {
        id: "main-risk",
        label: "Riesgo principal",
        title: "El intercambio de goles",
        body: `${threatTeam.name} suma ${fmt(threatFor)} goles a favor y ${riskTeam.name} ha encajado ${fmt(ownAgainst)}. Si el partido se abre, el riesgo crece en cada transición.`,
        tone: "warning",
      },
    });
  }

  const mainRisk: MatchStoryBlock = riskCandidates.sort((a, b) => b.score - a.score)[0]?.block ?? {
    id: "main-risk",
    label: "Riesgo principal",
    title: "Perder el balón donde duele",
    body: `Sin una amenaza individual clara en los datos, el mayor riesgo para ${riskTeam.name} es regalar transiciones: pérdidas en salida y la espalda de los laterales cuando el equipo se estire.`,
    tone: "warning",
  };

  /* Jugador a vigilar: explícito, o el mejor del rival, o el mejor de ambos. */
  let watch: MatchStoryPlayerInput | null = input.watchPlayer ?? null;
  let watchTeamName: string | null = watch?.teamName ?? null;
  if (!watch && rivalTeam) {
    watch = bestPlayerOf(rivalTeam.players);
    watchTeamName = watch ? rivalTeam.name : null;
  }
  if (!watch) {
    const homeBest = bestPlayerOf(home.players);
    const awayBest = bestPlayerOf(away.players);
    if (homeBest && awayBest) {
      const pickHome = playerQuality(homeBest) >= playerQuality(awayBest);
      watch = pickHome ? homeBest : awayBest;
      watchTeamName = pickHome ? home.name : away.name;
    } else {
      watch = homeBest ?? awayBest;
      watchTeamName = homeBest ? home.name : awayBest ? away.name : null;
    }
  }
  const playerToWatch: MatchStoryBlock | null = watch
    ? {
        id: "player-to-watch",
        label: "Jugador a vigilar",
        title: watch.name,
        body: `${watchTeamName ? `${watchTeamName}. ` : ""}${playerFacts(watch).length ? `${playerFacts(watch).join(" · ")}. ` : ""}Es el nombre que más puede cambiar el partido con una sola acción; conviene que reciba siempre de espaldas o lejos del área.`,
        tone: "neutral",
      }
    : null;

  /* Clave del duelo. */
  let keyBattle: MatchStoryBlock;
  if (typeof input.keyBattle === "string" && input.keyBattle.trim()) {
    keyBattle = {
      id: "key-battle",
      label: "Clave del duelo",
      title: "Donde se puede decidir",
      body: input.keyBattle.trim(),
      tone: "neutral",
    };
  } else if (input.keyBattle && typeof input.keyBattle === "object" && input.keyBattle.body) {
    keyBattle = {
      id: "key-battle",
      label: "Clave del duelo",
      title: input.keyBattle.title || "Donde se puede decidir",
      body: input.keyBattle.body,
      tone: "neutral",
    };
  } else if (home.formation && away.formation) {
    keyBattle = {
      id: "key-battle",
      label: "Clave del duelo",
      title: `${home.formation} contra ${away.formation}`,
      body: `El choque de dibujos marcará dónde aparecen los hombres libres: quien gane la superioridad en el centro y proteja la espalda de sus laterales tendrá las ocasiones más limpias.`,
      tone: "neutral",
    };
  } else if (home.style && away.style && home.style !== away.style) {
    keyBattle = {
      id: "key-battle",
      label: "Clave del duelo",
      title: `${home.style} contra ${away.style}`,
      body: `Dos maneras opuestas de entender el partido: el que imponga su ritmo sin desordenarse cuando pierda el balón inclinará el duelo.`,
      tone: "neutral",
    };
  } else if (strengthDiff !== undefined && Math.abs(strengthDiff) >= 3) {
    const favourite = strengthDiff > 0 ? home : away;
    const underdog = strengthDiff > 0 ? away : home;
    keyBattle = {
      id: "key-battle",
      label: "Clave del duelo",
      title: "Convertir la ventaja en ocasiones",
      body: `${favourite.name} tiene más plantilla (${fmt(teamStrength(favourite)!)} frente a ${fmt(teamStrength(underdog)!)}), pero eso solo cuenta si lo traduce en llegadas. Para ${underdog.name}, la clave es que el marcador siga vivo pasada la hora de partido.`,
      tone: "neutral",
    };
  } else {
    keyBattle = {
      id: "key-battle",
      label: "Clave del duelo",
      title: "El centro del campo",
      body: `Con fuerzas parejas, quien gane las segundas jugadas y salga limpio de la primera presión jugará más cerca del área rival. Ahí, más que en las áreas, empezará a decidirse el partido.`,
      tone: "neutral",
    };
  }

  const blocks = [likelyPlan, mainRisk, ...(playerToWatch ? [playerToWatch] : []), keyBattle];
  return { headline, subheadline, likelyPlan, mainRisk, playerToWatch, keyBattle, blocks };
}

/* ------------------------------------------------------------------ */
/* Descanso                                                            */
/* ------------------------------------------------------------------ */

export type MatchHalftimeAction = "substitution" | "tactics" | "order" | "protect" | "keep-plan";

export interface MatchHalftimeStoryInput {
  homeName: string;
  awayName: string;
  homeScore: number;
  awayScore: number;
  /** Minuto del descanso; por defecto 45. Los eventos posteriores se ignoran. */
  minute?: number;
  /** Equipo del usuario; por defecto "home". */
  userSide?: MatchStorySide;
  isExtraTime?: boolean;
  stats?: { home?: MatchStoryTeamStatsInput; away?: MatchStoryTeamStatsInput };
  /** Momentum 0-100 a favor del local, como en HalftimeOverlay. */
  momentum?: number;
  events?: readonly MatchStoryEventInput[];
  /** Jugadores en campo; sin `team` se entienden del equipo del usuario. */
  players?: readonly MatchStoryPlayerInput[];
  /** Energía media 0-100, global o por equipo. */
  energy?: number | { home?: number; away?: number };
}

export interface MatchHalftimeStory {
  headline: string;
  scoreline: string;
  perspective: MatchStorySide;
  worked: MatchStoryBlock;
  hurts: MatchStoryBlock;
  energy: MatchStoryBlock & {
    level: "alta" | "media" | "baja" | "desconocida";
    average: number | null;
    tiredPlayers: string[];
  };
  recommendation: MatchStoryBlock & {
    action: MatchHalftimeAction;
    /** Texto listo para un botón: "Ir a cambios", "Ajustar táctica"... */
    actionLabel: string;
  };
  blocks: MatchStoryBlock[];
}

export function buildMatchHalftimeStory(input: MatchHalftimeStoryInput): MatchHalftimeStory {
  const minute = Math.max(1, Math.round(finite(input.minute) ?? 45));
  const side: MatchStorySide = input.userSide ?? "home";
  const rivalSide = other(side);
  const ownName = side === "home" ? input.homeName : input.awayName;
  const rivalName = side === "home" ? input.awayName : input.homeName;
  const ownGoals = side === "home" ? input.homeScore : input.awayScore;
  const rivalGoals = side === "home" ? input.awayScore : input.homeScore;
  const diff = ownGoals - rivalGoals;
  const scoreline = `${input.homeName} ${input.homeScore}–${input.awayScore} ${input.awayName}`;

  const headline =
    diff > 0
      ? `${ownName} llega por delante al descanso`
      : diff < 0
        ? `${ownName} llega por detrás: toca corregir`
        : `Todo por decidir tras el descanso`;

  /* Solo hechos ya ocurridos: nada de spoilers del segundo tiempo. */
  const pastEvents = sortedEvents(input.events).filter((e) => e.minute <= minute);
  const ownGoalEvents = pastEvents.filter((e) => isGoalEvent(e) && e.team === side);
  const rivalGoalEvents = pastEvents.filter((e) => isGoalEvent(e) && e.team === rivalSide);
  const ownReds = pastEvents.filter((e) => isRedCardEvent(e) && e.team === side);
  const rivalReds = pastEvents.filter((e) => isRedCardEvent(e) && e.team === rivalSide);

  const ownXg = stat(input.stats, side, "xg");
  const rivalXg = stat(input.stats, rivalSide, "xg");
  const ownShotsOn = stat(input.stats, side, "shotsOnTarget");
  const rivalShotsOn = stat(input.stats, rivalSide, "shotsOnTarget");
  const ownPossession = stat(input.stats, side, "possession");
  const ownSaves = stat(input.stats, side, "saves");
  const momentum = finite(input.momentum);
  const ownMomentum =
    momentum === undefined ? undefined : side === "home" ? momentum : 100 - momentum;

  /* Qué funcionó. */
  const workedCandidates: Array<{ score: number; block: MatchStoryBlock }> = [];
  if (diff > 0) {
    const scorer = ownGoalEvents.map(eventPlayerName).filter(Boolean).pop();
    workedCandidates.push({
      score: 90 + diff * 5,
      block: {
        id: "worked",
        label: "Qué funcionó",
        title: "El marcador ya está de tu lado",
        body: `${ownName} gana ${ownGoals}–${rivalGoals}${scorer ? `, con ${scorer} como último goleador` : ""}. El plan ha producido ventaja; ahora el trabajo es protegerla sin encerrarse demasiado pronto.`,
        tone: "positive",
      },
    });
  }
  if (ownXg !== undefined && rivalXg !== undefined && ownXg - rivalXg >= 0.4) {
    workedCandidates.push({
      score: 70 + (ownXg - rivalXg) * 10,
      block: {
        id: "worked",
        label: "Qué funcionó",
        title: "Las ocasiones claras son tuyas",
        body: `xG de ${fmt(ownXg, 2)} frente a ${fmt(rivalXg, 2)}: ${ownName} está llegando mejor que ${rivalName}. Si se mantiene ese ritmo de llegadas, el gol debería caer de este lado.`,
        tone: "positive",
      },
    });
  }
  if (ownShotsOn !== undefined && rivalShotsOn !== undefined && ownShotsOn - rivalShotsOn >= 2) {
    workedCandidates.push({
      score: 65 + (ownShotsOn - rivalShotsOn) * 3,
      block: {
        id: "worked",
        label: "Qué funcionó",
        title: "Más peligro entre los tres palos",
        body: `${fmt(ownShotsOn)} tiros a puerta frente a ${fmt(rivalShotsOn)}: el ataque de ${ownName} está encontrando portería y obligando a trabajar al guardameta rival.`,
        tone: "positive",
      },
    });
  }
  if (ownPossession !== undefined && ownPossession >= 58) {
    workedCandidates.push({
      score: 55 + ownPossession / 10,
      block: {
        id: "worked",
        label: "Qué funcionó",
        title: "Control con balón",
        body: `Un ${fmt(ownPossession)}% de posesión dice que ${ownName} manda en el ritmo. El siguiente paso es convertir ese dominio en ocasiones, no solo en pases.`,
        tone: "positive",
      },
    });
  }
  if (rivalGoals === 0 && rivalXg !== undefined && rivalXg <= 0.4) {
    workedCandidates.push({
      score: 60,
      block: {
        id: "worked",
        label: "Qué funcionó",
        title: "Portería protegida",
        body: `${rivalName} apenas ha generado peligro (xG ${fmt(rivalXg, 2)}) y sigue a cero. La estructura defensiva está funcionando.`,
        tone: "positive",
      },
    });
  }
  if (rivalReds.length > 0) {
    const who = eventPlayerName(rivalReds[0]);
    workedCandidates.push({
      score: 85,
      block: {
        id: "worked",
        label: "Qué funcionó",
        title: "Superioridad numérica",
        body: `${rivalName} juega con uno menos${who ? ` tras la expulsión de ${who} en el ${rivalReds[0].minute}'` : ""}. Mover el balón de lado a lado debería abrir el hueco.`,
        tone: "positive",
      },
    });
  }
  if (ownMomentum !== undefined && ownMomentum >= 62) {
    workedCandidates.push({
      score: 50 + ownMomentum / 10,
      block: {
        id: "worked",
        label: "Qué funcionó",
        title: "El momento es tuyo",
        body: `El control del partido llega al descanso en ${fmt(clamp(ownMomentum, 0, 100))}% para ${ownName}. Conviene salir del vestuario con la misma agresividad.`,
        tone: "positive",
      },
    });
  }
  const worked: MatchStoryBlock = workedCandidates.sort((a, b) => b.score - a.score)[0]?.block ?? {
    id: "worked",
    label: "Qué funcionó",
    title: "Todavía sin una ventaja clara",
    body:
      ownXg === undefined && ownShotsOn === undefined && ownPossession === undefined
        ? `El marcador (${ownGoals}–${rivalGoals}) no muestra un dominador y no hay estadísticas del primer tiempo para señalar una fortaleza concreta.`
        : `Ningún dato del primer tiempo separa a ${ownName} de ${rivalName}: ni marcador, ni ocasiones, ni posesión marcan una ventaja aprovechable.`,
    tone: "neutral",
  };

  /* Energía (antes que "qué duele", porque alimenta esa lectura). */
  const ownPlayers = (input.players ?? []).filter(
    (p) => p && p.name && (p.team === undefined || p.team === side),
  );
  const energies = ownPlayers
    .map((p) => ({ name: p.name, energy: finite(p.energy) }))
    .filter((p): p is { name: string; energy: number } => p.energy !== undefined)
    .sort((a, b) => a.energy - b.energy);
  const energyFromInput =
    typeof input.energy === "number" ? finite(input.energy) : finite(input.energy?.[side]);
  const average =
    energies.length > 0
      ? Math.round(energies.reduce((sum, p) => sum + p.energy, 0) / energies.length)
      : energyFromInput !== undefined
        ? Math.round(clamp(energyFromInput, 0, 100))
        : null;
  const tiredPlayers = energies
    .filter((p) => p.energy <= 65)
    .slice(0, 3)
    .map((p) => p.name);
  const level: MatchHalftimeStory["energy"]["level"] =
    average === null ? "desconocida" : average >= 78 ? "alta" : average >= 65 ? "media" : "baja";
  const energy: MatchHalftimeStory["energy"] = {
    id: "energy",
    label: "Energía",
    title:
      level === "desconocida"
        ? "Sin dato de energía"
        : level === "alta"
          ? `Piernas frescas (${average}%)`
          : level === "media"
            ? `Desgaste normal (${average}%)`
            : `Equipo cargado (${average}%)`,
    body:
      level === "desconocida"
        ? "No se ha pasado la energía del equipo, así que no se puede juzgar el desgaste. Revisa las piernas antes de decidir los cambios."
        : tiredPlayers.length > 0
          ? `Media del equipo en ${average}%. Los más cargados: ${tiredPlayers.join(", ")}. Su rendimiento caerá si el ritmo sube.`
          : `Media del equipo en ${average}%, sin ningún jugador por debajo del 65%. Hay margen para subir el ritmo.`,
    tone: level === "baja" ? "warning" : level === "alta" ? "positive" : "neutral",
    level,
    average,
    tiredPlayers,
  };

  const yellowRisk = ownPlayers
    .filter((p) => (finite(p.yellowCards) ?? 0) >= 1)
    .map((p) => p.name)
    .slice(0, 3);

  /* Qué duele. */
  const hurtsCandidates: Array<{ score: number; block: MatchStoryBlock }> = [];
  if (ownReds.length > 0) {
    const who = eventPlayerName(ownReds[0]);
    hurtsCandidates.push({
      score: 100,
      block: {
        id: "hurts",
        label: "Qué duele",
        title: "Jugar con uno menos",
        body: `${ownName} está en inferioridad${who ? ` desde la expulsión de ${who} en el ${ownReds[0].minute}'` : ""}. Cada metro que se regale en el centro se pagará en el área.`,
        tone: "danger",
      },
    });
  }
  if (diff < 0) {
    const lateConceded = rivalGoalEvents.some((e) => e.minute >= minute - 5);
    hurtsCandidates.push({
      score: 88 + Math.abs(diff) * 5,
      block: {
        id: "hurts",
        label: "Qué duele",
        title: "El marcador obliga a arriesgar",
        body: `${ownName} pierde ${ownGoals}–${rivalGoals}${lateConceded ? ", con un gol encajado justo antes del descanso" : ""}. Queda una parte para remontar, pero el primer gol de la segunda mitad vale doble.`,
        tone: "danger",
      },
    });
  }
  if (ownXg !== undefined && rivalXg !== undefined && rivalXg - ownXg >= 0.4) {
    hurtsCandidates.push({
      score: 72 + (rivalXg - ownXg) * 10,
      block: {
        id: "hurts",
        label: "Qué duele",
        title: "El peligro claro es del rival",
        body: `xG de ${fmt(rivalXg, 2)} para ${rivalName} frente a ${fmt(ownXg, 2)}: se está concediendo más de lo que se genera${ownSaves !== undefined && ownSaves >= 3 ? `, y el portero ya suma ${fmt(ownSaves)} paradas` : ""}.`,
        tone: "warning",
      },
    });
  }
  if (ownPossession !== undefined && ownPossession <= 40) {
    hurtsCandidates.push({
      score: 62,
      block: {
        id: "hurts",
        label: "Qué duele",
        title: "Sin balón no hay descanso",
        body: `Solo un ${fmt(ownPossession)}% de posesión: ${ownName} corre detrás del balón y eso se nota en las piernas y en la distancia al área rival.`,
        tone: "warning",
      },
    });
  }
  if (yellowRisk.length > 0) {
    hurtsCandidates.push({
      score: 58,
      block: {
        id: "hurts",
        label: "Qué duele",
        title: "Amonestados en riesgo",
        body: `${yellowRisk.join(", ")} ${yellowRisk.length === 1 ? "juega" : "juegan"} con amarilla. Una entrada a destiempo puede dejar al equipo con diez.`,
        tone: "warning",
      },
    });
  }
  if (level === "baja" || tiredPlayers.length >= 2) {
    hurtsCandidates.push({
      score: 60,
      block: {
        id: "hurts",
        label: "Qué duele",
        title: "El desgaste ya se nota",
        body: `Energía media del ${average}%${tiredPlayers.length ? `, con ${tiredPlayers.join(", ")} por debajo del 65%` : ""}. Sin piernas frescas, la presión y las coberturas llegarán tarde.`,
        tone: "warning",
      },
    });
  }
  const hurts: MatchStoryBlock = hurtsCandidates.sort((a, b) => b.score - a.score)[0]?.block ?? {
    id: "hurts",
    label: "Qué duele",
    title: "Sin un daño claro… todavía",
    body: `Ningún dato del primer tiempo señala un problema grave para ${ownName}. El riesgo es dormirse: ${rivalName} ajustará en el vestuario y los primeros minutos de la segunda parte dirán si el plan sigue vivo.`,
    tone: "neutral",
  };

  /* Recomendación accionable: una sola, con destino de UI. */
  let recommendation: MatchHalftimeStory["recommendation"];
  const makeRec = (
    action: MatchHalftimeAction,
    actionLabel: string,
    title: string,
    body: string,
    tone: MatchStoryTone = "neutral",
  ): MatchHalftimeStory["recommendation"] => ({
    id: "recommendation",
    label: "Recomendación",
    title,
    body,
    tone,
    action,
    actionLabel,
  });

  if (ownReds.length > 0) {
    recommendation = makeRec(
      "tactics",
      "Ajustar táctica",
      "Reordenar y proteger el centro",
      diff >= 0
        ? `Con uno menos y el marcador ${diff > 0 ? "a favor" : "empatado"}, junta líneas, deja un solo punta para la contra y quema minutos en cada saque.`
        : `Con uno menos y por detrás, protege primero el centro: encajar otro gol cerraría el partido. La remontada tendrá que venir de una contra o del balón parado.`,
      "warning",
    );
  } else if (diff <= -2) {
    recommendation = makeRec(
      "substitution",
      "Ir a cambios",
      "Cambios ofensivos ya, sin esperar al 60'",
      `Perdiendo por ${Math.abs(diff)}, guardar los cambios es perder tiempo: mete piernas y un atacante más ahora${tiredPlayers.length ? `, empezando por relevar a ${tiredPlayers[0]}` : ""}, y busca el primer gol antes del 60'.`,
      "danger",
    );
  } else if (diff === -1 && ownXg !== undefined && rivalXg !== undefined && ownXg <= rivalXg) {
    recommendation = makeRec(
      "order",
      "Dar una orden",
      "Subir el ritmo por bandas",
      `Se pierde y además se genera menos (xG ${fmt(ownXg, 2)} frente a ${fmt(rivalXg, 2)}). Ordena atacar por bandas y meter más gente al área durante 12-15 minutos; ojo a la contra a la espalda.`,
      "warning",
    );
  } else if (diff === -1) {
    recommendation = makeRec(
      "order",
      "Dar una orden",
      "Insistir: el gol está cerca",
      `El marcador va en contra, pero las llegadas acompañan. Mantén la estructura, sube un punto la agresividad y busca el empate antes de tocar el once.`,
    );
  } else if (diff > 0 && rivalXg !== undefined && ownXg !== undefined && rivalXg > ownXg) {
    recommendation = makeRec(
      "protect",
      "Dar una orden",
      "Cerrar el partido sin encerrarse",
      `Se gana, pero ${rivalName} genera más peligro (xG ${fmt(rivalXg, 2)} frente a ${fmt(ownXg, 2)}). Baja el bloque unos metros, protege el centro y deja una salida clara para la contra.`,
      "warning",
    );
  } else if (tiredPlayers.length >= 2 || level === "baja") {
    recommendation = makeRec(
      "substitution",
      "Ir a cambios",
      "Piernas frescas antes de que duela",
      `El desgaste manda: prepara el relevo de ${tiredPlayers.slice(0, 2).join(" y ") || "los más cargados"} entre el 55' y el 65', antes de que el cansancio se convierta en ocasión rival.`,
      "warning",
    );
  } else if (yellowRisk.length >= 2) {
    recommendation = makeRec(
      "substitution",
      "Ir a cambios",
      "Proteger a los amonestados",
      `${yellowRisk.join(" y ")} juegan con amarilla. Valora relevar al más expuesto en duelos antes de que una falta táctica deje al equipo con diez.`,
      "warning",
    );
  } else if (diff === 0 && ownXg !== undefined && rivalXg !== undefined && ownXg - rivalXg >= 0.4) {
    recommendation = makeRec(
      "keep-plan",
      "Seguir con el plan",
      "Mantener el plan y acelerar",
      `Empate, pero las ocasiones claras son de ${ownName} (xG ${fmt(ownXg, 2)} frente a ${fmt(rivalXg, 2)}). No toques la estructura: sube el ritmo diez minutos y el gol debería llegar.`,
      "positive",
    );
  } else if (diff === 0 && ownPossession !== undefined && ownPossession <= 40) {
    recommendation = makeRec(
      "tactics",
      "Ajustar táctica",
      "Salir mejor para respirar",
      `Con un ${fmt(ownPossession)}% de posesión el equipo defiende demasiado lejos del área rival. Baja un mediocentro a la salida o busca directo al punta para ganar metros.`,
      "warning",
    );
  } else if (diff > 0) {
    recommendation = makeRec(
      "keep-plan",
      "Seguir con el plan",
      "No tocar lo que funciona",
      `${ownName} gana y ningún dato pide un cambio urgente. Mantén la estructura, vigila la energía y guarda los cambios para cuando ${rivalName} mueva ficha.`,
      "positive",
    );
  } else {
    recommendation = makeRec(
      "keep-plan",
      "Seguir con el plan",
      "Paciencia con vigilancia",
      `Empate sin un dominador claro. Sal con el mismo plan, pero decide en el 60': si el partido sigue plano, un cambio de ritmo o de piezas tendrá más efecto que esperar al 80'.`,
    );
  }

  const blocks = [worked, hurts, energy, recommendation];
  return {
    headline,
    scoreline,
    perspective: side,
    worked,
    hurts,
    energy,
    recommendation,
    blocks,
  };
}

/* ------------------------------------------------------------------ */
/* Final                                                               */
/* ------------------------------------------------------------------ */

export interface MatchFinalStoryInput {
  homeName: string;
  awayName: string;
  homeScore: number;
  awayScore: number;
  userSide?: MatchStorySide;
  competitionName?: string;
  extraTime?: boolean;
  penalties?: { home: number; away: number } | null;
  events?: readonly MatchStoryEventInput[];
  stats?: { home?: MatchStoryTeamStatsInput; away?: MatchStoryTeamStatsInput };
  /** Mejor jugador ya elegido; o `ratings` para derivarlo de la nota. */
  bestPlayer?: MatchStoryPlayerInput | null;
  ratings?: readonly MatchStoryPlayerInput[];
  /** Efecto de órdenes ya registrado por el director de partido. */
  orders?: readonly MatchStoryOrderEffectInput[];
}

export interface MatchFinalStory {
  headline: string;
  subheadline: string;
  /** Ganador del partido (incluye tanda si la hubo). */
  winner: MatchStorySide | "draw";
  /** Desde el equipo del usuario; `null` si no se pasó `userSide`. */
  userOutcome: "victoria" | "empate" | "derrota" | null;
  /** Exactamente tres claves. */
  keys: [MatchStoryBlock, MatchStoryBlock, MatchStoryBlock];
  /** `null` si no hay eventos que permitan señalarlo sin inventar. */
  decisiveMoment: MatchStoryBlock | null;
  /** `null` si no se pasó mejor jugador ni notas. */
  bestPlayer: MatchStoryBlock | null;
  /** `null` si no se pasaron órdenes. */
  ordersEffect: MatchStoryBlock | null;
  blocks: MatchStoryBlock[];
}

interface GoalStep {
  event: MatchStoryEventInput;
  home: number;
  away: number;
}

export function buildMatchFinalStory(input: MatchFinalStoryInput): MatchFinalStory {
  const { homeName, awayName, homeScore, awayScore } = input;
  const nameOf = (side: MatchStorySide) => (side === "home" ? homeName : awayName);
  const scoreOf = (side: MatchStorySide) => (side === "home" ? homeScore : awayScore);

  const penalties = input.penalties ?? null;
  const shootoutWinner: MatchStorySide | null =
    penalties && penalties.home !== penalties.away
      ? penalties.home > penalties.away
        ? "home"
        : "away"
      : null;
  const winner: MatchStorySide | "draw" =
    homeScore > awayScore ? "home" : awayScore > homeScore ? "away" : (shootoutWinner ?? "draw");
  const userOutcome: MatchFinalStory["userOutcome"] = !input.userSide
    ? null
    : winner === "draw"
      ? "empate"
      : winner === input.userSide
        ? "victoria"
        : "derrota";

  /* Secuencia real de goles: remontada, gol tardío y momento decisivo. */
  const goalEvents = sortedEvents(input.events).filter(
    (e) => isGoalEvent(e) && (e.team === "home" || e.team === "away"),
  );
  const steps: GoalStep[] = [];
  {
    let home = 0;
    let away = 0;
    for (const event of goalEvents) {
      if (event.team === "home") home += 1;
      else away += 1;
      steps.push({ event, home, away });
    }
  }
  const winnerTrailed =
    winner !== "draw" && steps.some((s) => (winner === "home" ? s.away > s.home : s.home > s.away));

  let decisiveStep: GoalStep | null = null;
  if (winner !== "draw" && !shootoutWinner) {
    for (const step of steps) {
      const winnerAhead = winner === "home" ? step.home > step.away : step.away > step.home;
      const tied = step.home === step.away;
      if (winnerAhead && step.event.team === winner && !decisiveStep) decisiveStep = step;
      if (tied) decisiveStep = null;
    }
  } else if (winner === "draw" && steps.length > 0) {
    const last = steps[steps.length - 1];
    if (last.home === last.away) decisiveStep = last;
  }
  const decisiveMinute = decisiveStep?.event.minute;
  const lateDecisive = decisiveMinute !== undefined && decisiveMinute >= 85;
  const decisiveScorer = decisiveStep ? eventPlayerName(decisiveStep.event) : null;

  const redEvents = sortedEvents(input.events).filter(isRedCardEvent);

  let decisiveMoment: MatchStoryBlock | null = null;
  if (shootoutWinner && penalties) {
    decisiveMoment = {
      id: "decisive-moment",
      label: "Momento decisivo",
      title: "La tanda de penaltis",
      body: `Tras el ${homeScore}–${awayScore}, ${nameOf(shootoutWinner)} se impuso ${penalties.home}–${penalties.away} desde los once metros. Todo el partido cupo en esos lanzamientos.`,
      tone: "neutral",
    };
  } else if (decisiveStep) {
    const side = decisiveStep.event.team as MatchStorySide;
    const ownGoal = String(decisiveStep.event.type).toLowerCase().includes("own");
    decisiveMoment = {
      id: "decisive-moment",
      label: "Momento decisivo",
      title: lateDecisive
        ? `El gol del ${decisiveStep.event.minute}'`
        : winner === "draw"
          ? `El empate del ${decisiveStep.event.minute}'`
          : `El gol que inclinó el partido (${decisiveStep.event.minute}')`,
      body: `${decisiveScorer ? `${decisiveScorer} marcó` : `Gol de ${nameOf(side)}`} en el ${decisiveStep.event.minute}'${ownGoal ? " en propia puerta" : ""} para el ${decisiveStep.home}–${decisiveStep.away}${decisiveStep.event.assistName ? `, a pase de ${decisiveStep.event.assistName}` : ""}. ${lateDecisive ? "Con tan poco margen para responder, ese tanto lo cambió todo." : winner === "draw" ? "Ese tanto rescató un punto y cerró el marcador." : "A partir de ahí, el marcador ya no se movió en contra."}`,
      tone: "neutral",
    };
  } else if (redEvents.length > 0 && homeScore + awayScore === 0) {
    const red = redEvents[0];
    const who = eventPlayerName(red);
    decisiveMoment = {
      id: "decisive-moment",
      label: "Momento decisivo",
      title: `La expulsión del ${red.minute}'`,
      body: `Sin goles, el partido giró con la roja${who ? ` a ${who}` : ""}${red.team ? ` (${nameOf(red.team)})` : ""} en el ${red.minute}'. El resto fue gestionar la inferioridad.`,
      tone: "neutral",
    };
  }

  /* Titular. */
  const margin = Math.abs(homeScore - awayScore);
  let headline: string;
  if (shootoutWinner) {
    headline = `${nameOf(shootoutWinner)} sobrevive a la tanda y se lleva el partido`;
  } else if (winner !== "draw" && winnerTrailed && lateDecisive) {
    headline = `Remontada agónica de ${nameOf(winner)}${decisiveScorer ? ` con ${decisiveScorer} en el ${decisiveMinute}'` : ""}`;
  } else if (winner !== "draw" && winnerTrailed) {
    headline = `${nameOf(winner)} remonta y se queda con el partido`;
  } else if (winner !== "draw" && lateDecisive) {
    headline = `${nameOf(winner)} lo gana en el ${decisiveMinute}'${decisiveScorer ? ` gracias a ${decisiveScorer}` : ""}`;
  } else if (winner !== "draw" && margin >= 3) {
    headline = `${nameOf(winner)} pasa por encima de ${nameOf(other(winner))}`;
  } else if (winner !== "draw") {
    headline = `${nameOf(winner)} se lleva un partido ajustado ante ${nameOf(other(winner))}`;
  } else if (homeScore === 0 && awayScore === 0) {
    headline = `Sin goles entre ${homeName} y ${awayName}`;
  } else if (lateDecisive) {
    headline = `${nameOf(decisiveStep!.event.team as MatchStorySide)} rescata el empate en el ${decisiveMinute}'`;
  } else {
    headline = `${homeName} y ${awayName} se reparten los puntos`;
  }

  const subheadline = [
    `${homeName} ${homeScore}–${awayScore} ${awayName}`,
    input.extraTime ? "tras la prórroga" : null,
    penalties ? `penaltis ${penalties.home}–${penalties.away}` : null,
    input.competitionName ?? null,
  ]
    .filter(Boolean)
    .join(" · ");

  /* Mejor jugador: solo si se pasa él o las notas. */
  let best: MatchStoryPlayerInput | null = input.bestPlayer ?? null;
  if (!best && input.ratings && input.ratings.length > 0) {
    const rated = input.ratings.filter((p) => p && p.name && finite(p.rating) !== undefined);
    if (rated.length > 0) {
      best = [...rated].sort((a, b) => finite(b.rating)! - finite(a.rating)!)[0];
    }
  }
  const bestPlayer: MatchStoryBlock | null = best
    ? {
        id: "best-player",
        label: "Mejor jugador",
        title: best.name,
        body: `${best.teamName ?? (best.team ? nameOf(best.team) : "")}${best.teamName || best.team ? ". " : ""}${playerFacts(best).length ? `${playerFacts(best).join(" · ")}. ` : ""}Fue el nombre propio del partido.`,
        tone: "positive",
      }
    : null;

  /* Efecto de órdenes: solo si se registraron. */
  let ordersEffect: MatchStoryBlock | null = null;
  if (input.orders && input.orders.length > 0) {
    const lines = input.orders.map((order) => {
      const when =
        order.minute !== undefined
          ? ` (${order.minute}'${order.untilMinute !== undefined ? `–${order.untilMinute}'` : ""})`
          : "";
      if (order.summary) return `«${order.label}»${when}: ${order.summary}`;
      const counts: string[] = [];
      if (order.chancesFor !== undefined || order.chancesAgainst !== undefined) {
        counts.push(
          `${fmt(order.chancesFor ?? 0)} ocasiones a favor y ${fmt(order.chancesAgainst ?? 0)} en contra durante la ventana`,
        );
      }
      if (order.goalsFor !== undefined || order.goalsAgainst !== undefined) {
        counts.push(
          `${fmt(order.goalsFor ?? 0)} goles a favor y ${fmt(order.goalsAgainst ?? 0)} en contra`,
        );
      }
      if (counts.length > 0) return `«${order.label}»${when}: ${counts.join("; ")}.`;
      return `«${order.label}»${when}: aplicada, sin registro de su efecto en los datos pasados.`;
    });
    const positives = input.orders.filter((o) => o.outcome === "positive").length;
    const negatives = input.orders.filter((o) => o.outcome === "negative").length;
    const verdict =
      positives > negatives
        ? "En conjunto, las órdenes sumaron."
        : negatives > positives
          ? "En conjunto, las órdenes salieron caras."
          : "En conjunto, efecto neutro o sin veredicto registrado.";
    ordersEffect = {
      id: "orders-effect",
      label: "Efecto de las órdenes",
      title:
        input.orders.length === 1
          ? `La orden «${input.orders[0].label}»`
          : `${input.orders.length} órdenes desde el banquillo`,
      body: `${lines.join(" ")} ${verdict}`,
      tone: positives > negatives ? "positive" : negatives > positives ? "warning" : "neutral",
    };
  }

  /* Tres claves: candidatos con respaldo, relleno solo con hechos del marcador. */
  const keyCandidates: Array<{ score: number; block: MatchStoryBlock }> = [];
  const pushKey = (score: number, block: MatchStoryBlock) => keyCandidates.push({ score, block });

  if (winnerTrailed) {
    pushKey(95, {
      id: "key-comeback",
      label: "Clave",
      title: "La remontada",
      body: `${nameOf(winner as MatchStorySide)} llegó a ir por detrás y terminó ganando ${homeScore}–${awayScore}. La reacción, más que el plan inicial, explica el resultado.`,
      tone: "positive",
    });
  }
  if (lateDecisive && decisiveStep) {
    pushKey(92, {
      id: "key-late-goal",
      label: "Clave",
      title: "El gol tardío",
      body: `El tanto del ${decisiveMinute}'${decisiveScorer ? ` de ${decisiveScorer}` : ""} llegó cuando ya casi no quedaba respuesta posible. El tramo final decidió lo que 80 minutos no pudieron.`,
      tone: "neutral",
    });
  }
  if (shootoutWinner && penalties) {
    pushKey(94, {
      id: "key-shootout",
      label: "Clave",
      title: "La tanda",
      body: `Nadie rompió el ${homeScore}–${awayScore} y la tanda (${penalties.home}–${penalties.away}) separó a ${nameOf(shootoutWinner)} de ${nameOf(other(shootoutWinner))}.`,
      tone: "neutral",
    });
  }

  const homeXg = stat(input.stats, "home", "xg");
  const awayXg = stat(input.stats, "away", "xg");
  if (homeXg !== undefined && awayXg !== undefined) {
    const xgLeader: MatchStorySide | null =
      Math.abs(homeXg - awayXg) >= 0.5 ? (homeXg > awayXg ? "home" : "away") : null;
    if (xgLeader && winner !== "draw" && xgLeader !== winner) {
      pushKey(88, {
        id: "key-efficiency",
        label: "Clave",
        title: "Eficacia contra ocasiones",
        body: `${nameOf(xgLeader)} generó más peligro (xG ${fmt(Math.max(homeXg, awayXg), 2)} frente a ${fmt(Math.min(homeXg, awayXg), 2)}), pero ${nameOf(winner)} convirtió lo suyo. El partido se ganó en las áreas.`,
        tone: "neutral",
      });
    } else if (xgLeader) {
      pushKey(80, {
        id: "key-chances",
        label: "Clave",
        title: "Las ocasiones claras",
        body: `${nameOf(xgLeader)} acumuló un xG de ${fmt(Math.max(homeXg, awayXg), 2)} frente a ${fmt(Math.min(homeXg, awayXg), 2)}. El peligro de verdad tuvo un dueño.`,
        tone: "neutral",
      });
    }
  }

  const homePossession = stat(input.stats, "home", "possession");
  if (homePossession !== undefined && Math.abs(homePossession - 50) >= 12) {
    const possLeader: MatchStorySide = homePossession > 50 ? "home" : "away";
    const possValue = possLeader === "home" ? homePossession : 100 - homePossession;
    pushKey(70, {
      id: "key-possession",
      label: "Clave",
      title: "El dominio con balón",
      body: `${nameOf(possLeader)} tuvo el ${fmt(possValue)}% de la posesión y marcó el ritmo durante largos tramos.`,
      tone: "neutral",
    });
  }

  if (winner !== "draw" && scoreOf(other(winner)) === 0 && homeScore + awayScore > 0) {
    pushKey(78, {
      id: "key-clean-sheet",
      label: "Clave",
      title: "Portería a cero",
      body: `${nameOf(winner)} ganó sin encajar: ${nameOf(other(winner))} se quedó a cero y nunca encontró la manera de meterse en el partido.`,
      tone: "positive",
    });
  }

  if (redEvents.length > 0) {
    const red = redEvents[0];
    const who = eventPlayerName(red);
    pushKey(84, {
      id: "key-red-card",
      label: "Clave",
      title: "La expulsión",
      body: `La roja${who ? ` a ${who}` : ""}${red.team ? ` (${nameOf(red.team)})` : ""} en el ${red.minute}' cambió los espacios y obligó a rehacer planes sobre la marcha.`,
      tone: "warning",
    });
  }

  const scorers = goalEvents.map(eventPlayerName).filter(Boolean) as string[];
  const uniqueScorers = [...new Set(scorers)];
  if (uniqueScorers.length >= 3) {
    pushKey(66, {
      id: "key-shared-goals",
      label: "Clave",
      title: "Gol repartido",
      body: `Marcaron ${uniqueScorers.length} jugadores distintos (${uniqueScorers.join(", ")}): el peligro no dependió de un solo nombre.`,
      tone: "neutral",
    });
  } else if (scorers.length >= 2 && uniqueScorers.length === 1) {
    pushKey(86, {
      id: "key-scorer",
      label: "Clave",
      title: `El partido de ${uniqueScorers[0]}`,
      body: `${uniqueScorers[0]} firmó ${scorers.length} de los goles del encuentro. Cuando apareció en el área, el marcador se movió.`,
      tone: "positive",
    });
  }

  if (steps.length > 0 && steps[0].event.minute <= 10) {
    const first = steps[0];
    pushKey(64, {
      id: "key-early-goal",
      label: "Clave",
      title: "Gol tempranero",
      body: `El marcador se abrió en el ${first.event.minute}'${eventPlayerName(first.event) ? ` por medio de ${eventPlayerName(first.event)}` : ""} y obligó a ${nameOf(other(first.event.team as MatchStorySide))} a jugar a remolque casi todo el partido.`,
      tone: "neutral",
    });
  }

  /* Rellenos honestos: solo hechos del marcador y de los eventos pasados. */
  const fillers: MatchStoryBlock[] = [
    {
      id: "key-scoreline",
      label: "Clave",
      title: winner === "draw" ? "Igualdad en el marcador" : "La diferencia final",
      body:
        winner === "draw"
          ? `El ${homeScore}–${awayScore} final refleja un partido sin un dominador capaz de romperlo.`
          : `${nameOf(winner)} se impuso por ${margin} ${margin === 1 ? "gol" : "goles"} (${homeScore}–${awayScore}), la distancia que separó a ambos al final.`,
      tone: "neutral",
    },
    {
      id: "key-goals-total",
      label: "Clave",
      title: homeScore + awayScore === 0 ? "Las defensas mandaron" : "El reparto de goles",
      body:
        homeScore + awayScore === 0
          ? `Ninguno de los dos encontró portería: el 0–0 premia el orden defensivo y castiga la falta de pegada.`
          : `Hubo ${homeScore + awayScore} goles en total: ${homeScore} de ${homeName} y ${awayScore} de ${awayName}.`,
      tone: "neutral",
    },
    {
      id: "key-first-half",
      label: "Clave",
      title: "Cómo se llegó al descanso",
      body: (() => {
        const firstHalf = steps.filter((s) => s.event.minute <= 45);
        if (firstHalf.length === 0) {
          return goalEvents.length > 0
            ? `Al descanso se llegó sin goles; todo lo importante pasó en la segunda parte.`
            : `Sin el detalle de los goles en los datos, la lectura se apoya en el marcador final: ${homeScore}–${awayScore}.`;
        }
        const atBreak = firstHalf[firstHalf.length - 1];
        return `Al descanso el marcador era ${atBreak.home}–${atBreak.away}; la segunda parte ${homeScore === atBreak.home && awayScore === atBreak.away ? "no movió el resultado" : "terminó de decidirlo"}.`;
      })(),
      tone: "neutral",
    },
  ];

  const chosen: MatchStoryBlock[] = [];
  const usedIds = new Set<string>();
  for (const candidate of keyCandidates.sort((a, b) => b.score - a.score)) {
    if (chosen.length >= 3) break;
    if (usedIds.has(candidate.block.id)) continue;
    usedIds.add(candidate.block.id);
    chosen.push(candidate.block);
  }
  for (const filler of fillers) {
    if (chosen.length >= 3) break;
    if (usedIds.has(filler.id)) continue;
    usedIds.add(filler.id);
    chosen.push(filler);
  }
  const keys = chosen.slice(0, 3) as [MatchStoryBlock, MatchStoryBlock, MatchStoryBlock];

  const blocks = [
    ...keys,
    ...(decisiveMoment ? [decisiveMoment] : []),
    ...(bestPlayer ? [bestPlayer] : []),
    ...(ordersEffect ? [ordersEffect] : []),
  ];

  return {
    headline,
    subheadline,
    winner,
    userOutcome,
    keys,
    decisiveMoment,
    bestPlayer,
    ordersEffect,
    blocks,
  };
}
