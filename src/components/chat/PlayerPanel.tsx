import { Link } from "@tanstack/react-router";
import { ClipboardList, IdCard, Users } from "lucide-react";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { moodLabel } from "@/components/MoodFace";
import { OvrBadge, RoleTag } from "@/components/squad/SquadList";
import { plural, posShort } from "@/components/squad/squadUtils";
import { faceUrl } from "@/lib/playerFaces";
import type { MailboxPromise } from "@/lib/mailbox";
import { formatShortDate } from "@/components/central/centralUtils";
import { PROMISE_STATUS, type ChatEntry } from "./chatUtils";

export type PlayerStreaks = { notCalled: number; bench: number; missed: number };

/** Situación del jugador al lado de la conversación. */
export function PlayerPanel({
  entry,
  streaks,
  nextMatch,
  promises,
  rivalFor,
  onOpenProfile,
}: {
  entry: ChatEntry;
  streaks: PlayerStreaks;
  nextMatch?: { rival: string; date: string };
  promises: MailboxPromise[];
  rivalFor: (fixtureId: string) => string | undefined;
  onOpenProfile: () => void;
}) {
  const { player, row } = entry;
  const mood = moodLabel(row.morale);
  const facts: [string, string][] = [
    ["Sin convocar seguidos", plural(streaks.notCalled, "partido", "partidos")],
    ["De suplente seguidos", plural(streaks.bench, "partido", "partidos")],
    ["Sin cumplir su rol", plural(streaks.missed, "partido", "partidos")],
    [
      "Contrato",
      row.yearsLeft === null
        ? "—"
        : row.yearsLeft <= 0
          ? "Termina"
          : plural(row.yearsLeft, "año", "años"),
    ],
    [
      "Estado",
      row.injured
        ? `Lesionado${row.injuredUntil ? ` hasta el ${formatShortDate(row.injuredUntil)}` : ""}`
        : row.suspendedMatches > 0
          ? `Sancionado (${row.suspendedMatches})`
          : "Disponible",
    ],
    [
      "Próximo rival",
      nextMatch
        ? `${nextMatch.rival} · ${formatShortDate(nextMatch.date)}`
        : "Sin partido a la vista",
    ],
  ];
  // Las más recientes primero.
  const history = [...promises].reverse();

  return (
    <div className="ch-panel">
      <div className="ch-panel__id">
        <PlayerFace
          name={player.name}
          image={faceUrl(player.id, player.cardImage)}
          role={roleFromPosition(player.positions?.[0] ?? "")}
          size={72}
          showRing={false}
        />
        <div className="min-w-0">
          <p className="ch-panel__name">{player.name}</p>
          <p className="ch-panel__sub">
            {row.positions.map(posShort).join(" · ")} · {row.age} años
          </p>
          <div className="ch-panel__tags">
            <OvrBadge value={row.ovr} size="sm" />
            <RoleTag role={row.role} />
          </div>
        </div>
      </div>

      <div>
        <div className="ch-meter__head">
          <span className="ct-label">Ánimo</span>
          <span className={mood.tone}>
            {mood.label} · {row.morale}
          </span>
        </div>
        <div
          className="ch-meter"
          role="meter"
          aria-label="Ánimo"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={row.morale}
        >
          <span className={mood.tone} style={{ width: `${row.morale}%` }} />
        </div>
        {row.wantsOut && (
          <p className="ch-chip ch-panel__flag" data-tone="bad">
            Quiere salir del club
          </p>
        )}
      </div>

      <dl className="ch-facts">
        {facts.map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>

      <div>
        <p className="ct-label">Promesas</p>
        {history.length === 0 ? (
          <p className="ch-muted">Todavía no le has prometido nada.</p>
        ) : (
          <ul className="ch-history">
            {history.map((promise) => (
              <li key={promise.id}>
                <span>
                  {rivalFor(promise.fixtureId) ?? "Partido"}{" "}
                  <small>{formatShortDate(promise.fixtureDate)}</small>
                </span>
                <span className="ch-chip" data-tone={PROMISE_STATUS[promise.status].tone}>
                  {promise.status === "skipped" ? "Anulada" : PROMISE_STATUS[promise.status].label}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="ch-panel__actions">
        <button type="button" className="ct-btn ct-btn--primary ct-btn--sm" onClick={onOpenProfile}>
          <IdCard className="h-3.5 w-3.5" /> Ver ficha completa
        </button>
        <Link to="/squad" className="ct-btn ct-btn--ghost ct-btn--sm">
          <Users className="h-3.5 w-3.5" /> Ir a Plantilla
        </Link>
        <Link to="/lineup" className="ct-btn ct-btn--ghost ct-btn--sm">
          <ClipboardList className="h-3.5 w-3.5" /> Ir a Dirección de equipo
        </Link>
      </div>
    </div>
  );
}
