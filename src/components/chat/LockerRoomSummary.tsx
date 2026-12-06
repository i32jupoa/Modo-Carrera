import { Smile } from "lucide-react";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { MoodFace, moodLabel } from "@/components/MoodFace";
import {
  isUnhappy,
  LINE_META,
  LINE_ORDER,
  plural,
  type SquadRow,
} from "@/components/squad/squadUtils";
import { faceUrl } from "@/lib/playerFaces";
import type { MailboxPromise } from "@/lib/mailbox";
import { credibility } from "./chatUtils";

/** Cómo está el vestuario, te hayan escrito o no. */
export function LockerRoomSummary({
  rows,
  reasons,
  promises,
  chatIds,
  onOpenChat,
  onOpenProfile,
}: {
  rows: SquadRow[];
  reasons: Record<string, string | undefined>;
  promises: MailboxPromise[];
  chatIds: ReadonlySet<string>;
  onOpenChat: (playerId: string) => void;
  onOpenProfile: (playerId: string) => void;
}) {
  const unhappy = rows.filter(isUnhappy).sort((a, b) => a.morale - b.morale);
  const word = credibility(promises);

  return (
    <div className="ch-room ct-reveal" style={{ ["--i" as string]: 2 }}>
      <section className="ct-card ct-card__body">
        <h2 className="ct-card__title">Ánimo por línea</h2>
        <ul className="ch-lines">
          {LINE_ORDER.map((line) => {
            const lineRows = rows.filter((r) => r.line === line);
            const average = lineRows.length
              ? Math.round(lineRows.reduce((s, r) => s + r.morale, 0) / lineRows.length)
              : null;
            const mood = average === null ? null : moodLabel(average);
            return (
              <li key={line} data-line={line}>
                <div className="ch-meter__head">
                  <span>
                    <strong>{LINE_META[line].short}</strong>{" "}
                    <small>{plural(lineRows.length, "jugador", "jugadores")}</small>
                  </span>
                  <span className={mood?.tone}>{mood ? `${mood.label} · ${average}` : "—"}</span>
                </div>
                <div className="ch-meter">
                  <span className={mood?.tone} style={{ width: `${average ?? 0}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="ct-card ct-card__body">
        <h2 className="ct-card__title">Credibilidad del míster</h2>
        {word.percent === null ? (
          <p className="ch-muted">Aún no se ha resuelto ninguna promesa.</p>
        ) : (
          <>
            <p className="ch-big">{word.percent}%</p>
            <p className="ch-muted">
              {word.kept} de {plural(word.closed, "promesa cumplida", "promesas cumplidas")}
            </p>
            <div className="ch-meter ch-meter--split">
              <span style={{ width: `${word.percent}%` }} />
            </div>
          </>
        )}
        <p className="ch-muted">
          {word.pending
            ? `${plural(word.pending, "promesa pendiente", "promesas pendientes")}. `
            : ""}
          Las anuladas por lesión o sanción no cuentan.
        </p>
      </section>

      <section className="ct-card ct-card__body ch-room__wide">
        <h2 className="ct-card__title">Ánimo bajo</h2>
        {unhappy.length === 0 ? (
          <div className="ct-empty">
            <span className="ct-empty__icon" aria-hidden="true">
              <Smile className="h-5 w-5" />
            </span>
            <div>
              <p className="ct-empty__title">Vestuario tranquilo</p>
              <p className="ct-empty__text">Nadie está descontento ni pide salir.</p>
            </div>
          </div>
        ) : (
          <ul className="ch-unhappy">
            {unhappy.map((row) => {
              const id = row.id;
              const hasChat = chatIds.has(id);
              return (
                <li key={id}>
                  <button
                    type="button"
                    onClick={() => (hasChat ? onOpenChat(id) : onOpenProfile(id))}
                  >
                    <PlayerFace
                      name={row.p.Name}
                      image={faceUrl(id, row.p.card)}
                      role={roleFromPosition(row.positions[0] ?? "")}
                      size={36}
                      showRing={false}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="ch-row__name">{row.p.Name}</span>
                      <span className="ch-row__preview">
                        {row.wantsOut ? "Quiere salir. " : ""}
                        {reasons[id] ?? "Sin motivo registrado."}
                      </span>
                    </span>
                    <MoodFace morale={row.morale} size={16} />
                    <span className="ch-unhappy__go">{hasChat ? "Abrir chat" : "Ver ficha"}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
