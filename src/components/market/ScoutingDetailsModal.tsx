import { Component, type ComponentType, type ErrorInfo, type ReactNode } from "react";
import { useState } from "react";
import { DoorOpen, FileSearch, Tag, X } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { faceUrl } from "@/lib/playerFaces";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { CountryFlag } from "@/components/CountryFlag";
import { getScoutCapabilities, type ScoutRating, type ScoutingEntry } from "@/lib/transfers/Scouting";
import { buildPositions, formatShortPositions } from "@/lib/positions";
import type { ScoutingReport } from "@/lib/transfers/UserNegotiation";
import { estimateScoutingMoney, estimateScoutingPotential, isScoutingFieldDetected } from "@/lib/transfers/ScoutingReport";
import { formatEuro, mapEaPosition, usePlayersStore, type FcPlayer, type PlayerStats } from "@/store/playersStore";
import { PlayerClubCrest } from "@/components/PlayerClubCrest";
import { resolveCurrentPlayerClub } from "@/lib/playerClub";

type ScoutFieldKey = "potential" | "marketValue" | "salary" | "askingPrice" | "wageDemand";

function safeNumber(value: unknown, fallback = 0): number {
  const parsed = typeof value === "number" ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function safeText(value: unknown, fallback = "—"): string {
  const text = String(value ?? "").trim();
  return text || fallback;
}

function safeFormatEuro(value: unknown): string {
  try {
    return formatEuro(Math.max(0, safeNumber(value)));
  } catch {
    const amount = Math.max(0, safeNumber(value));
    if (amount >= 1_000_000) return `€${(amount / 1_000_000).toFixed(2)}M`;
    if (amount >= 1_000) return `€${(amount / 1_000).toFixed(2)}K`;
    return `€${amount.toFixed(2)}`;
  }
}

function safeRating(entry?: ScoutingEntry | null): ScoutRating {
  const value = safeNumber(entry?.scoutRating, 0.5);
  return ([0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5] as const).includes(value as ScoutRating) ? value as ScoutRating : 0.5;
}

function safePositions(player: FcPlayer): ReturnType<typeof buildPositions> {
  try {
    return buildPositions(player?.Position, player?.["Alternative positions"]);
  } catch {
    return [];
  }
}

function safeDetected(entry: ScoutingEntry | null | undefined, field: ScoutFieldKey): boolean {
  if (!entry) return false;
  try {
    return isScoutingFieldDetected(entry, field);
  } catch {
    return false;
  }
}

function safeCapabilities(entry: ScoutingEntry | null | undefined) {
  const fallback = { fieldsDetected: 2, precision: 2, minSlots: 2, maxSlots: 2, slots: 2, minDays: 11, maxDays: 12 };
  if (!entry) return { fieldsDetected: 5, precision: 5, minSlots: 10, maxSlots: 10, slots: 10, minDays: 2, maxDays: 3 };
  try {
    return getScoutCapabilities(safeRating(entry));
  } catch {
    return fallback;
  }
}

function safeEstimateMoney(value: unknown, entry: ScoutingEntry | null | undefined, field: string) {
  if (!entry) return { kind: "unknown" } as const;
  try {
    return estimateScoutingMoney(safeNumber(value), entry, field);
  } catch {
    return { kind: "unknown" } as const;
  }
}

function safeEstimatePotential(value: unknown, minimumOverall: unknown, entry: ScoutingEntry | null | undefined) {
  const safeValue = Math.max(1, Math.round(safeNumber(value, 1)));
  const safeOvr = Math.max(1, Math.round(safeNumber(minimumOverall, safeValue)));
  if (!entry) return { kind: "exact", value: safeValue } as const;
  try {
    return estimateScoutingPotential(safeValue, entry, safeOvr);
  } catch {
    // Último respaldo: nunca se muestra un mínimo por debajo de la media.
    return { kind: "range", min: Math.min(safeOvr, safeValue), max: Math.max(safeOvr, Math.min(99, safeValue + 1)) } as const;
  }
}

function formatEstimate(estimate: ReturnType<typeof safeEstimateMoney>): string {
  if (estimate.kind === "unknown") return "—";
  if (estimate.kind === "exact") return safeFormatEuro(estimate.value);
  return `${safeFormatEuro(estimate.min)} – ${safeFormatEuro(estimate.max)}`;
}

function safeStats(player: FcPlayer): PlayerStats | undefined {
  try {
    const stats = usePlayersStore.getState()?.stats;
    const raw = stats?.[String(player.ID)];
    return raw && typeof raw === "object" ? raw : undefined;
  } catch {
    return undefined;
  }
}

function initialsFor(value: string): string {
  const initials = value
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0).toUpperCase())
    .join("");
  return initials || "J";
}

function safeFaceSrc(player: FcPlayer): string | undefined {
  try {
    const rawUrl = typeof (player as any)?.url === "string" ? (player as any).url : undefined;
    const rawCard = typeof player.card === "string" ? player.card : undefined;
    const resolved = faceUrl(player.ID, rawUrl || rawCard);
    return typeof resolved === "string" && resolved.trim() ? resolved : undefined;
  } catch {
    const rawUrl = typeof (player as any)?.url === "string" ? (player as any).url : undefined;
    const rawCard = typeof player.card === "string" ? player.card : undefined;
    return rawUrl?.trim() || rawCard?.trim() || undefined;
  }
}

function SafePlayerFace({ player, size = 76 }: { player: FcPlayer; size?: number }) {
  const name = safeText(player.Name, "Jugador");
  const src = safeFaceSrc(player);
  let role: ReturnType<typeof roleFromPosition> = "MID";
  try {
    role = roleFromPosition(player.Position);
  } catch {
    role = "MID";
  }

  return (
    <PlayerFace
      name={name}
      image={src}
      role={role}
      size={size}
    />
  );
}

type ReportTab = "report" | "season" | "contract";

/** Bloque con título, como en la ficha del jugador de Plantilla. */
function Section({ title, aside, children }: { title: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="pd-section">
      <header className="pd-section__head">
        <h3>{title}</h3>
        {aside}
      </header>
      {children}
    </section>
  );
}

function Stat({ label, value, tone, hint }: { label: string; value: ReactNode; tone?: string; hint?: string }) {
  return (
    <div className="pd-stat" data-tone={tone} title={hint}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}

/** Dato que el ojeador puede no haber detectado. */
function ScoutStat({ label, value, detected }: { label: string; value: ReactNode; detected: boolean }) {
  return (
    <div className="pd-stat mk-scout-stat" data-unknown={!detected || undefined}>
      <dt>{label}</dt>
      <dd>{detected ? value : "No detectado"}</dd>
    </div>
  );
}

/** Cabecera común del informe: la misma que la ficha del jugador. */
function ReportHero({
  player,
  ovr,
  potentialText,
  badges,
  eyebrow,
  onClose,
  children,
}: {
  player: FcPlayer;
  ovr: number;
  potentialText?: string | null;
  badges?: Array<{ key: string; label: string; tone?: string; icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }> }>;
  eyebrow: string;
  onClose: () => void;
  children?: ReactNode;
}) {
  const currentClub = resolveCurrentPlayerClub(player.ID, player);
  const positions = safePositions(player);
  const line = (() => {
    try {
      return mapEaPosition(String(player.Position));
    } catch {
      return "MID";
    }
  })();
  return (
    <header className="pd-hero" data-line={line}>
      <div className="pd-hero__bar">
        <span className="pd-hero__club">
          <PlayerClubCrest playerId={player.ID} player={player} size={22} />
          <span className="truncate">{currentClub.teamName}</span>
        </span>
        <div className="pd-hero__nav">
          <span className="pd-hero__count">{eyebrow}</span>
          <button type="button" onClick={onClose} aria-label="Cerrar informe" className="pd-hero__close">
            <X aria-hidden="true" />
          </button>
        </div>
      </div>
      <div className="pd-hero__body">
        <div className="pd-photo">
          <SafePlayerFace player={player} size={112} />
        </div>
        <div className="pd-hero__ratings">
          <div className="pd-rating" data-tone={ovr >= 85 ? "elite" : ovr >= 78 ? "high" : ovr >= 70 ? "mid" : "low"}>
            <span className="pd-rating__value">{ovr}</span>
            <span className="pd-rating__label">Media</span>
          </div>
          <div className="pd-rating pd-rating--pot">
            <span className="pd-rating__value">{potentialText ?? "?"}</span>
            <span className="pd-rating__label">Pot. estimado</span>
          </div>
        </div>
        <div className="pd-hero__info">
          <DialogTitle className="pd-name">{safeText(player.Name, "Jugador")}</DialogTitle>
          <div className="pd-positions">
            {positions[0] && (
              <span className="sq-pos" data-line={line}>
                {formatShortPositions(positions.slice(0, 1))}
              </span>
            )}
            {positions.slice(1).map((code) => (
              <span key={code} className="pd-positions__alt">
                {formatShortPositions([code])}
              </span>
            ))}
          </div>
          <DialogDescription className="pd-meta flex items-center gap-1.5">
            <CountryFlag country={player.Nation} size="sm" />
            <span>
              {Math.round(safeNumber(player.Age))} años{player.Nation ? ` · ${player.Nation}` : ""}
            </span>
          </DialogDescription>
          {badges && badges.length > 0 && (
            <ul className="pd-badges">
              {badges.map(({ key, icon: Icon, label, tone }) => (
                <li key={key} data-tone={tone}>
                  <Icon aria-hidden={true} />
                  {label}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      {children}
    </header>
  );
}

function teamStyle(player: FcPlayer): Record<string, string> {
  try {
    const team = resolveCurrentPlayerClub(player.ID, player).team as { color?: string; secondaryColor?: string } | null;
    return {
      ["--pd-club"]: team?.color || "var(--primary)",
      ["--pd-club2"]: team?.secondaryColor || team?.color || "var(--primary)",
    };
  } catch {
    return {};
  }
}

class ReportModalBoundary extends Component<
  { children: ReactNode; player: FcPlayer; open: boolean; onClose: () => void },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: Error, _info: ErrorInfo) {
    console.error("Error interno del informe de ojeador; se muestra la vista segura.", error);
  }

  render() {
    if (!this.state.failed) return this.props.children;
    const player = this.props.player;
    return (
      <Dialog open={this.props.open} onOpenChange={(value) => !value && this.props.onClose()}>
        <DialogContent
          className="pd-dialog max-w-3xl gap-0 overflow-hidden border-0 p-0 [&>button:last-child]:hidden"
          style={teamStyle(player)}
        >
          <ReportHero
            player={player}
            ovr={Math.round(safeNumber(player?.OVR))}
            eyebrow="Informe de ojeador"
            onClose={this.props.onClose}
          />
          <div className="pd-body">
            <p className="pd-note">
              Este informe tiene datos antiguos que no se pueden mostrar. Vuelve a pedirlo para obtener la información del
              ojeador.
            </p>
          </div>
        </DialogContent>
      </Dialog>
    );
  }
}

function ScoutingDetailsModalBody({
  player,
  report,
  scoutingEntry,
  open,
  onClose,
}: {
  player: FcPlayer;
  report: ScoutingReport | null;
  scoutingEntry?: ScoutingEntry | null;
  open: boolean;
  onClose: () => void;
}) {
  const playerName = safeText(player.Name, "Jugador");
  const positions = safePositions(player);
  const alternatives = positions.slice(1);
  const rating = safeRating(scoutingEntry);
  const capabilities = safeCapabilities(scoutingEntry);
  const safeOvr = Math.max(0, Math.round(safeNumber(player.OVR)));
  const rawPotential = safeNumber(player.potential, safeOvr);
  const safePotential = Math.max(safeOvr, Math.round(rawPotential));
  const valuation = report?.valuation;
  const marketValue = safeNumber(valuation?.marketValue);
  const potential = safeEstimatePotential(safePotential, safeOvr, scoutingEntry);
  const salary = safeEstimateMoney(report?.salary, scoutingEntry, "salary");
  const value = safeEstimateMoney(marketValue, scoutingEntry, "value");
  const askingPrice = safeEstimateMoney(report?.askingPrice, scoutingEntry, "asking");
  const wageDemand = safeEstimateMoney(report?.wageDemand, scoutingEntry, "wage-demand");
  const stats = safeStats(player);
  const dynamicStats = stats?.dynamicStats;
  const seasonAppearances = Math.round(safeNumber(dynamicStats?.seasonAppearances ?? stats?.appearances));
  const seasonGoals = Math.round(safeNumber(dynamicStats?.seasonGoals ?? stats?.goals));
  const seasonAssists = Math.round(safeNumber(dynamicStats?.seasonAssists ?? stats?.assists));
  const seasonMVPs = Math.round(safeNumber(dynamicStats?.seasonMVPs ?? stats?.motm));
  const seasonCleanSheets = Math.round(safeNumber(dynamicStats?.seasonCleanSheets ?? stats?.cleanSheets));
  const history = Array.isArray(dynamicStats?.formHistory)
    ? dynamicStats.formHistory.filter((value): value is number => Number.isFinite(Number(value))).map(Number)
    : Array.isArray(stats?.formHistory)
      ? stats.formHistory.filter((value): value is number => Number.isFinite(Number(value))).map(Number)
      : [];
  const dynamicRating = dynamicStats ? safeNumber(dynamicStats.seasonAverageRating, NaN) : NaN;
  const seasonAverageRating = Number.isFinite(dynamicRating)
    ? dynamicRating
    : history.length > 0
      ? history.reduce((sum, value) => sum + value, 0) / history.length
      : null;
  const yellowCards = Math.round(safeNumber(stats?.yellowCards));
  const redCards = Math.round(safeNumber(stats?.redCards));
  const reportReleaseClause = report ? safeNumber(report.releaseClause) : NaN;
  const reportContractYears = report ? Math.max(0, Math.round(safeNumber(report.contractYearsLeft))) : null;
  const ratingLabel = `${rating.toLocaleString("es-ES")}★`;
  const precisionLabel = `${safeNumber(capabilities.precision, 2).toLocaleString("es-ES")} / 5`;
  const faceFallbackName = initialsFor(playerName);
  const currentClub = resolveCurrentPlayerClub(player.ID, player);

  const [tab, setTab] = useState<ReportTab>("report");
  const potentialDetected = safeDetected(scoutingEntry, "potential");
  const potentialText = !scoutingEntry
    ? null
    : potentialDetected
      ? potential.kind === "exact"
        ? String(potential.value)
        : potential.kind === "range"
          ? `${potential.min}–${potential.max}`
          : null
      : null;
  const isGk = String(player.Position).toUpperCase() === "GK";
  const badges: Array<{ key: string; label: string; tone?: string; icon: typeof Tag }> = [];
  if (report?.transferListed) badges.push({ key: "sale", label: "En venta", icon: Tag });
  if (report?.wantsOut) badges.push({ key: "out", label: "Quiere salir", icon: DoorOpen, tone: "warn" });
  if (report && !report.available) badges.push({ key: "nt", label: "Intransferible", icon: Tag, tone: "bad" });

  const tabs: Array<{ key: ReportTab; label: string }> = [
    { key: "report", label: "Informe" },
    { key: "season", label: "Temporada" },
    { key: "contract", label: "Contrato y mercado" },
  ];

  return (
    <Dialog open={open} onOpenChange={(value) => !value && onClose()}>
      <DialogContent
        className="pd-dialog max-w-3xl gap-0 overflow-hidden border-0 p-0 [&>button:last-child]:hidden"
        style={teamStyle(player)}
      >
        <ReportHero
          player={player}
          ovr={safeOvr}
          potentialText={potentialText}
          badges={badges}
          eyebrow={scoutingEntry ? `Informe · ${ratingLabel}` : "Sin informe"}
          onClose={onClose}
        >
          <div className="pd-tabs" role="tablist" aria-label="Secciones del informe">
            {tabs.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => setTab(t.key)}
              >
                {t.label}
              </button>
            ))}
          </div>
        </ReportHero>

        <div className="pd-body" role="tabpanel">
          {tab === "report" && (
            <>
              {scoutingEntry ? (
                <>
                  <Section
                    title="Lo que ha visto el ojeador"
                    aside={
                      <span className="pd-aside">
                        {capabilities.fieldsDetected}/5 datos · precisión {precisionLabel}
                      </span>
                    }
                  >
                    <dl className="pd-stats">
                      <ScoutStat label="Potencial" value={potentialText ?? "—"} detected={potentialDetected} />
                      <ScoutStat label="Valor de mercado" value={formatEstimate(value)} detected={safeDetected(scoutingEntry, "marketValue")} />
                    </dl>
                  </Section>
                  <Section title="Lo que costaría">
                    <dl className="pd-stats">
                      <ScoutStat label="Precio que pide el club" value={formatEstimate(askingPrice)} detected={safeDetected(scoutingEntry, "askingPrice")} />
                      <ScoutStat label="Salario actual" value={`${formatEstimate(salary)}/año`} detected={safeDetected(scoutingEntry, "salary")} />
                      <ScoutStat label="Salario que pediría" value={`${formatEstimate(wageDemand)}/año`} detected={safeDetected(scoutingEntry, "wageDemand")} />
                    </dl>
                  </Section>
                  <p className="pd-note">
                    Las cifras son estimaciones del ojeador ({ratingLabel}). Cuanto mejor es el ojeador, más datos detecta y
                    más estrecho es el margen.
                  </p>
                </>
              ) : (
                <p className="pd-note">
                  No hay informe de ojeador para este jugador. Pídelo desde el Mercado para conocer su valor y lo que pide su
                  club.
                </p>
              )}
            </>
          )}

          {tab === "season" && (
            <>
              <Section
                title="Temporada"
                aside={<span className="pd-aside">Nota media {seasonAverageRating == null ? "—" : seasonAverageRating.toFixed(2)}</span>}
              >
                <dl className="pd-stats">
                  <Stat label="Partidos" value={seasonAppearances} />
                  {isGk ? (
                    <Stat label="Porterías a 0" value={seasonCleanSheets} tone="win" />
                  ) : (
                    <>
                      <Stat label="Goles" value={seasonGoals} />
                      <Stat label="Asistencias" value={seasonAssists} />
                    </>
                  )}
                  <Stat label="MVP" value={seasonMVPs} tone="gold" />
                </dl>
              </Section>
              {!isGk && (
                <Section title="Producción">
                  <dl className="pd-stats">
                    <Stat label="G + A" value={seasonGoals + seasonAssists} tone="accent" />
                    <Stat label="Porterías a 0" value={seasonCleanSheets} />
                  </dl>
                </Section>
              )}
              <Section title="Disciplina">
                <dl className="pd-stats">
                  <Stat label="Amarillas" value={yellowCards} tone="warn" />
                  <Stat label="Rojas" value={redCards} tone="loss" />
                </dl>
              </Section>
            </>
          )}

          {tab === "contract" && (
            <>
              <Section title="Contrato">
                <dl className="pd-stats">
                  <Stat
                    label="Le quedan"
                    value={reportContractYears == null ? "—" : `${reportContractYears} ${reportContractYears === 1 ? "temporada" : "temporadas"}`}
                    tone={reportContractYears != null && reportContractYears <= 1 ? "warn" : undefined}
                  />
                  <Stat label="Cláusula" value={reportReleaseClause === reportReleaseClause ? safeFormatEuro(reportReleaseClause) : "—"} />
                </dl>
              </Section>
              {report ? (
                <Section title="Situación en el mercado">
                  <dl className="pd-stats">
                    <Stat label="Transferible" value={report.available ? "Sí" : "No"} tone={report.available ? undefined : "loss"} />
                    <Stat label="En la lista de venta" value={report.transferListed ? "Sí" : "No"} />
                    <Stat label="Quiere salir" value={report.wantsOut ? "Sí" : "No"} tone={report.wantsOut ? "warn" : undefined} />
                    <Stat label="Clubes interesados" value={Math.max(0, Math.round(safeNumber(report.competition)))} />
                  </dl>
                </Section>
              ) : (
                <p className="pd-note">Sin informe no se conoce su situación en el mercado.</p>
              )}
            </>
          )}
        </div>
        <div className="sr-only" aria-hidden="true">Cara: {faceFallbackName}</div>
      </DialogContent>
    </Dialog>
  );
}

export function ScoutingDetailsModal({
  player,
  report,
  scoutingEntry,
  open,
  onClose,
}: {
  player: FcPlayer | null;
  report: ScoutingReport | null;
  scoutingEntry?: ScoutingEntry | null;
  open: boolean;
  onClose: () => void;
}) {
  if (!player) return null;
  return (
    <ReportModalBoundary player={player} open={open} onClose={onClose}>
      <ScoutingDetailsModalBody
        player={player}
        report={report}
        scoutingEntry={scoutingEntry}
        open={open}
        onClose={onClose}
      />
    </ReportModalBoundary>
  );
}
