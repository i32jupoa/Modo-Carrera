/**
 * Tipos locales de la cabina de partido («Banquillo en directo», plan
 * PLAN-REDISENO-PARTIDOS.md §2/§4). Son presentacionales a propósito: la
 * ruta de partido traduce su estado interno a estas props simples y los
 * componentes no conocen el motor ni los stores.
 */

export interface MatchCabinTeam {
  /** Nombre completo; se trunca en pantalla sin tapar el resultado. */
  name: string;
  /** Liga del club, solo para resolver el escudo con TeamLogo. */
  leagueName?: string;
  /** Abreviatura para la barra de peligro (p. ej. «RMA»); si falta, `name`. */
  shortName?: string;
  score: number;
}

/** Estados legibles de la barra de peligro/momentum (plan §3.2). */
export type MatchDangerState =
  "control" | "creciendo" | "peligro" | "asedio" | "roto" | "aguantando";

export interface MatchDanger {
  /**
   * Momentum con signo: -100 = dominio/peligro visitante, 0 = equilibrio,
   * +100 = dominio/peligro local. Se recorta a ese rango al pintar.
   */
  momentum: number;
  state: MatchDangerState;
  /** Texto del estado; si falta se usa la etiqueta por defecto del estado. */
  label?: string;
  /** Causa en una línea (p. ej. «Nos llegan por la banda izquierda»). */
  detail?: string;
}

export interface MatchActiveOrder {
  /** Nombre de la orden (p. ej. «Atacar por bandas»). */
  label: string;
  /** Hasta cuándo dura (p. ej. «hasta el 72'»). */
  untilLabel?: string;
  /** Efecto esperado en una línea (p. ej. «Más peligro propio; ojo a la contra»). */
  detail?: string;
}

export interface MatchCommandCenterProps {
  /** Competición y ronda (p. ej. «Champions League · Octavos · Ida»). Sin logo. */
  competitionLabel: string;
  /** Fase legible (p. ej. «Segunda parte», «Descanso», «Prórroga»). */
  phaseLabel: string;
  /** Reloj ya formateado por la ruta (p. ej. «67'», «45'+2», «PEN»). */
  clockLabel: string;
  home: MatchCabinTeam;
  away: MatchCabinTeam;
  danger: MatchDanger;
  activeOrder?: MatchActiveOrder | null;
  /** Color de acento de la competición (CSS válido); solo tiñe la franja superior. */
  accentColor?: string;
  /** Punto «en directo» junto al reloj. Por defecto true. */
  isLive?: boolean;
  className?: string;
}

export type MatchPlaybackSpeed = "normal" | "rapido" | "momentos-clave";

export type MatchBenchAlertKind = "cansancio" | "tarjeta" | "riesgo" | "lesion" | "info";

export interface MatchBenchAlert {
  id: string;
  kind: MatchBenchAlertKind;
  /** Titular corto (p. ej. «Valverde, fundido»). */
  title: string;
  /** Detalle accionable (p. ej. «Energía 41%: piensa en un cambio»). */
  detail?: string;
  /** Si viene, se pinta su cara (PlayerFace); si no, el icono del tipo. */
  playerName?: string;
  playerImage?: string;
  severity?: "info" | "warning" | "danger";
}

export interface MatchBenchPanelProps {
  /** Lectura táctica en una frase: qué pasa y por qué. */
  reading: string;
  alerts?: MatchBenchAlert[];
  speed: MatchPlaybackSpeed;
  onSpeedChange: (speed: MatchPlaybackSpeed) => void;
  paused: boolean;
  onTogglePause: () => void;
  onOpenSubstitutions: () => void;
  onOpenTactics: () => void;
  /** Saltos directos; si el callback no viene, el botón no se pinta. */
  onSkipToHalftime?: () => void;
  onSkipToEnd?: () => void;
  /** Deshabilita solo «Al descanso» (p. ej. ya en la segunda parte). */
  canSkipToHalftime?: boolean;
  /** Etiquetas con contexto (p. ej. «Cambios · quedan 3»). */
  substitutionsLabel?: string;
  tacticsLabel?: string;
  /** Deshabilita todos los controles (p. ej. durante una ceremonia). */
  disabled?: boolean;
  className?: string;
}

export type MatchTabId = "partido" | "datos" | "jugadores";

export interface MatchTabsProps {
  activeTab: MatchTabId;
  onTabChange: (tab: MatchTabId) => void;
  /** Contadores opcionales por pestaña (p. ej. alertas en Jugadores). */
  badges?: Partial<Record<MatchTabId, string | number>>;
  className?: string;
  /**
   * Contenido del panel activo. Se envuelve en un `tabpanel` con
   * id `match-panel-<tab>`; si la ruta prefiere pintar sus propios paneles,
   * puede omitir children y usar esos mismos ids.
   */
  children?: React.ReactNode;
}
