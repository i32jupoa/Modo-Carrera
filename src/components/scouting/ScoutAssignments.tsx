import { useMemo, useState } from "react";
import {
  BadgeCheck,
  CircleAlert,
  CircleMinus,
  ClipboardList,
  FileStack,
  Radar,
  Trash2,
} from "lucide-react";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { PlayerClubCrest } from "@/components/PlayerClubCrest";
import { resolveCurrentPlayerClub } from "@/lib/playerClub";
import { buildPositions } from "@/lib/positions";
import type { ScoutingEntry } from "@/lib/transfers/Scouting";
import type { FcPlayer } from "@/store/playersStore";
import {
  fieldworkStage,
  positionShort,
  potentialText,
  quickVerdict,
  type SquadMate,
  type VerdictTone,
} from "./dossier";
import { playerFaceSrc } from "./ScoutDossier";
import { plural, scoutProgress, shortDate } from "./scoutingUtils";

export type AssignmentItem = {
  entry: ScoutingEntry;
  player: FcPlayer;
  scoutName: string;
  formerScout: boolean;
  isNew: boolean;
};

const VERDICT_ICON: Record<VerdictTone, typeof BadgeCheck> = {
  ok: BadgeCheck,
  action: CircleAlert,
  bad: CircleMinus,
};

type Filter = "all" | "new" | VerdictTone;

function ProgressRing({ ratio, days }: { ratio: number; days: number }) {
  const r = 22;
  const length = 2 * Math.PI * r;
  return (
    <span className="sc-ring" aria-label={`Faltan ${plural(days, "día", "días")}`}>
      <svg viewBox="0 0 54 54" aria-hidden="true">
        <circle className="sc-ring__track" cx="27" cy="27" r={r} />
        <circle
          className="sc-ring__value"
          cx="27"
          cy="27"
          r={r}
          strokeDasharray={length}
          strokeDashoffset={length * (1 - ratio)}
        />
      </svg>
      <b>{days}</b>
      <small>{days === 1 ? "día" : "días"}</small>
    </span>
  );
}

function PlayerLine({ player }: { player: FcPlayer }) {
  const club = useMemo(() => resolveCurrentPlayerClub(String(player.ID), player), [player]);
  const positions = buildPositions(player.Position, player["Alternative positions"]);
  return (
    <>
      <p className="sc-file__name" title={player.Name}>
        {player.Name}
      </p>
      <p className="sc-file__meta">
        <span className="sc-target__pos">
          {positions.slice(0, 2).map((code, i) => (
            <span key={code} data-main={i === 0 || undefined}>
              {positionShort(code)}
            </span>
          ))}
        </span>
        <span>{player.Age} años</span>
        <span className="sc-file__club">
          <PlayerClubCrest playerId={player.ID} player={player} size={14} />
          <span className="truncate">{club.isFreeAgent ? "Agente libre" : club.teamName}</span>
        </span>
      </p>
    </>
  );
}

export function ScoutAssignments({
  items,
  today,
  squad,
  activeScouts,
  maxScouts,
  hasScout,
  onSearch,
  onOpen,
  onRemove,
}: {
  items: AssignmentItem[];
  today: string;
  squad: SquadMate[];
  activeScouts: number;
  maxScouts: number;
  hasScout: boolean;
  onSearch: () => void;
  onOpen: (item: AssignmentItem) => void;
  onRemove: (item: AssignmentItem) => void;
}) {
  const [filter, setFilter] = useState<Filter>("all");
  const pending = items
    .filter((item) => item.entry.status === "pending")
    .sort((a, b) => a.entry.readyAt.localeCompare(b.entry.readyAt));
  const done = useMemo(
    () =>
      items
        .filter((item) => item.entry.status === "completed")
        .map((item) => ({ item, quick: quickVerdict(item.player, item.entry, squad) }))
        .sort((a, b) => b.item.entry.readyAt.localeCompare(a.item.entry.readyAt)),
    [items, squad],
  );
  const counts = {
    all: done.length,
    new: done.filter((d) => d.item.isNew).length,
    ok: done.filter((d) => d.quick.verdict.tone === "ok").length,
    action: done.filter((d) => d.quick.verdict.tone === "action").length,
    bad: done.filter((d) => d.quick.verdict.tone === "bad").length,
  };
  const visible = done.filter((d) =>
    filter === "all" ? true : filter === "new" ? d.item.isNew : d.quick.verdict.tone === filter,
  );
  const orphans = pending.filter((item) => item.formerScout).length;

  if (items.length === 0) {
    return (
      <section className="mk-section">
        <div className="ct-card ct-card__body ct-empty sc-empty-big">
          <span className="ct-empty__icon" aria-hidden="true">
            <ClipboardList className="h-5 w-5" />
          </span>
          <div>
            <p className="ct-empty__title">Sin informes todavía</p>
            <p className="ct-empty__text">
              {hasScout
                ? "Envía un encargo de búsqueda y pide informes de los candidatos que te interesen."
                : "Contrata un ojeador y envíale un encargo de búsqueda."}
            </p>
          </div>
          <button type="button" className="mk-btn mk-btn--primary" onClick={onSearch}>
            Nueva búsqueda
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="mk-section" aria-label="Informes">
      <div className="mk-section__head">
        <div className="mk-section__title">
          <span className="ct-card__icon" aria-hidden="true">
            <Radar className="h-4 w-4" />
          </span>
          <div>
            <h2>Trabajo de campo</h2>
            <p>
              {pending.length === 0
                ? "Ningún informe en preparación."
                : hasScout
                  ? `${activeScouts} de ${maxScouts} huecos de tu ojeador ocupados.`
                  : plural(pending.length, "informe en preparación", "informes en preparación")}
            </p>
          </div>
        </div>
      </div>

      {orphans > 0 && (
        <p className="mk-note">
          <span className="mk-note__label">Ojeador anterior</span>
          <span>
            {plural(orphans, "encargo es", "encargos son")} de un ojeador que ya no está en el club:
            se entregarán igualmente en su fecha.
          </span>
        </p>
      )}

      {pending.length > 0 && (
        <div className="sc-field">
          {pending.map((item) => {
            const progress = scoutProgress(item.entry, today);
            return (
              <article key={item.entry.playerId} className="sc-field__card">
                <ProgressRing ratio={progress.ratio} days={progress.daysLeft} />
                <div className="sc-field__face">
                  <PlayerFace
                    name={item.player.Name}
                    image={playerFaceSrc(item.player)}
                    role={roleFromPosition(item.player.Position)}
                    size={44}
                  />
                </div>
                <div className="min-w-0 flex-1">
                  <PlayerLine player={item.player} />
                  <p className="sc-field__stage">
                    <span className="sc-field__pulse" aria-hidden="true" />
                    {fieldworkStage(progress.ratio)}
                  </p>
                  <p className="sc-field__scout">
                    {item.formerScout ? `${item.scoutName} (ya no está)` : item.scoutName} · entrega
                    el {shortDate(item.entry.readyAt)}
                  </p>
                </div>
                <button
                  type="button"
                  className="sc-icon-btn"
                  onClick={() => onRemove(item)}
                  aria-label={`Cancelar el informe de ${item.player.Name}`}
                  title="Cancelar encargo"
                >
                  <Trash2 aria-hidden="true" />
                </button>
              </article>
            );
          })}
        </div>
      )}

      <div className="mk-section__head sc-subhead">
        <div className="mk-section__title">
          <span className="ct-card__icon" aria-hidden="true">
            <FileStack className="h-4 w-4" />
          </span>
          <div>
            <h2>Archivo de informes</h2>
            <p>
              {done.length === 0
                ? "Cuando un informe esté listo aparecerá aquí."
                : `${plural(done.length, "informe", "informes")}${counts.new ? ` · ${plural(counts.new, "sin abrir", "sin abrir")}` : ""}`}
            </p>
          </div>
        </div>
        {done.length > 0 && (
          <div className="mk-presets" role="group" aria-label="Filtrar informes">
            {(
              [
                ["all", "Todos"],
                ["new", "Sin abrir"],
                ["ok", "Recomendados"],
                ["action", "En observación"],
                ["bad", "Descartables"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                className="mk-preset"
                aria-pressed={filter === value}
                disabled={value !== "all" && counts[value] === 0}
                onClick={() => setFilter(value)}
              >
                {label} <b>{counts[value]}</b>
              </button>
            ))}
          </div>
        )}
      </div>

      {done.length > 0 && visible.length === 0 && (
        <p className="sc-dos__muted">Ningún informe en este filtro.</p>
      )}

      <div className="sc-files">
        {visible.map(({ item, quick }) => {
          const Icon = VERDICT_ICON[quick.verdict.tone];
          return (
            <article
              key={item.entry.playerId}
              className="sc-file"
              data-tone={quick.verdict.tone}
              data-new={item.isNew || undefined}
            >
              <button
                type="button"
                className="sc-file__open"
                onClick={() => onOpen(item)}
                aria-label={`Abrir el informe de ${item.player.Name}`}
              />
              {item.isNew && <span className="sc-file__new">Nuevo</span>}
              <div className="sc-file__top">
                <div className="sc-file__face">
                  <PlayerFace
                    name={item.player.Name}
                    image={playerFaceSrc(item.player)}
                    role={roleFromPosition(item.player.Position)}
                    size={52}
                  />
                  <span className="sc-file__ovr">{item.player.OVR}</span>
                </div>
                <div className="min-w-0">
                  <PlayerLine player={item.player} />
                </div>
              </div>
              <dl className="sc-file__data">
                <div>
                  <dt>Potencial</dt>
                  <dd data-unknown={quick.potential.kind === "unknown" || undefined}>
                    {potentialText(quick.potential)}
                  </dd>
                </div>
                <div>
                  <dt>Sería</dt>
                  <dd>
                    {quick.fit.rank}.º {positionShort(quick.fit.position)}
                  </dd>
                </div>
                <div>
                  <dt>Entregado</dt>
                  <dd>{shortDate(item.entry.readyAt)}</dd>
                </div>
              </dl>
              <div className="sc-file__foot">
                <span className="sc-file__verdict">
                  <Icon aria-hidden="true" />
                  {quick.verdict.label}
                </span>
                <button
                  type="button"
                  className="sc-icon-btn"
                  onClick={() => onRemove(item)}
                  aria-label={`Eliminar el informe de ${item.player.Name}`}
                  title="Eliminar informe"
                >
                  <Trash2 aria-hidden="true" />
                </button>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}
