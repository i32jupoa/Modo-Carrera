/**
 * Fase M: tipos y constantes del store de jugadores, extraídos tal cual de
 * `playersStore.ts` (4.780 líneas) para trocear el gigante sin cambiar
 * comportamiento. `playersStore` los re-exporta: los importadores no cambian.
 */
import type { DynamicPlayerStats } from "@/types/playerStats";

export type FcPlayer = {
  ID: number;

  Name: string;

  OVR: number;

  /** Potencial real del dataset de jugadores. */
  potential?: number;

  PAC: number;

  SHO: number;

  PAS: number;

  DRI: number;

  DEF: number;

  PHY: number;

  Position: string;
  "Alternative positions"?: string;
  Nation?: string;

  Age: number;

  /** Fecha de nacimiento ISO (YYYY-MM-DD), cuando está disponible. */
  birthdate?: string;

  /** Altura en cm y peso en kg, cuando hay fuente verificada. */
  Height?: number | string;
  Weight?: number | string;

  /** Año en el que el jugador ascendió desde la cantera. */
  academyPromotionYear?: number;

  /** Club pool para el que se generó este jugador al ascender (fase H). */
  poolClubId?: string;

  Team: string;

  League: string;

  card?: string;
};

export const INITIAL_BUDGET = 100_000_000;

export type TransferResult = { ok: true } | { ok: false; reason: string };

export type StatCompetition =
  "league" | "cup" | "ucl" | "uel" | "uecl" | "libertadores" | "sudamericana" | "afc";

export type PlayerStats = {
  /** Edad de carrera persistida cuando el registro base no incluye fecha de nacimiento. */
  ageOverride?: number;
  ageOverrideSeason?: string;
  goals: number;

  assists: number;

  appearances: number;

  cupGoals: number;

  cupAssists: number;

  cupAppearances: number;
  uclGoals: number;
  uclAssists: number;
  uclAppearances: number;
  uclCleanSheets: number;
  uclMotm: number;
  uelGoals: number;
  uelAssists: number;
  uelAppearances: number;
  uelCleanSheets: number;
  uelMotm: number;
  ueclGoals: number;
  ueclAssists: number;
  ueclAppearances: number;
  ueclCleanSheets: number;
  ueclMotm: number;
  uclYellowCards: number;
  uclRedCards: number;
  uelYellowCards: number;
  uelRedCards: number;
  ueclYellowCards: number;
  ueclRedCards: number;
  libertadoresGoals: number;
  libertadoresAssists: number;
  libertadoresAppearances: number;
  libertadoresCleanSheets: number;
  libertadoresMotm: number;
  libertadoresYellowCards: number;
  libertadoresRedCards: number;
  sudamericanaGoals: number;
  sudamericanaAssists: number;
  sudamericanaAppearances: number;
  sudamericanaCleanSheets: number;
  sudamericanaMotm: number;
  sudamericanaYellowCards: number;
  sudamericanaRedCards: number;
  afcGoals: number;
  afcAssists: number;
  afcAppearances: number;
  afcCleanSheets: number;
  afcMotm: number;
  afcYellowCards: number;
  afcRedCards: number;
  cleanSheets: number;
  cupCleanSheets: number;
  motm: number;
  cupMotm: number;

  /** Legacy league-matchday marker kept for backwards compatibility. */
  injuredUntil: number;

  /** Exact recovery date (YYYY-MM-DD). Used for ALL competitions. */
  injuredUntilDate?: string;
  /** Date on which the injury happened. */
  injuryStartDate?: string;
  /** Total duration in calendar days. */
  injuryDurationDays?: number;
  /** Broad injury type (e.g. Muscular, Joint, Bone). */
  injuryType?: string;
  /** Body area affected. */
  injuryArea?: string;

  injuryReason?: string;
  /** Minutos jugados desde el alta de la última lesión (vuelta gradual). */
  recoveryMinutes?: number;

  morale: number;

  /** Rol estable dentro de la plantilla del usuario. */
  squadRole?: import("@/lib/transfers/types").SquadRole;
  /** true cuando el rol fue pactado explícitamente en una negociación. */
  squadRoleIsNegotiated?: boolean;
  /** Partidos consecutivos sin cumplir la expectativa del rol. */
  satisfactionMissStreak?: number;
  /** Partidos consecutivos sin ser convocado (ni XI ni banquillo). */
  satisfactionNotCalledStreak?: number;
  /** Partidos consecutivos convocado pero como suplente. */
  satisfactionBenchStreak?: number;
  /** Clave semanal usada para limitar caídas de satisfacción. */
  satisfactionWeekKey?: string;
  satisfactionWeeklyDrop?: number;
  satisfactionLastReason?: string;
  satisfactionLowMoraleStreak?: number;
  /** Señal persistente del buzón conectada con PlayerDecision.wantsOut. */
  mailboxWantsOut?: boolean;
  /** Fase L: OVR acumulado por entrenamientos esta temporada (techo 0.6). */
  trainingOvrBoost?: number;
  trainingOvrBoostSeason?: string;

  formHistory: number[];

  yellowCards: number;

  redCards: number;

  accumulatedYellowCards: number;

  /** Energía física persistente del jugador (0-100). */
  energy: number;
  /** Última fecha hasta la que se aplicó recuperación. */
  energyLastUpdatedDate: string;

  /** Estadísticas dinámicas que cambian con el tiempo (persistidas por partida) */
  dynamicStats?: DynamicPlayerStats;
};
