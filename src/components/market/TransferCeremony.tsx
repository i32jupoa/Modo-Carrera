import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "@tanstack/react-router";
import { ArrowRight, Camera, Users } from "lucide-react";
import { usePlayersStore, fcPlayerById, mapEaPosition } from "@/store/playersStore";
import { usePlayersReady } from "@/components/PlayersLoading";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { TeamLogo } from "@/components/TeamLogo";
import { teamById, LEAGUES, type LeagueId } from "@/data/teams";
import { getCurrentSaveId } from "@/lib/savedGames";
import { POS_SHORT } from "@/lib/positions";
import { transfersForClub, type TransferRecord } from "@/lib/transfers";
import { daysBetween, formatMoney } from "./marketUtils";
import { buildCeremonyText } from "./ceremonyMessages";

const SEEN_PREFIX = "fcsim:ceremony:v1:";
/** Solo se celebran operaciones recientes (evita repasar historiales antiguos). */
const MAX_AGE_DAYS = 10;
/** Como mucho tres ceremonias seguidas; el resto se dan por vistas. */
const MAX_QUEUE = 3;

const STADIUM_IMAGE = "/replay/stadium-crowd.webp";

function readSeen(key: string): Set<string> | null {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === null) return null;
    const parsed = JSON.parse(raw);
    return new Set(
      Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === "string") : [],
    );
  } catch {
    return new Set();
  }
}

function writeSeen(key: string, seen: Set<string>): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(Array.from(seen).slice(-500)));
  } catch {
    // Es solo un recordatorio visual: si no se puede guardar, no pasa nada.
  }
}

function leagueName(clubId: string | null): string {
  if (!clubId) return "";
  try {
    const team = teamById(clubId);
    return team ? (LEAGUES[team.league as LeagueId]?.name ?? team.league) : "";
  } catch {
    return "";
  }
}

function clubName(clubId: string | null): string {
  if (!clubId) return "agente libre";
  try {
    return teamById(clubId)?.name ?? clubId;
  } catch {
    return clubId;
  }
}

/**
 * Vigila el historial de traspasos de tu club y, cuando se cierra una
 * operación, muestra una presentación (llegada) o una despedida (salida).
 * Va montado en la estructura de la aplicación, así que funciona aunque la
 * venta se cierre al avanzar el día desde otra pantalla.
 */
export function TransferCeremonyHost() {
  const { ready } = usePlayersReady();
  const myTeamId = usePlayersStore((s) => s.myTeamId);
  const currentDate = usePlayersStore((s) => s.currentDate);
  const [queue, setQueue] = useState<TransferRecord[]>([]);

  useEffect(() => {
    if (typeof window === "undefined" || !ready || !myTeamId) return;
    const check = () => {
      const saveId = getCurrentSaveId();
      if (!saveId) return;
      const key = `${SEEN_PREFIX}${saveId}`;
      let records: TransferRecord[] = [];
      try {
        records = transfersForClub(myTeamId, 40);
      } catch {
        return;
      }
      const seen = readSeen(key);
      if (seen === null) {
        // Primera vez con esta partida: lo que ya existe se da por visto.
        writeSeen(key, new Set(records.map((r) => r.id)));
        return;
      }
      const fresh = records.filter(
        (r) =>
          !seen.has(r.id) &&
          r.fromClubId !== r.toClubId &&
          (r.toClubId === myTeamId || r.fromClubId === myTeamId) &&
          Math.abs(daysBetween(r.date, currentDate)) <= MAX_AGE_DAYS,
      );
      if (records.every((r) => seen.has(r.id))) return;
      for (const r of records) seen.add(r.id);
      writeSeen(key, seen);
      if (fresh.length > 0) {
        // `transfersForClub` va del más reciente al más antiguo.
        const ordered = fresh.slice().reverse().slice(-MAX_QUEUE);
        setQueue((current) => [...current, ...ordered].slice(0, MAX_QUEUE));
      }
    };
    check();
    const timer = window.setInterval(check, 1500);
    return () => window.clearInterval(timer);
  }, [ready, myTeamId, currentDate]);

  const record = queue[0];
  if (!record || !myTeamId) return null;
  return (
    <TransferCeremony
      key={record.id}
      record={record}
      myTeamId={myTeamId}
      onClose={() => setQueue((current) => current.slice(1))}
    />
  );
}

/** Presentación de un fichaje o despedida de un jugador vendido. */
export function TransferCeremony({
  record,
  myTeamId,
  onClose,
}: {
  record: TransferRecord;
  myTeamId: string;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const arriving = record.toClubId === myTeamId;
  const isLoan = record.type.startsWith("loan");
  const player = fcPlayerById(record.playerId);
  const stats = usePlayersStore.getState().stats?.[record.playerId];
  const myClub = teamById(myTeamId);
  const otherClubId = arriving ? record.fromClubId : record.toClubId;
  const otherClub = otherClubId ? teamById(otherClubId) : null;
  const fromId = record.fromClubId;
  const toId = record.toClubId;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // Situación del jugador para escoger el texto (estrella, promesa, canterano…).
  const state = usePlayersStore.getState() as { squad?: Array<{ OVR?: number }> };
  const squad = Array.isArray(state.squad) ? state.squad : [];
  const squadAverage = squad.length
    ? squad.reduce((sum, p) => sum + Number(p.OVR ?? 0), 0) / squad.length
    : 0;
  const apps = Number(stats?.appearances ?? stats?.dynamicStats?.seasonAppearances ?? 0);
  const goals = Number(stats?.goals ?? stats?.dynamicStats?.seasonGoals ?? 0);
  const line = player?.Position ? mapEaPosition(String(player.Position)) : "MID";
  const PUESTO: Record<string, string> = {
    GK: "portero",
    DEF: "defensa",
    MID: "centrocampista",
    FWD: "delantero",
  };
  const text = buildCeremonyText(
    record.id,
    {
      arriving,
      isLoan,
      loanType: record.type,
      isFree: record.type === "free",
      isReleaseClause: !!record.isReleaseClause,
      fee: record.fee,
      ovr: Number(player?.OVR ?? 0),
      potential: Number(player?.potential ?? player?.OVR ?? 0),
      age: Number(player?.Age ?? 0),
      squadAverage,
      role: stats?.squadRole,
      academy: !!(player as { academyPromotionYear?: unknown } | undefined)?.academyPromotionYear,
      wantedOut: !!stats?.mailboxWantsOut,
      apps,
    },
    {
      nombre: record.playerName,
      club: myClub?.name ?? "club",
      otro: otherClub?.name ?? "",
      importe: record.fee > 0 ? formatMoney(record.fee) : "—",
      edad: String(player?.Age ?? ""),
      puesto: PUESTO[line] ?? "jugador",
      meses: String(record.clauses?.loanDurationMonths || 12),
      partidos: String(apps),
      goles: String(goals),
      media: String(Math.round(Number(player?.OVR ?? 0))),
    },
  );
  const { kicker, title, lead, closing } = text;

  const facts: Array<{ label: string; value: string }> = [];
  if (player?.Position)
    facts.push({
      label: "Posición",
      value:
        POS_SHORT[String(player.Position) as keyof typeof POS_SHORT] ?? String(player.Position),
    });
  if (player?.Age) facts.push({ label: "Edad", value: `${player.Age} años` });
  if (player?.OVR) facts.push({ label: "Media", value: String(Math.round(player.OVR)) });
  facts.push({
    label: isLoan
      ? "Prima de cesión"
      : record.type === "free"
        ? "Traspaso"
        : arriving
          ? "Inversión"
          : "Ingreso",
    value:
      record.fee > 0
        ? formatMoney(record.fee)
        : record.type === "free"
          ? "Libre"
          : isLoan
            ? "Sin prima"
            : "—",
  });
  if (arriving) {
    facts.push({ label: "Ficha anual", value: record.wage > 0 ? formatMoney(record.wage) : "—" });
    if (isLoan)
      facts.push({ label: "Duración", value: `${record.clauses?.loanDurationMonths || 12} meses` });
    else if (record.clauses?.contractYears)
      facts.push({
        label: "Contrato",
        value: `${record.clauses.contractYears} ${record.clauses.contractYears === 1 ? "año" : "años"}`,
      });
  } else {
    if (isLoan)
      facts.push({ label: "Duración", value: `${record.clauses?.loanDurationMonths || 12} meses` });
    if (apps > 0) facts.push({ label: "Partidos esta temporada", value: String(apps) });
    if (goals > 0) facts.push({ label: "Goles", value: String(goals) });
  }

  const content = (
    <div
      className="mk-ceremony"
      data-kind={arriving ? "in" : "out"}
      role="dialog"
      aria-modal="true"
      aria-labelledby="mk-ceremony-title"
    >
      <div
        className="mk-ceremony__bg"
        style={{ backgroundImage: `url("${STADIUM_IMAGE}")` }}
        aria-hidden="true"
      />
      <div className="mk-ceremony__shade" aria-hidden="true" />
      {arriving && (
        <div className="mk-ceremony__flashes" aria-hidden="true">
          <span />
          <span />
          <span />
          <span />
        </div>
      )}

      <div className="mk-ceremony__card">
        <div className="mk-ceremony__route" aria-label={`${clubName(fromId)} → ${clubName(toId)}`}>
          {fromId ? (
            <TeamLogo teamName={clubName(fromId)} leagueName={leagueName(fromId)} size={40} />
          ) : (
            <span className="mk-free">LIBRE</span>
          )}
          <ArrowRight aria-hidden="true" />
          <TeamLogo teamName={clubName(toId)} leagueName={leagueName(toId)} size={40} />
        </div>

        <p className="mk-ceremony__kicker">
          {arriving ? <Camera aria-hidden="true" /> : <Users aria-hidden="true" />}
          {kicker}
        </p>

        <div className="mk-ceremony__portrait">
          <PlayerFace
            name={record.playerName}
            image={player?.card}
            role={roleFromPosition(player?.Position ?? "MID")}
            size={148}
            shape="square"
            showRing={false}
          />
          {myClub && arriving && (
            <span className="mk-ceremony__badge">
              <TeamLogo teamName={myClub.name} leagueName={leagueName(myClub.id)} size={42} />
            </span>
          )}
        </div>

        <h2 id="mk-ceremony-title" className="mk-ceremony__title">
          {title}
        </h2>
        <p className="mk-ceremony__lead">{lead}</p>
        <p className="mk-ceremony__closing">{closing}</p>

        <dl className="mk-ceremony__facts">
          {facts.map((fact) => (
            <div key={fact.label}>
              <dt>{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
        </dl>

        <div className="mk-ceremony__actions">
          {arriving && (
            <button
              type="button"
              className="ct-btn ct-btn--ghost"
              onClick={() => {
                onClose();
                void navigate({ to: "/squad" });
              }}
            >
              Ver en la plantilla
            </button>
          )}
          <button type="button" className="ct-btn ct-btn--primary" onClick={onClose} autoFocus>
            {arriving || isLoan ? "Continuar" : "Despedir y continuar"}
          </button>
        </div>
      </div>
    </div>
  );
  // Portal al <body>: ningún contenedor con filtros o transformaciones puede recortarla.
  return typeof document === "undefined" ? null : createPortal(content, document.body);
}
