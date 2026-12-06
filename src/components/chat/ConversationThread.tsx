import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDown, ArrowLeft, Handshake, UserRound } from "lucide-react";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { MoodFace } from "@/components/MoodFace";
import { RoleTag } from "@/components/squad/SquadList";
import { faceUrl } from "@/lib/playerFaces";
import type { MailboxPromise } from "@/lib/mailbox";
import { formatShortDate } from "@/components/central/centralUtils";
import {
  buildTimeline,
  dayLabel,
  KIND_LABEL,
  KIND_TONE,
  PROMISE_STATUS,
  type ChatEntry,
} from "./chatUtils";

export function ConversationThread({
  entry,
  today,
  promises,
  rivalFor,
  typing,
  onBack,
  onShowPlayer,
  footer,
}: {
  entry: ChatEntry;
  today: string;
  promises: MailboxPromise[];
  rivalFor: (fixtureId: string) => string | undefined;
  typing: boolean;
  onBack: () => void;
  onShowPlayer: () => void;
  footer: React.ReactNode;
}) {
  const { player, row, conversation } = entry;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [away, setAway] = useState(false);
  const timeline = useMemo(
    () => buildTimeline(conversation.messages, promises),
    [conversation.messages, promises],
  );

  const toBottom = (behavior: ScrollBehavior) => {
    const node = scrollRef.current;
    node?.scrollTo({ top: node.scrollHeight, behavior });
  };

  // Al cambiar de conversación se va directo al final; con mensajes nuevos, con animación.
  useEffect(() => {
    toBottom("auto");
    setAway(false);
  }, [player.id]);
  useEffect(() => {
    toBottom("smooth");
  }, [conversation.messages.at(-1)?.id, typing]);

  const onScroll = () => {
    const node = scrollRef.current;
    if (node) setAway(node.scrollHeight - node.scrollTop - node.clientHeight > 140);
  };

  return (
    <div className="ch-thread">
      <header className="ch-thread__head">
        <button
          type="button"
          className="ch-icon-btn ch-back"
          onClick={onBack}
          aria-label="Volver a las conversaciones"
        >
          <ArrowLeft className="h-4 w-4" />
        </button>
        <PlayerFace
          name={player.name}
          image={faceUrl(player.id, player.cardImage)}
          role={roleFromPosition(player.positions?.[0] ?? "")}
          size={42}
          showRing={false}
        />
        <div className="min-w-0 flex-1">
          <h2 className="ch-thread__name">{player.name}</h2>
          <div className="ch-thread__meta">
            <RoleTag role={row.role} />
            <MoodFace morale={row.morale} size={15} showLabel />
          </div>
        </div>
        <button
          type="button"
          className="ct-btn ct-btn--ghost ct-btn--sm ch-show-player"
          onClick={onShowPlayer}
        >
          <UserRound className="h-3.5 w-3.5" /> Ficha
        </button>
      </header>

      <div className="ch-thread__body">
        <div className="ch-thread__scroll" ref={scrollRef} onScroll={onScroll}>
          <div
            key={player.id}
            className="ch-messages"
            role="log"
            aria-live="polite"
            aria-label={`Conversación con ${player.name}`}
          >
            {timeline.map((item) => {
              if (item.type === "day") {
                return (
                  <p key={item.key} className="ch-day">
                    <span>{dayLabel(item.date, today)}</span>
                  </p>
                );
              }
              if (item.type === "promise") {
                const { promise } = item;
                const status = PROMISE_STATUS[promise.status];
                return (
                  <div key={item.key} className="ch-event" data-tone={status.tone}>
                    <Handshake aria-hidden="true" />
                    <p>
                      <strong>Promesa:</strong> jugará contra{" "}
                      {rivalFor(promise.fixtureId) ?? "el rival acordado"} el{" "}
                      {formatShortDate(promise.fixtureDate)} · <em>{status.label}</em>
                    </p>
                  </div>
                );
              }
              const { message } = item;
              const mine = message.sender === "manager";
              return (
                <div key={item.key} className="ch-msg" data-from={message.sender}>
                  <div className="ch-bubble">
                    <span className="sr-only">{mine ? "Tú: " : `${player.name}: `}</span>
                    {!mine && (
                      <span className="ch-chip" data-tone={KIND_TONE[message.kind]}>
                        {KIND_LABEL[message.kind]}
                      </span>
                    )}
                    <p>{message.text}</p>
                  </div>
                </div>
              );
            })}
            {typing && (
              <div className="ch-msg" data-from="player">
                <div className="ch-bubble ch-typing" aria-label={`${player.name} está escribiendo`}>
                  <i />
                  <i />
                  <i />
                </div>
              </div>
            )}
          </div>
        </div>
        {away && (
          <button type="button" className="ch-jump" onClick={() => toBottom("smooth")}>
            <ArrowDown className="h-3.5 w-3.5" /> Ir al último mensaje
          </button>
        )}
      </div>

      {footer}
    </div>
  );
}
