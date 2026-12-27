import { useState } from "react";
import { AlertTriangle, FileSearch, Handshake, LockKeyhole, Wallet, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { formatEuro } from "@/store/playersStore";
import { windowForDate } from "@/lib/transferWindows";
import type { OfferClauses, ScoutingEntry, ScoutingReport } from "@/lib/transfers";
import { scoutingNegotiationDisplay } from "@/lib/transfers/ScoutingReport";
import { durationLabel, LOAN_TYPE_LABEL } from "./marketUtils";

interface Props {
  playerName: string;
  playerCard?: string;
  /** Posición principal del jugador (solo para la cabecera). */
  position?: string;
  ovr: number;
  age: number;
  clubName: string;
  isFreeAgent?: boolean;
  importantFreeAgent?: boolean;
  report: ScoutingReport | null;
  scoutingEntry?: ScoutingEntry | null;
  budget: number;
  wageBudget?: number;
  wageBill?: number;
  currentWage?: number;
  currentDate: string;
  releaseClause?: number;
  releaseClauseDisabledReason?: string | null;
  onStartReleaseClauseNegotiation?: () => void;
  /**
   * El jugador acaba de fichar en firme esta misma ventana: no se puede
   * volver a ofertar por él en firme hasta la siguiente. El traspaso queda
   * bloqueado en el propio formulario (no como error al enviar) y solo cabe
   * negociar una cesión.
   */
  transferLocked?: boolean;
  /** El jugador ya se movió este año/temporada; bloquea compras y cesiones. */
  movementBlocked?: boolean;
  onSubmit: (input: {
    amount: number;
    wageOffer: number;
    type: "permanent" | "loan" | "loan-option" | "loan-obligation";
    clauses: Partial<OfferClauses>;
  }) => void;
  onClose: () => void;
}

const SELL_ON_OPTIONS = [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5];
const LOAN_DURATION_OPTIONS = [6, 12, 24] as const;
const LOAN_WAGE_SHARE_OPTIONS = Array.from({ length: 21 }, (_, index) => index * 5);
const LOAN_TYPES = ["loan", "loan-option", "loan-obligation"] as const;

/** Formulario de oferta para traspasos, cesiones, cláusulas y agentes libres. */
export function NegotiationModal({
  playerName,
  playerCard,
  position,
  ovr,
  age,
  clubName,
  isFreeAgent = false,
  report,
  scoutingEntry,
  budget,
  wageBudget = 0,
  wageBill = 0,
  currentWage = 0,
  currentDate,
  releaseClause = 0,
  releaseClauseDisabledReason = null,
  onStartReleaseClauseNegotiation,
  transferLocked = false,
  movementBlocked = false,
  onSubmit,
  onClose,
}: Props) {
  const scoutingData =
    report && scoutingEntry ? scoutingNegotiationDisplay(report, scoutingEntry, formatEuro) : null;
  const [operation, setOperation] = useState<"transfer" | "loan" | "release-clause">(
    transferLocked ? "loan" : "transfer",
  );
  const [loanType, setLoanType] = useState<"loan" | "loan-option" | "loan-obligation">("loan");
  const type = operation === "loan" ? loanType : "permanent";
  const [amount, setAmount] = useState<number | "">("");
  const [sellOn, setSellOn] = useState(0);

  const [wageShare, setWageShare] = useState(50);
  const [loanSellOn, setLoanSellOn] = useState(0);
  const [loanOptionFee, setLoanOptionFee] = useState<number | "">("");
  const [loanDurationMonths, setLoanDurationMonths] = useState<number>(
    windowForDate(currentDate) === "winter" ? 6 : 12,
  );

  const amountEuros = Math.round((amount === "" ? 0 : amount) * 1_000_000);
  const wageEuros =
    type === "permanent"
      ? Math.max(0, Math.round(report?.wageDemand ?? 0))
      : Math.max(0, Math.round(currentWage));
  const transferBudget = Math.max(0, budget - wageBudget);
  const wageCommitmentEuros = type === "permanent" ? 0 : Math.round(wageEuros * (wageShare / 100));
  const overBudget = amountEuros > transferBudget;
  const availableWageRoom = Math.max(0, wageBudget - wageBill);
  const overWageBudget = wageCommitmentEuros > availableWageRoom;
  const clauseBudgetReason =
    releaseClause > transferBudget
      ? "No tienes presupuesto de fichajes suficiente para pagar íntegramente la cláusula."
      : null;
  const clauseDisabledReason = releaseClauseDisabledReason ?? clauseBudgetReason;
  const submitDisabled =
    movementBlocked ||
    overBudget ||
    overWageBudget ||
    (operation === "transfer" && !isFreeAgent && amountEuros <= 0);

  const submit = () =>
    onSubmit({
      amount: amountEuros,
      // El salario es un valor interno de arranque; en un traspaso no se negocia con el club.
      wageOffer: wageEuros,
      type,
      clauses:
        type === "permanent"
          ? { sellOnPercent: sellOn }
          : {
              sellOnPercent: loanType === "loan" ? 0 : loanSellOn,
              wageShare: wageShare / 100,
              loanDurationMonths,
              optionFee:
                loanType === "loan"
                  ? 0
                  : Math.max(0, Math.round((loanOptionFee === "" ? 0 : loanOptionFee) * 1_000_000)),
            },
    });

  // El ojeador puede no haber detectado un dato: el motor devuelve "—" o "No encontrado".
  const unknown = (value: string | undefined) =>
    !value || value === "-" || value === "—" || value === "No encontrado";
  const show = (value: string | undefined) =>
    !scoutingData ? "Sin informe" : unknown(value) ? "No detectado" : value;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="rn-dialog mk-dialog max-w-[58rem] gap-0 overflow-hidden p-0 [&>button:last-child]:hidden">
        {/* Cabecera: jugador y lo que sabes de él */}
        <DialogHeader className="rn-hero space-y-0 text-left">
          <button type="button" onClick={onClose} className="rn-close" aria-label="Cerrar">
            <X aria-hidden="true" />
          </button>
          <div className="rn-hero__body">
            <div className="rn-hero__photo">
              <PlayerFace
                name={playerName}
                image={playerCard}
                role={roleFromPosition(position ?? "MID")}
                size={76}
              />
              <span className="rn-hero__ovr" title="Media">
                {Math.round(ovr)}
              </span>
            </div>
            <div className="min-w-0">
              <p className="rn-eyebrow">
                <Handshake aria-hidden="true" />
                {isFreeAgent ? "Propuesta a agente libre" : "Nueva oferta"}
              </p>
              <DialogTitle className="rn-hero__name">{playerName}</DialogTitle>
              <p className="rn-hero__meta">
                {position ? `${position} · ` : ""}
                {age} años · {isFreeAgent ? "Agente libre" : clubName}
              </p>
              <DialogDescription className="rn-hero__desc">
                {isFreeAgent
                  ? "No hay club vendedor: la negociación pasa directamente al jugador, que valorará salario, rol, duración y prima de fichaje."
                  : "Primero se acuerda la operación con el club. Si acepta, negociarás después el contrato con el jugador."}
              </DialogDescription>
            </div>
          </div>
          <dl className="rn-current" aria-label="Datos del informe">
            <div>
              <dt>Valor de mercado</dt>
              <dd data-unknown={unknown(scoutingData?.marketValue) || undefined}>
                {show(scoutingData?.marketValue)}
              </dd>
            </div>
            <div>
              <dt>Precio de salida</dt>
              <dd data-unknown={unknown(scoutingData?.askingPrice) || undefined}>
                {show(scoutingData?.askingPrice)}
              </dd>
            </div>
            <div>
              <dt>Contrato</dt>
              <dd data-unknown={unknown(scoutingData?.contractYearsLeft) || undefined}>
                {show(scoutingData?.contractYearsLeft)}
              </dd>
            </div>
            <div>
              <dt>Competencia</dt>
              <dd data-unknown={unknown(scoutingData?.competition) || undefined}>
                {show(scoutingData?.competition)}
              </dd>
            </div>
          </dl>
        </DialogHeader>

        <div className="rn-body">
          {/* Tu propuesta */}
          <section className="rn-panel" aria-labelledby="mk-offer-title">
            <div className="rn-panel__head">
              <h3 id="mk-offer-title">Tu propuesta</h3>
              {!isFreeAgent && operation !== "release-clause" && (
                <span className="rn-hint">Paso 1 de 2 · con el club</span>
              )}
            </div>

            {movementBlocked && (
              <p className="rn-alert">
                <AlertTriangle aria-hidden="true" />
                Ya ha cambiado de equipo este año o temporada y no puede volver a moverse hasta la
                siguiente.
              </p>
            )}
            {transferLocked && !movementBlocked && (
              <p className="mk-lock">
                <LockKeyhole aria-hidden="true" />
                <span>
                  {playerName} acaba de fichar en firme esta ventana: <b>solo cabe una cesión</b>{" "}
                  hasta la próxima.
                </span>
              </p>
            )}
            {report && scoutingEntry && !report.available && (
              <p className="mk-lock">
                <LockKeyhole aria-hidden="true" />
                <span>
                  Su club lo considera <b>intransferible</b>: hará falta una oferta muy por encima
                  de su valor.
                </span>
              </p>
            )}

            {!isFreeAgent && (
              <div className="rn-field">
                <span className="rn-label" id="mk-op">
                  Tipo de operación
                </span>
                <div
                  className={`rn-seg rn-seg--ops ${releaseClause > 0 ? "rn-seg--3" : ""}`}
                  style={
                    releaseClause > 0
                      ? undefined
                      : { gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }
                  }
                  role="radiogroup"
                  aria-labelledby="mk-op"
                >
                  <button
                    type="button"
                    role="radio"
                    aria-checked={operation === "transfer"}
                    disabled={transferLocked || movementBlocked}
                    onClick={() => setOperation("transfer")}
                    title={
                      movementBlocked
                        ? "El jugador no puede cambiar de equipo otra vez este año/temporada."
                        : transferLocked
                          ? "Recién fichado: no se puede ofertar en firme hasta la próxima ventana."
                          : undefined
                    }
                  >
                    Traspaso
                  </button>
                  <button
                    type="button"
                    role="radio"
                    aria-checked={operation === "loan"}
                    disabled={movementBlocked}
                    onClick={() => setOperation("loan")}
                  >
                    Cesión
                  </button>
                  {releaseClause > 0 && (
                    <button
                      type="button"
                      role="radio"
                      aria-checked={operation === "release-clause"}
                      disabled={!!clauseDisabledReason}
                      title={clauseDisabledReason ?? undefined}
                      onClick={() => setOperation("release-clause")}
                    >
                      Pagar cláusula
                    </button>
                  )}
                </div>
              </div>
            )}

            {releaseClause > 0 && clauseDisabledReason && operation !== "release-clause" && (
              <p className="rn-alert">
                <AlertTriangle aria-hidden="true" />
                {clauseDisabledReason}
              </p>
            )}

            {/* Traspaso */}
            {operation === "transfer" && !isFreeAgent && (
              <div className="rn-pair">
                <MoneyInput
                  label="Precio de traspaso"
                  value={amount}
                  onChange={setAmount}
                  step={0.05}
                />
                <label className="rn-field">
                  <span className="rn-label">% de futura venta</span>
                  <select
                    className="mk-select"
                    value={sellOn}
                    onChange={(e) => setSellOn(Number(e.target.value))}
                  >
                    {SELL_ON_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {Math.round(option * 100)}%
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}

            {/* Cesión */}
            {operation === "loan" && (
              <>
                <div className="rn-field">
                  <span className="rn-label" id="mk-loan-type">
                    Condición de compra
                  </span>
                  <div
                    className="rn-seg rn-seg--ops rn-seg--3"
                    role="radiogroup"
                    aria-labelledby="mk-loan-type"
                  >
                    {LOAN_TYPES.map((value) => (
                      <button
                        key={value}
                        type="button"
                        role="radio"
                        aria-checked={loanType === value}
                        onClick={() => setLoanType(value)}
                      >
                        {value === "loan"
                          ? "Sin opción"
                          : value === "loan-option"
                            ? "Con opción"
                            : "Obligatoria"}
                      </button>
                    ))}
                  </div>
                  <span className="rn-hint">{LOAN_TYPE_LABEL[loanType]}</span>
                </div>
                <div className="rn-field">
                  <span className="rn-label" id="mk-loan-duration">
                    Duración
                  </span>
                  <div
                    className="rn-seg rn-seg--ops rn-seg--3"
                    role="radiogroup"
                    aria-labelledby="mk-loan-duration"
                  >
                    {LOAN_DURATION_OPTIONS.map((months) => (
                      <button
                        key={months}
                        type="button"
                        role="radio"
                        aria-checked={loanDurationMonths === months}
                        onClick={() => setLoanDurationMonths(months)}
                      >
                        {durationLabel(months)}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="rn-pair">
                  <MoneyInput
                    label="Prima de cesión"
                    value={amount}
                    onChange={setAmount}
                    step={0.05}
                  />
                  <label className="rn-field">
                    <span className="rn-label">Sueldo que paga mi club</span>
                    <select
                      className="mk-select"
                      value={wageShare}
                      onChange={(e) => setWageShare(Number(e.target.value))}
                    >
                      {LOAN_WAGE_SHARE_OPTIONS.map((share) => (
                        <option key={share} value={share}>
                          {share}%
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                {loanType !== "loan" && (
                  <div className="rn-pair">
                    <MoneyInput
                      label={
                        loanType === "loan-option"
                          ? "Precio de la opción"
                          : "Precio de compra obligatoria"
                      }
                      value={loanOptionFee}
                      onChange={setLoanOptionFee}
                      step={0.1}
                    />
                    <label className="rn-field">
                      <span className="rn-label">% para tu club en una reventa</span>
                      <select
                        className="mk-select"
                        value={loanSellOn}
                        onChange={(e) => setLoanSellOn(Number(e.target.value))}
                      >
                        {SELL_ON_OPTIONS.map((option) => (
                          <option key={option} value={option}>
                            {Math.round(option * 100)}%
                          </option>
                        ))}
                      </select>
                    </label>
                  </div>
                )}
                <p className="rn-hint">
                  Mi club pagará el {wageShare}% de su sueldo actual y {clubName} el{" "}
                  {100 - wageShare}%.
                </p>
              </>
            )}

            {/* Cláusula de rescisión */}
            {releaseClause > 0 && !isFreeAgent && operation === "release-clause" && (
              <>
                <div className="mk-clause">
                  <span className="rn-label">Cláusula de rescisión</span>
                  <b>{formatEuro(releaseClause)}</b>
                  <span className="rn-hint">
                    Se descontará del dinero de fichajes en el paso 2.
                  </span>
                </div>
                <div className="mk-step">
                  <span className="mk-step__kicker">Paso 1 de 2 · con el jugador</span>
                  <span className="mk-step__title">Negocia primero su contrato</span>
                  <span className="mk-step__text">
                    Acordarás salario, años y rol directamente con él. El club vendedor no negocia
                    ni puede rechazar la cláusula, y todavía no se paga nada. El salario acordado se
                    cargará al presupuesto salarial.
                  </span>
                </div>
                {clauseDisabledReason && (
                  <p className="rn-alert">
                    <AlertTriangle aria-hidden="true" />
                    {clauseDisabledReason}
                  </p>
                )}
                {movementBlocked && (
                  <p className="rn-alert">
                    <AlertTriangle aria-hidden="true" />
                    El jugador no puede cambiar de club otra vez durante esta ventana.
                  </p>
                )}
              </>
            )}

            {isFreeAgent && (
              <div className="mk-step">
                <span className="mk-step__kicker">Negociación directa</span>
                <span className="mk-step__title">Propuesta al agente libre</span>
                <span className="mk-step__text">
                  Al enviarla se abrirá la negociación con el jugador, donde ajustarás salario, rol,
                  duración y prima de fichaje en la misma pantalla.
                </span>
              </div>
            )}
          </section>

          <div className="rn-side">
            {/* Informe del ojeador */}
            <section className="rn-panel" aria-labelledby="mk-report-title">
              <div className="rn-panel__head">
                <h3 id="mk-report-title">
                  <FileSearch aria-hidden="true" />
                  Informe del ojeador
                </h3>
              </div>
              {!scoutingData && (
                <p className="mk-lock">
                  <LockKeyhole aria-hidden="true" />
                  <span>
                    Sin informe. Pide uno con <b>Ojear</b> para conocer su valor, lo que pide su
                    club y su contrato.
                  </span>
                </p>
              )}
              <dl className="rn-impact">
                <div>
                  <dt>Valor de mercado</dt>
                  <dd data-unknown={unknown(scoutingData?.marketValue) || undefined}>
                    {scoutingData?.marketValue ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt>Precio de salida</dt>
                  <dd data-unknown={unknown(scoutingData?.askingPrice) || undefined}>
                    {scoutingData?.askingPrice ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt>Horquilla del club</dt>
                  <dd data-unknown={unknown(scoutingData?.clubRange) || undefined}>
                    {scoutingData?.clubRange ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt>Techo estimado</dt>
                  <dd data-unknown={unknown(scoutingData?.maximumPrice) || undefined}>
                    {scoutingData?.maximumPrice ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt>Contrato</dt>
                  <dd data-unknown={unknown(scoutingData?.contractYearsLeft) || undefined}>
                    {scoutingData?.contractYearsLeft ?? "—"}
                  </dd>
                </div>
                <div>
                  <dt>Competencia</dt>
                  <dd data-unknown={unknown(scoutingData?.competition) || undefined}>
                    {scoutingData?.competition ?? "—"}
                  </dd>
                </div>
              </dl>
            </section>

            {/* Impacto en el presupuesto */}
            {operation !== "release-clause" && (
              <section className="rn-panel" aria-labelledby="mk-impact-title">
                <div className="rn-panel__head">
                  <h3 id="mk-impact-title">
                    <Wallet aria-hidden="true" />
                    Presupuesto
                  </h3>
                </div>
                <dl className="rn-impact">
                  <div>
                    <dt>Dinero para fichajes</dt>
                    <dd>{formatEuro(transferBudget)}</dd>
                  </div>
                  {amountEuros > 0 && (
                    <div data-over={overBudget || undefined}>
                      <dt>Tras esta oferta</dt>
                      <dd>{formatEuro(transferBudget - amountEuros)}</dd>
                    </div>
                  )}
                  {type !== "permanent" && (
                    <>
                      <div>
                        <dt>Margen salarial</dt>
                        <dd>
                          {formatEuro(availableWageRoom)}
                          <small>/año</small>
                        </dd>
                      </div>
                      <div data-over={overWageBudget || undefined}>
                        <dt>Sueldo que asumes</dt>
                        <dd>
                          {formatEuro(wageCommitmentEuros)}
                          <small>/año</small>
                        </dd>
                      </div>
                    </>
                  )}
                </dl>
                <p className="rn-hint">
                  {isFreeAgent
                    ? "Salario, rol, años y prima se negocian juntos con el jugador."
                    : type === "permanent"
                      ? "El salario y los años de contrato no forman parte de esta oferta: se negocian con el jugador en el paso 2."
                      : "La cesión se paga con el dinero de fichajes y el sueldo, con el margen salarial."}
                </p>
              </section>
            )}
          </div>
        </div>

        {/* Acciones */}
        <div className="rn-actions">
          {(overBudget || overWageBudget) && operation !== "release-clause" && (
            <p className="rn-alert">
              <AlertTriangle aria-hidden="true" />
              {overBudget
                ? "La oferta supera tu dinero para fichajes."
                : "El sueldo que asumirías supera tu margen salarial."}
            </p>
          )}
          <div className="rn-actions__row">
            <button type="button" className="ct-btn ct-btn--ghost" onClick={onClose}>
              Cancelar
            </button>
            <span className="rn-actions__spacer" />
            {operation === "release-clause" ? (
              <button
                type="button"
                className="ct-btn ct-btn--primary"
                disabled={
                  !onStartReleaseClauseNegotiation || !!clauseDisabledReason || movementBlocked
                }
                onClick={() => onStartReleaseClauseNegotiation?.()}
              >
                Negociar contrato con el jugador
              </button>
            ) : (
              <button
                type="button"
                className="ct-btn ct-btn--primary"
                disabled={submitDisabled}
                onClick={submit}
              >
                {movementBlocked
                  ? "Movimiento bloqueado"
                  : isFreeAgent
                    ? "Enviar propuesta al jugador"
                    : "Enviar oferta al club"}
              </button>
            )}
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Importe en millones de euros, con el mismo campo que las renovaciones. */
function MoneyInput({
  label,
  value,
  onChange,
  step,
}: {
  label: string;
  value: number | "";
  onChange: (value: number | "") => void;
  step: number;
}) {
  return (
    <label className="rn-field">
      <span className="rn-label">{label}</span>
      <span className="rn-stepper">
        <span className="rn-stepper__input">
          <input
            type="number"
            inputMode="decimal"
            min={0}
            step={step}
            value={value}
            placeholder="0"
            onChange={(e) => {
              const raw = e.currentTarget.value;
              if (raw === "") {
                onChange("");
                return;
              }
              const parsed = Number(raw);
              if (Number.isFinite(parsed)) onChange(Math.max(0, parsed));
            }}
          />
          <span>M €</span>
        </span>
      </span>
    </label>
  );
}
