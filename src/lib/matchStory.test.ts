import { describe, expect, it } from "vitest";
import {
  buildMatchFinalStory,
  buildMatchHalftimeStory,
  buildMatchPreviewStory,
  type MatchPreviewStoryInput,
} from "@/lib/matchStory";

const HOME = "Equipo Alfa";
const AWAY = "Equipo Beta";

describe("previo narrativo", () => {
  it("produce plan, riesgo, jugador a vigilar y clave desde datos reales", () => {
    const story = buildMatchPreviewStory({
      home: {
        name: HOME,
        formation: "4-3-3",
        strength: 78,
        form: ["W", "W", "D", "W", "L"],
        players: [{ name: "Extremo Propio", position: "ED", overall: 82 }],
      },
      away: {
        name: AWAY,
        formation: "4-4-2",
        strength: 84,
        form: ["W", "W", "W", "D", "W"],
        players: [
          { name: "Delantero Rival", position: "DC", overall: 89, goals: 14, assists: 5 },
          { name: "Medio Rival", position: "MC", overall: 80 },
        ],
      },
      userSide: "home",
      competitionName: "Liga de prueba",
    });

    expect(story.likelyPlan.body).toContain("4-3-3");
    expect(story.likelyPlan.body).toContain("4-4-2");
    expect(story.playerToWatch?.title).toBe("Delantero Rival");
    expect(story.playerToWatch?.body).toContain("14 goles y 5 asistencias");
    expect(story.mainRisk.body).toContain("Delantero Rival");
    expect(story.keyBattle.title).toContain("4-3-3");
    expect(story.subheadline).toContain("Liga de prueba");
    expect(story.blocks).toHaveLength(4);
  });

  it("no filtra spoilers aunque se le cuelen resultado y eventos", () => {
    const input = {
      home: { name: HOME, strength: 80 },
      away: { name: AWAY, strength: 79 },
      userSide: "home",
      // Campos ajenos a la API: el previo debe ignorarlos por completo.
      result: { homeGoals: 0, awayGoals: 5 },
      events: [{ minute: 3, type: "goal", team: "away", scorerName: "Goleador Secreto" }],
    } as unknown as MatchPreviewStoryInput;
    const story = buildMatchPreviewStory(input);
    const text = JSON.stringify(story);
    expect(text).not.toContain("Goleador Secreto");
    expect(text).not.toContain("0–5");
    expect(text).not.toMatch(/ganará|vencerá|perderá/);
  });

  it("sin jugadores pasados no inventa un jugador a vigilar ni un dibujo", () => {
    const story = buildMatchPreviewStory({
      home: { name: HOME },
      away: { name: AWAY },
    });
    expect(story.playerToWatch).toBeNull();
    expect(story.blocks).toHaveLength(3);
    expect(JSON.stringify(story)).not.toMatch(/\d-\d-\d/);
  });
});

describe("descanso narrativo", () => {
  it("ganando: dice qué funcionó y recomienda no tocar o proteger", () => {
    const story = buildMatchHalftimeStory({
      homeName: HOME,
      awayName: AWAY,
      homeScore: 1,
      awayScore: 0,
      userSide: "home",
      stats: {
        home: { possession: 61, shotsOnTarget: 4, xg: 1.2 },
        away: { possession: 39, shotsOnTarget: 1, xg: 0.3 },
      },
      events: [{ minute: 23, type: "goal", team: "home", scorerName: "Extremo Propio" }],
      players: [
        { name: "Extremo Propio", energy: 84 },
        { name: "Medio Propio", energy: 88 },
      ],
    });
    expect(story.headline).toContain("por delante");
    expect(story.worked.body).toContain("Extremo Propio");
    expect(story.energy.level).toBe("alta");
    expect(story.recommendation.action).toBe("keep-plan");
  });

  it("perdiendo por dos con cansancio: duele el marcador y pide cambios ya", () => {
    const story = buildMatchHalftimeStory({
      homeName: HOME,
      awayName: AWAY,
      homeScore: 0,
      awayScore: 2,
      userSide: "home",
      stats: {
        home: { possession: 38, shotsOnTarget: 1, xg: 0.4 },
        away: { possession: 62, shotsOnTarget: 5, xg: 1.6 },
      },
      players: [
        { name: "Lateral Cansado", energy: 52 },
        { name: "Medio Cansado", energy: 58 },
        { name: "Central Fresco", energy: 90 },
      ],
    });
    expect(story.headline).toContain("por detrás");
    expect(story.hurts.title).toContain("marcador");
    expect(story.energy.tiredPlayers).toEqual(["Lateral Cansado", "Medio Cansado"]);
    expect(story.recommendation.action).toBe("substitution");
    expect(story.recommendation.body).toContain("Lateral Cansado");
  });

  it("perspectiva visitante, energía desconocida y sin spoilers del 2º tiempo", () => {
    const story = buildMatchHalftimeStory({
      homeName: HOME,
      awayName: AWAY,
      homeScore: 1,
      awayScore: 1,
      minute: 45,
      userSide: "away",
      events: [
        { minute: 10, type: "goal", team: "home", scorerName: "Gol Local" },
        { minute: 40, type: "goal", team: "away", scorerName: "Gol Visitante" },
        // Evento futuro pre-simulado: no debe aparecer en el descanso.
        { minute: 88, type: "goal", team: "home", scorerName: "Gol Futuro Secreto" },
      ],
    });
    expect(story.perspective).toBe("away");
    expect(story.energy.level).toBe("desconocida");
    expect(story.energy.average).toBeNull();
    expect(JSON.stringify(story)).not.toContain("Gol Futuro Secreto");
  });

  it("expulsión propia: es lo que duele y pide reordenar", () => {
    const story = buildMatchHalftimeStory({
      homeName: HOME,
      awayName: AWAY,
      homeScore: 0,
      awayScore: 0,
      userSide: "home",
      events: [
        {
          minute: 31,
          type: "card",
          cardType: "red",
          team: "home",
          playerName: "Central Expulsado",
        },
      ],
    });
    expect(story.hurts.body).toContain("Central Expulsado");
    expect(story.recommendation.action).toBe("tactics");
  });
});

describe("final narrativo", () => {
  it("victoria con remontada y gol tardío", () => {
    const story = buildMatchFinalStory({
      homeName: HOME,
      awayName: AWAY,
      homeScore: 2,
      awayScore: 1,
      userSide: "home",
      events: [
        { minute: 18, type: "goal", team: "away", scorerName: "Delantero Rival" },
        {
          minute: 57,
          type: "goal",
          team: "home",
          scorerName: "Extremo Propio",
          assistName: "Medio Propio",
        },
        { minute: 89, type: "goal", team: "home", scorerName: "Extremo Propio" },
      ],
      ratings: [
        { name: "Extremo Propio", team: "home", rating: 8.7, goals: 2 },
        { name: "Delantero Rival", team: "away", rating: 7.4, goals: 1 },
      ],
      orders: [
        {
          label: "Volcarse por bandas",
          minute: 70,
          untilMinute: 82,
          summary: "generó dos ocasiones claras y el gol del empate llegó en esa ventana",
          outcome: "positive",
        },
      ],
    });
    expect(story.winner).toBe("home");
    expect(story.userOutcome).toBe("victoria");
    expect(story.headline).toContain("Remontada agónica");
    expect(story.decisiveMoment?.body).toContain("89'");
    expect(story.keys).toHaveLength(3);
    expect(story.keys.map((k) => k.id)).toContain("key-comeback");
    expect(story.bestPlayer?.title).toBe("Extremo Propio");
    expect(story.ordersEffect?.body).toContain("Volcarse por bandas");
    expect(story.ordersEffect?.tone).toBe("positive");
  });

  it("derrota del usuario con gol tardío en contra", () => {
    const story = buildMatchFinalStory({
      homeName: HOME,
      awayName: AWAY,
      homeScore: 0,
      awayScore: 1,
      userSide: "home",
      events: [{ minute: 90, type: "goal", team: "away", scorerName: "Delantero Rival" }],
    });
    expect(story.userOutcome).toBe("derrota");
    expect(story.headline).toContain("90'");
    expect(story.keys).toHaveLength(3);
    expect(story.bestPlayer).toBeNull();
    expect(story.ordersEffect).toBeNull();
  });

  it("empate sin goles: tres claves y ningún momento inventado", () => {
    const story = buildMatchFinalStory({
      homeName: HOME,
      awayName: AWAY,
      homeScore: 0,
      awayScore: 0,
      userSide: "away",
    });
    expect(story.winner).toBe("draw");
    expect(story.userOutcome).toBe("empate");
    expect(story.headline).toContain("Sin goles");
    expect(story.keys).toHaveLength(3);
    expect(new Set(story.keys.map((k) => k.id)).size).toBe(3);
    expect(story.decisiveMoment).toBeNull();
    expect(story.bestPlayer).toBeNull();
    expect(story.ordersEffect).toBeNull();
  });

  it("empate con rescate tardío", () => {
    const story = buildMatchFinalStory({
      homeName: HOME,
      awayName: AWAY,
      homeScore: 1,
      awayScore: 1,
      events: [
        { minute: 30, type: "goal", team: "away", scorerName: "Delantero Rival" },
        { minute: 87, type: "goal", team: "home", scorerName: "Central Propio" },
      ],
    });
    expect(story.headline).toContain("rescata el empate");
    expect(story.decisiveMoment?.body).toContain("Central Propio");
    expect(story.userOutcome).toBeNull();
  });

  it("sin eventos no inventa goleadores ni minutos", () => {
    const story = buildMatchFinalStory({
      homeName: HOME,
      awayName: AWAY,
      homeScore: 3,
      awayScore: 1,
      userSide: "home",
    });
    expect(story.decisiveMoment).toBeNull();
    expect(story.keys).toHaveLength(3);
    expect(JSON.stringify(story)).not.toMatch(/\d+'/);
  });

  it("penaltis: ganador de la tanda y momento decisivo", () => {
    const story = buildMatchFinalStory({
      homeName: HOME,
      awayName: AWAY,
      homeScore: 1,
      awayScore: 1,
      userSide: "away",
      extraTime: true,
      penalties: { home: 3, away: 5 },
      events: [
        { minute: 20, type: "goal", team: "home", scorerName: "Extremo Propio" },
        { minute: 75, type: "goal", team: "away", scorerName: "Delantero Rival" },
      ],
    });
    expect(story.winner).toBe("away");
    expect(story.userOutcome).toBe("victoria");
    expect(story.headline).toContain("tanda");
    expect(story.decisiveMoment?.title).toContain("penaltis");
    expect(story.subheadline).toContain("penaltis 3–5");
  });

  it("orden sin efecto registrado: lo dice en vez de inventarlo", () => {
    const story = buildMatchFinalStory({
      homeName: HOME,
      awayName: AWAY,
      homeScore: 1,
      awayScore: 0,
      orders: [{ label: "Cerrar el partido", minute: 78 }],
    });
    expect(story.ordersEffect?.body).toContain("sin registro de su efecto");
  });
});
