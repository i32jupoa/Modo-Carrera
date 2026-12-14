import { HeartHandshake } from "lucide-react";
import { CentralCard } from "@/components/central/CentralCard";
import { MoodFace, moodLabel } from "@/components/MoodFace";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { CountryFlag } from "@/components/CountryFlag";
import { isUnhappy, ROLE_LABEL, ROLE_ORDER, type SquadRow } from "./squadUtils";

/**
 * Vestuario: satisfacción media, reparto de ánimo y de roles, y quién está
 * descontento (cada nombre abre su ficha).
 */
export function LockerRoomCard({
  rows,
  reasons,
  onOpen,
}: {
  rows: SquadRow[];
  reasons: Record<string, string | undefined>;
  onOpen: (id: string) => void;
}) {
  const total = rows.length || 1;
  const avg = rows.length ? Math.round(rows.reduce((s, r) => s + r.morale, 0) / rows.length) : 0;
  const happy = rows.filter((r) => r.morale >= 60).length;
  const neutral = rows.filter((r) => r.morale >= 40 && r.morale < 60).length;
  const unhappyRows = rows.filter(isUnhappy).sort((a, b) => a.morale - b.morale);
  const sad = rows.filter((r) => r.morale < 40).length;
  const level = avg >= 60 ? "ok" : avg >= 40 ? "warn" : "bad";
  const mood = moodLabel(avg);

  const roleCounts = ROLE_ORDER.map((role) => ({
    role,
    count: rows.filter((r) => r.role === role).length,
  }));

  return (
    <CentralCard
      icon={HeartHandshake}
      title="Vestuario"
      subtitle="Ánimo y jerarquía de la plantilla"
      className="ct-reveal"
      style={{ ["--i" as string]: 3 }}
    >
      <div className="sq-room">
        <div className="sq-room__gauge" data-level={level}>
          <MoodFace morale={avg} size={30} />
          <div>
            <p className="sq-room__value">
              {avg}
              <small>/100</small>
            </p>
            <p className="sq-room__mood">{mood.label}</p>
          </div>
        </div>

        <div>
          <p className="ct-label">Ánimo</p>
          <div
            className="sq-split"
            role="img"
            aria-label={`${happy} satisfechos, ${neutral} neutrales, ${sad} descontentos`}
          >
            <span data-tone="ok" style={{ flexGrow: happy }} />
            <span data-tone="warn" style={{ flexGrow: neutral }} />
            <span data-tone="bad" style={{ flexGrow: sad }} />
          </div>
          <ul className="sq-legend">
            <li data-tone="ok">
              Satisfechos <b>{happy}</b>
            </li>
            <li data-tone="warn">
              Neutrales <b>{neutral}</b>
            </li>
            <li data-tone="bad">
              Descontentos <b>{sad}</b>
            </li>
          </ul>
        </div>

        <div>
          <p className="ct-label">Roles</p>
          <div
            className="sq-split"
            role="img"
            aria-label={roleCounts
              .map((r) => `${r.count} ${ROLE_LABEL[r.role].toLowerCase()}`)
              .join(", ")}
          >
            {roleCounts.map(({ role, count }) => (
              <span
                key={role}
                data-role={role}
                style={{ flexGrow: count }}
                title={`${ROLE_LABEL[role]}: ${count}`}
              />
            ))}
          </div>
          <ul className="sq-legend">
            {roleCounts.map(({ role, count }) => (
              <li key={role} data-role={role}>
                {ROLE_LABEL[role]} <b>{count}</b>
              </li>
            ))}
          </ul>
        </div>

        <div>
          <p className="ct-label">Quién no está contento</p>
          {unhappyRows.length === 0 ? (
            <p className="sq-room__empty">Nadie está descontento. El vestuario está tranquilo.</p>
          ) : (
            <ul className="sq-room__list">
              {unhappyRows.slice(0, 6).map((row) => (
                <li key={row.id}>
                  <button type="button" onClick={() => onOpen(row.id)}>
                    <PlayerFace
                      name={row.p.Name}
                      image={row.p.card}
                      role={roleFromPosition(row.p.Position)}
                      size={28}
                    />
                    <span className="min-w-0 flex-1">
                      {/* Nombre en columna fija + bandera justo después,
                          alineada en la misma x en todas las filas. */}
                      <span
                        className="sq-room__name"
                        style={{
                          display: "grid",
                          gridTemplateColumns: "minmax(0, 8.5rem) 1rem",
                          alignItems: "center",
                          columnGap: "0.375rem",
                        }}
                      >
                        <span className="truncate">{row.p.Name}</span>
                        <CountryFlag country={row.p.Nation} size="xs" />
                      </span>
                      <span className="sq-room__reason">
                        {row.wantsOut
                          ? "Quiere salir del club"
                          : (reasons[row.id] ?? `${row.morale}/100`)}
                      </span>
                    </span>
                    <MoodFace morale={row.morale} size={16} className="sq-mood" />
                  </button>
                </li>
              ))}
              {unhappyRows.length > 6 && (
                <li className="sq-room__more">y {unhappyRows.length - 6} más</li>
              )}
            </ul>
          )}
        </div>
        <p className="sq-room__total">
          {Math.round((happy / total) * 100)}% de la plantilla está satisfecha.
        </p>
      </div>
    </CentralCard>
  );
}
