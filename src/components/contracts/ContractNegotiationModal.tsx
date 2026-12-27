import { additionalWageCommitment } from "@/lib/transfers/BudgetManager";
import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, Check, Clock, Handshake, Minus, Plus, Undo2, Wand2, X } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { CountryFlag } from "@/components/CountryFlag";
import { faceUrl } from "@/lib/playerFaces";
import { formatEuro, type FcPlayer, usePlayersStore } from "@/store/playersStore";
import {
  acceptInternalCounterOffer,
  buildInitialInternalOffer,
  completeInternalContractNegotiation,
  getInternalContractNegotiation,
  startInternalContractNegotiation,
  submitInternalContractOffer,
  withdrawInternalContractNegotiation,
  type InternalContractContext,
  type InternalContractKind,
  type InternalContractOffer,
  type InternalContractNegotiationState,
} from "@/lib/transfers/InternalContractNegotiation";
import { getPlayer } from "@/lib/transfers/PlayerIndex";
import { toast } from "sonner";
import type { Contract, SquadRole } from "@/lib/transfers/types";

interface Props {
  player: FcPlayer;
  clubId: string;
  kind: InternalContractKind;
  currentDate: string;
  currentContract: Partial<Contract>;
  context?: InternalContractContext;
  title?: string;
  description?: string;
  successTitle?: string;
  successDescription?: string;
  onClose: () => void;
  onAccepted: (
    offer: InternalContractOffer,
  ) => Promise<{ ok: true } | { ok: false; reason: string }>;
  onPersist?: () => void;
}

const ROLES: SquadRole[] = ["star", "starter", "rotation", "secondary", "prospect"];
const MAX_ROUNDS = 3;

function roleLabel(role: SquadRole): string {
  switch (role) {
    case "star":
      return "Estrella";
    case "starter":
      return "Titular";
    case "rotation":
      return "Rotación";
    case "prospect":
      return "Promesa";
    default:
      return "Secundario";
  }
}

function toMillions(euros: number): number {
  return Math.round(euros / 10_000) / 100;
}

function yearsText(n: number): string {
  return `${n} ${n === 1 ? "año" : "años"}`;
}

function stateCopy(kind: InternalContractKind): { title: string; description: string } {
  if (kind === "promotion") {
    return {
      title: "Primer contrato profesional",
      description:
        "La promesa ya está en tu estructura. Decide si acepta las condiciones para dar el salto al primer equipo.",
    };
  }
  if (kind === "youth-renewal") {
    return {
      title: "Renovación juvenil",
      description:
        "Renueva su vínculo de cantera. Su predisposición marca cuánto margen tienes para negociar.",
    };
  }
  return {
    title: "Renovación de contrato",
    description:
      "Negocia con tu propio jugador: es más flexible que un fichaje, pero puede pedir mejoras o rechazar la oferta.",
  };
}

/** Cifra en millones con botones − / + y la comparación con lo actual y lo que pide. */
function MoneyField({
  label,
  value,
  onChange,
  step,
  current,
  demand,
  disabled = false,
  perYear = false,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  step: number;
  current?: number;
  demand?: number;
  disabled?: boolean;
  perYear?: boolean;
}) {
  const euros = Math.round(value * 1_000_000);
  const bump = (dir: 1 | -1) => onChange(Math.max(0, Math.round((value + dir * step) * 100) / 100));
  const delta = current && current > 0 ? Math.round(((euros - current) / current) * 100) : null;
  const short = demand !== undefined && euros < demand;
  return (
    <div className="rn-field" data-disabled={disabled || undefined}>
      <div className="rn-field__head">
        <span className="rn-label">{label}</span>
        {delta !== null && delta !== 0 && !disabled && (
          <span className="rn-delta" data-dir={delta > 0 ? "up" : "down"}>
            {delta > 0 ? "+" : ""}
            {delta}% sobre lo actual
          </span>
        )}
      </div>
      <div className="rn-stepper">
        <button
          type="button"
          onClick={() => bump(-1)}
          disabled={disabled || value <= 0}
          aria-label={`Bajar ${label.toLowerCase()}`}
        >
          <Minus aria-hidden="true" />
        </button>
        <label className="rn-stepper__input">
          <span className="sr-only">{label} en millones de euros</span>
          <input
            type="number"
            inputMode="decimal"
            value={Number.isFinite(value) ? value : 0}
            min={0}
            step={step}
            disabled={disabled}
            onChange={(event) => onChange(Math.max(0, Number(event.target.value)))}
          />
          <span>M €{perYear ? "/año" : ""}</span>
        </label>
        <button
          type="button"
          onClick={() => bump(1)}
          disabled={disabled}
          aria-label={`Subir ${label.toLowerCase()}`}
        >
          <Plus aria-hidden="true" />
        </button>
      </div>
      <p className="rn-field__ref">
        {current !== undefined && (
          <span>
            Actual <b>{formatEuro(current)}</b>
          </span>
        )}
        {demand !== undefined && (
          <span data-warn={short || undefined}>
            Pide <b>{formatEuro(demand)}</b>
          </span>
        )}
      </p>
    </div>
  );
}

/** Fila de «lo que pide»: su petición, tu oferta y si la cumples. */
function DemandRow({
  label,
  asked,
  offered,
  met,
}: {
  label: string;
  asked: string;
  offered: string;
  met: boolean;
}) {
  return (
    <li className="rn-demand__row" data-met={met || undefined}>
      <span className="rn-demand__icon" aria-hidden="true">
        {met ? <Check /> : <AlertTriangle />}
      </span>
      <span className="rn-demand__label">{label}</span>
      <span className="rn-demand__asked">{asked}</span>
      <span className="rn-demand__offered">
        <span className="sr-only">{met ? "Cumples: " : "No cumples: "}</span>
        {offered}
      </span>
    </li>
  );
}

function offerSummary(offer: InternalContractOffer, withBonus: boolean): string {
  const parts = [
    yearsText(offer.years),
    `${formatEuro(offer.wage)}/año`,
    roleLabel(offer.squadRole),
  ];
  if (withBonus && offer.signingBonus > 0) parts.push(`prima ${formatEuro(offer.signingBonus)}`);
  return parts.join(" · ");
}

export function ContractNegotiationModal({
  player,
  clubId,
  kind,
  currentDate,
  currentContract,
  context = {},
  title,
  description,
  successTitle,
  successDescription,
  onClose,
  onAccepted,
  onPersist,
}: Props) {
  const defaultCopy = stateCopy(kind);
  const [session, setSession] = useState<InternalContractNegotiationState | null>(null);
  const [blockedUntil, setBlockedUntil] = useState<string | null>(null);
  const [years, setYears] = useState(3);
  const [wageM, setWageM] = useState(0);
  const [clauseM, setClauseM] = useState(0);
  const [bonusM, setBonusM] = useState(0);
  const [role, setRole] = useState<SquadRole>(context.currentRole ?? "rotation");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const budget = usePlayersStore((state) => state.budget);
  const wageBudget = usePlayersStore((state) => state.wageBudget);
  const wageBill = usePlayersStore((state) => state.wageBill);

  const contextRef = useRef(context);
  const persistRef = useRef(onPersist);
  contextRef.current = context;
  persistRef.current = onPersist;

  useEffect(() => {
    // Repara/migra la bolsa salarial antes de calcular la primera oferta.
    // Así una partida antigua con `wageBudget = 0` nunca presenta margen €0
    // si el presupuesto salarial real está disponible en Mercado.
    usePlayersStore.getState().syncWageStateFromMarket();
    const liveContext = contextRef.current;
    const existing = getInternalContractNegotiation(
      `internal-contract:${kind}:${clubId}:${player.ID}`,
    );
    const started = startInternalContractNegotiation({
      playerId: String(player.ID),
      clubId,
      kind,
      date: currentDate,
      context: liveContext,
    });
    if ("blockedUntil" in started) {
      setBlockedUntil(started.blockedUntil);
      setSession(null);
      return;
    }
    setSession(started);
    const initial =
      started.offer ??
      existing?.offer ??
      buildInitialInternalOffer({
        playerId: String(player.ID),
        kind,
        date: currentDate,
        context: liveContext,
      });
    setYears(initial.years);
    // Cifras a dos decimales (decenas de miles de euros): más legibles al editar.
    setWageM(toMillions(initial.wage));
    setClauseM(toMillions(initial.releaseClause));
    setBonusM(toMillions(initial.signingBonus));
    setRole(initial.squadRole);
    persistRef.current?.();
  }, [clubId, currentDate, kind, player.ID]);

  const offer: InternalContractOffer = useMemo(
    () => ({
      years,
      wage: Math.max(0, Math.round(wageM * 1_000_000)),
      releaseClause: Math.max(0, Math.round(clauseM * 1_000_000)),
      signingBonus: kind === "youth-renewal" ? 0 : Math.max(0, Math.round(bonusM * 1_000_000)),
      squadRole: role,
    }),
    [bonusM, clauseM, kind, role, wageM, years],
  );

  const demand = session?.demand;
  const hasBonus = kind !== "youth-renewal";
  const currentWage = Number(
    currentContract.wage ?? getPlayerAnnualWageFallback(String(player.ID)),
  );
  const currentYears = Number(currentContract.yearsLeft ?? 0);
  const currentClause = Number(currentContract.releaseClause ?? 0);
  const signingImpact = hasBonus ? offer.signingBonus : 0;
  const normalizedWageBudget = Math.min(
    Math.max(0, budget),
    wageBudget > 0 ? Math.round(wageBudget) : Math.round(budget * 0.05),
  );
  // Renovar no exige disponer del salario anual completo: sólo la subida
  // respecto a la ficha actual consume margen salarial. En una promoción,
  // el salario actual es 0 y por tanto la ficha completa es la obligación nueva.
  const wageCommitment =
    kind === "youth-renewal"
      ? 0
      : additionalWageCommitment(kind === "renewal" ? currentWage : 0, offer.wage);
  // `wageBudget` es la asignación salarial total; el margen libre es
  // asignación − masa real, como muestra Mercado. Mostrar la asignación
  // entera como margen (p. ej. 227 M€ con 25 M€ libres) engañaba al renovar.
  const availableRoom = Math.max(0, normalizedWageBudget - Math.max(0, Math.round(wageBill)));
  const wageOver = kind !== "youth-renewal" && wageCommitment > availableRoom;
  const transferBudget = Math.max(0, budget - normalizedWageBudget);
  const bonusOver = signingImpact > transferBudget;
  const mood = session?.mood ?? context.morale ?? 70;
  const moodText =
    mood >= 78
      ? "Muy predispuesto"
      : mood >= 60
        ? "Dispuesto a negociar"
        : mood >= 45
          ? "Dubitativo"
          : "Molesto";
  const canSubmit = !!session && !busy && !blockedUntil && !wageOver && !bonusOver;
  const pendingOffer = session?.pendingAcceptedOffer;
  const counterOffer = !pendingOffer ? session?.counterOffer : undefined;
  const response = session?.lastMessage ?? "El jugador está esperando tu propuesta.";
  const round = Math.max(1, Math.min(session?.round ?? 1, MAX_ROUNDS));
  const history = session?.history ?? [];
  const confirmLabel = kind === "promotion" ? "Confirmar contrato" : "Confirmar renovación";

  const wageLeft = Math.max(0, availableRoom - wageCommitment);
  const budgetLeft = Math.max(0, budget - signingImpact);
  const unmet = demand
    ? [
        offer.wage < demand.wage,
        offer.years !== demand.years,
        offer.squadRole !== demand.role,
        hasBonus && offer.signingBonus < demand.signingBonus,
      ].filter(Boolean).length
    : 0;

  function matchDemand() {
    if (!demand) return;
    setYears(demand.years);
    setWageM(Math.ceil(demand.wage / 10_000) / 100);
    setRole(demand.role);
    if (hasBonus) setBonusM(Math.ceil(demand.signingBonus / 10_000) / 100);
  }

  function applyMoodDelta(delta: number) {
    if (!delta) return;
    const current = usePlayersStore.getState().stats[String(player.ID)];
    const nextMorale = Math.max(
      0,
      Math.min(100, Math.round((current?.morale ?? context.morale ?? 70) + delta)),
    );
    if (!current) return;
    usePlayersStore.setState({
      stats: {
        ...usePlayersStore.getState().stats,
        [String(player.ID)]: { ...current, morale: nextMorale },
      },
    });
  }

  async function submitOffer() {
    if (!session || !canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      const result = submitInternalContractOffer({
        negotiationId: session.id,
        offer,
        date: currentDate,
        context,
      });
      setSession(result.negotiation);
      applyMoodDelta(result.moraleDelta);
      onPersist?.();
      if (result.verdict === "rejected") {
        toast.error(`${player.Name} rechaza la propuesta.`, { description: result.message });
      } else if (result.verdict === "accepted") {
        toast.success(`${player.Name} acepta las condiciones.`, {
          description: `Revisa el acuerdo y pulsa «${confirmLabel}» para cerrarlo.`,
        });
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "No se pudo procesar la oferta.";
      setError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  async function acceptCounter() {
    if (!session || !session.counterOffer || busy) return;
    setBusy(true);
    setError(null);
    try {
      const accepted = acceptInternalCounterOffer(session.id, currentDate);
      if (!accepted) return;
      setSession(accepted);
      applyMoodDelta(2);
      onPersist?.();
      toast.success(`${player.Name} acepta la contraoferta.`, {
        description: `Revisa el acuerdo y pulsa «${confirmLabel}» para cerrarlo.`,
      });
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : "No se pudo aceptar la contraoferta.";
      setError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  async function confirmAcceptedAgreement() {
    if (!session?.pendingAcceptedOffer || busy) return;
    setBusy(true);
    setError(null);
    try {
      const applied = await onAccepted(session.pendingAcceptedOffer);
      if (!applied.ok) {
        setError(applied.reason);
        toast.error("No se ha podido cerrar la renovación", { description: applied.reason });
        return;
      }
      completeInternalContractNegotiation(session.id, true, currentDate);
      const completed = getInternalContractNegotiation(session.id);
      setSession(completed ?? { ...session, status: "accepted", pendingAcceptedOffer: undefined });
      onPersist?.();
      const fallbackSuccessTitle =
        kind === "promotion"
          ? "Promoción confirmada"
          : kind === "youth-renewal"
            ? "Contrato juvenil renovado"
            : "Renovación confirmada";
      const fallbackSuccessDescription =
        kind === "promotion"
          ? `${player.Name} se incorpora al primer equipo.`
          : `${player.Name} continuará en el club con las nuevas condiciones.`;
      toast.success(successTitle ?? fallbackSuccessTitle, {
        description: successDescription ?? fallbackSuccessDescription,
      });
      onClose();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : "No se pudo cerrar la renovación.";
      setError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  function withdraw() {
    if (!session || busy) return;
    withdrawInternalContractNegotiation(session.id, currentDate);
    onPersist?.();
    toast.message("Negociación retirada", {
      description: "El jugador podrá volver a hablar contigo más adelante.",
    });
    onClose();
  }

  const moodLevel = mood >= 60 ? "ok" : mood >= 45 ? "warn" : "bad";

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="rn-dialog max-w-[58rem] gap-0 overflow-hidden p-0 [&>button:last-child]:hidden">
        {/* Cabecera: jugador y contrato actual */}
        <DialogHeader className="rn-hero space-y-0 text-left">
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            className="rn-close"
            aria-label="Cerrar negociación"
          >
            <X aria-hidden="true" />
          </button>
          <div className="rn-hero__body">
            <div className="rn-hero__photo">
              <PlayerFace
                name={player.Name}
                image={faceUrl(String(player.ID), player.card)}
                role={roleFromPosition(player.Position)}
                size={76}
              />
              <span className="rn-hero__ovr" title="Media">
                {Math.round(player.OVR)}
              </span>
            </div>
            <div className="min-w-0">
              <p className="rn-eyebrow">
                <Handshake aria-hidden="true" />
                {title ?? defaultCopy.title}
              </p>
              <DialogTitle className="rn-hero__name">{player.Name}</DialogTitle>
              <p className="rn-hero__meta flex items-center gap-1.5">
                <CountryFlag country={player.Nation} size="sm" />
                <span>
                  {player.Position} · {player.Age} años
                  {player.Nation ? ` · ${player.Nation}` : ""}
                </span>
              </p>
              <DialogDescription className="rn-hero__desc">
                {description ?? defaultCopy.description}
              </DialogDescription>
            </div>
          </div>
          <dl className="rn-current" aria-label="Contrato actual">
            <div>
              <dt>Salario actual</dt>
              <dd>{formatEuro(currentWage)}/año</dd>
            </div>
            <div>
              <dt>Le quedan</dt>
              <dd data-warn={(currentYears > 0 && currentYears <= 1) || undefined}>
                {currentYears ? yearsText(currentYears) : "—"}
              </dd>
            </div>
            <div>
              <dt>Cláusula</dt>
              <dd>{currentClause ? formatEuro(currentClause) : "—"}</dd>
            </div>
            <div>
              <dt>Rol actual</dt>
              <dd>{roleLabel(context.currentRole ?? "rotation")}</dd>
            </div>
          </dl>
        </DialogHeader>

        {blockedUntil ? (
          <div className="rn-body rn-body--single">
            <div className="rn-cooldown">
              <Clock aria-hidden="true" />
              <div>
                <p className="rn-cooldown__title">Ahora no quiere hablar</p>
                <p>
                  Prefiere dejar pasar un tiempo antes de volver a negociar. Podrás intentarlo de
                  nuevo a partir del <b>{blockedUntil}</b>.
                </p>
              </div>
            </div>
          </div>
        ) : (
          <div className="rn-body">
            {/* Tu propuesta */}
            <section className="rn-panel" aria-labelledby="rn-offer-title">
              <div className="rn-panel__head">
                <h3 id="rn-offer-title">Tu propuesta</h3>
                {demand && unmet > 0 && !pendingOffer && (
                  <button type="button" className="rn-link" onClick={matchDemand}>
                    <Wand2 aria-hidden="true" />
                    Igualar lo que pide
                  </button>
                )}
              </div>

              <div className="rn-field">
                <div className="rn-field__head">
                  <span className="rn-label" id="rn-years">
                    Duración
                  </span>
                  {demand && <span className="rn-hint">Pide {yearsText(demand.years)}</span>}
                </div>
                <div className="rn-seg" role="radiogroup" aria-labelledby="rn-years">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={years === n}
                      data-asked={demand?.years === n || undefined}
                      onClick={() => setYears(n)}
                      disabled={!!pendingOffer}
                    >
                      {n}
                      <small>{n === 1 ? "año" : "años"}</small>
                    </button>
                  ))}
                </div>
              </div>

              <MoneyField
                label="Salario"
                value={wageM}
                onChange={setWageM}
                step={0.05}
                current={kind === "renewal" ? currentWage : undefined}
                demand={demand?.wage}
                disabled={!!pendingOffer}
                perYear
              />

              <div className="rn-field">
                <div className="rn-field__head">
                  <span className="rn-label" id="rn-role">
                    Rol en el equipo
                  </span>
                  {demand && <span className="rn-hint">Pide {roleLabel(demand.role)}</span>}
                </div>
                <div className="rn-seg rn-seg--roles" role="radiogroup" aria-labelledby="rn-role">
                  {ROLES.map((item) => (
                    <button
                      key={item}
                      type="button"
                      role="radio"
                      aria-checked={role === item}
                      data-asked={demand?.role === item || undefined}
                      onClick={() => setRole(item)}
                      disabled={!!pendingOffer}
                    >
                      {roleLabel(item)}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rn-pair">
                <MoneyField
                  label="Cláusula"
                  value={clauseM}
                  onChange={setClauseM}
                  step={0.5}
                  current={currentClause || undefined}
                  disabled={!!pendingOffer}
                />
                <MoneyField
                  label="Prima de firma"
                  value={bonusM}
                  onChange={setBonusM}
                  step={0.05}
                  demand={hasBonus ? demand?.signingBonus : undefined}
                  disabled={!hasBonus || !!pendingOffer}
                />
              </div>
            </section>

            {/* Lado: lo que pide, impacto y conversación */}
            <div className="rn-side">
              <section className="rn-panel" aria-labelledby="rn-demand-title">
                <div className="rn-panel__head">
                  <h3 id="rn-demand-title">Lo que pide</h3>
                  <span className="rn-hint">
                    {demand
                      ? unmet === 0
                        ? "Cumples todo"
                        : `${unmet} ${unmet === 1 ? "punto" : "puntos"} por debajo`
                      : ""}
                  </span>
                </div>
                {demand ? (
                  <ul className="rn-demand">
                    <DemandRow
                      label="Salario"
                      asked={formatEuro(demand.wage)}
                      offered={formatEuro(offer.wage)}
                      met={offer.wage >= demand.wage}
                    />
                    <DemandRow
                      label="Duración"
                      asked={yearsText(demand.years)}
                      offered={yearsText(offer.years)}
                      met={offer.years === demand.years}
                    />
                    <DemandRow
                      label="Rol"
                      asked={roleLabel(demand.role)}
                      offered={roleLabel(offer.squadRole)}
                      met={offer.squadRole === demand.role}
                    />
                    {hasBonus && (
                      <DemandRow
                        label="Prima"
                        asked={formatEuro(demand.signingBonus)}
                        offered={formatEuro(offer.signingBonus)}
                        met={offer.signingBonus >= demand.signingBonus}
                      />
                    )}
                  </ul>
                ) : (
                  <p className="rn-muted">Calculando sus condiciones…</p>
                )}

                <div className="rn-mood" data-level={moodLevel}>
                  <div className="rn-mood__row">
                    <span className="rn-label">Predisposición</span>
                    <span className="rn-mood__value">
                      {moodText} <b>{mood}</b>
                    </span>
                  </div>
                  <div
                    className="rn-meter"
                    role="meter"
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={mood}
                    aria-label="Predisposición"
                  >
                    <span style={{ width: `${Math.max(4, Math.min(100, mood))}%` }} />
                  </div>
                </div>
              </section>

              <section className="rn-panel" aria-labelledby="rn-money-title">
                <div className="rn-panel__head">
                  <h3 id="rn-money-title">Impacto económico</h3>
                </div>
                <dl className="rn-impact">
                  <div data-over={wageOver || undefined}>
                    <dt>{kind === "renewal" ? "Subida salarial" : "Salario nuevo"}</dt>
                    <dd>{formatEuro(wageCommitment)}/año</dd>
                  </div>
                  <div data-over={wageOver || undefined}>
                    <dt>Margen salarial que queda</dt>
                    <dd>{formatEuro(wageLeft)}</dd>
                  </div>
                  <div data-over={bonusOver || undefined}>
                    <dt>Presupuesto tras la prima</dt>
                    <dd>{formatEuro(budgetLeft)}</dd>
                  </div>
                </dl>
              </section>

              <section className="rn-panel rn-chat" aria-labelledby="rn-chat-title">
                <div className="rn-panel__head">
                  <h3 id="rn-chat-title">Conversación</h3>
                  <span className="rn-hint">
                    Ronda {round} de {MAX_ROUNDS}
                  </span>
                </div>
                <ol className="rn-chat__list" aria-live="polite">
                  {history.length === 0 ? (
                    <li data-by="player">
                      <p>{response}</p>
                    </li>
                  ) : (
                    history.slice(-6).map((entry, index) => (
                      <li key={`${entry.round}-${entry.by}-${index}`} data-by={entry.by}>
                        <span className="rn-chat__who">
                          {entry.by === "club" ? "Tú" : player.Name.split(" ").slice(-1)[0]}
                        </span>
                        <p>{entry.text}</p>
                        <span className="rn-chat__terms">
                          {offerSummary(entry.offer, hasBonus)}
                        </span>
                      </li>
                    ))
                  )}
                </ol>
                {counterOffer && (
                  <div className="rn-counter">
                    <div className="min-w-0">
                      <p className="rn-label">Su contraoferta</p>
                      <p className="rn-counter__terms">{offerSummary(counterOffer, hasBonus)}</p>
                    </div>
                    <button
                      type="button"
                      className="ct-btn ct-btn--ghost ct-btn--sm"
                      onClick={acceptCounter}
                      disabled={busy}
                    >
                      Aceptar
                    </button>
                  </div>
                )}
              </section>
            </div>
          </div>
        )}

        {/* Pie fijo con las acciones */}
        <footer className="rn-actions">
          {(error || wageOver || bonusOver) && (
            <div role="alert" className="rn-alert">
              <AlertTriangle aria-hidden="true" />
              <span>
                {error ??
                  [
                    wageOver &&
                      `La subida supera el margen salarial disponible (${formatEuro(availableRoom)}).`,
                    bonusOver &&
                      `La prima supera el presupuesto de fichajes (${formatEuro(transferBudget)}).`,
                  ]
                    .filter(Boolean)
                    .join(" ")}
              </span>
            </div>
          )}

          {blockedUntil ? (
            <div className="rn-actions__row">
              <button type="button" className="ct-btn ct-btn--ghost" onClick={onClose}>
                Cerrar
              </button>
            </div>
          ) : pendingOffer ? (
            <div className="rn-deal">
              <div className="min-w-0">
                <p className="rn-deal__title">
                  <Check aria-hidden="true" />
                  Acuerdo alcanzado
                </p>
                <p className="rn-deal__terms">{offerSummary(pendingOffer, hasBonus)}</p>
              </div>
              <button
                type="button"
                className="ct-btn ct-btn--primary"
                onClick={confirmAcceptedAgreement}
                disabled={busy}
              >
                {busy ? "Cerrando…" : confirmLabel}
              </button>
            </div>
          ) : (
            <div className="rn-actions__row">
              <button
                type="button"
                className="ct-btn ct-btn--ghost"
                onClick={withdraw}
                disabled={busy || !session}
              >
                <Undo2 aria-hidden="true" className="h-4 w-4" />
                Retirar
              </button>
              <span className="rn-actions__spacer" />
              <button
                type="button"
                className="ct-btn ct-btn--primary"
                onClick={submitOffer}
                disabled={!canSubmit}
              >
                <Handshake aria-hidden="true" className="h-4 w-4" />
                {busy ? "Negociando…" : "Enviar oferta"}
              </button>
            </div>
          )}
        </footer>
      </DialogContent>
    </Dialog>
  );
}

function getPlayerAnnualWageFallback(playerId: string): number {
  return Number(getPlayer(playerId)?.contract.wage ?? 0);
}
