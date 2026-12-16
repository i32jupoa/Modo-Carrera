import { ArrowDownLeft, ArrowUpRight, ChevronRight } from "lucide-react";
import { teamById, LEAGUES, type LeagueId } from "@/data/teams";
import { fcPlayerById } from "@/store/playersStore";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { TeamLogo } from "@/components/TeamLogo";
import type { TransferRecord } from "@/lib/transfers";
import { formatMoney } from "./marketUtils";

export function transferTypeLabel(record: TransferRecord): string {
  if (record.isReleaseClause) return "Cláusula";
  if (record.type === "loan") return "Cesión";
  if (record.type === "loan-option") return "Cesión con opción";
  if (record.type === "loan-obligation") return "Cesión con obligación";
  if (record.type === "free") return "Libre";
  return "Traspaso";
}

function leagueName(clubId: string | null): string {
  if (!clubId) return "";
  const team = teamById(clubId);
  return team ? (LEAGUES[team.league as LeagueId]?.name ?? team.league) : "";
}

/** Una línea del registro de entradas o salidas del club. */
export function TransferHistoryCard({
  record,
  direction,
  onDetails,
}: {
  record: TransferRecord;
  direction: "in" | "out";
  onDetails?: (record: TransferRecord) => void;
}) {
  const rawPlayer = fcPlayerById(record.playerId);
  const otherClubId = direction === "in" ? record.fromClubId : record.toClubId;
  const otherClub = otherClubId ? teamById(otherClubId) : null;
  const isLoan = record.type.startsWith("loan");
  const date = new Date(`${record.date}T12:00:00Z`).toLocaleDateString("es-ES", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });

  return (
    <div className="mk-move" data-dir={direction}>
      <span className="mk-move__face">
        <PlayerFace
          name={record.playerName}
          image={rawPlayer?.card}
          role={roleFromPosition(rawPlayer?.Position ?? "MID")}
          size={42}
          showRing={false}
        />
        <span className="mk-move__dir" aria-label={direction === "in" ? "Entrada" : "Salida"}>
          {direction === "in" ? (
            <ArrowDownLeft aria-hidden="true" />
          ) : (
            <ArrowUpRight aria-hidden="true" />
          )}
        </span>
      </span>

      <div className="min-w-0">
        <p className="mk-move__name">
          <b>{record.playerName}</b>
          <span className="mk-tag" data-tone={record.isReleaseClause ? "accent" : undefined}>
            {transferTypeLabel(record)}
          </span>
        </p>
        <p className="mk-move__sub">
          {direction === "in" ? "Desde " : "Hacia "}
          {otherClub?.name ?? "agente libre"} · {date}
        </p>
      </div>

      <span className="mk-club" aria-hidden={!otherClub}>
        {otherClub ? (
          <>
            <TeamLogo teamName={otherClub.name} leagueName={leagueName(otherClub.id)} size={22} />
            <span>{otherClub.name}</span>
          </>
        ) : (
          <span className="mk-free">LIBRE</span>
        )}
      </span>

      <span className="mk-move__money">
        <b>{record.fee > 0 ? formatMoney(record.fee) : "—"}</b>
        <small>
          {formatMoney(record.wage)}/año{isLoan ? " · ficha" : ""}
        </small>
      </span>

      {onDetails ? (
        <button type="button" className="mk-btn" onClick={() => onDetails(record)}>
          Detalles
          <ChevronRight aria-hidden="true" />
        </button>
      ) : (
        <span />
      )}
    </div>
  );
}
