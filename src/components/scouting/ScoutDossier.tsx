import { useMemo } from "react";
import {
  BadgeCheck,
  CircleAlert,
  CircleMinus,
  EyeOff,
  Footprints,
  Quote,
  Sparkles,
  TrendingDown,
  TrendingUp,
  Trash2,
  X,
} from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { PlayerClubCrest } from "@/components/PlayerClubCrest";
import { CountryFlag } from "@/components/CountryFlag";
import { faceUrl } from "@/lib/playerFaces";
import { resolveCurrentPlayerClub } from "@/lib/playerClub";
import { POS_NAME } from "@/lib/positions";
import type { ScoutingEntry } from "@/lib/transfers/Scouting";
import type { ScoutingEstimate } from "@/lib/transfers/ScoutingReport";
import type { ScoutingReport } from "@/lib/transfers/UserNegotiation";
import { usePlayersStore, type FcPlayer } from "@/store/playersStore";
import { ScoutPhoto, ScoutStars } from "./ScoutIdentity";
import {
  buildDossier,
  estimateMid,
  estimateText,
  positionShort,
  potentialText,
  type Dossier,
  type Estimate,
  type SquadMate,
  type VerdictTone,
} from "./dossier";
import { formatMoney, longDate } from "./scoutingUtils";

const VERDICT_ICON: Record<VerdictTone, typeof BadgeCheck> = {
  ok: BadgeCheck,
  action: CircleAlert,
  bad: CircleMinus,
};

export function playerFaceSrc(player: FcPlayer): string | undefined {
  const raw = player as Record<string, unknown>;
  const url = typeof raw.url === "string" ? raw.url : undefined;
  try {
    return faceUrl(player.ID, url || player.card) || undefined;
  } catch {
    return url || player.card || undefined;
  }
}

/* ---------------- Piezas ---------------- */

/** Hexágono de los seis atributos, con la horquilla del ojeador como franja. */
function AttributeRadar({ dossier }: { dossier: Dossier }) {
  const size = 240;
  const c = size / 2;
  const r = 82;
  const angle = (i: number) => (Math.PI * 2 * i) / 6 - Math.PI / 2;
  const point = (i: number, value: number) => {
    const k = Math.max(0, Math.min(99, value)) / 99;
    return [c + Math.cos(angle(i)) * r * k, c + Math.sin(angle(i)) * r * k] as const;
  };
  const poly = (values: number[]) =>
    values
      .map((v, i) =>
        point(i, v)
          .map((n) => n.toFixed(1))
          .join(","),
      )
      .join(" ");
  const exact = dossier.six.every((a) => a.estimate.exact);
  return (
    <figure className="sc-radar">
      <svg viewBox={`0 0 ${size} ${size}`} role="img" aria-label="Perfil de atributos">
        {[0.25, 0.5, 0.75, 1].map((k) => (
          <polygon key={k} className="sc-radar__ring" points={poly(Array(6).fill(99 * k))} />
        ))}
        {dossier.six.map((_, i) => {
          const [x, y] = point(i, 99);
          return <line key={i} className="sc-radar__axis" x1={c} y1={c} x2={x} y2={y} />;
        })}
        {!exact && (
          <polygon
            className="sc-radar__band"
            points={poly(dossier.six.map((a) => a.estimate.max))}
          />
        )}
        <polygon
          className="sc-radar__shape"
          data-exact={exact || undefined}
          points={poly(dossier.six.map((a) => (exact ? a.estimate.min : estimateMid(a.estimate))))}
        />
        {!exact && (
          <polygon
            className="sc-radar__inner"
            points={poly(dossier.six.map((a) => a.estimate.min))}
          />
        )}
        {dossier.six.map((a, i) => {
          const [x, y] = point(i, 99);
          const dx = x - c;
          const anchor = Math.abs(dx) < 4 ? "middle" : dx > 0 ? "start" : "end";
          const ox = Math.abs(dx) < 4 ? 0 : dx > 0 ? 8 : -8;
          const oy = y < c - 20 ? -10 : y > c + 20 ? 18 : 4;
          return (
            <g key={a.key} className="sc-radar__label">
              <text x={x + ox} y={y + oy} textAnchor={anchor}>
                <tspan className="sc-radar__name">{a.short}</tspan>
                <tspan className="sc-radar__value" dx="5">
                  {estimateText(a.estimate)}
                </tspan>
              </text>
            </g>
          );
        })}
      </svg>
      <figcaption>
        {exact
          ? "Valores exactos: tu ojeador no deja margen de error."
          : "La franja es el margen de error del ojeador; la línea, su mejor estimación."}
      </figcaption>
    </figure>
  );
}

function AttributeBar({ estimate }: { estimate: Estimate }) {
  const mid = estimateMid(estimate);
  const tone = mid >= 80 ? "high" : mid >= 65 ? "mid" : "low";
  return (
    <span className="sc-abar" data-tone={tone} aria-hidden="true">
      <span
        className="sc-abar__band"
        style={{
          left: `${estimate.min}%`,
          width: `${Math.max(1.5, estimate.max - estimate.min)}%`,
        }}
      />
      <span className="sc-abar__fill" style={{ width: `${estimate.min}%` }} />
    </span>
  );
}

function MoneyRow({
  label,
  hint,
  estimate,
  detected,
  suffix = "",
}: {
  label: string;
  hint?: string;
  estimate: ScoutingEstimate;
  detected: boolean;
  suffix?: string;
}) {
  let value: string;
  if (!detected) value = "Sin datos";
  else if (estimate.kind === "unknown") value = "No encontrado";
  else if (estimate.kind === "exact") value = `${formatMoney(estimate.value)}${suffix}`;
  else value = `${formatMoney(estimate.min)} – ${formatMoney(estimate.max)}${suffix}`;
  const spread =
    estimate.kind === "range" && estimate.max > 0
      ? Math.round(((estimate.max - estimate.min) / estimate.max) * 100)
      : 0;
  return (
    <div className="sc-money" data-missing={!detected || estimate.kind === "unknown" || undefined}>
      <dt title={hint}>{label}</dt>
      <dd>
        {value}
        {detected && estimate.kind === "range" && (
          <span className="sc-money__spread" title="Amplitud de la horquilla">
            ±{Math.round(spread / 2)}%
          </span>
        )}
        {detected && estimate.kind === "exact" && <span className="sc-money__spread">exacto</span>}
      </dd>
    </div>
  );
}

function PotentialGauge({ dossier }: { dossier: Dossier }) {
  const { potential, ovr } = dossier;
  const lo = 40;
  const pct = (v: number) => `${Math.max(0, Math.min(100, ((v - lo) / (99 - lo)) * 100))}%`;
  const known = dossier.potentialDetected && potential.kind !== "unknown";
  const min =
    potential.kind === "range" ? potential.min : potential.kind === "exact" ? potential.value : 0;
  const max =
    potential.kind === "range" ? potential.max : potential.kind === "exact" ? potential.value : 0;
  return (
    <div className="sc-pot-gauge">
      <div className="sc-pot-gauge__head">
        <span className="ct-label">Potencial estimado</span>
        <b data-unknown={!known || undefined}>{known ? potentialText(potential) : "?"}</b>
      </div>
      <div className="sc-pot-gauge__track" aria-hidden="true">
        <span className="sc-pot-gauge__now" style={{ width: pct(ovr) }} />
        {known && (
          <span
            className="sc-pot-gauge__band"
            style={{ left: pct(min), width: `calc(${pct(max)} - ${pct(min)} + 0.35rem)` }}
          />
        )}
        <span className="sc-pot-gauge__tick" style={{ left: pct(ovr) }} />
      </div>
      <p>
        {known
          ? max - ovr >= 6
            ? `Media actual ${ovr}: le quedan hasta ${max - ovr} puntos de crecimiento.`
            : `Media actual ${ovr}: está cerca de su techo.`
          : "Tu ojeador no ha podido estimar su potencial en este encargo."}
      </p>
    </div>
  );
}

function SquadFitCard({ dossier, player }: { dossier: Dossier; player: FcPlayer }) {
  const { fit } = dossier;
  const rows: Array<SquadMate & { self?: boolean }> = [
    ...fit.mates.slice(0, 5),
    {
      id: "self",
      name: String(player.Name),
      ovr: dossier.ovr,
      positions: dossier.positions,
      age: dossier.age,
      self: true,
    },
  ].sort((a, b) => b.ovr - a.ovr);
  const top = Math.max(...rows.map((row) => row.ovr), 1);
  const low = Math.max(30, Math.min(...rows.map((row) => row.ovr)) - 8);
  return (
    <section className="sc-dos__card">
      <header className="sc-dos__card-head">
        <h3>Encaje en tu plantilla</h3>
        <span className="sc-rank">
          <b>{fit.rank}.º</b> de {fit.total} {positionShort(fit.position)}
        </span>
      </header>
      <ol className="sc-fit">
        {rows.map((row) => (
          <li key={row.id} data-self={row.self || undefined}>
            <span className="sc-fit__name">{row.self ? `${row.name} (informe)` : row.name}</span>
            <span className="sc-fit__bar" aria-hidden="true">
              <span style={{ width: `${((row.ovr - low) / (top - low || 1)) * 100}%` }} />
            </span>
            <b>{row.ovr}</b>
          </li>
        ))}
      </ol>
      {fit.mates.length === 0 && (
        <p className="sc-dos__muted">No tienes jugadores que actúen de {POS_NAME[fit.position]}.</p>
      )}
    </section>
  );
}

function SeasonStrip({ player }: { player: FcPlayer }) {
  const stats = usePlayersStore((s) => s.stats[String(player.ID)]);
  const d = stats?.dynamicStats;
  const apps = Math.round(Number(d?.seasonAppearances ?? stats?.appearances ?? 0)) || 0;
  const items = [
    { label: "Partidos", value: apps },
    { label: "Goles", value: Math.round(Number(d?.seasonGoals ?? stats?.goals ?? 0)) || 0 },
    {
      label: "Asistencias",
      value: Math.round(Number(d?.seasonAssists ?? stats?.assists ?? 0)) || 0,
    },
    {
      label: "Nota media",
      value:
        d?.seasonAverageRating && apps > 0
          ? Number(d.seasonAverageRating).toLocaleString("es-ES", {
              minimumFractionDigits: 1,
              maximumFractionDigits: 1,
            })
          : "—",
    },
  ];
  return (
    <dl className="sc-season">
      {items.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/* ---------------- Informe ---------------- */

export function ScoutDossier({
  player,
  entry,
  report,
  squad,
  scoutName,
  onClose,
  onDiscard,
}: {
  player: FcPlayer;
  entry: ScoutingEntry;
  report: ScoutingReport | null;
  squad: SquadMate[];
  scoutName: string;
  onClose: () => void;
  onDiscard?: () => void;
}) {
  const dossier = useMemo(
    () => buildDossier(player, entry, report, squad),
    [player, entry, report, squad],
  );
  const club = useMemo(() => {
    try {
      return resolveCurrentPlayerClub(String(player.ID), player);
    } catch {
      return null;
    }
  }, [player]);
  const VerdictIcon = VERDICT_ICON[dossier.verdict.tone];
  const name = String(player.Name ?? "Jugador");

  return (
    <Dialog open onOpenChange={(value) => !value && onClose()}>
      <DialogContent className="rn-dialog mk-dialog sc-dos max-w-[68rem] gap-0 overflow-hidden p-0 [&>button:last-child]:hidden">
        <header className="sc-dos__hero">
          <button type="button" onClick={onClose} className="rn-close" aria-label="Cerrar informe">
            <X aria-hidden="true" />
          </button>
          <div className="sc-dos__file">
            <span>Informe de ojeo</span>
            <span aria-hidden="true">·</span>
            <span>Expediente {dossier.fileNumber}</span>
            <span aria-hidden="true">·</span>
            <span>Entregado el {longDate(entry.readyAt)}</span>
          </div>

          <div className="sc-dos__id">
            <div className="sc-dos__photo">
              <PlayerFace
                name={name}
                image={playerFaceSrc(player)}
                role={roleFromPosition(player.Position)}
                size={108}
                shape="square"
              />
              <span className="sc-dos__ovr" title="Media actual">
                {dossier.ovr}
              </span>
            </div>
            <div className="min-w-0">
              <DialogTitle className="sc-dos__name">{name}</DialogTitle>
              <DialogDescription asChild>
                <div className="sc-dos__meta">
                  <span className="sc-dos__pos">
                    {dossier.positions.map((code, i) => (
                      <span key={code} data-main={i === 0 || undefined}>
                        {positionShort(code)}
                      </span>
                    ))}
                  </span>
                  <span>{dossier.age} años</span>
                  {player.Nation && (
                    <span className="sc-dos__nation">
                      <CountryFlag country={player.Nation} size="sm" />
                      {player.Nation}
                    </span>
                  )}
                  {club && (
                    <span className="sc-dos__club">
                      <PlayerClubCrest playerId={player.ID} player={player} size={18} />
                      {club.isFreeAgent ? "Sin equipo" : club.teamName}
                    </span>
                  )}
                </div>
              </DialogDescription>
              <ul className="sc-dos__facts">
                {dossier.foot && (
                  <li>
                    <Footprints aria-hidden="true" />
                    {dossier.foot}
                  </li>
                )}
                {dossier.weakFoot !== null && (
                  <li title="Pierna mala (1–5)">
                    Pierna mala <b>{"★".repeat(dossier.weakFoot)}</b>
                    <i>{"★".repeat(Math.max(0, 5 - dossier.weakFoot))}</i>
                  </li>
                )}
                {dossier.skillMoves !== null && (
                  <li title="Filigranas (1–5)">
                    Filigranas <b>{"★".repeat(dossier.skillMoves)}</b>
                    <i>{"★".repeat(Math.max(0, 5 - dossier.skillMoves))}</i>
                  </li>
                )}
                {dossier.transferListed && <li data-tone="ok">Transferible</li>}
                {dossier.wantsOut && <li data-tone="ok">Quiere salir</li>}
              </ul>
            </div>
            <div className="sc-stamp" data-tone={dossier.verdict.tone}>
              <VerdictIcon aria-hidden="true" />
              <span>{dossier.verdict.label}</span>
            </div>
          </div>
          <p className="sc-dos__reason" data-tone={dossier.verdict.tone}>
            {dossier.verdict.reason}
          </p>
        </header>

        <div className="sc-dos__body">
          <div className="sc-dos__grid">
            <div className="sc-dos__col">
              <section className="sc-dos__card">
                <header className="sc-dos__card-head">
                  <h3>Perfil</h3>
                  <span className="sc-dos__muted">
                    {dossier.isGoalkeeper ? "Atributos de portero" : "Seis atributos principales"}
                  </span>
                </header>
                <AttributeRadar dossier={dossier} />
              </section>

              <section className="sc-dos__card sc-note">
                <Quote className="sc-note__mark" aria-hidden="true" />
                <p>{dossier.note}</p>
                <footer>
                  <ScoutPhoto name={scoutName} size={36} />
                  <span>
                    <b>{scoutName}</b>
                    <ScoutStars rating={entry.scoutRating} />
                  </span>
                </footer>
              </section>
            </div>

            <div className="sc-dos__col">
              <section className="sc-dos__card">
                <PotentialGauge dossier={dossier} />
              </section>

              <section className="sc-dos__card sc-traits">
                <div>
                  <h3>
                    <TrendingUp aria-hidden="true" />
                    Fortalezas
                  </h3>
                  {dossier.strengths.length ? (
                    <ul>
                      {dossier.strengths.map((trait) => (
                        <li key={trait.label}>
                          <span>{trait.label}</span>
                          <b>{estimateText(trait.estimate)}</b>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="sc-dos__muted">Nada que destaque entre lo observado.</p>
                  )}
                </div>
                <div>
                  <h3 data-tone="bad">
                    <TrendingDown aria-hidden="true" />A mejorar
                  </h3>
                  {dossier.weaknesses.length ? (
                    <ul>
                      {dossier.weaknesses.map((trait) => (
                        <li key={trait.label}>
                          <span>{trait.label}</span>
                          <b>{estimateText(trait.estimate)}</b>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="sc-dos__muted">Sin carencias claras para su posición.</p>
                  )}
                </div>
                {dossier.playStyles.length > 0 && (
                  <div className="sc-traits__styles">
                    <h3>
                      <Sparkles aria-hidden="true" />
                      Estilos de juego
                    </h3>
                    <ul>
                      {dossier.playStyles.map((style) => (
                        <li key={style} data-plus={style.endsWith("+") || undefined}>
                          {style}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </section>

              <SquadFitCard dossier={dossier} player={player} />

              <section className="sc-dos__card">
                <header className="sc-dos__card-head">
                  <h3>Valoración económica</h3>
                  <span className="sc-dos__muted">Estimaciones del ojeador</span>
                </header>
                <dl className="sc-moneys">
                  <MoneyRow label="Valor de mercado" {...dossier.money.value} />
                  <MoneyRow
                    label="Precio que pide su club"
                    hint="Lo que su club pediría hoy por el traspaso"
                    {...dossier.money.asking}
                  />
                  <MoneyRow label="Salario actual" suffix="/año" {...dossier.money.salary} />
                  <MoneyRow
                    label="Salario que pediría"
                    suffix="/año"
                    {...dossier.money.wageDemand}
                  />
                </dl>
                <p className="sc-dos__muted">
                  {dossier.contractYearsLeft !== null &&
                    `Contrato: ${dossier.contractYearsLeft} ${dossier.contractYearsLeft === 1 ? "temporada" : "temporadas"} más. `}
                  {dossier.competition > 0
                    ? `${dossier.competition} ${dossier.competition === 1 ? "club más lo sigue" : "clubes más lo siguen"}.`
                    : "Ningún otro club lo sigue de cerca."}
                </p>
              </section>
            </div>
          </div>

          <section className="sc-dos__card">
            <header className="sc-dos__card-head">
              <h3>Atributos detallados</h3>
              <span className="sc-dos__muted">
                {dossier.observedCount} de {dossier.totalCount} observados
              </span>
            </header>
            {dossier.totalCount === 0 ? (
              <p className="sc-dos__muted">
                No hay datos detallados de este jugador; el perfil de arriba es todo lo que se sabe.
              </p>
            ) : (
              <div className="sc-attrs">
                {dossier.groups.map((group) => (
                  <div key={group.id} className="sc-attrs__group">
                    <h4>{group.label}</h4>
                    <ul>
                      {group.items.map((item) => (
                        <li key={item.key} data-hidden={!item.observed || undefined}>
                          <span className="sc-attrs__label">{item.label}</span>
                          {item.estimate ? (
                            <>
                              <AttributeBar estimate={item.estimate} />
                              <b>{estimateText(item.estimate)}</b>
                            </>
                          ) : (
                            <span className="sc-attrs__hidden">
                              <EyeOff aria-hidden="true" />
                              Sin observar
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="sc-dos__card">
            <header className="sc-dos__card-head">
              <h3>Esta temporada</h3>
            </header>
            <SeasonStrip player={player} />
          </section>

          {onDiscard && (
            <div className="sc-dos__foot">
              <button type="button" className="ct-btn ct-btn--ghost ct-btn--sm" onClick={onDiscard}>
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                Eliminar informe
              </button>
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
