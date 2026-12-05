/**
 * Datos del informe de ojeo ("dossier") de un jugador.
 *
 * Todo es determinista: el mismo encargo produce siempre las mismas
 * horquillas, los mismos atributos observados y la misma nota del ojeador.
 * La precisión depende de las estrellas del ojeador que hizo el encargo.
 */
import type { FcPlayer } from "@/store/playersStore";
import { buildPositions, POS_NAME, POS_SHORT, type PosCode } from "@/lib/positions";
import type { ScoutRating, ScoutingEntry } from "@/lib/transfers/Scouting";
import {
  estimateScoutingMoney,
  estimateScoutingPotential,
  isScoutingFieldDetected,
  type ScoutingEstimate,
} from "@/lib/transfers/ScoutingReport";
import type { ScoutingReport } from "@/lib/transfers/UserNegotiation";

/* ---------------- Utilidades deterministas ---------------- */

function hash(value: string): number {
  let h = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function unit(seed: string): number {
  return (hash(seed) % 10_000) / 10_000;
}

function pick<T>(list: readonly T[], seed: string): T {
  return list[hash(seed) % list.length];
}

function num(value: unknown): number | null {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/* ---------------- Atributos ---------------- */

export type Estimate = { min: number; max: number; exact: boolean };

/** Margen (±) con el que un ojeador de este nivel lee un atributo. */
const ATTRIBUTE_SPREAD: Record<number, number> = {
  0.5: 9,
  1: 8,
  1.5: 7,
  2: 6,
  2.5: 5,
  3: 4,
  3.5: 3,
  4: 2,
  4.5: 1,
  5: 0,
};

/** Parte de los atributos detallados que un ojeador llega a observar. */
export function observedShare(rating: ScoutRating): number {
  return Math.min(1, 0.3 + rating * 0.14);
}

function estimateAttribute(value: number, rating: ScoutRating, seed: string): Estimate {
  const spread = ATTRIBUTE_SPREAD[rating] ?? 9;
  if (spread === 0) return { min: value, max: value, exact: true };
  const width = Math.max(1, Math.round(spread * (1.2 + unit(`${seed}:w`) * 0.8)));
  const left = Math.round(width * (0.1 + unit(`${seed}:p`) * 0.8));
  const min = Math.max(1, value - left);
  const max = Math.min(99, Math.max(min + 1, value + (width - left)));
  return { min, max, exact: false };
}

export function estimateText(estimate: Estimate): string {
  return estimate.exact || estimate.min === estimate.max
    ? String(estimate.min)
    : `${estimate.min}–${estimate.max}`;
}

export function estimateMid(estimate: Estimate): number {
  return Math.round((estimate.min + estimate.max) / 2);
}

const FIELD_SIX = ["PAC", "SHO", "PAS", "DRI", "DEF", "PHY"] as const;
type SixKey = (typeof FIELD_SIX)[number];

const SIX_LABELS: Record<SixKey, { label: string; short: string }> = {
  PAC: { label: "Ritmo", short: "RIT" },
  SHO: { label: "Tiro", short: "TIR" },
  PAS: { label: "Pase", short: "PAS" },
  DRI: { label: "Regate", short: "REG" },
  DEF: { label: "Defensa", short: "DEF" },
  PHY: { label: "Físico", short: "FIS" },
};

/** En los porteros, la carta usa los mismos campos con otro significado. */
const SIX_LABELS_GK: Record<SixKey, { label: string; short: string }> = {
  PAC: { label: "Estirada", short: "EST" },
  SHO: { label: "Manejo", short: "MAN" },
  PAS: { label: "Saque", short: "SAQ" },
  DRI: { label: "Reflejos", short: "REF" },
  DEF: { label: "Velocidad", short: "VEL" },
  PHY: { label: "Colocación", short: "COL" },
};

type DetailDef = { key: string; label: string };
type GroupDef = { id: string; label: string; items: DetailDef[] };

const OUTFIELD_GROUPS: GroupDef[] = [
  {
    id: "pace",
    label: "Ritmo",
    items: [
      { key: "Acceleration", label: "Aceleración" },
      { key: "Sprint Speed", label: "Velocidad punta" },
    ],
  },
  {
    id: "shooting",
    label: "Tiro",
    items: [
      { key: "Positioning", label: "Desmarque" },
      { key: "Finishing", label: "Definición" },
      { key: "Shot Power", label: "Potencia de tiro" },
      { key: "Long Shots", label: "Tiro lejano" },
      { key: "Volleys", label: "Voleas" },
      { key: "Penalties", label: "Penaltis" },
    ],
  },
  {
    id: "passing",
    label: "Pase",
    items: [
      { key: "Vision", label: "Visión" },
      { key: "Crossing", label: "Centros" },
      { key: "Free Kick Accuracy", label: "Faltas" },
      { key: "Short Passing", label: "Pase corto" },
      { key: "Long Passing", label: "Pase largo" },
      { key: "Curve", label: "Efecto" },
    ],
  },
  {
    id: "dribbling",
    label: "Regate",
    items: [
      { key: "Dribbling", label: "Regate" },
      { key: "Agility", label: "Agilidad" },
      { key: "Balance", label: "Equilibrio" },
      { key: "Reactions", label: "Reacciones" },
      { key: "Ball Control", label: "Control" },
      { key: "Composure", label: "Compostura" },
    ],
  },
  {
    id: "defending",
    label: "Defensa",
    items: [
      { key: "Interceptions", label: "Intercepción" },
      { key: "Heading Accuracy", label: "Cabezazo" },
      { key: "Def Awareness", label: "Concentración defensiva" },
      { key: "Standing Tackle", label: "Entrada de pie" },
      { key: "Sliding Tackle", label: "Entrada en plancha" },
    ],
  },
  {
    id: "physical",
    label: "Físico",
    items: [
      { key: "Jumping", label: "Salto" },
      { key: "Stamina", label: "Resistencia" },
      { key: "Strength", label: "Fuerza" },
      { key: "Aggression", label: "Agresividad" },
    ],
  },
];

const GK_GROUPS: GroupDef[] = [
  {
    id: "goalkeeping",
    label: "Portería",
    items: [
      { key: "GK Diving", label: "Estirada" },
      { key: "GK Handling", label: "Manejo" },
      { key: "GK Kicking", label: "Saque" },
      { key: "GK Positioning", label: "Colocación" },
      { key: "GK Reflexes", label: "Reflejos" },
    ],
  },
  {
    id: "mental",
    label: "Juego y carácter",
    items: [
      { key: "Reactions", label: "Reacciones" },
      { key: "Composure", label: "Compostura" },
      { key: "Long Passing", label: "Pase largo" },
      { key: "Short Passing", label: "Pase corto" },
    ],
  },
  {
    id: "physical",
    label: "Físico",
    items: [
      { key: "Jumping", label: "Salto" },
      { key: "Strength", label: "Fuerza" },
      { key: "Agility", label: "Agilidad" },
      { key: "Sprint Speed", label: "Velocidad punta" },
    ],
  },
];

/** Atributos que más pesan en cada demarcación (para fortalezas y debilidades). */
const KEY_ATTRIBUTES: Record<PosCode, string[]> = {
  GK: ["GK Diving", "GK Handling", "GK Positioning", "GK Reflexes", "GK Kicking", "Reactions"],
  DFC: [
    "Def Awareness",
    "Standing Tackle",
    "Sliding Tackle",
    "Interceptions",
    "Heading Accuracy",
    "Strength",
    "Jumping",
    "Short Passing",
    "Composure",
    "Sprint Speed",
  ],
  LD: [
    "Sprint Speed",
    "Acceleration",
    "Stamina",
    "Crossing",
    "Standing Tackle",
    "Interceptions",
    "Def Awareness",
    "Short Passing",
    "Dribbling",
  ],
  LI: [
    "Sprint Speed",
    "Acceleration",
    "Stamina",
    "Crossing",
    "Standing Tackle",
    "Interceptions",
    "Def Awareness",
    "Short Passing",
    "Dribbling",
  ],
  MCD: [
    "Interceptions",
    "Def Awareness",
    "Standing Tackle",
    "Short Passing",
    "Long Passing",
    "Stamina",
    "Strength",
    "Composure",
    "Aggression",
  ],
  MC: [
    "Short Passing",
    "Long Passing",
    "Vision",
    "Ball Control",
    "Stamina",
    "Composure",
    "Reactions",
    "Dribbling",
    "Interceptions",
  ],
  MCO: [
    "Vision",
    "Short Passing",
    "Ball Control",
    "Dribbling",
    "Agility",
    "Long Shots",
    "Composure",
    "Positioning",
    "Curve",
  ],
  MD: [
    "Crossing",
    "Sprint Speed",
    "Acceleration",
    "Dribbling",
    "Stamina",
    "Short Passing",
    "Ball Control",
    "Curve",
  ],
  MI: [
    "Crossing",
    "Sprint Speed",
    "Acceleration",
    "Dribbling",
    "Stamina",
    "Short Passing",
    "Ball Control",
    "Curve",
  ],
  ED: [
    "Acceleration",
    "Sprint Speed",
    "Dribbling",
    "Agility",
    "Ball Control",
    "Crossing",
    "Finishing",
    "Curve",
  ],
  EI: [
    "Acceleration",
    "Sprint Speed",
    "Dribbling",
    "Agility",
    "Ball Control",
    "Crossing",
    "Finishing",
    "Curve",
  ],
  DC: [
    "Finishing",
    "Positioning",
    "Shot Power",
    "Heading Accuracy",
    "Composure",
    "Reactions",
    "Strength",
    "Acceleration",
    "Ball Control",
  ],
};

export type SixAttribute = {
  key: SixKey;
  label: string;
  short: string;
  value: number;
  estimate: Estimate;
};

export type DetailAttribute = {
  key: string;
  label: string;
  observed: boolean;
  estimate: Estimate | null;
};

export type DetailGroup = { id: string; label: string; items: DetailAttribute[] };

export type Trait = { label: string; estimate: Estimate };

/* ---------------- Encaje en la plantilla ---------------- */

export type SquadMate = {
  id: string;
  name: string;
  ovr: number;
  positions: PosCode[];
  age: number;
};

export type SquadFit = {
  position: PosCode;
  rank: number;
  total: number;
  /** Compañeros de esa demarcación, ordenados por media. */
  mates: SquadMate[];
  bestOvr: number | null;
};

export type VerdictTone = "ok" | "action" | "bad";
export type Verdict = { tone: VerdictTone; label: string; reason: string };

export type Money = { estimate: ScoutingEstimate; detected: boolean };

export type Dossier = {
  fileNumber: string;
  isGoalkeeper: boolean;
  positions: PosCode[];
  mainPosition: PosCode;
  ovr: number;
  age: number;
  potential: ScoutingEstimate;
  potentialDetected: boolean;
  foot: string | null;
  weakFoot: number | null;
  skillMoves: number | null;
  playStyles: string[];
  six: SixAttribute[];
  groups: DetailGroup[];
  observedCount: number;
  totalCount: number;
  strengths: Trait[];
  weaknesses: Trait[];
  fit: SquadFit;
  verdict: Verdict;
  note: string;
  money: {
    value: Money;
    asking: Money;
    salary: Money;
    wageDemand: Money;
  };
  contractYearsLeft: number | null;
  transferListed: boolean;
  wantsOut: boolean;
  competition: number;
};

function parseStyles(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.filter((s): s is string => typeof s === "string");
  if (typeof raw !== "string") return [];
  return Array.from(raw.matchAll(/'([^']+)'/g), (m) => m[1].trim()).filter(Boolean);
}

export function playStylesOf(player: FcPlayer): string[] {
  return parseStyles((player as Record<string, unknown>)["play style"]);
}

export function preferredFootOf(player: FcPlayer): "Right" | "Left" | null {
  const foot = (player as Record<string, unknown>)["Preferred foot"];
  return foot === "Left" || foot === "Right" ? foot : null;
}

function rankFor(ovr: number, position: PosCode, squad: SquadMate[], selfId: string): SquadFit {
  const mates = squad
    .filter((mate) => mate.id !== selfId && mate.positions.includes(position))
    .sort((a, b) => b.ovr - a.ovr);
  const better = mates.filter((mate) => mate.ovr > ovr).length;
  return {
    position,
    rank: better + 1,
    total: mates.length + 1,
    mates,
    bestOvr: mates[0]?.ovr ?? null,
  };
}

function verdictFor(ovr: number, age: number, potentialMid: number | null, fit: SquadFit): Verdict {
  const best = fit.bestOvr;
  const position = POS_NAME[fit.position];
  if (best === null) {
    return {
      tone: "ok",
      label: "Fichaje recomendado",
      reason: `No tienes ningún ${position} natural en la plantilla.`,
    };
  }
  if (ovr >= best + 2) {
    return {
      tone: "ok",
      label: "Fichaje recomendado",
      reason: `Sería tu mejor ${position} desde el primer día (${ovr} frente a ${best}).`,
    };
  }
  if (age <= 23 && potentialMid !== null && potentialMid >= best + 3) {
    return {
      tone: "ok",
      label: "Fichaje recomendado",
      reason: `Aún no supera a tus ${position}s, pero su techo estimado (${potentialMid}) está por encima.`,
    };
  }
  if (fit.rank <= 2 || ovr >= best - 3 || (potentialMid !== null && potentialMid >= best)) {
    return {
      tone: "action",
      label: "Seguir observando",
      reason:
        fit.rank <= 2
          ? `Entraría en la rotación como ${fit.rank}.º ${position} de la plantilla.`
          : `Está cerca del nivel de tus ${position}s, pero no los mejora con claridad.`,
    };
  }
  return {
    tone: "bad",
    label: "No mejora tu plantilla",
    reason: `Sería tu ${fit.rank}.º ${position} de ${fit.total}: tienes opciones mejores.`,
  };
}

const AGE_OPENERS = {
  young: [
    "Joven con margen de mejora evidente.",
    "Todavía en formación, pero ya compite.",
    "Perfil joven que llama la atención en cada partido.",
  ],
  prime: [
    "Futbolista en plena madurez.",
    "Está en su mejor momento.",
    "Jugador hecho, sin sorpresas.",
  ],
  veteran: [
    "Veterano con oficio.",
    "Ya ha dado lo mejor de su carrera, pero sigue rindiendo.",
    "Experiencia contrastada; el físico empieza a pesar.",
  ],
} as const;

function buildNote(
  seed: string,
  name: string,
  age: number,
  position: PosCode,
  strengths: Trait[],
  weaknesses: Trait[],
  styles: string[],
  verdict: Verdict,
  potential: ScoutingEstimate,
  potentialDetected: boolean,
): string {
  const bracket = age <= 22 ? "young" : age <= 30 ? "prime" : "veteran";
  const parts: string[] = [pick(AGE_OPENERS[bracket], `${seed}:open`)];
  const first = name.split(/\s+/).slice(-1)[0] || name;
  if (strengths.length) {
    const top = strengths
      .slice(0, 2)
      .map((s) => s.label.toLowerCase())
      .join(" y ");
    parts.push(
      pick(
        [
          `Lo que más destaca de ${first} es su ${top}.`,
          `Como ${POS_NAME[position]}, sobresale en ${top}.`,
          `${first} marca diferencias por su ${top}.`,
        ],
        `${seed}:str`,
      ),
    );
  }
  if (styles.length) {
    parts.push(
      `En el campo se reconoce su estilo: ${styles.slice(0, 2).join(", ").toLowerCase()}.`,
    );
  }
  if (weaknesses.length) {
    parts.push(
      pick(
        [
          `Debe mejorar su ${weaknesses[0].label.toLowerCase()}.`,
          `Su punto débil es la ${weaknesses[0].label.toLowerCase()}.`,
          `Flojea en ${weaknesses[0].label.toLowerCase()}.`,
        ],
        `${seed}:weak`,
      ),
    );
  }
  if (potentialDetected && potential.kind !== "unknown") {
    const max = potential.kind === "exact" ? potential.value : potential.max;
    if (age <= 23 && max >= 85) parts.push("Creo que puede llegar a ser un jugador de élite.");
    else if (age <= 23 && max >= 78)
      parts.push("Si sigue progresando, será titular en un buen equipo.");
  } else if (!potentialDetected) {
    parts.push("No he podido valorar con seguridad hasta dónde puede llegar.");
  }
  parts.push(
    verdict.tone === "ok"
      ? pick(["Lo recomiendo.", "Yo iría a por él.", "Merece la pena intentarlo."], `${seed}:end`)
      : verdict.tone === "action"
        ? pick(
            ["Vale la pena seguirlo.", "Lo tendría en la lista.", "Que no se nos escape de vista."],
            `${seed}:end`,
          )
        : pick(
            [
              "No lo veo para nosotros.",
              "No aporta lo que necesitamos.",
              "Buscaría otras opciones.",
            ],
            `${seed}:end`,
          ),
  );
  return parts.join(" ");
}

/* ---------------- Construcción del informe ---------------- */

export function buildDossier(
  player: FcPlayer,
  entry: ScoutingEntry,
  report: ScoutingReport | null,
  squad: SquadMate[],
): Dossier {
  const raw = player as Record<string, unknown>;
  const rating = entry.scoutRating;
  const seed = `${entry.playerId}:${entry.startedAt}:${entry.scoutId}`;
  const positions = buildPositions(player.Position, player["Alternative positions"]);
  const mainPosition: PosCode = positions[0] ?? "MC";
  const isGoalkeeper = mainPosition === "GK";
  const ovr = Math.round(Number(player.OVR) || 0);
  const age = Math.round(Number(player.Age) || 0);

  const labels = isGoalkeeper ? SIX_LABELS_GK : SIX_LABELS;
  const six: SixAttribute[] = FIELD_SIX.map((key) => {
    const value = num(raw[key]) ?? 50;
    return {
      key,
      ...labels[key],
      value,
      estimate: estimateAttribute(value, rating, `${seed}:${key}`),
    };
  });

  const share = observedShare(rating);
  const defs = isGoalkeeper ? GK_GROUPS : OUTFIELD_GROUPS;
  let observedCount = 0;
  let totalCount = 0;
  const values = new Map<string, Estimate>();
  const groups: DetailGroup[] = defs
    .map((group) => ({
      id: group.id,
      label: group.label,
      items: group.items.flatMap((item): DetailAttribute[] => {
        const value = num(raw[item.key]);
        if (value === null) return [];
        totalCount += 1;
        const observed = share >= 1 || unit(`${seed}:seen:${item.key}`) < share;
        if (!observed)
          return [{ key: item.key, label: item.label, observed: false, estimate: null }];
        observedCount += 1;
        const estimate = estimateAttribute(value, rating, `${seed}:${item.key}`);
        values.set(item.key, estimate);
        return [{ key: item.key, label: item.label, observed: true, estimate }];
      }),
    }))
    .filter((group) => group.items.length > 0);

  const labelOf = new Map(defs.flatMap((g) => g.items.map((i) => [i.key, i.label] as const)));
  const keyed = (KEY_ATTRIBUTES[mainPosition] ?? [])
    .filter((key) => values.has(key))
    .map((key) => ({ label: labelOf.get(key) ?? key, estimate: values.get(key)! }));
  const byMid = keyed.slice().sort((a, b) => estimateMid(b.estimate) - estimateMid(a.estimate));
  const strengths = byMid
    .filter((t) => estimateMid(t.estimate) >= Math.max(70, ovr - 2))
    .slice(0, 3);
  const weaknesses = byMid
    .slice()
    .reverse()
    .filter((t) => estimateMid(t.estimate) <= ovr - 8 && !strengths.includes(t))
    .slice(0, 2);

  const potentialDetected = isScoutingFieldDetected(entry, "potential");
  const potential: ScoutingEstimate = potentialDetected
    ? estimateScoutingPotential(Math.max(ovr, Number(player.potential) || ovr), entry, ovr)
    : { kind: "unknown" };
  const potentialMid =
    potential.kind === "exact"
      ? potential.value
      : potential.kind === "range"
        ? Math.round((potential.min + potential.max) / 2)
        : null;

  const fit = rankFor(ovr, mainPosition, squad, String(player.ID));
  const verdict = verdictFor(ovr, age, potentialMid, fit);
  const styles = playStylesOf(player);

  const money = (
    value: number | undefined,
    field: string,
    detectedField: Parameters<typeof isScoutingFieldDetected>[1],
  ): Money => {
    const detected = isScoutingFieldDetected(entry, detectedField);
    return {
      detected,
      estimate:
        detected && report && Number.isFinite(value)
          ? estimateScoutingMoney(Number(value), entry, field)
          : { kind: "unknown" },
    };
  };

  const foot = preferredFootOf(player);
  return {
    fileNumber: `OJ-${entry.startedAt.slice(0, 4)}-${String(hash(seed) % 10_000).padStart(4, "0")}`,
    isGoalkeeper,
    positions,
    mainPosition,
    ovr,
    age,
    potential,
    potentialDetected,
    foot: foot === "Left" ? "Zurdo" : foot === "Right" ? "Diestro" : null,
    weakFoot: num(raw["Weak foot"]),
    skillMoves: num(raw["Skill moves"]),
    playStyles: styles,
    six,
    groups,
    observedCount,
    totalCount,
    strengths,
    weaknesses,
    fit,
    verdict,
    note: buildNote(
      seed,
      String(player.Name ?? ""),
      age,
      mainPosition,
      strengths,
      weaknesses,
      styles,
      verdict,
      potential,
      potentialDetected,
    ),
    money: {
      value: money(report?.valuation?.marketValue, "value", "marketValue"),
      asking: money(report?.askingPrice, "asking", "askingPrice"),
      salary: money(report?.salary, "salary", "salary"),
      wageDemand: money(report?.wageDemand, "wage-demand", "wageDemand"),
    },
    contractYearsLeft: report ? report.contractYearsLeft : null,
    transferListed: !!report?.transferListed,
    wantsOut: !!report?.wantsOut,
    competition: report?.competition ?? 0,
  };
}

/** Veredicto rápido para las tarjetas del tablero, sin generar todo el informe. */
export function quickVerdict(
  player: FcPlayer,
  entry: ScoutingEntry,
  squad: SquadMate[],
): { verdict: Verdict; potential: ScoutingEstimate; fit: SquadFit } {
  const positions = buildPositions(player.Position, player["Alternative positions"]);
  const ovr = Math.round(Number(player.OVR) || 0);
  const age = Math.round(Number(player.Age) || 0);
  const potential = isScoutingFieldDetected(entry, "potential")
    ? estimateScoutingPotential(Math.max(ovr, Number(player.potential) || ovr), entry, ovr)
    : ({ kind: "unknown" } as const);
  const mid =
    potential.kind === "exact"
      ? potential.value
      : potential.kind === "range"
        ? Math.round((potential.min + potential.max) / 2)
        : null;
  const fit = rankFor(ovr, positions[0] ?? "MC", squad, String(player.ID));
  return { verdict: verdictFor(ovr, age, mid, fit), potential, fit };
}

export function potentialText(estimate: ScoutingEstimate): string {
  if (estimate.kind === "unknown") return "?";
  if (estimate.kind === "exact") return String(estimate.value);
  return `${estimate.min}–${estimate.max}`;
}

export function positionShort(code: PosCode): string {
  return POS_SHORT[code] ?? code;
}

/** Fases del trabajo de campo para los encargos en curso. */
export function fieldworkStage(ratio: number): string {
  if (ratio < 0.2) return "Recopilando vídeos y datos";
  if (ratio < 0.45) return "Siguiendo sus partidos";
  if (ratio < 0.7) return "Viéndolo en directo";
  if (ratio < 0.9) return "Hablando con su entorno";
  return "Redactando el informe";
}
