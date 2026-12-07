import { describe, expect, it } from "vitest";
import type { Player } from "@/data/players";
import { answerMailboxMessage, classifyFreeformMessage, createEmptyMailbox, ensureMailboxConversation, opportunityCountFromRoll, opportunityTargetCount, remainingMessagesBetweenMatches, releasePendingMailboxResolutions, resolveMailboxPromises, sendFreeformMailboxMessage } from "../mailbox";
import { SATISFACTION_CONFIG } from "../satisfaction";

function player(id: string): Player {
  return { id, name: id, rating: 75, potential: 82, age: 20, positions: ["MC"], teamId: "T" } as unknown as Player;
}

const fixture = { id: "fixture-1", date: "2026-10-08", competition: "league", league: "ESP1", matchday: 5, homeId: "T", awayId: "OPP" } as never;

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
    expect(result.playerMessage?.text).toContain("tu rendimiento");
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
    expect(result.playerMessage?.text).toContain("no te haya gustado");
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
    expect(result.playerMessage?.text).toContain("próximo partido");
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
    expect(result.playerMessage?.text).toContain("no me ha gustado nada");
  });

  it("only classifies explicit requests for playing time as playing-time messages", () => {
    expect(classifyFreeformMessage("Quiero hablar de tus minutos")).toBe("playing_time");
    expect(classifyFreeformMessage("Espero que juegues bien mañana")).toBe("encouragement");
  });

  it("allows repeated user messages without the incoming-message cooldown", () => {
    const p = player("p");
    const first = sendFreeformMailboxMessage(createEmptyMailbox(), p, "Buen trabajo.", "2026-10-01");
    const second = sendFreeformMailboxMessage(first.state, p, "Quiero hablar de tus minutos.", "2026-10-01");
    expect(second.applied).toBe(true);
    expect(second.state.conversations[0]?.messages).toHaveLength(4);
  });
});

describe("mailbox promises", () => {
  it("creates a pending promise from the quick reply", () => {
    const p = player("p");
    const base = createEmptyMailbox();
    const message = {
      id: "m1", playerId: p.id, sender: "player" as const, kind: "opportunity" as const,
      text: "Míster, ¿puedo jugar?", date: "2026-10-01", read: true,
    };
    const result = answerMailboxMessage(base, p, message, "promise", "2026-10-01", fixture, new Map([["OPP", "Elche"]]));
    expect(result.promiseCreated?.status).toBe("pending");
    expect(result.promiseCreated?.fixtureId).toBe("fixture-1");
  });

  it("fulfills a promise when the player starts or gets significant minutes", () => {
    const p = player("p");
    const base = {
      ...createEmptyMailbox(),
      sequence: 1,
      promises: [{ id: "promise-1", playerId: "p", fixtureId: "fixture-1", fixtureDate: "2026-10-08", promisedAt: "2026-10-01", status: "pending" as const }],
    };
    const resolved = resolveMailboxPromises(base, "fixture-1", new Map([["p", { minutes: SATISFACTION_CONFIG.significantMinutes, started: false, available: true }]]), [p], "2026-10-08");
    expect(resolved.resolved[0]?.status).toBe("fulfilled");
    expect(resolved.moraleDeltas.p).toBe(SATISFACTION_CONFIG.mailboxPromiseSuccessBonus);
  });

  it("applies the strong penalty when a promised opportunity is missed", () => {
    const p = player("p");
    const base = {
      ...createEmptyMailbox(),
      promises: [{ id: "promise-1", playerId: "p", fixtureId: "fixture-1", fixtureDate: "2026-10-08", promisedAt: "2026-10-01", status: "pending" as const }],
    };
    const resolved = resolveMailboxPromises(base, "fixture-1", new Map([["p", { minutes: 12, started: false, available: true }]]), [p], "2026-10-08");
    expect(resolved.resolved[0]?.status).toBe("failed");
    expect(resolved.moraleDeltas.p).toBe(SATISFACTION_CONFIG.mailboxPromiseFailurePenalty);
  });
  it("does not allow a second manager response until the player writes again", () => {
    const p = player("p");
    const base = {
      ...createEmptyMailbox(),
      conversations: [{
        playerId: p.id,
        updatedAt: "2026-10-01",
        unreadCount: 0,
        messages: [
          { id: "m1", playerId: p.id, sender: "player" as const, kind: "opportunity" as const, text: "Míster, necesito minutos.", date: "2026-10-01", read: true },
          { id: "m2", playerId: p.id, sender: "manager" as const, kind: "positive" as const, text: "Hablamos después.", date: "2026-10-01", read: true },
        ],
        lastKind: "positive" as const,
      }],
    };
    const result = answerMailboxMessage(base, p, base.conversations[0].messages[0], "no", "2026-10-01", undefined);
    expect(result.applied).toBe(false);
    expect(result.state.conversations[0]?.messages).toHaveLength(2);
    expect(result.moraleDelta).toBe(0);
  });

  it("does not count the player's automatic reaction to a freeform manager message against the mailbox cap", () => {
    const base = {
      ...createEmptyMailbox(),
      conversations: [{
        playerId: "p",
        updatedAt: "2026-10-04",
        unreadCount: 0,
        messages: [{
          id: "reaction",
          playerId: "p",
          sender: "player" as const,
          kind: "custom" as const,
          text: "Gracias por decírmelo.",
          date: "2026-10-04",
          read: true,
          requiresResponse: false,
        }],
      }],
    };
    const matches = [
      { id: "m1", date: "2026-10-01", competition: "league", league: "ESP1", matchday: 4, homeId: "T", awayId: "OPP1" },
      { id: "m2", date: "2026-10-08", competition: "league", league: "ESP1", matchday: 5, homeId: "OPP2", awayId: "T" },
    ] as never;
    expect(remainingMessagesBetweenMatches(base, matches, "T", "2026-10-07")).toBe(2);
  });

  it("limits incoming player messages to two between two user matches", () => {
    const base = createEmptyMailbox();
    const matches = [
      { id: "m1", date: "2026-10-01", competition: "league", league: "ESP1", matchday: 4, homeId: "T", awayId: "OPP1" },
      { id: "m2", date: "2026-10-08", competition: "league", league: "ESP1", matchday: 5, homeId: "OPP2", awayId: "T" },
    ] as never;
    const withTwo = {
      ...base,
      conversations: [
        {
          playerId: "p", updatedAt: "2026-10-07", unreadCount: 2,
          messages: [
            { id: "1", playerId: "p", sender: "player" as const, kind: "opportunity" as const, text: "uno", date: "2026-10-02", read: false },
            { id: "2", playerId: "p", sender: "player" as const, kind: "complaint" as const, text: "dos", date: "2026-10-04", read: false },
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
      conversations: [{
        playerId: p.id, updatedAt: "2026-10-06", unreadCount: 0,
        messages: [
          { id: "a", playerId: p.id, sender: "player" as const, kind: "complaint" as const, text: "uno", date: "2026-10-02", read: true },
          { id: "b", playerId: p.id, sender: "player" as const, kind: "positive" as const, text: "dos", date: "2026-10-03", read: true },
        ],
      }],
      promises: [{ id: "promise-1", playerId: p.id, fixtureId: "fixture-1", fixtureDate: "2026-10-08", promisedAt: "2026-10-01", status: "failed" as const, resolutionPending: true }],
    };
    const released = releasePendingMailboxResolutions(base, [p], "2026-10-08", [fixture], "T");
    expect(released.messages).toHaveLength(1);
    expect(released.messages[0]?.kind).toBe("promise_failure");
  });

  it("classifies a great promised performance separately from a poor one", () => {
    const p = player("p");
    const base = {
      ...createEmptyMailbox(),
      promises: [{ id: "promise-1", playerId: p.id, fixtureId: "fixture-1", fixtureDate: "2026-10-08", promisedAt: "2026-10-01", status: "pending" as const }],
    };
    const great = resolveMailboxPromises(base, "fixture-1", new Map([[p.id, { minutes: 90, started: true, available: true, rating: 8.4, isMvp: true }]]), [p], "2026-10-08");
    expect(great.resolved[0]?.resolutionPerformance).toBe("great");
    const poorBase = {
      ...base,
      promises: [{ id: "promise-2", playerId: p.id, fixtureId: "fixture-1", fixtureDate: "2026-10-08", promisedAt: "2026-10-01", status: "pending" as const }],
    };
    const poor = resolveMailboxPromises(poorBase, "fixture-1", new Map([[p.id, { minutes: 90, started: true, available: true, rating: 5.2 }]]), [p], "2026-10-08");
    expect(poor.resolved[0]?.resolutionPerformance).toBe("poor");
  });

});
