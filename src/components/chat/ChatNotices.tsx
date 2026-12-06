import {
  CheckCircle2,
  Clock3,
  DoorOpen,
  Handshake,
  HeartPulse,
  Mail,
  Reply,
  Smile,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { formatDayMonth } from "@/components/central/centralUtils";
import { CHAT_NOTICE_LABEL, type ChatNotice } from "./chatUtils";

type Tone = "bad" | "warn" | "neutral" | "muted";

/** Tablón del Chat: cada aviso filtra la lista; pulsarlo otra vez quita el filtro. */
export function ChatNotices({
  counts,
  nextPromiseDate,
  active,
  onToggle,
}: {
  counts: Record<ChatNotice, number>;
  nextPromiseDate?: string;
  active: ChatNotice | null;
  onToggle: (notice: ChatNotice) => void;
}) {
  const items: { key: ChatNotice; icon: LucideIcon; value: string; tone: Tone }[] = [
    {
      key: "unread",
      icon: Mail,
      value: counts.unread ? `${counts.unread} por abrir` : "Todo leído",
      tone: "neutral",
    },
    {
      key: "awaiting",
      icon: Reply,
      value: counts.awaiting ? `${counts.awaiting} sin contestar` : "Al día",
      tone: "neutral",
    },
    {
      key: "wantsOut",
      icon: DoorOpen,
      value: counts.wantsOut ? `${counts.wantsOut} · prioridad alta` : "Nadie",
      tone: "bad",
    },
    {
      key: "minutes",
      icon: Clock3,
      value: counts.minutes
        ? `${counts.minutes} pendiente${counts.minutes === 1 ? "" : "s"}`
        : "Ninguna",
      tone: "neutral",
    },
    {
      key: "promises",
      icon: Handshake,
      value: counts.promises
        ? `${counts.promises}${nextPromiseDate ? ` · ${formatDayMonth(nextPromiseDate)}` : ""}`
        : "Ninguna",
      tone: "warn",
    },
    {
      key: "injured",
      icon: HeartPulse,
      value: counts.injured ? `${counts.injured} de baja` : "Ninguno",
      tone: "neutral",
    },
    {
      key: "positive",
      icon: Smile,
      value: counts.positive
        ? `${counts.positive} contento${counts.positive === 1 ? "" : "s"}`
        : "Ninguno",
      tone: "neutral",
    },
  ];

  return (
    <nav
      className="ct-notices ct-reveal"
      style={{ ["--i" as string]: 1 }}
      aria-label="Avisos del vestuario"
    >
      <div className="ct-notices__row ch-notices">
        {items.map(({ key, icon: Icon, value, tone }) => {
          const pressed = active === key;
          const empty = counts[key] === 0;
          return (
            <button
              key={key}
              type="button"
              className="ct-notice sq-notice"
              data-tone={empty ? "muted" : tone}
              data-active={pressed || undefined}
              aria-pressed={pressed}
              disabled={empty && !pressed}
              title={
                empty
                  ? undefined
                  : pressed
                    ? "Quitar filtro"
                    : `Ver solo: ${CHAT_NOTICE_LABEL[key].toLowerCase()}`
              }
              onClick={() => onToggle(key)}
            >
              <span className="ct-notice__icon" aria-hidden="true">
                {empty ? <CheckCircle2 className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
              </span>
              <span className="min-w-0">
                <span className="ct-notice__label">{CHAT_NOTICE_LABEL[key]}</span>
                <span className="ct-notice__value">{value}</span>
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
