import { useEffect, useMemo, useState } from "react";
import {
  Award,
  BarChart3,
  GraduationCap,
  LayoutGrid,
  Star,
  Target,
  UserCheck,
  Users,
  Wrench,
} from "lucide-react";
import { CentralCard } from "@/components/central/CentralCard";
import { formatShortDate } from "@/components/central/centralUtils";
import { FootballPitch, PlayerNode, slotText } from "@/components/FootballPitch";
import { formationShort } from "@/components/lineup/LineupHeader";
import {
  ALL_FORMATIONS,
  FORMATION_COORDINATES,
  getFormationPositions,
  slotPosCode,
  type FormationName,
} from "@/lib/formations";
import { positionGroupFromCode } from "@/lib/positions";
import type { FcPlayer } from "@/store/playersStore";
import { ACADEMY_FACILITIES, ACADEMY_LIMITS } from "@/lib/academy/academyConstants";
import type { ClubAcademyState } from "@/lib/academy/academyTypes";
import type { PositionGroup, SquadReport } from "@/lib/transfers/types";
import {
  GROUP_LABEL,
  intakeStars,
  marketGroupOf,
  plural,
  PRIORITY_LABEL,
  type AcademyRow,
} from "./academyUtils";
import { PotRange, Trend } from "./AcademyList";

type Open = (id: number) => void;

/* ------------------------------------------------------------------ */
/* Instalaciones y entrenador juvenil                                  */
/* ------------------------------------------------------------------ */

export function StaffCard({
  facilityLevel,
  coachLevel,
  coachSpecialty,
  onUpgrade,
}: {
  facilityLevel: number;
  coachLevel: number;
  coachSpecialty: string;
  onUpgrade: (type: "facility" | "coach") => void;
}) {
  const nextFacility = Math.min(ACADEMY_FACILITIES.max, facilityLevel + 1);
  const nextCoach = Math.min(5, coachLevel + 1);
  const facilityCost = ACADEMY_LIMITS.facilityUpgradeCosts[nextFacility] ?? 0;
  const coachCost = ACADEMY_LIMITS.youthCoachUpgradeCosts[nextCoach] ?? 0;
  const growth = Math.round(
    (ACADEMY_FACILITIES.progressionMultiplierByLevel[facilityLevel - 1] ?? 1) * 100,
  );
  const pot = ACADEMY_FACILITIES.potentialBonusByLevel[facilityLevel] ?? 0;
  const intake = ACADEMY_FACILITIES.annualIntakeBonusByLevel[facilityLevel] ?? 0;
  const coachBonus = (coachLevel * 3.5).toFixed(1);
  const fmt = (v: number) => `${v.toLocaleString("es-ES")} €`;

  const Block = ({
    title,
    level,
    effects,
    maxed,
    cost,
    onClick,
  }: {
    title: string;
    level: number;
    effects: [string, string][];
    maxed: boolean;
    cost: number;
    onClick: () => void;
  }) => (
    <div className="cn-staff">
      <div className="cn-staff__top">
        <p className="ct-label">{title}</p>
        <span className="cn-staff__level">
          {level}
          <small>/5</small>
        </span>
      </div>
      <div
        className="cn-meter"
        role="progressbar"
        aria-label={title}
        aria-valuemin={0}
        aria-valuemax={5}
        aria-valuenow={level}
      >
        {[1, 2, 3, 4, 5].map((n) => (
          <span key={n} data-on={n <= level || undefined} />
        ))}
      </div>
      <dl className="cn-effects">
        {effects.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <button type="button" className="cn-btn" onClick={onClick} disabled={maxed}>
        {maxed ? "Nivel máximo" : `Mejorar · ${fmt(cost)}`}
      </button>
    </div>
  );

  return (
    <CentralCard
      icon={Wrench}
      title="Academia y cuerpo técnico"
      subtitle="Instalaciones y entrenador juvenil"
      className="ct-reveal"
    >
      <div className="cn-stack">
        <Block
          title="Instalaciones"
          level={facilityLevel}
          maxed={facilityLevel >= ACADEMY_FACILITIES.max}
          cost={facilityCost}
          onClick={() => onUpgrade("facility")}
          effects={[
            ["Progresión", `${growth}%`],
            ["POT adicional", `+${pot}`],
            ["Promoción anual", `+${intake}`],
          ]}
        />
        <Block
          title={`Entrenador juvenil · ${coachSpecialty}`}
          level={coachLevel}
          maxed={coachLevel >= 5}
          cost={coachCost}
          onClick={() => onUpgrade("coach")}
          effects={[
            ["Progresión base", `+${coachBonus}%`],
            ["Su especialidad", "+6%"],
          ]}
        />
      </div>
    </CentralCard>
  );
}

/* ------------------------------------------------------------------ */
/* Necesidades del primer equipo                                       */
/* ------------------------------------------------------------------ */

export function NeedsCard({
  report,
  rows,
  onOpen,
}: {
  report: SquadReport | null;
  rows: AcademyRow[];
  onOpen: Open;
}) {
  const items = useMemo(() => {
    if (!report) return [];
    const groups = Object.keys(GROUP_LABEL) as PositionGroup[];
    return groups
      .map((group) => {
        const need = report.needs.find((n) => n.group === group);
        const candidate = rows
          .filter(
            (r) =>
              (r.status === "academy" || r.status === "called-up") &&
              marketGroupOf(r.positions[0] ?? "MC") === group,
          )
          .sort((a, b) => b.ovr - a.ovr || b.potMax - a.potMax)[0];
        return {
          group,
          priority: need?.priority ?? ("low" as const),
          urgency: need?.urgency ?? 0,
          count: report.countByGroup[group] ?? 0,
          quality: report.ratingByGroup[group] ?? 0,
          candidate,
        };
      })
      .sort((a, b) => b.urgency - a.urgency);
  }, [report, rows]);

  return (
    <CentralCard
      icon={Target}
      title="Necesidades del primer equipo"
      subtitle="Qué demarcaciones piden refuerzo y quién puede cubrirlas"
      className="ct-reveal"
    >
      {items.length === 0 ? (
        <p className="cn-empty">El informe de plantilla aún no está disponible.</p>
      ) : (
        <ul className="cn-needs">
          {items.map(({ group, priority, count, quality, candidate }) => (
            <li key={group} data-priority={priority}>
              <div className="cn-needs__head">
                <span className="cn-needs__group">{GROUP_LABEL[group]}</span>
                <span className="cn-needs__tag" data-priority={priority}>
                  {PRIORITY_LABEL[priority]}
                </span>
                <span className="cn-needs__meta">
                  {count} en plantilla · media {Math.round(quality)}
                </span>
              </div>
              {candidate ? (
                <button
                  type="button"
                  className="cn-needs__cand"
                  onClick={() => onOpen(candidate.id)}
                >
                  <span>{candidate.p.name}</span>
                  <span className="cn-needs__cand-meta">
                    {candidate.code} · {candidate.ovr} / <PotRange row={candidate} />
                  </span>
                </button>
              ) : (
                <span className="cn-needs__none">Sin canteranos para este puesto</span>
              )}
            </li>
          ))}
        </ul>
      )}
    </CentralCard>
  );
}

/* ------------------------------------------------------------------ */
/* Cesiones                                                            */
/* ------------------------------------------------------------------ */

export function LoanReportsCard({ rows, onOpen }: { rows: AcademyRow[]; onOpen: Open }) {
  const loaned = rows.filter((r) => r.status === "loaned" && (r.p.loanReports?.length ?? 0) > 0);
  if (!loaned.length) return null;
  return (
    <CentralCard
      icon={BarChart3}
      title="Informes de cesiones"
      subtitle="Último seguimiento de cada cedido"
      className="ct-reveal"
    >
      <ul className="cn-list cn-list--loans">
        {loaned.map((r) => {
          const report = r.p.loanReports?.at(-1);
          if (!report) return null;
          return (
            <li key={r.id}>
              <button type="button" onClick={() => onOpen(r.id)}>
                <span className="min-w-0 flex-1">
                  <span className="cn-list__name">{r.p.name}</span>
                  <span className="cn-list__sub">
                    {formatShortDate(report.date.slice(0, 10))} · {report.minutes} min · nota{" "}
                    {report.averageRating.toFixed(2)}
                  </span>
                  <span className="cn-list__note">{report.note}</span>
                </span>
                <Trend delta={report.delta} />
              </button>
            </li>
          );
        })}
      </ul>
    </CentralCard>
  );
}

/* ------------------------------------------------------------------ */
/* Mentores                                                            */
/* ------------------------------------------------------------------ */

export function MentorsCard({
  rows,
  squad,
  onAssign,
}: {
  rows: AcademyRow[];
  squad: FcPlayer[];
  onAssign: (playerId: number, mentorId: number | null) => Promise<void>;
}) {
  const veterans = useMemo(
    () =>
      squad
        .filter((p) => Number(p.Age) >= 30 && !String(p.ID).startsWith("900"))
        .sort((a, b) => b.OVR - a.OVR),
    [squad],
  );
  const pupils = rows.filter(
    (r) => (r.status === "academy" || r.status === "called-up") && r.age <= 21,
  );
  const active = pupils.filter((r) => r.mentorId);
  const free = pupils.filter((r) => !r.mentorId);
  const [pupil, setPupil] = useState<string>("");
  const [mentor, setMentor] = useState<string>("");
  const mentorName = (id?: number) =>
    squad.find((p) => String(p.ID) === String(id))?.Name ?? "Mentor retirado";

  return (
    <CentralCard
      icon={UserCheck}
      title="Mentores"
      subtitle="Un veterano de 30+ tutela a una promesa"
      className="ct-reveal"
    >
      {active.length > 0 && (
        <ul className="cn-list">
          {active.map((r) => (
            <li key={r.id}>
              <div className="cn-mentor">
                <span className="min-w-0 flex-1">
                  <span className="cn-list__name">{r.p.name}</span>
                  <span className="cn-list__sub">Tutor: {mentorName(r.mentorId)}</span>
                </span>
                <button type="button" className="cn-link" onClick={() => void onAssign(r.id, null)}>
                  Quitar
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {veterans.length === 0 ? (
        <p className="cn-empty">Ningún jugador de tu plantilla tiene 30 años o más.</p>
      ) : free.length === 0 ? (
        <p className="cn-empty">Todas las promesas tienen mentor.</p>
      ) : (
        <div className="cn-assign">
          <select aria-label="Promesa" value={pupil} onChange={(e) => setPupil(e.target.value)}>
            <option value="">Promesa…</option>
            {free.map((r) => (
              <option key={r.id} value={r.id}>
                {r.p.name} · {r.code}
              </option>
            ))}
          </select>
          <select aria-label="Mentor" value={mentor} onChange={(e) => setMentor(e.target.value)}>
            <option value="">Mentor…</option>
            {veterans.map((p) => (
              <option key={String(p.ID)} value={String(p.ID)}>
                {p.Name} · {p.Age}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="cn-btn"
            disabled={!pupil || !mentor}
            onClick={() =>
              void onAssign(Number(pupil), Number(mentor)).then(() => {
                setPupil("");
                setMentor("");
              })
            }
          >
            Asignar
          </button>
        </div>
      )}
    </CentralCard>
  );
}

/* ------------------------------------------------------------------ */
/* Once ideal: el mismo campo y las mismas fichas que Dirección de equipo */
/* ------------------------------------------------------------------ */

const FORMATION_KEY = "cantera.formation";
const DEFAULT_FORMATION: FormationName = "Táctica 4-3-3";

function readFormation(): FormationName {
  if (typeof window === "undefined") return DEFAULT_FORMATION;
  const value = window.localStorage.getItem(FORMATION_KEY) as FormationName | null;
  return value && ALL_FORMATIONS.includes(value) ? value : DEFAULT_FORMATION;
}

export function IdealXICard({ rows, onOpen }: { rows: AcademyRow[]; onOpen: Open }) {
  const [formation, setFormation] = useState<FormationName>(readFormation);
  useEffect(() => {
    window.localStorage.setItem(FORMATION_KEY, formation);
  }, [formation]);

  const { slots } = useMemo(() => {
    const keys = getFormationPositions(formation);
    const pool = [...rows]
      .filter((r) => r.status !== "listed")
      .sort((a, b) => b.ovr - a.ovr || b.potMax - a.potMax);
    const used = new Set<number>();
    const picks = new Map<string, AcademyRow>();
    // 1.º quien juega de verdad en esa demarcación; 2.º cualquiera de su línea.
    for (const key of keys) {
      const code = slotPosCode(key);
      const pick = pool.find((r) => !used.has(r.id) && r.positions.includes(code));
      if (pick) {
        used.add(pick.id);
        picks.set(key, pick);
      }
    }
    for (const key of keys) {
      if (picks.has(key)) continue;
      const line = positionGroupFromCode(slotPosCode(key));
      const pick = pool.find((r) => !used.has(r.id) && r.line === line);
      if (pick) {
        used.add(pick.id);
        picks.set(key, pick);
      }
    }
    return {
      slots: keys.map((key) => ({ key, code: slotPosCode(key), row: picks.get(key) ?? null })),
    };
  }, [rows, formation]);

  const filled = slots.filter((s) => s.row);
  const avg = filled.length
    ? Math.round(filled.reduce((sum, s) => sum + (s.row?.ovr ?? 0), 0) / filled.length)
    : 0;
  const coordinates = FORMATION_COORDINATES[formation];

  return (
    <div className="cn-xi-board ct-reveal">
      <section className="lu-pitch-card" aria-label="Once ideal de la cantera">
        <header className="lu-pitch-card__head">
          <h2>Once ideal</h2>
          <span>
            {formationShort(formation)} · {filled.length}/{slots.length} · media {avg}
          </span>
        </header>
        <FootballPitch>
          {slots.map(({ key, code, row }) => {
            const coords = coordinates[key];
            if (!coords) return null;
            if (!row) {
              return (
                <span
                  key={key}
                  className="lu-slot"
                  data-kind="empty"
                  style={{ top: `${coords.top}%`, left: `${coords.left}%` }}
                  title={`Sin canterano para ${slotText(code)}`}
                >
                  <span className="lu-slot__ring" />
                  <span className="lu-slot__code">{slotText(code)}</span>
                </span>
              );
            }
            return (
              <PlayerNode
                key={key}
                player={{
                  id: String(row.id),
                  name: row.p.name,
                  nation: row.p.nation,
                  rating: row.ovr,
                  position: row.code,
                  slotLabel: code,
                  otherPositions: row.positions.filter((c) => c !== code),
                }}
                coordinates={coords}
                isSelected={false}
                onClick={() => onOpen(row.id)}
              />
            );
          })}
        </FootballPitch>
      </section>

      <div className="cn-xi-side">
        <CentralCard
          icon={LayoutGrid}
          title="Alineación"
          subtitle="Los mejores de la cantera en cada puesto"
        >
          <label className="cn-xi-formation">
            <span className="ct-label">Formación</span>
            <select
              value={formation}
              onChange={(e) => setFormation(e.target.value as FormationName)}
              aria-label="Formación"
            >
              {ALL_FORMATIONS.map((f) => (
                <option key={f} value={f}>
                  {formationShort(f)}
                </option>
              ))}
            </select>
          </label>
          <ul className="cn-list">
            {filled.map(({ key, code, row }) =>
              row ? (
                <li key={key}>
                  <button type="button" onClick={() => onOpen(row.id)}>
                    <span className="sq-pos" data-line={row.line}>
                      {slotText(code)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="cn-list__name">{row.p.name}</span>
                      <span className="cn-list__sub">
                        {plural(row.age, "año", "años")} · POT <PotRange row={row} />
                      </span>
                    </span>
                    <span className="sq-ovr" data-size="sm">
                      {row.ovr}
                    </span>
                  </button>
                </li>
              ) : null,
            )}
          </ul>
        </CentralCard>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Última hornada                                                      */
/* ------------------------------------------------------------------ */

export function IntakeCard({
  rows,
  academy,
  onOpen,
}: {
  rows: AcademyRow[];
  academy: ClubAcademyState | undefined;
  onOpen: Open;
}) {
  const season = academy?.lastIntakeSeason;
  const batch = season ? rows.filter((r) => r.p.joinedSeason === season) : [];
  const avgOvr = batch.length ? Math.round(batch.reduce((s, r) => s + r.ovr, 0) / batch.length) : 0;
  const avgPot = batch.length ? batch.reduce((s, r) => s + r.potMax, 0) / batch.length : 0;
  const best = [...batch].sort((a, b) => b.potMax - a.potMax || b.ovr - a.ovr)[0];
  const stars = batch.length ? intakeStars(avgPot) : 0;
  return (
    <CentralCard
      icon={Users}
      title="Última hornada"
      subtitle={
        season ? `Promoción ${season}/${String(season + 1).slice(2)}` : "Sin promoción registrada"
      }
      className="ct-reveal"
    >
      {batch.length === 0 ? (
        <p className="cn-empty">Ninguno de la última promoción sigue en la academia.</p>
      ) : (
        <div className="cn-intake">
          <div className="cn-stars" role="img" aria-label={`Calidad de la hornada: ${stars} de 5`}>
            {[1, 2, 3, 4, 5].map((n) => (
              <Star key={n} data-on={n <= stars || undefined} aria-hidden="true" />
            ))}
          </div>
          <dl className="cn-effects">
            <div>
              <dt>Jugadores</dt>
              <dd>{batch.length}</dd>
            </div>
            <div>
              <dt>Media</dt>
              <dd>{avgOvr}</dd>
            </div>
            <div>
              <dt>Pot. media</dt>
              <dd>{Math.round(avgPot)}</dd>
            </div>
          </dl>
          {best && (
            <button type="button" className="cn-needs__cand" onClick={() => onOpen(best.id)}>
              <span>Mejor proyecto: {best.p.name}</span>
              <span className="cn-needs__cand-meta">
                {best.code} · {best.ovr} / <PotRange row={best} />
              </span>
            </button>
          )}
        </div>
      )}
    </CentralCard>
  );
}

/* ------------------------------------------------------------------ */
/* Hijos de la cantera                                                 */
/* ------------------------------------------------------------------ */

const OUTCOME_LABEL = {
  promoted: "Ascendido",
  sold: "Traspasado",
  released: "Liberado",
  debut: "Debut",
} as const;

export function LegacyCard({ academy }: { academy: ClubAcademyState | undefined }) {
  const entries = useMemo(
    () =>
      [...(academy?.history ?? [])]
        .filter((h) => h.outcome === "promoted" || h.outcome === "debut" || h.outcome === "sold")
        .sort((a, b) => b.date.localeCompare(a.date))
        .slice(0, 6),
    [academy?.history],
  );
  return (
    <CentralCard
      icon={Award}
      title="Hijos de la cantera"
      subtitle="Ascensos, debuts y traspasos"
      className="ct-reveal"
    >
      {entries.length === 0 ? (
        <p className="cn-empty">
          Todavía no ha salido nadie de la academia. El primer ascenso quedará aquí.
        </p>
      ) : (
        <ul className="cn-list">
          {entries.map((h, i) => (
            <li key={`${h.playerId}-${h.date}-${i}`}>
              <div className="cn-mentor">
                <GraduationCap className="cn-legacy__icon" aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="cn-list__name">{h.playerName}</span>
                  <span className="cn-list__sub">
                    {OUTCOME_LABEL[h.outcome]} · {formatShortDate(h.date.slice(0, 10))}
                  </span>
                  {h.detail && <span className="cn-list__note">{h.detail}</span>}
                </span>
              </div>
            </li>
          ))}
        </ul>
      )}
    </CentralCard>
  );
}
