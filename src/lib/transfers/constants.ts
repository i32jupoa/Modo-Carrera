/**
 * Configuración central del mercado de fichajes.
 *
 * Ningún módulo del motor debe contener números mágicos: todo umbral,
 * multiplicador o peso vive aquí y está documentado.
 */

import type { PositionGroup } from "./types";

// ============================================================================
// PRESUPUESTO SALARIAL DEL CLUB DEL USUARIO
// ============================================================================

/**
 * Fase B (P0-2): la bolsa salarial del usuario se calibra sobre la masa
 * salarial real de su plantilla (antes 20-30% del presupuesto, con margen
 * de -134 M€ en el Real Madrid). El presupuesto total es la envolvente
 * fichajes + reserva salarial; al crear partida el total incluye la
 * reserva para no comerse el dinero de traspasos inicial.
 */
export const USER_WAGE_BUDGET_RULES = {
  /** Cuota heredada que los llamadores antiguos pasan como "por defecto":
   * al recibirla, SalaryBudget asigna la reserva sobre la masa real. */
  defaultShare: 0.2,
  /** Por encima de este porcentaje se interpreta como la antigua bolsa de fichajes invertida. */
  legacyTransferAllocationThreshold: 0.55,
  /** Colchón de la reserva sobre la masa según tamaño de masa salarial. */
  headroomElite: 1.12,
  headroomLarge: 1.18,
  headroomMedium: 1.24,
  headroomSmall: 1.32,
  /** Suelo de dinero de fichajes al recalibrar la reserva (fracción del total). */
  minimumTransferShare: 0.18,
  /** Deslizador: mínimo/máximo de la reserva como múltiplo de la masa. */
  sliderMinimumBillShare: 0.85,
  sliderMaximumBillShare: 1.45,
} as const;

// ============================================================================
// CALENDARIO Y RITMO DE LA IA
// ============================================================================

export const MARKET_TIMING = {
  /** Porcentaje de clubes que actúan cada día de mercado. */
  dailyActiveClubShare: 0.26,
  /** Porcentaje de clubes activos durante el deadline day. */
  deadlineActiveClubShare: 0.85,
  /** Días finales de ventana considerados deadline day. */
  deadlineDays: 3,
  /** Máximo de negociaciones abiertas simultáneas por club. */
  maxNegotiationsPerClub: 5,
  /** Rondas máximas antes del rechazo definitivo. */
  maxNegotiationRounds: 4,
  /** Días que una negociación puede quedarse parada antes de expirar. */
  negotiationExpiryDays: 14,
  /** Máximo de propuestas del usuario durante la negociación directa con el jugador. */
  maxPlayerNegotiationRounds: 5,
  /**
   * Máximo de fichajes por club y ventana. Antes no tenía tope real (99), lo
   * que permitía a un club encadenar decenas de fichajes en una sola ventana
   * — nada realista ni siquiera para los clubes más activos del mercado. 10
   * ya cubre holgadamente hasta las ventanas de reconstrucción más locas.
   */
  maxSigningsPerWindow: 7,
  /** Mínimo de fichajes en invierno: 0, salvo una necesidad real. */
  minSigningsPerWindow: 0,
  /**
   * Fichajes de invierno: no existe un máximo rígido por ventana. La
   * frecuencia se controla con probabilidades decrecientes a medida que el
   * club ya ha incorporado jugadores, de modo que enero sea mucho más
   * tranquilo sin bloquear una necesidad real.
   */
  /** Máximo de fichajes permanentes que un club puede cerrar en un día de invierno.
   * Es un freno de ritmo diario, no un límite de la ventana. */
  maxSigningsPerDayWinter: 1,
  /**
   * Objetivo base de fichajes de verano. El motor lo modula por club y por
   * ventana para que unos veranos sean de 0-1 movimientos y otros de 2-3,
   * en lugar de forzar siempre el mismo número y los mismos nombres.
   */
  minSigningsPerWindowSummer: 3,
  /**
   * Mínimo de ventas que todo club de la IA (menos el del usuario) debe
   * cerrar en verano. Sin este suelo, un club podía vender jugadores porque
   * otros los reclamaban y no reponer nunca por su cuenta, o al revés:
   * fichar sin soltar lastre. En la vida real todo equipo mueve salidas.
   */
  minSalesPerWindowSummer: 1,
  /** Máximo de ventas por club y ventana. */
  maxSalesPerWindow: 8,
  /**
   * Máximo de cesiones por club y ventana. Antes reutilizaba
   * `maxSalesPerWindow` (12), demasiado alto: un club real cede a un puñado
   * de canteranos o suplentes por verano, no a una docena. Un tope bajo
   * también evita que un club pierda de golpe tantos titulares cedidos que
   * su nivel de plantilla se desplome y acabe "necesitando" fichar
   * cualquier cosa para tapar agujeros.
   */
  maxLoansPerWindow: 4,
  /**
   * Saldo negativo máximo de una ventana: un club no puede terminar el
   * mercado con más de estas salidas por encima de sus llegadas. Sin este
   * tope, los clubes de la IA perdían seis jugadores y fichaban uno.
   */
  maxWindowDeficit: 1,
  /**
   * Ventana de días en la que cada club puede empezar a usar la red de
   * seguridad (fichajes o ventas de emergencia), repartida de forma
   * determinista por club: no todos caen el mismo día. Con un único día fijo
   * para todo el mundo, cientos de clubes disparaban su repesca a la vez y
   * el mercado pasaba de "nada" a "450 fichajes de golpe" en una sola
   * jornada. La ventana de invierno, más corta, usa el mismo rango pero
   * llega a menos días porque la ventana entera dura menos.
   *
   * `maxDay: 35` (antes 20): con un máximo tan bajo, la inmensa mayoría de
   * los clubes cubrían su cupo mínimo antes de terminar julio y, al no tener
   * ya ninguna necesidad real de plantilla, dejaban de fichar por completo
   * hasta el deadline day — el mercado de verano se sentía "vivo" sólo las
   * primeras 3-4 semanas y luego muerto hasta el final, aunque la ventana
   * siga abierta hasta el 1 de septiembre. Al repartir la repesca en un
   * rango más amplio (hasta mediados de agosto), la actividad se nota más
   * a lo largo de toda la ventana en vez de agotarse de golpe al principio.
   */
  safetyNetWindow: { minDay: 14, maxDay: 60 },
  /**
   * Si la red de seguridad no encuentra con quién cerrar el cupo, no se
   * reintenta al día siguiente (casi siempre inútil y caro de comprobar):
   * se espera este número de días antes de volver a probar. El deadline day
   * salta esta espera y siempre da un último empujón.
   */
  safetyNetRetryGapDays: 6,
  /**
   * Diferencia máxima de media (OVR) que la red de seguridad de fichajes
   * tolera entre el techo de plantilla del club (`startingRating`) y el
   * mejor agente libre disponible. El filtro original sólo ponía techo
   * (nunca fichar por encima del nivel del once) pero no suelo, así que un
   * club sin agentes libres decentes cerca de su nivel acababa fichando "el
   * menos malo" aunque estuviera muy por debajo — de ahí fichajes de relleno
   * tipo un jugador de league one por unos pocos miles de euros para un
   * equipo top. Si nadie entra dentro de este margen, la red de seguridad se
   * rinde esta vez (se reintenta más adelante) en vez de forzar un fichaje
   * embarazoso.
   */
  freeAgentMaxOvrGap: 10,
  /**
   * Máximo de traspasos (no cesiones) que un mismo club comprador puede
   * cerrar con un mismo club vendedor dentro de una misma ventana. Sin este
   * tope, si un rival necesitaba varias posiciones a la vez y el mismo
   * vendedor encajaba en todas (p. ej. un lateral, un central y un extremo
   * del mismo equipo), la búsqueda por puntuación podía acabar mandando dos
   * o tres titulares del mismo club al mismo rival en la misma ventana —
   * algo que en la vida real casi nunca pasa entre dos clubes que compiten
   * por lo mismo.
   */
  maxSameSellerPurchasesPerBuyer: 2,
  /**
   * Máximo de salidas "de nivel" (titulares o casi, ver `coreDeparturesFor`
   * en `MarketLocks`) que un mismo club puede sufrir en una sola ventana,
   * sin importar si la salida viene de una puja rival o de la red de
   * seguridad de ventas. Sin este tope un club de la IA podía perder a
   * media alineación titular (los dos porteros, media defensa...) en la
   * misma ventana porque cada venta se decidía de forma aislada. No cuenta
   * a los descartes/suplentes: esos pueden salir sin límite, como en la
   * vida real.
   */
  maxCoreDeparturesPerWindow: 2,
} as const;

/**
 * Mercado de jugadores clave (titulares indiscutibles, ver `isKeyPlayer` en
 * `MarketValuation`). Por defecto un jugador clave con contrato largo no
 * entra en el mercado — así se evita que la IA se los vaya robando entre sí
 * como si fueran suplentes. Pero "por defecto intransferible" no puede
 * significar "nunca, bajo ninguna circunstancia": en la vida real los
 * grandes bombazos existen (un crack que pide salir, un club que paga la
 * cláusula). Sin ninguna válvula de escape, ni siquiera esos casos límite
 * pasaban, y perder a un titular de nivel se convertía en un callejón sin
 * salida: el club afectado no encontraba con quién reponerlo porque todos
 * los buenos reemplazos eran, a su vez, intransferibles en sus clubes.
 */
export const KEY_PLAYER_MARKET = {
  /**
   * Probabilidad, por día y por pareja comprador-jugador que ya cumple el
   * resto de condiciones (necesidad crítica, presupuesto para pagar la
   * cláusula), de que el comprador se atreva a intentarlo. Deliberadamente
   * baja: la rareza real no viene sólo de este número sino de lo poco común
   * que es cumplir las condiciones previas (casi ningún club puede pagar la
   * cláusula de una estrella ajena), así que no hace falta bajarla más para
   * que el bombazo siga siendo la excepción y no la norma.
   * Aumentado para permitir más fichajes de estrellas.
   */
  approachChance: 0.35,
} as const;

/**
 * Salidas de galáctico: de vez en cuando un club de referencia deja salir a
 * un titular de verdad (no un descarte) porque llega una oferta que no
 * puede rechazar — un Bellingham, un Mbappé, un Griezmann cambiando de aires
 * en pleno verano aunque su club no "necesite" vender. Es un evento
 * narrativo aparte de `KEY_PLAYER_MARKET` (que exige pagar la cláusula al
 * contado): aquí basta con un comprador de peso real y una negociación
 * normal a precio pleno, pero sólo se prueba en los clubes de reputación
 * más alta y con muy poca frecuencia, para que siga siendo la excepción.
 */
export const ELITE_EXIT = {
  /** Reputación mínima (0-1) del club vendedor para que aplique este evento. */
  reputationThreshold: 0.85,
  /** Probabilidad diaria, sólo en verano y fuera de deadline day. Baja al
   * introducir `STAR_SURPRISE`: el bombazo de estrella pasa a ser un evento
   * de ventana calibrado (0-1 típico) y no la suma de dos loterías diarias. */
  dailyChance: 0.008,
  /** Poder financiero mínimo (0-1) que necesita el club comprador. */
  minBuyerFinancialPower: 0.65,
  /** Diferencia máxima de reputación admitida entre vendedor y comprador. */
  maxReputationGap: 0.3,
} as const;

/**
 * Sorpresa de estrella (petición de Álvaro): de vez en cuando una estrella se
 * va fichada o le pagan la cláusula; no cada ventana, pero a lo largo de
 * 5-10 temporadas la mayoría de estrellas 85+ ha cambiado de club alguna vez
 * (entre este evento, el mercado normal, fin de contrato y bajada de nivel).
 *
 * Es un plan de ventana, no una lotería diaria por club: al abrir el mercado
 * se sortea cuántas oportunidades de bombazo hay (verano: muchas ventanas 0,
 * la típica 0-1, alguna 2; invierno casi siempre 0) y cada una elige a la
 * estrella más "inquieta" (ambición, contrato en últimos 2 años, club por
 * debajo de su nivel, lealtad baja) y a un comprador gigante que puede pagar
 * precio pleno o una cláusula alcanzable. La saga se publica en rumores días
 * antes del cierre. Nunca toca al club del usuario: sus estrellas sólo salen
 * por las vías que él ya controla (ofertas/cláusulas entrantes normales).
 */
export const STAR_SURPRISE = {
  /** Media mínima para ser protagonista del bombazo. */
  minOvr: 85,
  /** Edad máxima: una leyenda de 36 no protagoniza un clausulazo. */
  maxAge: 32,
  /** Oportunidades por ventana de verano según tirada sembrada [0, 1, 2]. */
  summerOpportunities: [0.25, 0.5, 0.25] as readonly number[],
  /** Invierno: casi siempre sin bombazo. */
  winterOpportunities: [0.85, 0.15, 0] as readonly number[],
  /** Poder financiero mínimo del comprador gigante. */
  minBuyerFinancialPower: 0.68,
  /** El comprador puede estar algo por debajo en reputación si paga. */
  maxReputationGap: 0.32,
  /** Cláusula alcanzable: múltiplo máximo sobre el valor para pagarla. */
  maxClauseValueRatio: 2.85,
  /** Probabilidad de vía cláusula cuando es alcanzable y el contrato aprieta. */
  clauseRouteChance: 0.7,
  /** Días de saga en rumores antes del cierre. */
  sagaDays: 6,
} as const;

/**
 * Ritmo de los fichajes "grandes" (caros respecto al presupuesto del club)
 * dentro de una ventana. En la vida real ni los clubes más ricos cierran sus
 * fichajes estrella el primer día de mercado: hay pretemporada, cesiones que
 * resolver, ruedas de prensa escalonadas... Ver `transfers/MarketPacing.ts`,
 * que traduce esto en un tope de gasto por operación que empieza bajo y se
 * abre progresivamente a lo largo de la ventana, a un ritmo propio de cada
 * club (no todos "se destapan" el mismo día), para que los traspasos
 * importantes se repartan por todo el mercado en vez de amontonarse en la
 * primera semana.
 */
export const BIG_SIGNING_PACING = {
  /** Fracción del techo de gasto disponible para una sola operación desde
   *  el primer día de la ventana, en una necesidad normal. */
  startRatio: 0.12,
  /** Igual, pero para una necesidad crítica (agujero grave de plantilla):
   *  un club real también tapa urgencias de verdad más rápido. */
  startRatioCritical: 0.35,
  /**
   * Rango, como fracción de la duración total de la ventana, en el que un
   * club deja de tener restricción de gasto por operación. Es un rango
   * amplio a propósito: unos clubes "se lanzan" pronto y otros esperan casi
   * hasta el final, así los grandes anuncios no llegan todos el mismo día.
   */
  rampFractionMin: 0.18,
  rampFractionMax: 0.88,
} as const;

/**
 * Tope de "bombazos" (fichajes muy caros, con eco mediático) que el mercado
 * global puede cerrar el mismo día. `MarketPacing` ya limita cuánto puede
 * comprometer un club por operación según lo avanzada que esté la ventana,
 * pero eso no evita que, por pura coincidencia, varios clubes ricos con
 * necesidades distintas cierren su fichaje estrella justo el mismo día
 * (típicamente muy pronto, nada más abrir el mercado). Este tope hace que,
 * si ya se han anunciado suficientes bombazos hoy, el resto de acuerdos ya
 * cerrados con el club y el jugador esperen a otro día para hacerse
 * oficiales — como en la vida real, donde los grandes anuncios se reparten
 * en el calendario en vez de amontonarse. El deadline day, como el resto de
 * restricciones de ritmo, queda exento: en la última jornada todo se cierra
 * cueste lo que cueste.
 */
export const BIG_DEAL_DAILY_LIMIT = {
  /** Ficha a partir de la cual una operación cuenta como "bombazo". */
  minFee: 50_000_000,
  /** Máximo de bombazos que se anuncian el mismo día en todo el mercado. */
  maxPerDay: 2,
} as const;

/**
 * Suelo de calidad ligado a la reputación del club, no a su plantilla actual.
 *
 * `report.startingRating` se recalcula cada día a partir del once actual, así
 * que si un club pierde a varios titulares seguidos en la misma ventana (unas
 * cesiones, una venta...) esa media se desploma temporalmente. Sin este
 * suelo, un club como el Real Madrid podía terminar "buscando" jugadores por
 * debajo de su nivel real sólo porque su rating recién recalculado había
 * bajado, y acababa fichando suplentes de ligas menores por unos pocos miles
 * de euros — nada realista para un club de máxima reputación. El suelo se
 * basa en `reputation` (0-1, estable durante toda la ventana) y actúa como
 * límite mínimo, no como sustituto del cálculo normal.
 */
export const REPUTATION_OVR_FLOOR = {
  /** OVR base para un club de reputación 0. */
  base: 58,
  /** Puntos de OVR añadidos a `base` para un club de reputación máxima (1). */
  maxBonus: 28,
  /** Margen que se resta al suelo antes de aplicarlo a la lista corta normal
   *  (deja algo de margen para fichajes de rotación por debajo del once). */
  shortlistSlack: 8,
  /** Margen (mayor, porque el mercado de libres es más limitado) para la red
   *  de seguridad de agentes libres. */
  freeAgentSlack: 12,
} as const;

// ============================================================================
// PLANTILLA
// ============================================================================

/** Plantilla objetivo por demarcación. */
export const IDEAL_SQUAD_SHAPE: Record<PositionGroup, { min: number; ideal: number; max: number }> =
  {
    GK: { min: 2, ideal: 3, max: 4 },
    CB: { min: 3, ideal: 4, max: 6 },
    FB: { min: 3, ideal: 4, max: 6 },
    CM: { min: 4, ideal: 6, max: 8 },
    WING: { min: 3, ideal: 4, max: 6 },
    ST: { min: 2, ideal: 3, max: 5 },
  };

export const SQUAD_LIMITS = {
  /** Tamaño mínimo de plantilla antes de bloquear ventas. */
  minSquadSize: 18,
  /**
   * Fase B (P1-8): máximo de plantilla registrable. Antes era infinito y
   * los clubes acumulaban jugadores sin coste. 34 deja margen sobre las
   * plantillas iniciales grandes (33) sin permitir acaparar.
   */
  maxSquadSize: 34,
  /** Edad a partir de la cual un jugador se considera veterano. */
  veteranAge: 32,
  /** Edad máxima para considerarse joven promesa. */
  youngAge: 22,
  /** Diferencia de media respecto al once para considerarse descarte. */
  benchGapForSale: 6,
  /** Media relativa mínima para que un fichaje mejore la plantilla. */
  improvementMargin: 1,
} as const;

// ============================================================================
// EDAD SEGÚN POSICIÓN
// ----------------------------------------------------------------------------
// Antes había una única curva de edad para todo el mundo: un portero de 34 y
// un lateral de 34 se trataban igual de "viejos". No tiene sentido: un
// portero suele rendir a gran nivel bien entrados los 30 y un extremo,
// normalmente no. `peakStart`/`peakEnd` marcan el tramo de mejor rendimiento
// y `declineEnd` el punto a partir del cual el club empieza a considerarlo
// veterano de verdad (se usa en fichajes, renovaciones y ventas).
// ============================================================================

export const POSITION_AGE_CURVE: Record<
  PositionGroup,
  { peakStart: number; peakEnd: number; declineEnd: number }
> = {
  GK: { peakStart: 27, peakEnd: 34, declineEnd: 38 },
  CB: { peakStart: 25, peakEnd: 31, declineEnd: 35 },
  FB: { peakStart: 24, peakEnd: 29, declineEnd: 33 },
  CM: { peakStart: 24, peakEnd: 30, declineEnd: 34 },
  WING: { peakStart: 23, peakEnd: 28, declineEnd: 32 },
  ST: { peakStart: 23, peakEnd: 29, declineEnd: 33 },
};

// ============================================================================
// RACIONALIDAD DE LA IA
// ----------------------------------------------------------------------------
// Ningún director deportivo acierta siempre. Estos parámetros introducen
// errores de juicio controlados y deterministas (mismo club + jugador + día
// siempre produce el mismo resultado, para no romper la reproducibilidad),
// de forma que el mercado deje de ser perfectamente racional en cada operación.
// ============================================================================

export const DECISION_ACCURACY = {
  /** Probabilidad de que un club se "encandile" con un nombre conocido y
   *  puntúe a un jugador estrella por encima de lo que le corresponde,
   *  aunque encaje mal con la necesidad real del equipo. */
  starstruckChance: 0.07,
  /** Puntos extra (sobre la puntuación 0..1) que da ese encandilamiento. */
  starstruckBonus: 0.18,
  /** Probabilidad de que un club esté "generoso" en una negociación concreta
   *  y abra más cerca de su techo de gasto de lo habitual (paga de más). */
  generousMoodChance: 0.15,
  /** Cuánto se acerca al techo de gasto un club generoso al abrir la oferta. */
  generousMoodBoost: 0.12,
  /**
   * Penalización sobre la puntuación 0..1 cuando el candidato juega en un
   * club "Gigante" de la misma liga que el comprador (un rival directo de
   * arriba de la tabla). En la vida real dos grandes de la misma liga casi
   * nunca se venden titulares entre sí en directo (Real Madrid-Barça,
   * City-Liverpool...); no se bloquea del todo porque alguna vez ocurre
   * (Figo al Madrid en 2000), pero se hace muy improbable.
   */
  domesticRivalScorePenalty: 0.38,
  /**
   * Ruido de "ojeador" añadido a la puntuación final (0..1) de cada pareja
   * club-jugador, estable durante toda la partida (no cambia día a día) pero
   * distinto en cada partida nueva. Sin esto, la puntuación es determinista
   * y puramente jerárquica: el jugador objetivamente mejor de cada
   * demarcación siempre puntúa más alto para cualquier club ambicioso, así
   * que las mismas quince o veinte estrellas mundiales acaban protagonizando
   * todos los traspasos caros de todas las partidas. Este ruido no cambia
   * qué necesita un club (eso lo sigue marcando `need`), pero sí baraja el
   * orden entre candidatos de nivel similar para que no gane siempre el
   * mismo nombre.
   */
  scoutingNoise: 0.24,
} as const;

/**
 * Variación real entre ventanas. La semilla incluye la ventana (temporada +
 * verano/invierno), así que un nuevo mercado puede descubrir otros nombres
 * sin convertir la IA en una lotería absurda.
 */
export const MARKET_VARIATION = {
  /** Peso máximo del gusto específico de ese mercado sobre la puntuación. */
  windowAffinityWeight: 0.18,
  /** Rango de objetivos de verano: cada mercado tiene una mezcla distinta. */
  summerTargetMin: 0,
  summerTargetMax: 5,
} as const;

// ============================================================================
// PUNTUACIÓN DE CANDIDATOS
// ============================================================================

/**
 * Pesos del sistema de puntuación de fichajes (suman 1).
 *
 * `prestige` y `league` estaban casi a cero (0.02 y 0.03): un jugador barato
 * de una liga menor que tapaba un hueco podía puntuar casi igual de bien
 * para el Real Madrid que para un equipo de mitad de tabla, porque `need` +
 * `price` + `wage` (0.46 combinado) dominaban por completo el resultado. Se
 * suben `prestige` y `league` y se baja un poco `need`/`price`/`wage` para
 * que el encaje de nivel entre club y jugador (no sólo si es barato y cubre
 * la posición) pese de verdad en la puntuación final.
 */
export const SCORE_WEIGHTS = {
  need: 0.17,
  quality: 0.22,
  potential: 0.18,
  age: 0.07,
  price: 0.06,
  wage: 0.04,
  nationality: 0.04,
  league: 0.05,
  prestige: 0.11,
  /** Encaje con la identidad táctica del club (posesión, pace, físico...). */
  style: 0.06,
} as const;

export const SEARCH_LIMITS = {
  /** Candidatos evaluados por necesidad (tras filtrar por índices). */
  candidatesPerNeed: 40,
  /** Tamaño de la lista corta final. */
  shortlistSize: 5,
  /** Puntuación mínima para intentar el fichaje. */
  minimumScore: 0.45,
} as const;

// ============================================================================
// VALORACIÓN Y PRECIOS
// ============================================================================

export const PRICE_MULTIPLIERS = {
  /** Descuento si al jugador le queda un año de contrato. */
  lastYearDiscount: 0.78,
  /** Descuento en deadline day para clubes que necesitan vender. */
  deadlineDiscount: 0.9,
} as const;

export const STAR_THRESHOLD = 88;
export const WORLD_CLASS_THRESHOLD = 84;

/**
 * OVR a partir del cual un agente libre se considera suficientemente
 * importante como para negociar también la prima de fichaje. Los jugadores
 * por debajo de este nivel pueden recibir una prima, pero esa condición no
 * abre una negociación adicional con el jugador.
 */
export const FREE_AGENT_IMPORTANT_OVR = 80;

/** Ofertas por debajo de este ratio sobre el mínimo son insultantes. */
export const INSULTING_OFFER_RATIO = 0.6;

/**
 * Valor económico de una cláusula de futura venta.
 *
 * Es un ingreso contingente, por lo que el club vendedor nunca la valora al
 * 100 % de una futura venta hipotética. Se reconoce una fracción prudente del
 * valor actual del jugador y una probabilidad de que esa futura venta llegue a
 * producirse. De esta forma, por ejemplo, una oferta menor con un 30 % puede
 * ser mejor que una oferta algo mayor sin cláusula, pero no convierte la
 * cláusula en dinero seguro.
 */
export const SELL_ON_RULES = {
  /** Parte del valor actual que representa una futura venta razonable. */
  expectedResaleValueFactor: 0.85,
  /** Probabilidad económica reconocida de que exista una futura reventa. */
  realizationProbability: 0.6,
  /** Probabilidad base de que un comprador IA use sell-on en una oferta inicial. */
  openingOfferChance: 0.22,
  /** Incremento máximo de esa probabilidad por paciencia del comprador. */
  patienceOfferChance: 0.18,
  /** Porcentaje prudente para ofertas IA normales. */
  normalPercent: 0.05,
  /** Porcentaje habitual máximo para una estrella. */
  starPercent: 0.1,
} as const;

// ============================================================================
// SALARIOS Y PRESUPUESTOS
// ============================================================================

export const WAGE_RULES = {
  /** Salario anual como fracción del valor de mercado. */
  valueToWage: 0.13,
  /** Salario mínimo anual (fase K: 60.000 era el suelo exacto del 52 % del
   *  mundo; con el suelo por OVR el mínimo solo ata a los niveles más bajos). */
  minimumWage: 40_000,
  /**
   * Fase K (P1-7): suelo salarial por OVR (interpolado en SalaryEngine).
   * Antes el suelo era 60.000 € para todo OVR <72 y 500.000 € para OVR >=80:
   * el 52 % del mundo cobraba exactamente el suelo y una estrella veterana
   * con valor bajo por edad (Messi 1,41 M€, Cristiano 0,66 M€) salía casi
   * gratis de ficha. El suelo por nivel hace que la ficha siga al jugador,
   * no solo a su valor de reventa.
   */
  ovrWageFloor: [
    [50, 30_000],
    [60, 45_000],
    [65, 70_000],
    [70, 120_000],
    [72, 180_000],
    [75, 300_000],
    [78, 500_000],
    [80, 800_000],
    [82, 1_200_000],
    [84, 1_800_000],
    [85, 2_500_000],
    [86, 3_500_000],
    [87, 4_500_000],
    [88, 6_000_000],
    [89, 8_000_000],
    [90, 11_000_000],
    [91, 14_000_000],
  ] as readonly (readonly [number, number])[],
  /**
   * Fase K: factor salarial por liga (la ficha no depende solo del valor:
   * Arabia/MLS/Turquía pagan por encima de su valor de mercado; las ligas
   * nuevas reescaladas, algo por debajo). Ligas no listadas: 1.
   */
  leagueWageFactor: {
    roshnsaudileague: 2.2,
    mls: 1.35,
    trendyolsperlig: 1.25,
    premier: 1.15,
    laliga: 1.1,
    seriea: 1.05,
    bundesliga: 1.05,
    ligue1: 1.05,
    brasileirao: 0.85,
    ligabbvamx: 0.9,
    j1league: 0.8,
    kleague1: 0.8,
    ligabetplay: 0.75,
    ligaproecuador: 0.75,
    uruguayprimera: 0.75,
    chileprimera: 0.75,
    paraguayprimera: 0.7,
    hellasliga: 0.9,
    ceskaliga: 0.8,
    ukrayinaliha: 0.8,
    ligahrvatska: 0.75,
    ligacyprus: 0.8,
    magyarliga: 0.75,
    sseairtricitypd: 0.6,
    isl: 0.6,
    aleague: 0.7,
    csl: 0.9,
  } as Record<string, number>,
  /**
   * Subida mínima que pide un jugador al fichar. Fase H: 1,15 + codicia
   * convertía cada traspaso/renovación en un trinquete salarial (+20-50%
   * por movimiento) que inflaba las masas hasta agotar el margen de todo
   * el mundo en 4-5 temporadas. 1,07 mantiene la prima por cambiar de
   * club sin componer inflación.
   */
  moveRaise: 1.07,
  /** Porcentaje máximo del tope salarial que puede ocupar un solo jugador. */
  maxShareSingle: 0.18,
  /** Tope salarial como múltiplo del presupuesto inicial de fichajes. */
  wageBudgetFactor: 1.1,
  /**
   * Suelo salarial por identidad (segunda década): el tope IA no baja del
   * 75% de su presupuesto de referencia aunque su masa actual se haya
   * degradado. Sin suelo, el margen se encogía con la plantilla degradada
   * (mediana top-5 t20: masa 15,3 M€, margen 3,4 M€ y caja acumulada de
   * 45 M€ sin poder pagar la ficha de una estrella) y el mercado de pago
   * se apagaba aunque hubiera dinero. En la ventana 1 la reserva sobre la
   * masa real ya supera este suelo en la mediana, así que no infla el
   * arranque.
   */
  wageIdentityFloorShare: 0.75,
  /**
   * Fase B (P1-1): Arabia conserva ventaja salarial pero con tope: su
   * reserva es la masa x headroom x este factor, y un solo jugador no
   * puede superar `saudiMaxShareSingle` de la reserva. Antes el resto de
   * clubes IA no tenía tope (MAX_SAFE_INTEGER).
   */
  saudiReserveFactor: 1.35,
  saudiMaxShareSingle: 0.3,
} as const;

export const BUDGET_RULES = {
  /** Porcentaje del ingreso por ventas que vuelve al presupuesto. */
  saleReinvestment: 0.85,
  /** Reserva que ningún club gasta (colchón). */
  reserveShare: 0.1,
  /**
   * Fase B (P1-1): ya no hay refill del 35% por ventana (doble ingreso con
   * la liquidación de temporada). Solo liquidez de patrocinadores del 2%
   * del presupuesto inicial, y únicamente si la caja está por debajo del
   * presupuesto inicial.
   */
  windowRefill: 0.02,
  /**
   * Fase H (suelo de actividad): fracción del presupuesto de referencia
   * por debajo de la cual ningún club IA abre una ventana de fichajes.
   * Es un adelanto de ingresos de la temporada, no dinero nuevo por
   * encima del techo: solo levanta a quien quedó descapitalizado.
   */
  summerActivityFloorShare: 0.5,
  winterActivityFloorShare: 0.3,
  /** Presupuesto mínimo garantizado por club. */
  floor: 500_000,
  /**
   * Techo del presupuesto de un club de la IA, como múltiplo de su
   * presupuesto inicial (`ClubFinances.initialBudget`). `refillForNewWindow`
   * suma cada ventana un porcentaje del presupuesto inicial (premios,
   * ingresos de temporada...) sin descontar nada si el club no gasta, así
   * que sin este techo un club pasivo acumula indefinidamente: en partidas
   * largas (10+ temporadas) un club top podía terminar con miles de
   * millones de euros sin ningún jugador en el mundo capaz de costar tanto
   * (el valor de un jugador ya tiene techo duro, ver `GLOBAL_MAX_VALUE_M`
   * en `data/players.ts`), rompiendo por completo la sensación de escasez
   * del mercado. 3x da margen de sobra para que un club ahorre para un
   * fichaje muy por encima de lo habitual sin permitir una acumulación sin
   * límite. Sólo aplica a clubes de la IA: el presupuesto del club del
   * usuario lo gestiona la partida y nunca se recorta aquí.
   */
  maxBudgetMultiple: 2.5,
} as const;

// ============================================================================
// CONTRATOS Y RENOVACIONES
// ============================================================================

/**
 * Parámetros de negociación interna para jugadores propios y canteranos.
 * Más flexibles que un fichaje externo y completamente deterministas.
 */
export const INTERNAL_CONTRACT_NEGOTIATION = {
  acceptanceScoreThreshold: 0.46,
  externalAcceptanceScoreReference: 0.53,
  insultingWageRatio: 0.6,
  maxCounterOffers: 3,
  coolingDays: 5,
  negotiationWageFloor: 0.72,
  exceptionalWageRatio: 1.12,
  wageWeight: 0.42,
  roleWeight: 0.23,
  yearsWeight: 0.13,
  signingBonusWeight: 0.08,
  loyaltyWeight: 0.14,
  tenureBonusPerYear: 0.018,
  tenureBonusMax: 0.09,
  homegrownBonus: 0.08,
  insultingMoraleDrop: 8,
  positiveMoraleGain: 2,
  ownedWageFlexibility: 0.14,
  homegrownWageFlexibility: 0.08,
  rolePenaltyPerGap: 0.08,
  yearsPenaltyPerGap: 0.045,
  deterministicVarianceMin: -0.025,
  deterministicVarianceMax: 0.025,
  counterWageStep: 0.58,
  counterYearsStep: 0.7,
  signingBonusShare: 0.12,
} as const;

export const CONTRACT_RULES = {
  minYears: 1,
  maxYears: 5,
  /** Años típicos según edad. */
  yearsByAge: [
    { maxAge: 23, years: 5 },
    { maxAge: 28, years: 4 },
    { maxAge: 31, years: 3 },
    { maxAge: 34, years: 2 },
    { maxAge: 99, years: 1 },
  ],
  /** Cláusula de rescisión como múltiplo del valor: se paga para cerrar un
   *  fichaje al instante sin negociar. Con el valor de mercado ya realista
   *  (techo global 220M), 1.6x es una prima disuasoria pero no fantasiosa. */
  releaseClauseFactor: 2.3,
  /** Fase B (P1-8): factores por liga; ver releaseClauseFor(). */
  releaseClauseFactorTopLeague: 2.7,
  releaseClauseFactorNewLeague: 3.1,
  releaseClauseFactorOtherLeague: 2.9,
  /**
   * Fase K (P1-7): techo absoluto de cláusula = techo global de valor
   * (220 M€, GLOBAL_MAX_VALUE_M). Antes 46 cláusulas lo superaban y la de
   * Haaland llegaba a 575,5 M€: decorativa e incoherente con el discurso
   * del juego de que nada supera los 220 M€.
   */
  releaseClauseCap: 220_000_000,
  /**
   * Fase K: probabilidad base de arrancar la partida en el último año de
   * contrato (antes 0,12 en PlayerIndex: 3.863 jugadores, 15,5 %, a 1 año).
   */
  initialExpiringChance: 0.07,
  /** Prima de fichaje como fracción del salario anual (fase H: 0,25
   * drenaba la caja de los clubes modestos en cada ciclo de renovaciones). */
  signingBonusShare: 0.12,
  /** Edad máxima para renovar salvo excepción (leyenda del club). */
  maxRenewalAge: 34,
  /** Subida salarial típica en una renovación (fase H: 1,2 componía un
   * +20-38% por renovación y hacía inviable retener a la rotación). */
  renewalRaise: 1.03,
  /** Meses antes del fin de contrato en los que se puede negociar libre. */
  preContractMonth: 0,
} as const;

// ============================================================================
// CESIONES
// ============================================================================

export const LOAN_RULES = {
  /** Edad máxima del cedido IA en verano (fase H: 21 dejaba fuera a la
   * cohorte que más necesita minutos, los de 22 recién promocionados). */
  maxAge: 23,
  /** OVR máximo para una cesión automática de IA. */
  maxOvr: 78,
  /** Diferencia mínima con el once que justifica una cesión. */
  ratingGap: 3,
  /** Cuota de minutos máxima para considerar que necesita salir a buscar minutos. */
  maxMinutesShare: 0.42,
  /** Brecha mínima de potencial para proteger al jugador de una cesión absurda. */
  minPotentialGap: 2,
  /** Reparto salarial por defecto que asume el club receptor. */
  defaultWageShare: 0.6,
  /** Coste de la opción de compra como múltiplo del valor. */
  optionFactor: 1.1,
  /** Probabilidad base de que una cesión incluya opción de compra. */
  optionChance: 0.35,
  /** Probabilidad de que la opción sea obligatoria. */
  obligationChance: 0.15,
  /**
   * Valor esperado de una opción de compra al valorar una cesión: no es una
   * venta segura (el receptor puede no ejercerla), así que no cuenta el
   * optionFee íntegro como hacía `offerWorth`; la obligación sí cuenta entera.
   */
  optionExerciseProbability: 0.55,
} as const;

// ============================================================================
// RUMORES
// ============================================================================

export const RUMOR_RULES = {
  /** Histórico amplio: el feed puede mostrar la actividad de toda la ventana
   * (verano + invierno) sin que las operaciones de julio desaparezcan del
   * filtro por club al llegar agosto. */
  maxStored: 26000,
  /** Operación relevante: siempre genera saga + oficialidad en el feed. */
  relevantFee: 15_000_000,
  relevantOvr: 80,
  /** Clausulazo relevante aunque el jugador no llegue a estrella. */
  relevantClauseFee: 10_000_000,
  /** Cesión de promesa relevante: joven con nivel o potencial de primer equipo. */
  loanProspectMaxAge: 23,
  loanProspectOvr: 72,
  loanProspectPotential: 82,
  /** Rumores secundarios que nacen de señales reales del mercado. */
  publishChance: 0.18,
  /** Tanteos reales: la mayoría merece aparecer como rumor. */
  exploratoryInterestPublishChance: 0.38,
  /** Negociaciones abiertas/avanzadas: alta visibilidad. */
  strongInterestPublishChance: 0.72,
  /** Actualizaciones de una puja que sigue viva al día siguiente. */
  activeInterestPublishChance: 0.4,
  /** Guerras de ofertas: si existen, suelen aparecer en prensa. */
  bidWarPublishChance: 0.85,
  /** Un club puede tener varias historias distintas en una misma jornada. */
  maxPerClubPerDay: 4,
  /** Un rumor de una negociación sigue siendo útil durante un mes. */
  freshnessDays: 30,
} as const;

// ============================================================================
// EQUILIBRIO GENERAL
// ============================================================================

export const BALANCE = {
  /** Intensidad mínima de una ventana (temporadas tranquilas). */
  minIntensity: 0.65,
  /** Intensidad máxima (mercados locos). */
  maxIntensity: 1.35,
  /**
   * Probabilidad de que un club sea "conservador" en la ventana: no sale a
   * fichar por iniciativa propia salvo en deadline day. IMPORTANTE: esto ya
   * no lo deja mudo el resto del tiempo — sigue renovando contratos,
   * gestionando cesiones y puede vender si otro club le hace una oferta (ver
   * `MarketSimulation.runClubDay`). Antes excluía al club por completo de la
   * actividad diaria durante 18% de los clubes × toda la ventana, así que
   * daba la sensación de que "no todos los equipos fichan"; ahora solo se
   * abstienen de salir a comprar.
   */
  dormantClubChance: 0.02,
  /** Multiplicador de actividad de la ventana de invierno: activo, pero inferior al verano. */
  winterFactor: 0.42,
  /**
   * Multiplicador de actividad de la ventana de verano. La pretemporada es,
   * con diferencia, el momento de más movimiento del mercado: se aplica
   * sobre la intensidad base para que el verano se note mucho más vivo que
   * el resto del año (más clubes activos cada día y más operaciones por
   * ciclo, ver `MarketSimulation.runClubDay`).
   */
  summerFactor: 1.05,
  /**
   * Multiplicador sobre el número de fichajes que un club puede intentar
   * cerrar en un mismo ciclo diario durante el verano. En invierno no se
   * aplica: la ventana corta y el mercado más parado hacen que un club rara
   * vez necesite firmar varios jugadores el mismo día.
   */
  summerSigningBurst: 1.18,
} as const;

/**
 * Perfil específico del mercado de invierno. El objetivo es que enero sea una
 * ventana de ajuste: menos operaciones, predominio de cesiones y sustitutos
 * de lesiones, y muy pocos traspasos caros.
 */
export const WINTER_MARKET = {
  /** Probabilidad por día activo de un fichaje permanente no reactivo (enero < verano). */
  normalSigningChance: 0.055,
  /** Probabilidad adicional para un club ambicioso tras la primera semana. */
  interestingSigningChance: 0.035,
  /** Ratio máximo de gasto para una compra normal en enero. */
  normalSpendRatio: 0.3,
  /** Ratio máximo de gasto para una reposición reactiva. */
  reactiveSpendRatio: 0.55,
  /** Precio absoluto máximo de una compra normal de invierno. */
  normalFeeCap: 35_000_000,
  /** Precio absoluto máximo para una sustitución realmente reactiva. */
  reactiveFeeCap: 60_000_000,
  /** A partir de aquí un OVR se considera demasiado alto para una compra normal de enero. */
  normalOvrCap: 86,
  /** Umbral de días para considerar una lesión suficientemente larga. */
  longTermInjuryDays: 42,
  /** Máximo de apariciones con las que un joven puede seguir considerándose falto de minutos. */
  lowMinutesMaxAppearances: 6,
  /** Cuota de minutos frente al jugador con más uso de su club. */
  lowMinutesShare: 0.38,
  /** Edad máxima para la cesión motivada principalmente por falta de minutos. */
  lowMinutesMaxAge: 24,
} as const;

/**
 * Prefijo de la clave de persistencia del mercado (cada partida añade su
 * propio id: `${MARKET_STORAGE_KEY_PREFIX}:${saveId}`, ver `Persistence.ts`).
 * Se llamó "v1" cuando el mercado era una única partida global; el nombre se
 * mantiene porque cambiarlo invalidaría todas las partidas guardadas, pero
 * ahora es solo un prefijo, no la clave completa.
 */
export const MARKET_STORAGE_KEY_PREFIX = "fcsim:market:v1";

/**
 * Versión del estado persistido; se usa para migrar/invalidar partidas
 * antiguas. Súbela cada vez que cambie la forma de `TransferSaveData`
 * (ver `Persistence.ts`) de un modo incompatible con el formato anterior.
 */
export const MARKET_STATE_VERSION = 3;

/** Ajustes del sistema de cláusulas de rescisión. */
export const RELEASE_CLAUSE_RULES = {
  /**
   * Probabilidad por candidato y oportunidad. Se eleva respecto a V1.5:
   * el mercado tiene cientos de clubes-ventana y sólo evalúa oportunidades
   * cuando cada comprador entra en la rotación diaria. La satisfacción sigue
   * aplicando un freno fuerte mediante happyPlayerProbabilityFloor y desireExponent.
   */
  maxProbability: 0.5,
  baseProbability: 0.24,
  desireExponent: 2.0,
  /** Los clubes pueden interesarse también por jugadores satisfechos, sobre todo si la cláusula es una ganga. */
  happyPlayerProbabilityFloor: 0.012,
  /** Probabilidad mínima por intento antes de aplicar el descuento específico de promesas. */
  happyPlayerMinimumAttemptChance: {
    star: 0.02,
    starter: 0.03,
    rotation: 0.04,
    secondary: 0.045,
    prospect: 0.015,
  },
  /** Las cláusulas IA-IA empiezan el segundo día; las rondas contra el usuario tienen su propio calendario aleatorio. */
  minimumWindowDay: 2,
  /** Clausulazos solo en verano (2026-12-27): en invierno, probabilidad cero. */
  winterProbabilityFactor: 0,
  acceptanceThreshold: 0.52,
  minimumWageRatio: 0.98,
  discontentWageDiscount: 0.12,
  ambitionWagePremium: 0.42,
  /** Exigencia salarial adicional por satisfacción, lealtad y rol actual. */
  contentmentWagePremium: 1.15,
  loyaltyWagePremium: 0.95,
  roleWagePremium: {
    star: 0.42,
    starter: 0.28,
    rotation: 0.12,
    secondary: 0,
    prospect: 0.05,
  },
  /** Menor probabilidad de salida cuando el jugador es importante para su club. */
  roleProbabilityMultiplier: {
    star: 0.5,
    starter: 0.75,
    rotation: 1,
    secondary: 1,
    prospect: 0.62,
  },
  roleAcceptanceResistance: {
    star: 0.18,
    starter: 0.12,
    rotation: 0.05,
    secondary: 0,
    prospect: 0.12,
  },
  /**
   * Las promesas jóvenes con margen de desarrollo son bastante más difíciles
   * de sacar mediante una cláusula: suelen ser activos estratégicos del club.
   */
  promiseWagePremium: 0.75,
  promiseAcceptanceResistance: 0.16,
  /**
   * Las salidas del club del usuario se buscan en rondas globales repartidas
   * por toda la ventana. El primer día ya es elegible, pero nunca está
   * garantizado: cada fecha necesita superar un disparador pseudoaleatorio.
   * Las oportunidades prueban varios compradores y jugadores para que el
   * riesgo no desaparezca por reducir demasiado el volumen del muestreo.
   */
  userIncomingQuietWindowChance: { summer: 0.1, winter: 0 },
  userIncomingQuietWindowMultiplier: 0.55,
  userIncomingDailyOpportunityChance: { summer: 0.4, winter: 0 },
  userIncomingStartDay: { summer: 1, winter: 1 },
  userIncomingBuyerAttemptsPerOpportunity: { summer: 8, winter: 0 },
  userIncomingPlayerAttemptsPerBuyer: { summer: 4, winter: 0 },
  /** Resistencia contractual adicional de jugadores felices y leales. */
  contentmentAcceptancePremium: 0.5,
  loyaltyAcceptancePremium: 0.45,
  loyaltyPenalty: 0.3,
  /** Máximos de salidas del club del usuario por clausulazo: 2 en verano; en invierno, ninguna. */
  maxUserIncomingByWindow: { summer: 2, winter: 0 } as Record<"summer" | "winter", number>,
  /**
   * Volumen IA-IA: pagar una cláusula es noticia, no rutina. Antes el
   * cupo era 280/verano y se agotaba siempre (280 clausulazos a 1,3 M€ de
   * media en simulación): ahora el techo es 90 y manda la probabilidad. No se garantiza una cifra fija: presupuesto,
   * plantilla mínima, necesidad, cláusula y aceptación siguen siendo filtros.
   */
  maxPerClubPerWindow: { summer: 2, winter: 0 } as Record<"summer" | "winter", number>,
  maxAiGlobalByWindow: { summer: 60, winter: 0 } as Record<"summer" | "winter", number>,
  maxGlobalPerDay: { summer: 4, winter: 0 } as Record<"summer" | "winter", number>,
  /** Candidatos distintos evaluados por comprador y día activo de mercado. */
  aiAttemptsPerClubDay: { summer: 3, winter: 0 } as Record<"summer" | "winter", number>,
  /** Universo vendedor muestreado por comprador y día para encontrar objetivos diversos. */
  aiSellerSampleSize: 28,
  /** Oferta máxima de salario de la IA como múltiplo de la demanda calculada. */
  aiMaximumWageMultiplier: 3.25,
  /** El jugador recién llegado queda protegido salvo que quiera salir. */
  protectionUntilNextWindow: true,
} as const;

/** Ligas nuevas de las fases 1-5: su talento salía por cláusula de calderilla. */
const NEW_LEAGUE_IDS = new Set([
  "brasileirao",
  "ligabbvamx",
  "hellasliga",
  "ceskaliga",
  "ukrayinaliha",
  "ligahrvatska",
  "ligacyprus",
  "magyarliga",
  "sseairtricitypd",
  "ligabetplay",
  "chileprimera",
  "ligaproecuador",
  "uruguayprimera",
  "paraguayprimera",
  "j1league",
  "kleague1",
  "csl",
  "aleague",
  "isl",
]);

/**
 * Cláusula de rescisión según liga y nivel (Fase B, P1-8).
 * España conserva el factor menor (cláusulas obligatorias) pero ya no
 * es una ganga: 2,3x. Fuera, donde la cláusula es excepcional, el factor
 * es mayor, y en las ligas nuevas aún más para que un titular no salga
 * por calderilla (Ajorque al PSG por 10,7 M€ en la partida de Álvaro). Suelo por OVR para que el
 * talento de ligas con multiplicador de valor bajo no sea gratis.
 */
export function releaseClauseFor(value: number, ovr: number, leagueId: string): number {
  const league = String(leagueId ?? "").toLowerCase();
  const factor =
    league === "laliga" || league === "laliga2"
      ? CONTRACT_RULES.releaseClauseFactor
      : ["premier", "seriea", "bundesliga", "ligue1"].includes(league)
        ? CONTRACT_RULES.releaseClauseFactorTopLeague
        : NEW_LEAGUE_IDS.has(league)
          ? CONTRACT_RULES.releaseClauseFactorNewLeague
          : CONTRACT_RULES.releaseClauseFactorOtherLeague;
  const floor =
    ovr >= 85
      ? 30_000_000
      : ovr >= 82
        ? 20_000_000
        : ovr >= 79
          ? 12_000_000
          : ovr >= 76
            ? 7_000_000
            : ovr >= 73
              ? 3_500_000
              : 0;
  return Math.round(
    Math.min(CONTRACT_RULES.releaseClauseCap, Math.max(Math.max(0, value) * factor, floor)),
  );
}
