import { useEffect, useState } from "react";
import {
  AlertTriangle,
  Check,
  ChevronRight,
  FileText,
  MessageSquare,
  Minus,
  Pin,
  PinOff,
  Plus,
  Wallet,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { teamById, LEAGUES, type LeagueId } from "@/data/teams";
import { formatEuro, fcPlayerById, marketValueEuros, usePlayersStore } from "@/store/playersStore";
import { stageLabel, MARKET_TIMING, type UserDeal, type SquadRole } from "@/lib/transfers";
import { PlayerFace, roleFromPosition } from "@/components/PlayerFace";
import { getPlayer } from "@/lib/transfers/PlayerIndex";
import { TeamLogo } from "@/components/TeamLogo";
import { dealSteps, dealTone, durationLabel, LOAN_TYPE_LABEL, ROLE_OPTIONS } from "./marketUtils";

interface Props {
  deal: UserDeal;
  onImprove: (
    dealId: string,
    amount: number,
    wage: number,
    clauses?: Partial<import("@/lib/transfers").OfferClauses>,
  ) => void;
  onAcceptDemand: (dealId: string) => void;
  onImproveWage: (
    dealId: string,
    wage: number,
    clauses?: Partial<import("@/lib/transfers").OfferClauses>,
  ) => void;
  onConfirm: (dealId: string) => void;
  onAbandon: (dealId: string) => void;
  onAcceptIncoming: (
    dealId: string,
    clauses?: Partial<import("@/lib/transfers").OfferClauses>,
  ) => void;
  onCounterIncoming: (
    dealId: string,
    demand: number,
    clauses?: Partial<import("@/lib/transfers").OfferClauses>,
  ) => void;
  onCounterOutgoing: (
    dealId: string,
    demand: number,
    clauses?: Partial<import("@/lib/transfers").OfferClauses>,
  ) => void;
  onRejectIncoming: (dealId: string) => void;
  /** Compacta la cabecera cuando la tarjeta ya vive dentro de un grupo por jugador. */
  compactHeader?: boolean;
  /** Marca y acción de fijado, habilitadas en las ofertas recibidas. */
  pinned?: boolean;
  onTogglePin?: (dealId: string, pinned: boolean) => void;
}

function clubName(clubId: string): string {
  try {
    return teamById(clubId)?.name ?? clubId;
  } catch {
    return clubId;
  }
}

function leagueName(clubId: string): string {
  try {
    const league = teamById(clubId)?.league;
    return league ? (LEAGUES[league as LeagueId]?.name ?? league) : "";
  } catch {
    return "";
  }
}

const SELL_ON_OPTIONS = [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50];
const WAGE_SHARE_OPTIONS = Array.from({ length: 21 }, (_, index) => index * 5);
const LOAN_DURATIONS = [6, 12, 24];

function roleLabel(role?: SquadRole): string {
  return ROLE_OPTIONS.find((option) => option.value === (role ?? "rotation"))?.label ?? "Rotación";
}

function loanCondition(type: string | undefined, fee: number | undefined): string {
  if (type === "loan-option") return `Con opción · ${formatEuro(fee ?? 0)}`;
  if (type === "loan-obligation") return `Obligatoria · ${formatEuro(fee ?? 0)}`;
  return "Sin opción de compra";
}

/**
 * Tarjeta de una negociación: quién, en qué fase está, las condiciones y lo
 * que puedes hacer ahora. Solo cuatro tonos: dorado si te toca responder,
 * gris si esperas, verde si hay acuerdo y rojo si se ha roto.
 */
export function DealCard({
  deal,
  onImprove,
  onAcceptDemand,
  onImproveWage,
  onConfirm,
  onAbandon,
  onAcceptIncoming,
  onCounterIncoming,
  onCounterOutgoing,
  onRejectIncoming,
  compactHeader = false,
  pinned = false,
  onTogglePin,
}: Props) {
  const isLoan =
    deal.offer.type === "loan" ||
    deal.offer.type === "loan-option" ||
    deal.offer.type === "loan-obligation";
  const initialLoanClauses =
    isLoan && deal.agreedLoanClauses ? deal.agreedLoanClauses : deal.offer.clauses;

  const [amount, setAmount] = useState(Math.round(deal.offer.amount / 100_000) / 10);
  const [wage, setWage] = useState(Math.round(deal.offer.wageOffer / 100_000) / 10);
  const [playerRole, setPlayerRole] = useState<SquadRole>(
    initialLoanClauses.squadRole ?? "rotation",
  );
  const [contractYears, setContractYears] = useState(
    deal.offer.clauses.contractYears ?? deal.playerYearsDemand ?? 4,
  );
  const [signingBonus, setSigningBonus] = useState(
    deal.offer.type === "free"
      ? Math.round((deal.playerSigningBonusDemand ?? deal.offer.amount) / 100_000) / 10
      : Math.round(deal.offer.amount / 100_000) / 10,
  );
  const [demand, setDemand] = useState(
    deal.offer.type === "loan" ||
      deal.offer.type === "loan-option" ||
      deal.offer.type === "loan-obligation"
      ? Math.round(deal.offer.amount / 100_000) / 10
      : Math.round((deal.valuation.idealPrice || deal.offer.amount) / 100_000) / 10,
  );
  const [incomingLoanRole, setIncomingLoanRole] = useState<SquadRole>(
    initialLoanClauses.squadRole ?? "rotation",
  );
  const [loanWageShare, setLoanWageShare] = useState(() => {
    const storedDestinationShare = Math.round(
      (Math.round((deal.offer.clauses.wageShare ?? 0) * 20) / 20) * 100,
    );
    return deal.direction === "out" ? 100 - storedDestinationShare : storedDestinationShare;
  });
  const [loanDurationMonths, setLoanDurationMonths] = useState(
    deal.offer.clauses.loanDurationMonths || 12,
  );
  useEffect(() => {
    if (!isLoan) return;
    setLoanTypeDemand(
      deal.clubLoanTypeDemand ?? (deal.offer.type as "loan" | "loan-option" | "loan-obligation"),
    );
    const storedDestinationShare = Math.round(
      (Math.round((deal.offer.clauses.wageShare ?? 0) * 20) / 20) * 100,
    );
    setLoanWageShare(
      deal.direction === "out" ? 100 - storedDestinationShare : storedDestinationShare,
    );
    setLoanDurationMonths(deal.offer.clauses.loanDurationMonths || 12);
    setLoanOptionFee(Math.round((deal.offer.clauses.optionFee ?? 0) / 100_000) / 10);
    setIncomingLoanRole(displayedLoanClauses.squadRole ?? "rotation");
  }, [
    deal.id,
    deal.stage,
    deal.offer.type,
    deal.offer.amount,
    deal.offer.clauses.wageShare,
    deal.offer.clauses.loanDurationMonths,
    deal.offer.clauses.optionFee,
    deal.offer.clauses.squadRole,
    deal.clubLoanTypeDemand,
    deal.clubSquadRoleDemand,
    isLoan,
  ]);

  // Sincroniza los campos visibles cuando el club hace una nueva propuesta.
  // No depende del valor local mientras el usuario está escribiendo; solo se
  // actualiza cuando cambia realmente la oferta recibida o la etapa.
  useEffect(() => {
    const nextAmount = Math.round(deal.offer.amount / 100_000) / 10;
    setAmount(nextAmount);
    setSigningBonus(
      deal.offer.type === "free"
        ? Math.round((deal.playerSigningBonusDemand ?? deal.offer.amount) / 100_000) / 10
        : nextAmount,
    );
    const dealIsLoan =
      deal.offer.type === "loan" ||
      deal.offer.type === "loan-option" ||
      deal.offer.type === "loan-obligation";
    if (dealIsLoan) {
      // En cesiones, la prima inicial de la contraoferta debe partir siempre
      // de la prima que acaba de ofrecer el club, también cuando es 0 €.
      setDemand(Math.round(deal.offer.amount / 100_000) / 10);
    } else if (deal.stage === "club-counter") {
      setDemand(Math.round((deal.clubDemand || deal.offer.amount) / 100_000) / 10);
    }
  }, [
    deal.id,
    deal.stage,
    deal.offer.amount,
    deal.playerSigningBonusDemand,
    deal.clubDemand,
    deal.offer.type,
  ]);
  const [loanOptionFee, setLoanOptionFee] = useState(
    Math.round((deal.offer.clauses.optionFee ?? 0) / 100_000) / 10,
  );
  const [loanTypeDemand, setLoanTypeDemand] = useState<"loan" | "loan-option" | "loan-obligation">(
    deal.clubLoanTypeDemand ?? (deal.offer.type as "loan" | "loan-option" | "loan-obligation"),
  );
  const [sellOn, setSellOn] = useState(Math.round((deal.offer.clauses.sellOnPercent ?? 0) * 100));
  useEffect(() => {
    if (isLoan) return;
    setSellOn(Math.round((deal.offer.clauses.sellOnPercent ?? 0) * 100));
  }, [deal.id, deal.stage, deal.offer.clauses.sellOnPercent, isLoan]);
  const closed = deal.stage === "completed" || deal.stage === "failed";
  const rawPlayer = fcPlayerById(deal.playerId);
  const marketPlayer = getPlayer(String(deal.playerId));
  const freeAgentDeal = deal.offer.type === "free" && !marketPlayer?.clubId;
  const totalEconomicBudget = usePlayersStore((s) => s.budget);
  const wageBudget = usePlayersStore((s) => s.wageBudget);
  // `wageBudget` es la asignación salarial total; `wageBill` es la masa
  // salarial anual ya comprometida. El margen real es la diferencia entre ambas.
  const wageBill = usePlayersStore((s) => s.wageBill ?? 0);
  const transferBudget = Math.max(0, totalEconomicBudget - wageBudget);
  const currentCounterAmount = Math.max(0, Math.round(amount * 1_000_000));
  const clubDemandAmount = Math.max(0, Math.round(deal.clubDemand || deal.offer.amount));
  const clubDemandOverBudget =
    deal.direction === "in" && deal.stage === "club-counter" && clubDemandAmount > transferBudget;
  // La falta de presupuesto para igualar la petición del club NO debe
  // bloquear la posibilidad de contraofertar. Solo se bloquea la contraoferta
  // si el importe que el usuario ha escrito supera su propio presupuesto.
  const userCounterOverBudget =
    deal.direction === "in" &&
    deal.stage === "club-counter" &&
    currentCounterAmount > transferBudget;

  // Si la contraoferta guardada anteriormente supera el presupuesto actual,
  // la ajustamos automáticamente al máximo disponible. Esto permite editar
  // la oferta (por ejemplo, 207M con 209M disponibles) aunque la petición del
  // club sea superior al presupuesto y el botón de aceptar permanezca bloqueado.
  useEffect(() => {
    if (deal.direction !== "in" || deal.stage !== "club-counter" || isLoan) return;
    const maxCounterAmount = Math.max(0, transferBudget) / 1_000_000;
    setAmount((current) => Math.min(current, maxCounterAmount));
  }, [deal.id, deal.direction, deal.stage, isLoan, transferBudget]);
  // El pago fijo queda en la bolsa de fichajes; la fase contractual consulta
  // únicamente el margen salarial que resta después de la masa ya comprometida.
  const playerPhase = deal.stage === "player-terms" || deal.stage === "player-decision";
  // El fijo/prima ya se valida contra transferBudget. El contrato del jugador
  // usa una bolsa separada: asignación salarial menos masa salarial actual.
  const effectivePlayerWageBudget = Math.max(0, wageBudget - Math.max(0, wageBill));
  const displayedLoanClauses =
    isLoan && deal.agreedLoanClauses ? deal.agreedLoanClauses : deal.offer.clauses;
  const loanDestinationShare = isLoan
    ? Math.round(Math.max(0, Math.min(1, displayedLoanClauses.wageShare ?? 0)) * 20) / 20
    : 1;
  const myClubLoanShare = isLoan
    ? deal.direction === "out"
      ? 1 - loanDestinationShare
      : loanDestinationShare
    : 1;
  const loanPlayerSalaryCommitment =
    isLoan && deal.direction === "in" && marketPlayer?.contract.wage
      ? Math.max(0, Math.round(marketPlayer.contract.wage * myClubLoanShare))
      : 0;
  const playerWageCommitment = isLoan
    ? loanPlayerSalaryCommitment
    : Math.max(0, Math.round(deal.offer.wageOffer));
  const availableWageRoom = effectivePlayerWageBudget;
  const playerFinancialNeed =
    playerPhase && deal.direction === "in" && playerWageCommitment > availableWageRoom;
  // El bloqueo visual depende del dinero disponible AHORA MISMO. Si el
  // usuario recupera margen moviendo la barra, el precinto desaparece al
  // instante aunque todavía no se haya avanzado un día para limpiar los
  // metadatos del bloqueo temporal.
  const playerFinanciallyBlocked = playerFinancialNeed;
  const playerSalaryOverBudget =
    deal.direction === "in" &&
    deal.stage === "player-terms" &&
    !isLoan &&
    Math.max(0, Math.round(wage * 1_000_000)) > Math.max(0, effectivePlayerWageBudget);
  const signingBonusOverBudget =
    freeAgentDeal &&
    deal.stage === "player-terms" &&
    Math.max(0, Math.round(signingBonus * 1_000_000)) > transferBudget;
  const playerFinanciallySealed = playerPhase && playerFinanciallyBlocked;
  const playerMessageIsFinancialLock =
    deal.playerMessage.startsWith(
      "Ahora mismo no dispongo de dinero suficiente para realizar la operación.",
    ) ||
    deal.playerMessage.startsWith(
      "Ahora mismo no dispongo del margen salarial necesario para cerrar esta operación.",
    );
  const visiblePlayerMessage =
    !playerFinanciallySealed && playerMessageIsFinancialLock
      ? "Ya podemos continuar la negociación. Estoy listo para valorar vuestra propuesta."
      : deal.playerMessage;
  const isFreeAgentDeal = deal.offer.type === "free";
  const operationLabel = deal.offer.isReleaseClause
    ? "Cláusula a "
    : isFreeAgentDeal
      ? "Fichaje directo · "
      : isLoan
        ? deal.direction === "in"
          ? "Cesión desde "
          : "Cesión a "
        : deal.direction === "in"
          ? "Compra a "
          : "Venta a ";
  const displayOtherClubName = isFreeAgentDeal ? "Agente libre" : clubName(deal.otherClubId);
  const duration = deal.offer.clauses.loanDurationMonths || 12;
  const otherClub = isFreeAgentDeal ? null : teamById(deal.otherClubId);
  const otherClubLeague = otherClub ? leagueName(deal.otherClubId) : "";
  const incomingAccent = deal.direction === "out";
  const isRejected =
    deal.stage === "failed" ||
    ["rejected", "final-rejection", "withdrawn", "expired"].includes(deal.offer.status);
  const roleClubName =
    deal.direction === "out" ? (otherClub?.name ?? deal.otherClubId) : clubName(deal.userClubId);

  const tone = dealTone(deal);
  const { steps, current: currentStep } = dealSteps(deal);
  const round = deal.stage === "player-terms" ? (deal.playerNegotiationRounds ?? 0) : deal.rounds;
  const otherName = otherClub?.name ?? deal.otherClubId;
  const statusLabel = isRejected && deal.stage !== "failed" ? "Rechazada" : stageLabel(deal.stage);
  // Valor de tu propio jugador: solo en ofertas de compra recibidas, para
  // saber de un vistazo si la oferta está por encima o por debajo.
  const ownValue =
    deal.direction === "out" && !isLoan && rawPlayer ? marketValueEuros(rawPlayer) : 0;
  const valueDelta =
    ownValue > 0 && deal.offer.amount > 0
      ? Math.round((deal.offer.amount / ownValue - 1) * 100)
      : null;
  const compactOperation = deal.offer.isReleaseClause
    ? "Cláusula de rescisión"
    : isLoan
      ? "Propuesta de cesión"
      : deal.direction === "out"
        ? "Oferta de compra"
        : "Oferta de traspaso";
  const amountLabel = deal.offer.isReleaseClause
    ? "Cláusula"
    : isLoan
      ? "Prima de cesión"
      : deal.offer.type === "free"
        ? "Prima acordada"
        : deal.direction === "out"
          ? "Oferta del club"
          : "Tu oferta";

  // Ventana abierta para la fase actual (contraoferta del club, oferta
  // recibida o negociación con el jugador). Se cierra sola si cambia la fase.
  const [dialog, setDialog] = useState<null | "counter" | "incoming" | "player">(null);
  useEffect(() => {
    setDialog(null);
  }, [deal.stage]);

  const sendClubCounter = () => {
    if (deal.direction === "out") {
      onCounterOutgoing(
        deal.id,
        Math.round(amount * 1_000_000),
        isLoan
          ? {
              wageShare: (100 - loanWageShare) / 100,
              loanDurationMonths,
              optionFee: loanTypeDemand === "loan" ? 0 : Math.round(loanOptionFee * 1_000_000),
              loanType: loanTypeDemand,
              squadRole: incomingLoanRole,
            }
          : { sellOnPercent: sellOn / 100 },
      );
    } else {
      onImprove(
        deal.id,
        Math.round(amount * 1_000_000),
        isLoan ? deal.offer.wageOffer : Math.round(wage * 1_000_000),
        isLoan
          ? {
              wageShare: loanWageShare / 100,
              loanDurationMonths,
              squadRole: playerRole,
              sellOnPercent: deal.offer.type === "loan" ? 0 : sellOn / 100,
              optionFee: deal.offer.type === "loan" ? 0 : Math.round(loanOptionFee * 1_000_000),
            }
          : { sellOnPercent: sellOn / 100 },
      );
    }
    setDialog(null);
  };

  const sendIncomingCounter = () => {
    onCounterIncoming(
      deal.id,
      Math.round(demand * 1_000_000),
      isLoan
        ? {
            wageShare: loanWageShare / 100,
            loanDurationMonths,
            optionFee: loanTypeDemand === "loan" ? 0 : Math.round(loanOptionFee * 1_000_000),
            loanType: loanTypeDemand,
            squadRole: incomingLoanRole,
            sellOnPercent: 0,
          }
        : { sellOnPercent: sellOn / 100 },
    );
    setDialog(null);
  };

  const sendPlayerTerms = () => {
    onImproveWage(deal.id, isLoan ? deal.offer.wageOffer : Math.round(wage * 1_000_000), {
      squadRole: playerRole,
      contractYears,
      ...(freeAgentDeal ? { signingBonus: Math.round(signingBonus * 1_000_000) } : {}),
    });
    setDialog(null);
  };

  const counterDisabled =
    userCounterOverBudget ||
    (deal.direction === "out" &&
      (deal.outgoingCounterRounds ?? 0) >= MARKET_TIMING.maxNegotiationRounds);
  const playerTermsDisabled =
    playerFinanciallyBlocked || playerSalaryOverBudget || signingBonusOverBudget;
  const recentLog = deal.log.slice(-4);

  return (
    <article className="mk-deal" data-tone={tone}>
      {/* Cabecera: jugador (o club, dentro de un grupo), operación y estado */}
      <div className="mk-deal__head">
        {compactHeader ? (
          <span className="mk-deal__crest">
            {otherClub ? (
              <TeamLogo teamName={otherClub.name} leagueName={otherClubLeague} size={30} />
            ) : (
              <span className="mk-free">LIBRE</span>
            )}
          </span>
        ) : (
          <PlayerFace
            name={deal.playerName}
            image={rawPlayer?.card}
            role={roleFromPosition(rawPlayer?.Position ?? "MID")}
            size={48}
            showRing={false}
          />
        )}
        <div className="mk-deal__who">
          <p className="mk-deal__name">{compactHeader ? displayOtherClubName : deal.playerName}</p>
          <p className="mk-deal__op">
            {!compactHeader && otherClub && (
              <TeamLogo teamName={otherClub.name} leagueName={otherClubLeague} size={18} />
            )}
            <span>
              {compactHeader ? (
                compactOperation
              ) : (
                <>
                  {operationLabel}
                  <b>{displayOtherClubName}</b>
                </>
              )}
              {round > 0 ? ` · Ronda ${round}` : ""}
            </span>
          </p>
        </div>
        <div className="mk-deal__side">
          <span className="mk-deal__amount">{formatEuro(deal.offer.amount)}</span>
          <span className="mk-deal__chips">
            {onTogglePin && (
              <button
                type="button"
                className="mk-pin"
                aria-pressed={pinned}
                aria-label={pinned ? "Desfijar oferta" : "Fijar oferta"}
                title={pinned ? "Desfijar oferta" : "Fijar arriba de las ofertas"}
                onClick={(event) => {
                  event.stopPropagation();
                  onTogglePin(deal.id, !pinned);
                }}
              >
                {pinned ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
                <span>{pinned ? "Fijada" : "Fijar"}</span>
              </button>
            )}
            <span className="mk-pill">{statusLabel}</span>
          </span>
        </div>
      </div>

      {/* Fases de la operación */}
      {!closed && !isRejected && (
        <ol className="mk-track" aria-label="Fases de la operación">
          {steps.map((step, index) => {
            const state = index < currentStep ? "done" : index === currentStep ? "current" : "todo";
            return (
              <li
                key={step}
                data-state={state}
                aria-current={state === "current" ? "step" : undefined}
              >
                <span className="mk-track__dot">
                  {state === "done" ? <Check aria-hidden="true" /> : index + 1}
                </span>
                {step}
              </li>
            );
          })}
        </ol>
      )}

      <div className="mk-deal__body">
        {/* Condiciones actuales */}
        <dl className="mk-terms">
          <div>
            <dt>{amountLabel}</dt>
            <dd>
              {formatEuro(deal.offer.amount)}
              {valueDelta !== null && (
                <small>
                  {" "}
                  · {valueDelta > 0 ? "+" : ""}
                  {valueDelta}% s/ valor
                </small>
              )}
            </dd>
          </div>
          {deal.clubDemand > 0 && !(deal.direction === "in" && deal.stage === "player-terms") && (
            <div>
              <dt>El club pide</dt>
              <dd data-tone={deal.stage === "club-counter" ? "action" : undefined}>
                {formatEuro(deal.clubDemand)}
              </dd>
            </div>
          )}
          {!isLoan &&
            deal.direction === "in" &&
            deal.stage === "player-terms" &&
            deal.playerWageDemand > 0 && (
              <div>
                <dt>El jugador pide</dt>
                <dd data-tone="action">
                  {formatEuro(deal.playerWageDemand)}
                  <small>/año</small>
                </dd>
              </div>
            )}
          {isLoan && (
            <>
              <div>
                <dt>Sueldo que paga mi club</dt>
                <dd>{Math.round(myClubLoanShare * 100)}%</dd>
              </div>
              <div>
                <dt>Duración</dt>
                <dd>{durationLabel(duration)}</dd>
              </div>
              <div>
                <dt>Rol en {roleClubName}</dt>
                <dd>{roleLabel(displayedLoanClauses.squadRole)}</dd>
              </div>
              <div>
                <dt>Compra</dt>
                <dd>{loanCondition(deal.offer.type, deal.offer.clauses.optionFee)}</dd>
              </div>
            </>
          )}
          {!isLoan && (
            <div>
              <dt>Futura venta</dt>
              <dd>{Math.round((deal.offer.clauses.sellOnPercent ?? 0) * 100)}%</dd>
            </div>
          )}
        </dl>

        {/* Lo que dicen el club y el jugador */}
        {(deal.clubMessage || (deal.playerMessage && deal.stage !== "player-terms")) && (
          <div className="mk-msgs">
            {deal.clubMessage && (
              <div className="mk-msg">
                <span className="mk-msg__who">
                  {isFreeAgentDeal ? "Agente del jugador" : otherName}
                </span>
                <p>{deal.clubMessage}</p>
              </div>
            )}
            {deal.playerMessage && deal.stage !== "player-terms" && (
              <div className="mk-msg" data-tone={deal.stage === "failed" ? "bad" : undefined}>
                <span className="mk-msg__who">{deal.playerName}</span>
                <p>{deal.playerMessage}</p>
              </div>
            )}
          </div>
        )}

        {/* Contraoferta del club: resumen y ventana de respuesta */}
        {!closed && deal.stage === "club-counter" && (
          <div className="mk-panel" data-tone="action">
            <div>
              <p className="mk-panel__kicker">Te toca responder</p>
              <p className="mk-panel__title">
                {deal.direction === "out"
                  ? `${otherName} responde a tu petición`
                  : `${otherName} ha contraofertado`}
              </p>
              <p className="mk-panel__text">
                {deal.clubDemand > 0 ? (
                  <>
                    Pide <b>{formatEuro(deal.clubDemand)}</b>
                    {isLoan ? " y nuevas condiciones para la cesión." : "."}
                  </>
                ) : (
                  "Revisa sus condiciones y decide."
                )}
              </p>
            </div>
            <div className="mk-buttons">
              <button
                type="button"
                className="ct-btn ct-btn--primary ct-btn--sm"
                onClick={() => setDialog("counter")}
              >
                Responder
              </button>
              <span className="mk-buttons__spacer" />
              <button
                type="button"
                className="ct-btn ct-btn--ghost ct-btn--sm"
                onClick={() => onAbandon(deal.id)}
              >
                Retirarse
              </button>
            </div>
          </div>
        )}

        {/* El club valora tu contraoferta */}
        {!closed && deal.stage === "club-waiting" && (
          <div className="mk-panel">
            <div className="mk-panel__head">
              <div>
                <p className="mk-panel__kicker">Propuesta en valoración</p>
                <p className="mk-panel__title">{otherName} está estudiando tu propuesta</p>
              </div>
              <span className="mk-panel__when">
                Respuesta: <b>{deal.respondsOn}</b>
              </span>
            </div>
            {isLoan &&
              (deal.lastUserCounterClauses || deal.lastUserCounterAmount !== undefined) && (
                <dl className="mk-terms">
                  <div>
                    <dt>Prima de cesión</dt>
                    <dd>{formatEuro(deal.lastUserCounterAmount ?? deal.offer.amount)}</dd>
                  </div>
                  <div>
                    <dt>Sueldo que paga mi club</dt>
                    <dd>
                      {deal.direction === "out"
                        ? 100 -
                          Math.round(
                            ((deal.lastUserCounterClauses?.wageShare as number | undefined) ??
                              deal.offer.clauses.wageShare ??
                              0) * 100,
                          )
                        : Math.round(
                            ((deal.lastUserCounterClauses?.wageShare as number | undefined) ??
                              deal.offer.clauses.wageShare ??
                              0) * 100,
                          )}
                      %
                    </dd>
                  </div>
                  <div>
                    <dt>Duración</dt>
                    <dd>
                      {durationLabel(
                        deal.lastUserCounterClauses?.loanDurationMonths ??
                          deal.offer.clauses.loanDurationMonths ??
                          12,
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>Rol en {roleClubName}</dt>
                    <dd>
                      {roleLabel(
                        (deal.lastUserCounterClauses?.squadRole as SquadRole | undefined) ??
                          displayedLoanClauses.squadRole,
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>Compra</dt>
                    <dd>
                      {loanCondition(
                        deal.lastUserCounterClauses?.loanType ?? deal.offer.type,
                        deal.lastUserCounterClauses?.optionFee ?? deal.offer.clauses.optionFee ?? 0,
                      )}
                    </dd>
                  </div>
                </dl>
              )}
            <div className="mk-buttons">
              <button
                type="button"
                className="ct-btn ct-btn--ghost ct-btn--sm"
                onClick={() => onAbandon(deal.id)}
              >
                Retirarse
              </button>
            </div>
          </div>
        )}

        {/* Negociación con el jugador: resumen y sala de negociación */}
        {!closed && deal.stage === "player-terms" && (
          <div className="mk-panel" data-tone="action">
            <div>
              <p className="mk-panel__kicker">
                {deal.offer.isReleaseClause ? "Paso 1 de 2 · Te toca proponer" : "Te toca proponer"}
              </p>
              <p className="mk-panel__title">Negociación con el jugador</p>
              <p className="mk-panel__text">
                {!isLoan && deal.playerWageDemand > 0 ? (
                  <>
                    Pide <b>{formatEuro(deal.playerWageDemand)}/año</b>
                    {deal.playerYearsDemand ? (
                      <>
                        {" "}
                        durante{" "}
                        <b>
                          {deal.playerYearsDemand} {deal.playerYearsDemand === 1 ? "año" : "años"}
                        </b>
                      </>
                    ) : null}
                    {deal.playerRoleDemand ? (
                      <>
                        {" "}
                        como <b>{roleLabel(deal.playerRoleDemand)}</b>
                      </>
                    ) : null}
                    .
                  </>
                ) : (
                  "El jugador espera tu propuesta de rol para cerrar la cesión."
                )}
              </p>
            </div>
            <div className="mk-buttons">
              <button
                type="button"
                className="ct-btn ct-btn--primary ct-btn--sm"
                disabled={playerFinanciallyBlocked}
                onClick={() => setDialog("player")}
              >
                Negociar con el jugador
              </button>
              <span className="mk-buttons__spacer" />
              <button
                type="button"
                className="ct-btn ct-btn--ghost ct-btn--sm"
                onClick={() => onAbandon(deal.id)}
              >
                Abandonar
              </button>
            </div>
          </div>
        )}

        {/* El jugador decide */}
        {!closed && deal.stage === "player-decision" && !playerFinanciallySealed && (
          <div className="mk-panel">
            <div className="mk-panel__head">
              <div>
                <p className="mk-panel__kicker">Decisión del jugador</p>
                <p className="mk-panel__title">
                  {visiblePlayerMessage || "El jugador está valorando la operación."}
                </p>
              </div>
              {deal.respondsOn && (
                <span className="mk-panel__when">
                  Respuesta: <b>{deal.respondsOn}</b>
                </span>
              )}
            </div>
            <p className="mk-panel__text">Recibirás su respuesta automáticamente.</p>
          </div>
        )}

        {!closed && deal.stage === "player-decision" && playerFinanciallySealed && (
          <div className="mk-panel">
            <p className="mk-panel__kicker">Negociación en pausa</p>
            <p className="mk-panel__text">
              {deal.playerMessage ||
                "El margen salarial disponible no cubre las condiciones actuales. La negociación se reabrirá cuando recuperes margen o ajustes el presupuesto salarial."}
            </p>
          </div>
        )}

        {/* Venta acordada: cierre administrativo */}
        {!closed && deal.stage === "closing" && (
          <div className="mk-panel">
            <div className="mk-panel__head">
              <div>
                <p className="mk-panel__kicker">Cierre administrativo</p>
                <p className="mk-panel__title">La operación ya está acordada</p>
              </div>
              <span className="mk-panel__when">
                Efectiva: <b>{deal.respondsOn}</b>
              </span>
            </div>
            <p className="mk-panel__text">
              Ese día se ingresará el importe y se liberará su salario.
            </p>
          </div>
        )}

        {/* Todo acordado: falta tu firma */}
        {!closed && deal.stage === "ready" && (
          <div className="mk-panel" data-tone="action">
            <div>
              <p className="mk-panel__kicker">Todo acordado</p>
              <p className="mk-panel__title">Solo falta tu confirmación</p>
            </div>
            <div className="mk-buttons">
              <button
                type="button"
                className="ct-btn ct-btn--primary ct-btn--sm"
                onClick={() => onConfirm(deal.id)}
              >
                {deal.offer.isReleaseClause
                  ? "Pagar cláusula y cerrar fichaje"
                  : isLoan
                    ? "Cerrar cesión"
                    : deal.direction === "in"
                      ? "Cerrar fichaje"
                      : "Cerrar venta"}
              </button>
              <span className="mk-buttons__spacer" />
              <button
                type="button"
                className="ct-btn ct-btn--ghost ct-btn--sm"
                onClick={() => onAbandon(deal.id)}
              >
                Cancelar
              </button>
            </div>
          </div>
        )}

        {/* Oferta recibida por un jugador tuyo: resumen y carta oficial */}
        {!closed && deal.stage === "incoming" && (
          <div className="mk-panel" data-tone="action">
            <div>
              <p className="mk-panel__kicker">Te toca responder</p>
              <p className="mk-panel__title">
                {isLoan
                  ? `${otherName} propone una cesión`
                  : `${otherName} quiere comprar a ${deal.playerName}`}
              </p>
              <p className="mk-panel__text">
                {isLoan ? (
                  <>
                    {durationLabel(duration)} · tu club pagaría el{" "}
                    <b>{Math.round(myClubLoanShare * 100)}%</b> de la ficha.
                  </>
                ) : valueDelta !== null ? (
                  <>
                    Ofrece <b>{formatEuro(deal.offer.amount)}</b>, un{" "}
                    <b>
                      {Math.abs(valueDelta)}% {valueDelta >= 0 ? "por encima" : "por debajo"}
                    </b>{" "}
                    de su valor.
                  </>
                ) : (
                  <>
                    Ofrece <b>{formatEuro(deal.offer.amount)}</b>.
                  </>
                )}
              </p>
            </div>
            <div className="mk-buttons">
              <button
                type="button"
                className="ct-btn ct-btn--primary ct-btn--sm"
                onClick={() =>
                  onAcceptIncoming(deal.id, isLoan ? { squadRole: incomingLoanRole } : undefined)
                }
              >
                {isLoan ? "Aceptar cesión" : "Aceptar oferta"}
              </button>
              <button
                type="button"
                className="ct-btn ct-btn--ghost ct-btn--sm"
                onClick={() => setDialog("incoming")}
              >
                Ver oferta y negociar
              </button>
              <span className="mk-buttons__spacer" />
              <button
                type="button"
                className="ct-btn ct-btn--danger ct-btn--sm"
                onClick={() => onRejectIncoming(deal.id)}
              >
                Rechazar
              </button>
            </div>
          </div>
        )}

        {/* Oferta enviada, esperando al club */}
        {!closed && deal.stage === "waiting-club" && (
          <div className="mk-panel">
            <div className="mk-panel__head">
              <div>
                <p className="mk-panel__kicker">Esperando respuesta</p>
                <p className="mk-panel__title">
                  {isFreeAgentDeal
                    ? "Propuesta enviada al jugador"
                    : `Oferta enviada a ${otherName}`}
                </p>
              </div>
              <span className="mk-panel__when">
                Respuesta prevista: <b>{deal.respondsOn}</b>
              </span>
            </div>
            <div className="mk-buttons">
              <button
                type="button"
                className="ct-btn ct-btn--ghost ct-btn--sm"
                onClick={() => onAbandon(deal.id)}
              >
                Retirar oferta
              </button>
            </div>
          </div>
        )}

        {deal.log.length > 0 && (
          <details className="mk-log">
            <summary>
              <ChevronRight aria-hidden="true" />
              Historial de la negociación ({deal.log.length})
            </summary>
            <ol>
              {deal.log.map((entry, index) => (
                <li key={`${entry.date}-${index}`}>
                  <time>{entry.date}</time>
                  {entry.text}
                </li>
              ))}
            </ol>
          </details>
        )}
        {playerFinanciallySealed && (
          <div className="mk-seal" aria-live="polite">
            <div className="mk-seal__box">
              <AlertTriangle aria-hidden="true" />
              <div>
                <p className="mk-seal__title">Negociación en pausa</p>
                <p className="mk-seal__text">
                  El margen salarial disponible no cubre las condiciones actuales. Se reabrirá
                  automáticamente cuando recuperes margen o ajustes el reparto del presupuesto.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ================= Ventanas de cada fase ================= */}
      <Dialog open={dialog !== null} onOpenChange={(open) => !open && setDialog(null)}>
        <DialogContent className="rn-dialog mk-dialog max-w-[58rem] gap-0 overflow-hidden p-0 [&>button:last-child]:hidden">
          <DialogHeader className="rn-hero space-y-0 text-left">
            <button
              type="button"
              onClick={() => setDialog(null)}
              className="rn-close"
              aria-label="Cerrar"
            >
              <X aria-hidden="true" />
            </button>
            <div className="rn-hero__body">
              <div className="rn-hero__photo">
                <PlayerFace
                  name={deal.playerName}
                  image={rawPlayer?.card}
                  role={roleFromPosition(rawPlayer?.Position ?? "MID")}
                  size={76}
                />
                {rawPlayer && (
                  <span className="rn-hero__ovr" title="Media">
                    {Math.round(rawPlayer.OVR)}
                  </span>
                )}
              </div>
              <div className="min-w-0">
                <p className="rn-eyebrow">
                  {dialog === "player" ? (
                    <MessageSquare aria-hidden="true" />
                  ) : (
                    <FileText aria-hidden="true" />
                  )}
                  {dialog === "incoming"
                    ? `Oferta oficial · ${otherName}`
                    : dialog === "counter"
                      ? `Contraoferta · ${otherName}`
                      : deal.offer.isReleaseClause
                        ? "Cláusula · contrato del jugador"
                        : "Negociación con el jugador"}
                </p>
                <DialogTitle className="rn-hero__name">{deal.playerName}</DialogTitle>
                <p className="rn-hero__meta flex flex-wrap items-center gap-x-2 gap-y-1">
                  {otherClub && (
                    <TeamLogo teamName={otherClub.name} leagueName={otherClubLeague} size={18} />
                  )}
                  <span>
                    {operationLabel}
                    {displayOtherClubName}
                    {rawPlayer ? ` · ${rawPlayer.Age} años` : ""}
                    {round > 0 ? ` · Ronda ${round}` : ""}
                  </span>
                </p>
                <DialogDescription className="sr-only">
                  {dialog === "incoming"
                    ? "Responde a la oferta recibida por tu jugador."
                    : dialog === "counter"
                      ? "Responde a la contraoferta del club."
                      : "Propón al jugador las condiciones de su contrato."}
                </DialogDescription>
              </div>
            </div>

            {/* Cifras clave de la fase */}
            {dialog === "incoming" && (
              <dl className="rn-current">
                <div>
                  <dt>{isLoan ? "Prima de cesión" : "Oferta"}</dt>
                  <dd>{formatEuro(deal.offer.amount)}</dd>
                </div>
                {isLoan ? (
                  <>
                    <div>
                      <dt>Duración</dt>
                      <dd>{durationLabel(duration)}</dd>
                    </div>
                    <div>
                      <dt>Tu club paga</dt>
                      <dd>{Math.round(myClubLoanShare * 100)}% ficha</dd>
                    </div>
                    <div>
                      <dt>Compra</dt>
                      <dd>{loanCondition(deal.offer.type, deal.offer.clauses.optionFee)}</dd>
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <dt>Valor del jugador</dt>
                      <dd>{ownValue > 0 ? formatEuro(ownValue) : "—"}</dd>
                    </div>
                    <div>
                      <dt>Diferencia</dt>
                      <dd data-tone={valueDelta !== null && valueDelta >= 0 ? "ok" : undefined}>
                        {valueDelta === null ? "—" : `${valueDelta > 0 ? "+" : ""}${valueDelta}%`}
                      </dd>
                    </div>
                    <div>
                      <dt>Futura venta</dt>
                      <dd>{Math.round((deal.offer.clauses.sellOnPercent ?? 0) * 100)}%</dd>
                    </div>
                  </>
                )}
              </dl>
            )}
            {dialog === "counter" && (
              <dl className="rn-current">
                <div>
                  <dt>{deal.direction === "out" ? "Su oferta" : "Tu oferta"}</dt>
                  <dd>{formatEuro(deal.offer.amount)}</dd>
                </div>
                <div>
                  <dt>{deal.direction === "out" ? "Tú pedías" : "El club pide"}</dt>
                  <dd data-tone="action">
                    {deal.clubDemand > 0 ? formatEuro(deal.clubDemand) : "—"}
                  </dd>
                </div>
                <div>
                  <dt>Diferencia</dt>
                  <dd>
                    {deal.clubDemand > 0
                      ? formatEuro(Math.abs(deal.clubDemand - deal.offer.amount))
                      : "—"}
                  </dd>
                </div>
                <div>
                  <dt>{deal.direction === "in" ? "Dinero para fichajes" : "Rondas"}</dt>
                  <dd>
                    {deal.direction === "in"
                      ? formatEuro(transferBudget)
                      : `${deal.outgoingCounterRounds ?? 0}/${MARKET_TIMING.maxNegotiationRounds}`}
                  </dd>
                </div>
              </dl>
            )}
            {dialog === "player" && (
              <dl className="rn-current">
                <div>
                  <dt>Salario que pide</dt>
                  <dd data-tone="action">
                    {!isLoan && deal.playerWageDemand > 0 ? (
                      <>
                        {formatEuro(deal.playerWageDemand)}
                        <small>/año</small>
                      </>
                    ) : (
                      "—"
                    )}
                  </dd>
                </div>
                <div>
                  <dt>Duración que pide</dt>
                  <dd>
                    {deal.playerYearsDemand
                      ? `${deal.playerYearsDemand} ${deal.playerYearsDemand === 1 ? "año" : "años"}`
                      : "—"}
                  </dd>
                </div>
                <div>
                  <dt>Rol que pide</dt>
                  <dd>{deal.playerRoleDemand ? roleLabel(deal.playerRoleDemand) : "—"}</dd>
                </div>
                <div>
                  <dt>Máximo salarial</dt>
                  <dd>{isLoan ? "—" : formatEuro(effectivePlayerWageBudget)}</dd>
                </div>
              </dl>
            )}
          </DialogHeader>

          <div className="rn-body">
            {/* ---- Contraoferta del club ---- */}
            {dialog === "counter" && (
              <>
                <section className="rn-panel" aria-labelledby={`mk-counter-${deal.id}`}>
                  <div className="rn-panel__head">
                    <h3 id={`mk-counter-${deal.id}`}>Tu respuesta</h3>
                  </div>
                  {!isLoan ? (
                    <div className="rn-pair">
                      <MoneyStepper
                        label="Nueva oferta"
                        value={amount}
                        onChange={setAmount}
                        step={0.5}
                        max={deal.direction === "in" ? transferBudget / 1_000_000 : undefined}
                      />
                      <NumberSelect
                        label="% de futura venta"
                        value={sellOn}
                        onChange={setSellOn}
                        options={SELL_ON_OPTIONS}
                      />
                    </div>
                  ) : (
                    <>
                      <div className="mk-fields">
                        <MoneyField label="Prima de cesión" value={amount} onChange={setAmount} />
                        <NumberSelect
                          label="Sueldo que paga mi club"
                          value={loanWageShare}
                          onChange={setLoanWageShare}
                          options={WAGE_SHARE_OPTIONS}
                        />
                        <NumberSelect
                          label="Duración"
                          value={loanDurationMonths}
                          onChange={setLoanDurationMonths}
                          options={LOAN_DURATIONS}
                          formatter={durationLabel}
                        />
                        <TextSelect
                          label={`Rol en ${roleClubName}`}
                          value={incomingLoanRole}
                          onChange={(value) => setIncomingLoanRole(value as SquadRole)}
                          options={ROLE_OPTIONS}
                        />
                        <TextSelect
                          label="Condición de compra"
                          value={loanTypeDemand}
                          onChange={(value) =>
                            setLoanTypeDemand(value as "loan" | "loan-option" | "loan-obligation")
                          }
                          options={LOAN_TYPE_OPTIONS}
                        />
                        {loanTypeDemand !== "loan" && (
                          <MoneyField
                            label={
                              loanTypeDemand === "loan-option"
                                ? "Precio de la opción"
                                : "Precio de compra obligatoria"
                            }
                            value={loanOptionFee}
                            onChange={setLoanOptionFee}
                            step={0.1}
                          />
                        )}
                        {loanTypeDemand !== "loan" && (
                          <NumberSelect
                            label="% de futura reventa"
                            value={sellOn}
                            onChange={setSellOn}
                            options={SELL_ON_OPTIONS}
                          />
                        )}
                      </div>
                      <p className="rn-hint">
                        Mi club pagará el {loanWageShare}% de la ficha y {otherName} el{" "}
                        {100 - loanWageShare}%. Irá como {roleLabel(incomingLoanRole)}.
                      </p>
                    </>
                  )}
                  {clubDemandOverBudget && deal.direction === "in" && !isLoan && (
                    <p className="rn-alert">
                      <AlertTriangle aria-hidden="true" />
                      Su petición supera tu dinero para fichajes: puedes contraofertar hasta lo que
                      tengas disponible.
                    </p>
                  )}
                </section>
                <ConversationPanel
                  title={`Lo que dice ${isFreeAgentDeal ? "el agente" : otherName}`}
                  message={deal.clubMessage}
                  who={otherName}
                  log={recentLog}
                />
              </>
            )}

            {/* ---- Oferta recibida ---- */}
            {dialog === "incoming" && (
              <>
                <section className="rn-panel" aria-labelledby={`mk-letter-${deal.id}`}>
                  <div className="rn-panel__head">
                    <h3 id={`mk-letter-${deal.id}`}>Carta de {otherName}</h3>
                  </div>
                  <div className="mk-letter">
                    {otherClub && (
                      <span className="mk-letter__crest">
                        <TeamLogo
                          teamName={otherClub.name}
                          leagueName={otherClubLeague}
                          size={44}
                        />
                      </span>
                    )}
                    <p className="mk-letter__body">
                      {deal.clubMessage ||
                        `La dirección deportiva de ${otherName} presenta una oferta formal ${isLoan ? "de cesión" : "de traspaso"} por ${deal.playerName}.`}
                    </p>
                    <p className="mk-letter__sign">Dirección deportiva · {otherName}</p>
                  </div>
                  {recentLog.length > 0 && (
                    <ol className="mk-timeline">
                      {recentLog.map((entry, index) => (
                        <li key={`${entry.date}-${index}`}>
                          <time>{entry.date}</time>
                          {entry.text}
                        </li>
                      ))}
                    </ol>
                  )}
                </section>
                <section className="rn-panel" aria-labelledby={`mk-ask-${deal.id}`}>
                  <div className="rn-panel__head">
                    <h3 id={`mk-ask-${deal.id}`}>Pedir otras condiciones</h3>
                  </div>
                  {!isLoan ? (
                    <div className="rn-pair">
                      <MoneyStepper
                        label="Precio que pides"
                        value={demand}
                        onChange={setDemand}
                        step={0.5}
                      />
                      <NumberSelect
                        label="% de futura venta"
                        value={sellOn}
                        onChange={setSellOn}
                        options={SELL_ON_OPTIONS}
                      />
                    </div>
                  ) : (
                    <>
                      <div className="mk-fields">
                        <MoneyField label="Prima que pides" value={demand} onChange={setDemand} />
                        <TextSelect
                          label="Condición de compra"
                          value={loanTypeDemand}
                          onChange={(value) =>
                            setLoanTypeDemand(value as "loan" | "loan-option" | "loan-obligation")
                          }
                          options={LOAN_TYPE_OPTIONS}
                        />
                        <NumberSelect
                          label="% del sueldo que paga mi club"
                          value={loanWageShare}
                          onChange={setLoanWageShare}
                          options={WAGE_SHARE_OPTIONS}
                        />
                        <NumberSelect
                          label="Duración"
                          value={loanDurationMonths}
                          onChange={setLoanDurationMonths}
                          options={LOAN_DURATIONS}
                          formatter={durationLabel}
                        />
                        <TextSelect
                          label={`Rol previsto en ${roleClubName}`}
                          value={incomingLoanRole}
                          onChange={(value) => setIncomingLoanRole(value as SquadRole)}
                          options={ROLE_OPTIONS}
                        />
                        {loanTypeDemand !== "loan" && (
                          <MoneyField
                            label={
                              loanTypeDemand === "loan-option"
                                ? "Precio de la opción"
                                : "Precio de compra obligatoria"
                            }
                            value={loanOptionFee}
                            onChange={setLoanOptionFee}
                            step={0.1}
                          />
                        )}
                      </div>
                      <p className="rn-hint">
                        La ficha anual no cambia ({formatEuro(deal.offer.wageOffer)}/año). Mi club
                        pagará el {loanWageShare}% y {otherName} el {100 - loanWageShare}%.
                      </p>
                    </>
                  )}
                  {ownValue > 0 && !isLoan && (
                    <p className="rn-hint">
                      Valor de mercado de {deal.playerName}: {formatEuro(ownValue)}.
                    </p>
                  )}
                </section>
              </>
            )}

            {/* ---- Negociación con el jugador ---- */}
            {dialog === "player" && (
              <>
                <section className="rn-panel" aria-labelledby={`mk-terms-${deal.id}`}>
                  <div className="rn-panel__head">
                    <h3 id={`mk-terms-${deal.id}`}>Tu propuesta</h3>
                  </div>
                  <div className="rn-field">
                    <span className="rn-label" id={`mk-role-${deal.id}`}>
                      Rol en el equipo
                    </span>
                    <div
                      className="rn-seg rn-seg--roles"
                      role="radiogroup"
                      aria-labelledby={`mk-role-${deal.id}`}
                    >
                      {ROLE_OPTIONS.map((option) => (
                        <button
                          key={option.value}
                          type="button"
                          role="radio"
                          aria-checked={playerRole === option.value}
                          data-asked={deal.playerRoleDemand === option.value || undefined}
                          onClick={() => setPlayerRole(option.value)}
                        >
                          {option.value === "prospect" ? "Promesa" : option.label}
                        </button>
                      ))}
                    </div>
                  </div>
                  {!isLoan && (
                    <div className="rn-field">
                      <span className="rn-label" id={`mk-years-${deal.id}`}>
                        Duración del contrato
                      </span>
                      <div
                        className="rn-seg mk-seg-6"
                        role="radiogroup"
                        aria-labelledby={`mk-years-${deal.id}`}
                      >
                        {[1, 2, 3, 4, 5, 6].map((n) => (
                          <button
                            key={n}
                            type="button"
                            role="radio"
                            aria-checked={contractYears === n}
                            data-asked={deal.playerYearsDemand === n || undefined}
                            onClick={() => setContractYears(n)}
                          >
                            {n}
                            <small>{n === 1 ? "año" : "años"}</small>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="rn-pair">
                    {isLoan ? (
                      <div className="rn-field">
                        <span className="rn-label">Salario anual</span>
                        <span className="mk-readonly">
                          {formatEuro(deal.offer.wageOffer)}/año{" "}
                          <small>· acordado con el club</small>
                        </span>
                      </div>
                    ) : (
                      <MoneyStepper
                        label="Salario anual"
                        value={wage}
                        onChange={setWage}
                        step={0.1}
                        suffix="M €/año"
                      />
                    )}
                    {!isLoan && freeAgentDeal && (
                      <MoneyStepper
                        label="Prima de fichaje"
                        value={signingBonus}
                        onChange={setSigningBonus}
                        step={0.1}
                      />
                    )}
                  </div>
                  <span className="rn-hint">El punto ámbar marca lo que pide el jugador.</span>
                </section>
                <div className="rn-side">
                  <ConversationPanel
                    title={`Habla ${deal.playerName}`}
                    message={
                      playerFinanciallySealed
                        ? "El margen salarial disponible no cubre las condiciones actuales. La negociación se reabrirá cuando recuperes margen o ajustes el presupuesto salarial."
                        : visiblePlayerMessage
                    }
                    who={deal.playerName}
                    log={[]}
                  />
                  {!isLoan && (
                    <section className="rn-panel" aria-labelledby={`mk-impact-${deal.id}`}>
                      <div className="rn-panel__head">
                        <h3 id={`mk-impact-${deal.id}`}>
                          <Wallet aria-hidden="true" />
                          Impacto
                        </h3>
                      </div>
                      <dl className="rn-impact">
                        <div>
                          <dt>Margen salarial</dt>
                          <dd>{formatEuro(effectivePlayerWageBudget)}</dd>
                        </div>
                        <div data-over={playerSalaryOverBudget || undefined}>
                          <dt>Salario propuesto</dt>
                          <dd>{formatEuro(Math.max(0, Math.round(wage * 1_000_000)))}</dd>
                        </div>
                        {freeAgentDeal && (
                          <div data-over={signingBonusOverBudget || undefined}>
                            <dt>Prima / fichajes</dt>
                            <dd>
                              {formatEuro(Math.max(0, Math.round(signingBonus * 1_000_000)))} de{" "}
                              {formatEuro(transferBudget)}
                            </dd>
                          </div>
                        )}
                      </dl>
                    </section>
                  )}
                </div>
              </>
            )}
          </div>

          {/* Acciones */}
          <div className="rn-actions">
            {dialog === "player" &&
              (playerFinanciallyBlocked || playerSalaryOverBudget || signingBonusOverBudget) && (
                <p className="rn-alert">
                  <AlertTriangle aria-hidden="true" />
                  {playerFinanciallyBlocked
                    ? "El margen salarial no cubre las condiciones actuales. Ajusta el reparto del presupuesto para continuar."
                    : signingBonusOverBudget
                      ? "La prima supera tu dinero para fichajes."
                      : "El salario supera tu margen salarial."}
                </p>
              )}
            <div className="rn-actions__row">
              {dialog === "counter" && (
                <>
                  <button
                    type="button"
                    className="ct-btn ct-btn--ghost"
                    onClick={() => onAbandon(deal.id)}
                  >
                    Retirarse
                  </button>
                  <span className="rn-actions__spacer" />
                  <button
                    type="button"
                    className="ct-btn ct-btn--ghost"
                    disabled={counterDisabled}
                    onClick={sendClubCounter}
                  >
                    Contraofertar
                  </button>
                  <button
                    type="button"
                    className="ct-btn ct-btn--primary"
                    disabled={clubDemandOverBudget}
                    onClick={() => {
                      onAcceptDemand(deal.id);
                      setDialog(null);
                    }}
                  >
                    Aceptar sus condiciones
                  </button>
                </>
              )}
              {dialog === "incoming" && (
                <>
                  <button
                    type="button"
                    className="ct-btn ct-btn--danger"
                    onClick={() => {
                      onRejectIncoming(deal.id);
                      setDialog(null);
                    }}
                  >
                    Rechazar
                  </button>
                  <span className="rn-actions__spacer" />
                  <button
                    type="button"
                    className="ct-btn ct-btn--ghost"
                    onClick={sendIncomingCounter}
                  >
                    Contraofertar
                  </button>
                  <button
                    type="button"
                    className="ct-btn ct-btn--primary"
                    onClick={() => {
                      onAcceptIncoming(
                        deal.id,
                        isLoan ? { squadRole: incomingLoanRole } : undefined,
                      );
                      setDialog(null);
                    }}
                  >
                    {isLoan ? "Aceptar cesión" : "Aceptar oferta"}
                  </button>
                </>
              )}
              {dialog === "player" && (
                <>
                  <button
                    type="button"
                    className="ct-btn ct-btn--ghost"
                    onClick={() => onAbandon(deal.id)}
                  >
                    Abandonar
                  </button>
                  <span className="rn-actions__spacer" />
                  <button
                    type="button"
                    className="ct-btn ct-btn--primary"
                    disabled={playerTermsDisabled}
                    onClick={sendPlayerTerms}
                  >
                    Enviar propuesta
                  </button>
                </>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </article>
  );
}

const LOAN_TYPE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "loan", label: LOAN_TYPE_LABEL.loan },
  { value: "loan-option", label: LOAN_TYPE_LABEL["loan-option"] },
  { value: "loan-obligation", label: LOAN_TYPE_LABEL["loan-obligation"] },
];

/** Importe en millones de euros. */
function MoneyField({
  label,
  value,
  onChange,
  step = 0.5,
  max,
  suffix = "M €",
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  step?: number;
  max?: number;
  suffix?: string;
}) {
  return (
    <label className="mk-field">
      <span className="mk-field__label">{label}</span>
      <span className="mk-money">
        <input
          type="number"
          inputMode="decimal"
          className="mk-input"
          min={0}
          max={max}
          step={step}
          value={value}
          onChange={(e) => {
            const parsed = Math.max(0, Number(e.target.value));
            onChange(max === undefined ? parsed : Math.min(parsed, max));
          }}
        />
        <span>{suffix}</span>
      </span>
    </label>
  );
}

function NumberSelect({
  label,
  value,
  onChange,
  options,
  formatter = (v) => `${v}%`,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  options: number[];
  formatter?: (value: number) => string;
}) {
  return (
    <label className="mk-field">
      <span className="mk-field__label">{label}</span>
      <select
        className="mk-select"
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {formatter(option)}
          </option>
        ))}
      </select>
    </label>
  );
}

function TextSelect({
  label,
  value,
  onChange,
  options,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
}) {
  return (
    <label className="mk-field">
      <span className="mk-field__label">{label}</span>
      <select className="mk-select" value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Importe en millones con botones − / +, igual que en las renovaciones. */
function MoneyStepper({
  label,
  value,
  onChange,
  step = 0.5,
  max,
  suffix = "M €",
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  step?: number;
  max?: number;
  suffix?: string;
}) {
  const clamp = (next: number) => {
    const rounded = Math.round(Math.max(0, next) * 100) / 100;
    return max === undefined ? rounded : Math.min(rounded, max);
  };
  return (
    <label className="rn-field">
      <span className="rn-label">{label}</span>
      <span className="rn-stepper">
        <button
          type="button"
          onClick={() => onChange(clamp(value - step))}
          disabled={value <= 0}
          aria-label={`Bajar ${label}`}
        >
          <Minus aria-hidden="true" />
        </button>
        <span className="rn-stepper__input">
          <input
            type="number"
            inputMode="decimal"
            min={0}
            max={max}
            step={step}
            value={value}
            onChange={(e) => {
              const parsed = Math.max(0, Number(e.target.value));
              onChange(max === undefined ? parsed : Math.min(parsed, max));
            }}
          />
          <span>{suffix}</span>
        </span>
        <button
          type="button"
          onClick={() => onChange(clamp(value + step))}
          disabled={max !== undefined && value >= max}
          aria-label={`Subir ${label}`}
        >
          <Plus aria-hidden="true" />
        </button>
      </span>
    </label>
  );
}

/** Lo último que ha dicho la otra parte y las últimas líneas del historial. */
function ConversationPanel({
  title,
  message,
  who,
  log,
}: {
  title: string;
  message?: string;
  who: string;
  log: Array<{ date: string; text: string }>;
}) {
  return (
    <section className="rn-panel">
      <div className="rn-panel__head">
        <h3>
          <MessageSquare aria-hidden="true" />
          {title}
        </h3>
      </div>
      {message ? (
        <ul className="rn-chat__list">
          <li>
            <span className="rn-chat__who">{who}</span>
            <p>{message}</p>
          </li>
        </ul>
      ) : (
        <p className="rn-muted">Todavía no ha dicho nada.</p>
      )}
      {log.length > 0 && (
        <ol className="mk-timeline">
          {log.map((entry, index) => (
            <li key={`${entry.date}-${index}`}>
              <time>{entry.date}</time>
              {entry.text}
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
