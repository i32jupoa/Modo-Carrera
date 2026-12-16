import { describe, expect, it } from "vitest";
import type { Player } from "@/data/players";
import {
  answerMailboxMessage,
  classifyFreeformMessage,
  createEmptyMailbox,
  ensureMailboxConversation,
  opportunityCountFromRoll,
  opportunityTargetCount,
  remainingMessagesBetweenMatches,
  releasePendingMailboxResolutions,
  resolveMailboxPromises,
  sendFreeformMailboxMessage,
} from "../mailbox";
import { SATISFACTION_CONFIG } from "../satisfaction";

function player(id: string): Player {
  return {
    id,
    name: id,
    rating: 75,
    potential: 82,
    age: 20,
    positions: ["MC"],
    teamId: "T",
  } as unknown as Player;
}

const fixture = {
  id: "fixture-1",
  date: "2026-10-08",
  competition: "league",
  league: "ESP1",
  matchday: 5,
  homeId: "T",
  awayId: "OPP",
} as never;

describe("freeform manager messages", () => {
  it("opens a conversation before the player has sent the first message", () => {
    const opened = ensureMailboxConversation(createEmptyMailbox(), "p", "2026-10-01");
    expect(opened.conversations).toEqual([
      { playerId: "p", updatedAt: "2026-10-01", unreadCount: 0, messages: [] },
    ]);
  });

  it("responds to praise with a relevant reply and a morale boost", () => {
    const p = player("p");
    const result = sendFreeformMailboxMessage(
      createEmptyMailbox(),
      p,
      "Estoy muy contento con tu rendimiento, sigue así.",
      "2026-10-01",
      35,
    );
    expect(result.applied).toBe(true);
    expect(result.intent).toBe("praise");
    expect(result.moraleDelta).toBe(3);
    expect(result.managerMessage?.text).toContain("Estoy muy contento");
    expect(result.playerMessage?.text).toMatch(
      /gracias|confianza|apoyo|rendimiento|nivel|trabajando|seguir apretando/i,
    );
    expect(result.playerMessage?.requiresResponse).toBe(false);
    expect(result.state.conversations[0]?.unreadCount).toBe(0);
  });

  it("makes critical messages reduce morale and produces a related response", () => {
    const result = sendFreeformMailboxMessage(
      createEmptyMailbox(),
      player("p"),
      "No estoy contento con tu rendimiento; debes mejorar.",
      "2026-10-01",
    );
    expect(result.intent).toBe("criticism");
    expect(result.moraleDelta).toBe(-4);
    expect(result.playerMessage?.text).toMatch(
      /enfadado|nivel|excusa|cr.tica|mal partido|mejorar/i,
    );
    expect(classifyFreeformMessage("Quiero que te quedes, cuento contigo")).toBe("trust");
    expect(classifyFreeformMessage("No quiero que salgas del equipo")).toBe("trust");
    expect(classifyFreeformMessage("Quiero que salgas del equipo")).toBe("transfer");
    expect(classifyFreeformMessage("Hablemos de una posible cesión")).toBe("transfer");
  });

  it("understands encouragement about the next match instead of treating it as a minutes request", () => {
    const result = sendFreeformMailboxMessage(
      createEmptyMailbox(),
      player("p"),
      "Hola Vini, espero que juegues bien el siguiente partido, te necesitamos",
      "2026-10-01",
    );
    expect(result.intent).toBe("encouragement");
    expect(result.moraleDelta).toBe(3);
    expect(result.playerMessage?.text).toMatch(
      /próximo partido|siguiente partido|siguiente encuentro|competir|ayudar al equipo/i,
    );
  });

  it("recognizes direct insults and responds with displeasure", () => {
    const result = sendFreeformMailboxMessage(
      createEmptyMailbox(),
      player("p"),
      "Gilipollas",
      "2026-10-01",
    );
    expect(result.intent).toBe("insult");
    expect(result.moraleDelta).toBe(-8);
    expect(result.playerMessage?.text).toMatch(/molestado|sentado bien|respeto|insultos/i);
  });

  it("responds naturally to the exact casual messages from the chat report", () => {
    const p = player("harry");
    const date = "2026-10-01";

    const greeting = sendFreeformMailboxMessage(createEmptyMailbox(), p, "hola harry", date);
    expect(greeting.intent).toBe("greeting");
    expect(greeting.playerMessage?.text).toMatch(/Hola|Buenas|Hombre/i);
    expect(greeting.playerMessage?.text).not.toContain("Dime qué querías comentar");

    const compliment = sendFreeformMailboxMessage(
      createEmptyMailbox(),
      p,
      "no queria comentarte nada, solo decirte que eres muy guapo",
      date,
    );
    expect(compliment.intent).toBe("compliment");
    expect(compliment.moraleDelta).toBe(2);
    expect(compliment.playerMessage?.text).toMatch(
      /cumplido|sonrisa|alegrad|gracias|cariño|motivos|buen rollo|comentario|colorado/i,
    );

    const wellbeing = sendFreeformMailboxMessage(
      createEmptyMailbox(),
      p,
      "harry espero que estes bien para el partido que viene",
      date,
    );
    expect(wellbeing.intent).toBe("wellbeing");
    expect(wellbeing.playerMessage?.text).toMatch(
      /próximo partido|siguiente encuentro|partido que viene/i,
    );

    const insult = sendFreeformMailboxMessage(createEmptyMailbox(), p, "tu puta madre harry", date);
    expect(insult.intent).toBe("insult");
    expect(insult.playerMessage?.text).toMatch(/molestado|sentado bien|respeto|insultos/i);

    const shortGreeting = sendFreeformMailboxMessage(createEmptyMailbox(), p, "hola", date);
    expect(shortGreeting.intent).toBe("greeting");
  });

  it("understands the Dayot conversation and keeps context for follow-up questions", () => {
    const p = player("dayot");
    const first = sendFreeformMailboxMessage(
      createEmptyMailbox(),
      p,
      "te quiero a tope para el siguiente partido",
      "2026-10-01",
    );
    expect(first.intent).toBe("encouragement");
    expect(first.playerMessage?.text).toMatch(
      /próximo partido|siguiente partido|siguiente encuentro/i,
    );

    const followUp = sendFreeformMailboxMessage(first.state, p, "que dices?", "2026-10-01");
    expect(followUp.intent).toBe("question");
    expect(followUp.playerMessage?.text).toMatch(
      /próximo partido|siguiente partido|próximo encuentro|siguiente encuentro|prepararme|dar el máximo/i,
    );

    const insult = sendFreeformMailboxMessage(first.state, p, "eres muy tonto", "2026-10-01");
    expect(insult.intent).toBe("insult");
    const responseToInsult = sendFreeformMailboxMessage(
      insult.state,
      p,
      "que dices?",
      "2026-10-01",
    );
    expect(responseToInsult.playerMessage?.text).toMatch(/insult|molestado|respeto|hablado/i);
  });

  it("recognizes casual insults, ordinary questions and genuinely garbled text", () => {
    expect(classifyFreeformMessage("eres muy tonto")).toBe("insult");
    expect(classifyFreeformMessage("¿Qué dices?")).toBe("question");
    expect(classifyFreeformMessage("jbqiuvqwovbqiwpfnionlfmcqeonv")).toBe("unintelligible");
    expect(classifyFreeformMessage("mañana vamos a ganar, vamos con todo")).toBe("encouragement");
  });

  it("does not mistake a coherent unfamiliar sentence for gibberish", () => {
    expect(
      classifyFreeformMessage(
        "Mañana quiero hablar contigo sobre algo que ha pasado en el vestuario",
      ),
    ).toBe("conversation");
  });

  it("only classifies explicit requests for playing time as playing-time messages", () => {
    expect(classifyFreeformMessage("Quiero hablar de tus minutos")).toBe("playing_time");
    expect(classifyFreeformMessage("Espero que juegues bien mañana")).toBe("encouragement");
  });

  it("answers player-specific position and next-match questions from the player's actual profile", () => {
    const p = {
      ...player("gavi"),
      name: "Gavi",
      positions: ["MC", "MCO"] as never,
      age: 22,
      rating: 85,
    } as Player;
    const position = sendFreeformMailboxMessage(
      createEmptyMailbox(),
      p,
      "que posicion eres?",
      "2026-10-01",
    );
    expect(position.intent).toBe("question");
    expect(position.playerMessage?.text).toMatch(/mediocentro|mediocentro ofensivo/i);
    expect(position.playerMessage?.text).not.toMatch(/dame un poco mas de contexto|te escucho/i);

    const availability = sendFreeformMailboxMessage(
      createEmptyMailbox(),
      p,
      "crees que podrias jugar el siguiente partido de mi?",
      "2026-10-01",
    );
    expect(availability.playerMessage?.text).toMatch(/preparado|disponible|competir|convocatoria/i);
  });

  it("treats a football performance insult as criticism rather than a personal insult", () => {
    expect(classifyFreeformMessage("Gavi eres mailisimo")).toBe("criticism");
    expect(classifyFreeformMessage("hola tonto")).toBe("insult");
    expect(classifyFreeformMessage("pues jodete")).toBe("insult");
  });

  it("understands position assignments, position preferences, colloquial typos, teasing, match praise and red-card questions", () => {
    const gavi = {
      ...player("gavi"),
      name: "Gavi",
      positions: ["MC", "MCD", "MI", "MCO"] as never,
    } as Player;

    const assignment = sendFreeformMailboxMessage(
      createEmptyMailbox(),
      gavi,
      "te importaria salir de mi el partido que viene?",
      "2026-10-01",
    );
    expect(assignment.intent).toBe("question");
    expect(assignment.playerMessage?.text).toMatch(/medio izquierdo|MI/);
    expect(assignment.playerMessage?.text).toMatch(/no me importaría|claro|por supuesto/i);
    expect(assignment.playerMessage?.text).not.toMatch(/^Sí,/i);
    expect(assignment.playerMessage?.text).not.toMatch(/te escucho|dame mas contexto/i);

    const preference = sendFreeformMailboxMessage(
      createEmptyMailbox(),
      gavi,
      "prefieres salir de mi o de mc",
      "2026-10-01",
    );
    expect(preference.intent).toBe("question");
    expect(preference.playerMessage?.text).toMatch(/MC \(mediocentro\)/);
    expect(preference.playerMessage?.text).toMatch(/MI \(medio izquierdo\)/);

    const synonymPreference = sendFreeformMailboxMessage(
      createEmptyMailbox(),
      gavi,
      "prefieres jugar de interior izquierdo o de mediocentro?",
      "2026-10-01",
    );
    expect(synonymPreference.playerMessage?.text).toMatch(/MI \(medio izquierdo\)/);
    expect(synonymPreference.playerMessage?.text).toMatch(/MC \(mediocentro\)/);

    const nextMatch = sendFreeformMailboxMessage(
      createEmptyMailbox(),
      gavi,
      "el siguienta partido lo quieres jugar?",
      "2026-10-01",
    );
    expect(nextMatch.playerMessage?.text).toMatch(
      /quiero jugar|listo|preparado|ganas de competir/i,
    );

    const appearance = sendFreeformMailboxMessage(
      createEmptyMailbox(),
      gavi,
      "eres muy feo",
      "2026-10-01",
    );
    expect(appearance.intent).toBe("insult");
    expect(appearance.playerMessage?.text).toMatch(/cara|modelo|gustos|juzga/i);

    const praise = sendFreeformMailboxMessage(
      createEmptyMailbox(),
      gavi,
      "enhorabuena por el partido de ayer",
      "2026-10-01",
    );
    expect(praise.intent).toBe("praise");
    expect(praise.playerMessage?.text).toMatch(/gracias|partido|encuentro/i);

    const discipline = sendFreeformMailboxMessage(
      createEmptyMailbox(),
      gavi,
      "por que sacaste una roja en el anterior partido?",
      "2026-10-01",
      70,
      {
        redCards: 1,
        recentMatch: {
          date: "2026-09-30",
          opponent: "Sevilla",
          played: true,
          redCard: { minute: 77, reason: "entrada muy dura" },
        },
      },
    );
    expect(discipline.playerMessage?.text).toMatch(/roja directa|minuto 77/i);
    expect(discipline.playerMessage?.text).toMatch(/Sevilla|entrada muy dura/i);
  });

  it("separates stay requests from transfer demands and answers salary questions directly", () => {
    expect(classifyFreeformMessage("No quiero que salgas del equipo")).toBe("trust");
    expect(classifyFreeformMessage("Quiero que salgas de titular")).toBe("tactics");
    expect(classifyFreeformMessage("Que te vayas del equipo, eres malisimo")).toBe("transfer");
    expect(classifyFreeformMessage("Que opinas de mi partido de ayer?")).toBe("question");

    const p = {
      ...player("gavi"),
      name: "Gavi",
      positions: ["MC", "MCD", "MI", "MCO"] as never,
    } as Player;
    const transfer = sendFreeformMailboxMessage(
      createEmptyMailbox(),
      p,
      "Que te vayas del equipo, eres malisimo",
      "2026-10-01",
    );
    expect(transfer.playerMessage?.text).toMatch(
      /quieres que salga|salga del club|prescindir|fuera del club|no me quieres en el equipo/i,
    );

    const salary = sendFreeformMailboxMessage(
      createEmptyMailbox(),
      p,
      "Quieres aumentar tu sueldo?",
      "2026-10-01",
    );
    expect(salary.intent).toBe("contract");
    expect(salary.playerMessage?.text).toMatch(/mejora|salario|sueldo|propuesta/i);
    expect(salary.playerMessage?.text).not.toMatch(
      /próximo partido|próximo encuentro|entrenamiento/i,
    );

    const future = sendFreeformMailboxMessage(
      createEmptyMailbox(),
      p,
      "Quieres salir de mi equipo?",
      "2026-10-01",
    );
    expect(future.playerMessage?.text).toMatch(/continuar aquí|seguir aportando|ganarme mi sitio/i);
  });

  it("does not invent the reason for a red card when the match report is unavailable", () => {
    const gavi = { ...player("gavi"), name: "Gavi" } as Player;
    const result = sendFreeformMailboxMessage(
      createEmptyMailbox(),
      gavi,
      "por que te expulsaron?",
      "2026-10-01",
      70,
      { redCards: 1 },
    );
    expect(result.playerMessage?.text).toMatch(/no tengo el acta|no tengo delante/i);
    expect(result.playerMessage?.text).not.toMatch(/minuto 77|entrada muy dura|conducta violenta/i);
  });

  it("allows repeated user messages without the incoming-message cooldown", () => {
    const p = player("p");
    const first = sendFreeformMailboxMessage(
      createEmptyMailbox(),
      p,
      "Buen trabajo.",
      "2026-10-01",
    );
    const second = sendFreeformMailboxMessage(
      first.state,
      p,
      "Quiero hablar de tus minutos.",
      "2026-10-01",
    );
    expect(second.applied).toBe(true);
    expect(second.state.conversations[0]?.messages).toHaveLength(4);
  });
});

describe("mailbox promises", () => {
  it("creates a pending promise from the quick reply", () => {
    const p = player("p");
    const message = {
      id: "m1",
      playerId: p.id,
      sender: "player" as const,
      kind: "opportunity" as const,
      text: "Míster, ¿puedo jugar?",
      date: "2026-10-01",
      read: true,
    };
    // El mensaje debe existir en la conversación: answerMailboxMessage
    // rechaza responder a mensajes que no son el último del jugador
    // (guard contra doble respuesta del entrenador).
    const base = {
      ...createEmptyMailbox(),
      conversations: [
        { playerId: p.id, updatedAt: "2026-10-01", unreadCount: 0, messages: [message] },
      ],
    };
    const result = answerMailboxMessage(
      base,
      p,
      message,
      "promise",
      "2026-10-01",
      fixture,
      new Map([["OPP", "Elche"]]),
    );
    expect(result.promiseCreated?.status).toBe("pending");
    expect(result.promiseCreated?.fixtureId).toBe("fixture-1");
  });

  it("fulfills a promise when the player starts or gets significant minutes", () => {
    const p = player("p");
    const base = {
      ...createEmptyMailbox(),
      sequence: 1,
      promises: [
        {
          id: "promise-1",
          playerId: "p",
          fixtureId: "fixture-1",
          fixtureDate: "2026-10-08",
          promisedAt: "2026-10-01",
          status: "pending" as const,
        },
      ],
    };
    const resolved = resolveMailboxPromises(
      base,
      "fixture-1",
      new Map([
        ["p", { minutes: SATISFACTION_CONFIG.significantMinutes, started: false, available: true }],
      ]),
      [p],
      "2026-10-08",
    );
    expect(resolved.resolved[0]?.status).toBe("fulfilled");
    expect(resolved.moraleDeltas.p).toBe(SATISFACTION_CONFIG.mailboxPromiseSuccessBonus);
  });

  it("applies the strong penalty when a promised opportunity is missed", () => {
    const p = player("p");
    const base = {
      ...createEmptyMailbox(),
      promises: [
        {
          id: "promise-1",
          playerId: "p",
          fixtureId: "fixture-1",
          fixtureDate: "2026-10-08",
          promisedAt: "2026-10-01",
          status: "pending" as const,
        },
      ],
    };
    const resolved = resolveMailboxPromises(
      base,
      "fixture-1",
      new Map([["p", { minutes: 12, started: false, available: true }]]),
      [p],
      "2026-10-08",
    );
    expect(resolved.resolved[0]?.status).toBe("failed");
    expect(resolved.moraleDeltas.p).toBe(SATISFACTION_CONFIG.mailboxPromiseFailurePenalty);
  });
  it("does not allow a second manager response until the player writes again", () => {
    const p = player("p");
    const base = {
      ...createEmptyMailbox(),
      conversations: [
        {
          playerId: p.id,
          updatedAt: "2026-10-01",
          unreadCount: 0,
          messages: [
            {
              id: "m1",
              playerId: p.id,
              sender: "player" as const,
              kind: "opportunity" as const,
              text: "Míster, necesito minutos.",
              date: "2026-10-01",
              read: true,
            },
            {
              id: "m2",
              playerId: p.id,
              sender: "manager" as const,
              kind: "positive" as const,
              text: "Hablamos después.",
              date: "2026-10-01",
              read: true,
            },
          ],
          lastKind: "positive" as const,
        },
      ],
    };
    const result = answerMailboxMessage(
      base,
      p,
      base.conversations[0].messages[0],
      "no",
      "2026-10-01",
      undefined,
    );
    expect(result.applied).toBe(false);
    expect(result.state.conversations[0]?.messages).toHaveLength(2);
    expect(result.moraleDelta).toBe(0);
  });

  it("does not count the player's automatic reaction to a freeform manager message against the mailbox cap", () => {
    const base = {
      ...createEmptyMailbox(),
      conversations: [
        {
          playerId: "p",
          updatedAt: "2026-10-04",
          unreadCount: 0,
          messages: [
            {
              id: "reaction",
              playerId: "p",
              sender: "player" as const,
              kind: "custom" as const,
              text: "Gracias por decírmelo.",
              date: "2026-10-04",
              read: true,
              requiresResponse: false,
            },
          ],
        },
      ],
    };
    const matches = [
      {
        id: "m1",
        date: "2026-10-01",
        competition: "league",
        league: "ESP1",
        matchday: 4,
        homeId: "T",
        awayId: "OPP1",
      },
      {
        id: "m2",
        date: "2026-10-08",
        competition: "league",
        league: "ESP1",
        matchday: 5,
        homeId: "OPP2",
        awayId: "T",
      },
    ] as never;
    expect(remainingMessagesBetweenMatches(base, matches, "T", "2026-10-07")).toBe(2);
  });

  it("limits incoming player messages to two between two user matches", () => {
    const base = createEmptyMailbox();
    const matches = [
      {
        id: "m1",
        date: "2026-10-01",
        competition: "league",
        league: "ESP1",
        matchday: 4,
        homeId: "T",
        awayId: "OPP1",
      },
      {
        id: "m2",
        date: "2026-10-08",
        competition: "league",
        league: "ESP1",
        matchday: 5,
        homeId: "OPP2",
        awayId: "T",
      },
    ] as never;
    const withTwo = {
      ...base,
      conversations: [
        {
          playerId: "p",
          updatedAt: "2026-10-07",
          unreadCount: 2,
          messages: [
            {
              id: "1",
              playerId: "p",
              sender: "player" as const,
              kind: "opportunity" as const,
              text: "uno",
              date: "2026-10-02",
              read: false,
            },
            {
              id: "2",
              playerId: "p",
              sender: "player" as const,
              kind: "complaint" as const,
              text: "dos",
              date: "2026-10-04",
              read: false,
            },
          ],
        },
      ],
    };
    expect(remainingMessagesBetweenMatches(withTwo, matches, "T", "2026-10-07")).toBe(0);
    expect(remainingMessagesBetweenMatches(withTwo, matches, "T", "2026-10-08")).toBe(0);
    expect(remainingMessagesBetweenMatches(base, matches, "T", "2026-10-07")).toBe(2);
  });

  it("uses the requested 70/20/10 opportunity distribution thresholds", () => {
    expect(opportunityCountFromRoll(0)).toBe(0);
    expect(opportunityCountFromRoll(69)).toBe(0);
    expect(opportunityCountFromRoll(70)).toBe(1);
    expect(opportunityCountFromRoll(89)).toBe(1);
    expect(opportunityCountFromRoll(90)).toBe(2);
    expect(opportunityCountFromRoll(99)).toBe(2);
  });

  it("always releases a pending promise resolution even when the normal mailbox cap is full", () => {
    const p = player("p");
    const base = {
      ...createEmptyMailbox(),
      conversations: [
        {
          playerId: p.id,
          updatedAt: "2026-10-06",
          unreadCount: 0,
          messages: [
            {
              id: "a",
              playerId: p.id,
              sender: "player" as const,
              kind: "complaint" as const,
              text: "uno",
              date: "2026-10-02",
              read: true,
            },
            {
              id: "b",
              playerId: p.id,
              sender: "player" as const,
              kind: "positive" as const,
              text: "dos",
              date: "2026-10-03",
              read: true,
            },
          ],
        },
      ],
      promises: [
        {
          id: "promise-1",
          playerId: p.id,
          fixtureId: "fixture-1",
          fixtureDate: "2026-10-08",
          promisedAt: "2026-10-01",
          status: "failed" as const,
          resolutionPending: true,
        },
      ],
    };
    const released = releasePendingMailboxResolutions(base, [p], "2026-10-08", [fixture], "T");
    expect(released.messages).toHaveLength(1);
    expect(released.messages[0]?.kind).toBe("promise_failure");
  });

  it("classifies a great promised performance separately from a poor one", () => {
    const p = player("p");
    const base = {
      ...createEmptyMailbox(),
      promises: [
        {
          id: "promise-1",
          playerId: p.id,
          fixtureId: "fixture-1",
          fixtureDate: "2026-10-08",
          promisedAt: "2026-10-01",
          status: "pending" as const,
        },
      ],
    };
    const great = resolveMailboxPromises(
      base,
      "fixture-1",
      new Map([[p.id, { minutes: 90, started: true, available: true, rating: 8.4, isMvp: true }]]),
      [p],
      "2026-10-08",
    );
    expect(great.resolved[0]?.resolutionPerformance).toBe("great");
    const poorBase = {
      ...base,
      promises: [
        {
          id: "promise-2",
          playerId: p.id,
          fixtureId: "fixture-1",
          fixtureDate: "2026-10-08",
          promisedAt: "2026-10-01",
          status: "pending" as const,
        },
      ],
    };
    const poor = resolveMailboxPromises(
      poorBase,
      "fixture-1",
      new Map([[p.id, { minutes: 90, started: true, available: true, rating: 5.2 }]]),
      [p],
      "2026-10-08",
    );
    expect(poor.resolved[0]?.resolutionPerformance).toBe("poor");
  });
});
