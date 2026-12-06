import { describe, expect, it } from "vitest";
import {
  answerMailboxMessage,
  createEmptyMailbox,
  getMailboxResponseOptions,
  type MailboxMessage,
  type MailboxPromise,
} from "@/lib/mailbox";
import type { Player } from "@/data/players";
import { buildTimeline, credibility, foldText, responseEffect } from "./chatUtils";

const message = (id: string, sender: "player" | "manager", date: string): MailboxMessage => ({
  id,
  sender,
  date,
  playerId: "p",
  kind: "opportunity",
  text: id,
  read: true,
});
const promise = (
  id: string,
  status: MailboxPromise["status"],
  promisedAt = "2026-09-01",
): MailboxPromise => ({
  id,
  status,
  promisedAt,
  playerId: "p",
  fixtureId: "f",
  fixtureDate: "2026-09-08",
});

describe("chat utils", () => {
  it("places each promise after the reply that created it", () => {
    const items = buildTimeline(
      [
        message("a", "player", "2026-09-01"),
        message("b", "manager", "2026-09-01"),
        message("c", "player", "2026-09-09"),
      ],
      [promise("x", "fulfilled"), promise("old", "failed", "2026-08-01")],
    );
    expect(items.map((i) => i.type)).toEqual([
      "day",
      "message",
      "message",
      "promise",
      "day",
      "message",
    ]);
  });

  it("ignores pending and skipped promises in the credibility figure", () => {
    const result = credibility([
      promise("1", "fulfilled"),
      promise("2", "failed"),
      promise("3", "pending"),
      promise("4", "skipped"),
    ]);
    expect(result).toMatchObject({ kept: 1, closed: 2, percent: 50, pending: 1 });
    expect(credibility([]).percent).toBeNull();
  });

  it("searches without accents and describes the real morale change", () => {
    expect(foldText(" Álvaro ")).toBe("alvaro");
    expect(responseEffect("no")).toBe("Ánimo −2");
    expect(responseEffect("discuss")).toBe("No cambia su ánimo");
  });

  it("sends the same sentence the manager saw on the button", () => {
    const player = { id: "p", name: "p", teamId: "T" } as unknown as Player;
    const incoming = message("m1", "player", "2026-09-01");
    const state = {
      ...createEmptyMailbox(),
      conversations: [
        { playerId: "p", updatedAt: incoming.date, unreadCount: 0, messages: [incoming] },
      ],
    };
    for (let day = 1; day <= 9; day++) {
      const date = `2026-09-0${day}`;
      for (const option of getMailboxResponseOptions(
        incoming,
        player,
        undefined,
        new Map(),
        date,
      )) {
        const result = answerMailboxMessage(
          state,
          player,
          incoming,
          option.id,
          date,
          undefined,
          new Map(),
          option.label,
        );
        expect(result.responseMessage.text).toBe(option.label);
      }
    }
  });
});
