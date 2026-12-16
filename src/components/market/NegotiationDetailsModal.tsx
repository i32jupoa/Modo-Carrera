import { ArrowDownLeft, ArrowUpRight, FileText, History, MessageSquare, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { formatEuro, fcPlayerById } from "@/store/playersStore";
import { teamById, LEAGUES, type LeagueId } from "@/data/teams";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { TeamLogo } from "@/components/TeamLogo";
import type { SquadRole, TransferRecord } from "@/lib/transfers";
import { durationLabel } from "./marketUtils";

const ROLE_LABELS: Record<SquadRole, string> = {
  star: "Estrella",
  starter: "Titular",
  rotation: "Rotación",
  secondary: "Rol secundario",
  prospect: "Futuro del club / Promesa",
};

function typeLabel(type: TransferRecord["type"]): string {
  if (type === "loan") return "Cesión";
  if (type === "loan-option") return "Cesión con opción de compra";
  if (type === "loan-obligation") return "Cesión con compra obligatoria";
  if (type === "free") return "Agente libre";
  return "Traspaso";
}

function leagueName(clubId: string | null): string {
  if (!clubId) return "";
  const team = teamById(clubId);
  return team ? (LEAGUES[team.league as LeagueId]?.name ?? team.league) : "";
}

/** Ficha de una operación cerrada: condiciones, respuestas e historial completo. */
export function NegotiationDetailsModal({
  record,
  direction,
  onClose,
}: {
  record: TransferRecord;
  direction: "in" | "out";
  onClose: () => void;
}) {
  const player = fcPlayerById(record.playerId);
  const rivalId = direction === "in" ? record.fromClubId : record.toClubId;
  const rival = rivalId ? teamById(rivalId) : null;
  const snapshot = record.userNegotiation;
  const role = record.clauses.squadRole;
  const isLoan = record.type.startsWith("loan");
  const destinationShare = Math.round((record.clauses.wageShare ?? 0) * 100);
  const myClubShare = direction === "in" ? destinationShare : 100 - destinationShare;
  const date = new Date(`${record.date}T12:00:00Z`).toLocaleDateString("es-ES", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="rn-dialog mk-dialog max-w-[52rem] gap-0 overflow-hidden p-0 [&>button:last-child]:hidden">
        <DialogHeader className="rn-hero space-y-0 text-left">
          <button type="button" onClick={onClose} className="rn-close" aria-label="Cerrar detalles">
            <X aria-hidden="true" />
          </button>
          <div className="rn-hero__body">
            <div className="rn-hero__photo">
              <PlayerFace
                name={record.playerName}
                image={player?.card}
                role={roleFromPosition(player?.Position ?? "MID")}
                size={76}
              />
              {player && (
                <span className="rn-hero__ovr" title="Media">
                  {Math.round(player.OVR)}
                </span>
              )}
            </div>
            <div className="min-w-0">
              <p className="rn-eyebrow">
                {direction === "in" ? (
                  <ArrowDownLeft aria-hidden="true" />
                ) : (
                  <ArrowUpRight aria-hidden="true" />
                )}
                {direction === "in" ? "Entrada" : "Salida"} ·{" "}
                {record.isReleaseClause ? "Cláusula pagada" : typeLabel(record.type)}
              </p>
              <DialogTitle className="rn-hero__name">{record.playerName}</DialogTitle>
              <p className="rn-hero__meta flex items-center gap-2">
                {rival && (
                  <TeamLogo teamName={rival.name} leagueName={leagueName(rival.id)} size={20} />
                )}
                <span>
                  {direction === "in" ? "Desde " : "Hacia "}
                  {rival?.name ?? "agente libre"} · {date}
                </span>
              </p>
              <DialogDescription className="sr-only">
                Detalle de la operación cerrada con {rival?.name ?? "un agente libre"}.
              </DialogDescription>
            </div>
          </div>
          <dl className="rn-current">
            <div>
              <dt>
                {isLoan
                  ? "Prima de cesión"
                  : record.type === "free"
                    ? "Prima de fichaje"
                    : "Importe"}
              </dt>
              <dd>{formatEuro(record.fee)}</dd>
            </div>
            <div>
              <dt>Ficha anual</dt>
              <dd>
                {formatEuro(record.wage)}
                <small>/año</small>
              </dd>
            </div>
            <div>
              <dt>Rol acordado</dt>
              <dd>{role ? ROLE_LABELS[role] : "—"}</dd>
            </div>
            <div>
              <dt>Rondas</dt>
              <dd>{snapshot?.rounds ?? "—"}</dd>
            </div>
          </dl>
        </DialogHeader>

        <div className="rn-body">
          <div className="rn-side">
            <section className="rn-panel" aria-labelledby="mk-terms-title">
              <div className="rn-panel__head">
                <h3 id="mk-terms-title">
                  <FileText aria-hidden="true" />
                  Condiciones
                </h3>
              </div>
              <dl className="rn-impact">
                <div>
                  <dt>Operación</dt>
                  <dd>
                    {record.isReleaseClause ? "Cláusula de rescisión" : typeLabel(record.type)}
                  </dd>
                </div>
                {isLoan && (
                  <>
                    <div>
                      <dt>Sueldo que paga mi club</dt>
                      <dd>{myClubShare}%</dd>
                    </div>
                    <div>
                      <dt>Duración</dt>
                      <dd>{durationLabel(record.clauses.loanDurationMonths || 12)}</dd>
                    </div>
                    {record.type !== "loan" && (
                      <div>
                        <dt>
                          {record.type === "loan-option"
                            ? "Opción de compra"
                            : "Compra obligatoria"}
                        </dt>
                        <dd>{formatEuro(record.clauses.optionFee)}</dd>
                      </div>
                    )}
                  </>
                )}
                {record.type === "permanent" && (
                  <>
                    <div>
                      <dt>Futura venta</dt>
                      <dd>{Math.round(record.clauses.sellOnPercent * 100)}%</dd>
                    </div>
                    <div>
                      <dt>Años de contrato</dt>
                      <dd>{record.clauses.contractYears ?? "—"}</dd>
                    </div>
                  </>
                )}
              </dl>
            </section>

            {(snapshot?.clubMessage || snapshot?.playerMessage) && (
              <section className="rn-panel" aria-labelledby="mk-replies-title">
                <div className="rn-panel__head">
                  <h3 id="mk-replies-title">
                    <MessageSquare aria-hidden="true" />
                    Últimas respuestas
                  </h3>
                </div>
                <ul className="rn-chat__list">
                  {snapshot?.clubMessage && (
                    <li>
                      <span className="rn-chat__who">{rival?.name ?? "Club"}</span>
                      <p>{snapshot.clubMessage}</p>
                    </li>
                  )}
                  {snapshot?.playerMessage && (
                    <li>
                      <span className="rn-chat__who">{record.playerName}</span>
                      <p>{snapshot.playerMessage}</p>
                    </li>
                  )}
                </ul>
              </section>
            )}
          </div>

          <section className="rn-panel" aria-labelledby="mk-history-title">
            <div className="rn-panel__head">
              <h3 id="mk-history-title">
                <History aria-hidden="true" />
                Historial de la negociación
              </h3>
            </div>
            {snapshot?.log?.length ? (
              <ol className="mk-timeline">
                {snapshot.log.map((entry, index) => (
                  <li key={`${entry.date}-${index}`}>
                    <time>{entry.date}</time>
                    {entry.text}
                  </li>
                ))}
              </ol>
            ) : (
              <p className="rn-muted">
                Esta operación se registró antes de que se guardara el historial detallado.
              </p>
            )}
          </section>
        </div>

        <div className="rn-actions">
          <div className="rn-actions__row">
            <span className="rn-actions__spacer" />
            <button type="button" className="ct-btn ct-btn--ghost" onClick={onClose}>
              Cerrar
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
