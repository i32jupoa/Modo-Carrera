/**
 * Parámetros centrales del balance táctico.
 * Ajustar aquí intensidades, riesgos y tolerancias sin tener que tocar la UI
 * ni el código de la simulación.
 */
export const TACTICS_BALANCE = {
  matchupBonus: 0.045,
  matchupPenalty: 0.045,
  maxMatchupSwing: 0.075,
  fit: {
    base: 35,
    qualityWeight: 0.65,
    min: 38,
    max: 97,
    poorThreshold: 66,
    goodThreshold: 84,
    poorPenaltyPerPoint: 0.0022,
    // Encaje muy pobre (<55): penalización cuadrática extra. Un once lento
    // en gegenpress (fit ~48) debe rendir peor que el mismo once en un
    // sistema neutro; con la penalización lineal sola seguía creando más.
    severeThreshold: 55,
    severeQuadratic: 0.0016,
    goodBonusPerPoint: 0.0011,
  },
  lateGame: {
    gegenpressFadeMinute: 64,
    gegenpressLowEnergy: 61,
    gegenpressFade: 0.72,
    highPressFadeMinute: 69,
    highPressLowEnergy: 58,
    highPressFade: 0.78,
    trailingIntensityMinute: 72,
    trailingIntensity: 1.08,
    leadingCloseOutMinute: 68,
  },
  bounds: {
    attack: [0.88, 1.13] as const,
    defense: [0.88, 1.13] as const,
    stamina: [0.88, 1.24] as const,
    possession: [0.84, 1.16] as const,
    chanceCreation: [0.86, 1.16] as const,
    risk: [0.78, 1.28] as const,
    discipline: [0.75, 1.35] as const,
  },
  gameStyles: {
    balanced: { possession: 1, stamina: 1, counterThreat: 0, crossThreat: 0, throughThreat: 0, centralThreat: 0, longBallThreat: 0, defensiveRisk: 1, chanceCreation: 1 },
    possession: { possession: 1.055, stamina: 1.012, counterThreat: -0.015, crossThreat: 0, throughThreat: 0, centralThreat: 0.045, longBallThreat: -0.035, defensiveRisk: 1, chanceCreation: 1 },
    counter: { possession: 0.96, stamina: 1.025, counterThreat: 0.105, crossThreat: 0, throughThreat: 0.075, centralThreat: 0, longBallThreat: 0, defensiveRisk: 1.025, chanceCreation: 1 },
    wide: { possession: 0.985, stamina: 1.018, counterThreat: 0, crossThreat: 0.13, throughThreat: 0, centralThreat: -0.035, longBallThreat: 0, defensiveRisk: 1.018, chanceCreation: 1 },
    direct: { possession: 0.94, stamina: 1.01, counterThreat: 0, crossThreat: 0, throughThreat: 0.035, centralThreat: 0, longBallThreat: 0.15, defensiveRisk: 1, chanceCreation: 1.015 },
  },
  systems: {
    gegenpress: {
      attack: 1.045, defense: 1.005, stamina: 1.155, possession: 0.98,
      chanceCreation: 1.045, defensiveRisk: 1.095, foulRisk: 1.13,
      highRecoveries: 0.30, counterThreat: 0.04, crossThreat: 0.00,
      throughThreat: 0.04, setPieceThreat: 0.00, centralThreat: 0.02,
      longBallThreat: -0.03, injuryRisk: 1.12,
    },
    possession: {
      attack: 1.00, defense: 1.00, stamina: 1.00, possession: 1.00,
      chanceCreation: 1.00, defensiveRisk: 1.00, foulRisk: 1.00,
      highRecoveries: 0.035, counterThreat: 0.00, crossThreat: 0.00,
      throughThreat: 0.01, setPieceThreat: 0.00, centralThreat: 0.01,
      longBallThreat: 0.00, injuryRisk: 1.00,
    },
    low_block_counter: {
      attack: 0.975, defense: 1.085, stamina: 0.955, possession: 0.90,
      chanceCreation: 0.925, defensiveRisk: 0.82, foulRisk: 0.94,
      highRecoveries: 0.01, counterThreat: 0.15, crossThreat: -0.035,
      throughThreat: 0.055, setPieceThreat: 0.01, centralThreat: -0.04,
      longBallThreat: 0.025, injuryRisk: 0.94,
    },
    vertical_transition: {
      attack: 1.015, defense: 1.035, stamina: 1.025, possession: 0.92,
      chanceCreation: 1.055, defensiveRisk: 0.94, foulRisk: 0.985,
      highRecoveries: 0.015, counterThreat: 0.22, crossThreat: 0.015,
      throughThreat: 0.18, setPieceThreat: 0.00, centralThreat: 0.025,
      longBallThreat: 0.09, injuryRisk: 1.015,
    },
    wing_play: {
      attack: 1.025, defense: 0.99, stamina: 1.055, possession: 0.99,
      chanceCreation: 1.075, defensiveRisk: 1.035, foulRisk: 1.00,
      highRecoveries: 0.04, counterThreat: 0.03, crossThreat: 0.28,
      throughThreat: 0.02, setPieceThreat: 0.02, centralThreat: -0.04,
      longBallThreat: 0.02, injuryRisk: 1.04,
    },
    direct_play: {
      attack: 1.015, defense: 0.995, stamina: 1.025, possession: 0.91,
      chanceCreation: 1.045, defensiveRisk: 1.075, foulRisk: 1.015,
      highRecoveries: 0.02, counterThreat: 0.08, crossThreat: 0.08,
      throughThreat: 0.12, setPieceThreat: 0.02, centralThreat: -0.02,
      longBallThreat: 0.30, injuryRisk: 1.025,
    },
    mid_block_press: {
      attack: 1.005, defense: 1.015, stamina: 1.055, possession: 0.985,
      chanceCreation: 1.015, defensiveRisk: 1.025, foulRisk: 1.065,
      highRecoveries: 0.19, counterThreat: 0.025, crossThreat: 0.00,
      throughThreat: 0.025, setPieceThreat: 0.00, centralThreat: 0.015,
      longBallThreat: -0.025, injuryRisk: 1.045,
    },
    build_up: {
      attack: 1.005, defense: 1.00, stamina: 1.01, possession: 1.065,
      chanceCreation: 1.015, defensiveRisk: 1.045, foulRisk: 0.985,
      highRecoveries: 0.035, counterThreat: -0.015, crossThreat: -0.015,
      throughThreat: 0.025, setPieceThreat: 0.00, centralThreat: 0.055,
      longBallThreat: -0.07, injuryRisk: 1.015,
    },
    offside_trap: {
      attack: 1.00, defense: 1.045, stamina: 1.075, possession: 1.00,
      chanceCreation: 1.00, defensiveRisk: 1.14, foulRisk: 1.025,
      highRecoveries: 0.13, counterThreat: -0.02, crossThreat: -0.01,
      throughThreat: -0.02, setPieceThreat: 0.00, centralThreat: 0.00,
      longBallThreat: -0.08, injuryRisk: 1.04,
    },
    inside_overload: {
      attack: 1.04, defense: 0.99, stamina: 1.025, possession: 1.035,
      chanceCreation: 1.075, defensiveRisk: 1.055, foulRisk: 1.01,
      highRecoveries: 0.04, counterThreat: 0.02, crossThreat: -0.10,
      throughThreat: 0.10, setPieceThreat: 0.00, centralThreat: 0.24,
      longBallThreat: -0.02, injuryRisk: 1.015,
    },
    set_piece: {
      attack: 0.99, defense: 1.005, stamina: 0.99, possession: 0.985,
      chanceCreation: 1.015, defensiveRisk: 1.00, foulRisk: 1.04,
      highRecoveries: 0.01, counterThreat: 0.00, crossThreat: 0.08,
      throughThreat: 0.00, setPieceThreat: 0.34, centralThreat: 0.01,
      longBallThreat: 0.02, injuryRisk: 0.99,
    },
    close_out: {
      attack: 0.985, defense: 1.055, stamina: 0.98, possession: 0.97,
      chanceCreation: 0.965, defensiveRisk: 0.90, foulRisk: 0.96,
      highRecoveries: 0.015, counterThreat: 0.005, crossThreat: -0.01,
      throughThreat: -0.025, setPieceThreat: 0.00, centralThreat: -0.025,
      longBallThreat: 0.00, injuryRisk: 0.97,
    },
  },
} as const;
