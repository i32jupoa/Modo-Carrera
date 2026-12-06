import { useState } from "react";
import { CheckCircle2, TriangleAlert } from "lucide-react";
import { MAILBOX_CONFIG, type MailboxResponse, type MailboxResponseOption } from "@/lib/mailbox";
import { formatShortDate } from "@/components/central/centralUtils";
import { RESPONSE_TITLE, responseEffect, responseWarning } from "./chatUtils";

/** Respuestas con su efecto real; las delicadas piden confirmación. */
export function ReplyBar({
  options,
  rival,
  replacesPromise,
  quietUntil,
  remaining,
  onSend,
}: {
  options: MailboxResponseOption[];
  rival?: string;
  replacesPromise: boolean;
  /** Fecha a partir de la que el jugador puede volver a escribir. */
  quietUntil?: string;
  /** Huecos de mensajes hasta el próximo partido. */
  remaining: number;
  onSend: (option: MailboxResponseOption) => void;
}) {
  const [confirming, setConfirming] = useState<MailboxResponse | null>(null);
  const pending = options.find((o) => o.id === confirming);
  const warning = pending ? responseWarning(pending.id, { rival, replacesPromise }) : null;

  const limit = `El vestuario escribe como mucho ${MAILBOX_CONFIG.maxMessagesBetweenMatches} mensajes entre dos partidos (las promesas resueltas van aparte). ${
    remaining
      ? `Queda${remaining === 1 ? "" : "n"} ${remaining} hueco${remaining === 1 ? "" : "s"}.`
      : "Ya no quedan huecos hasta el próximo."
  }`;

  if (!options.length) {
    return (
      <div className="ch-reply">
        <div className="ct-empty">
          <span className="ct-empty__icon" aria-hidden="true">
            <CheckCircle2 className="h-5 w-5" />
          </span>
          <div>
            <p className="ct-empty__title">Ya has respondido</p>
            <p className="ct-empty__text">
              A la espera del jugador.
              {quietUntil
                ? ` No volverá a escribir antes del ${formatShortDate(quietUntil)}, salvo para hablar de una promesa.`
                : ""}
            </p>
            <p className="ch-reply__note">{limit}</p>
          </div>
        </div>
      </div>
    );
  }

  if (pending && warning) {
    return (
      <div
        className="ch-reply"
        role="alertdialog"
        aria-label={`Confirmar: ${RESPONSE_TITLE[pending.id]}`}
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.stopPropagation();
          setConfirming(null);
        }}
      >
        <div className="ch-confirm">
          <TriangleAlert aria-hidden="true" />
          <div>
            <p className="ch-confirm__title">{RESPONSE_TITLE[pending.id]}</p>
            <p className="ch-confirm__quote">«{pending.label}»</p>
            <p className="ch-confirm__text">{warning}</p>
          </div>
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
            autoFocus
            onClick={() => {
              setConfirming(null);
              onSend(pending);
            }}
          >
            Enviar
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="ch-reply">
      <p className="ct-label">Responder</p>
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
  );
}
