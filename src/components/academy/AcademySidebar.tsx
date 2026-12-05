import { useMemo, useState } from "react";
import {
  Award,
  BarChart3,
  Calendar,
  GitCompareArrows,
  GraduationCap,
  LayoutGrid,
  Star,
  Target,
  TrendingUp,
  UserCheck,
  Users,
  Wrench,
} from "lucide-react";
import { CentralCard } from "@/components/central/CentralCard";
import { formatShortDate } from "@/components/central/centralUtils";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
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
  promotionScore,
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
/* Candidatos a subir + ventana                                        */
/* ------------------------------------------------------------------ */

export function CandidatesCard({
  rows,
  isMarketOpen,
  onOpen,
}: {
  rows: AcademyRow[];
  isMarketOpen: boolean;
  onOpen: Open;
}) {
  const top = useMemo(
    () =>
      rows
        .filter((r) => r.ready && (r.status === "academy" || r.status === "called-up"))
        .sort((a, b) => promotionScore(b) - promotionScore(a))
        .slice(0, 5),
    [rows],
  );
  return (
    <CentralCard
      icon={TrendingUp}
      title="Candidatos a subir"
      subtitle="Los más cerca del primer equipo"
      className="ct-reveal"
    >
      <p className="cn-window" data-open={isMarketOpen || undefined}>
        <Calendar aria-hidden="true" />
        {isMarketOpen
          ? "Ventana abierta: buen momento para renovar, ceder o traspasar."
          : "Mercado cerrado: cesiones y ventas esperan a la próxima ventana."}
      </p>
      {top.length === 0 ? (
        <p className="cn-empty">Nadie reúne aún los 18 años y la media 55 necesarios.</p>
      ) : (
        <ul className="cn-list">
          {top.map((r) => (
            <li key={r.id}>
              <button type="button" onClick={() => onOpen(r.id)}>
                <PlayerFace
                  name={r.p.name}
                  role={roleFromPosition(r.p.positions[0] ?? "MC")}
                  size={30}
                />
                <span className="min-w-0 flex-1">
                  <span className="cn-list__name">{r.p.name}</span>
                  <span className="cn-list__sub">
                    {r.code} · {plural(r.age, "año", "años")} · POT <PotRange row={r} />
                  </span>
                </span>
                <span className="sq-ovr" data-size="sm">
                  {r.ovr}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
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
/* Comparador + evolución                                              */
/* ------------------------------------------------------------------ */

function evolutionOf(row: AcademyRow): number[] {
  const points: number[] = [];
  for (const season of row.p.academyCareerSeasons ?? []) points.push(season.finalOVR);
  const s = row.p.academyStats;
  if (s?.startingOvr != null) points.push(s.startingOvr);
  for (const m of s?.monthlyStats ?? []) if (m.ovr != null) points.push(m.ovr);
  points.push(Number(row.p.internalOvr ?? row.p.ovr));
  return points;
}

function Sparkline({ a, b }: { a: number[]; b?: number[] }) {
  const all = [...a, ...(b ?? [])];
  const lo = Math.floor(Math.min(...all)) - 1;
  const hi = Math.ceil(Math.max(...all)) + 1;
  const w = 260,
    h = 64,
    pad = 6;
  const path = (values: number[]) =>
    values
      .map((v, i) => {
        const x = pad + (values.length === 1 ? 0 : (i * (w - pad * 2)) / (values.length - 1));
        const y = h - pad - ((v - lo) / Math.max(1, hi - lo)) * (h - pad * 2);
        return `${i ? "L" : "M"}${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(" ");
  return (
    <svg
      className="cn-spark"
      viewBox={`0 0 ${w} ${h}`}
      role="img"
      aria-label="Evolución de la media"
    >
      <line x1="0" x2={w} y1={h - pad} y2={h - pad} />
      {b && b.length > 1 && <path d={path(b)} data-series="b" />}
      {a.length > 1 && <path d={path(a)} data-series="a" />}
    </svg>
  );
}

export function CompareCard({ rows, onOpen }: { rows: AcademyRow[]; onOpen: Open }) {
  const ranked = useMemo(
    () => [...rows].sort((a, b) => promotionScore(b) - promotionScore(a)),
    [rows],
  );
  const [aId, setAId] = useState<number | null>(null);
  const [bId, setBId] = useState<number | null>(null);
  const a = ranked.find((r) => r.id === aId) ?? ranked[0];
  const b = ranked.find((r) => r.id === bId) ?? ranked.find((r) => r.id !== a?.id) ?? null;
  if (!a) return null;

  const metrics: {
    label: string;
    va: number;
    vb: number | null;
    fmt?: (v: number) => string;
    lowerIsBetter?: boolean;
  }[] = [
    { label: "Media", va: a.ovr, vb: b?.ovr ?? null },
    { label: "Pot. máx.", va: a.potMax, vb: b?.potMax ?? null },
    { label: "Edad", va: a.age, vb: b?.age ?? null, lowerIsBetter: true },
    { label: "Partidos", va: a.apps, vb: b?.apps ?? null },
    { label: "Nota", va: a.rating, vb: b?.rating ?? null, fmt: (v) => (v ? v.toFixed(1) : "—") },
  ];

  return (
    <CentralCard
      icon={GitCompareArrows}
      title="Comparador y evolución"
      subtitle="Dos promesas frente a frente"
      className="ct-reveal"
    >
      <div className="cn-compare">
        <div className="cn-compare__pick">
          <select
            aria-label="Primera promesa"
            value={a.id}
            onChange={(e) => setAId(Number(e.target.value))}
          >
            {ranked.map((r) => (
              <option key={r.id} value={r.id}>
                {r.p.name} · {r.ovr}
              </option>
            ))}
          </select>
          <span aria-hidden="true">vs</span>
          <select
            aria-label="Segunda promesa"
            value={b?.id ?? ""}
            onChange={(e) => setBId(Number(e.target.value))}
          >
            {ranked
              .filter((r) => r.id !== a.id)
              .map((r) => (
                <option key={r.id} value={r.id}>
                  {r.p.name} · {r.ovr}
                </option>
              ))}
          </select>
        </div>

        <div className="cn-compare__names">
          <button type="button" onClick={() => onOpen(a.id)} data-series="a">
            {a.p.name}
          </button>
          {b && (
            <button type="button" onClick={() => onOpen(b.id)} data-series="b">
              {b.p.name}
            </button>
          )}
        </div>

        <ul className="cn-bars">
          {metrics.map((m) => {
            const fmt = m.fmt ?? ((v: number) => String(Math.round(v)));
            const max = Math.max(m.va, m.vb ?? 0, 1);
            const aWins = m.vb !== null && (m.lowerIsBetter ? m.va < m.vb : m.va > m.vb);
            const bWins = m.vb !== null && (m.lowerIsBetter ? m.vb < m.va : m.vb > m.va);
            return (
              <li key={m.label}>
                <span className="cn-bars__val" data-win={aWins || undefined}>
                  {fmt(m.va)}
                </span>
                <span className="cn-bars__track">
                  <span data-series="a" style={{ width: `${(m.va / max) * 100}%` }} />
                  {m.vb !== null && (
                    <span data-series="b" style={{ width: `${(m.vb / max) * 100}%` }} />
                  )}
                </span>
                <span className="cn-bars__label">{m.label}</span>
                <span className="cn-bars__val" data-win={bWins || undefined}>
                  {m.vb !== null ? fmt(m.vb) : "—"}
                </span>
              </li>
            );
          })}
        </ul>

        <div>
          <p className="ct-label">Evolución de la media</p>
          <Sparkline a={evolutionOf(a)} b={b ? evolutionOf(b) : undefined} />
          <p className="cn-spark__note">
            {a.p.name.split(" ").slice(-1)[0]} <Trend delta={a.delta} />
            {b && (
              <>
                {" "}
                · {b.p.name.split(" ").slice(-1)[0]} <Trend delta={b.delta} />
              </>
            )}
          </p>
        </div>
      </div>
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
/* Once ideal                                                          */
/* ------------------------------------------------------------------ */

const XI_ROWS: { line: "FWD" | "MID" | "DEF" | "GK"; slots: string[] }[] = [
  { line: "FWD", slots: ["EI", "DC", "ED"] },
  { line: "MID", slots: ["MC", "MCO", "MC"] },
  { line: "DEF", slots: ["LI", "DFC", "DFC", "LD"] },
  { line: "GK", slots: ["GK"] },
];

export function IdealXICard({ rows, onOpen }: { rows: AcademyRow[]; onOpen: Open }) {
  const xi = useMemo(() => {
    const used = new Set<number>();
    const pool = [...rows].sort((a, b) => b.ovr - a.ovr || b.potMax - a.potMax);
    return XI_ROWS.map(({ line, slots }) => ({
      line,
      players: slots.map((slot) => {
        const pick =
          pool.find((r) => !used.has(r.id) && r.positions.includes(slot as never)) ??
          pool.find((r) => !used.has(r.id) && r.line === line);
        if (pick) used.add(pick.id);
        return { slot, row: pick ?? null };
      }),
    }));
  }, [rows]);
  const picked = xi.flatMap((l) => l.players).filter((s) => s.row);
  const avg = picked.length
    ? Math.round(picked.reduce((s, x) => s + (x.row?.ovr ?? 0), 0) / picked.length)
    : 0;

  return (
    <CentralCard
      icon={LayoutGrid}
      title="Once ideal de la cantera"
      subtitle={picked.length ? `4-3-3 · media ${avg}` : "4-3-3"}
      className="ct-reveal"
    >
      <div className="cn-xi" role="group" aria-label="Once ideal">
        {xi.map(({ line, players }) => (
          <div key={line} className="cn-xi__row" data-line={line}>
            {players.map(({ slot, row }, i) =>
              row ? (
                <button
                  key={`${slot}-${i}`}
                  type="button"
                  className="cn-xi__slot"
                  data-line={row.line}
                  onClick={() => onOpen(row.id)}
                  title={`${row.p.name} · ${row.ovr}`}
                >
                  <PlayerFace
                    name={row.p.name}
                    role={roleFromPosition(row.p.positions[0] ?? "MC")}
                    size={30}
                  />
                  <span className="cn-xi__name">{row.p.name.split(" ").slice(-1)[0]}</span>
                  <span className="cn-xi__meta">
                    {slot === "GK" ? "POR" : slot} · {row.ovr}
                  </span>
                </button>
              ) : (
                <span key={`${slot}-${i}`} className="cn-xi__slot cn-xi__slot--empty">
                  <span className="cn-xi__name">Vacante</span>
                  <span className="cn-xi__meta">{slot === "GK" ? "POR" : slot}</span>
                </span>
              ),
            )}
          </div>
        ))}
      </div>
    </CentralCard>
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
