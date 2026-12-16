import { useState } from "react";
import { Send, TriangleAlert } from "lucide-react";
import type { MailboxResponse, MailboxResponseOption } from "@/lib/mailbox";
import { RESPONSE_TITLE, responseEffect, responseWarning } from "./chatUtils";

/** Mensajes libres en cualquier momento y, cuando proceda, respuestas rápidas al jugador. */
export function ReplyBar({
  options,
  rival,
  replacesPromise,
  onSend,
  onSendCustom,
}: {
  options: MailboxResponseOption[];
  rival?: string;
  replacesPromise: boolean;
  onSend: (option: MailboxResponseOption) => void;
  onSendCustom: (text: string) => void;
}) {
  const [confirming, setConfirming] = useState<MailboxResponse | null>(null);
  const [message, setMessage] = useState("");
  const pending = options.find((option) => option.id === confirming);
  const warning = pending ? responseWarning(pending.id, { rival, replacesPromise }) : null;

  const submitCustom = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const text = message.trim();
    if (!text || text.length > 500) return;
    onSendCustom(text);
    setMessage("");
  };

  return (
    <div className="ch-reply">
      <form className="ch-freeform" onSubmit={submitCustom}>
        <label className="ct-label" htmlFor="ch-freeform-message">
          Mensaje personalizado
        </label>
        <div className="ch-freeform__row">
          <textarea
            id="ch-freeform-message"
            value={message}
            onChange={(event) => setMessage(event.target.value)}
            placeholder="Escribe lo que quieras decirle…"
            rows={2}
            maxLength={500}
          />
          <button type="submit" className="ct-btn ct-btn--primary" disabled={!message.trim()}>
            <Send className="h-4 w-4" aria-hidden="true" />
            Enviar
          </button>
        </div>
        <p className="ch-reply__note">
          Puedes escribirle siempre que quieras. Su reacción y su ánimo dependerán de lo que le
          digas.
        </p>
      </form>

      {pending && warning ? (
        <div
          className="ch-confirm"
          role="alertdialog"
          aria-label={`Confirmar: ${RESPONSE_TITLE[pending.id]}`}
          onKeyDown={(event) => {
            if (event.key !== "Escape") return;
            event.stopPropagation();
            setConfirming(null);
          }}
        >
          <TriangleAlert aria-hidden="true" />
          <div>
            <p className="ch-confirm__title">{RESPONSE_TITLE[pending.id]}</p>
            <p className="ch-confirm__quote">«{pending.label}»</p>
            <p className="ch-confirm__text">{warning}</p>
          </div>
          <div className="ch-confirm__actions">
            <button
              type="button"
              className="ct-btn ct-btn--ghost ct-btn--sm"
              onClick={() => setConfirming(null)}
            >
              Cancelar
            </button>
            <button
              type="button"
              className="ct-btn ct-btn--primary ct-btn--sm"
              onClick={() => {
                setConfirming(null);
                onSend(pending);
              }}
            >
              Enviar
            </button>
          </div>
        </div>
      ) : options.length > 0 ? (
        <div className="ch-quick-replies">
          <p className="ct-label">Respuestas rápidas al mensaje del jugador</p>
          <div className="ch-options">
            {options.map((option) => {
              const delicate = responseWarning(option.id, { rival, replacesPromise }) !== null;
              return (
                <button
                  key={option.id}
                  type="button"
                  className="ch-option"
                  data-delicate={delicate || undefined}
                  onClick={() => (delicate ? setConfirming(option.id) : onSend(option))}
                >
                  <span className="ch-option__title">{RESPONSE_TITLE[option.id]}</span>
                  <span className="ch-option__quote">{option.label}</span>
                  <span className="ch-option__effect">{responseEffect(option.id)}</span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}
