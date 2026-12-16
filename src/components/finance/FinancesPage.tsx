/**
 * Pantalla de Finanzas (Fase J, P1-11): presupuesto de fichajes, masa
 * salarial frente a su reserva, ingresos y compras/ventas que constan en
 * la partida, y seguimiento de los objetivos de la directiva con la
 * confianza derivada de su cumplimiento.
 *
 * Recibe los datos ya leídos (save + playersStore) para poder renderizarla
 * en tests sin router; la ruta /finances hace de envoltorio.
 */
import {
  ArrowDownCircle,
  ArrowUpCircle,
  Briefcase,
  Coins,
  Landmark,
  PiggyBank,
  Target,
  Trophy,
  Wallet,
} from "lucide-react";
import type { SaveGame } from "@/lib/store";
import type { TransferRecord } from "@/lib/transfers/types";
import { TeamLogo } from "@/components/TeamLogo";
import { formatMoney } from "@/components/central/centralUtils";
import { buildFinanceReport, type ObjectiveStatus } from "./financeModel";
import { ClubLifePanel } from "@/components/clubLife/ClubLifePanel";
import { confidenceLabel } from "@/lib/clubLife";

const STATUS_STYLE: Record<ObjectiveStatus, string> = {
  cumplido: "border-emerald-400/40 bg-emerald-500/10 text-emerald-300",
  "en-objetivo": "border-emerald-400/40 bg-emerald-500/10 text-emerald-300",
  cerca: "border-amber-400/40 bg-amber-500/10 text-amber-300",
  "en-riesgo": "border-red-400/40 bg-red-500/10 text-red-300",
  "no-cumplido": "border-red-400/40 bg-red-500/10 text-red-300",
  "sin-empezar": "border-border/60 bg-secondary/30 text-muted-foreground",
  "sin-metrica": "border-border/60 bg-secondary/30 text-muted-foreground",
};

function formatDate(date: string): string {
  const parsed = new Date(`${date}T12:00:00Z`);
  if (!Number.isFinite(parsed.getTime())) return date;
  return new Intl.DateTimeFormat("es-ES", {
    day: "numeric",
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(parsed);
}

export function FinancesNoSave() {
  return (
    <div className="mx-auto max-w-3xl p-4 md:p-6">
      <section className="rounded-2xl border border-border/60 bg-card/60 p-8 text-center">
        <Landmark className="mx-auto h-8 w-8 text-muted-foreground" aria-hidden="true" />
        <h1 className="mt-3 text-xl font-black">Finanzas</h1>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
          No hay una partida cargada: crea una carrera nueva o continúa la tuya para ver el
          presupuesto, los ingresos y los objetivos de la directiva de tu club.
        </p>
        <a
          href="/"
          className="mt-5 inline-flex items-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-black text-primary-foreground transition hover:brightness-110"
        >
          Crear o continuar partida
        </a>
      </section>
    </div>
  );
}

export function FinancesPage({
  save,
  clubName,
  leagueName,
  budget,
  wageBudget,
  wageBill,
  objectives,
  clubTransfers,
  onSaveChange,
  onNavigate,
}: {
  save: SaveGame | null;
  clubName?: string;
  leagueName?: string;
  budget: number;
  wageBudget: number;
  wageBill: number;
  objectives: string[];
  clubTransfers: readonly TransferRecord[];
  /** Fase L: el panel de vida del club persiste sus acciones. */
  onSaveChange?: (next: SaveGame) => void;
  onNavigate?: (to: string) => void;
}) {
  if (!save) return <FinancesNoSave />;

  const report = buildFinanceReport({
    save,
    budget,
    wageBudget,
    wageBill,
    objectives,
    clubTransfers,
  });
  const wageShare =
    report.wageBudget > 0
      ? Math.min(100, Math.round((report.wageBill / report.wageBudget) * 100))
      : 0;
  // Fase L: la cabecera muestra la confianza real de la directiva; el
  // cumplimiento de objetivos (report.boardConfidence) la alimenta.
  const realConfidence = save.clubLife?.confidence ?? report.boardConfidence;
  const realConfidenceLabel =
    realConfidence === null ? report.boardConfidenceLabel : confidenceLabel(realConfidence);

  return (
    <div className="mx-auto max-w-5xl space-y-5 p-4 md:p-6">
      <header className="relative overflow-hidden rounded-2xl border border-border/60 bg-card/70 p-5">
        <div className="flex flex-wrap items-center gap-4">
          {clubName && <TeamLogo teamName={clubName} leagueName={leagueName ?? ""} size={52} />}
          <div className="min-w-0 flex-1">
            <p className="text-[0.6rem] font-black uppercase tracking-[0.22em] text-primary">
              El despacho · Temporada {report.season}
            </p>
            <h1 className="text-2xl font-black tracking-tight">Finanzas</h1>
            <p className="mt-1 text-xs text-muted-foreground">
              {clubName ? `${clubName} · ` : ""}
              Presupuesto, ingresos conocidos y objetivos de la directiva, con los datos que constan
              en tu partida.
            </p>
          </div>
          <div className="rounded-xl border border-border/60 bg-background/60 px-3 py-2 text-right">
            <p className="text-[0.55rem] font-bold uppercase tracking-wider text-muted-foreground">
              Confianza de la directiva
            </p>
            <p className="text-xl font-black">
              {realConfidence === null
                ? realConfidenceLabel
                : `${realConfidenceLabel} · ${realConfidence}/100`}
            </p>
          </div>
        </div>
        {realConfidence !== null && (
          <div
            className="mt-4 h-2 overflow-hidden rounded-full bg-muted/40"
            role="img"
            aria-label={`Confianza de la directiva: ${realConfidence} de 100`}
          >
            <div
              className={`h-full rounded-full ${
                realConfidence >= 35 ? "bg-emerald-400" : "bg-red-400"
              }`}
              style={{ width: `${realConfidence}%` }}
            />
          </div>
        )}
        <p className="mt-2 text-[0.65rem] text-muted-foreground">
          La confianza se mueve con tus resultados y con el cumplimiento de los objetivos de abajo.
          Avisos, ultimátum, ofertas y prensa están en «Vida del club», justo debajo.
        </p>
      </header>

      <ClubLifePanel save={save} onSaveChange={onSaveChange} onNavigate={onNavigate} />

      {/* Presupuesto y salarios */}
      <section aria-label="Presupuesto y salarios" className="grid gap-4 md:grid-cols-3">
        <article className="rounded-2xl border border-border/60 bg-card/60 p-4">
          <h2 className="flex items-center gap-2 text-sm font-black">
            <Wallet className="h-4 w-4 text-primary" aria-hidden="true" />
            Presupuesto de fichajes
          </h2>
          <p className="mt-2 text-3xl font-black tabular-nums">
            {formatMoney(report.transferBudget)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            De un presupuesto total de {formatMoney(report.totalBudget)}; el resto es la reserva
            salarial.
          </p>
        </article>

        <article className="rounded-2xl border border-border/60 bg-card/60 p-4 md:col-span-2">
          <h2 className="flex items-center gap-2 text-sm font-black">
            <PiggyBank className="h-4 w-4 text-primary" aria-hidden="true" />
            Masa salarial
          </h2>
          <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <p className="text-3xl font-black tabular-nums">{formatMoney(report.wageBill)}</p>
            <p className="text-xs text-muted-foreground">
              al año · reserva salarial de {formatMoney(report.wageBudget)}
            </p>
          </div>
          <div
            className="mt-3 h-2 overflow-hidden rounded-full bg-muted/40"
            role="img"
            aria-label={`Masa salarial: ${wageShare}% de la reserva`}
          >
            <div
              className={`h-full rounded-full ${report.wageOver > 0 ? "bg-red-400" : "bg-primary"}`}
              style={{ width: `${wageShare}%` }}
            />
          </div>
          <p className="mt-2 text-xs text-muted-foreground">
            {report.wageOver > 0
              ? `La masa supera la reserva en ${formatMoney(report.wageOver)}: vende o mueve el reparto en el mercado para fichar con margen salarial.`
              : `Margen salarial libre: ${formatMoney(report.wageRoom)} para asumir salarios nuevos.`}
          </p>
        </article>
      </section>

      {/* Objetivos de la directiva */}
      <section
        aria-label="Objetivos de la directiva"
        className="rounded-2xl border border-border/60 bg-card/60 p-4 md:p-5"
      >
        <h2 className="flex items-center gap-2 font-black">
          <Target className="h-4 w-4 text-primary" aria-hidden="true" />
          Objetivos de la directiva
          {report.leaguePosition !== null && (
            <span className="ml-auto text-xs font-semibold text-muted-foreground">
              Liga: {report.leaguePosition}º de {report.leagueSize}
              {report.leaguePoints !== null ? ` · ${report.leaguePoints} pts` : ""}
              {report.leaguePlayed > 0 ? ` en ${report.leaguePlayed} partidos` : ""}
            </span>
          )}
        </h2>
        {report.objectives.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            La directiva aún no ha fijado objetivos para esta temporada.
          </p>
        ) : (
          <ol className="mt-3 space-y-2.5">
            {report.objectives.map((objective, index) => (
              <li
                key={`${index}-${objective.goal}`}
                className="flex flex-wrap items-start gap-3 rounded-xl border border-border/50 bg-background/40 p-3"
              >
                <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full border border-border/60 text-xs font-black">
                  {index + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold">{objective.goal}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{objective.detail}</p>
                </div>
                <span
                  className={`shrink-0 rounded-full border px-2.5 py-1 text-[0.62rem] font-black uppercase tracking-wide ${STATUS_STYLE[objective.status]}`}
                >
                  {objective.statusLabel}
                </span>
              </li>
            ))}
          </ol>
        )}
        {report.continental.length > 0 && (
          <div className="mt-4 border-t border-border/50 pt-3">
            <h3 className="flex items-center gap-2 text-xs font-black uppercase tracking-wide text-muted-foreground">
              <Trophy className="h-3.5 w-3.5" aria-hidden="true" />
              Competición continental esta temporada
            </h3>
            <ul className="mt-2 flex flex-wrap gap-2">
              {report.continental.map((comp) => (
                <li
                  key={comp.key}
                  className="rounded-full border border-border/60 bg-background/50 px-3 py-1 text-xs font-semibold"
                >
                  {comp.name} · {comp.phaseLabel}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      {/* Ingresos y mercado */}
      <section aria-label="Ingresos y mercado" className="grid items-start gap-4 lg:grid-cols-2">
        <article className="rounded-2xl border border-border/60 bg-card/60 p-4 md:p-5">
          <h2 className="flex items-center gap-2 font-black">
            <Coins className="h-4 w-4 text-emerald-300" aria-hidden="true" />
            Ingresos conocidos
            <span className="ml-auto text-sm tabular-nums">{formatMoney(report.incomeTotal)}</span>
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Premios y liquidaciones registrados en el buzón esta temporada.
          </p>
          {report.income.length === 0 ? (
            <p className="mt-3 rounded-xl border border-dashed border-border/60 p-4 text-sm text-muted-foreground">
              Todavía no consta ningún ingreso esta temporada. Cuando cobres premios continentales o
              la liquidación anual aparecerán aquí.
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {report.income.map((line) => (
                <li
                  key={line.id}
                  className="rounded-xl border border-border/50 bg-background/40 p-3"
                >
                  <div className="flex items-baseline justify-between gap-3">
                    <p className="text-sm font-bold">{line.category}</p>
                    <p className="shrink-0 font-black tabular-nums text-emerald-300">
                      +{formatMoney(line.amount)}
                    </p>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">{line.message}</p>
                  <p className="mt-1 text-[0.62rem] text-muted-foreground/80">
                    {formatDate(line.date)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </article>

        <article className="rounded-2xl border border-border/60 bg-card/60 p-4 md:p-5">
          <h2 className="flex items-center gap-2 font-black">
            <Briefcase className="h-4 w-4 text-primary" aria-hidden="true" />
            Compras y ventas
            <span className="ml-auto text-sm tabular-nums">
              Balance {report.transferBalance >= 0 ? "+" : "−"}
              {formatMoney(Math.abs(report.transferBalance))}
            </span>
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Operaciones permanentes registradas esta temporada: compras{" "}
            {formatMoney(report.purchasesTotal)} · ventas {formatMoney(report.salesTotal)}.
          </p>
          {!report.hasTransferRecords ? (
            <p className="mt-3 rounded-xl border border-dashed border-border/60 p-4 text-sm text-muted-foreground">
              No constan operaciones de tu club en el historial de mercado de esta temporada.
            </p>
          ) : report.purchases.length === 0 && report.sales.length === 0 ? (
            <p className="mt-3 rounded-xl border border-dashed border-border/60 p-4 text-sm text-muted-foreground">
              Solo constan cesiones esta temporada; ninguna compra o venta permanente registrada.
            </p>
          ) : (
            <ul className="mt-3 space-y-2">
              {[...report.purchases, ...report.sales]
                .sort((a, b) => b.date.localeCompare(a.date))
                .map((line) => (
                  <li
                    key={line.id}
                    className="flex items-center gap-3 rounded-xl border border-border/50 bg-background/40 p-3"
                  >
                    {line.direction === "in" ? (
                      <ArrowDownCircle
                        className="h-5 w-5 shrink-0 text-sky-300"
                        aria-hidden="true"
                      />
                    ) : (
                      <ArrowUpCircle
                        className="h-5 w-5 shrink-0 text-emerald-300"
                        aria-hidden="true"
                      />
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold">{line.playerName}</p>
                      <p className="text-[0.62rem] text-muted-foreground">
                        {line.direction === "in" ? "Fichaje" : "Venta"}
                        {line.isReleaseClause ? " · por cláusula" : ""}
                        {line.type === "free" ? " · agente libre" : ""} · {formatDate(line.date)}
                      </p>
                    </div>
                    <p
                      className={`shrink-0 font-black tabular-nums ${
                        line.direction === "in" ? "text-sky-300" : "text-emerald-300"
                      }`}
                    >
                      {line.direction === "in" ? "−" : "+"}
                      {formatMoney(line.fee)}
                    </p>
                  </li>
                ))}
            </ul>
          )}
          <p className="mt-3 text-[0.65rem] text-muted-foreground">
            Los gastos que la partida no registra (operativa, estadio, primas) no se pintan: aquí
            solo va lo que consta.
          </p>
        </article>
      </section>
    </div>
  );
}
